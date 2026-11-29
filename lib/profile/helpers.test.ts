import { describe, expect, it } from "vitest";
import {
  calculateEmploymentTenure,
  isValidProfileYear,
  maskCitizenId,
  summarizeEmployeeOtRequests,
} from "./helpers";

describe("profile helpers", () => {
  it("masks 13-digit Thai citizen IDs, dashed formats, and short strings safely", () => {
    expect(maskCitizenId(null)).toBeNull();
    expect(maskCitizenId("   ")).toBeNull();
    expect(maskCitizenId("1409900930163")).toBe("x-xxxx-xxxxx-16-3");
    expect(maskCitizenId("1-4099-00930-16-3")).toBe("x-xxxx-xxxxx-16-3");
    expect(maskCitizenId("AB123456")).toBe("••••3456");
    expect(maskCitizenId("1234")).toBe("••••");
  });

  it("calculates calendar-accurate employment tenure including leap years, future starts, and end dates", () => {
    expect(calculateEmploymentTenure("2024-01-15", null, "2026-11-28")).toBe("2 ปี 10 เดือน 13 วัน");
    expect(calculateEmploymentTenure("2024-02-29", null, "2025-02-28")).toBe("1 ปี 0 เดือน 0 วัน");
    expect(calculateEmploymentTenure("2027-01-01", null, "2026-11-28")).toBe("ยังไม่เริ่มงาน");
    expect(calculateEmploymentTenure("2024-01-01", "2025-01-01", "2026-11-28")).toBe("1 ปี 0 เดือน 0 วัน");
    expect(calculateEmploymentTenure(null, null, "2026-11-28")).toBe("-");
  });

  it("validates 4-digit profile years in range 2000..2100", () => {
    expect(isValidProfileYear("2026")).toBe(2026);
    expect(isValidProfileYear("2000")).toBe(2000);
    expect(isValidProfileYear("2100")).toBe(2100);
    expect(isValidProfileYear("1999")).toBeNull();
    expect(isValidProfileYear("2101")).toBeNull();
    expect(isValidProfileYear("26")).toBeNull();
    expect(isValidProfileYear(null)).toBeNull();
  });

  it("summarizes employee OT requests split by weekday vs weekly holiday and status", () => {
    // Weekly holiday = Sunday (0). 2026-09-13 is Sunday; 2026-09-10 is Thursday.
    const summary = summarizeEmployeeOtRequests(
      [
        {
          statusCode: "approved",
          startAt: new Date("2026-09-10T11:00:00Z"), // Thu 18:00-20:20 BKK = 2.33h
          endAt: new Date("2026-09-10T13:20:00Z"),
        },
        {
          statusCode: "approved",
          startAt: new Date("2026-09-13T02:00:00Z"), // Sun 09:00-12:30 BKK = 3.5h
          endAt: new Date("2026-09-13T05:30:00Z"),
        },
        {
          statusCode: "pending",
          startAt: new Date("2026-09-14T11:00:00Z"), // 1.5h
          endAt: new Date("2026-09-14T12:30:00Z"),
        },
        {
          statusCode: "rejected",
          startAt: new Date("2026-09-15T11:00:00Z"), // 1h
          endAt: new Date("2026-09-15T12:00:00Z"),
        },
        {
          statusCode: "cancelled",
          startAt: new Date("2026-09-16T11:00:00Z"),
          endAt: new Date("2026-09-16T13:00:00Z"),
        },
      ],
      [0],
    );

    expect(summary).toEqual({
      approvedHours: 5.83,
      weekdayApprovedHours: 2.33,
      holidayApprovedHours: 3.5,
      pendingHours: 1.5,
      rejectedHours: 1,
      requestCount: 5,
      byStatus: {
        approved: 2,
        pending: 1,
        rejected: 1,
      },
    });
  });
});
