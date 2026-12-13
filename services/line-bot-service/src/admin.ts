// Phase 5 P5-06: internal admin endpoints for the four line_* tables.
// hrm-core-api (monolith admin-data routes) proxies here when
// LINE_BOT_SERVICE_URL is configured, instead of querying bot tables
// directly. Allowlisted tables/columns only, mirroring
// lib/admin-data/registry.ts editable fields. Shapes match the monolith
// admin-data service: list {rows,total,page,pageSize}, patch {item},
// delete {deleted:true,id,deletedRelated:{}}.
import { sqlClient } from "./db/client";

type AdminTableConfig = {
  table: string;
  primaryKey: string;
  primaryKeyColumn: string;
  editableColumns: string[];
  searchColumns: string[];
  orderByColumn: string;
  hasUpdatedAt: boolean;
};

export const LINE_ADMIN_TABLES: Record<string, AdminTableConfig> = {
  line_calendar_events: {
    table: "line_calendar_events",
    primaryKey: "id",
    primaryKeyColumn: "id",
    editableColumns: ["title", "status", "start_on", "end_on", "location"],
    searchColumns: ["title", "status"],
    orderByColumn: "created_at",
    hasUpdatedAt: false,
  },
  line_integration_jobs: {
    table: "line_integration_jobs",
    primaryKey: "id",
    primaryKeyColumn: "id",
    editableColumns: ["status", "attempts", "error_code", "next_attempt_at"],
    searchColumns: ["kind", "status", "operation_key"],
    orderByColumn: "created_at",
    hasUpdatedAt: true,
  },
  line_bot_states: {
    table: "line_bot_states",
    primaryKey: "lineUid",
    primaryKeyColumn: "line_uid",
    editableColumns: [],
    searchColumns: ["line_uid", "step"],
    orderByColumn: "last_event_at",
    hasUpdatedAt: false,
  },
  line_webhook_events: {
    table: "line_webhook_events",
    primaryKey: "eventId",
    primaryKeyColumn: "event_id",
    editableColumns: [],
    searchColumns: ["event_id", "status", "source_id"],
    orderByColumn: "created_at",
    hasUpdatedAt: true,
  },
};

export class LineAdminError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function configFor(table: string): AdminTableConfig {
  const config = LINE_ADMIN_TABLES[table];
  if (!config) throw new LineAdminError(404, "ไม่พบตารางข้อมูลที่ระบุ");
  return config;
}

const camelToSnake = (key: string) =>
  key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

export async function listLineAdminRows(
  table: string,
  options: { search?: string; page?: number; pageSize?: number },
) {
  const config = configFor(table);
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(options.pageSize ?? 50)));
  const offset = (page - 1) * pageSize;
  const search = options.search?.trim() ?? "";
  const where = search && config.searchColumns.length
    ? `WHERE ${config.searchColumns.map((column) => `"${column}"::text ILIKE $1`).join(" OR ")}`
    : "";
  const params: unknown[] = search && config.searchColumns.length ? [`%${search}%`, pageSize, offset] : [pageSize, offset];
  const limitIndex = params.length - 1;
  const offsetIndex = params.length;

  const countRows = await sqlClient.unsafe(
    `SELECT count(*)::int AS value FROM "${config.table}" ${where}`,
    params.slice(0, search ? 1 : 0) as never[],
  );
  const rows = await sqlClient.unsafe(
    `SELECT * FROM "${config.table}" ${where} ORDER BY "${config.orderByColumn}" DESC LIMIT $${limitIndex} OFFSET $${offsetIndex}`,
    params as never[],
  );
  return {
    rows: Array.from(rows) as Record<string, unknown>[],
    total: Number(countRows[0]?.value ?? 0),
    page,
    pageSize,
  };
}

export async function updateLineAdminRow(
  table: string,
  rawId: string,
  payload: Record<string, unknown>,
) {
  const config = configFor(table);
  if (!config.editableColumns.length) {
    throw new LineAdminError(400, "ตารางนี้ไม่รองรับการแก้ไขจากหน้านี้");
  }
  const assignments: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(payload)) {
    const column = camelToSnake(key);
    if (!config.editableColumns.includes(column)) continue;
    values.push(value);
    assignments.push(`"${column}" = $${values.length}`);
  }
  if (!assignments.length) {
    throw new LineAdminError(400, "ไม่มีฟิลด์ที่แก้ไขได้ในข้อมูลที่ส่งมา");
  }
  values.push(rawId);
  const updatedAtClause = config.hasUpdatedAt ? `, "updated_at" = now()` : "";
  const rows = await sqlClient.unsafe(
    `UPDATE "${config.table}" SET ${assignments.join(", ")}${updatedAtClause} WHERE "${config.primaryKeyColumn}"::text = $${values.length} RETURNING *`,
    values as never[],
  );
  const item = Array.from(rows)[0] as Record<string, unknown> | undefined;
  if (!item) throw new LineAdminError(404, "ไม่พบรายการที่ระบุ");
  return { item };
}

export async function deleteLineAdminRow(table: string, rawId: string) {
  const config = configFor(table);
  const rows = await sqlClient.unsafe(
    `DELETE FROM "${config.table}" WHERE "${config.primaryKeyColumn}"::text = $1 RETURNING "${config.primaryKeyColumn}" AS id`,
    [rawId] as never[],
  );
  if (!Array.from(rows).length) throw new LineAdminError(404, "ไม่พบรายการที่ระบุ");
  return { deleted: true as const, id: rawId, deletedRelated: {} };
}
