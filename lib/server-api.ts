// Phase 3 P3-08: server-side client for hrm-core-api (future
// apps/web/lib/server-api.ts). Server Components forward the incoming
// `hrm_session` cookie to `${CORE_API_URL}/api/auth/me` etc. instead of
// querying the database. When CORE_API_URL/GATEWAY_INTERNAL_URL is unset the
// monolith keeps its direct-DB paths (same env-gated fallback pattern as the
// checker/storage clients from Phase 1-2), so local dev works unchanged.
import { cache } from "react";
import { cookies } from "next/headers";
import type { SessionPayload } from "@/lib/auth/session";
import { DEFAULT_INTEGRATION_STATUS, type IntegrationStatusSummary } from "@/lib/integrations/constants";
import type { DatabaseHealthStatus } from "@/lib/db/auto-migrate";

export type ServerSessionUser = SessionPayload & {
  id: string;
  permissions: string[];
  employeeName: string | null;
  employeeCode: string | null;
};

export type ServerSessionResult =
  | { status: "ok"; user: ServerSessionUser }
  | { status: "unauthenticated" }
  | { status: "unavailable" };

export function getCoreApiBaseUrl(): string | undefined {
  const raw = process.env.CORE_API_URL?.trim() || process.env.GATEWAY_INTERNAL_URL?.trim();
  if (!raw) return undefined;
  return raw.replace(/\/+$/, "");
}

export function isCoreApiConfigured(): boolean {
  return Boolean(getCoreApiBaseUrl());
}

async function coreFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const base = getCoreApiBaseUrl();
  if (!base) throw new Error("CORE_API_URL is not configured");
  return fetch(`${base}${path}`, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  });
}

const fetchSessionWithCookie = cache(
  async (cookieHeader: string | undefined): Promise<ServerSessionResult> => {
    try {
      const res = await coreFetch("/api/auth/me", {
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
      });
      if (res.status === 401) return { status: "unauthenticated" };
      if (!res.ok) return { status: "unavailable" };
      const body = (await res.json()) as { user?: ServerSessionUser };
      if (!body.user) return { status: "unavailable" };
      return { status: "ok", user: body.user };
    } catch {
      return { status: "unavailable" };
    }
  },
);

// React cache() dedupes within one request; the cookie value is read from
// next/headers so Server Components never touch the DB for session data.
export const getServerSession = cache(async (): Promise<ServerSessionResult> => {
  if (!isCoreApiConfigured()) return { status: "unavailable" };
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join("; ");
  return fetchSessionWithCookie(cookieHeader || undefined);
});

export const getServerIntegrations = cache(
  async (): Promise<{ status: "ok"; summary: IntegrationStatusSummary } | { status: "unavailable" }> => {
    if (!isCoreApiConfigured()) return { status: "unavailable" };
    try {
      const res = await coreFetch("/api/system/integrations");
      if (!res.ok) return { status: "unavailable" };
      return { status: "ok", summary: (await res.json()) as IntegrationStatusSummary };
    } catch {
      return { status: "unavailable" };
    }
  },
);

export const getServerDbStatus = cache(
  async (): Promise<{ status: "ok"; dbStatus: DatabaseHealthStatus } | { status: "unavailable" }> => {
    if (!isCoreApiConfigured()) return { status: "unavailable" };
    try {
      const res = await coreFetch("/api/system/ready");
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; reason?: DatabaseHealthStatus["reason"]; message?: string; hint?: string }
        | null;
      if (res.ok && body?.ok) {
        return { status: "ok", dbStatus: { ready: true, migrated: true } };
      }
      if (body && body.ok === false) {
        return {
          status: "ok",
          dbStatus: {
            ready: false,
            migrated: false,
            reason: body.reason,
            message: body.message,
            hint: body.hint,
          },
        };
      }
      return { status: "unavailable" };
    } catch {
      return { status: "unavailable" };
    }
  },
);

export { DEFAULT_INTEGRATION_STATUS };
