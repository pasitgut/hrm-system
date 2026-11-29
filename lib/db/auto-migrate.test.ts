import { afterEach, describe, expect, it } from "vitest";
import {
  classifyDatabaseError,
  getRuntimeDatabaseConfigStatus,
  maskDatabaseUrl,
  shouldAutoMigrateOnBoot,
} from "@/lib/db/auto-migrate";

const ORIGINAL_VERCEL = process.env.VERCEL;
const ORIGINAL_AUTO_MIGRATE = process.env.AUTO_MIGRATE_ON_BOOT;

afterEach(() => {
  if (ORIGINAL_VERCEL === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = ORIGINAL_VERCEL;
  if (ORIGINAL_AUTO_MIGRATE === undefined) delete process.env.AUTO_MIGRATE_ON_BOOT;
  else process.env.AUTO_MIGRATE_ON_BOOT = ORIGINAL_AUTO_MIGRATE;
});

describe("lib/db/auto-migrate diagnostics", () => {
  it("masks database passwords without altering host or user", () => {
    expect(maskDatabaseUrl("postgresql://postgres.abc:SuperSecret123@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres"))
      .toBe("postgresql://postgres.abc:***@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres");
  });

  it("detects missing DATABASE_URL", () => {
    const result = classifyDatabaseError(new Error("DATABASE_URL is not set"), "");
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("missing_url");
    expect(result.message).toContain("DATABASE_URL");
  });

  it("detects invalid URL format such as unencoded password characters", () => {
    const result = classifyDatabaseError(
      new TypeError("Invalid URL"),
      "postgresql://postgres:bad@pass#1@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
    );
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("invalid_url");
    expect(result.message).not.toContain("bad@pass#1");
  });

  it("detects Supabase IPv6 direct host ENETUNREACH and recommends Pooler URL", () => {
    const nested = Object.assign(new Error("connect ENETUNREACH 2406:da18::5432"), { code: "ENETUNREACH" });
    const wrapper = Object.assign(new Error("Failed query"), { cause: nested });
    const result = classifyDatabaseError(
      wrapper,
      "postgresql://postgres:mysecret@db.abcdefghijklmnop.supabase.co:5432/postgres",
    );
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("ipv6_direct_host");
    expect(result.hint).toContain("pooler.supabase.com");
    expect(result.message).not.toContain("mysecret");
  });

  it("detects PostgreSQL authentication failure (28P01)", () => {
    const err = Object.assign(new Error("password authentication failed for user"), { code: "28P01" });
    const result = classifyDatabaseError(
      err,
      "postgresql://postgres.ref:wrongpass@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
    );
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("auth_failed");
    expect(result.hint).toContain("postgres.<project-ref>");
    expect(JSON.stringify(result)).not.toContain("wrongpass");
  });

  it("detects missing tables (42P01)", () => {
    const err = Object.assign(new Error('relation "users" does not exist'), { code: "42P01" });
    const result = classifyDatabaseError(
      err,
      "postgresql://postgres.ref:pass@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
    );
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("missing_tables");
  });

  it("detects unrecognized startup configuration parameter errors (42704 / ?pgbouncer=true)", () => {
    const err = Object.assign(new Error('unrecognized configuration parameter "pgbouncer"'), { code: "42704" });
    const result = classifyDatabaseError(
      err,
      "postgresql://postgres.ref:pass@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true",
    );
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("invalid_url");
    expect(result.hint).toContain("pgbouncer=true");
  });

  it("detects pooler / MaxClientsInSessionMode saturation (53300)", () => {
    const err = Object.assign(new Error("MaxClientsInSessionMode: max clients reached"), { code: "53300" });
    const result = classifyDatabaseError(
      err,
      "postgresql://postgres.ref:pass@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres",
    );
    expect(result.ready).toBe(false);
    expect(result.reason).toBe("unreachable");
    expect(result.hint).toContain("6543");
  });

  it("disables boot auto-migration on Vercel unless explicitly enabled", () => {
    delete process.env.VERCEL;
    delete process.env.AUTO_MIGRATE_ON_BOOT;
    expect(shouldAutoMigrateOnBoot()).toBe(true);

    process.env.VERCEL = "1";
    expect(shouldAutoMigrateOnBoot()).toBe(false);

    process.env.AUTO_MIGRATE_ON_BOOT = "true";
    expect(shouldAutoMigrateOnBoot()).toBe(true);

    delete process.env.VERCEL;
    process.env.AUTO_MIGRATE_ON_BOOT = "false";
    expect(shouldAutoMigrateOnBoot()).toBe(false);
  });

  it("validates DATABASE_URL format quickly without querying the database", () => {
    expect(getRuntimeDatabaseConfigStatus("").ready).toBe(false);
    expect(getRuntimeDatabaseConfigStatus("not-a-url").reason).toBe("invalid_url");
    expect(
      getRuntimeDatabaseConfigStatus("postgresql://postgres.ref:pass@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres"),
    ).toEqual({ ready: true, migrated: true });
  });
});
