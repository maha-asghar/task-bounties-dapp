import { useState, type FormEvent } from "react";
import { useParams } from "react-router";
import { short } from "../components/ConnectButton";
import { StatusBadge } from "../components/StatusBadge";
import { TxStatus } from "../components/TxStatus";
import { EXPLORER } from "../config";
import { useTask } from "../hooks/queries";
import { useTransaction } from "../hooks/useTransaction";
import { appContract } from "../lib/contract";
import { eth, relative } from "../lib/format";
import { useWallet } from "../wallet/WalletProvider";

const txLink = (hash: string, label: string) => (
  <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">
    {label}
  </a>
);

export function TaskPage() {
  const id = Number(useParams().id);
  const { account, chainOk, getSigner } = useWallet();
  const { data: t, isPending, error } = useTask(id);
  const submitTx = useTransaction(); // the worker's transaction
  const posterTx = useTransaction(); // approve / reject / cancel
  const [proof, setProof] = useState("");

  if (isPending) return <p className="muted">Loading…</p>;
  if (error || !t) return <p className="error">{error?.message ?? "Not found"}</p>;

  const isPoster = !!account && account.toLowerCase() === t.poster;
  const busy = (s: { kind: string }) => s.kind === "wallet" || s.kind === "pending";
  const ready = !!account && chainOk;

  async function submitWork(e: FormEvent) {
    e.preventDefault();
    const ok = await submitTx.run(async () => appContract(await getSigner()).getFunction("submitWork")(id, proof.trim()));
    if (ok) setProof("");
  }
  const posterAction = (fn: "approveWork" | "rejectWork" | "cancelTask") =>
    posterTx.run(async () => appContract(await getSigner()).getFunction(fn)(id));

  return (
    <section>
      <div className="row">
        <h1>
          #{t.id} {t.title}
        </h1>
        <StatusBadge status={t.status} />
      </div>
      <p className="reward big">{eth(t.rewardWei)}</p>
      <p className="muted">
        Posted by {short(t.poster)}
        {isPoster && " (you)"} · deadline {new Date(t.deadline).toLocaleString()} ({relative(t.deadline)}) · {txLink(t.postedTx, "posting tx ↗")}{" "}
        {t.confirmed ? "✔ final" : "⏳ pending"}
      </p>
      {t.description && <p className="description">{t.description}</p>}

      {t.payout && (
        <p className="card ok">
          ✔ Completed: {eth(t.payout.amountWei)} paid to {short(t.payout.worker)} · {txLink(t.payout.txHash, "payout tx ↗")}{" "}
          {t.payout.confirmed ? "" : "(⏳ pending)"}
        </p>
      )}
      {t.cancelled && <p className="card muted">Cancelled by the poster and the reward was refunded · {txLink(t.cancelled.txHash, "tx ↗")}</p>}

      {/* Worker: submit work while the task is open */}
      {t.status === "open" && !isPoster && (
        <div className="card">
          <h2>Submit your work</h2>
          <form onSubmit={(e) => void submitWork(e)}>
            <label>
              Link or short note (max 300 characters)
              <input value={proof} onChange={(e) => setProof(e.target.value)} maxLength={300} placeholder="https://github.com/you/repo/pull/1" required />
            </label>
            <button type="submit" disabled={!ready || busy(submitTx.state) || !proof.trim()}>
              Submit work (sends a transaction)
            </button>
          </form>
          {!account && <p className="muted">Connect your wallet to submit work.</p>}
          <TxStatus state={submitTx.state} />
        </div>
      )}

      {/* Poster: review the submission, or cancel for a refund */}
      {isPoster && (t.status === "submitted" || t.status === "open" || t.status === "expired") && (
        <div className="card">
          <h2>Your task</h2>
          {t.status === "submitted" && t.currentWorker && (
            <>
              <p>
                {short(t.currentWorker)} submitted: <b className="proof">{t.submissions.find((s) => s.result === "pending")?.proof}</b>
              </p>
              <div className="actions">
                <button disabled={!ready || busy(posterTx.state)} onClick={() => void posterAction("approveWork")}>
                  Approve and pay {eth(t.rewardWei)}
                </button>
                <button className="secondary" disabled={!ready || busy(posterTx.state)} onClick={() => void posterAction("rejectWork")}>
                  Reject (reopen the task)
                </button>
              </div>
            </>
          )}
          {(t.status === "open" || t.status === "expired") && (
            <>
              <p className="muted">
                {t.status === "expired" ? "The deadline passed with no accepted work." : "Nobody has submitted work yet."} You can cancel and get your{" "}
                {eth(t.rewardWei)} back.
              </p>
              <button className="danger" disabled={!ready || busy(posterTx.state)} onClick={() => void posterAction("cancelTask")}>
                Cancel task and refund
              </button>
            </>
          )}
          <TxStatus state={posterTx.state} />
        </div>
      )}

      <div className="card">
        <h2>Submissions</h2>
        {t.submissions.length === 0 ? (
          <p className="muted">No submissions yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Worker</th>
                <th>Work</th>
                <th>Result</th>
                <th>Tx</th>
              </tr>
            </thead>
            <tbody>
              {t.submissions.map((s) => (
                <tr key={s.txHash + s.worker}>
                  <td>{short(s.worker)}</td>
                  <td className="proof">{/^https?:\/\//.test(s.proof) ? <a href={s.proof} target="_blank" rel="noreferrer noopener">{s.proof}</a> : s.proof}</td>
                  <td>
                    <span className={`badge badge-${s.result}`}>{s.result}</span>
                  </td>
                  <td>
                    {txLink(s.txHash, String(s.blockNumber))} {s.confirmed ? "✔" : "⏳"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
