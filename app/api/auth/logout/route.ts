// Phase 3 P3-08: POST /api/auth/logout — replaces the logoutAction Server
// Action. Gateway routes this to hrm-core-api in split deployment.
import { NextResponse } from "next/server";
import { COOKIE_NAME } from "@/lib/auth/session";

export async function POST() {
  const response = NextResponse.json({ success: true });
  response.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
