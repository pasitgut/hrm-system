import { describe, expect, it } from "bun:test";
import { handleGatewayRequest, handleScheduledCron, type GatewayEnv } from "../src/index";
import { resolveRoute } from "../src/routes";

describe("@hrm/gateway", () => {
  const env: GatewayEnv = {
    WEB_ORIGIN: "https://web.example.com",
    CORE_API_ORIGIN: "https://core.example.com",
    CHECKER_ORIGIN: "https://checker.example.com",
    STORAGE_ORIGIN: "https://storage.example.com",
    EXPORT_ORIGIN: "https://export.example.com",
    MEETING_ORIGIN: "https://meeting.example.com",
    LINE_BOT_ORIGIN: "https://line.example.com",
    LINE_INTEGRATION_SECRET: "cron-secret",
  };

  it("blocks /internal/* and /v1/* paths from public access with 404", async () => {
    const res1 = await handleGatewayRequest(new Request("https://hrm.example.com/internal/auth/introspect"), env);
    expect(res1.status).toBe(404);
    expect(res1.headers.get("x-request-id")).toBeTruthy();

    const res2 = await handleGatewayRequest(new Request("https://hrm.example.com/v1/inspections"), env);
    expect(res2.status).toBe(404);
  });

  it("routes each API prefix to its designated microservice", () => {
    expect(resolveRoute("/api/checker/health", env)).toEqual({
      blocked: false,
      targetOrigin: "https://checker.example.com",
      service: "checker-service",
    });
    expect(resolveRoute("/api/media/signature", env)).toEqual({
      blocked: false,
      targetOrigin: "https://storage.example.com",
      service: "media-storage-service",
    });
    expect(resolveRoute("/api/salary-slips/parse", env)).toEqual({
      blocked: false,
      targetOrigin: "https://export.example.com",
      service: "document-export-service",
    });
    expect(resolveRoute("/api/meeting/app/meetings", env)).toEqual({
      blocked: false,
      targetOrigin: "https://meeting.example.com",
      service: "meeting-service",
    });
    expect(resolveRoute("/api/line/webhook", env)).toEqual({
      blocked: false,
      targetOrigin: "https://line.example.com",
      service: "line-bot-service",
    });
    expect(resolveRoute("/api/employees", env)).toEqual({
      blocked: false,
      targetOrigin: "https://core.example.com",
      service: "hrm-core-api",
    });
    expect(resolveRoute("/work-tracking", env)).toEqual({
      blocked: false,
      targetOrigin: "https://web.example.com",
      service: "web",
    });
  });

  it("falls back to WEB_ORIGIN during Strangler Fig migration when service origins are unset", () => {
    const stranglerEnv: GatewayEnv = { WEB_ORIGIN: "http://127.0.0.1:3000" };
    expect(resolveRoute("/api/employees", stranglerEnv)).toEqual({
      blocked: false,
      targetOrigin: "http://127.0.0.1:3000",
      service: "hrm-core-api",
    });
  });

  it("preserves raw webhook body and injects x-request-id", async () => {
    const rawBody = '{"events":[{"type":"message","text":"สวัสดี"}]}';
    let forwardedBody = "";
    let forwardedSig: string | null = "";
    let forwardedReqId: string | null = "";

    const mockFetch = async (_url: RequestInfo | URL, init?: RequestInit) => {
      forwardedBody = init?.body ? await new Response(init.body).text() : "";
      const h = new Headers(init?.headers);
      forwardedSig = h.get("x-line-signature");
      forwardedReqId = h.get("x-request-id");
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const res = await handleGatewayRequest(
      new Request("https://hrm.example.com/api/line/webhook", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-line-signature": "sig-abc",
        },
        body: rawBody,
      }),
      env,
      mockFetch,
    );

    expect(res.status).toBe(200);
    expect(forwardedBody).toBe(rawBody);
    expect(forwardedSig).toBe("sig-abc");
    expect(forwardedReqId).toBeTruthy();
    expect(res.headers.get("x-gateway-service")).toBe("line-bot-service");
  });

  it("triggers LINE retry and Supabase daily ping via scheduled cron handler", async () => {
    const calls: Array<{ url: string; method?: string; auth?: string | null }> = [];
    const mockFetch = async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(url),
        method: init?.method,
        auth: new Headers(init?.headers).get("authorization"),
      });
      return new Response("ok", { status: 200 });
    };

    await handleScheduledCron("*/5 * * * *", env, mockFetch);
    await handleScheduledCron("0 1 * * *", env, mockFetch);

    expect(calls).toEqual([
      {
        url: "https://line.example.com/api/internal/integrations/retry",
        method: "POST",
        auth: "Bearer cron-secret",
      },
      {
        url: "https://core.example.com/api/system/ready",
        method: "GET",
        auth: null,
      },
    ]);
  });
});
