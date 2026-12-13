import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "bun:test";
import { createLineBotApp } from "../src/app";
import { LINE_ADMIN_TABLES } from "../src/admin";
import { isLeaveChangedEvent } from "../src/line/outbox";

const INTERNAL_SECRET = "line-bot-test-internal-secret";
const INTEGRATION_SECRET = "line-bot-test-integration-secret";
const CHANNEL_SECRET = "line-bot-test-channel-secret";

const ENV_KEYS = [
  "LINE_BOT_ENABLED",
  "LINE_CHANNEL_SECRET",
  "LINE_DATABASE_URL",
  "DATABASE_URL",
  "HRM_CORE_API_URL",
] as const;
const snapshot = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (snapshot[key] === undefined) delete process.env[key];
    else process.env[key] = snapshot[key];
  }
});

function makeApp() {
  return createLineBotApp({
    disableRequestLogs: true,
    internalSecret: () => INTERNAL_SECRET,
    lineIntegrationSecret: () => INTEGRATION_SECRET,
  });
}

describe("line-bot-service (Phase 5)", () => {
  it("exposes /health with bot configuration state", async () => {
    delete process.env.LINE_BOT_ENABLED;
    const app = makeApp();
    const res = await app.handle(new Request("http://localhost/health"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.service).toBe("line-bot-service");
    expect(body.botEnabled).toBe(false);
  });

  it("rejects webhooks with 503 while the bot is disabled", async () => {
    delete process.env.LINE_BOT_ENABLED;
    const app = makeApp();
    const res = await app.handle(
      new Request("http://localhost/api/line/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-line-signature": "AAAA" },
        body: JSON.stringify({ events: [] }),
      }),
    );
    expect(res.status).toBe(503);
  });

  it("verifies x-line-signature against the raw body (401 on mismatch)", async () => {
    process.env.LINE_BOT_ENABLED = "true";
    process.env.LINE_CHANNEL_SECRET = CHANNEL_SECRET;
    const app = makeApp();
    const res = await app.handle(
      new Request("http://localhost/api/line/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-line-signature": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" },
        body: JSON.stringify({ events: [] }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it("accepts a correctly signed webhook (503 only because no DB is configured in test)", async () => {
    process.env.LINE_BOT_ENABLED = "true";
    process.env.LINE_CHANNEL_SECRET = CHANNEL_SECRET;
    delete process.env.LINE_DATABASE_URL;
    delete process.env.DATABASE_URL;
    const body = JSON.stringify({
      events: [
        {
          webhookEventId: "test-event-1",
          timestamp: Date.now(),
          type: "message",
          source: { type: "user", userId: "U123" },
          message: { type: "text", text: "สวัสดี" },
        },
      ],
    });
    const signature = createHmac("sha256", CHANNEL_SECRET).update(body).digest("base64");
    const app = makeApp();
    const res = await app.handle(
      new Request("http://localhost/api/line/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-line-signature": signature },
        body,
      }),
    );
    // Signature passed (not 401/400) — persistence fails without a DB, which
    // the handler surfaces as 503 so LINE retries the delivery.
    expect(res.status).toBe(503);
  });

  it("guards the retry cron endpoint with LINE_INTEGRATION_SECRET", async () => {
    const app = makeApp();
    const unauthenticated = await app.handle(
      new Request("http://localhost/api/internal/integrations/retry", { method: "POST" }),
    );
    expect(unauthenticated.status).toBe(401);

    process.env.LINE_BOT_ENABLED = "false";
    const ok = await app.handle(
      new Request("http://localhost/api/internal/integrations/retry", {
        method: "POST",
        headers: { authorization: `Bearer ${INTEGRATION_SECRET}` },
      }),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ completed: 0, failed: 0 });
  });

  it("guards leave-changed events with the internal secret and validates payloads", async () => {
    const app = makeApp();
    const denied = await app.handle(
      new Request("http://localhost/v1/events/leave-changed", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(denied.status).toBe(401);

    const invalid = await app.handle(
      new Request("http://localhost/v1/events/leave-changed", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${INTERNAL_SECRET}`,
        },
        body: JSON.stringify({ no: "fields" }),
      }),
    );
    expect(invalid.status).toBe(400);
  });

  it("validates leave-changed event shapes", () => {
    const valid = {
      leaveRequestId: "00000000-0000-0000-0000-000000000001",
      status: "pending",
      channel: "Web",
      employee: { id: "e-1", name: "สมชาย ใจดี", code: "0042", lineUid: "U1" },
      leave: {
        type: "ลากิจ", startOn: "2026-12-14", endOn: "2026-12-14", session: "full",
        reason: null, revision: "1.0", decidedAt: null,
      },
      statistics: null,
      approverRecipients: [],
      decider: null,
    };
    expect(isLeaveChangedEvent(valid)).toBe(true);
    expect(isLeaveChangedEvent({ ...valid, leaveRequestId: undefined })).toBe(false);
    expect(isLeaveChangedEvent(null)).toBe(false);
  });

  it("exposes only the four allowlisted line_* admin tables", () => {
    expect(Object.keys(LINE_ADMIN_TABLES).sort()).toEqual([
      "line_bot_states",
      "line_calendar_events",
      "line_integration_jobs",
      "line_webhook_events",
    ]);
  });

  it("guards internal admin endpoints with the internal secret", async () => {
    const app = makeApp();
    const res = await app.handle(new Request("http://localhost/internal/admin/line/line_integration_jobs"));
    expect(res.status).toBe(401);
  });
});
