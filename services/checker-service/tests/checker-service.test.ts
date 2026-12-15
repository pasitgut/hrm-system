import { describe, expect, it } from "vitest";
import { MemoryCacheStore } from "../src/cache";
import { CircuitBreaker } from "../src/circuit-breaker";
import { createCheckerApp } from "../src/app";
import { splitDateRangeIntoWindows, toBuddhist, toChristian } from "../src/grouping";

const INTERNAL_SECRET = "test-internal-secret";

function authedRequest(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${INTERNAL_SECRET}`);
  return new Request(`http://localhost${path}`, { ...init, headers });
}

function makeRow(index: number, overrides: Record<string, unknown> = {}) {
  return {
    request_status: "1",
    inspect_no: "1",
    confirm_date: "15/06/2569",
    house_developer_note: `รายการตรวจที่ ${index}`,
    address_no: `100/${index}`,
    project_text: "โครงการทดสอบ",
    ...overrides,
  };
}

describe("checker-service", () => {
  it("converts dates between Christian and Buddhist years and splits 7-day windows", () => {
    expect(toBuddhist("15/06/2026")).toBe("15/06/2569");
    expect(toChristian("15/06/2569")).toBe("15/06/2026");
    expect(splitDateRangeIntoWindows("01/06/2026", "16/06/2026", 7)).toEqual([
      { start: "01/06/2026", end: "07/06/2026" },
      { start: "08/06/2026", end: "14/06/2026" },
      { start: "15/06/2026", end: "16/06/2026" },
    ]);
  });

  it("rejects unauthorized callers on /v1/* and exposes /health publicly", async () => {
    const app = createCheckerApp({
      disableRequestLogs: true,
      internalSecret: () => INTERNAL_SECRET,
      checkerOptions: { email: () => undefined, password: () => undefined },
    });

    const health = await app.handle(new Request("http://localhost/health"));
    expect(health.status).toBe(200);
    const healthBody = await health.json();
    expect(healthBody.configured).toBe(false);
    expect(healthBody.circuitState).toBe("closed");

    const unauth = await app.handle(
      new Request("http://localhost/v1/inspections?start=01/06/2026&end=01/06/2026"),
    );
    expect(unauth.status).toBe(401);
  });

  it("returns 503 CHECKER_NOT_CONFIGURED when credentials are missing", async () => {
    const app = createCheckerApp({
      disableRequestLogs: true,
      internalSecret: () => INTERNAL_SECRET,
      checkerOptions: { email: () => undefined, password: () => undefined },
    });

    const res = await app.handle(authedRequest("/v1/inspections?start=01/06/2026&end=01/06/2026"));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ success: false, code: "CHECKER_NOT_CONFIGURED" });
  });

  it("logs in, retries on HTML response, filters rows, caches, and invalidates cache", async () => {
    let loginCount = 0;
    let tableCalls = 0;
    let returnHtmlOnce = true;

    const mockFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/adminlogin")) {
        return new Response("ok", {
          status: 200,
          headers: { "set-cookie": `ci_session=sess-${loginCount + 1}; Path=/` },
        });
      }
      if (url.endsWith("/adminlogin/admin_login")) {
        loginCount += 1;
        return new Response(null, { status: 302, headers: { location: "/home" } });
      }
      if (url.endsWith("/inspectoraccept/get_table_mobile")) {
        tableCalls += 1;
        const form = new URLSearchParams(String(init?.body ?? ""));
        const page = Number(form.get("page"));
        if (returnHtmlOnce) {
          returnHtmlOnce = false;
          return new Response("<!DOCTYPE html><html>login</html>", { status: 200 });
        }
        if (page === 0) {
          return new Response(
            JSON.stringify([
              makeRow(1, { request_status: "1" }),
              makeRow(2, { request_status: "9" }), // filtered out
              makeRow(3, { request_status: "2" }),
            ]),
            { status: 200 },
          );
        }
        return new Response("[]", { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    const app = createCheckerApp({
      disableRequestLogs: true,
      internalSecret: () => INTERNAL_SECRET,
      checkerOptions: {
        email: () => "bot@example.com",
        password: () => "pass",
        cache: new MemoryCacheStore(),
        fetchImpl: mockFetch,
      },
    });

    const res1 = await app.handle(authedRequest("/v1/inspections?start=15/06/2026&end=15/06/2026&grouped=true"));
    expect(res1.status).toBe(200);
    const body1 = await res1.json();
    expect(body1.cached).toBe(false);
    expect(body1.rows).toHaveLength(2);
    expect(body1.grouped).toHaveLength(2);
    expect(body1.hasMore).toBe(false);
    expect(loginCount).toBe(2); // initial + re-login after HTML

    // Second request hits cache
    const callsBefore = tableCalls;
    const res2 = await app.handle(authedRequest("/v1/inspections?start=15/06/2026&end=15/06/2026"));
    const body2 = await res2.json();
    expect(body2.cached).toBe(true);
    expect(tableCalls).toBe(callsBefore);

    // Invalidate cache
    const inv = await app.handle(
      authedRequest("/v1/cache/invalidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start: "15/06/2026", end: "15/06/2026" }),
      }),
    );
    expect(inv.status).toBe(200);
    expect((await inv.json()).cleared).toBeGreaterThanOrEqual(1);
  });

  it("supports >50 pages and chunked pagination with startPage/maxPages/nextPage/hasMore", async () => {
    const TOTAL_PAGES = 55;
    const mockFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/adminlogin")) {
        return new Response("ok", { status: 200, headers: { "set-cookie": "ci_session=big; Path=/" } });
      }
      if (url.endsWith("/adminlogin/admin_login")) {
        return new Response(null, { status: 302, headers: { location: "/home" } });
      }
      const form = new URLSearchParams(String(init?.body ?? ""));
      const page = Number(form.get("page"));
      if (page < TOTAL_PAGES) {
        return new Response(JSON.stringify([makeRow(page + 1)]), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    };

    const app = createCheckerApp({
      disableRequestLogs: true,
      internalSecret: () => INTERNAL_SECRET,
      checkerOptions: {
        email: () => "bot@example.com",
        password: () => "pass",
        cache: new MemoryCacheStore(),
        fetchImpl: mockFetch,
      },
    });

    // Single shot fetching 60 pages (>50 subrequests!)
    const full = await app.handle(
      authedRequest("/v1/inspections?start=15/06/2026&end=15/06/2026&maxPages=60&grouped=false"),
    );
    const fullBody = await full.json();
    expect(full.status).toBe(200);
    expect(fullBody.rows).toHaveLength(55);
    expect(fullBody.hasMore).toBe(false);
    expect(fullBody.nextPage).toBeNull();

    // Chunked pagination: 25 pages at a time
    const chunk1 = await app.handle(
      authedRequest("/v1/inspections?start=15/06/2026&end=15/06/2026&startPage=0&maxPages=25&bypassCache=true&grouped=false"),
    );
    const c1 = await chunk1.json();
    expect(c1.rows).toHaveLength(25);
    expect(c1.hasMore).toBe(true);
    expect(c1.nextPage).toBe(25);

    const chunk2 = await app.handle(
      authedRequest("/v1/inspections?start=15/06/2026&end=15/06/2026&startPage=25&maxPages=35&bypassCache=true&grouped=false"),
    );
    const c2 = await chunk2.json();
    expect(c2.rows).toHaveLength(30);
    expect(c2.hasMore).toBe(false);
    expect(c2.nextPage).toBeNull();
  });

  it("coalesces concurrent cold-start logins with single-flight lock", async () => {
    let loginCount = 0;
    const mockFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/adminlogin")) {
        await new Promise((resolve) => setTimeout(resolve, 15));
        return new Response("ok", { status: 200, headers: { "set-cookie": "ci_session=shared; Path=/" } });
      }
      if (url.endsWith("/adminlogin/admin_login")) {
        loginCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 15));
        return new Response(null, { status: 302, headers: { location: "/home" } });
      }
      const form = new URLSearchParams(String(init?.body ?? ""));
      const page = Number(form.get("page"));
      return new Response(page === 0 ? JSON.stringify([makeRow(1)]) : "[]", { status: 200 });
    };

    const app = createCheckerApp({
      disableRequestLogs: true,
      internalSecret: () => INTERNAL_SECRET,
      checkerOptions: {
        email: () => "bot@example.com",
        password: () => "pass",
        cache: new MemoryCacheStore(),
        fetchImpl: mockFetch,
      },
    });

    const responses = await Promise.all([
      app.handle(authedRequest("/v1/inspections?start=01/06/2026&end=01/06/2026")),
      app.handle(authedRequest("/v1/inspections?start=02/06/2026&end=02/06/2026")),
      app.handle(authedRequest("/v1/inspections?start=03/06/2026&end=03/06/2026")),
      app.handle(authedRequest("/v1/inspections?start=04/06/2026&end=04/06/2026")),
      app.handle(authedRequest("/v1/inspections?start=05/06/2026&end=05/06/2026")),
    ]);

    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect(loginCount).toBe(1);
  });

  it("opens circuit breaker after 3 consecutive upstream failures", async () => {
    const failingFetch = async () => new Response("error", { status: 500 });
    const app = createCheckerApp({
      disableRequestLogs: true,
      internalSecret: () => INTERNAL_SECRET,
      checkerOptions: {
        email: () => "bot@example.com",
        password: () => "pass",
        cache: new MemoryCacheStore(),
        breaker: new CircuitBreaker(3, 30_000),
        fetchImpl: failingFetch,
      },
    });

    for (let i = 0; i < 3; i++) {
      const res = await app.handle(authedRequest("/v1/inspections?start=01/06/2026&end=01/06/2026"));
      expect(res.status).toBe(502);
    }

    const blocked = await app.handle(authedRequest("/v1/inspections?start=01/06/2026&end=01/06/2026"));
    expect(blocked.status).toBe(503);
    expect(await blocked.json()).toMatchObject({ success: false, code: "CHECKER_CIRCUIT_OPEN" });
  });
});
