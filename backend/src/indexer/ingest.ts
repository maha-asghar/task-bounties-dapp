// Idempotent event ingestion + projection into read-models.
// Safe to call many times with the same log (webhook retries, reconciler re-scans).
import type { Db } from "../lib/db.ts";
import { logger } from "../lib/logger.ts";
import type { DecodedLog } from "./decode.ts";

export type IngestSource = "WEBHOOK" | "RECONCILER";
export type IngestResult = "applied" | "deferred";

type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

export async function ingest(db: Db, ev: DecodedLog, source: IngestSource): Promise<IngestResult> {
  return db.$transaction(async (tx) => {
    const existing = await tx.chainEvent.findUnique({ where: { id: ev.id } });
    if (existing && existing.blockHash !== ev.blockHash) {
      // Same tx re-included in a different block after a reorg: drop the stale version (cascades to read-models).
      await tx.chainEvent.delete({ where: { id: ev.id } });
    }
    const confirmed = source === "RECONCILER";
    await tx.chainEvent.upsert({
      where: { id: ev.id },
      create: {
        id: ev.id,
        eventName: ev.name,
        blockNumber: ev.blockNumber,
        blockHash: ev.blockHash,
        blockTimestamp: new Date(ev.blockTimestamp * 1000),
        txHash: ev.txHash,
        logIndex: ev.logIndex,
        args: ev.args,
        source,
        confirmed,
      },
      update: confirmed ? { confirmed: true } : {},
    });
    return project(tx, ev);
  });
}

async function project(tx: Tx, ev: DecodedLog): Promise<IngestResult> {
  const at = new Date(ev.blockTimestamp * 1000);
  switch (ev.name) {
    case "TaskPosted": {
      const a = ev.args;
      const data = {
        poster: a.poster,
        title: a.title,
        description: a.description,
        rewardWei: a.reward,
        deadline: new Date(a.deadline * 1000),
        postedAt: at,
        postedEventId: ev.id,
      };
      await tx.task.upsert({ where: { id: a.taskId }, create: { id: a.taskId, ...data }, update: data });
      return "applied";
    }
    case "WorkSubmitted": {
      if (!(await tx.task.findUnique({ where: { id: ev.args.taskId } }))) return defer(ev); // arrived before its task
      await tx.submission.upsert({
        where: { id: ev.id },
        create: {
          id: ev.id,
          taskId: ev.args.taskId,
          worker: ev.args.worker,
          proof: ev.args.proof,
          blockNumber: ev.blockNumber,
          logIndex: ev.logIndex,
          txHash: ev.txHash,
          submittedAt: at,
        },
        update: {},
      });
      return "applied";
    }
    case "WorkRejected": {
      // Already applied (webhook + reconciler both deliver it)? Nothing to do.
      if (await tx.submission.findUnique({ where: { rejectedEventId: ev.id } })) return "applied";
      // The contract only rejects the submission currently under review = this worker's latest unrejected one.
      const pending = await tx.submission.findFirst({
        where: { taskId: ev.args.taskId, worker: ev.args.worker, rejectedEventId: null },
        orderBy: [{ blockNumber: "desc" }, { logIndex: "desc" }],
      });
      if (!pending) return defer(ev);
      await tx.submission.update({ where: { id: pending.id }, data: { rejectedEventId: ev.id } });
      return "applied";
    }
    case "TaskCompleted": {
      if (!(await tx.task.findUnique({ where: { id: ev.args.taskId } }))) return defer(ev);
      const clash = await tx.payout.findUnique({ where: { taskId: ev.args.taskId } });
      if (clash && clash.id !== ev.id) {
        // Impossible on a canonical chain (a task is paid once) - only after a reorg. Newest evidence wins.
        await tx.payout.delete({ where: { id: clash.id } });
      }
      await tx.payout.upsert({
        where: { id: ev.id },
        create: { id: ev.id, taskId: ev.args.taskId, worker: ev.args.worker, amountWei: ev.args.reward, txHash: ev.txHash, paidAt: at },
        update: {},
      });
      return "applied";
    }
    case "TaskCancelled": {
      const updated = await tx.task.updateMany({ where: { id: ev.args.taskId }, data: { cancelledEventId: ev.id } });
      return updated.count ? "applied" : defer(ev);
    }
  }
}

function defer(ev: DecodedLog): IngestResult {
  // The parent record this event refers to is not indexed yet - out-of-order delivery.
  // The raw event is stored; the reconciler re-applies it when it processes the block range in order.
  logger.warn({ event: ev.name, id: ev.id, args: ev.args }, "projection deferred: parent record not indexed yet");
  return "deferred";
}
