import { describe, expect, it } from "bun:test";
import { createDocumentExportApp } from "../src/app";

const INTERNAL_SECRET = "export-test-secret";

const SAMPLE_MEETING_DATA = {
  meeting: {
    id: "11111111-2222-3333-4444-555555555555",
    title: "ประชุมสรุปงานประจำสัปดาห์ (ทดสอบภาษาไทย)",
    notes: "ทบทวนความคืบหน้าโครงการและคุณภาพรายงานตรวจบ้าน",
    next_meeting_note: "ติดตามแผนงานเฟสถัดไปวันจันทร์หน้า",
    starts_at: "2026-06-15T09:00:00+07:00",
    created_at: "2026-06-15T08:30:00+07:00",
    location: "ห้องประชุมชั้น 2",
    chair: "คุณสมชาย ใจดี",
    owner_name: "คุณวิภา พัฒนา",
    demo: false,
  },
  participants: [
    { id: "p-1", name: "กิตติ ตรวจบ้าน", position: "วิศวกร", checked_in_at: "2026-06-15T08:55:00+07:00" },
    { id: "p-2", name: "สมชาย ใจดี", position: "CEO", checked_in_at: "2026-06-15T08:58:00+07:00" },
  ],
  topics: [
    {
      title: "ปรับปรุงมาตรฐานรายงานตรวจบ้าน",
      details: "เพิ่มรายละเอียดภาพถ่ายและลดเวลาจัดส่งรายงาน",
      resolution: "อนุมัติเริ่มใช้งานรอบตรวจถัดไป",
      status: "approved" as const,
      proposer_name: "กิตติ ตรวจบ้าน",
    },
  ],
  suggestions: [
    {
      author_name: "กิตติ ตรวจบ้าน",
      topic_title: "ปรับปรุงมาตรฐานรายงานตรวจบ้าน",
      content: "ควรมีแม่แบบสรุปจุดแก้ไขให้ลูกค้าอ่านง่ายขึ้น",
    },
  ],
  evaluations: [
    { participant_id: "p-1", name: "กิตติ ตรวจบ้าน", position: "วิศวกร", score: 9, comment: "เตรียมข้อมูลดีมาก" },
    { participant_id: "p-2", name: "สมชาย ใจดี", position: "CEO", score: 10, comment: "exempt" },
  ],
};

describe("document-export-service (Zero Chromium)", () => {
  const app = createDocumentExportApp({
    disableRequestLogs: true,
    internalSecret: () => INTERNAL_SECRET,
  });

  it("reports chromiumFree health status", async () => {
    const res = await app.handle(new Request("http://localhost/health"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      status: "ok",
      service: "document-export-service",
      fontsLoaded: true,
      chromiumFree: true,
    });
  });

  it("rejects unauthorized internal render calls", async () => {
    const res = await app.handle(
      new Request("http://localhost/v1/render/meeting-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: "pdf", scores: false, data: SAMPLE_MEETING_DATA }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it("renders Thai meeting report PDF via pdfmake without Playwright Chromium", async () => {
    const res = await app.handle(
      new Request("http://localhost/v1/render/meeting-report", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${INTERNAL_SECRET}`,
        },
        body: JSON.stringify({ format: "pdf", scores: true, data: SAMPLE_MEETING_DATA }),
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    const bytes = new Uint8Array(await res.arrayBuffer());
    const header = new TextDecoder().decode(bytes.slice(0, 5));
    expect(header).toBe("%PDF-");
    expect(bytes.byteLength).toBeGreaterThan(5_000);
  });

  it("renders meeting report XLSX via ExcelJS", async () => {
    const res = await app.handle(
      new Request("http://localhost/v1/render/meeting-report", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${INTERNAL_SECRET}`,
        },
        body: JSON.stringify({ format: "xlsx", scores: true, data: SAMPLE_MEETING_DATA }),
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml.sheet");
    const bytes = new Uint8Array(await res.arrayBuffer());
    // XLSX is a ZIP archive starting with 'PK'
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });

  it("renders generic pdfmake definitions with Thai fonts", async () => {
    const res = await app.handle(
      new Request("http://localhost/v1/render/pdfmake", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${INTERNAL_SECRET}`,
        },
        body: JSON.stringify({
          fileName: "test-thai.pdf",
          definition: {
            defaultStyle: { font: "THSarabunNew", fontSize: 16 },
            content: [{ text: "ทดสอบส่งออกเอกสารภาษาไทยผ่าน document-export-service" }],
          },
        }),
      }),
    );

    expect(res.status).toBe(200);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});
