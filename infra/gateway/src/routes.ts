export type GatewayEnv = {
  WEB_ORIGIN?: string;
  CORE_API_ORIGIN?: string;
  CHECKER_ORIGIN?: string;
  STORAGE_ORIGIN?: string;
  EXPORT_ORIGIN?: string;
  MEETING_ORIGIN?: string;
  LINE_BOT_ORIGIN?: string;
  LINE_INTEGRATION_SECRET?: string;
};

export type RouteResolution =
  | { blocked: true; status: 404; reason: string }
  | { blocked: false; targetOrigin: string; service: string };

const BLOCKED_PREFIXES = ["/internal/", "/v1/"];
const BLOCKED_EXACT = new Set(["/internal", "/v1"]);

function pickOrigin(primary: string | undefined, fallback: string): string {
  const trimmed = primary?.trim();
  return trimmed ? trimmed.replace(/\/+$/, "") : fallback.replace(/\/+$/, "");
}

export function isBlockedPublicPath(pathname: string): boolean {
  if (BLOCKED_EXACT.has(pathname)) return true;
  return BLOCKED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function resolveRoute(pathname: string, env: GatewayEnv): RouteResolution {
  if (isBlockedPublicPath(pathname)) {
    return { blocked: true, status: 404, reason: "Internal route is not publicly accessible" };
  }

  const webOrigin = pickOrigin(env.WEB_ORIGIN, "http://127.0.0.1:3000");

  if (pathname === "/api/checker" || pathname.startsWith("/api/checker/")) {
    return { blocked: false, targetOrigin: pickOrigin(env.CHECKER_ORIGIN, webOrigin), service: "checker-service" };
  }
  if (pathname === "/api/media" || pathname.startsWith("/api/media/")) {
    return { blocked: false, targetOrigin: pickOrigin(env.STORAGE_ORIGIN, webOrigin), service: "media-storage-service" };
  }
  if (pathname === "/api/salary-slips" || pathname.startsWith("/api/salary-slips/")) {
    return { blocked: false, targetOrigin: pickOrigin(env.EXPORT_ORIGIN, webOrigin), service: "document-export-service" };
  }
  if (pathname === "/api/meeting" || pathname.startsWith("/api/meeting/")) {
    return { blocked: false, targetOrigin: pickOrigin(env.MEETING_ORIGIN, webOrigin), service: "meeting-service" };
  }
  if (pathname === "/api/line/webhook" || pathname === "/api/internal/integrations/retry") {
    return { blocked: false, targetOrigin: pickOrigin(env.LINE_BOT_ORIGIN, webOrigin), service: "line-bot-service" };
  }
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return { blocked: false, targetOrigin: pickOrigin(env.CORE_API_ORIGIN, webOrigin), service: "hrm-core-api" };
  }

  return { blocked: false, targetOrigin: webOrigin, service: "web" };
}
