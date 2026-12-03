// TypeScript tests: how the backend/frontend experience the contract (events, custom errors, access control, ETH flows).
import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();

const REWARD = ethers.parseEther("0.01");
const DAY = 24 * 3600;

describe("TaskBounties", function () {
  async function deployFixture() {
    const [poster, worker, other] = await ethers.getSigners();
    const bounties = await ethers.deployContract("TaskBounties");
    const deadline = (await networkHelpers.time.latest()) + DAY;
    await bounties.connect(poster).postTask("Fix the login bug", "Repo link in the description", deadline, { value: REWARD });
    return { bounties, poster, worker, other, deadline };
  }

  async function submittedFixture() {
    const f = await deployFixture();
    await f.bounties.connect(f.worker).submitWork(1, "https://github.com/me/fix/pull/1");
    return f;
  }

  describe("postTask", function () {
    it("emits TaskPosted with everything the indexer needs and locks the reward", async function () {
      const { bounties, poster } = await networkHelpers.loadFixture(deployFixture);
      const deadline = (await networkHelpers.time.latest()) + 3 * DAY;
      await expect(bounties.connect(poster).postTask("Design a logo", "PNG, 512px", deadline, { value: 5n }))
        .to.emit(bounties, "TaskPosted")
        .withArgs(2n, poster.address, "Design a logo", "PNG, 512px", 5n, BigInt(deadline));
      expect(await bounties.taskCount()).to.equal(2n);
      expect(await ethers.provider.getBalance(await bounties.getAddress())).to.equal(REWARD + 5n);
    });

    it("rejects a task with no reward", async function () {
      const { bounties, deadline } = await networkHelpers.loadFixture(deployFixture);
      await expect(bounties.postTask("Free work", "", deadline)).to.be.revertedWithCustomError(bounties, "ZeroReward");
    });

    it("rejects an empty title and a deadline in the past", async function () {
      const { bounties, deadline } = await networkHelpers.loadFixture(deployFixture);
      await expect(bounties.postTask("", "", deadline, { value: 1n })).to.be.revertedWithCustomError(bounties, "InvalidTitle");
      const past = (await networkHelpers.time.latest()) - 1;
      await expect(bounties.postTask("Late", "", past, { value: 1n })).to.be.revertedWithCustomError(bounties, "InvalidDeadline");
    });
  });

  describe("submitWork", function () {
    it("records the submission and emits WorkSubmitted", async function () {
      const { bounties, worker } = await networkHelpers.loadFixture(deployFixture);
      await expect(bounties.connect(worker).submitWork(1, "ipfs://proof"))
        .to.emit(bounties, "WorkSubmitted")
        .withArgs(1n, worker.address, "ipfs://proof");
      const t = await bounties.getTask(1);
      expect(t.status).to.equal(1n); // Submitted
      expect(t.worker).to.equal(worker.address);
    });

    it("does not let the poster submit to their own task", async function () {
      const { bounties, poster } = await networkHelpers.loadFixture(deployFixture);
      await expect(bounties.connect(poster).submitWork(1, "me")).to.be.revertedWithCustomError(bounties, "PosterCannotSubmit").withArgs(1n);
    });

    it("closes submissions after the deadline", async function () {
      const { bounties, worker } = await networkHelpers.loadFixture(deployFixture);
      await networkHelpers.time.increase(DAY + 1);
      await expect(bounties.connect(worker).submitWork(1, "too late")).to.be.revertedWithCustomError(bounties, "DeadlinePassed").withArgs(1n);
    });

    it("allows only one submission under review at a time", async function () {
      const { bounties, other } = await networkHelpers.loadFixture(submittedFixture);
      await expect(bounties.connect(other).submitWork(1, "mine too"))
        .to.be.revertedWithCustomError(bounties, "WrongStatus")
        .withArgs(1n, 1n);
    });

    it("rejects unknown task ids", async function () {
      const { bounties, worker } = await networkHelpers.loadFixture(deployFixture);
      await expect(bounties.connect(worker).submitWork(99, "x")).to.be.revertedWithCustomError(bounties, "TaskNotFound").withArgs(99n);
    });
  });

  describe("approveWork", function () {
    it("pays the worker the full reward and emits TaskCompleted", async function () {
      const { bounties, poster, worker } = await networkHelpers.loadFixture(submittedFixture);
      const tx = bounties.connect(poster).approveWork(1);
      await expect(tx).to.emit(bounties, "TaskCompleted").withArgs(1n, worker.address, REWARD);
      await expect(tx).to.changeEtherBalances(ethers, [worker, bounties], [REWARD, -REWARD]);
      expect((await bounties.getTask(1)).status).to.equal(2n); // Completed
    });

    it("only the poster can approve", async function () {
      const { bounties, worker } = await networkHelpers.loadFixture(submittedFixture);
      await expect(bounties.connect(worker).approveWork(1)).to.be.revertedWithCustomError(bounties, "NotPoster").withArgs(1n);
    });

    it("cannot approve when nothing was submitted, or pay twice", async function () {
      const { bounties, poster } = await networkHelpers.loadFixture(deployFixture);
      await expect(bounties.connect(poster).approveWork(1)).to.be.revertedWithCustomError(bounties, "WrongStatus").withArgs(1n, 0n);
      const f = await networkHelpers.loadFixture(submittedFixture);
      await f.bounties.connect(f.poster).approveWork(1);
      await expect(f.bounties.connect(f.poster).approveWork(1)).to.be.revertedWithCustomError(f.bounties, "WrongStatus").withArgs(1n, 2n);
    });
  });

  describe("rejectWork", function () {
    it("reopens the task so someone else can submit", async function () {
      const { bounties, poster, worker, other } = await networkHelpers.loadFixture(submittedFixture);
      await expect(bounties.connect(poster).rejectWork(1)).to.emit(bounties, "WorkRejected").withArgs(1n, worker.address);
      expect((await bounties.getTask(1)).status).to.equal(0n); // Open
      await expect(bounties.connect(other).submitWork(1, "better")).to.emit(bounties, "WorkSubmitted").withArgs(1n, other.address, "better");
    });

    it("only the poster can reject", async function () {
      const { bounties, other } = await networkHelpers.loadFixture(submittedFixture);
      await expect(bounties.connect(other).rejectWork(1)).to.be.revertedWithCustomError(bounties, "NotPoster").withArgs(1n);
    });
  });

  describe("cancelTask (deadlines and refunds)", function () {
    it("refunds the poster after the deadline passes with no work done", async function () {
      const { bounties, poster } = await networkHelpers.loadFixture(deployFixture);
      await networkHelpers.time.increase(DAY + 1);
      const tx = bounties.connect(poster).cancelTask(1);
      await expect(tx).to.emit(bounties, "TaskCancelled").withArgs(1n, poster.address, REWARD);
      await expect(tx).to.changeEtherBalance(ethers, poster, REWARD);
      expect((await bounties.getTask(1)).status).to.equal(3n); // Cancelled
    });

    it("cannot cancel while a submission is waiting for review", async function () {
      const { bounties, poster } = await networkHelpers.loadFixture(submittedFixture);
      await expect(bounties.connect(poster).cancelTask(1)).to.be.revertedWithCustomError(bounties, "WrongStatus").withArgs(1n, 1n);
    });

    it("only the poster can cancel, and only once", async function () {
      const { bounties, poster, other } = await networkHelpers.loadFixture(deployFixture);
      await expect(bounties.connect(other).cancelTask(1)).to.be.revertedWithCustomError(bounties, "NotPoster").withArgs(1n);
      await bounties.connect(poster).cancelTask(1);
      await expect(bounties.connect(poster).cancelTask(1)).to.be.revertedWithCustomError(bounties, "WrongStatus").withArgs(1n, 3n);
    });
  });
});
