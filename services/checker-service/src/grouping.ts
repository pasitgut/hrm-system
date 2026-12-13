import type { CheckerRow, WorkTrackingApiRecord, WorkTrackingRecordStatus } from "@hrm/contracts";

const WORK_TRACKING_STATUSES: readonly WorkTrackingRecordStatus[] = ["in_progress", "completed", "delivered"];

export function isWorkTrackingStatus(value: unknown): value is WorkTrackingRecordStatus {
  return typeof value === "string" && WORK_TRACKING_STATUSES.includes(value as WorkTrackingRecordStatus);
}

export function toBuddhist(dateStr: string): string {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateStr);
  if (!match) throw new TypeError("Checker dates must use DD/MM/YYYY format");
  return `${match[1]}/${match[2]}/${Number(match[3]) + 543}`;
}

export function toChristian(dateStr: string): string {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateStr?.trim() ?? "");
  if (!match) return dateStr ?? "";
  const year = Number(match[3]);
  return `${match[1]}/${match[2]}/${year > 2500 ? year - 543 : year}`;
}

export function parseTrackingDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  let year: number;
  let month: number;
  let day: number;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const legacyMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (isoMatch) {
    [, year, month, day] = isoMatch.map(Number) as [number, number, number, number];
  } else if (legacyMatch) {
    [, day, month, year] = legacyMatch.map(Number) as [number, number, number, number];
  } else {
    return null;
  }

  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatTrackingDate(value: string | Date | null | undefined): string {
  if (!value) return "";
  const iso = value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
  const parsed = parseTrackingDate(iso);
  if (!parsed) return "";
  const [year, month, day] = parsed.split("-");
  return `${day}/${month}/${year}`;
}

export function splitDateRangeIntoWindows(
  startDate: string,
  endDate: string,
  windowDays = 7,
): Array<{ start: string; end: string }> {
  const startIso = parseTrackingDate(startDate);
  const endIso = parseTrackingDate(endDate);
  if (!startIso || !endIso) throw new TypeError("Invalid date range");
  if (startIso > endIso) throw new TypeError("start must not be after end");

  const windows: Array<{ start: string; end: string }> = [];
  const [sy, sm, sd] = startIso.split("-").map(Number) as [number, number, number];
  const [ey, em, ed] = endIso.split("-").map(Number) as [number, number, number];

  let cursorMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  const stepMs = Math.max(1, windowDays) * 86_400_000;

  while (cursorMs <= endMs) {
    const windowEndMs = Math.min(cursorMs + stepMs - 86_400_000, endMs);
    windows.push({
      start: formatTrackingDate(new Date(cursorMs)),
      end: formatTrackingDate(new Date(windowEndMs)),
    });
    cursorMs = windowEndMs + 86_400_000;
  }

  return windows;
}

export function calculateDeliveredDate(confirmDate: string, round: string): string {
  const eventDate = parseTrackingDate(toChristian(confirmDate));
  if (!eventDate) return "";
  const roundNumber = Number.parseInt(round.match(/\d+/)?.[0] ?? "", 10);
  const dayOffset = roundNumber === 1 ? 5 : 3;
  const [year, month, day] = eventDate.split("-").map(Number) as [number, number, number];
  return formatTrackingDate(new Date(Date.UTC(year, month - 1, day + dayOffset)));
}

export function groupCheckerByKey(
  rows: CheckerRow[],
  roundOf: (row: CheckerRow) => string = (row) => row.inspect_no || "1",
): Map<string, CheckerRow[]> {
  const grouped = new Map<string, CheckerRow[]>();
  for (const row of rows) {
    const houseNo = (row.address_no ?? "").trim();
    if (!houseNo) continue;
    const key = `${houseNo}::${roundOf(row)}`;
    const group = grouped.get(key);
    if (group) group.push(row);
    else grouped.set(key, [row]);
  }
  return grouped;
}

function objectValue(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => typeof item === "string"),
  ) as Record<string, string>;
}

function mergeWorkers(left: string, right: string): string {
  const readObject = (value: string): Record<string, unknown> => {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  };
  return JSON.stringify({ ...readObject(left), ...readObject(right) });
}

export function toCheckerWorkTrackingApiRecord(row: CheckerRow): WorkTrackingApiRecord {
  const rawStatus = row.status;
  const status = isWorkTrackingStatus(rawStatus) ? rawStatus : "in_progress";
  const developerNote = (row.house_developer_note ?? "").trim();
  const workers = row.workers ?? {};
  const deliveredDate =
    typeof row.deliveredDate === "string"
      ? row.deliveredDate
      : typeof row.delivered_date === "string"
        ? row.delivered_date
        : calculateDeliveredDate(row.confirm_date ?? "", row.inspect_no || "1");

  return {
    houseNo: (row.address_no ?? "").trim(),
    round: row.inspect_no || "1",
    date: toChristian(row.confirm_date ?? ""),
    projectText: row.project_text ?? "",
    detail: row.house_developer_note ?? "",
    status,
    deliveredDate: toChristian(deliveredDate),
    reportStatuses: objectValue(row.reportStatuses),
    subStatuses: [{ detail: developerNote, status, reportStatuses: objectValue(row.reportStatuses) }],
    workers: typeof workers === "string" ? workers : JSON.stringify(workers),
    requestStatus: row.request_status,
    itemCount: 1,
  };
}

export function groupCheckerWorkTrackingRecords(rows: CheckerRow[]): WorkTrackingApiRecord[] {
  const grouped = new Map<string, WorkTrackingApiRecord>();

  for (const [houseRound, houseRows] of groupCheckerByKey(rows)) {
    for (const row of houseRows) {
      const item = toCheckerWorkTrackingApiRecord(row);
      const normalizedDate = parseTrackingDate(item.date) ?? item.date;
      const key = `${houseRound}::${normalizedDate}`;
      const current = grouped.get(key);

      if (!current) {
        grouped.set(key, item);
        continue;
      }

      current.itemCount = (current.itemCount ?? 1) + 1;
      current.subStatuses.push(...item.subStatuses);
      current.reportStatuses = { ...current.reportStatuses, ...item.reportStatuses };
      current.workers = mergeWorkers(current.workers, item.workers);
      if (!current.deliveredDate) current.deliveredDate = item.deliveredDate;
      if (!current.projectText) current.projectText = item.projectText;
      if (!current.detail) current.detail = item.detail;
    }
  }

  return [...grouped.values()];
}
