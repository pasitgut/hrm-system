// Phase 5 P5-06: when LINE_BOT_SERVICE_URL is configured, admin-data
// reads/edits for the four line_* tables proxy to line-bot-service's
// internal admin endpoints instead of querying bot tables directly from
// hrm-core-api. Authorization still happens in the route handlers
// (requireAdminDataApiUser) before anything is proxied; the bot service
// additionally requires the internal bearer secret server-to-server.
import { NextResponse } from "next/server";

export const LINE_ADMIN_TABLES = new Set([
  "line_calendar_events",
  "line_integration_jobs",
  "line_bot_states",
  "line_webhook_events",
]);

export function isLineAdminTable(table: string): boolean {
  return LINE_ADMIN_TABLES.has(table);
}

function botBaseUrl(): string | undefined {
  return process.env.LINE_BOT_SERVICE_URL?.trim() || undefined;
}

async function proxyToBot(path: string, init: RequestInit): Promise<NextResponse> {
  const baseUrl = botBaseUrl() as string;
  const headers = new Headers(init.headers);
  const secret = process.env.INTERNAL_SERVICE_SECRET?.trim();
  if (secret) headers.set("Authorization", `Bearer ${secret}`);
  const response = await fetch(`${baseUrl.replace(/\/+$/, "")}${path}`, { ...init, headers });
  const text = await response.text();
  return new NextResponse(text, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}

export function shouldProxyLineAdmin(table: string): boolean {
  return isLineAdminTable(table) && Boolean(botBaseUrl());
}

export function proxyLineAdminList(table: string, searchParams: URLSearchParams): Promise<NextResponse> {
  const query = new URLSearchParams({
    search: searchParams.get("search") ?? "",
    page: searchParams.get("page") ?? "1",
    pageSize: searchParams.get("pageSize") ?? "50",
  });
  return proxyToBot(`/internal/admin/line/${encodeURIComponent(table)}?${query}`, { method: "GET" });
}

export function proxyLineAdminUpdate(
  table: string,
  id: string,
  body: Record<string, unknown>,
): Promise<NextResponse> {
  return proxyToBot(`/internal/admin/line/${encodeURIComponent(table)}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function proxyLineAdminDelete(table: string, id: string): Promise<NextResponse> {
  return proxyToBot(`/internal/admin/line/${encodeURIComponent(table)}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
