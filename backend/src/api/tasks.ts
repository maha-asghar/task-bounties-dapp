import { Router } from "express";
import { isAddress } from "ethers";
import { z } from "zod";
import type { Db } from "../lib/db.ts";
import { statusWhere, TASK_STATUSES, taskStatus } from "./dto.ts";

const address = z.string().refine((a) => isAddress(a), "invalid address").transform((a) => a.toLowerCase());
const listQuery = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  poster: address.optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
const idParam = z.object({ id: z.coerce.number().int().positive() });

// Everything needed to compute a task's status.
const statusFields = { payout: true, submissions: { select: { rejectedEventId: true } } } as const;

export function tasksRouter(db: Db) {
  const r = Router();

  // GET /api/tasks?status=open&poster=0x..&q=logo&page=1&pageSize=20
  r.get("/", async (req, res) => {
    const q = listQuery.parse(req.query);
    const now = new Date();
    const where = {
      ...statusWhere(q.status, now),
      ...(q.poster ? { poster: q.poster } : {}),
      ...(q.q ? { title: { contains: q.q, mode: "insensitive" as const } } : {}),
    };
    const [total, rows] = await Promise.all([
      db.task.count({ where }),
      db.task.findMany({
        where,
        orderBy: { id: "desc" },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { ...statusFields, postedEvent: { select: { confirmed: true } } },
      }),
    ]);
    res.json({
      page: q.page,
      pageSize: q.pageSize,
      total,
      items: rows.map((t) => ({
        id: t.id,
        title: t.title,
        poster: t.poster,
        rewardWei: t.rewardWei,
        deadline: t.deadline,
        postedAt: t.postedAt,
        status: taskStatus(t, now),
        submissionCount: t.submissions.length,
        confirmed: t.postedEvent.confirmed,
      })),
    });
  });

  // GET /api/tasks/:id -> details + every submission (newest first) + payout
  r.get("/:id", async (req, res) => {
    const { id } = idParam.parse(req.params);
    const t = await db.task.findUnique({
      where: { id },
      include: {
        postedEvent: { select: { txHash: true, confirmed: true } },
        cancelledEvent: { select: { txHash: true, confirmed: true } },
        payout: { include: { event: { select: { confirmed: true } } } },
        submissions: {
          orderBy: [{ blockNumber: "desc" }, { logIndex: "desc" }],
          include: { event: { select: { confirmed: true } }, rejectedEvent: { select: { txHash: true } } },
        },
      },
    });
    if (!t) {
      res.status(404).json({ error: `task ${id} not found` });
      return;
    }
    const pending = t.submissions.find((s) => s.rejectedEventId === null && !t.payout);
    res.json({
      id: t.id,
      title: t.title,
      description: t.description,
      poster: t.poster,
      rewardWei: t.rewardWei,
      deadline: t.deadline,
      postedAt: t.postedAt,
      status: taskStatus(t),
      postedTx: t.postedEvent.txHash,
      confirmed: t.postedEvent.confirmed,
      currentWorker: pending?.worker ?? null, // submission waiting for review
      payout: t.payout
        ? { worker: t.payout.worker, amountWei: t.payout.amountWei, txHash: t.payout.txHash, paidAt: t.payout.paidAt, confirmed: t.payout.event.confirmed }
        : null,
      cancelled: t.cancelledEvent ? { txHash: t.cancelledEvent.txHash, confirmed: t.cancelledEvent.confirmed } : null,
      submissions: t.submissions.map((s) => ({
        worker: s.worker,
        proof: s.proof,
        txHash: s.txHash,
        blockNumber: s.blockNumber,
        submittedAt: s.submittedAt,
        result: s.rejectedEventId ? "rejected" : t.payout?.worker === s.worker ? "approved" : "pending",
        confirmed: s.event.confirmed,
      })),
    });
  });

  return r;
}
