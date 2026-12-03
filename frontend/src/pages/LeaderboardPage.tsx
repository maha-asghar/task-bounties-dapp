import { short } from "../components/ConnectButton";
import { useLeaderboard } from "../hooks/queries";
import { eth } from "../lib/format";
import type { LeaderRow } from "../lib/types";

function Board({ title, rows, verb }: { title: string; rows: LeaderRow[]; verb: string }) {
  return (
    <div className="card">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="muted">Nobody yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Address</th>
              <th>Tasks</th>
              <th>{verb}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.address}>
                <td>{i + 1}</td>
                <td>{short(r.address)}</td>
                <td>{r.tasks}</td>
                <td>{eth(r.totalWei)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function LeaderboardPage() {
  const { data, isPending, error } = useLeaderboard();
  if (isPending) return <p className="muted">Loading…</p>;
  if (error || !data) return <p className="error">{error?.message}</p>;
  return (
    <section>
      <h1>Leaderboard</h1>
      <div className="cards">
        <Board title="Top workers" rows={data.workers} verb="Earned" />
        <Board title="Top posters" rows={data.posters} verb="Paid out" />
      </div>
    </section>
  );
}
