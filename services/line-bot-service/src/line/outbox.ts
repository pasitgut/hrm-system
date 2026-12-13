// Phase 5: bot-owned outbox. `enqueue` inserts jobs idempotently by
// operation_key (same contract as the monolith). `buildLeaveChangeJobs`
// ports lib/line/outbox.ts enqueueLeaveChange's message/job construction to
// consume the structured leave-changed event from hrm-core-api instead of
// querying core tables inside a transaction.
import { createCoreApiClient } from "@hrm/service-clients";
import { db } from "../db/client";
import { lineCalendarEvents, lineIntegrationJobs } from "../db/schema";
import {
  buildAdminLeaveRequestFlex,
  buildLeaveResultFlex,
  formatDateTime,
  type LeaveStatistics,
} from "./messages";

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function enqueue(
  tx: Transaction,
  operationKey: string,
  kind: string,
  payload: Record<string, any>,
) {
  await tx
    .insert(lineIntegrationJobs)
    .values({ operationKey, kind, payload })
    .onConflictDoNothing({ target: lineIntegrationJobs.operationKey });
}

export type LeaveChangedEvent = {
  leaveRequestId: string;
  status: string;
  channel: string;
  employee: { id: string; name: string; code: string | null; lineUid: string | null };
  leave: {
    type: string;
    startOn: string;
    endOn: string;
    session: string;
    reason: string | null;
    revision: string;
    decidedAt: string | null;
  };
  statistics: LeaveStatistics | null;
  approverRecipients: { employeeId: string; lineUid: string }[];
  decider: { id: string; name: string; lineUid: string | null } | null;
};

export function isLeaveChangedEvent(value: unknown): value is LeaveChangedEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Record<string, any>;
  return (
    typeof event.leaveRequestId === "string"
    && typeof event.status === "string"
    && typeof event.channel === "string"
    && typeof event.employee?.id === "string"
    && typeof event.employee?.name === "string"
    && typeof event.leave?.type === "string"
    && typeof event.leave?.startOn === "string"
    && typeof event.leave?.endOn === "string"
    && Array.isArray(event.approverRecipients)
  );
}

type JobDraft = { operationKey: string; kind: string; payload: Record<string, any> };

// Builds the same jobs the monolith's enqueueLeaveChange enqueues, from the
// structured event. Calendar event row creation happens in the caller tx so
// its id can be embedded in the calendar.upsert payload.
export async function buildLeaveChangeJobs(
  tx: Transaction,
  event: LeaveChangedEvent,
): Promise<JobDraft[]> {
  const jobs: JobDraft[] = [];
  const id = event.leaveRequestId;
  const action = event.status;
  const { employee, leave } = event;
  const name = employee.name;
  const reference = id.slice(0, 8);
  const channel = event.channel;

  if (action === "pending" || action === "cancelled") {
    for (const approver of event.approverRecipients) {
      if (!approver.lineUid) continue;
      const message = action === "pending"
        ? buildAdminLeaveRequestFlex({
            reference,
            id,
            version: leave.revision,
            name,
            type: leave.type,
            start: leave.startOn,
            end: leave.endOn,
            session: leave.session === "full" ? "ลาเต็มวัน" : leave.session === "am" ? "ลาครึ่งวันเช้า" : "ลาครึ่งวันบ่าย",
            reason: leave.reason || "ไม่ได้ระบุเหตุผล",
            employeeCode: employee.code ?? "-",
            channel,
            year: formatDateTime(new Date()).slice(0, 4),
            stats: event.statistics!,
          })
        : { type: "text", text: `🔔 ใบลาแถวที่ (L${reference}) ของคุณ ${name} ได้ถูกผู้ขอยกเลิกรายการแล้ว` };
      jobs.push({
        operationKey: `leave:${id}:${action}:${approver.lineUid}`,
        kind: "line.message",
        payload: { to: approver.lineUid, employeeId: approver.employeeId, permission: "leave.approve", messages: [message] },
      });
    }
  }

  const adminName = event.decider?.name ?? "LINE-Bot";
  if (action === "approved" || action === "rejected") {
    const message = buildLeaveResultFlex(
      action === "approved" ? "อนุมัติแล้ว" : "ไม่อนุมัติ",
      leave.type,
      name,
      leave.startOn,
      leave.endOn,
      adminName,
    );
    if (employee.lineUid) {
      jobs.push({
        operationKey: `leave:${id}:${action}:owner`,
        kind: "line.message",
        payload: { to: employee.lineUid, employeeId: employee.id, leaveReadRequired: true, messages: [message] },
      });
    }
    if (event.decider?.lineUid && event.decider.lineUid !== employee.lineUid) {
      jobs.push({
        operationKey: `leave:${id}:${action}:decider`,
        kind: "line.message",
        payload: { to: event.decider.lineUid, employeeId: event.decider.id, permission: "leave.approve", messages: [message] },
      });
    }
  }

  if (action === "approved") {
    const [calendarEvent] = await tx
      .insert(lineCalendarEvents)
      .values({
        employeeId: employee.id,
        leaveRequestId: id,
        title: `${leave.type} - ${name}`,
        startOn: leave.startOn,
        endOn: leave.endOn,
      })
      .onConflictDoNothing({ target: lineCalendarEvents.leaveRequestId })
      .returning();
    const approvalTime = leave.decidedAt ? `${formatDateTime(new Date(leave.decidedAt), "display")} น.` : "";
    const description = `ประเภทการลา: ${leave.type}\nผู้ลา: ${name}\nสถานะ: อนุมัติแล้ว\nอนุมัติโดย: ${adminName}\nเวลาอนุมัติ: ${approvalTime}`;
    if (calendarEvent) {
      jobs.push({
        operationKey: `leave:${id}:calendar`,
        kind: "calendar.upsert",
        payload: { eventId: calendarEvent.id, session: leave.session, description },
      });
    }
  }

  return jobs;
}

// Persists an incoming leave-changed event idempotently (operation_key
// unique + calendar leaveRequestId unique), returning inserted counts.
export async function enqueueLeaveChangedEvent(event: LeaveChangedEvent): Promise<number> {
  return db.transaction(async (tx) => {
    const jobs = await buildLeaveChangeJobs(tx, event);
    for (const job of jobs) {
      await enqueue(tx, job.operationKey, job.kind, job.payload);
    }
    return jobs.length;
  });
}

// Shared core client (lazy, env-driven) for bot -> core internal calls.
let cachedClient: ReturnType<typeof createCoreApiClient> | null = null;
let cachedBaseUrl: string | undefined;
export function getCoreClient() {
  const baseUrl = process.env.HRM_CORE_API_URL?.trim();
  if (!baseUrl) return null;
  if (!cachedClient || cachedBaseUrl !== baseUrl) {
    cachedClient = createCoreApiClient({
      baseUrl,
      internalSecret: process.env.INTERNAL_SERVICE_SECRET?.trim(),
    });
    cachedBaseUrl = baseUrl;
  }
  return cachedClient;
}
