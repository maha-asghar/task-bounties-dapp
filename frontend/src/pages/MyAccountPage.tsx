import { Link } from "react-router";
import { StatusBadge } from "../components/StatusBadge";
import { EXPLORER } from "../config";
import { useAccount } from "../hooks/queries";
import { eth } from "../lib/format";
import { useWallet } from "../wallet/WalletProvider";

export function MyAccountPage() {
  const { account } = useWallet();
  const { data, isPending, error } = useAccount(account);
  if (!account) return <p className="muted">Connect your wallet to see your tasks.</p>;
  if (isPending) return <p className="muted">Loading…</p>;
  if (error || !data) return <p className="error">{error?.message}</p>;

  return (
    <section>
      <h1>My dashboard</h1>
      <div className="cards">
        <div className="card">
          <p className="muted">Earned</p>
          <p className="reward big">{eth(data.earnedWei)}</p>
          <p className="muted">{data.tasksCompleted} tasks completed</p>
        </div>
        <div className="card">
          <p className="muted">Tasks posted</p>
          <p className="reward big">{data.posted.length}</p>
          <p className="muted">{data.posted.filter((p) => p.waitingForReview).length} waiting for your review</p>
        </div>
      </div>

      <div className="card">
        <h2>Tasks I posted</h2>
        {data.posted.length === 0 && (
          <p className="muted">
            None yet. <Link to="/post">Post a task</Link>.
          </p>
        )}
        <ul className="list">
          {data.posted.map((t) => (
            <li key={t.id} className="row line">
              <Link to={`/tasks/${t.id}`}>
                #{t.id} {t.title}
              </Link>
              <span>
                {t.waitingForReview && <b className="warn-text">review needed · </b>}
                {eth(t.rewardWei)} <StatusBadge status={t.status} />
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="card">
        <h2>Work I submitted</h2>
        {data.submissions.length === 0 && <p className="muted">You haven't submitted any work yet.</p>}
        <ul className="list">
          {data.submissions.map((s) => (
            <li key={s.txHash} className="row line">
              <Link to={`/tasks/${s.taskId}`}>
                #{s.taskId} {s.title}
              </Link>
              <span>
                {eth(s.rewardWei)} <span className={`badge badge-${s.result}`}>{s.result}</span>{" "}
                <a href={`${EXPLORER}/tx/${s.txHash}`} target="_blank" rel="noreferrer">
                  tx ↗
                </a>{" "}
                <span className="muted">{s.confirmed ? "final" : "pending"}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
