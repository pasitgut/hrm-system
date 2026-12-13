import type {
  CheckerHealthResponse,
  CheckerInspectionResponse,
  CheckerInvalidateRequest,
} from "@hrm/contracts";
import { serviceFetchJson, type FetchLike } from "./http";

export type CheckerServiceClientConfig = {
  baseUrl: string;
  internalSecret?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
};

export function createCheckerServiceClient(config: CheckerServiceClientConfig) {
  const { baseUrl, internalSecret, timeoutMs = 25_000, fetchImpl } = config;

  return {
    getHealth(requestId?: string): Promise<CheckerHealthResponse> {
      return serviceFetchJson<CheckerHealthResponse>({
        baseUrl,
        path: "/health",
        requestId,
        timeoutMs: 5_000,
        serviceName: "checker-service",
        fetchImpl,
      });
    },

    getInspections(
      params: {
        start: string;
        end: string;
        grouped?: boolean;
        startPage?: number;
        maxPages?: number;
        bypassCache?: boolean;
      },
      requestId?: string,
    ): Promise<CheckerInspectionResponse> {
      const query = new URLSearchParams({
        start: params.start,
        end: params.end,
        grouped: String(params.grouped ?? true),
      });
      if (params.startPage !== undefined) query.set("startPage", String(params.startPage));
      if (params.maxPages !== undefined) query.set("maxPages", String(params.maxPages));
      if (params.bypassCache) query.set("bypassCache", "true");

      return serviceFetchJson<CheckerInspectionResponse>({
        baseUrl,
        path: `/v1/inspections?${query.toString()}`,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "checker-service",
        fetchImpl,
      });
    },

    invalidateCache(
      payload: CheckerInvalidateRequest = { resetSession: false },
      requestId?: string,
    ): Promise<{ success: true; cleared: number }> {
      return serviceFetchJson<{ success: true; cleared: number }>({
        baseUrl,
        path: "/v1/cache/invalidate",
        method: "POST",
        body: payload,
        internalSecret,
        requestId,
        timeoutMs: 5_000,
        serviceName: "checker-service",
        fetchImpl,
      });
    },
  };
}
