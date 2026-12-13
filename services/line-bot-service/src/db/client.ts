// LINE bot DB client (Phase 5 P5-01): uses LINE_DATABASE_URL when set so the
// 5 line_* tables can move to their own DB without code changes; falls back
// to DATABASE_URL (same Supabase instance during transition). Lazy-init via
// Proxy keeps build-time evaluation safe without a DB env (same pattern as
// the monolith and other services).
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { resolvePostgresOptions, sanitizePostgresUrl } from "./connection";
import * as schema from "@hrm/db-schema";

type SqlClient = ReturnType<typeof postgres>;
type DbClient = PostgresJsDatabase<typeof schema>;

let _sqlClient: SqlClient | null = null;
let _db: DbClient | null = null;

function createClient(connectionString: string): SqlClient {
  return postgres(sanitizePostgresUrl(connectionString), resolvePostgresOptions(connectionString));
}

function getSqlClient(): SqlClient {
  if (!_sqlClient) {
    const databaseUrl =
      process.env.LINE_DATABASE_URL?.trim() ?? process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error("LINE_DATABASE_URL/DATABASE_URL is not set");
    }
    _sqlClient = createClient(databaseUrl);
  }
  return _sqlClient;
}

function getDb(): DbClient {
  if (!_db) {
    _db = drizzle(getSqlClient(), { schema });
  }
  return _db;
}

export const sqlClient: SqlClient = new Proxy((() => {}) as unknown as SqlClient, {
  apply(_target, thisArg, argArray) {
    const client = getSqlClient() as unknown as (...args: unknown[]) => unknown;
    return Reflect.apply(client, thisArg, argArray);
  },
  get(_target, prop) {
    if (prop === "then") return undefined;
    if (prop === "end" && !_sqlClient) {
      return async () => undefined;
    }
    const client = getSqlClient();
    const value = Reflect.get(client, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export const db: DbClient = new Proxy({} as DbClient, {
  get(_target, prop) {
    if (prop === "then") return undefined;
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
