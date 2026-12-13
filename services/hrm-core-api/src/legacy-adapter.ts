// Phase 3 P3-03..P3-06 (Strangler Fig): mounts the monolith's existing Next.js
// route handlers (app/api/**) behind Elysia so the Gateway can route /api/*
// to hrm-core-api batch-by-batch without rewriting 55 handlers up front.
// Native core routes (/api/auth/*, /api/system/*, /internal/*) are registered
// before this catch-all and take precedence. Meeting/LINE/Media/SalarySlips
// stay owned by their own services (routes split at the Gateway) and are
// excluded here; each batch can later be re-implemented natively in Elysia
// and removed from LEGACY_ROUTES.
import { Elysia } from "elysia";

type LegacyRoute = { pattern: string; file: string };

const R = (pattern: string, file: string): LegacyRoute => ({ pattern, file });

// Batch 1 (P3-03): account/profile/settings/master-data
// Batch 2 (P3-04): employees/permissions/documents
// Batch 3 (P3-05): leave/OT/approvals/work
// Batch 4 (P3-06): assets/payroll/reports/admin-data/migration
export const LEGACY_ROUTES: LegacyRoute[] = [
  R("/api/account/password", "account/password/route.ts"),
  R("/api/profile", "profile/route.ts"),
  R("/api/settings/ot-rates", "settings/ot-rates/route.ts"),
  R("/api/settings/social-security", "settings/social-security/route.ts"),
  R("/api/settings/social-security/:id", "settings/social-security/[id]/route.ts"),
  R("/api/departments", "departments/route.ts"),
  R("/api/departments/:id", "departments/[id]/route.ts"),
  R("/api/positions", "positions/route.ts"),
  R("/api/positions/:id", "positions/[id]/route.ts"),
  R("/api/employment-statuses", "employment-statuses/route.ts"),
  R("/api/employment-statuses/:id", "employment-statuses/[id]/route.ts"),
  R("/api/employment-types", "employment-types/route.ts"),
  R("/api/employment-types/:id", "employment-types/[id]/route.ts"),
  R("/api/leave-types", "leave-types/route.ts"),
  R("/api/leave-types/quotas", "leave-types/quotas/route.ts"),
  R("/api/leave-types/:code", "leave-types/[code]/route.ts"),

  R("/api/employees", "employees/route.ts"),
  R("/api/employees/:id", "employees/[id]/route.ts"),
  R("/api/employees/:id/documents", "employees/[id]/documents/route.ts"),
  R("/api/employees/:id/documents/upload/init", "employees/[id]/documents/upload/init/route.ts"),
  R("/api/employees/:id/documents/upload/chunk", "employees/[id]/documents/upload/chunk/route.ts"),
  R("/api/role-permissions", "role-permissions/route.ts"),
  R("/api/user-permissions", "user-permissions/route.ts"),
  R("/api/user-permissions/provision", "user-permissions/provision/route.ts"),
  R("/api/user-permissions/:id", "user-permissions/[id]/route.ts"),
  R("/api/employee-documents", "employee-documents/route.ts"),
  R("/api/employee-documents/employees", "employee-documents/employees/route.ts"),
  R("/api/employee-documents/users", "employee-documents/users/route.ts"),
  R("/api/employee-documents/:id", "employee-documents/[id]/route.ts"),
  R("/api/employee-documents/:id/file", "employee-documents/[id]/file/route.ts"),

  R("/api/leave", "leave/route.ts"),
  R("/api/leave/summary", "leave/summary/route.ts"),
  R("/api/leave/:id", "leave/[id]/route.ts"),
  R("/api/leave/:id/decision", "leave/[id]/decision/route.ts"),
  R("/api/ot", "ot/route.ts"),
  R("/api/ot/summary", "ot/summary/route.ts"),
  R("/api/ot/:id", "ot/[id]/route.ts"),
  R("/api/ot/:id/decision", "ot/[id]/decision/route.ts"),
  R("/api/approvals", "approvals/route.ts"),
  R("/api/work", "work/route.ts"),
  R("/api/work/sub-status", "work/sub-status/route.ts"),

  R("/api/asset-requests", "asset-requests/route.ts"),
  R("/api/asset-requests/seen", "asset-requests/seen/route.ts"),
  R("/api/asset-requests/uploads", "asset-requests/uploads/route.ts"),
  R("/api/asset-requests/:id", "asset-requests/[id]/route.ts"),
  R("/api/asset-agreement-templates", "asset-agreement-templates/route.ts"),
  R("/api/asset-agreement-templates/:id", "asset-agreement-templates/[id]/route.ts"),
  R("/api/payroll", "payroll/route.ts"),
  R("/api/payroll/slips", "payroll/slips/route.ts"),
  R("/api/payroll/workflow", "payroll/workflow/route.ts"),
  R("/api/reports/ot/options", "reports/ot/options/route.ts"),
  R("/api/reports/ot/export", "reports/ot/export/route.ts"),
  R("/api/reports/leave/options", "reports/leave/options/route.ts"),
  R("/api/reports/leave/export", "reports/leave/export/route.ts"),
  R("/api/admin-data", "admin-data/route.ts"),
  R("/api/admin-data/:table", "admin-data/[table]/route.ts"),
  R("/api/admin-data/:table/:id", "admin-data/[table]/[id]/route.ts"),
  R("/api/migration/sheets", "migration/sheets/route.ts"),
];

// Paths owned by other services; the Gateway splits them before core-api.
const EXCLUDED_PREFIXES = [
  "/api/meeting/",
  "/api/line/",
  "/api/media/",
  "/api/salary-slips/",
  "/api/checker/",
];
const EXCLUDED_EXACT = new Set([
  "/api/meeting",
  "/api/line",
  "/api/media",
  "/api/salary-slips",
  "/api/checker",
  "/api/internal/integrations/retry",
]);

export function isExcludedFromCore(pathname: string): boolean {
  return EXCLUDED_EXACT.has(pathname) || EXCLUDED_PREFIXES.some((p) => pathname.startsWith(p));
}

export function matchLegacyRoute(pathname: string): { route: LegacyRoute; params: Record<string, string> } | null {
  const pathSegments = pathname.split("/").filter(Boolean);
  for (const route of LEGACY_ROUTES) {
    const patternSegments = route.pattern.split("/").filter(Boolean);
    if (patternSegments.length !== pathSegments.length) continue;
    const params: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < patternSegments.length; i += 1) {
      const segment = patternSegments[i];
      if (segment.startsWith(":")) {
        params[segment.slice(1)] = decodeURIComponent(pathSegments[i]);
      } else if (segment !== pathSegments[i]) {
        matched = false;
        break;
      }
    }
    if (matched) return { route, params };
  }
  return null;
}

const moduleCache = new Map<string, Record<string, unknown>>();

async function loadLegacyModule(file: string): Promise<Record<string, unknown>> {
  const cached = moduleCache.get(file);
  if (cached) return cached;
  // Relative to this file: services/hrm-core-api/src -> repo root app/api/**.
  // Variable specifier keeps tsc from type-checking the whole Next app here;
  // Bun resolves "@/..." imports via the root tsconfig at runtime.
  const specifier = `../../../app/api/${file}`;
  const mod = (await import(/* @vite-ignore */ specifier)) as Record<string, unknown>;
  moduleCache.set(file, mod);
  return mod;
}

// Registers the catch-all directly on the root instance (see
// registerAuthRoutes note about @hrm/logger + child instances).
export function registerLegacyAdapter(app: Elysia) {
  app.all("/api/*", async ({ request, set }) => {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (isExcludedFromCore(pathname)) {
      set.status = 404;
      return { error: "Not Found", code: "ROUTE_OWNED_BY_OTHER_SERVICE" };
    }

    const matched = matchLegacyRoute(pathname);
    if (!matched) {
      set.status = 404;
      return { error: "Not Found" };
    }

    try {
      const { NextRequest } = await import("next/server");
      const mod = await loadLegacyModule(matched.route.file);
      const handler = mod[request.method.toUpperCase()] as
        | ((req: unknown, ctx: unknown) => Promise<Response>)
        | undefined;
      if (!handler) {
        set.status = 405;
        return { error: "Method Not Allowed" };
      }

      const hasBody = request.method !== "GET" && request.method !== "HEAD";
      const bodyBuffer = hasBody ? await request.arrayBuffer() : undefined;
      const nextRequest = new NextRequest(request.url, {
        method: request.method,
        headers: request.headers,
        ...(bodyBuffer && bodyBuffer.byteLength > 0 ? { body: new Uint8Array(bodyBuffer) } : {}),
      });
      const context = { params: Promise.resolve(matched.params) };
      const result = await handler(nextRequest, context);
      // Re-wrap NextResponse as a plain Response: returning the Next.js
      // subclass through Elysia's server pipeline breaks @hrm/logger's
      // onAfterResponse (request.url becomes "") and can kill the process.
      return new Response(result.body, {
        status: result.status,
        statusText: result.statusText,
        headers: result.headers,
      });
    } catch (error) {
      console.error("[hrm-core-api] legacy handler failed:", pathname, error instanceof Error ? error.message : String(error));
      set.status = 500;
      return { error: "Internal Server Error" };
    }
  });
}
