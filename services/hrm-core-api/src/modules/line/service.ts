// Phase 5 P5-03 domain logic behind /internal/line/* and /internal/leave/*.
// Ported from lib/line/{registration,statistics}.ts and the actor/recipient
// lookups in lib/line/{bot,jobs}.ts, reading core tables from this service.
import { and, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { hasPermission } from "@hrm/auth";
import type { AuthDb } from "../auth/service";
import { db as defaultDb } from "../../db/client";
import {
  employees,
  leaveRequests,
  leaveTypes,
  users,
} from "@hrm/db-schema";
import { entitledQuotaDays } from "@hrm/leave-domain";
import { leaveDaySpan } from "@hrm/leave-domain";

// --- registration (port of lib/line/registration.ts) ---
export async function registerUserByEmpCode(
  database: AuthDb,
  uid: string,
  employeeCode: string,
) {
  const nameOf = (employee: { firstName: string; lastName: string }) =>
    `${employee.firstName} ${employee.lastName}`.trim();

  const [registered] = await database
    .select({ firstName: employees.firstName, lastName: employees.lastName })
    .from(employees)
    .where(eq(employees.lineUid, uid));
  if (registered) return { success: false, alreadyRegistered: true, name: nameOf(registered) };
  if (!employeeCode || employeeCode.length > 4) return { success: false };

  const [employee] = await database
    .select({
      id: employees.id,
      firstName: employees.firstName,
      lastName: employees.lastName,
      lineUid: employees.lineUid,
      active: users.isActive,
      firstLogin: users.mustChangePassword,
    })
    .from(employees)
    .innerJoin(users, eq(users.employeeId, employees.id))
    .where(and(eq(employees.code, employeeCode), isNull(employees.deletedAt)))
    .for("update", { of: employees });
  if (!employee) return { success: false };
  if (!employee.active || employee.firstLogin) return { success: false, unavailable: true };
  if (employee.lineUid) return { success: false, alreadyLinked: true };

  await database
    .update(employees)
    .set({ lineUid: uid, updatedAt: new Date() })
    .where(and(eq(employees.id, employee.id), isNull(employees.lineUid)));
  return { success: true, name: nameOf(employee) };
}

// --- actor / recipient lookups (port of bot.ts actorFor + jobs.ts check) ---
export type LineActor = {
  employeeId: string;
  userId: string;
  permissions: string[];
  firstName: string;
};

export async function findLineActor(
  database: AuthDb,
  lineUid: string,
): Promise<LineActor | null> {
  const [actor] = await database
    .select({
      employeeId: employees.id,
      userId: users.id,
      permissions: users.permissions,
      firstName: employees.firstName,
    })
    .from(employees)
    .innerJoin(users, eq(users.employeeId, employees.id))
    .where(and(
      eq(employees.lineUid, lineUid),
      eq(users.isActive, true),
      eq(users.mustChangePassword, false),
      isNull(employees.deletedAt),
    ));
  if (!actor) return null;
  return {
    ...actor,
    permissions: Array.isArray(actor.permissions) ? actor.permissions : [],
  };
}

export async function findLineRecipient(
  database: AuthDb,
  employeeId: string,
) {
  const [recipient] = await database
    .select({
      employeeId: employees.id,
      lineUid: employees.lineUid,
      deletedAt: employees.deletedAt,
      isActive: users.isActive,
      mustChangePassword: users.mustChangePassword,
      permissions: users.permissions,
    })
    .from(employees)
    .innerJoin(users, eq(users.employeeId, employees.id))
    .where(eq(employees.id, employeeId));
  if (!recipient) return null;
  return {
    ...recipient,
    permissions: Array.isArray(recipient.permissions) ? recipient.permissions : [],
  };
}

// --- leave types + statistics (port of lib/line/statistics.ts) ---
export async function listActiveLeaveTypes(database: AuthDb = defaultDb) {
  return database
    .select()
    .from(leaveTypes)
    .where(eq(leaveTypes.isActive, true))
    .orderBy(leaveTypes.name);
}

export type LeaveStatistics = { sick: string; personal: string; birthday: string };

export async function getLeaveStatistics(
  database: AuthDb,
  employeeId: string,
  year: number,
): Promise<LeaveStatistics> {
  const [employee] = await database
    .select({ startDate: employees.startDate })
    .from(employees)
    .where(eq(employees.id, employeeId));
  const types = await database.select().from(leaveTypes);
  const rows = await database
    .select({
      type: leaveRequests.leaveTypeCode,
      start: leaveRequests.startOn,
      end: leaveRequests.endOn,
      session: leaveRequests.session,
    })
    .from(leaveRequests)
    .where(and(
      eq(leaveRequests.employeeId, employeeId),
      eq(leaveRequests.statusCode, "approved"),
      gte(leaveRequests.startOn, `${year}-01-01`),
      lte(leaveRequests.startOn, `${year}-12-31`),
    ));

  function summary(names: string[]) {
    const matches = types.filter((type) => names.includes(type.name));
    const used = rows
      .filter((row) => matches.some((type) => type.code === row.type))
      .reduce((total, row) => total + leaveDaySpan(row.start, row.end, row.session), 0);
    const primary = matches.find((type) => type.isActive) || matches[0];
    const quota = primary
      ? entitledQuotaDays({ ...primary, startDate: employee?.startDate, year })
      : 0;
    return { used, quota };
  }

  const sick = summary(["ลาป่วย"]);
  const personal = summary(["ลากิจ"]);
  const birthday = summary(["ลาวันเกิด", "Birthday Leave"]);
  const quotaText = (value: number | null) => (value == null ? "ไม่จำกัด" : String(value));
  return {
    sick: `${sick.used} วัน`,
    personal: `${personal.used} / ${quotaText(personal.quota)} วัน`,
    birthday: `${birthday.used} / ${quotaText(birthday.quota)} วัน`,
  };
}

// --- leave-change event payload for line-bot-service (P5-04 outbound) ---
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

export async function buildLeaveChangedEvent(
  database: AuthDb,
  leaveId: string,
  status: string,
  channel = "Web",
): Promise<LeaveChangedEvent | null> {
  const [leave] = await database
    .select({
      employeeId: leaveRequests.employeeId,
      firstName: employees.firstName,
      lastName: employees.lastName,
      code: employees.code,
      lineUid: employees.lineUid,
      type: leaveTypes.name,
      startOn: leaveRequests.startOn,
      endOn: leaveRequests.endOn,
      session: leaveRequests.session,
      reason: leaveRequests.reason,
      decidedBy: leaveRequests.decidedByEmployeeId,
      decidedAt: leaveRequests.decidedAt,
      revision: sql<string>`extract(epoch from ${leaveRequests.updatedAt})::text`,
    })
    .from(leaveRequests)
    .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
    .innerJoin(leaveTypes, eq(leaveRequests.leaveTypeCode, leaveTypes.code))
    .where(eq(leaveRequests.id, leaveId));
  if (!leave) return null;

  const name = `${leave.firstName} ${leave.lastName}`.trim();
  const year = Number(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric" }).format(new Date()),
  );
  const statistics = status === "pending"
    ? await getLeaveStatistics(database, leave.employeeId, year)
    : null;

  let approverRecipients: LeaveChangedEvent["approverRecipients"] = [];
  if (status === "pending" || status === "cancelled") {
    const approvers = await database
      .select({ employeeId: employees.id, lineUid: employees.lineUid, permissions: users.permissions })
      .from(users)
      .innerJoin(employees, eq(employees.id, users.employeeId))
      .where(and(eq(users.isActive, true), isNull(employees.deletedAt)));
    approverRecipients = approvers
      .filter((approver) => approver.lineUid && hasPermission(approver.permissions, "leave.approve"))
      .map((approver) => ({ employeeId: approver.employeeId, lineUid: approver.lineUid as string }));
  }

  let decider: LeaveChangedEvent["decider"] = null;
  if (leave.decidedBy) {
    const [row] = await database
      .select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, lineUid: employees.lineUid })
      .from(employees)
      .where(eq(employees.id, leave.decidedBy));
    if (row) {
      decider = {
        id: row.id,
        name: `${row.firstName} ${row.lastName}`.trim(),
        lineUid: row.lineUid,
      };
    }
  }

  return {
    leaveRequestId: leaveId,
    status,
    channel,
    employee: { id: leave.employeeId, name, code: leave.code ?? null, lineUid: leave.lineUid },
    leave: {
      type: leave.type,
      startOn: leave.startOn,
      endOn: leave.endOn,
      session: leave.session,
      reason: leave.reason,
      revision: leave.revision,
      decidedAt: leave.decidedAt ? leave.decidedAt.toISOString() : null,
    },
    statistics,
    approverRecipients,
    decider,
  };
}

// Fire-and-forget notification: failures are logged, never propagated, so a
// down line-bot-service can never break leave writes on the web (DoD).
export async function notifyLeaveChanged(
  database: AuthDb,
  leaveId: string,
  status: string,
  channel = "Web",
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const baseUrl = process.env.LINE_BOT_SERVICE_URL?.trim();
  if (!baseUrl) return;
  try {
    const event = await buildLeaveChangedEvent(database, leaveId, status, channel);
    if (!event) return;
    const url = `${baseUrl.replace(/\/+$/, "")}/v1/events/leave-changed`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Idempotency-Key": `leave:${leaveId}:${status}:${event.leave.revision}`,
    };
    const secret = process.env.INTERNAL_SERVICE_SECRET?.trim();
    if (secret) headers.Authorization = `Bearer ${secret}`;
    await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    console.error(
      "[hrm-core-api] leave-changed event failed (non-blocking):",
      error instanceof Error ? error.message : String(error),
    );
  }
}
