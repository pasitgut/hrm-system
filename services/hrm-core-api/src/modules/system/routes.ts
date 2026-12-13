// Phase 3 P3-02: GET /api/system/integrations + GET /api/system/ready.
// Registers on the root Elysia instance (see registerAuthRoutes note).
import type { Elysia } from "elysia";
import {
  checkDatabaseReady,
  createIntegrationStatusService,
  type SqlExecutor,
  type SystemOptions,
} from "./service";

export function registerSystemRoutes(
  app: Elysia,
  options: SystemOptions & { sql?: SqlExecutor } = {},
) {
  const integrations = createIntegrationStatusService(options);

  app.get("/api/system/integrations", async () => integrations.getIntegrationStatus());
  app.get("/api/system/ready", async ({ set }) => {
    const result = await checkDatabaseReady(options.sql);
    if (!result.ok) {
      set.status = 503;
      return result;
    }
    return { ok: true };
  });
  return app;
}
