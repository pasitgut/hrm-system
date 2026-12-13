// Phase 4 P4-05: employee directory lookups go through hrm-core-api
// (`GET /internal/employees/directory`, 60s cache in coreClient) instead of
// SQL joins into the core `employees`/`positions`/`departments` tables.
// When HRM_CORE_API_URL is unset (local dev / rollback), the original direct
// SQL queries against the shared database remain as fallback.
import { createCoreApiClient } from "@hrm/service-clients";
import { sqlClient } from "../db/client";
import type { Employee } from "@hrm/meeting-domain";

export interface QueryExecutor {
  query<T = Record<string, any>>(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number }>;
}

function createExecutor(
  client: Pick<typeof sqlClient, "unsafe">,
): QueryExecutor {
  return {
    async query<T = Record<string, any>>(text: string, params?: unknown[]) {
      const res = await client.unsafe(text, (params ?? []) as any[]);
      return {
        rows: Array.from(res) as T[],
        rowCount: typeof res.count === "number" ? res.count : res.length,
      };
    },
  };
}

export const meetingDb: QueryExecutor = createExecutor(sqlClient);

export async function withMeetingTransaction<T>(
  fn: (tx: QueryExecutor) => Promise<T>,
): Promise<T> {
  return sqlClient.begin(async (txSql) =>
    fn(createExecutor(txSql)),
  ) as Promise<T>;
}

function getCoreApiBaseUrl(): string | undefined {
  return process.env.HRM_CORE_API_URL?.trim() || undefined;
}

// Shared client instance so the 60s directory cache persists across
// requests. Lazy so env changes (tests/local dev) are picked up correctly.
let cachedCoreClient: ReturnType<typeof createCoreApiClient> | null = null;
let cachedBaseUrl: string | undefined;
function getCoreClient() {
  const baseUrl = getCoreApiBaseUrl();
  if (!baseUrl) return null;
  if (!cachedCoreClient || cachedBaseUrl !== baseUrl) {
    cachedCoreClient = createCoreApiClient({
      baseUrl,
      internalSecret: process.env.INTERNAL_SERVICE_SECRET?.trim(),
    });
    cachedBaseUrl = baseUrl;
  }
  return cachedCoreClient;
}

export async function listHrmEmployeesForMeeting(
  exec: QueryExecutor = meetingDb,
  options: { activeOnly?: boolean } = {},
): Promise<Employee[]> {
  const coreClient = getCoreClient();
  if (coreClient) {
    const { employees } = await coreClient.getEmployeeDirectory({
      activeOnly: Boolean(options.activeOnly),
    });
    return employees;
  }

  const { rows } = await exec.query<Employee>(
    `SELECT
       e.id,
       btrim(concat_ws(' ', NULLIF(btrim(e.first_name), ''), NULLIF(btrim(e.last_name), ''))) AS name,
       COALESCE(p.name, '') AS position,
       COALESCE(d.name, '') AS department,
       (e.deleted_at IS NULL) AS active
     FROM employees e
     LEFT JOIN positions p ON p.id = e.position_id
     LEFT JOIN departments d ON d.id = e.department_id
     WHERE ($1::boolean = false OR e.deleted_at IS NULL)
     ORDER BY (e.deleted_at IS NULL) DESC, name ASC`,
    [Boolean(options.activeOnly)],
  );
  return rows;
}

export async function findActiveHrmEmployeesByIds(
  exec: QueryExecutor,
  ids: string[],
): Promise<Employee[]> {
  if (!ids.length) return [];

  const coreClient = getCoreClient();
  if (coreClient) {
    const { employees } = await coreClient.getEmployeeDirectory({ activeOnly: true });
    const wanted = new Set(ids);
    return employees.filter((employee) => wanted.has(employee.id));
  }

  const { rows } = await exec.query<Employee>(
    `SELECT
       e.id,
       btrim(concat_ws(' ', NULLIF(btrim(e.first_name), ''), NULLIF(btrim(e.last_name), ''))) AS name,
       COALESCE(p.name, '') AS position,
       COALESCE(d.name, '') AS department,
       (e.deleted_at IS NULL) AS active
     FROM employees e
     LEFT JOIN positions p ON p.id = e.position_id
     LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.deleted_at IS NULL AND e.id = ANY($1::uuid[])
     ORDER BY name ASC`,
    [ids],
  );
  return rows;
}
