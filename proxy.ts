import { NextResponse, type NextRequest } from "next/server";
import { DEFAULT_SESSION_COOKIE_NAME, verifySessionToken } from "@hrm/auth";

// Phase 3 P3-08: proxy only verifies the JWT signature via @hrm/auth — no DB.
// Revocation/active-account checks happen in dal (monolith) or hrm-core-api
// GET /api/auth/me (separated frontend).
const COOKIE_NAME = process.env.SESSION_COOKIE_NAME ?? DEFAULT_SESSION_COOKIE_NAME;

// Legacy asset APIs stay dormant; /api/asset-categories is live again as
// part of the asset inventory master (see app/api/asset-categories).
const DISABLED_ASSET_PATHS = ["/api/assets", "/api/asset-loans"];

// Proxy redirects first-login sessions toward password setup. Route handlers
// and server actions still enforce authorization in lib/auth/dal.ts.
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // These exact routes authenticate providers/service callers in their handlers.
  if (pathname === "/api/line/webhook" || pathname === "/api/internal/integrations/retry") {
    return NextResponse.next();
  }
  // Login/logout must be reachable while unauthenticated (the login form
  // POSTs here). Without this, standalone monolith mode redirects the POST
  // to /login and sign-in can never succeed (split mode bypasses proxy via
  // the Gateway, which masked the bug). The handlers do their own
  // credential checks.
  if (pathname === "/api/auth/login" || pathname === "/api/auth/logout") {
    return NextResponse.next();
  }
  if (
    pathname.startsWith("/join/")
    || pathname.startsWith("/api/meeting/join/")
    || pathname.startsWith("/api/meeting/app/feedback/meeting/")
    || pathname === "/images/thome-inspector-logo.jpg"
  ) {
    return NextResponse.next();
  }
  // Keep the asset implementation dormant without exposing its API routes.
  if (DISABLED_ASSET_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  const isLoginPath = pathname === "/login";
  const sessionToken = request.cookies.get(COOKIE_NAME)?.value;
  const session = sessionToken
    ? await verifySessionToken(sessionToken, process.env.JWT_SECRET ?? "")
    : null;
  const isAuthenticated = session !== null;
  const mustChangePassword = session?.mustChangePassword === true;
  const canChangePassword = pathname === "/change-password" || pathname === "/api/account/password";

  if (mustChangePassword && !canChangePassword) {
    return NextResponse.redirect(new URL("/change-password", request.url));
  }
  if (session && !mustChangePassword && pathname === "/change-password") {
    return NextResponse.redirect(new URL("/", request.url));
  }

  if (!isAuthenticated && !isLoginPath) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (isAuthenticated && isLoginPath) {
    return NextResponse.redirect(new URL(mustChangePassword ? "/change-password" : "/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
