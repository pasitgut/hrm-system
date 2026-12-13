// Phase 5 P5-03: internal endpoints consumed by line-bot-service.
// All routes sit behind the internal bearer plugin (same /internal group
// pattern as auth introspect/directory) and are blocked at the Gateway.
// Write endpoints honor `Idempotency-Key`: the first successful response is
// stored in line_bot_command_keys (same tx as the write) and replayed on
// LINE webhook retries instead of duplicating the leave command.
import { Elysia } from "elysia";
import { createInternalAuthPlugin } from "@hrm/auth/elysia";
import { eq } from "drizzle-orm";
import { db as defaultDb } from "../../db/client";
import { lineBotCommandKeys } from "@hrm/db-schema";
import type { AuthDb } from "../auth/service";
import { cancelLeave, createLeave, decideLeave, type CommandResult } from "@hrm/leave-domain";
import { parseLeaveInput } from "@hrm/leave-domain";
import {
  findLineActor,
  findLineRecipient,
  getLeaveStatistics,
  listActiveLeaveTypes,
  notifyLeaveChanged,
  registerUserByEmpCode,
  type LineActor,
} from "./service";

export type LineRoutesOptions = {
  db?: AuthDb;
  internalSecret?: () => string | undefined;
  fetchImpl?: typeof fetch;
};

async function withIdempotency(
  database: AuthDb,
  key: string | undefined,
  run: (tx: Parameters<Parameters<AuthDb["transaction"]>[0]>[0]) => Promise<CommandResult>,
): Promise<{ result: CommandResult; replayed: boolean }> {
  if (!key) {
    const result = await database.transaction((tx) => run(tx as never));
    return { result, replayed: false };
  }
  return database.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(lineBotCommandKeys)
      .where(eq(lineBotCommandKeys.key, key))
      .limit(1);
    if (existing) {
      return { result: existing.response as CommandResult, replayed: true };
    }
    const result = await run(tx as never);
    if (!("error" in result)) {
      await tx.insert(lineBotCommandKeys).values({
        key,
        leaveId: (result as { id?: string }).id ?? null,
        response: result as unknown as Record<string, unknown>,
      });
    }
    return { result, replayed: false };
  });
}

function actorFromLineActor(actor: LineActor) {
  return { employeeId: actor.employeeId, permissions: actor.permissions, sub: actor.userId };
}

// Registers on the root instance (see registerAuthRoutes note re: logger).
export function registerLineRoutes(app: Elysia, options: LineRoutesOptions = {}) {
  const database = options.db ?? defaultDb;
  const getSecret = options.internalSecret ?? (() => process.env.INTERNAL_SERVICE_SECRET);

  app.group("/internal", (group) =>
    group
      .use(createInternalAuthPlugin({ secret: getSecret }))
      .post("/line/register", async ({ body, set }) => {
        const payload = (body ?? {}) as { lineUid?: unknown; empCode?: unknown };
        const lineUid = typeof payload.lineUid === "string" ? payload.lineUid : "";
        const empCode = typeof payload.empCode === "string" ? payload.empCode : "";
        if (!lineUid) {
          set.status = 400;
          return { success: false, error: "lineUid is required" };
        }
        // Registration uses a row lock on the employee; run it in a tx so
        // concurrent registrations for the same code cannot both link.
        const result = await database.transaction((tx) =>
          registerUserByEmpCode(tx as never, lineUid, empCode),
        );
        return { unavailable: false, ...result };
      })
      .get("/line/actor/:lineUid", async ({ params, set }) => {
        const actor = await findLineActor(database, params.lineUid);
        if (!actor) {
          set.status = 404;
          return { active: false };
        }
        return { active: true, ...actor, isActive: true };
      })
      .get("/line/recipient/:employeeId", async ({ params, set }) => {
        const recipient = await findLineRecipient(database, params.employeeId);
        if (!recipient) {
          set.status = 404;
          return { active: false };
        }
        return { active: recipient.isActive && !recipient.mustChangePassword, ...recipient };
      })
      .get("/leave/types", async () => {
        const types = await listActiveLeaveTypes(database);
        return { leaveTypes: types };
      })
      .get("/leave/statistics/:employeeId", async ({ params, query }) => {
        const year = Number(query.year ?? new Date().getFullYear());
        const statistics = await getLeaveStatistics(
          database,
          params.employeeId,
          Number.isFinite(year) ? year : new Date().getFullYear(),
        );
        return { statistics };
      })
      .post("/leave", async ({ body, headers, set }) => {
        const payload = (body ?? {}) as {
          actorLineUid?: unknown;
          input?: Record<string, unknown>;
          channel?: unknown;
        };
        const actorLineUid = typeof payload.actorLineUid === "string" ? payload.actorLineUid : "";
        const actor = actorLineUid ? await findLineActor(database, actorLineUid) : null;
        if (!actor) {
          set.status = 401;
          return { error: "LINE actor is not registered or inactive" };
        }
        const parsed = parseLeaveInput(payload.input ?? {});
        if (!parsed.ok) {
          set.status = 400;
          return { error: parsed.message };
        }
        const channel = typeof payload.channel === "string" ? payload.channel : "Line";
        const { result, replayed } = await withIdempotency(
          database,
          headers["idempotency-key"],
          (tx) => createLeave(tx, actorFromLineActor(actor), parsed.value, channel),
        );
        if ("error" in result) {
          set.status = result.status ?? 400;
          return { error: result.error };
        }
        if (!replayed) {
          await notifyLeaveChanged(database, result.id, "pending", channel, options.fetchImpl);
        }
        return { id: result.id, replayed };
      })
      .post("/leave/:id/decision", async ({ params, body, headers, set }) => {
        const payload = (body ?? {}) as {
          actorLineUid?: unknown;
          decision?: unknown;
          note?: unknown;
          expectedRevision?: unknown;
        };
        const actorLineUid = typeof payload.actorLineUid === "string" ? payload.actorLineUid : "";
        const actor = actorLineUid ? await findLineActor(database, actorLineUid) : null;
        if (!actor) {
          set.status = 401;
          return { error: "LINE actor is not registered or inactive" };
        }
        const decision = payload.decision === "approved" || payload.decision === "rejected"
          ? payload.decision
          : null;
        if (!decision) {
          set.status = 400;
          return { error: "decision must be approved or rejected" };
        }
        const note = typeof payload.note === "string" ? payload.note : null;
        const expectedRevision = typeof payload.expectedRevision === "string"
          ? payload.expectedRevision
          : undefined;
        const { result, replayed } = await withIdempotency(
          database,
          headers["idempotency-key"],
          (tx) => decideLeave(tx, actorFromLineActor(actor), params.id, decision, note, expectedRevision),
        );
        if ("error" in result) {
          set.status = result.status ?? 400;
          return { error: result.error };
        }
        if (!replayed) {
          await notifyLeaveChanged(database, result.id, decision, "Line", options.fetchImpl);
        }
        return { id: result.id, replayed };
      })
      .post("/leave/:id/cancel", async ({ params, body, headers, set }) => {
        const payload = (body ?? {}) as { actorLineUid?: unknown };
        const actorLineUid = typeof payload.actorLineUid === "string" ? payload.actorLineUid : "";
        const actor = actorLineUid ? await findLineActor(database, actorLineUid) : null;
        if (!actor) {
          set.status = 401;
          return { error: "LINE actor is not registered or inactive" };
        }
        const { result, replayed } = await withIdempotency(
          database,
          headers["idempotency-key"],
          (tx) => cancelLeave(tx, actorFromLineActor(actor), params.id),
        );
        if ("error" in result) {
          set.status = result.status ?? 400;
          return { error: result.error };
        }
        if (!replayed) {
          await notifyLeaveChanged(database, result.id, "cancelled", "Line", options.fetchImpl);
        }
        return { id: result.id, replayed };
      }),
  );

  return app;
}
