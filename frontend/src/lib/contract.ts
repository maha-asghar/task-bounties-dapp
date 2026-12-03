import { Contract, Interface, type Signer } from "ethers";
import { CONTRACT_ABI, CONTRACT_ADDRESS } from "../generated/contract";

export const contractInterface = new Interface(CONTRACT_ABI);
export const isContractConfigured = !/^0x0{40}$/.test(CONTRACT_ADDRESS);

export function appContract(signer: Signer) {
  return new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
}

const FRIENDLY: Record<string, string> = {
  ZeroReward: "Enter a reward greater than 0.",
  InvalidTitle: "Title must be 1–100 characters.",
  InvalidDescription: "Description can be at most 500 characters.",
  InvalidProof: "Your submission must be 1–300 characters (a link or a short note).",
  InvalidDeadline: "The deadline must be in the future.",
  TaskNotFound: "This task does not exist.",
  NotPoster: "Only the person who posted this task can do that.",
  WrongStatus: "This task is not in the right state for that action. Refresh the page.",
  DeadlinePassed: "The deadline for this task has passed, so submissions are closed.",
  PosterCannotSubmit: "You posted this task, so you can't submit work to it.",
  TransferFailed: "The ETH transfer failed. The receiving address rejected the payment.",
};

/** Turn wallet / RPC / contract errors into a sentence a user understands. */
export function explainError(err: unknown): string {
  const e = err as { code?: string | number; data?: string; info?: { error?: { data?: string; code?: number } }; shortMessage?: string; message?: string };
  if (e.code === "ACTION_REJECTED" || e.code === 4001 || e.info?.error?.code === 4001) return "You rejected the request in your wallet.";
  if (e.code === "INSUFFICIENT_FUNDS") return "Not enough ETH for the reward plus gas. Get SepoliaETH from a faucet.";
  const data = e.data ?? e.info?.error?.data;
  if (typeof data === "string" && data.startsWith("0x") && data.length >= 10) {
    try {
      const parsed = contractInterface.parseError(data);
      if (parsed) return FRIENDLY[parsed.name] ?? `Contract rejected the transaction: ${parsed.name}`;
    } catch {
      /* not one of our errors */
    }
  }
  return e.shortMessage ?? e.message ?? "Something went wrong.";
}
