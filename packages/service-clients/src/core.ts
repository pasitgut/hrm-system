// Phase 4 P4-05: client for hrm-core-api internal endpoints, replacing direct
// SQL joins into core tables (employees/users) from meeting-service.
// Directory responses are cached in-process for 60s (spec section 2.1).
import { serviceFetchJson, type FetchLike } from "./http";

export type CoreApiClientConfig = {
  baseUrl: string;
  internalSecret?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
  directoryCacheTtlMs?: number;
  now?: () => number;
};

export type CoreSessionUser = {
  sub: string;
  id: string;
  employeeId: string;
  email: string;
  role: string;
  permissions: string[];
  mustChangePassword?: boolean;
  isSystemAdmin?: boolean;
  employeeName: string | null;
  employeeCode: string | null;
};

export type CoreEmployeeDirectoryEntry = {
  id: string;
  name: string;
  position: string;
  department: string;
  active: boolean;
};

// Phase 5 P5-03: LINE bot internal contracts.
export type LineActor = {
  active: boolean;
  employeeId: string;
  userId: string;
  permissions: string[];
  firstName: string;
};

export type LineRecipient = {
  active: boolean;
  employeeId: string;
  lineUid: string | null;
  deletedAt: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  permissions: string[];
};

export type CoreLeaveType = {
  code: string;
  name: string;
  isActive: boolean;
  [key: string]: unknown;
};

export type CoreLeaveStatistics = { sick: string; personal: string; birthday: string };

export type LineRegisterResult =
  | { success: true; unavailable: boolean; name: string }
  | { success: false; unavailable?: boolean; alreadyRegistered?: boolean; alreadyLinked?: boolean; name?: string };

export function createCoreApiClient(config: CoreApiClientConfig) {
  const {
    baseUrl,
    internalSecret,
    timeoutMs = 15_000,
    fetchImpl,
    directoryCacheTtlMs = 60_000,
    now = Date.now,
  } = config;

  const directoryCache = new Map<string, { employees: CoreEmployeeDirectoryEntry[]; expiresAt: number }>();

  return {
    async introspectAuth(token: string, requestId?: string) {
      return serviceFetchJson<{ active: boolean; user?: CoreSessionUser }>({
        baseUrl,
        path: "/internal/auth/introspect",
        method: "POST",
        body: { token },
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "hrm-core-api",
        fetchImpl,
      });
    },

    async getEmployeeDirectory(
      options: { activeOnly?: boolean } = {},
      requestId?: string,
    ): Promise<{ employees: CoreEmployeeDirectoryEntry[] }> {
      const activeOnly = options.activeOnly ?? true;
      const cacheKey = activeOnly ? "active" : "all";
      const cached = directoryCache.get(cacheKey);
      if (cached && cached.expiresAt > now()) {
        return { employees: cached.employees };
      }
      const result = await serviceFetchJson<{ employees: CoreEmployeeDirectoryEntry[] }>({
        baseUrl,
        path: `/internal/employees/directory?activeOnly=${activeOnly}`,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "hrm-core-api",
        fetchImpl,
      });
      directoryCache.set(cacheKey, { employees: result.employees, expiresAt: now() + directoryCacheTtlMs });
      return result;
    },

    // --- Phase 5: LINE internal endpoints ---
    registerLineUser(lineUid: string, empCode: string, requestId?: string) {
      return serviceFetchJson<LineRegisterResult>({
        baseUrl,
        path: "/internal/line/register",
        method: "POST",
        body: { lineUid, empCode },
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "hrm-core-api",
        fetchImpl,
      });
    },

    getLineActor(lineUid: string, requestId?: string) {
      return serviceFetchJson<LineActor>({
        baseUrl,
        path: `/internal/line/actor/${encodeURIComponent(lineUid)}`,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "hrm-core-api",
        fetchImpl,
      });
    },

    getLineRecipient(employeeId: string, requestId?: string) {
      return serviceFetchJson<LineRecipient>({
        baseUrl,
        path: `/internal/line/recipient/${encodeURIComponent(employeeId)}`,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "hrm-core-api",
        fetchImpl,
      });
    },

    getInternalLeaveTypes(requestId?: string) {
      return serviceFetchJson<{ leaveTypes: CoreLeaveType[] }>({
        baseUrl,
        path: "/internal/leave/types",
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "hrm-core-api",
        fetchImpl,
      });
    },

    getInternalLeaveStatistics(employeeId: string, year?: number, requestId?: string) {
      const query = year ? `?year=${year}` : "";
      return serviceFetchJson<{ statistics: CoreLeaveStatistics }>({
        baseUrl,
        path: `/internal/leave/statistics/${encodeURIComponent(employeeId)}${query}`,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "hrm-core-api",
        fetchImpl,
      });
    },

    createInternalLeave(
      payload: { actorLineUid: string; input: Record<string, unknown>; channel?: string },
      idempotencyKey?: string,
      requestId?: string,
    ) {
      return serviceFetchJson<{ id: string; replayed?: boolean }>({
        baseUrl,
        path: "/internal/leave",
        method: "POST",
        body: payload,
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "hrm-core-api",
        fetchImpl,
      });
    },

    decideInternalLeave(
      id: string,
      payload: { actorLineUid: string; decision: "approved" | "rejected"; note?: string | null; expectedRevision?: string },
      idempotencyKey?: string,
      requestId?: string,
    ) {
      return serviceFetchJson<{ id: string; replayed?: boolean }>({
        baseUrl,
        path: `/internal/leave/${encodeURIComponent(id)}/decision`,
        method: "POST",
        body: payload,
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "hrm-core-api",
        fetchImpl,
      });
    },

    cancelInternalLeave(
      id: string,
      payload: { actorLineUid: string },
      idempotencyKey?: string,
      requestId?: string,
    ) {
      return serviceFetchJson<{ id: string; replayed?: boolean }>({
        baseUrl,
        path: `/internal/leave/${encodeURIComponent(id)}/cancel`,
        method: "POST",
        body: payload,
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "hrm-core-api",
        fetchImpl,
      });
    },
  };
}

export type CoreApiClient = ReturnType<typeof createCoreApiClient>;
