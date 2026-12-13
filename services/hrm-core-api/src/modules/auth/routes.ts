// Phase 3 P3-02 endpoints: POST /api/auth/login|logout, GET /api/auth/me,
// POST /internal/auth/introspect, GET /internal/employees/directory.
// Login behaviour mirrors app/login/actions.ts exactly (built-in admin,
// email-or-4-digit-code lookup, first-login mustChangePassword, lastLoginAt).
import { Elysia } from "elysia";
import {
  createSessionToken,
  DEFAULT_SESSION_COOKIE_NAME,
  extractCookieValue,
} from "@hrm/auth";
import { createInternalAuthPlugin } from "@hrm/auth/elysia";
import { classifyDatabaseError } from "../../db/classify";
import {
  authenticate,
  findActiveAccount,
  listEmployeeDirectory,
  resolveSessionUser,
  touchLastLogin,
  type AuthDb,
} from "./service";
import { isSystemAdminSession } from "./admin";

export const GENERIC_LOGIN_ERROR = "ชื่อผู้ใช้/อีเมลหรือรหัสผ่านไม่ถูกต้อง";

export type AuthRoutesOptions = {
  db?: AuthDb;
  jwtSecret?: () => string | undefined;
  cookieName?: string;
  internalSecret?: () => string | undefined;
};

function sessionCookieHeader(name: string, token: string, request: Request): string {
  const secure = process.env.NODE_ENV === "production"
    || request.headers.get("x-forwarded-proto") === "https";
  const parts = [
    `${name}=${token}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${60 * 60 * 8}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function clearCookieHeader(name: string): string {
  return `${name}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

// Registers routes directly on the given root Elysia instance (same pattern
// as checker/media services). Mounting a separate child Elysia instance via
// app.use() breaks @hrm/logger's onAfterResponse (request.url === "").
export function registerAuthRoutes(app: Elysia, options: AuthRoutesOptions = {}) {
  const database = options.db;
  const getJwtSecret = options.jwtSecret ?? (() => process.env.JWT_SECRET);
  const cookieName = options.cookieName
    ?? process.env.SESSION_COOKIE_NAME
    ?? DEFAULT_SESSION_COOKIE_NAME;

  app.post("/api/auth/login", async ({ body, request, set }) => {
    const payload = (body ?? {}) as { identifier?: unknown; password?: unknown };
    const identifier = typeof payload.identifier === "string" ? payload.identifier : "";
    const password = typeof payload.password === "string" ? payload.password : "";

    let user: Awaited<ReturnType<typeof authenticate>>;
    try {
      user = await authenticate(identifier, password, database);
    } catch (error) {
      const status = classifyDatabaseError(error, process.env.DATABASE_URL);
      set.status = 503;
      return {
        error: status.hint ? `${status.message} — ${status.hint}` : (status.message ?? "ไม่สามารถเชื่อมต่อฐานข้อมูลได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง"),
        reason: status.reason,
      };
    }

    if (!user) {
      set.status = 401;
      return { error: GENERIC_LOGIN_ERROR };
    }

    const secret = getJwtSecret();
    if (!secret) {
      set.status = 503;
      return { error: "ระบบยังไม่ได้ตั้งค่าความปลอดภัยของเซสชัน (JWT_SECRET)" };
    }

    const isSystemAdmin = isSystemAdminSession({ sub: user.id, isSystemAdmin: user.isSystemAdmin === true });
    try {
      const token = await createSessionToken(
        {
          sub: user.id,
          employeeId: user.employeeId,
          email: user.email,
          role: user.role,
          ...(user.mustChangePassword ? { mustChangePassword: true } : {}),
          ...(isSystemAdmin ? { isSystemAdmin: true } : {}),
        },
        secret,
      );
      if (!isSystemAdmin) {
        await touchLastLogin(user.id, database);
      }
      set.headers["set-cookie"] = sessionCookieHeader(cookieName, token, request);
    } catch (error) {
      set.status = 500;
      return {
        error: error instanceof Error && error.message.includes("JWT_SECRET")
          ? "ระบบยังไม่ได้ตั้งค่าความปลอดภัยของเซสชัน (JWT_SECRET)"
          : "ไม่สามารถสร้างเซสชันเข้าสู่ระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง",
      };
    }

    return {
      user: {
        id: user.id,
        sub: user.id,
        employeeId: user.employeeId,
        email: user.email,
        role: user.role,
        mustChangePassword: user.mustChangePassword,
        ...(isSystemAdmin ? { isSystemAdmin: true } : {}),
      },
      mustChangePassword: user.mustChangePassword,
    };
  });

  app.post("/api/auth/logout", ({ set }) => {
    set.headers["set-cookie"] = clearCookieHeader(cookieName);
    return { success: true };
  });

  app.get("/api/auth/me", async ({ request, set }) => {
    const token = extractCookieValue(request.headers.get("cookie"), cookieName);
    const user = token ? await resolveSessionUser(token, getJwtSecret(), database) : null;
    if (!user) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    return {
      user,
      mustChangePassword: user.mustChangePassword ?? false,
    };
  });

  app.group("/internal", (group) =>
    group
      .use(createInternalAuthPlugin({ secret: options.internalSecret }))
      .post("/auth/introspect", async ({ body }) => {
        const payload = (body ?? {}) as { token?: unknown };
        const token = typeof payload.token === "string" ? payload.token : "";
        const user = token ? await resolveSessionUser(token, getJwtSecret(), database) : null;
        return user ? { active: true, user } : { active: false };
      })
      .get("/employees/directory", async ({ query }) => {
        const activeOnly = query.activeOnly !== "false";
        const employees = await listEmployeeDirectory(activeOnly, database);
        return { employees };
      }),
  );

  return app;
}

// Re-exported for route handlers/tests that need the account check without a
// full session (mirrors lib/auth/dal.ts getUserAccess).
export { findActiveAccount };
