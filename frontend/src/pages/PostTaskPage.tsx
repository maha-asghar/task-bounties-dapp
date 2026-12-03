import { parseEther } from "ethers";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { TxStatus } from "../components/TxStatus";
import { useTransaction } from "../hooks/useTransaction";
import { appContract } from "../lib/contract";
import { useWallet } from "../wallet/WalletProvider";

export function PostTaskPage() {
  const { account, chainOk, getSigner } = useWallet();
  const tx = useTransaction();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [reward, setReward] = useState("0.001");
  const [days, setDays] = useState(3);
  const [formError, setFormError] = useState<string>();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(undefined);
    let value: bigint;
    try {
      value = parseEther(reward.trim());
    } catch {
      setFormError("Reward must be a number, e.g. 0.001");
      return;
    }
    const deadline = Math.floor(Date.now() / 1000) + Math.round(days * 86_400);
    const ok = await tx.run(async () => appContract(await getSigner()).getFunction("postTask")(title.trim(), description.trim(), deadline, { value }));
    if (ok) setTimeout(() => navigate("/me"), 1500);
  }

  if (!account) return <p className="muted">Connect your wallet to post a task.</p>;

  return (
    <section className="card narrow">
      <h1>Post a task</h1>
      <p className="muted">The reward is locked in the contract until you approve someone's work or cancel the task.</p>
      <form onSubmit={(e) => void submit(e)}>
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder="Fix the login bug on our club site" required />
        </label>
        <label>
          Description (optional, max 500 characters)
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={4} />
        </label>
        <label>
          Reward (ETH)
          <input value={reward} onChange={(e) => setReward(e.target.value)} inputMode="decimal" required />
        </label>
        <label>
          Deadline (days from now)
          <input type="number" min={0.01} step={0.01} value={days} onChange={(e) => setDays(Number(e.target.value))} />
        </label>
        <button type="submit" disabled={!chainOk || tx.state.kind === "wallet" || tx.state.kind === "pending"}>
          Post task (sends a transaction)
        </button>
      </form>
      {formError && <p className="error">{formError}</p>}
      <TxStatus state={tx.state} />
    </section>
  );
}
