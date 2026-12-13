import { describe, expect, it } from "bun:test";
import { ServiceClientError, serviceFetchJson } from "../src/index";

describe("@hrm/service-clients", () => {
  it("attaches internal bearer token and x-request-id headers", async () => {
    let seenUrl = "";
    let seenHeaders: Headers | null = null;

    const mockFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input);
      seenHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify({ ok: true, count: 3 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const data = await serviceFetchJson<{ ok: boolean; count: number }>({
      baseUrl: "https://checker.internal/",
      path: "/v1/inspections",
      internalSecret: "svc-secret",
      requestId: "req-99",
      serviceName: "checker-service",
      fetchImpl: mockFetch,
    });

    expect(seenUrl).toBe("https://checker.internal/v1/inspections");
    expect(seenHeaders!.get("authorization")).toBe("Bearer svc-secret");
    expect(seenHeaders!.get("x-request-id")).toBe("req-99");
    expect(data).toEqual({ ok: true, count: 3 });
  });

  it("maps downstream error responses to ServiceClientError", async () => {
    const mockFetch = async () =>
      new Response(JSON.stringify({ error: "Upstream failed", code: "CHECKER_AUTH_FAILED" }), {
        status: 502,
        headers: { "Content-Type": "application/json" },
      });

    await expect(
      serviceFetchJson({
        baseUrl: "https://checker.internal",
        path: "/v1/inspections",
        serviceName: "checker-service",
        fetchImpl: mockFetch,
      }),
    ).rejects.toMatchObject({
      name: "ServiceClientError",
      status: 502,
      code: "CHECKER_AUTH_FAILED",
      message: "Upstream failed",
    } satisfies Partial<ServiceClientError>);
  });
});
