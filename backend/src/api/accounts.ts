import { Router } from "express";
import { isAddress } from "ethers";
import { z } from "zod";
import type { Db } from "../lib/db.ts";
import { sumWei, taskStatus } from "./dto.ts";

const address = z.string().refine((a) => isAddress(a), "invalid address").transform((a) => a.toLowerCase());

export function accountsRouter(db: Db) {
  const r = Router();

  // GET /api/accounts/:address -> tasks I posted, work I submitted, what I earned
  r.get("/:address", async (req, res) => {
    const addr = address.parse(req.params.address);
    const now = new Date();
    const [posted, submissions, payouts] = await Promise.all([
      db.task.findMany({
        where: { poster: addr },
        orderBy: { id: "desc" },
        include: { payout: true, submissions: { select: { rejectedEventId: true } } },
      }),
      db.submission.findMany({
        where: { worker: addr },
        orderBy: [{ blockNumber: "desc" }, { logIndex: "desc" }],
        include: { task: { select: { title: true, rewardWei: true, payout: { select: { worker: true } } } }, event: { select: { confirmed: true } } },
      }),
      db.payout.findMany({ where: { worker: addr } }),
    ]);
    res.json({
      address: addr,
      earnedWei: sumWei(payouts),
      tasksCompleted: payouts.length,
      posted: posted.map((t) => ({
        id: t.id,
        title: t.title,
        rewardWei: t.rewardWei,
        deadline: t.deadline,
        status: taskStatus(t, now),
        waitingForReview: t.submissions.some((s) => s.rejectedEventId === null) && !t.payout && !t.cancelledEventId,
      })),
      submissions: submissions.map((s) => ({
        taskId: s.taskId,
        title: s.task.title,
        rewardWei: s.task.rewardWei,
        proof: s.proof,
        txHash: s.txHash,
        submittedAt: s.submittedAt,
        result: s.rejectedEventId ? "rejected" : s.task.payout?.worker === s.worker ? "approved" : "pending",
        confirmed: s.event.confirmed,
      })),
    });
  });

  return r;
}
