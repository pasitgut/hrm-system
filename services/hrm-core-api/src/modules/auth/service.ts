// Auth domain logic ported from app/login/actions.ts (`authenticate`) and
// lib/auth/dal.ts (`findActiveAccount`) for Phase 3 P3-02. The DB handle is
// injectable so unit tests can drive every branch (built-in admin, email/code
// login, inactive account, revoked permission) without a real database.
import { eq, isNull } from "drizzle-orm";
import {
  normalizeRole,
  verifySessionToken,
  type Role,
  type SessionPayload,
} from "@hrm/auth";
import { db as defaultDb } from "../../db/client";
import { departments, employees, positions, users } from "../../db/schema";
import {
  getAdminConfig,
  getSystemAdminPermissions,
  isSystemAdminIdentifier,
  isSystemAdminSession,
  isSystemAdminUserId,
  SYSTEM_ADMIN_DISPLAY_NAME,
  SYSTEM_ADMIN_USER_ID,
  verifySystemAdminCredentials,
} from "./admin";
import { verifyPassword } from "./password";

export type AuthDb = typeof defaultDb;

export type AuthenticatedUser = {
  id: string;
  employeeId: string;
  email: string;
  role: Role;
  mustChangePassword: boolean;
  isSystemAdmin?: boolean;
};

export type SessionUser = SessionPayload & {
  id: string;
  permissions: string[];
  employeeName: string | null;
  employeeCode: string | null;
};

type UserRow = typeof users.$inferSelect;

async function findUserByEmail(database: AuthDb, email: string): Promise<UserRow | undefined> {
  const [row] = await database.select().from(users).where(eq(users.email, email)).limit(1);
  return row;
}

async function findUserByEmployeeCode(database: AuthDb, code: string): Promise<UserRow | undefined> {
  const [match] = await database
    .select({ account: users })
    .from(users)
    .innerJoin(employees, eq(users.employeeId, employees.id))
    .where(eq(employees.code, code))
    .limit(1);
  return match?.account;
}

// Same contract as the monolith Server Action: returns the built-in system
// admin or the matching active `users` row, or null for any failure reason —
// never reveals which field failed.
export async function authenticate(
  identifier: string,
  password: string,
  database: AuthDb = defaultDb,
): Promise<AuthenticatedUser | null> {
  const trimmedIdentifier = identifier.trim();
  if (!trimmedIdentifier || !password) return null;

  if (isSystemAdminIdentifier(trimmedIdentifier)) {
    if (!verifySystemAdminCredentials(trimmedIdentifier, password)) {
      return null;
    }
    return {
      id: SYSTEM_ADMIN_USER_ID,
      employeeId: "",
      email: getAdminConfig().email,
      role: "hr",
      mustChangePassword: false,
      isSystemAdmin: true,
    };
  }

  const normalizedEmail = trimmedIdentifier.toLowerCase();
  let user = await findUserByEmail(database, normalizedEmail);
  if (!user) {
    user = await findUserByEmployeeCode(database, trimmedIdentifier);
  }
  if (!user || !user.isActive) return null;

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) return null;

  return {
    id: user.id,
    employeeId: user.employeeId,
    email: user.email,
    role: normalizeRole(user.role),
    mustChangePassword: user.mustChangePassword,
  };
}

// Role and permissions always come from the DB, never the JWT, so revoking a
// grant or deactivating an account takes effect on the next request (same
// rule as lib/auth/dal.ts in the monolith).
export async function findActiveAccount(
  userId: string,
  database: AuthDb = defaultDb,
): Promise<{ role: Role; permissions: string[] } | null> {
  if (isSystemAdminUserId(userId)) {
    return { role: "hr", permissions: getSystemAdminPermissions() };
  }
  const [account] = await database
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

async function findEmployeeIdentity(
  employeeId: string,
  database: AuthDb,
): Promise<{ employeeName: string | null; employeeCode: string | null }> {
  if (!employeeId) return { employeeName: null, employeeCode: null };
  const [employee] = await database
    .select({ firstName: employees.firstName, lastName: employees.lastName, code: employees.code })
    .from(employees)
    .where(eq(employees.id, employeeId))
    .limit(1);
  if (!employee) return { employeeName: null, employeeCode: null };
  const name = `${employee.firstName} ${employee.lastName}`.trim();
  return { employeeName: name || null, employeeCode: employee.code ?? null };
}

// Full session resolution behind GET /api/auth/me and /internal/auth/introspect:
// verify JWT signature, then re-read role/permissions/employee identity from
// the DB. Returns null when the token is invalid or the account is inactive.
export async function resolveSessionUser(
  token: string,
  jwtSecret: string | undefined,
  database: AuthDb = defaultDb,
): Promise<SessionUser | null> {
  if (!token || !jwtSecret) return null;
  const session = await verifySessionToken(token, jwtSecret);
  if (!session) return null;

  const account = await findActiveAccount(session.sub, database);
  if (!account) return null;

  const isSystemAdmin = isSystemAdminSession(session);
  const identity = isSystemAdmin
    ? { employeeName: SYSTEM_ADMIN_DISPLAY_NAME, employeeCode: null }
    : await findEmployeeIdentity(session.employeeId, database);

  return {
    ...session,
    id: session.sub,
    role: account.role,
    permissions: account.permissions,
    isSystemAdmin,
    employeeName: identity.employeeName,
    employeeCode: identity.employeeCode,
  };
}

export async function touchLastLogin(userId: string, database: AuthDb = defaultDb): Promise<void> {
  await database.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
}

export type EmployeeDirectoryEntry = {
  id: string;
  name: string;
  position: string;
  department: string;
  active: boolean;
};

export async function listEmployeeDirectory(
  activeOnly: boolean,
  database: AuthDb = defaultDb,
): Promise<EmployeeDirectoryEntry[]> {
  const query = database
    .select({
      id: employees.id,
      firstName: employees.firstName,
      lastName: employees.lastName,
      positionName: positions.name,
      departmentName: departments.name,
      deletedAt: employees.deletedAt,
    })
    .from(employees)
    .leftJoin(positions, eq(employees.positionId, positions.id))
    .leftJoin(departments, eq(employees.departmentId, departments.id));

  const rows = activeOnly
    ? await query.where(isNull(employees.deletedAt)).orderBy(employees.firstName)
    : await query.orderBy(employees.firstName);

  return rows.map((row) => ({
    id: row.id,
    name: `${row.firstName} ${row.lastName}`.trim(),
    position: row.positionName ?? "",
    department: row.departmentName ?? "",
    active: row.deletedAt === null,
  }));
}
