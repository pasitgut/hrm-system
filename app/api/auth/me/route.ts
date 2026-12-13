// Phase 3 P3-08: GET /api/auth/me — session + DB-fresh role/permissions and
// employee identity for the separated frontend (lib/server-api.ts). Mirrors
// the hrm-core-api native implementation and the former RootLayout lookups.
import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { getCurrentUser, getUserAccess } from "@/lib/auth/dal";
import { isSystemAdminSession, SYSTEM_ADMIN_DISPLAY_NAME } from "@/lib/auth/admin";
import { db } from "@/lib/db/client";
import { employees } from "@/lib/db/schema";

export async function GET(_request: NextRequest) {
  const sessionUser = await getCurrentUser();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (isSystemAdminSession(sessionUser)) {
    const access = await getUserAccess(sessionUser.sub);
    if (!access) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({
      user: {
        ...sessionUser,
        id: sessionUser.sub,
        role: access.role,
        permissions: access.permissions,
        isSystemAdmin: true,
        employeeName: SYSTEM_ADMIN_DISPLAY_NAME,
        employeeCode: null,
      },
      mustChangePassword: sessionUser.mustChangePassword ?? false,
    });
  }

  const access = await getUserAccess(sessionUser.sub);
  if (!access) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [employee] = await db
    .select({ firstName: employees.firstName, lastName: employees.lastName, code: employees.code })
    .from(employees)
    .where(eq(employees.id, sessionUser.employeeId))
    .limit(1);

  return NextResponse.json({
    user: {
      ...sessionUser,
      id: sessionUser.sub,
      role: access.role,
      permissions: access.permissions,
      employeeName: employee ? `${employee.firstName} ${employee.lastName}` : null,
      employeeCode: employee?.code ?? null,
    },
    mustChangePassword: sessionUser.mustChangePassword ?? false,
  });
}
