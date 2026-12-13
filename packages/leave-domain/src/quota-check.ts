// Single implementation of leave quota enforcement (packages migration):
// used by monolith commands, hrm-core-api and line-bot-service.
import { and, eq, gte, inArray, lte, ne } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { leaveRequests, leaveTypes } from "@hrm/db-schema";
import type * as schema from "@hrm/db-schema";
import { entitledQuotaDays } from "./quota";
import { leaveDaySpan, leaveQuotaExceededMessage } from "./parse";

type LeaveTransaction = Parameters<Parameters<PostgresJsDatabase<typeof schema>["transaction"]>[0]>[0];

export type QuotaCheckFailure = { error: string; status: 400 | 409 };

export async function checkLeaveQuota(input: {
  tx: LeaveTransaction;
  employeeId: string;
  employeeStartDate: string | null | undefined;
  leaveTypeCode: string;
  startOn: string;
  endOn: string;
  session: string;
  excludeRequestId?: string;
}): Promise<QuotaCheckFailure | null> {
  const { tx, employeeId, leaveTypeCode, startOn, endOn, session, excludeRequestId } = input;

  const [leaveType] = await tx
    .select({ name: leaveTypes.name, annualQuotaDays: leaveTypes.annualQuotaDays, quotaBasis: leaveTypes.quotaBasis, isActive: leaveTypes.isActive })
    .from(leaveTypes)
    .where(eq(leaveTypes.code, leaveTypeCode));
  if (!leaveType?.isActive) return { error: "Unknown or inactive leave type", status: 400 };

  const year = startOn.slice(0, 4);
  const entitledDays = entitledQuotaDays({ ...leaveType, startDate: input.employeeStartDate, year: Number(year) });
  if (entitledDays == null) return null;

  const reservedRows = await tx
    .select({ startOn: leaveRequests.startOn, endOn: leaveRequests.endOn, session: leaveRequests.session })
    .from(leaveRequests)
    .where(and(
      eq(leaveRequests.employeeId, employeeId),
      eq(leaveRequests.leaveTypeCode, leaveTypeCode),
      inArray(leaveRequests.statusCode, ["approved", "pending"]),
      gte(leaveRequests.startOn, `${year}-01-01`),
      lte(leaveRequests.startOn, `${year}-12-31`),
      ...(excludeRequestId ? [ne(leaveRequests.id, excludeRequestId)] : []),
    ));
  const reservedDays = reservedRows.reduce((total, row) => total + leaveDaySpan(row.startOn, row.endOn, row.session), 0);
  const remainingDays = entitledDays - reservedDays;
  const requestedDays = leaveDaySpan(startOn, endOn, session);
  if (requestedDays > remainingDays) {
    return { error: leaveQuotaExceededMessage(leaveType.name, requestedDays, remainingDays), status: 409 };
  }
  return null;
}
