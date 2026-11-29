import { afterEach, describe, expect, it, vi } from "vitest";

describe("lib/db/client lazy initialization", () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    vi.resetModules();
  });

  it("can be imported without DATABASE_URL during build time", async () => {
    delete process.env.DATABASE_URL;
    vi.resetModules();

    const mod = await import("@/lib/db/client");
    expect(mod.db).toBeDefined();
    expect(mod.sqlClient).toBeDefined();
    await expect(mod.sqlClient.end()).resolves.toBeUndefined();
  });

  it("throws DATABASE_URL is not set only when a query is actually invoked", async () => {
    delete process.env.DATABASE_URL;
    vi.resetModules();

    const { db, sqlClient } = await import("@/lib/db/client");
    expect(() => db.select()).toThrow("DATABASE_URL is not set");
    expect(() => sqlClient.unsafe("SELECT 1")).toThrow("DATABASE_URL is not set");
  });

  it("connects cleanly even when DATABASE_URL carries ?pgbouncer=true", async () => {
    const testDbUrl = process.env.TEST_DATABASE_URL?.trim();
    if (!testDbUrl) return;
    const urlWithPgbouncer = testDbUrl.includes("?") ? `${testDbUrl}&pgbouncer=true` : `${testDbUrl}?pgbouncer=true`;
    process.env.DATABASE_URL = urlWithPgbouncer;
    vi.resetModules();

    const { sqlClient } = await import("@/lib/db/client");
    try {
      const rows = await sqlClient.unsafe("SELECT 1 AS ok");
      expect(Number(rows[0]?.ok)).toBe(1);
    } finally {
      await sqlClient.end();
    }
  });
});
