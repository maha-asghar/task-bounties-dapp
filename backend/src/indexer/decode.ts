import { contractInterface, type RawLog } from "../lib/chain.ts";

export type AppEvent =
  | { name: "TaskPosted"; args: { taskId: number; poster: string; title: string; description: string; reward: string; deadline: number } }
  | { name: "WorkSubmitted"; args: { taskId: number; worker: string; proof: string } }
  | { name: "WorkRejected"; args: { taskId: number; worker: string } }
  | { name: "TaskCompleted"; args: { taskId: number; worker: string; reward: string } }
  | { name: "TaskCancelled"; args: { taskId: number; poster: string; refund: string } };

export type DecodedLog = AppEvent & {
  id: string; // `${txHash}:${logIndex}`
  blockNumber: number;
  blockHash: string;
  blockTimestamp: number;
  txHash: string;
  logIndex: number;
};

/** Decode one of OUR five events; returns null for anything else (RoleGranted, Paused, ...). */
export function decodeLog(log: RawLog, blockTimestamp: number): DecodedLog | null {
  let parsed;
  try {
    parsed = contractInterface.parseLog({ topics: log.topics, data: log.data });
  } catch {
    return null;
  }
  if (!parsed) return null;

  const base = {
    id: `${log.transactionHash.toLowerCase()}:${log.logIndex}`,
    blockNumber: log.blockNumber,
    blockHash: log.blockHash.toLowerCase(),
    blockTimestamp,
    txHash: log.transactionHash.toLowerCase(),
    logIndex: log.logIndex,
  };
  const a = parsed.args;
  // Rules: addresses in lower case · uint256 amounts (wei) as strings · small ids/timestamps as numbers.
  switch (parsed.name) {
    case "TaskPosted":
      return {
        ...base,
        name: "TaskPosted",
        args: {
          taskId: Number(a.taskId),
          poster: String(a.poster).toLowerCase(),
          title: String(a.title),
          description: String(a.description),
          reward: a.reward.toString(),
          deadline: Number(a.deadline),
        },
      };
    case "WorkSubmitted":
      return { ...base, name: "WorkSubmitted", args: { taskId: Number(a.taskId), worker: String(a.worker).toLowerCase(), proof: String(a.proof) } };
    case "WorkRejected":
      return { ...base, name: "WorkRejected", args: { taskId: Number(a.taskId), worker: String(a.worker).toLowerCase() } };
    case "TaskCompleted":
      return { ...base, name: "TaskCompleted", args: { taskId: Number(a.taskId), worker: String(a.worker).toLowerCase(), reward: a.reward.toString() } };
    case "TaskCancelled":
      return { ...base, name: "TaskCancelled", args: { taskId: Number(a.taskId), poster: String(a.poster).toLowerCase(), refund: a.refund.toString() } };
    default:
      return null;
  }
}
