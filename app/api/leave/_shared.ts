import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { employees, leaveRequests, leaveTypes, requestStatuses } from "@/lib/db/schema";
import { jsonError } from "@/lib/api/response";
import { healLeaveAttachmentImgbbUrl } from "@/lib/cloudinary-migration";
import { leaveDaySpan } from "@hrm/leave-domain";

export { jsonError };

// Shared helpers for the app/api/leave/** Route Handlers: request-body
// validation, day-span math, the GET /api/leave response DTO, and the
// joined select used to build it. Not a route itself (no HTTP method
// exports), so Next.js ignores this file for routing purposes.
//
// Unlike OT, leaveRequests.startOn/endOn are plain "date" columns (no
// time-of-day, no timezone) — no Bangkok-offset conversion is needed
// anywhere here, just "YYYY-MM-DD" string validation/comparison.

// Leave input validation + day-span math now live in @hrm/leave-domain
// (single implementation, packages migration); re-exported here so every
// existing "@/app/api/leave/_shared" import keeps working unchanged.
export {
  isValidDateStr,
  isValidSession,
  SESSION_VALUES,
  leaveDaySpan,
  leaveQuotaExceededMessage,
  parseLeaveInput,
  type ValidatedLeaveInput,
  type LeaveInputResult,
} from "@hrm/leave-domain";

// Columns for the standard employee/leave-type/status join used by every
// leave read.
export const leaveSelectColumns = {
  id: leaveRequests.id,
  employeeId: leaveRequests.employeeId,
  employeeFirstName: employees.firstName,
  employeeLastName: employees.lastName,
  employeeCode: employees.code,
  leaveTypeCode: leaveRequests.leaveTypeCode,
  leaveTypeName: leaveTypes.name,
  startOn: leaveRequests.startOn,
  endOn: leaveRequests.endOn,
  session: leaveRequests.session,
  reason: leaveRequests.reason,
  attachmentUrl: leaveRequests.attachmentUrl,
  statusCode: leaveRequests.statusCode,
  statusName: requestStatuses.name,
  decidedByEmployeeId: leaveRequests.decidedByEmployeeId,
  decidedAt: leaveRequests.decidedAt,
  decisionNote: leaveRequests.decisionNote,
  cancelledByEmployeeId: leaveRequests.cancelledByEmployeeId,
  cancelledAt: leaveRequests.cancelledAt,
  createdAt: leaveRequests.createdAt,
} as const;

type LeaveRow = {
  id: string;
  employeeId: string;
  employeeFirstName: string;
  employeeLastName: string;
  employeeCode: string | null;
  leaveTypeCode: string;
  leaveTypeName: string;
  startOn: string;
  endOn: string;
  session: string;
  reason: string | null;
  attachmentUrl: string | null;
  statusCode: string;
  statusName: string;
  decidedByEmployeeId: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  cancelledByEmployeeId: string | null;
  cancelledAt: Date | null;
  createdAt: Date;
};

export type LeaveItemDto = ReturnType<typeof toLeaveItemDto>;

export function toLeaveItemDto(row: LeaveRow) {
  return {
    id: row.id,
    employeeId: row.employeeId,
    employeeName: `${row.employeeFirstName} ${row.employeeLastName}`.trim(),
    employeeCode: row.employeeCode ?? "",
    leaveTypeCode: row.leaveTypeCode,
    leaveTypeName: row.leaveTypeName,
    startOn: row.startOn,
    endOn: row.endOn,
    session: row.session,
    days: leaveDaySpan(row.startOn, row.endOn, row.session),
    reason: row.reason,
    attachmentUrl: row.attachmentUrl,
    statusCode: row.statusCode,
    statusName: row.statusName,
    decidedByEmployeeId: row.decidedByEmployeeId,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    decisionNote: row.decisionNote,
    cancelledByEmployeeId: row.cancelledByEmployeeId,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function leaveBaseSelect() {
  return db
    .select(leaveSelectColumns)
    .from(leaveRequests)
    .innerJoin(employees, eq(leaveRequests.employeeId, employees.id))
    .innerJoin(leaveTypes, eq(leaveRequests.leaveTypeCode, leaveTypes.code))
    .innerJoin(requestStatuses, eq(leaveRequests.statusCode, requestStatuses.code));
}

export async function fetchLeaveItemById(id: string): Promise<LeaveItemDto | null> {
  const [row] = await leaveBaseSelect().where(eq(leaveRequests.id, id));
  if (!row) return null;
  const healed = await healLeaveAttachmentImgbbUrl(row);
  return toLeaveItemDto(healed);
}
