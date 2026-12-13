import { describe, expect, it } from "bun:test";
import { Elysia } from "elysia";
import {
  canAccessPage,
  createSessionToken,
  extractCookieValue,
  hasPermission,
  verifyInternalBearerToken,
  verifySessionToken,
} from "../src/index";
import { createInternalAuthPlugin, createUserAuthPlugin } from "../src/elysia";

describe("@hrm/auth", () => {
  const SECRET = "phase-0-unit-test-secret-32-bytes-minimum";

  it("creates and verifies JWT session tokens", async () => {
    const token = await createSessionToken(
      {
        sub: "user-1",
        employeeId: "emp-1",
        email: "alice@example.com",
        role: "hr",
      },
      SECRET,
    );

    const payload = await verifySessionToken(token, SECRET);
    expect(payload).toEqual({
      sub: "user-1",
      employeeId: "emp-1",
      email: "alice@example.com",
      role: "hr",
    });

    const invalid = await verifySessionToken(token, "wrong-secret");
    expect(invalid).toBeNull();
  });

  it("validates internal bearer tokens with constant-time comparison", () => {
    expect(verifyInternalBearerToken("Bearer super-secret", "super-secret")).toEqual({ ok: true });
    expect(verifyInternalBearerToken("Bearer wrong", "super-secret").ok).toBe(false);
    expect(verifyInternalBearerToken(null, "super-secret")).toMatchObject({ ok: false, status: 401 });
    expect(verifyInternalBearerToken("Bearer anything", "")).toMatchObject({ ok: false, status: 503 });
  });

  it("extracts session cookie from Cookie header", () => {
    expect(extractCookieValue("foo=bar; hrm_session=abc.123.xyz; theme=dark")).toBe("abc.123.xyz");
    expect(extractCookieValue("foo=bar")).toBeUndefined();
  });

  it("preserves RBAC permission and page access logic", () => {
    expect(hasPermission(["ot.approve"], "ot.approve")).toBe(true);
    expect(hasPermission(["permissions.work_view.disabled"], "work.view")).toBe(false);
    expect(canAccessPage(["meetings.view"], "meetings")).toBe(true);
    expect(canAccessPage(["meetings.view", "page.meetings.denied"], "meetings")).toBe(false);
  });

  it("enforces internal bearer auth in ElysiaJS plugin", async () => {
    const app = new Elysia()
      .use(createInternalAuthPlugin({ secret: () => "internal-xyz" }))
      .get("/v1/ping", () => ({ ok: true }));

    const unauth = await app.handle(new Request("http://localhost/v1/ping"));
    expect(unauth.status).toBe(401);

    const ok = await app.handle(
      new Request("http://localhost/v1/ping", {
        headers: { Authorization: "Bearer internal-xyz" },
      }),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
  });

  it("derives authenticated user from cookie in ElysiaJS plugin", async () => {
    const token = await createSessionToken(
      {
        sub: "user-2",
        employeeId: "emp-2",
        email: "bob@example.com",
        role: "employee",
      },
      SECRET,
    );

    const app = new Elysia()
      .use(createUserAuthPlugin({ jwtSecret: () => SECRET }))
      .get("/me", ({ authUser }) => ({ email: authUser?.email ?? null }));

    const anon = await app.handle(new Request("http://localhost/me"));
    expect(await anon.json()).toEqual({ email: null });

    const authed = await app.handle(
      new Request("http://localhost/me", {
        headers: { Cookie: `hrm_session=${token}` },
      }),
    );
    expect(await authed.json()).toEqual({ email: "bob@example.com" });
  });
});
