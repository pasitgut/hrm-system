import { resolveRoute, type GatewayEnv } from "./routes";

export type { GatewayEnv };

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export async function handleGatewayRequest(
  request: Request,
  env: GatewayEnv,
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  const incomingUrl = new URL(request.url);
  const requestId = request.headers.get("x-request-id")?.trim() || crypto.randomUUID();

  const resolved = resolveRoute(incomingUrl.pathname, env);
  if (resolved.blocked) {
    return new Response(
      JSON.stringify({ success: false, error: "Not Found", code: "INTERNAL_ROUTE_BLOCKED" }),
      {
        status: resolved.status,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "X-Request-Id": requestId,
        },
      },
    );
  }

  const upstreamUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, resolved.targetOrigin);
  const headers = new Headers(request.headers);
  headers.set("x-request-id", requestId);
  headers.set("x-forwarded-host", incomingUrl.host);
  headers.set("x-forwarded-proto", incomingUrl.protocol.replace(/:$/, ""));
  headers.delete("host");

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const upstreamResponse = await fetchImpl(upstreamUrl.toString(), {
    method: request.method,
    headers,
    // Forward raw body stream untouched so webhook signatures (e.g. LINE x-line-signature) remain intact.
    body: hasBody ? request.body : undefined,
    redirect: "manual",
  });

  const responseHeaders = new Headers(upstreamResponse.headers);
  responseHeaders.set("x-request-id", requestId);
  responseHeaders.set("x-gateway-service", resolved.service);

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

export async function handleScheduledCron(
  cron: string,
  env: GatewayEnv,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  if (cron === "*/5 * * * *") {
    const target = env.LINE_BOT_ORIGIN?.trim() || env.WEB_ORIGIN?.trim();
    const secret = env.LINE_INTEGRATION_SECRET?.trim();
    if (!target || !secret) return;
    await fetchImpl(`${target.replace(/\/+$/, "")}/api/internal/integrations/retry`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
    });
    return;
  }

  if (cron === "0 1 * * *") {
    const target = env.CORE_API_ORIGIN?.trim() || env.WEB_ORIGIN?.trim();
    if (!target) return;
    await fetchImpl(`${target.replace(/\/+$/, "")}/api/system/ready`, {
      method: "GET",
    });
  }
}

export default {
  fetch(request: Request, env: GatewayEnv): Promise<Response> {
    return handleGatewayRequest(request, env);
  },
  async scheduled(controller: { cron: string }, env: GatewayEnv): Promise<void> {
    await handleScheduledCron(controller.cron, env);
  },
};
