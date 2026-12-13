import { describe, expect, it } from "bun:test";
import bcrypt from "bcryptjs";
import { extractCookieValue } from "@hrm/auth";
import { createHrmCoreApp } from "../src/app";
import { users } from "../src/db/schema";
import { employees } from "../src/db/schema";

const JWT_SECRET = "core-api-test-jwt-secret-32-bytes-minimum";
const INTERNAL_SECRET = "core-api-test-internal-secret";

// Minimal chainable fake of the Drizzle query builder shapes used by the
// auth service: select().from().where().limit(), innerJoin/leftJoin variants,
// orderBy() awaited directly, and update().set().where().
class FakeChain {
  table: unknown;
  joined = false;
  projection: Record<string, unknown> | undefined;

  constructor(private fake: FakeDb, projection?: Record<string, unknown>) {
    this.projection = projection;
  }

  from(table: unknown) {
    this.table = table;
    return this;
  }
  innerJoin() {
    this.joined = true;
    return this;
  }
  leftJoin() {
    this.joined = true;
    return this;
  }
  where() {
    return this;
  }
  orderBy() {
    return this;
  }
  limit() {
    return Promise.resolve(this.fake.rowsFor(this));
  }
  then(onFulfilled: (value: unknown[]) => unknown, onRejected?: (reason: unknown) => unknown) {
    return Promise.resolve(this.fake.rowsFor(this)).then(onFulfilled, onRejected);
  }
}

class FakeDb {
  emailRows: unknown[] = [];
  codeRows: unknown[] = [];
  accountRows: unknown[] = [];
  identityRows: unknown[] = [];
  directoryRows: unknown[] = [];
  updates: unknown[] = [];

  select(projection?: Record<string, unknown>) {
    return new FakeChain(this, projection);
  }

  update() {
    const self = this;
    return {
      set(values: unknown) {
        return {
          where() {
            self.updates.push(values);
            return Promise.resolve([]);
          },
        };
      },
    };
  }

  rowsFor(chain: FakeChain): unknown[] {
    if (chain.table === users) {
      if (chain.joined) return this.codeRows;
      if (chain.projection && "role" in chain.projection) return this.accountRows;
      return this.emailRows;
    }
    if (chain.table === employees) {
      if (chain.projection && "positionName" in chain.projection) return this.directoryRows;
      return this.identityRows;
    }
    return [];
  }
}

function makeApp(fake: FakeDb, extra: Record<string, unknown> = {}) {
  return createHrmCoreApp({
    db: fake as never,
    jwtSecret: () => JWT_SECRET,
    internalSecret: () => INTERNAL_SECRET,
    disableRequestLogs: true,
    enableLegacyAdapter: false,
    ...extra,
  } as never);
}

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    employeeId: "22222222-2222-2222-2222-222222222222",
    email: "somchai@example.com",
    passwordHash: bcrypt.hashSync("correct-password", 10),
    mustChangePassword: false,
    role: "hr",
    permissions: ["leave.view_company"],
    isActive: true,
    ...overrides,
  };
}

function loginRequest(body: unknown) {
  return new Request("http://localhost/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("hrm-core-api auth (P3-02)", () => {
  it("logs in the built-in system admin and sets an HttpOnly session cookie", async () => {
    const app = makeApp(new FakeDb());
    const res = await app.handle(loginRequest({ identifier: "admin", password: "admin" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.isSystemAdmin).toBe(true);
    expect(body.mustChangePassword).toBe(false);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("hrm_session=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("rejects the built-in admin with a wrong password using the generic error", async () => {
    const app = makeApp(new FakeDb());
    const res = await app.handle(loginRequest({ identifier: "admin", password: "wrong" }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toContain("ไม่ถูกต้อง");
  });

  it("logs in by email and propagates mustChangePassword for first login", async () => {
    const fake = new FakeDb();
    fake.emailRows = [userRow({ mustChangePassword: true })];
    const app = makeApp(fake);
    const res = await app.handle(
      loginRequest({ identifier: "Somchai@Example.com", password: "correct-password" }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.email).toBe("somchai@example.com");
    expect(body.mustChangePassword).toBe(true);
    expect(fake.updates.length).toBe(1);
  });

  it("falls back to the 4-digit employee code when the email miss occurs", async () => {
    const fake = new FakeDb();
    fake.emailRows = [];
    fake.codeRows = [{ account: userRow() }];
    const app = makeApp(fake);
    const res = await app.handle(
      loginRequest({ identifier: "0042", password: "correct-password" }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).user.id).toBe(userRow().id);
  });

  it("rejects inactive accounts and bad passwords with the same generic error", async () => {
    const inactive = new FakeDb();
    inactive.emailRows = [userRow({ isActive: false })];
    const resInactive = await makeApp(inactive).handle(
      loginRequest({ identifier: "somchai@example.com", password: "correct-password" }),
    );
    expect(resInactive.status).toBe(401);

    const badPassword = new FakeDb();
    badPassword.emailRows = [userRow()];
    const resBad = await makeApp(badPassword).handle(
      loginRequest({ identifier: "somchai@example.com", password: "nope" }),
    );
    expect(resBad.status).toBe(401);
  });

  it("GET /api/auth/me re-reads role/permissions/identity from the DB, and 401s revoked accounts", async () => {
    const fake = new FakeDb();
    fake.emailRows = [userRow()];
    fake.accountRows = [{ role: "executive", permissions: ["reports.view"], isActive: true }];
    fake.identityRows = [{ firstName: "สมชาย", lastName: "ใจดี", code: "0042" }];
    const app = makeApp(fake);

    const login = await app.handle(
      loginRequest({ identifier: "somchai@example.com", password: "correct-password" }),
    );
    const token = extractCookieValue(login.headers.get("set-cookie"));
    expect(token).toBeTruthy();

    const me = await app.handle(
      new Request("http://localhost/api/auth/me", { headers: { cookie: `hrm_session=${token}` } }),
    );
    expect(me.status).toBe(200);
    const meBody = await me.json();
    expect(meBody.user.role).toBe("executive");
    expect(meBody.user.permissions).toEqual(["reports.view"]);
    expect(meBody.user.employeeName).toBe("สมชาย ใจดี");
    expect(meBody.user.employeeCode).toBe("0042");

    // Revoked: account deactivated after the token was issued.
    fake.accountRows = [{ role: "executive", permissions: [], isActive: false }];
    const revoked = await app.handle(
      new Request("http://localhost/api/auth/me", { headers: { cookie: `hrm_session=${token}` } }),
    );
    expect(revoked.status).toBe(401);

    const anonymous = await app.handle(new Request("http://localhost/api/auth/me"));
    expect(anonymous.status).toBe(401);
  });

  it("logout clears the session cookie", async () => {
    const app = makeApp(new FakeDb());
    const res = await app.handle(
      new Request("http://localhost/api/auth/logout", { method: "POST" }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("introspect requires the internal secret and reports inactive tokens", async () => {
    const fake = new FakeDb();
    fake.emailRows = [userRow()];
    fake.accountRows = [{ role: "hr", permissions: [], isActive: true }];
    fake.identityRows = [{ firstName: "สมชาย", lastName: "ใจดี", code: "0042" }];
    const app = makeApp(fake);

    const login = await app.handle(
      loginRequest({ identifier: "somchai@example.com", password: "correct-password" }),
    );
    const token = extractCookieValue(login.headers.get("set-cookie")) as string;

    const unauthenticated = await app.handle(
      new Request("http://localhost/internal/auth/introspect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      }),
    );
    expect(unauthenticated.status).toBe(401);

    const ok = await app.handle(
      new Request("http://localhost/internal/auth/introspect", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${INTERNAL_SECRET}`,
        },
        body: JSON.stringify({ token }),
      }),
    );
    expect(ok.status).toBe(200);
    expect((await ok.json()).active).toBe(true);

    const bad = await app.handle(
      new Request("http://localhost/internal/auth/introspect", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${INTERNAL_SECRET}`,
        },
        body: JSON.stringify({ token: "not-a-token" }),
      }),
    );
    expect((await bad.json()).active).toBe(false);
  });

  it("returns the employee directory for internal callers only", async () => {
    const fake = new FakeDb();
    fake.directoryRows = [
      { id: "e-1", firstName: "สมชาย", lastName: "ใจดี", positionName: "วิศวกร", departmentName: "ก่อสร้าง", deletedAt: null },
      { id: "e-2", firstName: "สมหญิง", lastName: "เก่า", positionName: null, departmentName: null, deletedAt: new Date() },
    ];
    const app = makeApp(fake);

    const denied = await app.handle(new Request("http://localhost/internal/employees/directory"));
    expect(denied.status).toBe(401);

    const res = await app.handle(
      new Request("http://localhost/internal/employees/directory?activeOnly=false", {
        headers: { authorization: `Bearer ${INTERNAL_SECRET}` },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.employees).toHaveLength(2);
    expect(body.employees[0]).toEqual({
      id: "e-1", name: "สมชาย ใจดี", position: "วิศวกร", department: "ก่อสร้าง", active: true,
    });
    expect(body.employees[1].active).toBe(false);
  });
});

describe("hrm-core-api system (P3-02)", () => {
  it("summarises downstream health with the monolith IntegrationStatusSummary shape", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith("http://checker.test")) {
        return Response.json({ status: "ok", configured: true });
      }
      return Response.json({ cloudinaryConfigured: true, googleDriveConfigured: false });
    }) as typeof fetch;
    const app = makeApp(new FakeDb(), {
      fetchImpl,
      checkerServiceUrl: () => "http://checker.test",
      storageServiceUrl: () => "http://storage.test",
    });

    const res = await app.handle(new Request("http://localhost/api/system/integrations"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.checker).toBe(true);
    expect(body.cloudinary).toBe(true);
    expect(body.googleDrive).toBe(false);
    expect(body.unconfigured.map((item: { key: string }) => item.key)).toEqual(["googleDrive"]);
    expect(calls).toHaveLength(2);

    // 15s cache: a second request does not re-hit downstream services.
    await app.handle(new Request("http://localhost/api/system/integrations"));
    expect(calls).toHaveLength(2);
  });

  it("reports DB readiness via SELECT 1 and 503 with a classified reason on failure", async () => {
    const okApp = makeApp(new FakeDb(), { sql: { unsafe: async () => [] } });
    const ok = await okApp.handle(new Request("http://localhost/api/system/ready"));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });

    const failing = makeApp(new FakeDb(), {
      sql: {
        unsafe: async () => {
          throw new Error("DATABASE_URL is not set");
        },
      },
    });
    const down = await failing.handle(new Request("http://localhost/api/system/ready"));
    expect(down.status).toBe(503);
    const body = await down.json();
    expect(body.ok).toBe(false);
    expect(body.reason).toBe("missing_url");
  });

  it("exposes /health", async () => {
    const app = makeApp(new FakeDb());
    const res = await app.handle(new Request("http://localhost/health"));
    expect(res.status).toBe(200);
    expect((await res.json()).service).toBe("hrm-core-api");
  });
});

describe("hrm-core-api legacy adapter (P3-03..P3-06)", () => {
  it("mounts monolith route handlers (401 without a session, before any DB access)", async () => {
    const app = createHrmCoreApp({ disableRequestLogs: true });
    const res = await app.handle(new Request("http://localhost/api/departments"));
    expect(res.status).toBe(401);
  });

  it("leaves meeting/media/salary-slip paths to their owning services", async () => {
    const app = createHrmCoreApp({ disableRequestLogs: true });
    const res = await app.handle(new Request("http://localhost/api/meeting/export/1"));
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("ROUTE_OWNED_BY_OTHER_SERVICE");
  });
});
