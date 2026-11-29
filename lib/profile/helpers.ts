import { deriveOvertimeType } from "@/lib/ot/overtime-type";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function durationHours(startAt: Date, endAt: Date): number {
  return round2((endAt.getTime() - startAt.getTime()) / 3_600_000);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] || 0;
}

function parseDateParts(value: string | null | undefined): { year: number; month: number; day: number } | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const lastDay = daysInMonth(year, month);
  if (!lastDay || day < 1 || day > lastDay) return null;
  return { year, month, day };
}

function dateOrdinal({ year, month, day }: { year: number; month: number; day: number }): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime() / 86_400_000;
}

function addMonthsClamped(date: { year: number; month: number; day: number }, monthCount: number) {
  const monthIndex = date.year * 12 + date.month - 1 + monthCount;
  const year = Math.floor(monthIndex / 12);
  const month = monthIndex - year * 12 + 1;
  return { year, month, day: Math.min(date.day, daysInMonth(year, month)) };
}

export function maskCitizenId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/[\s-]+/g, "");
  if (/^\d{13}$/.test(digits)) {
    return `x-xxxx-xxxxx-${digits.slice(10, 12)}-${digits.slice(12)}`;
  }
  if (trimmed.length <= 4) {
    return "•".repeat(trimmed.length);
  }
  return `${"•".repeat(trimmed.length - 4)}${trimmed.slice(-4)}`;
}

export function calculateEmploymentTenure(
  startDateValue: string | null | undefined,
  endDateValue: string | null | undefined,
  asOfDateValue: string,
): string {
  const startDate = parseDateParts(startDateValue);
  const endDate = parseDateParts(endDateValue || asOfDateValue);
  if (!startDate || !endDate) return "-";
  if (dateOrdinal(endDate) < dateOrdinal(startDate)) return "ยังไม่เริ่มงาน";

  let monthCount = (endDate.year - startDate.year) * 12 + endDate.month - startDate.month;
  if (dateOrdinal(addMonthsClamped(startDate, monthCount)) > dateOrdinal(endDate)) monthCount -= 1;

  const completedMonths = addMonthsClamped(startDate, monthCount);
  const years = Math.floor(monthCount / 12);
  const months = monthCount % 12;
  const days = dateOrdinal(endDate) - dateOrdinal(completedMonths);
  return `${years} ปี ${months} เดือน ${days} วัน`;
}

export function isValidProfileYear(value: string | null): number | null {
  if (value == null || !/^\d{4}$/.test(value.trim())) return null;
  const year = Number(value.trim());
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null;
}

export type EmployeeOtSummary = {
  approvedHours: number;
  weekdayApprovedHours: number;
  holidayApprovedHours: number;
  pendingHours: number;
  rejectedHours: number;
  requestCount: number;
  byStatus: {
    approved: number;
    pending: number;
    rejected: number;
  };
};

export function summarizeEmployeeOtRequests(
  rows: readonly { startAt: Date; endAt: Date; statusCode: string }[],
  weeklyHolidays: readonly number[] | null | undefined,
): EmployeeOtSummary {
  let approvedHours = 0;
  let weekdayApprovedHours = 0;
  let holidayApprovedHours = 0;
  let pendingHours = 0;
  let rejectedHours = 0;
  const byStatus = { approved: 0, pending: 0, rejected: 0 };

  for (const row of rows) {
    const hours = durationHours(row.startAt, row.endAt);
    if (row.statusCode === "approved") {
      approvedHours += hours;
      byStatus.approved += 1;
      if (deriveOvertimeType(row.startAt, weeklyHolidays) === "holiday") {
        holidayApprovedHours += hours;
      } else {
        weekdayApprovedHours += hours;
      }
    } else if (row.statusCode === "pending") {
      pendingHours += hours;
      byStatus.pending += 1;
    } else if (row.statusCode === "rejected") {
      rejectedHours += hours;
      byStatus.rejected += 1;
    }
  }

  return {
    approvedHours: round2(approvedHours),
    weekdayApprovedHours: round2(weekdayApprovedHours),
    holidayApprovedHours: round2(holidayApprovedHours),
    pendingHours: round2(pendingHours),
    rejectedHours: round2(rejectedHours),
    requestCount: rows.length,
    byStatus,
  };
}
