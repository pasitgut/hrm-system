import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { DELETE, GET, PATCH, POST } from "@/app/api/meeting/app/[[...path]]/route";
import { POST as JOIN_POST } from "@/app/api/meeting/join/[token]/route";
import {
  DEFAULT_ADMIN_EMAIL,
  SYSTEM_ADMIN_DISPLAY_NAME,
  SYSTEM_ADMIN_USER_ID,
} from "@/lib/auth/admin";
import { encodePermissionsForStorage } from "@/lib/auth/permissions";
import { EXECUTIVE_DEFAULT_PERMISSIONS, type Role } from "@/lib/auth/roles";
import { COOKIE_NAME, createSessionToken, type SessionPayload } from "@/lib/auth/session";
import { positions } from "@/lib/db/schema";
import {
  feedbackImageStoragePath,
  resolveFeedbackImagePath,
} from "@/lib/meeting/feedback-image-storage";
import { closeDb, db, resetDb } from "@/tests/setup/db";
import { createEmployee, createUser } from "@/tests/setup/factories";

const pngBytes1 = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x01,
]);
const pngBytes2 = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x02,
]);

function makePngFile(name: string, bytes: Uint8Array<ArrayBuffer> = pngBytes1) {
  return new File([bytes], name, { type: "image/png" });
}

function appCtx(path: string[]) {
  return { params: Promise.resolve({ path }) };
}

function appRequest(
  path: string[],
  options: {
    method?: string;
    token?: string;
    query?: string;
    body?: unknown;
    formData?: FormData;
  } = {},
) {
  const { method = "GET", token, query, body, formData } = options;
  const url = `http://localhost/api/meeting/app/${path.join("/")}${query ? `?${query}` : ""}`;
  const headers: Record<string, string> = {};
  if (token) headers.cookie = `${COOKIE_NAME}=${token}`;
  if (formData) {
    return new NextRequest(url, {
      method,
      headers,
      body: formData,
    });
  }
  if (body !== undefined || method === "DELETE") {
    headers["content-type"] = "application/json";
  }
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function tokenForUser(options: {
  role: Role;
  permissions?: string[];
  firstName?: string;
  lastName?: string;
}) {
  const employee = await createEmployee({
    ...(options.firstName ? { firstName: options.firstName } : {}),
    ...(options.lastName ? { lastName: options.lastName } : {}),
  });
  const { user } = await createUser({
    employeeId: employee.id,
    email: employee.email ?? undefined,
    role: options.role,
    ...(options.permissions ? { permissions: options.permissions } : {}),
  });
  const payload: SessionPayload = {
    sub: user.id,
    employeeId: employee.id,
    email: user.email,
    role: options.role,
  };
  const token = await createSessionToken(payload);
  return { token, user, employee };
}

async function tokenForExecutive() {
  return tokenForUser({
    role: "executive",
    permissions: encodePermissionsForStorage(EXECUTIVE_DEFAULT_PERMISSIONS),
    firstName: "ผู้บริหาร",
    lastName: "ทดสอบ",
  });
}

async function tokenForSystemAdmin() {
  const payload: SessionPayload = {
    sub: SYSTEM_ADMIN_USER_ID,
    employeeId: "",
    email: DEFAULT_ADMIN_EMAIL,
    role: "hr",
    isSystemAdmin: true,
  };
  return createSessionToken(payload);
}

async function checkInViaJoin(shareToken: string, participantId: string) {
  const res = await JOIN_POST(
    new NextRequest(`http://localhost/api/meeting/join/${shareToken}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "checkin", participantId }),
    }),
    { params: Promise.resolve({ token: shareToken }) },
  );
  expect(res.status).toBe(200);
}

let uploadDir: string;
let originalUploadDir: string | undefined;

beforeEach(async () => {
  await resetDb();
  originalUploadDir = process.env.MEETING_UPLOAD_DIR;
  uploadDir = await mkdtemp(join(tmpdir(), "hrm-meeting-app-route-"));
  process.env.MEETING_UPLOAD_DIR = uploadDir;
});

afterEach(async () => {
  if (originalUploadDir === undefined) {
    delete process.env.MEETING_UPLOAD_DIR;
  } else {
    process.env.MEETING_UPLOAD_DIR = originalUploadDir;
  }
  await rm(uploadDir, { recursive: true, force: true });
});

afterAll(async () => {
  await closeDb();
});

describe("GET /api/meeting/app/me", () => {
  it("returns 401 when unauthenticated", async () => {
    const res = await GET(appRequest(["me"]), appCtx(["me"]));
    expect(res.status).toBe(401);
  });

  it("returns 403 for an employee without meeting or feedback permissions", async () => {
    const { token } = await tokenForUser({ role: "employee" });
    const res = await GET(appRequest(["me"], { token }), appCtx(["me"]));
    expect(res.status).toBe(403);
  });

  it("returns full capability flags for hr", async () => {
    const { token, user } = await tokenForUser({
      role: "hr",
      firstName: "สมหญิง",
      lastName: "ฝ่ายบุคคล",
    });
    const res = await GET(appRequest(["me"], { token }), appCtx(["me"]));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      id: user.id,
      name: "สมหญิง ฝ่ายบุคคล",
      role: "hr",
      isSystemAdmin: false,
      canViewMeetings: true,
      canManageMeetings: true,
      canEvaluate: true,
      canViewFeedback: true,
      canManageFeedback: true,
    });
  });

  it("returns read-only and evaluate capability flags for executive", async () => {
    const { token, user } = await tokenForExecutive();
    const res = await GET(appRequest(["me"], { token }), appCtx(["me"]));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      id: user.id,
      role: "executive",
      isSystemAdmin: false,
      canViewMeetings: true,
      canManageMeetings: false,
      canEvaluate: true,
      canViewFeedback: true,
      canManageFeedback: false,
    });
  });

  it("returns full capability flags and isSystemAdmin: true for built-in system-admin", async () => {
    const token = await tokenForSystemAdmin();
    const res = await GET(appRequest(["me"], { token }), appCtx(["me"]));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      id: SYSTEM_ADMIN_USER_ID,
      name: SYSTEM_ADMIN_DISPLAY_NAME,
      isSystemAdmin: true,
      canViewMeetings: true,
      canManageMeetings: true,
      canEvaluate: true,
      canViewFeedback: true,
      canManageFeedback: true,
    });
  });
});

describe("Meeting CRUD lifecycle as hr and system-admin", () => {
  it("runs the full meeting CRUD lifecycle as hr", async () => {
    const { token, user } = await tokenForUser({
      role: "hr",
      firstName: "มานี",
      lastName: "มีใจ",
    });
    const emp1 = await createEmployee({ firstName: "วิชัย", lastName: "ตรวจบ้าน" });
    const emp2 = await createEmployee({ firstName: "สุดา", lastName: "รายงาน" });
    const emp3 = await createEmployee({ firstName: "กิตติ", lastName: "เสริมทัพ" });

    // Create meeting
    const createRes = await POST(
      appRequest(["meetings"], {
        method: "POST",
        token,
        body: {
          title: "ประชุมประจำสัปดาห์ Q4",
          notes: "วาระติดตามงาน",
          nextMeetingNote: "นัดรอบถัดไปวันจันทร์",
          startsAt: "2026-10-12T02:00:00.000Z",
          location: "ห้องประชุม 1",
          employeeIds: [emp1.id, emp2.id],
          chairEmployeeIds: [emp1.id],
        },
      }),
      appCtx(["meetings"]),
    );
    expect(createRes.status).toBe(201);
    const { id: meetingId } = await createRes.json();
    expect(meetingId).toBeTruthy();

    // List and search by title & participant name
    const listAllRes = await GET(appRequest(["meetings"], { token }), appCtx(["meetings"]));
    expect(listAllRes.status).toBe(200);
    const listAll = await listAllRes.json();
    expect(listAll).toHaveLength(1);
    expect(listAll[0]).toMatchObject({
      id: meetingId,
      title: "ประชุมประจำสัปดาห์ Q4",
      owner_user_id: user.id,
      owner_name: "มานี มีใจ",
      participant_count: 2,
      attended_count: 0,
      topic_count: 0,
    });

    const searchByTitle = await GET(
      appRequest(["meetings"], { token, query: "q=Q4" }),
      appCtx(["meetings"]),
    );
    expect((await searchByTitle.json()).map((m: { id: string }) => m.id)).toEqual([meetingId]);

    const searchByParticipant = await GET(
      appRequest(["meetings"], { token, query: `q=${encodeURIComponent("สุดา")}` }),
      appCtx(["meetings"]),
    );
    expect((await searchByParticipant.json()).map((m: { id: string }) => m.id)).toEqual([meetingId]);

    const searchMiss = await GET(
      appRequest(["meetings"], { token, query: "q=ไม่พบแน่นอน" }),
      appCtx(["meetings"]),
    );
    expect(await searchMiss.json()).toEqual([]);

    // Get detail
    const detailRes = await GET(
      appRequest(["meetings", meetingId], { token }),
      appCtx(["meetings", meetingId]),
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.meeting.owner_user_id).toBe(user.id);
    expect(detail.meeting.owner_name).toBe("มานี มีใจ");
    expect(detail.participants).toHaveLength(2);
    const participant1 = detail.participants.find(
      (p: { employee_id: string }) => p.employee_id === emp1.id,
    );
    expect(participant1).toBeTruthy();

    // Edit info
    const editInfoRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token,
        body: {
          kind: "info",
          title: "ประชุมประจำสัปดาห์ Q4 (อัปเดต)",
          notes: "วาระอัปเดต",
          nextMeetingNote: "ติดตามต่อสัปดาห์หน้า",
          startsAt: "2026-10-13T03:00:00.000Z",
          location: "ห้องประชุมใหญ่",
          chair: "วิชัย ตรวจบ้าน",
        },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(editInfoRes.status).toBe(200);

    // Toggle registration open then closed
    const openRegRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token,
        body: { kind: "registration", open: true },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(openRegRes.status).toBe(200);

    const afterOpen = await (
      await GET(appRequest(["meetings", meetingId], { token }), appCtx(["meetings", meetingId]))
    ).json();
    expect(afterOpen.meeting.title).toBe("ประชุมประจำสัปดาห์ Q4 (อัปเดต)");
    expect(afterOpen.meeting.state).toBe("active");
    expect(afterOpen.meeting.registration_open).toBe(true);

    const closeRegRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token,
        body: { kind: "registration", open: false },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(closeRegRes.status).toBe(200);
    const afterClose = await (
      await GET(appRequest(["meetings", meetingId], { token }), appCtx(["meetings", meetingId]))
    ).json();
    expect(afterClose.meeting.state).toBe("active");
    expect(afterClose.meeting.registration_open).toBe(false);

    // Add participant
    const addPartRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token,
        body: { kind: "participant", employeeId: emp3.id },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(addPartRes.status).toBe(200);

    // Create topic
    const createTopicRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token,
        body: {
          kind: "topic",
          participantId: participant1.id,
          title: "ปรับปรุงมาตรฐานการตรวจบ้าน",
          details: "เช็คลิสต์ใหม่",
          resolution: "รับทราบ",
          status: "pending",
        },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(createTopicRes.status).toBe(200);

    const afterTopic = await (
      await GET(appRequest(["meetings", meetingId], { token }), appCtx(["meetings", meetingId]))
    ).json();
    expect(afterTopic.participants).toHaveLength(3);
    expect(afterTopic.topics).toHaveLength(1);
    const topicId = afterTopic.topics[0].id as string;

    // Update topic
    const updateTopicRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token,
        body: {
          kind: "topic",
          id: topicId,
          participantId: participant1.id,
          title: "ปรับปรุงมาตรฐานการตรวจบ้าน v2",
          details: "เช็คลิสต์ปรับปรุงแล้ว",
          resolution: "อนุมัติใช้งาน",
          status: "approved",
        },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(updateTopicRes.status).toBe(200);

    // Create suggestion linked to topic
    const createSuggRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token,
        body: {
          kind: "suggestion",
          participantId: participant1.id,
          topicId,
          content: "ควรอบรมทีมก่อนใช้งานจริง",
        },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(createSuggRes.status).toBe(200);

    const withSugg = await (
      await GET(appRequest(["meetings", meetingId], { token }), appCtx(["meetings", meetingId]))
    ).json();
    expect(withSugg.topics[0]).toMatchObject({
      id: topicId,
      title: "ปรับปรุงมาตรฐานการตรวจบ้าน v2",
      status: "approved",
    });
    expect(withSugg.suggestions).toHaveLength(1);
    const suggestionId = withSugg.suggestions[0].id as string;
    expect(withSugg.suggestions[0].topic_id).toBe(topicId);

    // Delete suggestion
    const delSuggRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token,
        body: { kind: "delete-suggestion", id: suggestionId },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(delSuggRes.status).toBe(200);

    // Delete topic
    const delTopicRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token,
        body: { kind: "delete-topic", id: topicId },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(delTopicRes.status).toBe(200);

    // Complete meeting
    const completeRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token,
        body: { kind: "complete" },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(completeRes.status).toBe(200);

    const completedDetail = await (
      await GET(appRequest(["meetings", meetingId], { token }), appCtx(["meetings", meetingId]))
    ).json();
    expect(completedDetail.meeting.state).toBe("completed");
    expect(completedDetail.meeting.registration_open).toBe(false);
    expect(completedDetail.topics).toHaveLength(0);
    expect(completedDetail.suggestions).toHaveLength(0);

    // Delete meeting
    const delRes = await DELETE(
      appRequest(["meetings", meetingId], { method: "DELETE", token }),
      appCtx(["meetings", meetingId]),
    );
    expect(delRes.status).toBe(200);

    const afterDelRes = await GET(
      appRequest(["meetings", meetingId], { token }),
      appCtx(["meetings", meetingId]),
    );
    expect(afterDelRes.status).toBe(404);
  });

  it("creates and deletes a meeting as built-in system-admin with null owner_user_id and Thai admin display name", async () => {
    const adminToken = await tokenForSystemAdmin();
    const emp = await createEmployee({ firstName: "ปิติ", lastName: "ช่างตรวจ" });

    const createRes = await POST(
      appRequest(["meetings"], {
        method: "POST",
        token: adminToken,
        body: {
          title: "ประชุมโดยผู้ดูแลระบบ",
          notes: "",
          nextMeetingNote: "",
          startsAt: "2026-10-15T02:00:00.000Z",
          location: "ห้องแอดมิน",
          employeeIds: [emp.id],
          chairEmployeeIds: [emp.id],
        },
      }),
      appCtx(["meetings"]),
    );
    expect(createRes.status).toBe(201);
    const { id: meetingId } = await createRes.json();

    const detailRes = await GET(
      appRequest(["meetings", meetingId], { token: adminToken }),
      appCtx(["meetings", meetingId]),
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.meeting.owner_user_id).toBeNull();
    expect(detail.meeting.owner_name).toBe(SYSTEM_ADMIN_DISPLAY_NAME);

    const listRes = await GET(
      appRequest(["meetings"], { token: adminToken }),
      appCtx(["meetings"]),
    );
    expect(listRes.status).toBe(200);
    const list = await listRes.json();
    expect(list[0].owner_user_id).toBeNull();
    expect(list[0].owner_name).toBe("ผู้ดูแลระบบ");

    const delRes = await DELETE(
      appRequest(["meetings", meetingId], { method: "DELETE", token: adminToken }),
      appCtx(["meetings", meetingId]),
    );
    expect(delRes.status).toBe(200);
  });
});

describe("Executive role permissions and evaluation rules", () => {
  it("allows executive to view meetings and evaluate checked-in non-CEO participants, while rejecting CEO, absent participants, and write operations", async () => {
    const { token: hrToken } = await tokenForUser({ role: "hr" });
    const { token: execToken } = await tokenForExecutive();

    const [ceoPos] = await db.insert(positions).values({ name: "CEO" }).returning();
    const ceoEmp = await createEmployee({
      firstName: "บอส",
      lastName: "ซีอีโอ",
      positionId: ceoPos.id,
    });
    const checkedInEmp = await createEmployee({ firstName: "สมชาย", lastName: "เข้าประชุม" });
    const absentEmp = await createEmployee({ firstName: "สมศักดิ์", lastName: "ขาดประชุม" });

    // Executive cannot create a meeting
    const execCreateRes = await POST(
      appRequest(["meetings"], {
        method: "POST",
        token: execToken,
        body: {
          title: "ไม่ควรสร้างได้",
          startsAt: "2026-10-12T02:00:00.000Z",
          location: "ห้อง 1",
          employeeIds: [checkedInEmp.id],
          chairEmployeeIds: [checkedInEmp.id],
        },
      }),
      appCtx(["meetings"]),
    );
    expect(execCreateRes.status).toBe(403);

    // HR creates meeting and opens registration
    const { id: meetingId } = await (
      await POST(
        appRequest(["meetings"], {
          method: "POST",
          token: hrToken,
          body: {
            title: "ประชุมประเมินผล",
            startsAt: "2026-10-12T02:00:00.000Z",
            location: "ห้องประชุมกลาง",
            employeeIds: [ceoEmp.id, checkedInEmp.id, absentEmp.id],
            chairEmployeeIds: [ceoEmp.id],
          },
        }),
        appCtx(["meetings"]),
      )
    ).json();

    await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token: hrToken,
        body: { kind: "registration", open: true },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );

    const detail = await (
      await GET(appRequest(["meetings", meetingId], { token: execToken }), appCtx(["meetings", meetingId]))
    ).json();
    const shareToken = detail.meeting.share_token as string;
    const ceoPart = detail.participants.find((p: { employee_id: string }) => p.employee_id === ceoEmp.id);
    const checkedInPart = detail.participants.find(
      (p: { employee_id: string }) => p.employee_id === checkedInEmp.id,
    );
    const absentPart = detail.participants.find(
      (p: { employee_id: string }) => p.employee_id === absentEmp.id,
    );

    // Check in CEO and checkedInEmp, leave absentEmp unchecked
    await checkInViaJoin(shareToken, ceoPart.id);
    await checkInViaJoin(shareToken, checkedInPart.id);

    // Executive submits valid evaluation (score 1-10)
    const evalOkRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token: execToken,
        body: {
          kind: "evaluation",
          participantId: checkedInPart.id,
          score: 9,
          comment: "เตรียมตัวดีมาก",
        },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(evalOkRes.status).toBe(200);

    // CEO position participant rejected with 400
    const evalCeoRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token: execToken,
        body: {
          kind: "evaluation",
          participantId: ceoPart.id,
          score: 10,
          comment: "ลองประเมิน CEO",
        },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(evalCeoRes.status).toBe(400);

    // Non-checked-in participant rejected with 400
    const evalAbsentRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token: execToken,
        body: {
          kind: "evaluation",
          participantId: absentPart.id,
          score: 7,
          comment: "ไม่ได้ลงชื่อ",
        },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(evalAbsentRes.status).toBe(400);

    // Executive gets 403 on editing or deleting meeting
    const execEditRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token: execToken,
        body: {
          kind: "info",
          title: "แก้ไม่ได้",
          startsAt: "2026-10-12T02:00:00.000Z",
          location: "ห้อง 1",
          chair: "บอส ซีอีโอ",
        },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(execEditRes.status).toBe(403);

    const execDelMeetingRes = await DELETE(
      appRequest(["meetings", meetingId], { method: "DELETE", token: execToken }),
      appCtx(["meetings", meetingId]),
    );
    expect(execDelMeetingRes.status).toBe(403);

    // Executive gets 403 on creating, editing, or deleting feedback
    const execCreateFbRes = await POST(
      appRequest(["feedback"], {
        method: "POST",
        token: execToken,
        body: {
          customerName: "ลูกค้า ก",
          receivedDate: "2026-10-15",
          channel: "LINE OA",
          category: "บริการ",
          sentiment: "compliment",
          content: "ดีมาก",
        },
      }),
      appCtx(["feedback"]),
    );
    expect(execCreateFbRes.status).toBe(403);

    // HR creates one feedback so we can verify executive cannot PATCH or DELETE it
    const { id: feedbackId } = await (
      await POST(
        appRequest(["feedback"], {
          method: "POST",
          token: hrToken,
          body: {
            customerName: "ลูกค้า ข",
            receivedDate: "2026-10-15",
            channel: "LINE OA",
            category: "บริการ",
            sentiment: "compliment",
            content: "ประทับใจ",
          },
        }),
        appCtx(["feedback"]),
      )
    ).json();

    const execPatchFbRes = await PATCH(
      appRequest(["feedback", feedbackId], {
        method: "PATCH",
        token: execToken,
        body: {
          customerName: "ลูกค้า ข",
          receivedDate: "2026-10-15",
          channel: "LINE OA",
          category: "บริการ",
          sentiment: "compliment",
          content: "แก้ไม่ได้",
        },
      }),
      appCtx(["feedback", feedbackId]),
    );
    expect(execPatchFbRes.status).toBe(403);

    const execDelFbRes = await DELETE(
      appRequest(["feedback", feedbackId], { method: "DELETE", token: execToken }),
      appCtx(["feedback", feedbackId]),
    );
    expect(execDelFbRes.status).toBe(403);
  });
});

describe("Team-leader custom permissions without meetings.evaluate", () => {
  it("can create and manage meetings, hides evaluations on GET, and rejects evaluation POST with 403", async () => {
    const { token: leaderToken } = await tokenForUser({
      role: "employee",
      permissions: encodePermissionsForStorage(["meetings.view", "meetings.manage"]),
      firstName: "หัวหน้าทีม",
      lastName: "ตรวจบ้าน",
    });
    const { token: execToken } = await tokenForExecutive();
    const emp = await createEmployee({ firstName: "ช่าง", lastName: "หนึ่ง" });

    // Create meeting as team leader
    const createRes = await POST(
      appRequest(["meetings"], {
        method: "POST",
        token: leaderToken,
        body: {
          title: "ประชุมทีมช่าง",
          startsAt: "2026-10-14T02:00:00.000Z",
          location: "ห้องย่อย",
          employeeIds: [emp.id],
          chairEmployeeIds: [emp.id],
        },
      }),
      appCtx(["meetings"]),
    );
    expect(createRes.status).toBe(201);
    const { id: meetingId } = await createRes.json();

    // Open registration as team leader
    const openRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token: leaderToken,
        body: { kind: "registration", open: true },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(openRes.status).toBe(200);

    const detailForCheckin = await (
      await GET(appRequest(["meetings", meetingId], { token: leaderToken }), appCtx(["meetings", meetingId]))
    ).json();
    const participantId = detailForCheckin.participants[0].id as string;
    await checkInViaJoin(detailForCheckin.meeting.share_token, participantId);

    // Executive submits an evaluation so DB actually contains an evaluation row
    const execEvalRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token: execToken,
        body: {
          kind: "evaluation",
          participantId,
          score: 8,
          comment: "ทำงานละเอียด",
        },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(execEvalRes.status).toBe(200);

    // Executive sees the evaluation, team leader receives evaluations: []
    const execDetail = await (
      await GET(appRequest(["meetings", meetingId], { token: execToken }), appCtx(["meetings", meetingId]))
    ).json();
    expect(execDetail.evaluations).toHaveLength(1);

    const leaderDetail = await (
      await GET(appRequest(["meetings", meetingId], { token: leaderToken }), appCtx(["meetings", meetingId]))
    ).json();
    expect(leaderDetail.evaluations).toEqual([]);

    // Team leader cannot submit evaluations
    const leaderEvalRes = await POST(
      appRequest(["meetings", meetingId, "actions"], {
        method: "POST",
        token: leaderToken,
        body: {
          kind: "evaluation",
          participantId,
          score: 9,
          comment: "ไม่ควรบันทึกได้",
        },
      }),
      appCtx(["meetings", meetingId, "actions"]),
    );
    expect(leaderEvalRes.status).toBe(403);
  });
});

describe("Customer feedback CRUD, images, reports, internal errors, and public meeting feedback", () => {
  it("handles multipart PNG upload, fetch, removal/replacement, monthly & annual analytics, and disk cleanup on delete", async () => {
    const { token: hrToken } = await tokenForUser({ role: "hr" });

    // Create complaint with PNG image via multipart FormData
    const createForm = new FormData();
    createForm.append("customerName", "คุณสมชาย");
    createForm.append("houseNumber", "88/1");
    createForm.append("inspectionRound", "1");
    createForm.append("receivedDate", "2026-10-15");
    createForm.append("channel", "LINE OA");
    createForm.append("category", "การสื่อสาร\x1fความละเอียด");
    createForm.append("employeeNames", "ช่างเอ, ช่างบี");
    createForm.append("sentiment", "complaint");
    createForm.append("content", "ส่งรายงานช้ากว่ากำหนด");
    createForm.append("followUpStatus", "open");
    createForm.append("severity", "high");
    createForm.append("resolution", "กำลังติดตาม");
    createForm.append("cost", "1500.50");
    createForm.append("images", makePngFile("evidence-1.png", pngBytes1));

    const createRes = await POST(
      appRequest(["feedback"], { method: "POST", token: hrToken, formData: createForm }),
      appCtx(["feedback"]),
    );
    expect(createRes.status).toBe(201);
    const { id: complaintId } = await createRes.json();

    // Create compliment in another month of the same year (2026-08)
    const compRes = await POST(
      appRequest(["feedback"], {
        method: "POST",
        token: hrToken,
        body: {
          customerName: "คุณสมหญิง",
          houseNumber: "99/2",
          inspectionRound: "2",
          receivedDate: "2026-08-20",
          channel: "หน้างาน",
          category: "บริการ",
          employeeNames: "ช่างเอ",
          sentiment: "compliment",
          content: "ทีมตรวจละเอียดมาก",
          cost: 0,
        },
      }),
      appCtx(["feedback"]),
    );
    expect(compRes.status).toBe(201);

    // Fetch monthly feedback (2026-10)
    const monthlyRes = await GET(
      appRequest(["feedback"], { token: hrToken, query: "month=2026-10" }),
      appCtx(["feedback"]),
    );
    expect(monthlyRes.status).toBe(200);
    const monthly = await monthlyRes.json();
    expect(monthly.feedback).toHaveLength(1);
    expect(monthly.feedback[0].received_date).toBe("2026-10-15");
    expect(monthly.feedback[0].images).toHaveLength(1);
    const image1Id = monthly.feedback[0].images[0].id as string;
    expect(monthly.summary).toMatchObject({
      total: 1,
      compliments: 0,
      complaints: 1,
      openComplaints: 1,
    });
    expect(Number(monthly.summary.complaintCost)).toBeCloseTo(1500.5, 2);
    expect(monthly.trend).toHaveLength(6);
    expect(monthly.categories.map((c: { label: string }) => c.label).sort()).toEqual([
      "การสื่อสาร",
      "ความละเอียด",
    ]);
    expect(monthly.employeesReport.map((e: { label: string }) => e.label).sort()).toEqual([
      "ช่างบี",
      "ช่างเอ",
    ]);
    expect(monthly.channels).toEqual([
      { label: "LINE OA", compliments: 0, complaints: 1, otherCount: 0 },
    ]);

    // Fetch uploaded image via authenticated route
    const img1Res = await GET(
      appRequest(["feedback", complaintId, "images", image1Id], { token: hrToken }),
      appCtx(["feedback", complaintId, "images", image1Id]),
    );
    expect(img1Res.status).toBe(200);
    expect(img1Res.headers.get("content-type")).toBe("image/png");
    expect([...new Uint8Array(await img1Res.arrayBuffer())]).toEqual([...pngBytes1]);

    const img1DiskPath = resolveFeedbackImagePath(
      feedbackImageStoragePath(complaintId, image1Id, "image/png"),
    );
    await expect(access(img1DiskPath)).resolves.toBeUndefined();

    // PATCH to remove image1 and upload replacement image2
    const patchForm = new FormData();
    patchForm.append("customerName", "คุณสมชาย");
    patchForm.append("houseNumber", "88/1");
    patchForm.append("inspectionRound", "1");
    patchForm.append("receivedDate", "2026-10-15");
    patchForm.append("channel", "LINE OA");
    patchForm.append("category", "การสื่อสาร");
    patchForm.append("employeeNames", "ช่างเอ");
    patchForm.append("sentiment", "complaint");
    patchForm.append("content", "แก้ไขและส่งรายงานแล้ว");
    patchForm.append("followUpStatus", "closed");
    patchForm.append("severity", "medium");
    patchForm.append("resolution", "ส่งใหม่เรียบร้อย");
    patchForm.append("cost", "1500.50");
    patchForm.append("removeImageIds", image1Id);
    patchForm.append("images", makePngFile("evidence-2.png", pngBytes2));

    const patchRes = await PATCH(
      appRequest(["feedback", complaintId], {
        method: "PATCH",
        token: hrToken,
        formData: patchForm,
      }),
      appCtx(["feedback", complaintId]),
    );
    expect(patchRes.status).toBe(200);

    // Old image removed from DB & disk
    const oldImgRes = await GET(
      appRequest(["feedback", complaintId, "images", image1Id], { token: hrToken }),
      appCtx(["feedback", complaintId, "images", image1Id]),
    );
    expect(oldImgRes.status).toBe(404);
    await expect(access(img1DiskPath)).rejects.toThrow();

    // Annual report (2026-all) includes both August compliment and October complaint
    const annualRes = await GET(
      appRequest(["feedback"], { token: hrToken, query: "month=2026-all" }),
      appCtx(["feedback"]),
    );
    expect(annualRes.status).toBe(200);
    const annual = await annualRes.json();
    expect(annual.feedback).toHaveLength(2);
    expect(annual.summary).toMatchObject({
      total: 2,
      compliments: 1,
      complaints: 1,
      openComplaints: 0,
    });
    expect(annual.trend).toHaveLength(12);
    expect(annual.channels.map((c: { label: string }) => c.label).sort()).toEqual([
      "LINE OA",
      "ทำประเมิน",
    ]);

    const updatedComplaint = annual.feedback.find((f: { id: string }) => f.id === complaintId);
    expect(updatedComplaint.images).toHaveLength(1);
    const image2Id = updatedComplaint.images[0].id as string;

    const img2Res = await GET(
      appRequest(["feedback", complaintId, "images", image2Id], { token: hrToken }),
      appCtx(["feedback", complaintId, "images", image2Id]),
    );
    expect(img2Res.status).toBe(200);
    expect([...new Uint8Array(await img2Res.arrayBuffer())]).toEqual([...pngBytes2]);

    const img2DiskPath = resolveFeedbackImagePath(
      feedbackImageStoragePath(complaintId, image2Id, "image/png"),
    );
    await expect(access(img2DiskPath)).resolves.toBeUndefined();

    // DELETE feedback cleans up replacement image from disk
    const deleteRes = await DELETE(
      appRequest(["feedback", complaintId], { method: "DELETE", token: hrToken }),
      appCtx(["feedback", complaintId]),
    );
    expect(deleteRes.status).toBe(200);
    await expect(access(img2DiskPath)).rejects.toThrow();
  });

  it("isolates internal errors (scope=internal) from customer feedback totals and list", async () => {
    const { token: hrToken } = await tokenForUser({ role: "hr" });

    // Create a normal customer compliment
    await POST(
      appRequest(["feedback"], {
        method: "POST",
        token: hrToken,
        body: {
          customerName: "ลูกค้าปกติ",
          receivedDate: "2026-10-10",
          channel: "LINE OA",
          category: "บริการ",
          employeeNames: "ช่างเอ",
          sentiment: "compliment",
          content: "ดีมาก",
        },
      }),
      appCtx(["feedback"]),
    );

    // Create late arrival internal error
    const lateRes = await POST(
      appRequest(["feedback"], {
        method: "POST",
        token: hrToken,
        query: "scope=internal",
        body: {
          sentiment: "late",
          otherType: "late",
          receivedDate: "2026-10-12",
          houseNumber: "101/5",
          inspectionRound: "1",
          employeeNames: "ช่างเอ",
          content: "ถึงหน้างานช้า 20 นาที",
        },
      }),
      appCtx(["feedback"]),
    );
    expect(lateRes.status).toBe(201);

    // Create wrong_report internal error
    const wrongReportRes = await POST(
      appRequest(["feedback"], {
        method: "POST",
        token: hrToken,
        query: "scope=internal",
        body: {
          sentiment: "late",
          otherType: "wrong_report",
          receivedDate: "2026-10-18",
          houseNumber: "202/8",
          inspectionRound: "2",
          employeeNames: "ช่างบี",
          content: "ส่งไฟล์รายงานผิดโครงการ",
        },
      }),
      appCtx(["feedback"]),
    );
    expect(wrongReportRes.status).toBe(201);

    // Posting sentiment=late without scope=internal is rejected with 400
    const mismatchRes = await POST(
      appRequest(["feedback"], {
        method: "POST",
        token: hrToken,
        body: {
          sentiment: "late",
          otherType: "late",
          receivedDate: "2026-10-19",
          houseNumber: "303",
          inspectionRound: "1",
          employeeNames: "ช่างเอ",
        },
      }),
      appCtx(["feedback"]),
    );
    expect(mismatchRes.status).toBe(400);

    // Internal scope list & summary
    const internalRes = await GET(
      appRequest(["feedback"], { token: hrToken, query: "scope=internal&month=2026-10" }),
      appCtx(["feedback"]),
    );
    expect(internalRes.status).toBe(200);
    const internalBody = await internalRes.json();
    expect(internalBody.feedback).toHaveLength(2);
    expect(internalBody.internalSummary).toEqual({
      total: 2,
      lateArrivals: 1,
      wrongReports: 1,
    });
    expect(internalBody.internalTrend).toHaveLength(12);
    expect(
      internalBody.internalTrend.find((m: { month: string }) => m.month === "2026-10"),
    ).toEqual({ month: "2026-10", lateArrivals: 1, wrongReports: 1 });

    // Customer feedback scope excludes internal errors from list and totals
    const customerRes = await GET(
      appRequest(["feedback"], { token: hrToken, query: "month=2026-10" }),
      appCtx(["feedback"]),
    );
    expect(customerRes.status).toBe(200);
    const customerBody = await customerRes.json();
    expect(customerBody.feedback).toHaveLength(1);
    expect(customerBody.feedback[0].customer_name).toBe("ลูกค้าปกติ");
    expect(customerBody.summary).toMatchObject({
      total: 1,
      compliments: 1,
      complaints: 0,
      otherCount: 0,
    });
  });

  it("serves public meeting feedback and images without an HRM session cookie, and returns 404 for invalid tokens", async () => {
    const { token: hrToken } = await tokenForUser({ role: "hr" });
    const emp = await createEmployee({ firstName: "วิศวะ", lastName: "ตรวจบ้าน" });

    // Create a meeting to get a valid share_token
    const { id: meetingId } = await (
      await POST(
        appRequest(["meetings"], {
          method: "POST",
          token: hrToken,
          body: {
            title: "ประชุมดูฟีดแบค",
            startsAt: "2026-10-20T02:00:00.000Z",
            location: "ห้องประชุม",
            employeeIds: [emp.id],
            chairEmployeeIds: [emp.id],
          },
        }),
        appCtx(["meetings"]),
      )
    ).json();

    const meetingDetail = await (
      await GET(appRequest(["meetings", meetingId], { token: hrToken }), appCtx(["meetings", meetingId]))
    ).json();
    const shareToken = meetingDetail.meeting.share_token as string;

    // Create customer feedback with an image
    const form = new FormData();
    form.append("customerName", "ลูกค้าสาธารณะ");
    form.append("receivedDate", "2026-10-20");
    form.append("channel", "LINE OA");
    form.append("category", "บริการ");
    form.append("sentiment", "compliment");
    form.append("content", "ยอดเยี่ยม");
    form.append("images", makePngFile("public.png", pngBytes1));

    const { id: feedbackId } = await (
      await POST(
        appRequest(["feedback"], { method: "POST", token: hrToken, formData: form }),
        appCtx(["feedback"]),
      )
    ).json();

    // Public meeting feedback endpoint works WITHOUT session cookie
    const pubFeedbackRes = await GET(
      appRequest(["feedback", "meeting", shareToken], { query: "month=2026-10" }),
      appCtx(["feedback", "meeting", shareToken]),
    );
    expect(pubFeedbackRes.status).toBe(200);
    const pubBody = await pubFeedbackRes.json();
    expect(pubBody.feedback).toHaveLength(1);
    expect(pubBody.feedback[0].id).toBe(feedbackId);
    const imageId = pubBody.feedback[0].images[0].id as string;

    // Public meeting feedback image endpoint works WITHOUT session cookie
    const pubImgRes = await GET(
      appRequest(["feedback", "meeting", shareToken, "images", feedbackId, imageId]),
      appCtx(["feedback", "meeting", shareToken, "images", feedbackId, imageId]),
    );
    expect(pubImgRes.status).toBe(200);
    expect(pubImgRes.headers.get("content-type")).toBe("image/png");
    expect([...new Uint8Array(await pubImgRes.arrayBuffer())]).toEqual([...pngBytes1]);

    // Invalid token returns 404 (both malformed and non-existent 64-char hex)
    const badShortRes = await GET(
      appRequest(["feedback", "meeting", "invalid-token"]),
      appCtx(["feedback", "meeting", "invalid-token"]),
    );
    expect(badShortRes.status).toBe(404);

    const missingHexToken = "0".repeat(64);
    const missingTokenRes = await GET(
      appRequest(["feedback", "meeting", missingHexToken]),
      appCtx(["feedback", "meeting", missingHexToken]),
    );
    expect(missingTokenRes.status).toBe(404);

    const badImgTokenRes = await GET(
      appRequest(["feedback", "meeting", missingHexToken, "images", feedbackId, imageId]),
      appCtx(["feedback", "meeting", missingHexToken, "images", feedbackId, imageId]),
    );
    expect(badImgTokenRes.status).toBe(404);
  });
});
