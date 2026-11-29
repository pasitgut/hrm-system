import { and, asc, desc, eq, gte, isNull, lt, lte } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db/client";
import {
  assetRequests,
  departments,
  employees,
  employmentStatuses,
  employmentTypes,
  leaveRequests,
  leaveTypes,
  overtimeRequests,
  positions,
  requestStatuses,
  users,
} from "@/lib/db/schema";
import { requireApiUser, withApiAuth } from "@/lib/auth/dal";
import { isSystemAdminSession, SYSTEM_ADMIN_DISPLAY_NAME } from "@/lib/auth/admin";
import { canViewOwnAssetRequests, canViewOwnLeaveRequests, canViewOwnOtRequests } from "@/lib/auth/permissions";
import { jsonError } from "@/lib/api/response";
import { isCloudinaryConfigured } from "@/lib/cloudinary";
import { healEmployeeAvatarImgbbUrl } from "@/lib/cloudinary-migration";
import { entitledQuotaDays } from "@/lib/leave/quota";
import { leaveDaySpan } from "@/app/api/leave/_shared";
import {
  bangkokToUtcDate,
  currentBangkokMonth,
  durationHours,
  isValidMonthStr,
  monthRangeUtc,
  utcToBangkokParts,
} from "@/app/api/ot/_shared";
import { deriveOvertimeType } from "@/lib/ot/overtime-type";
import { isValidProfileYear, maskCitizenId, summarizeEmployeeOtRequests } from "@/lib/profile/helpers";

const managerEmployees = alias(employees, "profile_manager_employees");

export const GET = withApiAuth(async (request: NextRequest) => {
  const user = await requireApiUser(request);
  const searchParams = request.nextUrl.searchParams;

  const defaultMonth = currentBangkokMonth();
  const monthParam = searchParams.get("month") ?? defaultMonth;
  if (!isValidMonthStr(monthParam)) {
    return jsonError(400, "Invalid month");
  }

  const defaultYear = Number(defaultMonth.slice(0, 4));
  const yearParam = searchParams.get("year");
  const year = yearParam === null ? defaultYear : isValidProfileYear(yearParam);
  if (year === null) {
    return jsonError(400, "Invalid year");
  }

  if (isSystemAdminSession(user)) {
    return NextResponse.json({
      account: {
        isSystemAdmin: true,
        displayName: SYSTEM_ADMIN_DISPLAY_NAME,
        email: user.email,
        role: user.role,
        lastLoginAt: null,
      },
      employee: null,
      leave: null,
      overtime: null,
      assets: null,
    });
  }

  const [[employeeRow], [accountRow]] = await Promise.all([
    db
      .select({
        id: employees.id,
        code: employees.code,
        prefix: employees.prefix,
        firstName: employees.firstName,
        lastName: employees.lastName,
        nickname: employees.nickname,
        firstNameEn: employees.firstNameEn,
        lastNameEn: employees.lastNameEn,
        citizenId: employees.citizenId,
        birthDate: employees.birthDate,
        email: employees.email,
        phone: employees.phone,
        avatarUrl: employees.avatarUrl,
        lineUid: employees.lineUid,
        startDate: employees.startDate,
        endDate: employees.endDate,
        workHoursPerDay: employees.workHoursPerDay,
        weeklyHolidays: employees.weeklyHolidays,
        departmentId: departments.id,
        departmentName: departments.name,
        positionId: positions.id,
        positionName: positions.name,
        employmentStatusId: employmentStatuses.id,
        employmentStatusName: employmentStatuses.name,
        employmentTypeId: employmentTypes.id,
        employmentTypeCode: employmentTypes.code,
        employmentTypeName: employmentTypes.name,
        managerId: employees.managerId,
        managerFirstName: managerEmployees.firstName,
        managerLastName: managerEmployees.lastName,
        deletedAt: employees.deletedAt,
      })
      .from(employees)
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .leftJoin(employmentStatuses, eq(employees.employmentStatusId, employmentStatuses.id))
      .leftJoin(employmentTypes, eq(employees.employmentTypeId, employmentTypes.id))
      .leftJoin(managerEmployees, eq(employees.managerId, managerEmployees.id))
      .where(eq(employees.id, user.employeeId))
      .limit(1),
    db
      .select({ lastLoginAt: users.lastLoginAt })
      .from(users)
      .where(eq(users.id, user.sub))
      .limit(1),
  ]);

  if (!employeeRow) {
    return jsonError(404, "ไม่พบข้อมูลพนักงานของบัญชีนี้");
  }

  const healedEmployee = isCloudinaryConfigured()
    ? await healEmployeeAvatarImgbbUrl(employeeRow)
    : employeeRow;

  const canViewLeave = canViewOwnLeaveRequests(user.permissions);
  const canViewOt = canViewOwnOtRequests(user.permissions);
  const canViewAssets = canViewOwnAssetRequests(user.permissions);

  const otYear = Number(monthParam.slice(0, 4));
  const monthBounds = monthRangeUtc(monthParam);
  const otYearStart = bangkokToUtcDate(`${otYear}-01-01`, "00:00");
  const otYearEnd = bangkokToUtcDate(`${otYear + 1}-01-01`, "00:00");

  const [leaveData, otRows, assetRows] = await Promise.all([
    canViewLeave
      ? Promise.all([
          db
            .select({
              code: leaveTypes.code,
              name: leaveTypes.name,
              annualQuotaDays: leaveTypes.annualQuotaDays,
              quotaBasis: leaveTypes.quotaBasis,
            })
            .from(leaveTypes)
            .where(eq(leaveTypes.isActive, true))
            .orderBy(asc(leaveTypes.name)),
          db
            .select({
              id: leaveRequests.id,
              leaveTypeCode: leaveRequests.leaveTypeCode,
              leaveTypeName: leaveTypes.name,
              startOn: leaveRequests.startOn,
              endOn: leaveRequests.endOn,
              session: leaveRequests.session,
              reason: leaveRequests.reason,
              statusCode: leaveRequests.statusCode,
              statusName: requestStatuses.name,
            })
            .from(leaveRequests)
            .innerJoin(leaveTypes, eq(leaveRequests.leaveTypeCode, leaveTypes.code))
            .innerJoin(requestStatuses, eq(leaveRequests.statusCode, requestStatuses.code))
            .where(
              and(
                eq(leaveRequests.employeeId, user.employeeId),
                gte(leaveRequests.startOn, `${year}-01-01`),
                lte(leaveRequests.startOn, `${year}-12-31`),
              ),
            )
            .orderBy(desc(leaveRequests.startOn), desc(leaveRequests.createdAt)),
        ])
      : Promise.resolve(null),
    canViewOt
      ? db
          .select({
            id: overtimeRequests.id,
            startAt: overtimeRequests.startAt,
            endAt: overtimeRequests.endAt,
            reason: overtimeRequests.reason,
            statusCode: overtimeRequests.statusCode,
            statusName: requestStatuses.name,
          })
          .from(overtimeRequests)
          .innerJoin(requestStatuses, eq(overtimeRequests.statusCode, requestStatuses.code))
          .where(
            and(
              eq(overtimeRequests.employeeId, user.employeeId),
              gte(overtimeRequests.startAt, otYearStart),
              lt(overtimeRequests.startAt, otYearEnd),
            ),
          )
          .orderBy(desc(overtimeRequests.startAt))
      : Promise.resolve(null),
    canViewAssets
      ? db
          .select({ status: assetRequests.status })
          .from(assetRequests)
          .where(and(eq(assetRequests.borrowerEmployeeId, user.employeeId), isNull(assetRequests.deletedAt)))
      : Promise.resolve(null),
  ]);

  let leave = null;
  if (leaveData) {
    const [activeLeaveTypes, leaveRows] = leaveData;
    const usedByType = new Map<string, number>();
    const pendingByType = new Map<string, number>();

    for (const row of leaveRows) {
      if (row.statusCode !== "approved" && row.statusCode !== "pending") continue;
      const span = leaveDaySpan(row.startOn, row.endOn, row.session);
      const totalsMap = row.statusCode === "approved" ? usedByType : pendingByType;
      totalsMap.set(row.leaveTypeCode, (totalsMap.get(row.leaveTypeCode) ?? 0) + span);
    }

    const quotas = activeLeaveTypes.map((type) => {
      const usedDays = usedByType.get(type.code) ?? 0;
      const pendingDays = pendingByType.get(type.code) ?? 0;
      const entitledDays = entitledQuotaDays({
        annualQuotaDays: type.annualQuotaDays,
        quotaBasis: type.quotaBasis,
        startDate: healedEmployee.startDate,
        year,
      });
      return {
        code: type.code,
        name: type.name,
        annualQuotaDays: entitledDays,
        maxAnnualQuotaDays: type.annualQuotaDays,
        quotaBasis: type.quotaBasis,
        usedDays,
        pendingDays,
        remainingDays: entitledDays == null ? null : entitledDays - usedDays,
        availableDays: entitledDays == null ? null : entitledDays - usedDays - pendingDays,
      };
    });

    const cappedQuotas = quotas.filter((quota) => quota.remainingDays != null);
    const totalUsedDays = quotas.reduce((sum, quota) => sum + quota.usedDays, 0);
    const totalPendingDays = quotas.reduce((sum, quota) => sum + quota.pendingDays, 0);
    const totalRemainingDays = cappedQuotas.length > 0
      ? cappedQuotas.reduce((sum, quota) => sum + Math.max(0, quota.remainingDays ?? 0), 0)
      : null;

    leave = {
      year,
      quotas,
      totals: {
        usedDays: totalUsedDays,
        pendingDays: totalPendingDays,
        remainingDays: totalRemainingDays,
        requestCount: leaveRows.length,
      },
      recentRequests: leaveRows.slice(0, 10).map((row) => ({
        id: row.id,
        leaveTypeCode: row.leaveTypeCode,
        leaveTypeName: row.leaveTypeName,
        startOn: row.startOn,
        endOn: row.endOn,
        session: row.session,
        days: leaveDaySpan(row.startOn, row.endOn, row.session),
        reason: row.reason,
        statusCode: row.statusCode,
        statusName: row.statusName,
      })),
    };
  }

  let overtime = null;
  if (otRows) {
    const monthRows = otRows.filter((row) => row.startAt >= monthBounds.start && row.startAt < monthBounds.end);
    overtime = {
      month: monthParam,
      year: otYear,
      monthSummary: summarizeEmployeeOtRequests(monthRows, healedEmployee.weeklyHolidays),
      yearSummary: summarizeEmployeeOtRequests(otRows, healedEmployee.weeklyHolidays),
      requests: monthRows.map((row) => {
        const { date, time: startTime } = utcToBangkokParts(row.startAt);
        const { time: endTime } = utcToBangkokParts(row.endAt);
        return {
          id: row.id,
          date,
          startTime,
          endTime,
          durationHours: durationHours(row.startAt, row.endAt),
          overtimeType: deriveOvertimeType(row.startAt, healedEmployee.weeklyHolidays),
          reason: row.reason,
          statusCode: row.statusCode,
          statusName: row.statusName,
        };
      }),
    };
  }

  let assets = null;
  if (assetRows) {
    let activeBorrowedCount = 0;
    let pendingCount = 0;
    let returnedCount = 0;
    for (const row of assetRows) {
      if (row.status === "approved" || row.status === "return_pending") activeBorrowedCount += 1;
      else if (row.status === "pending") pendingCount += 1;
      else if (row.status === "returned") returnedCount += 1;
    }
    assets = {
      activeBorrowedCount,
      pendingCount,
      returnedCount,
      totalCount: assetRows.length,
    };
  }

  const fullName = `${healedEmployee.firstName} ${healedEmployee.lastName}`.trim();

  return NextResponse.json({
    account: {
      isSystemAdmin: false,
      displayName: fullName,
      email: user.email,
      role: user.role,
      lastLoginAt: accountRow?.lastLoginAt ? accountRow.lastLoginAt.toISOString() : null,
    },
    employee: {
      id: healedEmployee.id,
      code: healedEmployee.code,
      prefix: healedEmployee.prefix,
      firstName: healedEmployee.firstName,
      lastName: healedEmployee.lastName,
      nickname: healedEmployee.nickname,
      firstNameEn: healedEmployee.firstNameEn,
      lastNameEn: healedEmployee.lastNameEn,
      citizenIdMasked: maskCitizenId(healedEmployee.citizenId),
      birthDate: healedEmployee.birthDate,
      email: healedEmployee.email,
      phone: healedEmployee.phone,
      avatarUrl: healedEmployee.avatarUrl,
      lineConnected: Boolean(healedEmployee.lineUid),
      startDate: healedEmployee.startDate,
      endDate: healedEmployee.endDate,
      workHoursPerDay: healedEmployee.workHoursPerDay,
      weeklyHolidays: healedEmployee.weeklyHolidays,
      department: healedEmployee.departmentId === null
        ? null
        : { id: healedEmployee.departmentId, name: healedEmployee.departmentName ?? "" },
      position: healedEmployee.positionId === null
        ? null
        : { id: healedEmployee.positionId, name: healedEmployee.positionName ?? "" },
      employmentStatus: healedEmployee.employmentStatusId === null
        ? null
        : { id: healedEmployee.employmentStatusId, name: healedEmployee.employmentStatusName ?? "" },
      employmentType: healedEmployee.employmentTypeId === null
        ? null
        : {
            id: healedEmployee.employmentTypeId,
            code: healedEmployee.employmentTypeCode ?? "",
            name: healedEmployee.employmentTypeName ?? "",
          },
      managerId: healedEmployee.managerId,
      managerName: healedEmployee.managerId
        ? `${healedEmployee.managerFirstName ?? ""} ${healedEmployee.managerLastName ?? ""}`.trim()
        : null,
      isActive: healedEmployee.deletedAt === null,
    },
    leave,
    overtime,
    assets,
  });
});
