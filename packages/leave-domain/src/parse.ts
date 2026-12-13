// Copied from app/api/leave/_shared.ts (Phase 5 P5-03): leave input
// validation + day-span math for the internal LINE endpoints.
// leaveRequests.startOn/endOn are plain "date" columns — string comparison
// on YYYY-MM-DD is exact, no timezone conversion needed.

export function isValidDateStr(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  try {
    return new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  } catch {
    return false;
  }
}

export const SESSION_VALUES = new Set(["full", "am", "pm"]);

export function isValidSession(value: unknown): value is "full" | "am" | "pm" {
  return typeof value === "string" && SESSION_VALUES.has(value);
}

export function leaveDaySpan(startOn: string, endOn: string, session: string): number {
  if (startOn === endOn && session !== "full") return 0.5;
  const start = new Date(`${startOn}T00:00:00Z`).getTime();
  const end = new Date(`${endOn}T00:00:00Z`).getTime();
  return Math.round((end - start) / 86_400_000) + 1;
}

export function leaveQuotaExceededMessage(leaveTypeName: string, requestedDays: number, remainingDays: number): string {
  const formatDays = (value: number) => new Intl.NumberFormat("th-TH", { maximumFractionDigits: 1 }).format(value);
  return `จำนวนวันที่ขอ (${formatDays(requestedDays)} วัน) เกินโควต้าคงเหลือของ${leaveTypeName} (${formatDays(Math.max(0, remainingDays))} วัน)`;
}

export type ValidatedLeaveInput = {
  leaveTypeCode: string;
  startOn: string;
  endOn: string;
  session: string;
  reason: string | null;
  attachmentUrl: string | null;
};

export type LeaveInputResult = { ok: true; value: ValidatedLeaveInput } | { ok: false; message: string };

function parseOptionalAttachmentUrl(raw: unknown): { ok: true; value: string | null } | { ok: false; message: string } {
  if (raw == null) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, message: "Invalid attachment URL" };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 2048) return { ok: false, message: "Attachment URL is too long" };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, message: "Invalid attachment URL" };
    }
    return { ok: true, value: trimmed };
  } catch {
    return { ok: false, message: "Invalid attachment URL" };
  }
}

export function parseLeaveInput(body: Record<string, unknown>): LeaveInputResult {
  const { leaveTypeCode, startOn, endOn, session, reason, attachmentUrl } = body;

  if (typeof leaveTypeCode !== "string" || !leaveTypeCode.trim()) {
    return { ok: false, message: "Invalid leave type" };
  }
  if (!isValidDateStr(startOn) || !isValidDateStr(endOn)) {
    return { ok: false, message: "Invalid date" };
  }
  if (startOn > endOn) {
    return { ok: false, message: "startOn must not be after endOn" };
  }
  const sessionValue = session ?? "full";
  if (!isValidSession(sessionValue)) {
    return { ok: false, message: "Invalid session" };
  }
  if (startOn !== endOn && sessionValue !== "full") {
    return { ok: false, message: "A half-day session requires a single-day request" };
  }
  if (reason != null && typeof reason !== "string") {
    return { ok: false, message: "Invalid reason" };
  }
  const attachmentResult = parseOptionalAttachmentUrl(attachmentUrl);
  if (attachmentResult.ok === false) {
    return attachmentResult;
  }

  return {
    ok: true,
    value: {
      leaveTypeCode: leaveTypeCode.trim(),
      startOn,
      endOn,
      session: sessionValue,
      reason: typeof reason === "string" ? reason.trim() || null : null,
      attachmentUrl: attachmentResult.value,
    },
  };
}
