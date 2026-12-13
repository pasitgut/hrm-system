import { sqlClient } from "@/lib/db/client";
import type { Employee } from "./types";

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

export async function listHrmEmployeesForMeeting(
  exec: QueryExecutor = meetingDb,
  options: { activeOnly?: boolean } = {},
): Promise<Employee[]> {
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
