import { Elysia } from "elysia";
import { createLogger, type LoggerSink } from "./index";

export function createRequestLoggerPlugin(service: string, sink?: LoggerSink) {
  const logger = createLogger(service, sink);

  return new Elysia({ name: "@hrm/logger/request" })
    .derive({ as: "global" }, ({ request, set }) => {
      const requestId = request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
      set.headers["x-request-id"] = requestId;
      return {
        requestId,
        requestStartedAt: Date.now(),
        logger,
      };
    })
    .onAfterResponse({ as: "global" }, ({ request, set, requestId, requestStartedAt }) => {
      // Bun.serve/Elysia can surface an empty request.url in listen mode;
      // logging must never crash the process, so fall back to "" path.
      let path = "";
      try {
        path = new URL(request.url).pathname;
      } catch {
        path = "";
      }
      const status = typeof set.status === "number" ? set.status : 200;
      logger.info("http_request", {
        requestId,
        method: request.method,
        path,
        status,
        durationMs: Date.now() - requestStartedAt,
      });
    });
}
