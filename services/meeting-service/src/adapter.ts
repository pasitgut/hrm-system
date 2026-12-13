// Phase 4 P4-02: mounts the copied Next.js meeting handlers behind Elysia
// (same adapter pattern as hrm-core-api's legacy adapter), preserving paths,
// mutationGuard, and response formats 100%. NextRequest construction keeps
// `req.cookies` / `req.nextUrl` semantics the handlers rely on.
import type { Elysia } from "elysia";
import { NextRequest } from "next/server";
import * as appRoute from "./handlers/app-route";
import * as joinRoute from "./handlers/join-route";
import * as exportRoute from "./handlers/export-route";

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, unknown>> }) => Promise<Response>;

async function invoke(
  mod: Record<string, unknown>,
  request: Request,
  params: Record<string, unknown>,
): Promise<Response> {
  const handler = mod[request.method.toUpperCase()] as Handler | undefined;
  if (!handler) {
    return Response.json({ error: "Method Not Allowed" }, { status: 405 });
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const bodyBuffer = hasBody ? await request.arrayBuffer() : undefined;
  const nextRequest = new NextRequest(request.url, {
    method: request.method,
    headers: request.headers,
    ...(bodyBuffer && bodyBuffer.byteLength > 0 ? { body: new Uint8Array(bodyBuffer) } : {}),
  });
  const result = await handler(nextRequest, { params: Promise.resolve(params) });
  // Re-wrap as a plain Response (see hrm-core-api legacy adapter note).
  return new Response(result.body, {
    status: result.status,
    statusText: result.statusText,
    headers: result.headers,
  });
}

function guard(handler: () => Promise<Response>): Promise<Response> {
  return handler().catch((error) => {
    console.error("[meeting-service] handler failed:", error instanceof Error ? error.message : String(error));
    return Response.json({ error: "Internal Server Error" }, { status: 500 });
  });
}

export function registerMeetingRoutes(app: Elysia) {
  const appMod = appRoute as unknown as Record<string, unknown>;
  const joinMod = joinRoute as unknown as Record<string, unknown>;
  const exportMod = exportRoute as unknown as Record<string, unknown>;

  // Catch-all app API: /api/meeting/app/[[...path]]
  app.all("/api/meeting/app", ({ request }) =>
    guard(() => invoke(appMod, request, { path: [] })),
  );
  app.all("/api/meeting/app/*", ({ request }) => {
    const url = new URL(request.url);
    const rest = url.pathname.replace("/api/meeting/app", "").split("/").filter(Boolean);
    return guard(() => invoke(appMod, request, { path: rest }));
  });

  app.all("/api/meeting/join/:token", ({ request, params }) =>
    guard(() => invoke(joinMod, request, { token: (params as { token: string }).token })),
  );

  app.get("/api/meeting/export/:id", ({ request, params }) =>
    guard(() => invoke(exportMod, request, { id: (params as { id: string }).id })),
  );

  return app;
}
