import { Router } from "express";
import { z } from "zod";
import type { Db } from "../lib/db.ts";

const query = z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) });

export function leaderboardRouter(db: Db) {
  const r = Router();

  // GET /api/leaderboard?limit=10 -> top workers by ETH earned, and top posters by ETH paid out
  r.get("/", async (req, res) => {
    const { limit } = query.parse(req.query);
    // Sum wei in SQL with NUMERIC (exact, never a float) and return it as text.
    const [workers, posters] = await Promise.all([
      db.$queryRaw<{ address: string; tasks: bigint; totalWei: string }[]>`
        SELECT "worker" AS address, COUNT(*) AS tasks, SUM("amountWei"::numeric)::text AS "totalWei"
        FROM "Payout" GROUP BY "worker" ORDER BY SUM("amountWei"::numeric) DESC LIMIT ${limit}`,
      db.$queryRaw<{ address: string; tasks: bigint; totalWei: string }[]>`
        SELECT t."poster" AS address, COUNT(*) AS tasks, SUM(p."amountWei"::numeric)::text AS "totalWei"
        FROM "Payout" p JOIN "Task" t ON t."id" = p."taskId" GROUP BY t."poster" ORDER BY SUM(p."amountWei"::numeric) DESC LIMIT ${limit}`,
    ]);
    const shape = (rows: typeof workers) => rows.map((x) => ({ address: x.address, tasks: Number(x.tasks), totalWei: x.totalWei }));
    res.json({ workers: shape(workers), posters: shape(posters) });
  });

  return r;
}
