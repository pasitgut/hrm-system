// Phase 3 P3-08: login/logout Server Actions are replaced by
// POST /api/auth/{login,logout} (app/api/auth/* here, hrm-core-api natively
// in split deployment). Only the pure `authenticate` lookup remains, shared
// by the route handler and existing tests.
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { employees, users } from "@/lib/db/schema";
import { verifyPassword } from "@/lib/auth/password";
import {
  getAdminConfig,
  isSystemAdminIdentifier,
  SYSTEM_ADMIN_USER_ID,
  verifySystemAdminCredentials,
} from "@/lib/auth/admin";

export type LoginState = {
  error: string | null;
};

// Pure lookup + verify seam, deliberately separated from the HTTP handler so
// it can be unit tested without a request-scoped cookies()/redirect context.
// Returns the built-in system admin or matching `users` row on success, or null
// for any failure reason — never reveals which field failed.
export async function authenticate(identifier: string, password: string) {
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
      role: "hr" as const,
      mustChangePassword: false,
      isSystemAdmin: true as const,
    };
  }

  const normalizedEmail = trimmedIdentifier.toLowerCase();
  const [emailMatch] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  let user = emailMatch;
  if (!user) {
    const [codeMatch] = await db
      .select({ account: users })
      .from(users)
      .innerJoin(employees, eq(users.employeeId, employees.id))
      .where(eq(employees.code, trimmedIdentifier))
      .limit(1);
    user = codeMatch?.account;
  }
  if (!user || !user.isActive) return null;

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) return null;

  return user;
}
