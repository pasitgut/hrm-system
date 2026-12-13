import { describe, expect, it } from "bun:test";
import { createHrmCoreApp } from "../src/app";
import { employees, leaveTypes } from "../src/db/schema";

const INTERNAL_SECRET = "core-line-test-internal-secret";

// Minimal chainable fake of the Drizzle shapes used by the LINE internal
// endpoints (select/from/innerJoin/where/orderBy/for/limit, update, tx).
class FakeChain {
  table: unknown;
  joined = false;
  forUpdated = false;

  constructor(private fake: FakeDb, private projection?: Record<string, unknown>) {}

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
  for() {
    this.forUpdated = true;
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
  actorRows: unknown[] = [];
  typeRows: unknown[] = [];

  select(projection?: Record<string, unknown>) {
    return new FakeChain(this, projection);
  }

  update() {
    return {
      set() {
        return { where: () => Promise.resolve([]) };
      },
    };
  }

  transaction(callback: (tx: FakeDb) => Promise<unknown>) {
    return callback(this);
  }

  rowsFor(chain: FakeChain): unknown[] {
    if (chain.table === leaveTypes) return this.typeRows;
    if (chain.table === employees) return this.actorRows;
    return [];
  }
}

function makeApp(fake: FakeDb) {
  return createHrmCoreApp({
    db: fake as never,
    jwtSecret: () => "core-line-test-jwt-secret-32-bytes-min",
    internalSecret: () => INTERNAL_SECRET,
    disableRequestLogs: true,
    enableLegacyAdapter: false,
  } as never);
}

function authed(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${INTERNAL_SECRET}`);
  return new Request(`http://localhost${path}`, { ...init, headers });
}

describe("hrm-core-api internal LINE endpoints (P5-03)", () => {
  it("requires the internal secret for /internal/line/*", async () => {
    const app = makeApp(new FakeDb());
    const res = await app.handle(new Request("http://localhost/internal/line/actor/U123"));
    expect(res.status).toBe(401);
  });

  it("returns 404 {active:false} for unknown LINE uids and the actor otherwise", async () => {
    const fake = new FakeDb();
    const app = makeApp(fake);

    const missing = await app.handle(authed("/internal/line/actor/U-unknown"));
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ active: false });

    fake.actorRows = [{
      employeeId: "e-1", userId: "u-1", permissions: ["leave.request.self"], firstName: "สมชาย",
    }];
    const found = await app.handle(authed("/internal/line/actor/U123"));
    expect(found.status).toBe(200);
    const body = await found.json();
    expect(body.active).toBe(true);
    expect(body.employeeId).toBe("e-1");
    expect(body.permissions).toEqual(["leave.request.self"]);
  });

  it("validates the register payload", async () => {
    const app = makeApp(new FakeDb());
    const res = await app.handle(
      authed("/internal/line/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ empCode: "0042" }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it("lists active leave types for the bot flow", async () => {
    const fake = new FakeDb();
    fake.typeRows = [{ code: "sick", name: "ลาป่วย", isActive: true }];
    const app = makeApp(fake);
    const res = await app.handle(authed("/internal/leave/types"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.leaveTypes[0].code).toBe("sick");
  });

  it("rejects leave creation without a registered LINE actor, and invalid input with 400", async () => {
    const fake = new FakeDb();
    const app = makeApp(fake);
    const payload = (input: unknown, actorLineUid: string) =>
      authed("/internal/leave", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ actorLineUid, input, channel: "Line" }),
      });

    const noActor = await app.handle(payload({ leaveTypeCode: "sick", startOn: "2026-12-14", endOn: "2026-12-14", session: "full" }, ""));
    expect(noActor.status).toBe(401);

    fake.actorRows = [{
      employeeId: "e-1", userId: "u-1", permissions: ["leave.request.self"], firstName: "สมชาย",
    }];
    const invalid = await app.handle(payload({ leaveTypeCode: "sick", startOn: "not-a-date", endOn: "2026-12-14" }, "U123"));
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error).toContain("Invalid date");
  });
});
