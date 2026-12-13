import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  dateLabel,
  grade,
  evaluationScore,
  isEvaluationExemptPosition,
  statuses,
} from "./domain";
import type { MeetingData } from "./types";

const esc = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

export async function reportHtml(data: MeetingData, scores: boolean) {
  const {
    meeting: m,
    participants: p,
    topics: t,
    suggestions: s,
    evaluations: e,
  } = data;
  const attendedParticipants = p.filter(
    (participant) => participant.checked_in_at,
  );
  const attendedParticipantIds = new Set(
    attendedParticipants.map((participant) => participant.id),
  );
  const attendedEvaluations = e.filter(
    (evaluation) =>
      attendedParticipantIds.has(evaluation.participant_id) &&
      !isEvaluationExemptPosition(evaluation.position),
  );
  // Phase 4: assets ship with the service (assets/ at the service root);
  // monolith public/ paths remain a fallback for local dev from repo root.
  const assetCandidates = [
    path.join(import.meta.dir, "../../assets/fonts/Prompt-Regular.ttf"),
    path.join(process.cwd(), "public/fonts/Prompt-Regular.ttf"),
    path.join(process.cwd(), "services/meeting-service/assets/fonts/Prompt-Regular.ttf"),
  ];
  const logoCandidates = [
    path.join(import.meta.dir, "../../assets/images/thome-inspector-logo.jpg"),
    path.join(process.cwd(), "public/images/thome-inspector-logo.jpg"),
    path.join(process.cwd(), "services/meeting-service/assets/images/thome-inspector-logo.jpg"),
  ];
  const readFirst = async (candidates: string[]) => {
    let lastError: unknown;
    for (const candidate of candidates) {
      try {
        return await readFile(candidate);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  };
  const [fontData, logoData] = await Promise.all([
    readFirst(assetCandidates),
    readFirst(logoCandidates),
  ]);
  const font = fontData.toString("base64");
  const logo = logoData.toString("base64");
  const table = (heads: string[], rows: unknown[][]) =>
    `<table><thead><tr>${heads.map((x) => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${heads.length}">ยังไม่มีข้อมูล</td></tr>`}</tbody></table>`;
  const docFields = [
    ["ผู้รายงาน", m.owner_name],
    ["หัวข้อประชุม", m.title],
    ["วันที่ออกเอกสาร", dateLabel(m.created_at)],
    ["วันที่ประชุม", dateLabel(m.starts_at)],
    ["เวลา", `${dateLabel(m.starts_at, true)} น.`],
    ["สถานที่", m.location],
    ["ประธาน", m.chair],
  ]
    .map(
      ([label, value]) =>
        `<div class="doc-field"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`,
    )
    .join("");
  const lineBreaks = (v: string) => esc(v).replace(/\r?\n/g, "<br>");
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(m.title)}</title><style>
    @font-face{font-family:Prompt;src:url(data:font/ttf;base64,${font})}*{box-sizing:border-box}body{font-family:Prompt,sans-serif;color:#203744;font-size:11px;line-height:1.7;max-width:920px;margin:32px auto;padding:16px}h1{font-size:23px;line-height:1.4;margin:14px 0 8px}h2{font-size:15px;margin:24px 0 8px;padding-bottom:4px;border-bottom:1px solid #d9e4e7}header{display:flex;align-items:center;gap:14px;border-bottom:2px solid #12797e;padding-bottom:12px}.brand-copy strong{display:block;font-size:14px}.brand-copy span{color:#536873;font-size:10px}.logo{width:48px;height:48px;object-fit:contain;flex:none;display:block}.doc-fields{display:grid;grid-template-columns:1fr 1fr;border:1px solid #d9e4e7;margin:12px 0 20px}.doc-field{display:flex;gap:10px;min-width:0;padding:7px 9px;border-bottom:1px solid #d9e4e7}.doc-field:nth-last-child(-n+2){border-bottom:0}.doc-field span{width:110px;flex:none;color:#536873}.doc-field strong{font-weight:500;overflow-wrap:anywhere}.doc-notes{padding:8px 9px;border:1px solid #d9e4e7;margin:8px 0 18px}.doc-notes strong{display:block;margin-bottom:3px}.doc-notes p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.summary{padding:8px 0;color:#536873}.summary strong{color:#203744}.summary span{padding:0 5px}.table{width:100%;border-collapse:collapse;margin-bottom:16px}table{width:100%;border-collapse:collapse;margin-bottom:16px}th{text-align:left;background:#eef4f5}th,td{padding:8px;border-bottom:1px solid #d9e4e7;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}tr{break-inside:avoid}.topic{padding:10px 0;border-bottom:1px solid #d9e4e7;break-inside:avoid}.topic p{margin:4px 0}.muted{color:#536873}.notice{padding:9px;background:#f1f6f7}.next-meeting{min-height:48px;padding:7px 2px;border-bottom:1px solid #d9e4e7;white-space:pre-wrap;overflow-wrap:anywhere}footer{margin-top:26px;font-size:10px;color:#536873}button{padding:10px 18px;font-family:inherit;background:#12797e;color:white;border:0;cursor:pointer}@media print{body{margin:0;padding:0}button{display:none}thead{display:table-header-group}h2{break-after:avoid}.doc-fields,.doc-notes{break-inside:avoid}.evaluation-section{break-before:page;page-break-before:always}}
    </style></head><body><button onclick="window.print()">พิมพ์ / บันทึก PDF</button><header><img class="logo" src="data:image/jpeg;base64,${logo}" alt="โลโก้ T. HOME Inspector"><div class="brand-copy"><strong>T.HOME MEETING</strong><span>MEETING MINUTES</span></div></header><h1>${esc(m.title)}</h1>${m.demo ? '<p class="notice">เอกสารนี้เป็นข้อมูลตัวอย่าง</p>' : ""}<section class="doc-fields">${docFields}</section><section class="doc-notes"><strong>หัวข้อการประชุมครั้งนี้</strong><p>${lineBreaks(m.notes || "—")}</p></section><p class="summary"><strong>สรุป</strong><span>หัวข้อทั้งหมด ${t.length}</span>·<span>ปิดแล้ว ${t.filter((x) => x.status === "approved").length}</span>·<span>ติดตามผล ${t.filter((x) => x.status === "followup").length}</span>·<span>ข้อเสนอแนะ ${s.length}</span></p><h2>ผู้เข้าประชุม / Attendance</h2>${table(
      ["ชื่อ", "ตำแหน่ง"],
      attendedParticipants.map((x) => [x.name, x.position]),
    )}<h2>หัวข้อประชุมและมติ</h2>${t.length ? t.map((x, i) => `<section class="topic"><strong>${i + 1}. ${esc(x.title)}</strong><p class="muted">ผู้เสนอ ${esc(x.proposer_name)} · ${statuses[x.status]}</p><p>${lineBreaks(x.details)}</p><p><strong>มติ:</strong> ${lineBreaks(x.resolution || "ยังไม่บันทึกมติ")}</p></section>`).join("") : "<p>ยังไม่มีหัวข้อ</p>"}<h2>ข้อเสนอแนะ</h2>${table(
      ["ผู้เสนอ", "หัวข้อที่เกี่ยวข้อง", "ข้อเสนอแนะ"],
      s.map((x) => [x.author_name, x.topic_title ?? "ทั่วไป", x.content]),
    )}<h2>REMARK: หมายเหตุการประชุมครั้งถัดไป</h2><div class="next-meeting">${lineBreaks(m.next_meeting_note || "")}</div>${
      scores
        ? `<section class="evaluation-section"><h2>ผลประเมินรายบุคคล — สำหรับหัวหน้า</h2>${table(
            [
              "ชื่อ",
              "คะแนน / 10",
              "เกรด",
              "ความเห็น",
            ],
            attendedEvaluations
              .slice()
              .sort(
                (a, b) =>
                  evaluationScore(b) - evaluationScore(a),
              )
              .map((x) => [
                x.name,
                evaluationScore(x),
                grade(evaluationScore(x)),
                x.comment,
              ]),
          )}</section>`
        : ""
    }<footer>สร้างจาก T.HOME MEETING · ${dateLabel(new Date())} ${dateLabel(new Date(), true)} น.</footer></body></html>`;
}
