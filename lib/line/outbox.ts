import { eq, and, isNull, sql } from "drizzle-orm";
import type { db } from "@/lib/db/client";
import { employees, users, leaveRequests, leaveTypes, lineIntegrationJobs, lineCalendarEvents } from "@/lib/db/schema";
import { hasPermission } from "@/lib/auth/permissions";
import { buildAdminLeaveRequestFlex, buildLeaveResultFlex, formatDateTime } from "@/lib/line/messages";
import { getLeaveStatistics } from "@/lib/line/statistics";

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function enqueue(tx: Transaction, operationKey: string, kind: string, payload: Record<string, any>) {
  await tx.insert(lineIntegrationJobs).values({ operationKey, kind, payload }).onConflictDoNothing({ target: lineIntegrationJobs.operationKey });
}
// Phase 5 P5-04: after the DB outbox writes below, also notify
// line-bot-service (when configured) with a structured leave-changed event.
// Fire-and-forget: a down/slow bot service must never break web leave writes.
// The bot dedupes by operation_key / Idempotency-Key, so the DB outbox path
// (shared DB during transition) and the event path cannot double-send.
function notifyLineBotLeaveChanged(event: Record<string, unknown>) {
  const baseUrl = process.env.LINE_BOT_SERVICE_URL?.trim();
  if (!baseUrl) return;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const secret = process.env.INTERNAL_SERVICE_SECRET?.trim();
  if (secret) headers.Authorization = `Bearer ${secret}`;
  const idempotencyKey = `leave:${String(event.leaveRequestId)}:${String(event.status)}:${String((event.leave as { revision?: string })?.revision ?? "")}`;
  headers["Idempotency-Key"] = idempotencyKey;
  void fetch(`${baseUrl.replace(/\/+$/, "")}/v1/events/leave-changed`, {
    method: "POST",
    headers,
    body: JSON.stringify(event),
    signal: AbortSignal.timeout(5_000),
  }).catch((error) => {
    console.error("[line-outbox] leave-changed event failed (non-blocking):", error instanceof Error ? error.message : String(error));
  });
}

export async function enqueueLeaveChange(tx: Transaction, id: string, action: string, channel = "Web") {
  // Existing HRM installations remain usable until the bot migration/config is enabled.
  if (process.env.LINE_BOT_ENABLED !== "true") return;
  const [leave] = await tx.select({ employeeId: leaveRequests.employeeId, firstName: employees.firstName, lastName: employees.lastName, code: employees.code, lineUid: employees.lineUid, type: leaveTypes.name, startOn: leaveRequests.startOn, endOn: leaveRequests.endOn, session: leaveRequests.session, reason: leaveRequests.reason, decidedBy: leaveRequests.decidedByEmployeeId, decidedAt: leaveRequests.decidedAt, revision: sql<string>`extract(epoch from ${leaveRequests.updatedAt})::text` }).from(leaveRequests).innerJoin(employees, eq(employees.id, leaveRequests.employeeId)).innerJoin(leaveTypes, eq(leaveRequests.leaveTypeCode, leaveTypes.code)).where(eq(leaveRequests.id, id));
  if (!leave) return;
  const name = `${leave.firstName} ${leave.lastName}`.trim();
  const reference = id.slice(0, 8);
  let approverRecipients: { employeeId: string; lineUid: string }[] = [];
  let statistics: Awaited<ReturnType<typeof getLeaveStatistics>> | null = null;
  if (action === "pending" || action === "cancelled") {
    const approvers = await tx.select({ employeeId: employees.id, uid: employees.lineUid, permissions: users.permissions }).from(users).innerJoin(employees, eq(employees.id, users.employeeId)).where(and(eq(users.isActive, true), isNull(employees.deletedAt)));
    approverRecipients = approvers
      .filter((approver) => approver.uid && hasPermission(approver.permissions, "leave.approve"))
      .map((approver) => ({ employeeId: approver.employeeId, lineUid: approver.uid as string }));
    const year = formatDateTime(new Date()).slice(0, 4);
    const stats = action === "pending" ? await getLeaveStatistics(tx, leave.employeeId, Number(year)) : null;
    statistics = stats;
    for (const approver of approvers) {
      if (!approver.uid || !hasPermission(approver.permissions, "leave.approve")) continue;
      const message = action === "pending" ? buildAdminLeaveRequestFlex({ reference, id, version: leave.revision, name, type: leave.type, start: leave.startOn, end: leave.endOn, session: leave.session === "full" ? "ลาเต็มวัน" : leave.session === "am" ? "ลาครึ่งวันเช้า" : "ลาครึ่งวันบ่าย", reason: leave.reason || "ไม่ได้ระบุเหตุผล", employeeCode: leave.code ?? "-", channel, year, stats: stats! }) : { type: "text", text: `🔔 ใบลาแถวที่ (L${reference}) ของคุณ ${name} ได้ถูกผู้ขอยกเลิกรายการแล้ว` };
      await enqueue(tx, `leave:${id}:${action}:${approver.uid}`, "line.message", { to: approver.uid, employeeId: approver.employeeId, permission: "leave.approve", messages: [message] });
    }
  }
  const [decider] = leave.decidedBy ? await tx.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, lineUid: employees.lineUid }).from(employees).where(eq(employees.id, leave.decidedBy)) : [];
  const adminName = decider ? `${decider.firstName} ${decider.lastName}`.trim() : "LINE-Bot";
  if (action === "approved" || action === "rejected") {
    const message = buildLeaveResultFlex(action === "approved" ? "อนุมัติแล้ว" : "ไม่อนุมัติ", leave.type, name, leave.startOn, leave.endOn, adminName);
    if (leave.lineUid) await enqueue(tx, `leave:${id}:${action}:owner`, "line.message", { to: leave.lineUid, employeeId: leave.employeeId, leaveReadRequired: true, messages: [message] });
    if (decider?.lineUid && decider.lineUid !== leave.lineUid) await enqueue(tx, `leave:${id}:${action}:decider`, "line.message", { to: decider.lineUid, employeeId: decider.id, permission: "leave.approve", messages: [message] });
  }
  if (action === "approved") {
    const [event] = await tx.insert(lineCalendarEvents).values({ employeeId: leave.employeeId, leaveRequestId: id, title: `${leave.type} - ${name}`, startOn: leave.startOn, endOn: leave.endOn }).onConflictDoNothing({ target: lineCalendarEvents.leaveRequestId }).returning();
    const approvalTime = leave.decidedAt ? `${formatDateTime(leave.decidedAt, "display")} น.` : "";
    const description = `ประเภทการลา: ${leave.type}\nผู้ลา: ${name}\nสถานะ: อนุมัติแล้ว\nอนุมัติโดย: ${adminName}\nเวลาอนุมัติ: ${approvalTime}`;
    if (event) await enqueue(tx, `leave:${id}:calendar`, "calendar.upsert", { eventId: event.id, session: leave.session, description });
  }
  notifyLineBotLeaveChanged({
    leaveRequestId: id,
    status: action,
    channel,
    employee: { id: leave.employeeId, name, code: leave.code ?? null, lineUid: leave.lineUid },
    leave: {
      type: leave.type,
      startOn: leave.startOn,
      endOn: leave.endOn,
      session: leave.session,
      reason: leave.reason,
      revision: leave.revision,
      decidedAt: leave.decidedAt ? new Date(leave.decidedAt).toISOString() : null,
    },
    statistics,
    approverRecipients,
    decider: decider ? { id: decider.id, name: adminName, lineUid: decider.lineUid } : null,
  });
}
