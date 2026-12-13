import { readFile } from "node:fs/promises";
import path from "node:path";
import { ASSETS_DIR, createPdfMakeBuffer } from "../pdfmake";

export type MeetingExportPayload = {
  meeting: {
    id: string;
    title: string;
    notes: string;
    next_meeting_note: string;
    starts_at: string;
    created_at: string;
    location: string;
    chair: string;
    owner_name: string;
    demo?: boolean;
  };
  participants: Array<{
    id: string;
    name: string;
    position: string;
    checked_in_at: string | null;
  }>;
  topics: Array<{
    title: string;
    details: string;
    resolution: string;
    status: "pending" | "approved" | "followup";
    proposer_name: string;
  }>;
  suggestions: Array<{
    author_name: string;
    topic_title: string | null;
    content: string;
  }>;
  evaluations: Array<{
    participant_id: string;
    name: string;
    position: string;
    score: number;
    comment: string;
  }>;
};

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

let cachedLogoDataUrl: string | null = null;

async function getLogoDataUrl(): Promise<string> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  const bytes = await readFile(path.join(ASSETS_DIR, "thome-inspector-logo.jpg"));
  cachedLogoDataUrl = `data:image/jpeg;base64,${bytes.toString("base64")}`;
  return cachedLogoDataUrl;
}

function sectionHeader(title: string) {
  return {
    text: title,
    fontSize: 12.5,
    bold: true,
    color: "#203744",
    margin: [0, 14, 0, 6],
  };
}

function buildSimpleTable(headers: string[], rows: string[][], widths: Array<string | number>) {
  const headerRow = headers.map((h) => ({
    text: h,
    bold: true,
    fillColor: "#eef4f5",
    color: "#203744",
    fontSize: 9.5,
  }));
  const bodyRows =
    rows.length > 0
      ? rows.map((row) => row.map((cell) => ({ text: cell || "—", fontSize: 9.5, color: "#203744" })))
      : [
          [
            {
              text: "ยังไม่มีข้อมูล",
              colSpan: headers.length,
              color: "#536873",
              fontSize: 9.5,
            },
            ...Array.from({ length: headers.length - 1 }, () => ({ text: "" })),
          ],
        ];

  return {
    table: {
      headerRows: 1,
      widths,
      body: [headerRow, ...bodyRows],
    },
    layout: "meetingGrid",
    margin: [0, 0, 0, 8],
  };
}

export async function renderMeetingReportPdf(
  data: MeetingExportPayload,
  scores: boolean,
): Promise<Buffer> {
  const { meeting: m, participants: p, topics: t, suggestions: s, evaluations: e } = data;
  const logoDataUrl = await getLogoDataUrl();

  const attendedParticipants = p.filter((participant) => participant.checked_in_at);
  const attendedIds = new Set(attendedParticipants.map((participant) => participant.id));
  const attendedEvaluations = e.filter(
    (evaluation) => attendedIds.has(evaluation.participant_id) && !isEvaluationExemptPosition(evaluation.position),
  );

  const metaPairs: Array<[string, string]> = [
    ["ผู้รายงาน", m.owner_name || "—"],
    ["หัวข้อประชุม", m.title || "—"],
    ["วันที่ออกเอกสาร", dateLabel(m.created_at)],
    ["วันที่ประชุม", dateLabel(m.starts_at)],
    ["เวลา", `${dateLabel(m.starts_at, true)} น.`],
    ["สถานที่", m.location || "—"],
    ["ประธาน", m.chair || "—"],
    ["สถานะข้อมูล", m.demo ? "ข้อมูลตัวอย่าง" : "บันทึกจริง"],
  ];

  const metaBody = [];
  for (let i = 0; i < metaPairs.length; i += 2) {
    const left = metaPairs[i]!;
    const right = metaPairs[i + 1];
    metaBody.push([
      { text: left[0], color: "#536873", fontSize: 9.5 },
      { text: left[1], bold: true, color: "#203744", fontSize: 9.5 },
      { text: right ? right[0] : "", color: "#536873", fontSize: 9.5 },
      { text: right ? right[1] : "", bold: true, color: "#203744", fontSize: 9.5 },
    ]);
  }

  const content: unknown[] = [
    {
      columns: [
        { image: logoDataUrl, width: 42 },
        {
          stack: [
            { text: "T.HOME MEETING", bold: true, fontSize: 13, color: "#12797e" },
            { text: "MEETING MINUTES", fontSize: 9, color: "#536873" },
          ],
          margin: [10, 4, 0, 0],
        },
      ],
      margin: [0, 0, 0, 8],
    },
    {
      canvas: [{ type: "line", x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1.5, lineColor: "#12797e" }],
      margin: [0, 0, 0, 10],
    },
    { text: m.title, bold: true, fontSize: 16, color: "#203744", margin: [0, 0, 0, 8] },
    {
      table: {
        widths: [78, "*", 78, "*"],
        body: metaBody,
      },
      layout: "salarySlipBox",
      margin: [0, 0, 0, 10],
    },
    {
      table: {
        widths: ["*"],
        body: [
          [
            {
              stack: [
                { text: "หัวข้อการประชุมครั้งนี้", bold: true, fontSize: 9.5, color: "#203744", margin: [0, 0, 0, 3] },
                { text: m.notes || "—", fontSize: 9.5, color: "#203744" },
              ],
            },
          ],
        ],
      },
      layout: "salarySlipBox",
      margin: [0, 0, 0, 8],
    },
    {
      text: `สรุป: หัวข้อทั้งหมด ${t.length}  ·  ปิดแล้ว ${t.filter((x) => x.status === "approved").length}  ·  ติดตามผล ${t.filter((x) => x.status === "followup").length}  ·  ข้อเสนอแนะ ${s.length}`,
      fontSize: 9.5,
      color: "#536873",
      margin: [0, 0, 0, 6],
    },
    sectionHeader("ผู้เข้าประชุม / Attendance"),
    buildSimpleTable(
      ["ชื่อ", "ตำแหน่ง"],
      attendedParticipants.map((x) => [x.name, x.position]),
      ["*", "*"],
    ),
    sectionHeader("หัวข้อประชุมและมติ"),
    ...(t.length > 0
      ? t.map((topic, index) => ({
          stack: [
            { text: `${index + 1}. ${topic.title}`, bold: true, fontSize: 10, color: "#203744" },
            {
              text: `ผู้เสนอ ${topic.proposer_name} · ${TOPIC_STATUS_LABELS[topic.status] ?? topic.status}`,
              fontSize: 8.5,
              color: "#536873",
              margin: [0, 1, 0, 2],
            },
            ...(topic.details ? [{ text: topic.details, fontSize: 9.5, color: "#203744", margin: [0, 0, 0, 2] }] : []),
            {
              text: [
                { text: "มติ: ", bold: true },
                { text: topic.resolution || "ยังไม่บันทึกมติ" },
              ],
              fontSize: 9.5,
              color: "#203744",
            },
          ],
          margin: [0, 0, 0, 8],
          unbreakable: true,
        }))
      : [{ text: "ยังไม่มีหัวข้อ", fontSize: 9.5, color: "#536873", margin: [0, 0, 0, 8] }]),
    sectionHeader("ข้อเสนอแนะ"),
    buildSimpleTable(
      ["ผู้เสนอ", "หัวข้อที่เกี่ยวข้อง", "ข้อเสนอแนะ"],
      s.map((x) => [x.author_name, x.topic_title ?? "ทั่วไป", x.content]),
      [110, 130, "*"],
    ),
    sectionHeader("REMARK: หมายเหตุการประชุมครั้งถัดไป"),
    {
      text: m.next_meeting_note || "—",
      fontSize: 9.5,
      color: "#203744",
      margin: [0, 0, 0, 12],
    },
  ];

  if (scores) {
    content.push(
      {
        text: "ผลประเมินรายบุคคล — สำหรับหัวหน้า",
        fontSize: 12.5,
        bold: true,
        color: "#203744",
        pageBreak: "before",
        margin: [0, 0, 0, 8],
      },
      buildSimpleTable(
        ["ชื่อ", "คะแนน / 10", "เกรด", "ความเห็น"],
        attendedEvaluations.map((ev) => {
          const score = Number(ev.score || 0);
          return [ev.name, String(score), grade(score), ev.comment || "—"];
        }),
        [130, 65, 70, "*"],
      ),
    );
  }

  const definition = {
    pageSize: "A4",
    pageMargins: [40, 40, 40, 44],
    defaultStyle: {
      font: "Prompt",
      fontSize: 10,
      lineHeight: 1.35,
      color: "#203744",
    },
    footer: (currentPage: number, pageCount: number) => ({
      text: `T.HOME MEETING · หน้า ${currentPage} / ${pageCount}`,
      alignment: "right",
      fontSize: 8.5,
      color: "#536873",
      margin: [40, 8, 40, 0],
    }),
    content,
  };

  return createPdfMakeBuffer(definition);
}
