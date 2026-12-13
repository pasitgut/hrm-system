// Phase 3 P3-08: POST /api/auth/login — the HTTP replacement for the former
// loginAction Server Action. In split deployment the Gateway routes this
// path to hrm-core-api (native implementation); this monolith handler keeps
// standalone dev working with identical behaviour.
import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { authenticate } from "@/app/login/actions";
import { isSystemAdminSession } from "@/lib/auth/admin";
import { createSessionToken, COOKIE_NAME } from "@/lib/auth/session";
import { db } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { classifyDatabaseError } from "@/lib/db/auto-migrate";

const GENERIC_ERROR = "ชื่อผู้ใช้/อีเมลหรือรหัสผ่านไม่ถูกต้อง";

export async function POST(request: NextRequest) {
  let body: { identifier?: unknown; password?: unknown };
  try {
    body = (await request.json()) as { identifier?: unknown; password?: unknown };
  } catch {
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 401 });
  }

  const identifier = typeof body.identifier === "string" ? body.identifier : "";
  const password = typeof body.password === "string" ? body.password : "";

  let user: Awaited<ReturnType<typeof authenticate>>;
  try {
    user = await authenticate(identifier, password);
  } catch (error) {
    const status = classifyDatabaseError(error, process.env.DATABASE_URL);
    console.error("Login authentication failed:", status.reason, error instanceof Error ? error.message : "");
    return NextResponse.json(
      {
        error: status.hint ? `${status.message} — ${status.hint}` : (status.message ?? "ไม่สามารถเชื่อมต่อฐานข้อมูลได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง"),
        reason: status.reason,
      },
      { status: 503 },
    );
  }

  if (!user) {
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 401 });
  }

  const isSystemAdmin = isSystemAdminSession({
    sub: user.id,
    isSystemAdmin: "isSystemAdmin" in user && user.isSystemAdmin === true,
  });

  try {
    const token = await createSessionToken({
      sub: user.id,
      employeeId: user.employeeId,
      email: user.email,
      role: user.role,
      ...(user.mustChangePassword ? { mustChangePassword: true } : {}),
      ...(isSystemAdmin ? { isSystemAdmin: true } : {}),
    });
    if (!isSystemAdmin) {
      await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
    }

    const response = NextResponse.json({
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
    });
    response.cookies.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 8,
    });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("JWT_SECRET")) {
      return NextResponse.json(
        { error: "ระบบยังไม่ได้ตั้งค่าความปลอดภัยของเซสชัน (JWT_SECRET)" },
        { status: 503 },
      );
    }
    console.error("Login session setup failed", message);
    return NextResponse.json(
      { error: "ไม่สามารถสร้างเซสชันเข้าสู่ระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง" },
      { status: 500 },
    );
  }
}
