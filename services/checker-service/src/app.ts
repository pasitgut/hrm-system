import { Elysia } from "elysia";
import { createInternalAuthPlugin } from "@hrm/auth/elysia";
import { CheckerInspectionQuerySchema, CheckerInvalidateRequestSchema } from "@hrm/contracts";
import { createRequestLoggerPlugin } from "@hrm/logger/elysia";
import { CheckerServiceError, createCheckerClient, type CheckerClientOptions } from "./checker-client";
import { groupCheckerWorkTrackingRecords, parseTrackingDate } from "./grouping";

export type CreateCheckerAppOptions = {
  checkerOptions?: CheckerClientOptions;
  internalSecret?: () => string | undefined;
  disableRequestLogs?: boolean;
};

export function createCheckerApp(options: CreateCheckerAppOptions = {}) {
  const client = createCheckerClient(options.checkerOptions);

  const app = new Elysia({ name: "checker-service" });

  if (!options.disableRequestLogs) {
    app.use(createRequestLoggerPlugin("checker-service"));
  }

  app.get("/health", () => {
    const state = client.getHealthState();
    return {
      status: state.circuitState === "open" ? "degraded" : "ok",
      service: "checker-service",
      ...state,
      timestamp: new Date().toISOString(),
    };
  });

  app.group("/v1", (group) =>
    group
      .use(createInternalAuthPlugin({ secret: options.internalSecret }))
      .get("/inspections", async ({ query, set }) => {
        const parsed = CheckerInspectionQuerySchema.safeParse(query);
        if (!parsed.success) {
          set.status = 400;
          return {
            success: false,
            error: parsed.error.issues[0]?.message ?? "Invalid query parameters",
            code: "INVALID_QUERY",
          };
        }

        const { start, end, grouped, startPage, maxPages, bypassCache } = parsed.data;
        const startIso = parseTrackingDate(start);
        const endIso = parseTrackingDate(end);
        if (!startIso || !endIso || startIso > endIso) {
          set.status = 400;
          return {
            success: false,
            error: "Invalid date range: start must not be after end",
            code: "INVALID_DATE_RANGE",
          };
        }

        try {
          const result = await client.getInspections({ start, end, startPage, maxPages, bypassCache });
          return {
            success: true,
            cached: result.cached,
            fetchedAt: result.fetchedAt,
            rows: result.rows,
            ...(grouped ? { grouped: groupCheckerWorkTrackingRecords(result.rows) } : {}),
            nextPage: result.nextPage,
            hasMore: result.hasMore,
          };
        } catch (error) {
          if (error instanceof CheckerServiceError) {
            set.status = error.status;
            return { success: false, error: error.message, code: error.code };
          }
          set.status = 502;
          return {
            success: false,
            error: error instanceof Error ? error.message : "API Checker request failed",
            code: "CHECKER_UNKNOWN_ERROR",
          };
        }
      })
      .post("/cache/invalidate", async ({ body, set }) => {
        const parsed = CheckerInvalidateRequestSchema.safeParse(body ?? {});
        if (!parsed.success) {
          set.status = 400;
          return {
            success: false,
            error: parsed.error.issues[0]?.message ?? "Invalid request body",
            code: "INVALID_BODY",
          };
        }
        const cleared = await client.invalidateCache(parsed.data);
        return { success: true, cleared };
      }),
  );

  return app;
}

export type CheckerApp = ReturnType<typeof createCheckerApp>;
