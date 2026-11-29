import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/profile/route";
import { closeDb, db, resetDb } from "@/tests/setup/db";
import { createEmployee, createLeaveRequest, createOvertimeRequest, createUser } from "@/tests/setup/factories";
import { assetRequests } from "@/lib/db/schema";
import { COOKIE_NAME, createSessionToken, type SessionPayload } from "@/lib/auth/session";
import { SYSTEM_ADMIN_USER_ID } from "@/lib/auth/admin";
import { encodePermissionsForStorage } from "@/lib/auth/permissions";

function profileRequest(query = "", token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.cookie = `${COOKIE_NAME}=${token}`;
  return GET(new NextRequest(`http://localhost/api/profile${query}`, { headers }));
}

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await closeDb();
});

describe("GET /api/profile", () => {
  it("returns 401 when unauthenticated", async () => {
    const response = await profileRequest();
    expect(response.status).toBe(401);
  });

  it("returns 400 for invalid month or year query parameters", async () => {
    const { user, employee } = await createUser({ role: "employee" });
    const token = await createSessionToken({
      sub: user.id,
      employeeId: employee!.id,
      email: user.email,
      role: "employee",
    });

    expect((await profileRequest("?month=2026-13", token)).status).toBe(400);
    expect((await profileRequest("?year=1999", token)).status).toBe(400);
    expect((await profileRequest("?year=abcd", token)).status).toBe(400);
  });

  it("returns self-scoped employee profile, leave summary, monthly + YTD OT summary, and assets without compensation fields", async () => {
    const manager = await createEmployee({ firstName: "หัวหน้า", lastName: "ทีม" });
    const selfEmployee = await createEmployee({
      code: "2601",
      firstName: "สมชาย",
      lastName: "ใจดี",
      citizenId: "1409900930163",
      baseSalary: 35000,
      weeklyHolidays: [0],
      workHoursPerDay: 8,
      lineUid: "U12345",
      managerId: manager.id,
    });
    const { user } = await createUser({
      employeeId: selfEmployee.id,
      email: selfEmployee.email!,
      role: "employee",
    });
    const otherEmployee = await createEmployee({ firstName: "คนอื่น" });

    // Leave for self and other
    await createLeaveRequest({
      employeeId: selfEmployee.id,
      leaveTypeCode: "sick",
      startOn: "2026-09-02",
      endOn: "2026-09-03",
      statusCode: "approved",
      reason: "ป่วยไข้",
    });
    await createLeaveRequest({
      employeeId: selfEmployee.id,
      leaveTypeCode: "annual",
      startOn: "2026-09-10",
      endOn: "2026-09-10",
      statusCode: "pending",
      reason: "พักผ่อน",
    });
    await createLeaveRequest({
      employeeId: otherEmployee.id,
      leaveTypeCode: "sick",
      startOn: "2026-09-04",
      endOn: "2026-09-04",
      statusCode: "approved",
    });

    // OT in Jan 2026 (YTD) + Sep 2026 (selected month: 1 weekday + 1 Sunday holiday + 1 pending)
    await createOvertimeRequest({
      employeeId: selfEmployee.id,
      statusCode: "approved",
      startAt: new Date("2026-01-15T11:00:00Z"), // 2h weekday
      endAt: new Date("2026-01-15T13:00:00Z"),
      reason: "งานต้นปี",
    });
    await createOvertimeRequest({
      employeeId: selfEmployee.id,
      statusCode: "approved",
      startAt: new Date("2026-09-10T11:00:00Z"), // Thu 2h weekday
      endAt: new Date("2026-09-10T13:00:00Z"),
      reason: "ตรวจบ้านรอบค่ำ",
    });
    await createOvertimeRequest({
      employeeId: selfEmployee.id,
      statusCode: "approved",
      startAt: new Date("2026-09-13T02:00:00Z"), // Sun 3h holiday
      endAt: new Date("2026-09-13T05:00:00Z"),
      reason: "ตรวจงานวันอาทิตย์",
    });
    await createOvertimeRequest({
      employeeId: selfEmployee.id,
      statusCode: "pending",
      startAt: new Date("2026-09-14T11:00:00Z"), // 1.5h pending
      endAt: new Date("2026-09-14T12:30:00Z"),
      reason: "รออนุมัติ",
    });
    await createOvertimeRequest({
      employeeId: otherEmployee.id,
      statusCode: "approved",
      startAt: new Date("2026-09-10T11:00:00Z"),
      endAt: new Date("2026-09-10T15:00:00Z"),
    });

    // Borrowed assets
    await db.insert(assetRequests).values([
      {
        borrowerEmployeeId: selfEmployee.id,
        borrowerEmployeeCode: selfEmployee.code,
        borrowerName: "สมชาย ใจดี",
        fromDate: "2026-09-01",
        status: "approved",
      },
      {
        borrowerEmployeeId: selfEmployee.id,
        borrowerEmployeeCode: selfEmployee.code,
        borrowerName: "สมชาย ใจดี",
        fromDate: "2026-09-05",
        status: "pending",
      },
      {
        borrowerEmployeeId: selfEmployee.id,
        borrowerEmployeeCode: selfEmployee.code,
        borrowerName: "สมชาย ใจดี",
        fromDate: "2026-08-01",
        status: "returned",
      },
      {
        borrowerEmployeeId: otherEmployee.id,
        borrowerEmployeeCode: otherEmployee.code,
        borrowerName: "คนอื่น ทดสอบ",
        fromDate: "2026-09-01",
        status: "approved",
      },
    ]);

    const token = await createSessionToken({
      sub: user.id,
      employeeId: selfEmployee.id,
      email: user.email,
      role: "employee",
    });

    const response = await profileRequest("?year=2026&month=2026-09", token);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.employee).toMatchObject({
      id: selfEmployee.id,
      code: "2601",
      firstName: "สมชาย",
      lastName: "ใจดี",
      citizenIdMasked: "x-xxxx-xxxxx-16-3",
      lineConnected: true,
      managerName: "หัวหน้า ทีม",
      weeklyHolidays: [0],
      workHoursPerDay: 8,
    });
    expect(payload.employee.baseSalary).toBeUndefined();
    expect(payload.employee.payrollData).toBeUndefined();
    expect(payload.employee.citizenId).toBeUndefined();

    expect(payload.leave.year).toBe(2026);
    expect(payload.leave.totals).toEqual({
      usedDays: 2,
      pendingDays: 1,
      remainingDays: 38, // 30 sick + 10 annual - 2 used
      requestCount: 2,
    });
    expect(payload.leave.recentRequests).toHaveLength(2);

    expect(payload.overtime.month).toBe("2026-09");
    expect(payload.overtime.year).toBe(2026);
    expect(payload.overtime.monthSummary).toMatchObject({
      approvedHours: 5,
      weekdayApprovedHours: 2,
      holidayApprovedHours: 3,
      pendingHours: 1.5,
      rejectedHours: 0,
      requestCount: 3,
    });
    expect(payload.overtime.yearSummary).toMatchObject({
      approvedHours: 7,
      weekdayApprovedHours: 4,
      holidayApprovedHours: 3,
      pendingHours: 1.5,
      requestCount: 4,
    });
    expect(payload.overtime.requests).toHaveLength(3);

    expect(payload.assets).toEqual({
      activeBorrowedCount: 1,
      pendingCount: 1,
      returnedCount: 1,
      totalCount: 3,
    });
  });

  it("omits leave, overtime, or assets sections when self-view permissions are disabled", async () => {
    const { user, employee } = await createUser({
      role: "employee",
      permissions: encodePermissionsForStorage(["work.view", "employees.profile.view"]),
    });
    const token = await createSessionToken({
      sub: user.id,
      employeeId: employee!.id,
      email: user.email,
      role: "employee",
    });

    const response = await profileRequest("", token);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.employee?.id).toBe(employee!.id);
    expect(payload.leave).toBeNull();
    expect(payload.overtime).toBeNull();
    expect(payload.assets).toBeNull();
  });

  it("returns account summary with employee=null for built-in system admin", async () => {
    const token = await createSessionToken({
      sub: SYSTEM_ADMIN_USER_ID,
      employeeId: SYSTEM_ADMIN_USER_ID,
      email: "admin@peopleos.co",
      role: "hr",
      isSystemAdmin: true,
    } satisfies SessionPayload);

    const response = await profileRequest("", token);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.account.isSystemAdmin).toBe(true);
    expect(payload.employee).toBeNull();
    expect(payload.leave).toBeNull();
    expect(payload.overtime).toBeNull();
  });
});
