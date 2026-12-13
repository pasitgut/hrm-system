export const statuses = {
  pending: "รอพิจารณา",
  approved: "อนุมัติ",
  followup: "ติดตามผล",
} as const;
export const states = {
  scheduled: "เตรียมการประชุม",
  active: "กำลังประชุม",
  completed: "ปิดการประชุมแล้ว",
} as const;
export function grade(score: number) {
  return score >= 9
    ? "ดีเยี่ยม"
    : score >= 7
      ? "ดี"
      : score >= 5
        ? "พอใช้"
        : "ควรปรับปรุง";
}
export function evaluationScore(e: object) {
  return Number((e as Record<string, unknown>).score || 0);
}
export function isEvaluationExemptPosition(position: string) {
  return position.trim().toUpperCase() === "CEO";
}
export function dateLabel(value: string | Date, time = false) {
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok",
    ...(time
      ? { hour: "2-digit", minute: "2-digit" }
      : { day: "numeric", month: "short", year: "numeric" }),
  }).format(new Date(value));
}
export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .map((x) => x[0])
    .slice(0, 2)
    .join("");
}
