// End-to-end backend tests: Alchemy webhook -> PostgreSQL -> REST API, plus reconciler confirmation and reorg handling.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { Reconciler } from "../src/indexer/reconciler.ts";
import { blockHash, db, encodeLog, FakeChain, now, resetDb, txHash, webhookDelivery } from "./helpers.ts";

const POSTER = "0x00000000000000000000000000000000000000a1";
const WORKER = "0x00000000000000000000000000000000000000b2";
const OTHER = "0x00000000000000000000000000000000000000c3";
const REWARD = 10n ** 16n; // 0.01 ETH

function setup() {
  const chain = new FakeChain();
  const reconciler = new Reconciler(db, chain, { deployBlock: 100, confirmations: 2, logChunkBlocks: 10, maxBlocksPerTick: 1000, intervalMs: 1000 });
  const app = createApp({ db, chain, getLastConfirmedBlock: () => reconciler.lastConfirmedBlock() });
  return { chain, reconciler, app };
}

const posted = (id: number, block: number, deadline = now() + 3600) =>
  encodeLog("TaskPosted", [id, POSTER, "Fix the login bug", "Repo link inside", REWARD, deadline], block);
const submitted = (id: number, worker: string, block: number, logIndex = 0) => encodeLog("WorkSubmitted", [id, worker, "https://github.com/pr/1"], block, logIndex);

async function deliver(app: ReturnType<typeof setup>["app"], id: string, block: number, logs: ReturnType<typeof encodeLog>[], hash?: string) {
  const { body, signature } = webhookDelivery(id, block, logs, hash);
  return request(app).post("/webhooks/alchemy").set("content-type", "application/json").set("x-alchemy-signature", signature).send(body);
}

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("Alchemy webhook ingestion", () => {
  it("indexes the full task lifecycle and serves it via the API", async () => {
    const { app } = setup();
    expect((await deliver(app, "whevt_1", 101, [posted(1, 101)])).status).toBe(200);

    let list = await request(app).get("/api/tasks?status=open");
    expect(list.body.total).toBe(1);
    expect(list.body.items[0]).toMatchObject({ id: 1, title: "Fix the login bug", status: "open", rewardWei: REWARD.toString(), confirmed: false });

    await deliver(app, "whevt_2", 102, [submitted(1, WORKER, 102)]);
    expect((await request(app).get("/api/tasks/1")).body).toMatchObject({ status: "submitted", currentWorker: WORKER });

    await deliver(app, "whevt_3", 103, [encodeLog("TaskCompleted", [1, WORKER, REWARD], 103)]);
    const detail = await request(app).get("/api/tasks/1");
    expect(detail.body).toMatchObject({ status: "completed", currentWorker: null, payout: { worker: WORKER, amountWei: REWARD.toString() } });
    expect(detail.body.submissions).toEqual([expect.objectContaining({ worker: WORKER, result: "approved", confirmed: false })]);

    list = await request(app).get("/api/tasks?status=completed");
    expect(list.body.total).toBe(1);
    const stats = await request(app).get("/api/stats");
    expect(stats.body).toMatchObject({ tasks: 1, openTasks: 0, completedTasks: 1, totalPaidWei: REWARD.toString(), uniqueWorkers: 1 });
  });

  it("reopens a task after a rejection and tracks every submission", async () => {
    const { app } = setup();
    await deliver(app, "whevt_1", 101, [posted(1, 101), submitted(1, WORKER, 101, 1)]);
    await deliver(app, "whevt_2", 102, [encodeLog("WorkRejected", [1, WORKER], 102)]);
    expect((await request(app).get("/api/tasks/1")).body.status).toBe("open");

    await deliver(app, "whevt_3", 103, [submitted(1, OTHER, 103)]);
    const detail = await request(app).get("/api/tasks/1");
    expect(detail.body.status).toBe("submitted");
    expect(detail.body.submissions.map((s: { worker: string; result: string }) => [s.worker, s.result])).toEqual([
      [OTHER, "pending"],
      [WORKER, "rejected"],
    ]);

    const me = await request(app).get(`/api/accounts/${WORKER}`);
    expect(me.body.submissions).toEqual([expect.objectContaining({ taskId: 1, result: "rejected" })]);
  });

  it("marks cancelled and expired tasks", async () => {
    const { app } = setup();
    await deliver(app, "whevt_1", 101, [posted(1, 101), posted(2, 101, now() - 60)]);
    expect((await request(app).get("/api/tasks?status=expired")).body.items.map((t: { id: number }) => t.id)).toEqual([2]);

    await deliver(app, "whevt_2", 102, [encodeLog("TaskCancelled", [2, POSTER, REWARD], 102)]);
    expect((await request(app).get("/api/tasks/2")).body.status).toBe("cancelled");
    expect((await request(app).get("/api/tasks?status=expired")).body.total).toBe(0);
    expect((await request(app).get(`/api/tasks?poster=${POSTER}`)).body.total).toBe(2);
  });

  it("rejects forged deliveries", async () => {
    const { app } = setup();
    const { body } = webhookDelivery("whevt_x", 101, [posted(1, 101)]);
    const res = await request(app).post("/webhooks/alchemy").set("content-type", "application/json").set("x-alchemy-signature", "00".repeat(32)).send(body);
    expect(res.status).toBe(401);
    expect(await db.task.count()).toBe(0);
  });

  it("is idempotent: a retried delivery changes nothing", async () => {
    const { app } = setup();
    const logs = [posted(1, 101)];
    await deliver(app, "whevt_1", 101, logs);
    const again = await deliver(app, "whevt_1", 101, logs);
    expect(again.body).toEqual({ ok: true, duplicate: true });
    expect(await db.chainEvent.count()).toBe(1);
  });

  it("defers a submission that arrives before its task, and the reconciler repairs it", async () => {
    const { app, chain, reconciler } = setup();
    const task = posted(1, 101);
    const work = submitted(1, WORKER, 102);
    await deliver(app, "whevt_w", 102, [work]); // out of order
    expect(await db.submission.count()).toBe(0);

    chain.logs = [task, work];
    chain.head = 110;
    await reconciler.tick();
    expect(await db.submission.count()).toBe(1);
  });
});

describe("Reconciler", () => {
  it("backfills history from the deploy block and confirms events", async () => {
    const { chain, reconciler, app } = setup();
    chain.logs = [posted(1, 101), submitted(1, WORKER, 105), encodeLog("TaskCompleted", [1, WORKER, REWARD], 130)];
    chain.head = 131; // confirmations = 2 -> safe head 129
    const r = await reconciler.tick();
    expect(r).toMatchObject({ from: 100, to: 129 });
    expect((await request(app).get("/api/tasks/1")).body.status).toBe("submitted"); // block 130 not final yet
    expect(await db.chainEvent.count({ where: { confirmed: false } })).toBe(0);

    chain.head = 140;
    await reconciler.tick();
    const detail = await request(app).get("/api/tasks/1");
    expect(detail.body).toMatchObject({ status: "completed", confirmed: true, payout: { confirmed: true } });
  });

  it("removes a webhook payout that was reorged out of the canonical chain", async () => {
    const { app, chain, reconciler } = setup();
    const task = posted(1, 101);
    const work = submitted(1, WORKER, 102);
    const orphanPayout = encodeLog("TaskCompleted", [1, WORKER, REWARD], 105, 0, blockHash(105, "f")); // on a fork
    await deliver(app, "whevt_t", 101, [task]);
    await deliver(app, "whevt_w", 102, [work]);
    await deliver(app, "whevt_o", 105, [orphanPayout], blockHash(105, "f"));
    expect((await request(app).get("/api/tasks/1")).body.status).toBe("completed");

    chain.logs = [task, work]; // canonical chain: the approval never happened
    chain.head = 120;
    const r = await reconciler.tick();
    expect(r?.removed).toBe(1);
    expect((await request(app).get("/api/tasks/1")).body.status).toBe("submitted");
  });

  it("ignores late webhook retries for blocks already finalized", async () => {
    const { app, chain, reconciler } = setup();
    chain.logs = [posted(1, 101)];
    chain.head = 150;
    await reconciler.tick(); // finalized up to 148
    await deliver(app, "whevt_late", 120, [encodeLog("WorkSubmitted", [1, WORKER, "x"], 120, 0, blockHash(120), txHash())]);
    expect(await db.submission.count()).toBe(0); // reconciler data is authoritative for finalized blocks
  });
});

describe("API", () => {
  it("returns 400 for invalid input and 404 for unknown resources", async () => {
    const { app } = setup();
    expect((await request(app).get("/api/tasks/abc")).status).toBe(400);
    expect((await request(app).get("/api/tasks?pageSize=1000")).status).toBe(400);
    expect((await request(app).get("/api/tasks?status=done")).status).toBe(400);
    expect((await request(app).get("/api/tasks?poster=not-an-address")).status).toBe(400);
    expect((await request(app).get("/api/accounts/not-an-address")).status).toBe(400);
    expect((await request(app).get("/api/tasks/999")).status).toBe(404);
    expect((await request(app).get("/api/nope")).status).toBe(404);
  });

  it("reports earnings per account and a leaderboard", async () => {
    const { app } = setup();
    await deliver(app, "whevt_1", 101, [posted(1, 101), posted(2, 101), submitted(1, WORKER, 101, 2), submitted(2, WORKER, 101, 3)]);
    await deliver(app, "whevt_2", 102, [encodeLog("TaskCompleted", [1, WORKER, REWARD], 102), encodeLog("TaskCompleted", [2, WORKER, REWARD], 102, 1)]);

    const me = await request(app).get(`/api/accounts/${WORKER}`);
    expect(me.body).toMatchObject({ earnedWei: (2n * REWARD).toString(), tasksCompleted: 2 });
    const poster = await request(app).get(`/api/accounts/${POSTER}`);
    expect(poster.body.posted).toHaveLength(2);

    const board = await request(app).get("/api/leaderboard");
    expect(board.body.workers).toEqual([{ address: WORKER, tasks: 2, totalWei: (2n * REWARD).toString() }]);
    expect(board.body.posters).toEqual([{ address: POSTER, tasks: 2, totalWei: (2n * REWARD).toString() }]);
  });
});
