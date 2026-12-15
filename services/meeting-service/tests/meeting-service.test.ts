import { afterEach, describe, expect, it } from "vitest";
import { createMeetingApp } from "../src/app";
import {
  feedbackImageStoragePath,
  isRemoteFeedbackImage,
  writeFeedbackImageFile,
} from "../src/meeting/feedback-image-storage";
import { listHrmEmployeesForMeeting } from "../src/meeting/db";

const ENV_KEYS = ["MEDIA_STORAGE_SERVICE_URL", "HRM_CORE_API_URL", "INTERNAL_SERVICE_SECRET", "EXPORT_SERVICE_URL"] as const;
const snapshot = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (snapshot[key] === undefined) delete process.env[key];
    else process.env[key] = snapshot[key];
  }
});

describe("meeting-service (Phase 4)", () => {
  it("exposes /health without Chromium", async () => {
    const app = createMeetingApp({ disableRequestLogs: true });
    const res = await app.handle(new Request("http://localhost/health"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.service).toBe("meeting-service");
    expect(body.chromiumFree).toBe(true);
  });

  it("rejects malformed join tokens with 404 before touching the DB", async () => {
    const app = createMeetingApp({ disableRequestLogs: true });
    const res = await app.handle(new Request("http://localhost/api/meeting/join/not-a-token"));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toContain("ลิงก์ไม่ถูกต้อง");
  });

  it("requires authentication for meeting export (401 without a session)", async () => {
    delete process.env.HRM_CORE_API_URL;
    const app = createMeetingApp({ disableRequestLogs: true });
    const res = await app.handle(
      new Request("http://localhost/api/meeting/export/11111111-1111-1111-1111-111111111111?format=pdf"),
    );
    expect(res.status).toBe(401);
  });

  it("requires authentication for feedback image reads (401 without a session)", async () => {
    delete process.env.HRM_CORE_API_URL;
    const app = createMeetingApp({ disableRequestLogs: true });
    const res = await app.handle(
      new Request(
        "http://localhost/api/meeting/app/feedback/11111111-1111-1111-1111-111111111111/images/22222222-2222-2222-2222-222222222222",
      ),
    );
    expect(res.status).toBe(401);
  });

  it("uploads new feedback images to Cloudinary via media-storage-service", async () => {
    process.env.MEDIA_STORAGE_SERVICE_URL = "http://storage.test";
    process.env.INTERNAL_SERVICE_SECRET = "test-internal-secret";
    const calls: { url: string; init?: RequestInit }[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return Response.json({
        success: true,
        url: "https://res.cloudinary.com/demo/image/upload/hrm/feedback/fb-1/img-1.jpg",
        publicId: "fb-1/img-1",
      });
    }) as typeof fetch;

    const storagePath = feedbackImageStoragePath(
      "11111111-1111-1111-1111-111111111111",
      "22222222-2222-2222-2222-222222222222",
      "image/jpeg",
    );
    const stored = await writeFeedbackImageFile(storagePath, new Uint8Array([1, 2, 3]));

    expect(stored).toBe("https://res.cloudinary.com/demo/image/upload/hrm/feedback/fb-1/img-1.jpg");
    expect(isRemoteFeedbackImage(stored)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/v1/cloudinary/upload");
    const headers = new Headers(calls[0].init?.headers);
    expect(headers.get("authorization")).toBe("Bearer test-internal-secret");
    const body = JSON.parse(String(calls[0].init?.body)) as Record<string, unknown>;
    expect(body.scope).toBe("feedback");
    expect(body.publicId).toBe("11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222");
    expect(String(body.source).startsWith("data:image/jpeg;base64,")).toBe(true);
  });

  it("fetches the employee directory from hrm-core-api instead of SQL joins", async () => {
    process.env.HRM_CORE_API_URL = "http://core.test";
    process.env.INTERNAL_SERVICE_SECRET = "test-internal-secret";
    const calls: { url: string; init?: RequestInit }[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return Response.json({
        employees: [
          { id: "e-1", name: "สมชาย ใจดี", position: "วิศวกร", department: "ก่อสร้าง", active: true },
        ],
      });
    }) as typeof fetch;

    const employees = await listHrmEmployeesForMeeting(undefined as never, { activeOnly: true });
    expect(employees).toEqual([
      { id: "e-1", name: "สมชาย ใจดี", position: "วิศวกร", department: "ก่อสร้าง", active: true },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/internal/employees/directory?activeOnly=true");
    const headers = new Headers(calls[0].init?.headers);
    expect(headers.get("authorization")).toBe("Bearer test-internal-secret");

    // 60s in-process cache: a second call does not re-hit hrm-core-api.
    await listHrmEmployeesForMeeting(undefined as never, { activeOnly: true });
    expect(calls).toHaveLength(1);
  });
});
