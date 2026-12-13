import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, resetDb } from "@/tests/setup/db";
import { createUser } from "@/tests/setup/factories";
import { verifySessionToken } from "@/lib/auth/session";
import { POST } from "@/app/api/auth/login/route";

// Phase 3 P3-08: first-login flow now goes through POST /api/auth/login
// (replacing the loginAction Server Action). The response flags
// mustChangePassword so the client routes to /change-password.
beforeEach(resetDb);
afterAll(closeDb);

describe("first login", () => {
  it("sends a temporary-password login straight to password change", async () => {
    const { user, plainPassword } = await createUser({
      email: "first.login@example.com",
      plainPassword: "2604",
      mustChangePassword: true,
    });

    const response = await POST(
      new NextRequest("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: user.email, password: plainPassword }),
      }),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.mustChangePassword).toBe(true);
    expect(body.user.mustChangePassword).toBe(true);

    const cookie = response.headers.get("set-cookie") ?? "";
    const token = cookie.match(/hrm_session=([^;]+)/)?.[1] ?? "";
    expect(token).toBeTruthy();
    await expect(verifySessionToken(token)).resolves.toMatchObject({
      sub: user.id,
      mustChangePassword: true,
    });
  });
});
