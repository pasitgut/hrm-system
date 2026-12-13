// System endpoints for Phase 3 P3-02: integration health summary (replaces
// lib/integrations/status.ts getIntegrationStatus() in the monolith layout)
// and DB readiness (SELECT 1), with a 15s cache + graceful fallback to env
// presence flags when the downstream service URL is not configured.
import { classifyDatabaseError } from "../../db/classify";
import { sqlClient as defaultSql } from "../../db/client";
import {
  INTEGRATION_METADATA,
  type IntegrationKey,
  type IntegrationStatusItem,
  type IntegrationStatusSummary,
} from "./constants";

export type SqlExecutor = Pick<typeof defaultSql, "unsafe">;

export type SystemOptions = {
  checkerServiceUrl?: () => string | undefined;
  storageServiceUrl?: () => string | undefined;
  fetchImpl?: typeof fetch;
  now?: () => number;
};

const CACHE_TTL_MS = 15_000;

function buildItem(key: IntegrationKey, configured: boolean): IntegrationStatusItem {
  const meta = INTEGRATION_METADATA[key];
  return { key, name: meta.name, feature: meta.feature, configured };
}

function isDriveConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_DRIVE_OAUTH_CLIENT_ID?.trim()
    && process.env.GOOGLE_DRIVE_OAUTH_CLIENT_SECRET?.trim()
    && process.env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim(),
  );
}

function isCloudinaryConfigured(): boolean {
  if (process.env.CLOUDINARY_URL?.trim()) return true;
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME?.trim()
    && process.env.CLOUDINARY_API_KEY?.trim()
    && process.env.CLOUDINARY_API_SECRET?.trim(),
  );
}

function isCheckerEnvConfigured(): boolean {
  return Boolean(process.env.CHECKER_API_EMAIL?.trim() && process.env.CHECKER_API_PASSWORD?.trim());
}

async function fetchJsonOk(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs = 3_000,
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const body = await res.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function createIntegrationStatusService(options: SystemOptions = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  let cached: { summary: IntegrationStatusSummary; expiresAt: number } | null = null;

  async function resolveConfigured(): Promise<Record<IntegrationKey, boolean>> {
    const checkerUrl = options.checkerServiceUrl?.() ?? process.env.CHECKER_SERVICE_URL;
    const storageUrl = options.storageServiceUrl?.() ?? process.env.STORAGE_SERVICE_URL;

    const [checkerHealth, storageHealth] = await Promise.all([
      checkerUrl ? fetchJsonOk(fetchImpl, `${checkerUrl.replace(/\/+$/, "")}/health`) : null,
      storageUrl ? fetchJsonOk(fetchImpl, `${storageUrl.replace(/\/+$/, "")}/health`) : null,
    ]);

    return {
      checker: checkerHealth ? checkerHealth.status === "ok" || checkerHealth.configured !== false : isCheckerEnvConfigured(),
      cloudinary: storageHealth ? storageHealth.cloudinaryConfigured === true : isCloudinaryConfigured(),
      googleDrive: storageHealth ? storageHealth.googleDriveConfigured === true : isDriveConfigured(),
    };
  }

  return {
    async getIntegrationStatus(): Promise<IntegrationStatusSummary> {
      if (cached && cached.expiresAt > now()) return cached.summary;
      const configured = await resolveConfigured();
      const items = (Object.keys(INTEGRATION_METADATA) as IntegrationKey[]).map((key) =>
        buildItem(key, configured[key]),
      );
      const summary: IntegrationStatusSummary = {
        googleDrive: configured.googleDrive,
        cloudinary: configured.cloudinary,
        checker: configured.checker,
        unconfigured: items.filter((item) => !item.configured),
      };
      cached = { summary, expiresAt: now() + CACHE_TTL_MS };
      return summary;
    },
  };
}

export async function checkDatabaseReady(
  sql: SqlExecutor = defaultSql,
): Promise<{ ok: true } | { ok: false; reason: string; message?: string; hint?: string }> {
  try {
    await sql.unsafe("SELECT 1");
    return { ok: true };
  } catch (error) {
    const status = classifyDatabaseError(error, process.env.DATABASE_URL);
    return { ok: false, reason: status.reason ?? "unknown", message: status.message, hint: status.hint };
  }
}
