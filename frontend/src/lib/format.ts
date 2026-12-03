import { formatEther } from "ethers";

/** wei (decimal string from the API) -> "0.01 ETH". Never Number(wei): it loses precision. */
export const eth = (wei: string) => `${formatEther(BigInt(wei))} ETH`;

/** "in 3 h", "2 d ago" */
export function relative(iso: string, now = Date.now()) {
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const unit = abs >= 86_400_000 ? [86_400_000, "d"] : abs >= 3_600_000 ? [3_600_000, "h"] : [60_000, "min"];
  const n = Math.max(1, Math.round(abs / (unit[0] as number)));
  return diff >= 0 ? `in ${n} ${unit[1]}` : `${n} ${unit[1]} ago`;
}
