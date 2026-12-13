import { cache } from "react";
import { redirect } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { classifyDatabaseError, maskDatabaseUrl } from "@/lib/db/auto-migrate";
import { users } from "@/lib/db/schema";
import { getSystemAdminPermissions, isSystemAdminSession, isSystemAdminUserId } from "@/lib/auth/admin";
import { hasAnyPermission, hasPermission, type PermissionKey } from "@/lib/auth/permissions";
import { canAccessPage, type PageAccessKey } from "@/lib/auth/page-access";
import { normalizeRole, type Role } from "@/lib/auth/roles";
import {
  readSessionCookie,
  readSessionCookieFromRequest,
  verifySessionToken,
  type SessionPayload,
} from "@/lib/auth/session";
import { getServerSession, isCoreApiConfigured } from "@/lib/server-api";

export const getCurrentUser = cache(async (): Promise<SessionPayload | null> => {
  const token = await readSessionCookie();
  if (!token) return null;
  return verifySessionToken(token);
});

// Role and permissions are always read from the database, never trusted from the
// JWT, so role changes, revoking a grant, or deactivating an account take effect
// on the next request. Returns null when the account is missing or inactive.
async function findActiveAccount(userId: string): Promise<{ role: Role; permissions: string[] } | null> {
  if (isSystemAdminUserId(userId)) {
    return {
      role: "hr",
      permissions: getSystemAdminPermissions(),
    };
  }
  const [account] = await db
    .select({ role: users.role, permissions: users.permissions, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!account?.isActive) return null;
  return {
    role: normalizeRole(account.role),
    permissions: Array.isArray(account.permissions) ? account.permissions : [],
  };
}

// --- Server Components / Server Actions: redirect on failure ---

export async function requireUser(): Promise<SessionPayload> {
  // Phase 3 P3-08: when the frontend runs separately, resolve the session via
  // hrm-core-api GET /api/auth/me (cookie forwarded, DB re-read server-side
  // there) instead of querying `users` here. Falls back to the direct-DB path
  // when CORE_API_URL is unset or core-api is unreachable.
  if (isCoreApiConfigured()) {
    const session = await getServerSession();
    if (session.status === "ok") {
      if (session.user.mustChangePassword) redirect("/change-password");
      const { id: _id, employeeName: _n, employeeCode: _c, ...payload } = session.user;
      return payload;
    }
    if (session.status === "unauthenticated") redirect("/login");
  }

  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  const account = await findActiveAccount(user.sub);
  if (!account) redirect("/login");
  return { ...user, role: account.role, permissions: account.permissions };
}

export async function getUserAccess(userId: string): Promise<{ role: Role; permissions: string[] } | null> {
  return findActiveAccount(userId);
}

export async function getUserPermissions(userId: string): Promise<string[]> {
  return (await findActiveAccount(userId))?.permissions ?? [];
}

export async function requirePermission(permission: PermissionKey): Promise<SessionPayload> {
  const user = await requireUser();
  if (!hasPermission(user.permissions, permission)) redirect("/");
  return user;
}

export async function requireAnyPermission(...permissions: PermissionKey[]): Promise<SessionPayload> {
  const user = await requireUser();
  if (!hasAnyPermission(user.permissions, ...permissions)) redirect("/");
  return user;
}

export async function requirePageAccess(pageKey: PageAccessKey): Promise<SessionPayload> {
  const user = await requireUser();
  if (!canAccessPage(user.permissions, pageKey)) redirect("/");
  return user;
}

export async function requireAdminDataPage(): Promise<SessionPayload> {
  const user = await requireUser();
  if (!isSystemAdminSession(user) && !canAccessPage(user.permissions, "admin_data")) {
    redirect("/");
  }
  return user;
}

// --- Route Handlers: throw a typed error, never redirect ---

export class ApiAuthError extends Error {
  status: 401 | 403;

  constructor(status: 401 | 403, message: string) {
    super(message);
    this.status = status;
  }
}

export async function requireApiUser(request: NextRequest): Promise<SessionPayload> {
  const token = readSessionCookieFromRequest(request);
  const user = token ? await verifySessionToken(token) : null;
  if (!user) throw new ApiAuthError(401, "Unauthorized");
  if (user.mustChangePassword) throw new ApiAuthError(403, "Password change required");
  const account = await findActiveAccount(user.sub);
  if (!account) throw new ApiAuthError(401, "Account is inactive");
  return { ...user, role: account.role, permissions: account.permissions };
}

export async function requireApiPermission(request: NextRequest, permission: PermissionKey): Promise<SessionPayload> {
  const user = await requireApiUser(request);
  if (!hasPermission(user.permissions, permission)) throw new ApiAuthError(403, "Forbidden");
  return user;
}

export async function requireApiAnyPermission(request: NextRequest, ...permissions: PermissionKey[]): Promise<SessionPayload> {
  const user = await requireApiUser(request);
  if (!hasAnyPermission(user.permissions, ...permissions)) throw new ApiAuthError(403, "Forbidden");
  return user;
}

export async function requireAdminDataApiUser(request: NextRequest): Promise<SessionPayload> {
  const user = await requireApiUser(request);
  if (!isSystemAdminSession(user) && !canAccessPage(user.permissions, "admin_data")) {
    throw new ApiAuthError(403, "Forbidden");
  }
  return user;
}

const DB_ERROR_CODES = new Set([
  "ENETUNREACH",
  "EAI_AGAIN",
  "ENOTFOUND",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "ECONNRESET",
  "CONNECT_TIMEOUT",
  "28P01",
  "28000",
  "42P01",
  "42704",
  "53300",
  "57P01",
  "08000",
  "08003",
  "08006",
]);

const DB_ERROR_MESSAGE_PATTERN =
  /DATABASE_URL is not set|MaxClientsInSessionMode|too many clients|unrecognized configuration parameter|password authentication failed|CONNECT_TIMEOUT|ENETUNREACH|ECONNREFUSED/i;

function isDatabaseConnectionError(error: unknown, depth = 0): boolean {
  if (!error || depth > 4 || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown; cause?: unknown; errors?: unknown[] };
  if (typeof record.code === "string" && DB_ERROR_CODES.has(record.code)) return true;
  if (typeof record.message === "string" && DB_ERROR_MESSAGE_PATTERN.test(record.message)) return true;
  if (record.cause && isDatabaseConnectionError(record.cause, depth + 1)) return true;
  if (Array.isArray(record.errors)) {
    return record.errors.some((nested) => isDatabaseConnectionError(nested, depth + 1));
  }
  return false;
}

// Wraps a Route Handler body so every handler gets consistent 401/403 JSON
// responses without repeating a try/catch around requireApiUser/requireApiRole,
// and translates DB connection/pooler failures into a structured 503 response.
export function withApiAuth<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    try {
      return await handler(...args);
    } catch (error) {
      if (error instanceof ApiAuthError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      if (isDatabaseConnectionError(error)) {
        const status = classifyDatabaseError(error, process.env.DATABASE_URL);
        const rawUrl = process.env.DATABASE_URL?.trim();
        const maskedUrl = rawUrl ? maskDatabaseUrl(rawUrl) : "(unset)";
        console.error(
          `API database error [${status.reason}] (${maskedUrl}):`,
          error instanceof Error ? error.message : String(error),
        );
        return NextResponse.json(
          {
            error: status.hint ? `${status.message} — ${status.hint}` : (status.message ?? "เชื่อมต่อฐานข้อมูลไม่สำเร็จ"),
            reason: status.reason,
          },
          { status: 503 },
        );
      }
      throw error;
    }
  };
}
