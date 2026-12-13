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
  };
}

export type CoreApiClient = ReturnType<typeof createCoreApiClient>;
