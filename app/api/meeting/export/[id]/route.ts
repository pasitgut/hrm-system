import { NextRequest, NextResponse } from "next/server";
import { createDocumentExportClient } from "@hrm/service-clients";
import ExcelJS from "exceljs";
import { z } from "zod";
import { launchChromium } from "@/lib/meeting/chromium";
import {
  dateLabel,
  evaluationScore,
  grade,
  isEvaluationExemptPosition,
  statuses,
} from "@/lib/meeting/domain";
import { reportHtml } from "@/lib/meeting/report";
import {
  ApiError,
  failed,
  meetingData,
  meetingManager,
  ownedMeeting,
} from "@/lib/meeting/server";
import type { MeetingData } from "@/lib/meeting/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const u = await meetingManager(req);
    if (!u.canViewMeetings)
      throw new ApiError(403, "บัญชีนี้ไม่มีสิทธิ์ดูข้อมูลการประชุม");
    const id = z.string().uuid().parse((await ctx.params).id);
    const scores = req.nextUrl.searchParams.get("scores") === "1";
    if (scores && !u.canEvaluate)
      throw new ApiError(403, "สิทธิ์นี้ไม่สามารถดูผลประเมินได้");
    await ownedMeeting(id);
    const d = (await meetingData(id, u.canEvaluate)) as MeetingData;
    const attendedIds = new Set(
      d.participants
        .filter((participant) => participant.checked_in_at)
        .map((participant) => participant.id),
    );
    const attendedEvaluations = d.evaluations.filter(
      (evaluation) =>
        attendedIds.has(evaluation.participant_id) &&
        !isEvaluationExemptPosition(evaluation.position),
    );
    const format = req.nextUrl.searchParams.get("format") ?? "xlsx";
    const name = `T.HOME-${id.slice(0, 8)}`;

    // Phase 2: Delegate PDF & XLSX rendering to document-export-service (Zero Chromium) when configured.
    const exportServiceUrl = process.env.EXPORT_SERVICE_URL?.trim();
    if (exportServiceUrl && (format === "pdf" || format === "xlsx")) {
      const client = createDocumentExportClient({
        baseUrl: exportServiceUrl,
        internalSecret: process.env.INTERNAL_SERVICE_SECRET?.trim(),
      });
      const requestId = req.headers.get("x-request-id") ?? undefined;
      const upstream = await client.renderMeetingReport({ format, scores, fileName: name, data: d }, requestId);
      return new NextResponse(upstream.body, {
        status: 200,
        headers: {
          "Content-Type":
            upstream.headers.get("content-type")
            ?? (format === "pdf"
              ? "application/pdf"
              : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
          "Content-Disposition": `attachment; filename="${name}.${format}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (format === "xlsx") {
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
      const m = d.meeting;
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
        d.participants
          .filter((p) => p.checked_in_at)
          .map((p) => [p.name, p.position]),
      );
      add(
        "หัวข้อประชุม",
        ["ผู้เสนอ", "หัวข้อ", "รายละเอียด", "มติ", "สถานะ"],
        d.topics.map((t) => [
          t.proposer_name,
          t.title,
          t.details,
          t.resolution,
          statuses[t.status],
        ]),
      );
      add(
        "ข้อเสนอแนะ",
        ["ผู้เสนอ", "หัวข้อที่เกี่ยวข้อง", "ข้อเสนอแนะ"],
        d.suggestions.map((s) => [
          s.author_name,
          s.topic_title ?? "ทั่วไป",
          s.content,
        ]),
      );
      if (scores)
        add(
          "ประเมินผล",
          ["ชื่อ", "คะแนน / 10", "เกรด", "ความเห็น"],
          attendedEvaluations.map((e) => [
            e.name,
            evaluationScore(e),
            grade(evaluationScore(e)),
            e.comment,
          ]),
        );
      const buffer = await wb.xlsx.writeBuffer();
      return new NextResponse(new Uint8Array(buffer), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${name}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }
    const html = await reportHtml(d, scores);
    if (format === "html")
      return new NextResponse(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
        },
      });
    if (format !== "pdf") throw new ApiError(400, "รูปแบบไฟล์ไม่ถูกต้อง");
    const browser = await launchChromium();
    try {
      const page = await browser.newPage();
      await page.route("**/*", (route) =>
        route.request().url().startsWith("data:")
          ? route.continue()
          : route.abort(),
      );
      await page.setContent(html);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          Array.from(document.images, (image) => image.decode()),
        );
      });
      const pdf = await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "15mm", bottom: "15mm", left: "14mm", right: "14mm" },
      });
      return new NextResponse(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${name}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    } finally {
      await browser.close();
    }
  } catch (e) {
    return failed(e);
  }
}
