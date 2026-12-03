import type { Prisma } from "../generated/prisma/client.ts";

// Shapes returned by the API (the frontend has its own copy of these types in frontend/src/lib/types.ts).
export type TaskStatus = "open" | "submitted" | "completed" | "cancelled" | "expired";
export const TASK_STATUSES = ["open", "submitted", "completed", "cancelled", "expired"] as const;

interface TaskStatusInput {
  deadline: Date;
  cancelledEventId: string | null;
  payout: unknown | null;
  submissions: { rejectedEventId: string | null }[];
}

/** The task's status, derived from its events (mirrors the contract's Status enum, plus "expired" for the UI). */
export function taskStatus(t: TaskStatusInput, now = new Date()): TaskStatus {
  if (t.cancelledEventId) return "cancelled";
  if (t.payout) return "completed";
  if (t.submissions.some((s) => s.rejectedEventId === null)) return "submitted";
  if (now > t.deadline) return "expired"; // open on-chain, but nobody can submit any more -> poster should cancel for a refund
  return "open";
}

/** Prisma `where` filter for each status (same rules as taskStatus, evaluated in SQL). */
export function statusWhere(status: TaskStatus | undefined, now = new Date()): Prisma.TaskWhereInput {
  const notFinished: Prisma.TaskWhereInput = { cancelledEventId: null, payout: { is: null } };
  switch (status) {
    case "cancelled":
      return { cancelledEventId: { not: null } };
    case "completed":
      return { payout: { isNot: null } };
    case "submitted":
      return { ...notFinished, submissions: { some: { rejectedEventId: null } } };
    case "open":
      return { ...notFinished, submissions: { none: { rejectedEventId: null } }, deadline: { gt: now } };
    case "expired":
      return { ...notFinished, submissions: { none: { rejectedEventId: null } }, deadline: { lte: now } };
    default:
      return {};
  }
}

export const sumWei = (rows: { amountWei: string }[]) => rows.reduce((s, r) => s + BigInt(r.amountWei), 0n).toString();
