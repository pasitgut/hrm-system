import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { launchChromium } from "@/lib/meeting/chromium";
import { reportHtml } from "@/lib/meeting/report";
import type { MeetingData } from "@/lib/meeting/types";

const sampleMeeting = {
  meeting: {
    title: "ประชุม & ติดตามงาน",
    notes: "หมายเหตุ <script>alert(1)</script>",
    next_meeting_note: "ติดตามแก้แบบ\nนำเสนอรอบหน้า",
    starts_at: "2026-10-12T02:00:00.000Z",
    created_at: "2026-10-10T05:00:00.000Z",
    location: "ห้องประชุม",
    chair: "ประธาน",
    owner_name: "ผู้รายงาน",
    demo: false,
  },
  participants: [],
  topics: [],
  suggestions: [],
  evaluations: [],
} as unknown as MeetingData;

describe("lib/meeting/report", () => {
  it("minutes export omits project and escapes free text", async () => {
    const html = await reportHtml(sampleMeeting, false);

    expect(html).not.toMatch(/โครงการ/);
    expect(html).toMatch(/ผู้รายงาน/);
    expect(html).toMatch(/วันที่ออกเอกสาร/);
    expect(html).toMatch(/REMARK: หมายเหตุการประชุมครั้งถัดไป/);
    expect(html).toMatch(/หมายเหตุ &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    expect(html).toMatch(/ติดตามแก้แบบ<br>นำเสนอรอบหน้า/);

    const logo = (
      await readFile(
        path.join(process.cwd(), "public/images/thome-inspector-logo.jpg"),
      )
    ).toString("base64");
    expect(html).toContain(`src="data:image/jpeg;base64,${logo}"`);
    expect(html).toContain('alt="โลโก้ T. HOME Inspector"');
    expect(html).not.toMatch(/พื้นที่โลโก้/);
    expect(html).not.toMatch(/<script>alert\(1\)<\/script>/);
  });

  it("minutes export lists only participants who checked in", async () => {
    const data = {
      ...sampleMeeting,
      participants: [
        {
          id: "attended",
          meeting_id: "meeting",
          employee_id: "employee-1",
          name: "ผู้เข้าร่วมแล้ว",
          position: "ช่างตรวจ",
          checked_in_at: "2026-10-12T02:00:00.000Z",
        },
        {
          id: "absent",
          meeting_id: "meeting",
          employee_id: "employee-2",
          name: "ผู้ไม่ได้เข้าร่วม",
          position: "ช่างตรวจ",
          checked_in_at: null,
        },
      ],
    } as unknown as MeetingData;

    const html = await reportHtml(data, false);
    const attendance = html
      .split("ผู้เข้าประชุม / Attendance")[1]
      ?.split("<h2>")[0];

    expect(attendance).toBeTruthy();
    expect(attendance).toMatch(/ผู้เข้าร่วมแล้ว/);
    expect(attendance).toMatch(/ช่างตรวจ/);
    expect(attendance).not.toMatch(/ผู้ไม่ได้เข้าร่วม/);
    expect(attendance).not.toMatch(/ยังไม่ลงชื่อ/);
    expect(attendance).not.toMatch(/ลงชื่อเข้าร่วม|\d{1,2}:\d{2}|น\./);
  });

  it("PDF document renders its embedded logo without network access", async () => {
    const html = await reportHtml(sampleMeeting, false);
    const originalTmpDir = process.env.TMPDIR;
    if (originalTmpDir && originalTmpDir.length > 50) {
      process.env.TMPDIR = "/tmp";
    }
    let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;

    try {
      browser = await launchChromium();
      const page = await browser.newPage();
      await page.route("**/*", (route) =>
        route.request().url().startsWith("data:")
          ? route.continue()
          : route.abort(),
      );
      await page.setContent(html);
      const logo = page.locator("img.logo");
      await logo.evaluate((image) => (image as HTMLImageElement).decode());
      expect(
        await logo.evaluate((image) => (image as HTMLImageElement).naturalWidth),
      ).toBe(1280);

      const pdf = await page.pdf({ format: "A4", printBackground: true });
      expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    } finally {
      await browser?.close();
      if (originalTmpDir === undefined) {
        delete process.env.TMPDIR;
      } else {
        process.env.TMPDIR = originalTmpDir;
      }
    }
  }, 30_000);
});
