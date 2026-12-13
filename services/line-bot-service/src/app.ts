import { timingSafeEqual } from "node:crypto";
import { Elysia } from "elysia";
import { createInternalAuthPlugin } from "@hrm/auth/elysia";
import { createRequestLoggerPlugin } from "@hrm/logger/elysia";
import { receiveWebhook } from "./line/webhook";
import { runPendingWork } from "./line/jobs";
import {
  enqueueLeaveChangedEvent,
  isLeaveChangedEvent,
} from "./line/outbox";
import {
  deleteLineAdminRow,
  LineAdminError,
  listLineAdminRows,
  updateLineAdminRow,
} from "./admin";

export type LineBotAppOptions = {
  disableRequestLogs?: boolean;
  internalSecret?: () => string | undefined;
  lineIntegrationSecret?: () => string | undefined;
};

function bearerMatches(header: string | null, secret: string | undefined): boolean {
  if (!secret) return false;
  const actual = Buffer.from(header ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Single root Elysia instance (same pattern as the other services, so
// @hrm/logger onAfterResponse keeps a valid request context).
export function createLineBotApp(options: LineBotAppOptions = {}) {
  const app = new Elysia({ name: "line-bot-service" });

  if (!options.disableRequestLogs) {
    app.use(createRequestLoggerPlugin("line-bot-service"));
  }

  app.get("/health", () => ({
    status: "ok",
    service: "line-bot-service",
    botEnabled: process.env.LINE_BOT_ENABLED === "true",
    configured: Boolean(process.env.LINE_CHANNEL_SECRET?.trim() && process.env.LINE_CHANNEL_ACCESS_TOKEN?.trim()),
    timestamp: new Date().toISOString(),
  }));

  // Raw-body webhook: Elysia does not parse the body here (no schema), so
  // receiveWebhook reads the raw stream and verifies x-line-signature
  // against the untouched bytes (Phase 5 P5-02/P5-03 requirement).
  app.post("/api/line/webhook", async ({ request }) => {
    const response = await receiveWebhook(request);
    if (response.ok) {
      // Best-effort immediate processing; Cloudflare Cron retry every 5 min
      // guarantees eventual delivery even if this invocation is frozen
      // right after the response (serverless lifecycle).
      void runPendingWork().catch((error) => {
        console.error("[line-bot-service] immediate runPendingWork failed:", error instanceof Error ? error.message : String(error));
      });
    }
    return response;
  });

  // Cron target (Cloudflare Workers Cron every 5 minutes via Gateway).
  app.post("/api/internal/integrations/retry", async ({ request, set }) => {
    const secret = (options.lineIntegrationSecret ?? (() => process.env.LINE_INTEGRATION_SECRET))();
    if (!secret) {
      set.status = 503;
      return { error: "LINE_INTEGRATION_SECRET is not configured" };
    }
    if (!bearerMatches(request.headers.get("authorization"), secret)) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
    return runPendingWork();
  });

  const getInternalSecret = options.internalSecret ?? (() => process.env.INTERNAL_SERVICE_SECRET);

  app.group("/v1", (group) =>
    group
      .use(createInternalAuthPlugin({ secret: getInternalSecret }))
      .post("/events/leave-changed", async ({ body, set }) => {
        if (!isLeaveChangedEvent(body)) {
          set.status = 400;
          return { accepted: false, error: "Invalid leave-changed event payload" };
        }
        const enqueued = await enqueueLeaveChangedEvent(body);
        return { accepted: true, enqueued };
      }),
  );

  app.group("/internal/admin", (group) =>
    group
      .use(createInternalAuthPlugin({ secret: getInternalSecret }))
      .get("/line/:table", async ({ params, query, set }) => {
        try {
          return await listLineAdminRows(params.table, {
            search: typeof query.search === "string" ? query.search : undefined,
            page: Number(query.page ?? 1),
            pageSize: Number(query.pageSize ?? 50),
          });
        } catch (error) {
          if (error instanceof LineAdminError) {
            set.status = error.status;
            return { error: error.message };
          }
          throw error;
        }
      })
      .patch("/line/:table/:id", async ({ params, body, set }) => {
        try {
          return await updateLineAdminRow(params.table, params.id, (body ?? {}) as Record<string, unknown>);
        } catch (error) {
          if (error instanceof LineAdminError) {
            set.status = error.status;
            return { error: error.message };
          }
          throw error;
        }
      })
      .delete("/line/:table/:id", async ({ params, set }) => {
        try {
          return await deleteLineAdminRow(params.table, params.id);
        } catch (error) {
          if (error instanceof LineAdminError) {
            set.status = error.status;
            return { error: error.message };
          }
          throw error;
        }
      }),
  );

  return app;
}

export type LineBotApp = ReturnType<typeof createLineBotApp>;
