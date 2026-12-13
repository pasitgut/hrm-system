// Wrapper around @hrm/leave-domain: the monolith injects its DB outbox
// enqueue (lib/line/outbox enqueueLeaveChange) as the post-write hook, so
// web + LINE-bot-monolith flows keep identical notification behaviour.
import {
  createLeave as createLeaveCore,
  decideLeave as decideLeaveCore,
  cancelLeave as cancelLeaveCore,
  type CommandResult,
  type CreateLeaveInput,
} from "@hrm/leave-domain";
import { enqueueLeaveChange, type Transaction } from "@/lib/line/outbox";

export type { CommandResult, CreateLeaveInput };

type Actor = { employeeId: string; permissions?: string[]; sub?: string | null; isSystemAdmin?: boolean };

export async function createLeave(tx: Transaction, user: Actor, input: CreateLeaveInput, channel = "Web"): Promise<CommandResult> {
  return createLeaveCore(tx as never, user, input, channel, enqueueLeaveChange as never);
}

export async function decideLeave(tx: Transaction, user: Actor, id: string, decision: "approved" | "rejected", note: string | null = null, expectedRevision?: string): Promise<CommandResult> {
  return decideLeaveCore(tx as never, user, id, decision, note, expectedRevision, enqueueLeaveChange as never);
}

export async function cancelLeave(tx: Transaction, user: Actor, id: string): Promise<CommandResult> {
  return cancelLeaveCore(tx as never, user, id, enqueueLeaveChange as never);
}
