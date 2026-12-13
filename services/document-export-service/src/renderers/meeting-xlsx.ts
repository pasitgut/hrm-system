import ExcelJS from "exceljs";
import type { MeetingExportPayload } from "./meeting-pdf";

const TOPIC_STATUS_LABELS: Record<string, string> = {
  pending: "รอพิจารณา",
  approved: "อนุมัติ",
  followup: "ติดตามผล",
};

function grade(score: number): string {
  return score >= 9 ? "ดีเยี่ยม" : score >= 7 ? "ดี" : score >= 5 ? "พอใช้" : "ควรปรับปรุง";
}

function isEvaluationExemptPosition(position: string): boolean {
  return position.trim().toUpperCase() === "CEO";
}

function dateLabel(value: string | Date, time = false): string {
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok",
    ...(time ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" }),
  }).format(new Date(value));
}

export async function renderMeetingReportXlsx(
  data: MeetingExportPayload,
  scores: boolean,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "T.HOME MEETING";

  const add = (title: string, headers: string[], rows: unknown[][]) => {
    const sheet = wb.addWorksheet(title);
    sheet.addRow(headers);
    rows.forEach((r) => sheet.addRow(r));
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF167C82" },
    };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.columns.forEach((col) => {
      col.width = 28;
    });
    sheet.eachRow((row) => {
      row.alignment = { vertical: "top", wrapText: true };
    });
  };

  const m = data.meeting;
  const attendedParticipants = data.participants.filter((p) => p.checked_in_at);
  const attendedIds = new Set(attendedParticipants.map((p) => p.id));
  const attendedEvaluations = data.evaluations.filter(
    (ev) => attendedIds.has(ev.participant_id) && !isEvaluationExemptPosition(ev.position),
  );

  add(
    "การประชุม",
    [
      "หัวเรื่อง",
      "หัวข้อการประชุมครั้งนี้",
      "หมายเหตุการประชุมครั้งถัดไป",
      "ผู้รายงาน",
      "วันที่ออกเอกสาร",
      "วันที่ประชุม",
      "เวลา",
      "สถานที่",
      "ประธาน",
      "ข้อมูลตัวอย่าง",
    ],
    [
      [
        m.title,
        m.notes,
        m.next_meeting_note,
        m.owner_name,
        dateLabel(m.created_at),
        dateLabel(m.starts_at),
        dateLabel(m.starts_at, true),
        m.location,
        m.chair,
        m.demo ? "ใช่" : "ไม่ใช่",
      ],
    ],
  );

  add(
    "ผู้เข้าประชุม",
    ["ชื่อ", "ตำแหน่ง"],
    attendedParticipants.map((p) => [p.name, p.position]),
  );

  add(
    "หัวข้อประชุม",
    ["ผู้เสนอ", "หัวข้อ", "รายละเอียด", "มติ", "สถานะ"],
    data.topics.map((t) => [t.proposer_name, t.title, t.details, t.resolution, TOPIC_STATUS_LABELS[t.status] ?? t.status]),
  );

  add(
    "ข้อเสนอแนะ",
    ["ผู้เสนอ", "หัวข้อที่เกี่ยวข้อง", "ข้อเสนอแนะ"],
    data.suggestions.map((s) => [s.author_name, s.topic_title ?? "ทั่วไป", s.content]),
  );

  if (scores) {
    add(
      "ประเมินผล",
      ["ชื่อ", "คะแนน / 10", "เกรด", "ความเห็น"],
      attendedEvaluations.map((ev) => {
        const score = Number(ev.score || 0);
        return [ev.name, score, grade(score), ev.comment];
      }),
    );
  }

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
