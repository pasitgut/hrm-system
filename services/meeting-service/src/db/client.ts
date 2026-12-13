// Meeting DB client (Phase 4 P4-01): uses MEETING_DATABASE_URL when set so
// the 9 meeting tables can move to their own DB/schema without code changes;
// falls back to DATABASE_URL (same Supabase instance during transition).
// Lazy-init keeps build-time evaluation safe without any DB env (same
// pattern as lib/db/client.ts in the monolith).
import postgres from "postgres";
import { resolvePostgresOptions, sanitizePostgresUrl } from "./connection";

type SqlClient = ReturnType<typeof postgres>;

let _sqlClient: SqlClient | null = null;

function createClient(connectionString: string): SqlClient {
  return postgres(sanitizePostgresUrl(connectionString), resolvePostgresOptions(connectionString));
}

function getSqlClient(): SqlClient {
  if (!_sqlClient) {
    const databaseUrl = process.env.MEETING_DATABASE_URL?.trim() ?? process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error("MEETING_DATABASE_URL/DATABASE_URL is not set");
    }
    _sqlClient = createClient(databaseUrl);
  }
  return _sqlClient;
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
