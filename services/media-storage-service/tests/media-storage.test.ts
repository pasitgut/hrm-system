import { afterEach, describe, expect, it } from "bun:test";
import { createSessionToken } from "@hrm/auth/jwt";
import { createMediaStorageApp } from "../src/app";

const JWT_SECRET = "media-test-jwt-secret-32-bytes-minimum";
const INTERNAL_SECRET = "media-test-internal-secret";

describe("media-storage-service", () => {
  const prevCloud = {
    url: process.env.CLOUDINARY_URL,
    name: process.env.CLOUDINARY_CLOUD_NAME,
    key: process.env.CLOUDINARY_API_KEY,
    secret: process.env.CLOUDINARY_API_SECRET,
  };

  afterEach(() => {
    if (prevCloud.url === undefined) delete process.env.CLOUDINARY_URL;
    else process.env.CLOUDINARY_URL = prevCloud.url;
    if (prevCloud.name === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
    else process.env.CLOUDINARY_CLOUD_NAME = prevCloud.name;
    if (prevCloud.key === undefined) delete process.env.CLOUDINARY_API_KEY;
    else process.env.CLOUDINARY_API_KEY = prevCloud.key;
    if (prevCloud.secret === undefined) delete process.env.CLOUDINARY_API_SECRET;
    else process.env.CLOUDINARY_API_SECRET = prevCloud.secret;
  });

  it("reports provider configuration status on /health", async () => {
    delete process.env.CLOUDINARY_URL;
    delete process.env.CLOUDINARY_CLOUD_NAME;
    const app = createMediaStorageApp({
      disableRequestLogs: true,
      jwtSecret: () => JWT_SECRET,
      internalSecret: () => INTERNAL_SECRET,
    });

    const res = await app.handle(new Request("http://localhost/health"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.service).toBe("media-storage-service");
    expect(body.cloudinaryConfigured).toBe(false);
  });

  it("enforces user auth, scope permission, and returns signed Cloudinary params including feedback scope", async () => {
    process.env.CLOUDINARY_CLOUD_NAME = "demo-cloud";
    process.env.CLOUDINARY_API_KEY = "demo-key";
    process.env.CLOUDINARY_API_SECRET = "demo-secret";

    const token = await createSessionToken(
      { sub: "u-1", employeeId: "e-1", email: "hr@example.com", role: "hr" },
      JWT_SECRET,
    );

    const app = createMediaStorageApp({
      disableRequestLogs: true,
      jwtSecret: () => JWT_SECRET,
      internalSecret: () => INTERNAL_SECRET,
      introspect: async () => ({
        sub: "u-1",
        employeeId: "e-1",
        email: "hr@example.com",
        role: "hr",
        permissions: ["feedback.manage", "assets.request.self"],
      }),
    });

    // Unauthenticated → 401
    const unauth = await app.handle(
      new Request("http://localhost/api/media/signature", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "feedback" }),
      }),
    );
    expect(unauth.status).toBe(401);

    // Forbidden scope (avatar requires employees.profile.create/update) → 403
    const forbidden = await app.handle(
      new Request("http://localhost/api/media/signature", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `hrm_session=${token}`,
        },
        body: JSON.stringify({ scope: "avatar" }),
      }),
    );
    expect(forbidden.status).toBe(403);

    // Allowed feedback scope → 200 with signed params
    const ok = await app.handle(
      new Request("http://localhost/api/media/signature", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `hrm_session=${token}`,
        },
        body: JSON.stringify({ scope: "feedback" }),
      }),
    );
    expect(ok.status).toBe(200);
    const params = await ok.json();
    expect(params.folder).toBe("hrm/feedback");
    expect(params.cloudName).toBe("demo-cloud");
    expect(params.signature).toBeTruthy();
    expect(JSON.stringify(params)).not.toContain("demo-secret");
  });

  it("blocks /v1/* internal routes without valid internal bearer token", async () => {
    const app = createMediaStorageApp({
      disableRequestLogs: true,
      jwtSecret: () => JWT_SECRET,
      internalSecret: () => INTERNAL_SECRET,
    });

    const unauth = await app.handle(
      new Request("http://localhost/v1/cloudinary/migrate-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://example.com/a.png", scope: "asset" }),
      }),
    );
    expect(unauth.status).toBe(401);

    const ok = await app.handle(
      new Request("http://localhost/v1/cloudinary/migrate-url", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${INTERNAL_SECRET}`,
        },
        body: JSON.stringify({ url: "https://res.cloudinary.com/demo/a.png", scope: "asset" }),
      }),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      success: true,
      url: "https://res.cloudinary.com/demo/a.png",
      migrated: false,
    });
  });
});
