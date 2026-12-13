import type { ExportFormat } from "@hrm/contracts";
import { ServiceClientError, serviceFetchJson, type FetchLike } from "./http";

export type DocumentExportClientConfig = {
  baseUrl: string;
  internalSecret?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
};

export function createDocumentExportClient(config: DocumentExportClientConfig) {
  const { baseUrl, internalSecret, timeoutMs = 45_000, fetchImpl = fetch } = config;
  const trimmedBase = baseUrl.replace(/\/+$/, "");

  async function renderBinary(path: string, body: unknown, requestId?: string): Promise<Response> {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (internalSecret) headers.set("Authorization", `Bearer ${internalSecret}`);
    if (requestId) headers.set("X-Request-Id", requestId);

    const res = await fetchImpl(`${trimmedBase}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new ServiceClientError(
        text || `document-export-service failed (HTTP ${res.status})`,
        res.status,
        "EXPORT_RENDER_FAILED",
        "document-export-service",
      );
    }
    return res;
  }

  return {
    getHealth(requestId?: string) {
      return serviceFetchJson<{ status: string; service: string; fontsLoaded: boolean; chromiumFree: boolean }>({
        baseUrl,
        path: "/health",
        requestId,
        timeoutMs: 5_000,
        serviceName: "document-export-service",
        fetchImpl,
      });
    },

    renderMeetingReport(
      payload: { format: ExportFormat; scores: boolean; fileName?: string; data: unknown },
      requestId?: string,
    ): Promise<Response> {
      return renderBinary("/v1/render/meeting-report", payload, requestId);
    },

    renderSalarySlips(
      payload: { format: ExportFormat; items: unknown[] },
      requestId?: string,
    ): Promise<Response> {
      return renderBinary("/v1/render/salary-slips", payload, requestId);
    },

    renderPdfMake(
      payload: { definition: Record<string, unknown>; fileName?: string },
      requestId?: string,
    ): Promise<Response> {
      return renderBinary("/v1/render/pdfmake", payload, requestId);
    },
  };
}
