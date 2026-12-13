import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as APP_GET, POST as APP_POST } from "@/app/api/meeting/app/[[...path]]/route";
import { GET } from "@/app/api/meeting/export/[id]/route";
import { POST as JOIN_POST } from "@/app/api/meeting/join/[token]/route";
import { encodePermissionsForStorage } from "@/lib/auth/permissions";
import { EXECUTIVE_DEFAULT_PERMISSIONS, type Role } from "@/lib/auth/roles";
import { COOKIE_NAME, createSessionToken } from "@/lib/auth/session";
import { closeDb, resetDb } from "@/tests/setup/db";
import { createEmployee, createUser } from "@/tests/setup/factories";

function exportCtx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function exportRequest(id: string, options: { token?: string; query?: string } = {}) {
  const { token, query } = options;
  const headers: Record<string, string> = {};
  if (token) headers.cookie = `${COOKIE_NAME}=${token}`;
  const url = `http://localhost/api/meeting/export/${id}${query ? `?${query}` : ""}`;
  return new NextRequest(url, { headers });
}

async function createTokenFor(role: Role, permissions?: string[]) {
  const { user, employee } = await createUser({
    role,
    ...(permissions ? { permissions } : {}),
  });
  const token = await createSessionToken({
    sub: user.id,
    employeeId: employee!.id,
    email: user.email,
    role,
  });
  return { token, user, employee: employee! };
}

async function seedMeetingForExport() {
  const { token: hrToken } = await createTokenFor("hr");
  const { token: execToken } = await createTokenFor(
    "executive",
    encodePermissionsForStorage(EXECUTIVE_DEFAULT_PERMISSIONS),
  );
  const { token: employeeToken } = await createTokenFor("employee");
  const { token: noEvalToken } = await createTokenFor(
    "employee",
    encodePermissionsForStorage(["meetings.view", "meetings.manage"]),
  );

  const emp = await createEmployee({ firstName: "วิศกร", lastName: "รายงานดี" });

  const createRes = await APP_POST(
    new NextRequest("http://localhost/api/meeting/app/meetings", {
      method: "POST",
      headers: {
        cookie: `${COOKIE_NAME}=${hrToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        title: "ประชุมส่งออกรายงาน <script>alert(1)</script>",
        notes: "หมายเหตุ & รายละเอียด <img src=x onerror=alert(1)>",
        nextMeetingNote: "ติดตามงานรอบหน้า",
        startsAt: "2026-10-12T02:00:00.000Z",
        location: "ห้องประชุมหลัก",
        employeeIds: [emp.id],
        chairEmployeeIds: [emp.id],
      }),
    }),
    { params: Promise.resolve({ path: ["meetings"] }) },
  );
  expect(createRes.status).toBe(201);
  const { id: meetingId } = await createRes.json();

  // Open registration
  await APP_POST(
    new NextRequest(`http://localhost/api/meeting/app/meetings/${meetingId}/actions`, {
      method: "POST",
      headers: {
        cookie: `${COOKIE_NAME}=${hrToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ kind: "registration", open: true }),
    }),
    { params: Promise.resolve({ path: ["meetings", meetingId, "actions"] }) },
  );

  const detail = await (
    await APP_GET(
      new NextRequest(`http://localhost/api/meeting/app/meetings/${meetingId}`, {
        headers: { cookie: `${COOKIE_NAME}=${hrToken}` },
      }),
      { params: Promise.resolve({ path: ["meetings", meetingId] }) },
    )
  ).json();
  const participantId = detail.participants[0].id as string;
  const shareToken = detail.meeting.share_token as string;

  // Check in participant
  const checkinRes = await JOIN_POST(
    new NextRequest(`http://localhost/api/meeting/join/${shareToken}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "checkin", participantId }),
    }),
    { params: Promise.resolve({ token: shareToken }) },
  );
  expect(checkinRes.status).toBe(200);

  // Add a topic and evaluation
  await APP_POST(
    new NextRequest(`http://localhost/api/meeting/app/meetings/${meetingId}/actions`, {
      method: "POST",
      headers: {
        cookie: `${COOKIE_NAME}=${hrToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        kind: "topic",
        participantId,
        title: "สรุปผลการตรวจประจำเดือน",
        details: "ตรวจครบทุกหลัง",
        resolution: "ผ่านมาตรฐาน",
        status: "approved",
      }),
    }),
    { params: Promise.resolve({ path: ["meetings", meetingId, "actions"] }) },
  );

  await APP_POST(
    new NextRequest(`http://localhost/api/meeting/app/meetings/${meetingId}/actions`, {
      method: "POST",
      headers: {
        cookie: `${COOKIE_NAME}=${execToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        kind: "evaluation",
        participantId,
        score: 9,
        comment: "ดีเยี่ยม",
      }),
    }),
    { params: Promise.resolve({ path: ["meetings", meetingId, "actions"] }) },
  );

  return {
    meetingId: meetingId as string,
    hrToken,
    execToken,
    employeeToken,
    noEvalToken,
  };
}

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await closeDb();
});

describe("GET /api/meeting/export/[id]", () => {
  it("enforces authentication, view permission, and evaluation permission for scores=1", async () => {
    const { meetingId, hrToken, execToken, employeeToken, noEvalToken } =
      await seedMeetingForExport();

    // Unauthenticated -> 401
    const unauthRes = await GET(exportRequest(meetingId), exportCtx(meetingId));
    expect(unauthRes.status).toBe(401);

    // Employee without meeting permissions -> 403
    const empRes = await GET(
      exportRequest(meetingId, { token: employeeToken }),
      exportCtx(meetingId),
    );
    expect(empRes.status).toBe(403);

    // User without meetings.evaluate can export without scores, but gets 403 for scores=1
    const noEvalOk = await GET(
      exportRequest(meetingId, { token: noEvalToken, query: "format=html" }),
      exportCtx(meetingId),
    );
    expect(noEvalOk.status).toBe(200);

    const noEvalScores = await GET(
      exportRequest(meetingId, { token: noEvalToken, query: "format=html&scores=1" }),
      exportCtx(meetingId),
    );
    expect(noEvalScores.status).toBe(403);

    // HR and executive get 200 with scores=1
    const hrScores = await GET(
      exportRequest(meetingId, { token: hrToken, query: "format=html&scores=1" }),
      exportCtx(meetingId),
    );
    expect(hrScores.status).toBe(200);
    expect(await hrScores.text()).toContain("ผลประเมินรายบุคคล");

    const execScores = await GET(
      exportRequest(meetingId, { token: execToken, query: "format=html&scores=1" }),
      exportCtx(meetingId),
    );
    expect(execScores.status).toBe(200);
    expect(await execScores.text()).toContain("ผลประเมินรายบุคคล");
  });

  it("exports a valid ExcelJS .xlsx workbook with PK zip magic header", async () => {
    const { meetingId, hrToken } = await seedMeetingForExport();

    const res = await GET(
      exportRequest(meetingId, { token: hrToken, query: "format=xlsx&scores=1" }),
      exportCtx(meetingId),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );

    const arrayBuffer = await res.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    // ZIP magic bytes "PK"
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(arrayBuffer);
    const sheetNames = workbook.worksheets.map((sheet) => sheet.name);
    expect(sheetNames).toEqual([
      "การประชุม",
      "ผู้เข้าประชุม",
      "หัวข้อประชุม",
      "ข้อเสนอแนะ",
      "ประเมินผล",
    ]);

    const evalSheet = workbook.getWorksheet("ประเมินผล");
    expect(evalSheet?.getRow(2).values).toContain("ดีเยี่ยม");
  });

  it("exports HTML with CSP header and escaped content", async () => {
    const { meetingId, hrToken } = await seedMeetingForExport();

    const res = await GET(
      exportRequest(meetingId, { token: hrToken, query: "format=html" }),
      exportCtx(meetingId),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");

    const html = await res.text();
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
  });

  // Phase 4: PDF is rendered by document-export-service (pdfmake), never by
  // a local Chromium. Without EXPORT_SERVICE_URL the handler must fail
  // loudly (502) instead of booting a browser; rendering itself is covered
  // by document-export-service tests.
  it("fails PDF export with 502 when document-export-service is not configured", async () => {
    const { meetingId, hrToken } = await seedMeetingForExport();
    const originalExportUrl = process.env.EXPORT_SERVICE_URL;
    delete process.env.EXPORT_SERVICE_URL;
    try {
      const res = await GET(
        exportRequest(meetingId, { token: hrToken, query: "format=pdf" }),
        exportCtx(meetingId),
      );
      expect(res.status).toBe(502);
      expect(((await res.json()) as { error: string }).error).toContain(
        "document-export-service",
      );
    } finally {
      if (originalExportUrl === undefined) {
        delete process.env.EXPORT_SERVICE_URL;
      } else {
        process.env.EXPORT_SERVICE_URL = originalExportUrl;
      }
    }
  });
});
