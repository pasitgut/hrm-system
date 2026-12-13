import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as APP_GET, POST as APP_POST } from "@/app/api/meeting/app/[[...path]]/route";
import { GET, POST } from "@/app/api/meeting/join/[token]/route";
import { COOKIE_NAME, createSessionToken } from "@/lib/auth/session";
import { closeDb, resetDb } from "@/tests/setup/db";
import { createEmployee, createUser } from "@/tests/setup/factories";

function joinCtx(token: string) {
  return { params: Promise.resolve({ token }) };
}

function joinRequest(
  token: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
  } = {},
) {
  const { method = "GET", body, cookie } = options;
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`http://localhost/api/meeting/join/${token}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function setupActiveMeeting() {
  const { user, employee: hrEmp } = await createUser({ role: "hr" });
  const hrToken = await createSessionToken({
    sub: user.id,
    employeeId: hrEmp!.id,
    email: user.email,
    role: "hr",
  });

  const emp1 = await createEmployee({ firstName: "อารี", lastName: "เข้าประชุม" });
  const emp2 = await createEmployee({ firstName: "บดินทร์", lastName: "มาสาย" });

  const createRes = await APP_POST(
    new NextRequest("http://localhost/api/meeting/app/meetings", {
      method: "POST",
      headers: {
        cookie: `${COOKIE_NAME}=${hrToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        title: "ประชุมทีมภาคสนาม",
        notes: "วาระประจำสัปดาห์",
        nextMeetingNote: "",
        startsAt: "2026-10-12T02:00:00.000Z",
        location: "ห้องประชุม 2",
        employeeIds: [emp1.id, emp2.id],
        chairEmployeeIds: [emp1.id],
      }),
    }),
    { params: Promise.resolve({ path: ["meetings"] }) },
  );
  expect(createRes.status).toBe(201);
  const { id: meetingId } = await createRes.json();

  const openRes = await APP_POST(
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
  expect(openRes.status).toBe(200);

  const detail = await (
    await APP_GET(
      new NextRequest(`http://localhost/api/meeting/app/meetings/${meetingId}`, {
        headers: { cookie: `${COOKIE_NAME}=${hrToken}` },
      }),
      { params: Promise.resolve({ path: ["meetings", meetingId] }) },
    )
  ).json();

  return {
    hrToken,
    meetingId: meetingId as string,
    shareToken: detail.meeting.share_token as string,
    participant1: detail.participants.find((p: { employee_id: string }) => p.employee_id === emp1.id),
    participant2: detail.participants.find((p: { employee_id: string }) => p.employee_id === emp2.id),
  };
}

async function runAction(hrToken: string, meetingId: string, body: unknown) {
  return APP_POST(
    new NextRequest(`http://localhost/api/meeting/app/meetings/${meetingId}/actions`, {
      method: "POST",
      headers: {
        cookie: `${COOKIE_NAME}=${hrToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ path: ["meetings", meetingId, "actions"] }) },
  );
}

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await closeDb();
});

describe("/api/meeting/join/[token]", () => {
  it("returns 404 for invalid or unknown share tokens", async () => {
    const invalidRes = await GET(joinRequest("not-a-valid-token"), joinCtx("not-a-valid-token"));
    expect(invalidRes.status).toBe(404);

    const unknownToken = "a".repeat(64);
    const unknownGet = await GET(joinRequest(unknownToken), joinCtx(unknownToken));
    expect(unknownGet.status).toBe(404);

    const unknownPost = await POST(
      joinRequest(unknownToken, {
        method: "POST",
        body: { kind: "checkin", participantId: randomUUID() },
      }),
      joinCtx(unknownToken),
    );
    expect(unknownPost.status).toBe(404);
  });

  it("supports public GET, attendee check-in cookie, and idempotent topic & suggestion submissions", async () => {
    const { meetingId, shareToken, participant1 } = await setupActiveMeeting();

    // Public GET returns meeting info & participants
    const pubRes = await GET(joinRequest(shareToken), joinCtx(shareToken));
    expect(pubRes.status).toBe(200);
    const pubBody = await pubRes.json();
    expect(pubBody.meeting).toMatchObject({
      title: "ประชุมทีมภาคสนาม",
      location: "ห้องประชุม 2",
      state: "active",
      registration_open: true,
    });
    expect(pubBody.participants).toHaveLength(2);
    expect(pubBody.attendee).toBeNull();

    // Check-in sets thome-attendee-<meetingId> cookie and updates checked_in_at
    const checkinRes = await POST(
      joinRequest(shareToken, {
        method: "POST",
        body: { kind: "checkin", participantId: participant1.id },
      }),
      joinCtx(shareToken),
    );
    expect(checkinRes.status).toBe(200);
    const checkinBody = await checkinRes.json();
    expect(checkinBody.ok).toBe(true);
    expect(checkinBody.checkedInAt).toBeTruthy();

    const attendeeCookieName = `thome-attendee-${meetingId}`;
    const attendeeToken = checkinRes.cookies.get(attendeeCookieName)?.value;
    expect(attendeeToken).toBeTruthy();
    const attendeeCookie = `${attendeeCookieName}=${attendeeToken}`;

    // Subsequent GET recognizes attendee and reflects checked_in_at
    const authedGet = await GET(
      joinRequest(shareToken, { cookie: attendeeCookie }),
      joinCtx(shareToken),
    );
    expect(authedGet.status).toBe(200);
    const authedBody = await authedGet.json();
    expect(authedBody.attendee?.id).toBe(participant1.id);
    expect(authedBody.attendee?.checked_in_at).toBeTruthy();

    // Submit topic with requestId (and verify duplicate requestId is idempotent)
    const topicRequestId = randomUUID();
    const topicRes1 = await POST(
      joinRequest(shareToken, {
        method: "POST",
        cookie: attendeeCookie,
        body: {
          kind: "topic",
          title: "อัปเดตเครื่องมือตรวจบ้าน",
          details: "ขอเพิ่มกล้องวัดอุณหภูมิ",
          requestId: topicRequestId,
        },
      }),
      joinCtx(shareToken),
    );
    expect(topicRes1.status).toBe(201);
    const { id: topicId } = await topicRes1.json();
    expect(topicId).toBeTruthy();

    const topicRes2 = await POST(
      joinRequest(shareToken, {
        method: "POST",
        cookie: attendeeCookie,
        body: {
          kind: "topic",
          title: "อัปเดตเครื่องมือตรวจบ้าน",
          details: "ขอเพิ่มกล้องวัดอุณหภูมิ",
          requestId: topicRequestId,
        },
      }),
      joinCtx(shareToken),
    );
    expect(topicRes2.status).toBe(201);
    expect((await topicRes2.json()).id).toBeUndefined();

    // Submit suggestion with requestId (and verify duplicate requestId is idempotent)
    const suggestionRequestId = randomUUID();
    const suggRes1 = await POST(
      joinRequest(shareToken, {
        method: "POST",
        cookie: attendeeCookie,
        body: {
          kind: "suggestion",
          topicId,
          content: "จัดซื้อแบบแพ็กเกจจะคุ้มกว่า",
          requestId: suggestionRequestId,
        },
      }),
      joinCtx(shareToken),
    );
    expect(suggRes1.status).toBe(201);
    expect((await suggRes1.json()).id).toBeTruthy();

    const suggRes2 = await POST(
      joinRequest(shareToken, {
        method: "POST",
        cookie: attendeeCookie,
        body: {
          kind: "suggestion",
          topicId,
          content: "จัดซื้อแบบแพ็กเกจจะคุ้มกว่า",
          requestId: suggestionRequestId,
        },
      }),
      joinCtx(shareToken),
    );
    expect(suggRes2.status).toBe(201);
    expect((await suggRes2.json()).id).toBeUndefined();

    // Verify only 1 topic and 1 suggestion were persisted
    const afterSubmits = await (
      await GET(joinRequest(shareToken, { cookie: attendeeCookie }), joinCtx(shareToken))
    ).json();
    expect(afterSubmits.meetingTopics).toHaveLength(1);
    expect(afterSubmits.suggestions).toHaveLength(1);
  });

  it("blocks new check-ins when registration closes while letting checked-in attendees submit topics until completed", async () => {
    const { hrToken, meetingId, shareToken, participant1, participant2 } =
      await setupActiveMeeting();

    // Participant 1 checks in while registration is open
    const checkin1 = await POST(
      joinRequest(shareToken, {
        method: "POST",
        body: { kind: "checkin", participantId: participant1.id },
      }),
      joinCtx(shareToken),
    );
    expect(checkin1.status).toBe(200);
    const cookie1 = `thome-attendee-${meetingId}=${checkin1.cookies.get(`thome-attendee-${meetingId}`)?.value}`;

    // Close registration (meeting stays active)
    const closeReg = await runAction(hrToken, meetingId, { kind: "registration", open: false });
    expect(closeReg.status).toBe(200);

    // Participant 2 cannot check in anymore -> 409
    const checkin2 = await POST(
      joinRequest(shareToken, {
        method: "POST",
        body: { kind: "checkin", participantId: participant2.id },
      }),
      joinCtx(shareToken),
    );
    expect(checkin2.status).toBe(409);

    // Already checked-in participant 1 can still propose a topic
    const topicRes = await POST(
      joinRequest(shareToken, {
        method: "POST",
        cookie: cookie1,
        body: {
          kind: "topic",
          title: "หัวข้อหลังปิดลงชื่อ",
          details: "ยังเสนอได้ขณะกำลังประชุม",
          requestId: randomUUID(),
        },
      }),
      joinCtx(shareToken),
    );
    expect(topicRes.status).toBe(201);

    // Completing meeting blocks topic and suggestion submissions -> 409
    const completeRes = await runAction(hrToken, meetingId, { kind: "complete" });
    expect(completeRes.status).toBe(200);

    const blockedTopic = await POST(
      joinRequest(shareToken, {
        method: "POST",
        cookie: cookie1,
        body: {
          kind: "topic",
          title: "หัวข้อหลังปิดประชุม",
          details: "",
          requestId: randomUUID(),
        },
      }),
      joinCtx(shareToken),
    );
    expect(blockedTopic.status).toBe(409);

    const blockedSuggestion = await POST(
      joinRequest(shareToken, {
        method: "POST",
        cookie: cookie1,
        body: {
          kind: "suggestion",
          topicId: null,
          content: "ข้อเสนอแนะหลังปิดประชุม",
          requestId: randomUUID(),
        },
      }),
      joinCtx(shareToken),
    );
    expect(blockedSuggestion.status).toBe(409);
  });

  it("rotate action invalidates old share_token and old participant_sessions", async () => {
    const { hrToken, meetingId, shareToken: oldShareToken, participant1 } =
      await setupActiveMeeting();

    // Check in under old share_token
    const checkinRes = await POST(
      joinRequest(oldShareToken, {
        method: "POST",
        body: { kind: "checkin", participantId: participant1.id },
      }),
      joinCtx(oldShareToken),
    );
    expect(checkinRes.status).toBe(200);
    const oldCookie = `thome-attendee-${meetingId}=${checkinRes.cookies.get(`thome-attendee-${meetingId}`)?.value}`;

    // Rotate share token
    const rotateRes = await runAction(hrToken, meetingId, { kind: "rotate" });
    expect(rotateRes.status).toBe(200);

    // Old share_token is now 404
    const oldGetRes = await GET(joinRequest(oldShareToken), joinCtx(oldShareToken));
    expect(oldGetRes.status).toBe(404);

    // Fetch new share_token
    const detail = await (
      await APP_GET(
        new NextRequest(`http://localhost/api/meeting/app/meetings/${meetingId}`, {
          headers: { cookie: `${COOKIE_NAME}=${hrToken}` },
        }),
        { params: Promise.resolve({ path: ["meetings", meetingId] }) },
      )
    ).json();
    const newShareToken = detail.meeting.share_token as string;
    expect(newShareToken).not.toBe(oldShareToken);

    // Old participant_session cookie is invalidated even against the new token
    const newGetWithOldCookie = await GET(
      joinRequest(newShareToken, { cookie: oldCookie }),
      joinCtx(newShareToken),
    );
    expect(newGetWithOldCookie.status).toBe(200);
    expect((await newGetWithOldCookie.json()).attendee).toBeNull();

    const topicWithOldCookie = await POST(
      joinRequest(newShareToken, {
        method: "POST",
        cookie: oldCookie,
        body: {
          kind: "topic",
          title: "ไม่ควรผ่านด้วยเซสชันเก่า",
          details: "",
          requestId: randomUUID(),
        },
      }),
      joinCtx(newShareToken),
    );
    expect(topicWithOldCookie.status).toBe(401);
  });
});
