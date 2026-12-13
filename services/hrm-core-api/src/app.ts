import { Elysia } from "elysia";
import { createRequestLoggerPlugin } from "@hrm/logger/elysia";
import { registerAuthRoutes, type AuthRoutesOptions } from "./modules/auth/routes";
import { registerLineRoutes, type LineRoutesOptions } from "./modules/line/routes";
import { registerSystemRoutes } from "./modules/system/routes";
import type { SqlExecutor, SystemOptions } from "./modules/system/service";
import { registerLegacyAdapter } from "./legacy-adapter";

export type HrmCoreAppOptions = AuthRoutesOptions & LineRoutesOptions & SystemOptions & {
  sql?: SqlExecutor;
  disableRequestLogs?: boolean;
  enableLegacyAdapter?: boolean;
};

// Single root Elysia instance with routes registered directly (same pattern
// as checker/media/document-export services). Mounting child Elysia
// instances via app.use() breaks @hrm/logger onAfterResponse in listen mode.
export function createHrmCoreApp(options: HrmCoreAppOptions = {}) {
  const app = new Elysia({ name: "hrm-core-api" });

  if (!options.disableRequestLogs) {
    app.use(createRequestLoggerPlugin("hrm-core-api"));
  }

  app.get("/health", () => ({
    status: "ok",
    service: "hrm-core-api",
    timestamp: new Date().toISOString(),
  }));

  // Native core routes first (P3-02), then the legacy-handler adapter
  // (P3-03..P3-06) as the /api/* catch-all.
  registerAuthRoutes(app, options);
  registerLineRoutes(app, options);
  registerSystemRoutes(app, options);

  if (options.enableLegacyAdapter !== false) {
    registerLegacyAdapter(app);
  }

  return app;
}

export type HrmCoreApp = ReturnType<typeof createHrmCoreApp>;
