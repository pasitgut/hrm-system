// Copied from lib/leave/commands.ts (Phase 5 P5-03) with two changes:
// 1. No direct writes to line_* job tables — notifications are sent to
//    line-bot-service as events after the surrounding transaction commits
//    (see notify.ts). This keeps core-api decoupled from the bot's DB.
// 2. Schema/auth imports point at this service's copies.
import { and, eq, sql } from "drizzle-orm";
import { hasPermission, canManageOwnLeaveRequests } from "@hrm/auth";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { employees, leaveRequests } from "@hrm/db-schema";
import type * as schema from "@hrm/db-schema";
import { checkLeaveQuota } from "./quota-check";
import type { ValidatedLeaveInput } from "./parse";

export type LeaveTransaction = Parameters<Parameters<PostgresJsDatabase<typeof schema>["transaction"]>[0]>[0];

// Host-injected post-write hook (runs inside the same tx): monolith passes
// enqueueLeaveChange (DB outbox + bot event); core-api/line-bot pass their
// own equivalents or omit it (core-api notifies after commit instead).
export type LeaveChangeHook = (
  tx: LeaveTransaction,
  leaveId: string,
  action: string,
  channel: string,
) => Promise<void>;

const isSystemAdminActor = (user: { sub?: string | null; isSystemAdmin?: boolean }) =>
  user.isSystemAdmin === true || user.sub === "system-admin";

type Actor = { employeeId: string; permissions?: string[]; sub?: string | null; isSystemAdmin?: boolean };
export type CreateLeaveInput = Omit<ValidatedLeaveInput, "attachmentUrl"> & {
  attachmentUrl?: string | null;
};
export type CommandResult = { id: string } | { error: string; status: 400 | 403 | 404 | 409 };

export async function createLeave(tx: LeaveTransaction, user: Actor, input: CreateLeaveInput, channel = "Web", onLeaveChanged?: LeaveChangeHook): Promise<CommandResult> {
  if (!canManageOwnLeaveRequests(user.permissions)) return { error: "Leave self-service permission required", status: 403 };
  const [employee] = await tx.select({ id: employees.id, startDate: employees.startDate }).from(employees).where(eq(employees.id, user.employeeId)).for("update");
  if (!employee) return { error: "บัญชีผู้ใช้ไม่ตรงกับข้อมูลพนักงาน กรุณาออกจากระบบแล้วเข้าสู่ระบบใหม่", status: 409 };
  const quotaFailure = await checkLeaveQuota({ tx, employeeId: user.employeeId, employeeStartDate: employee.startDate, ...input });
  if (quotaFailure) return quotaFailure;
  const [inserted] = await tx.insert(leaveRequests).values({ employeeId: user.employeeId, ...input, attachmentUrl: input.attachmentUrl ?? null, statusCode: "pending" }).returning({ id: leaveRequests.id });
  await onLeaveChanged?.(tx, inserted.id, "pending", channel);
  return { id: inserted.id };
}

export async function decideLeave(tx: LeaveTransaction, user: Actor, id: string, decision: "approved" | "rejected", note: string | null = null, expectedRevision?: string, onLeaveChanged?: LeaveChangeHook): Promise<CommandResult> {
  if (!hasPermission(user.permissions, "leave.approve")) return { error: "Forbidden", status: 403 };
  const [existing] = await tx.select({ id: leaveRequests.id, statusCode: leaveRequests.statusCode }).from(leaveRequests).where(eq(leaveRequests.id, id));
  if (!existing) return { error: "Not found", status: 404 };
  if (existing.statusCode !== "pending") return { error: "Request has already been decided", status: 409 };
  const revisionCheck = expectedRevision === undefined ? [] : [sql`extract(epoch from ${leaveRequests.updatedAt})::text = ${expectedRevision}`];
  const now = new Date();
  const [updated] = await tx.update(leaveRequests).set({ statusCode: decision, decidedByEmployeeId: isSystemAdminActor(user) ? null : user.employeeId, decidedAt: now, decisionNote: note, updatedAt: now }).where(and(eq(leaveRequests.id, id), eq(leaveRequests.statusCode, "pending"), ...revisionCheck)).returning({ id: leaveRequests.id });
  if (!updated) return { error: expectedRevision ? "รายการถูกแก้ไข กรุณาเปิดข้อมูลล่าสุดใน HRM ก่อนพิจารณา" : "Request has already been decided", status: 409 };
  await onLeaveChanged?.(tx, id, decision, "Web");
  return { id };
}

export async function cancelLeave(tx: LeaveTransaction, user: Actor, id: string, onLeaveChanged?: LeaveChangeHook): Promise<CommandResult> {
  const [existing] = await tx.select({ employeeId: leaveRequests.employeeId, statusCode: leaveRequests.statusCode }).from(leaveRequests).where(eq(leaveRequests.id, id));
  if (!existing) return { error: "Not found", status: 404 };
  if (existing.employeeId !== user.employeeId || !canManageOwnLeaveRequests(user.permissions)) return { error: "Forbidden", status: 403 };
  if (existing.statusCode !== "pending") return { error: "Only a pending request can be cancelled", status: 409 };
  const now = new Date();
  const [updated] = await tx.update(leaveRequests).set({ statusCode: "cancelled", cancelledByEmployeeId: user.employeeId, cancelledAt: now, updatedAt: now }).where(and(eq(leaveRequests.id, id), eq(leaveRequests.employeeId, user.employeeId), eq(leaveRequests.statusCode, "pending"))).returning({ id: leaveRequests.id });
  if (!updated) return { error: "Only a pending request can be cancelled", status: 409 };
  await onLeaveChanged?.(tx, id, "cancelled", "Web");
  return { id };
}
