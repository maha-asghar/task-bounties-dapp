import { useState } from "react";
import { Link } from "react-router";
import { short } from "../components/ConnectButton";
import { StatusBadge } from "../components/StatusBadge";
import { useTasks } from "../hooks/queries";
import { eth, relative } from "../lib/format";
import type { TaskStatus } from "../lib/types";

const FILTERS: (TaskStatus | undefined)[] = [undefined, "open", "submitted", "completed", "expired", "cancelled"];

export function TasksPage() {
  const [status, setStatus] = useState<TaskStatus>();
  const { data, isPending, error } = useTasks(status);

  return (
    <section>
      <div className="row">
        <h1>Task bounties</h1>
        <div className="filters">
          {FILTERS.map((f) => (
            <button key={f ?? "all"} className={f === status ? "chip active" : "chip"} onClick={() => setStatus(f)}>
              {f ?? "all"}
            </button>
          ))}
        </div>
      </div>
      {isPending && <p className="muted">Loading…</p>}
      {error && <p className="error">{error.message}</p>}
      {data?.items.length === 0 && (
        <p className="muted">
          No tasks here yet. <Link to="/post">Post the first one</Link>.
        </p>
      )}
      <div className="cards">
        {data?.items.map((t) => (
          <Link key={t.id} to={`/tasks/${t.id}`} className="card task-card">
            <div className="row">
              <h3>
                #{t.id} {t.title}
              </h3>
              <StatusBadge status={t.status} />
            </div>
            <p className="reward">{eth(t.rewardWei)}</p>
            <p className="muted">
              by {short(t.poster)} · {t.submissionCount} submission{t.submissionCount === 1 ? "" : "s"}
              {!t.confirmed && " · ⏳ pending"}
            </p>
            <p className="muted">deadline {relative(t.deadline)}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
