import { Elysia } from "elysia";
import { createRequestLoggerPlugin } from "@hrm/logger/elysia";
import { registerMeetingRoutes } from "./adapter";

export type MeetingAppOptions = {
  disableRequestLogs?: boolean;
};

// Single root Elysia instance (same pattern as the other services, so
// @hrm/logger onAfterResponse keeps a valid request context).
export function createMeetingApp(options: MeetingAppOptions = {}) {
  const app = new Elysia({ name: "meeting-service" });

  if (!options.disableRequestLogs) {
    app.use(createRequestLoggerPlugin("meeting-service"));
  }

  app.get("/health", async () => {
    // Liveness only: DB readiness is probed via /ready when configured —
    // a plain SELECT keeps /health cheap for Gateway probes.
    return {
      status: "ok",
      service: "meeting-service",
      chromiumFree: true,
      timestamp: new Date().toISOString(),
    };
  });

  registerMeetingRoutes(app);

  return app;
}

export type MeetingApp = ReturnType<typeof createMeetingApp>;
