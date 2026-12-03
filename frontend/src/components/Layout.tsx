import { NavLink, Outlet } from "react-router";
import { useStats } from "../hooks/queries";
import { eth } from "../lib/format";
import { useWallet } from "../wallet/WalletProvider";
import { ConnectButton } from "./ConnectButton";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function Layout() {
  const { account, error } = useWallet();
  const { data: stats } = useStats();
  return (
    <div className="app">
      <header>
        <NavLink to="/" className="brand">
          ✅ Task Bounties
        </NavLink>
        <nav>
          <NavLink to="/" end>
            Tasks
          </NavLink>
          <NavLink to="/leaderboard">Leaderboard</NavLink>
          {account && <NavLink to="/post">Post a task</NavLink>}
          {account && <NavLink to="/me">My dashboard</NavLink>}
        </nav>
        <ConnectButton />
      </header>
      {error && <p className="error banner">{error}</p>}
      <main>
        <Outlet />
      </main>
      <footer className="muted">
        {stats
          ? `${plural(stats.tasks, "task")} · ${stats.openTasks} open · ${stats.completedTasks} completed · ${eth(stats.totalPaidWei)} paid out · ${plural(stats.uniqueWorkers, "worker")} · indexed to block ${stats.sync.lastConfirmedBlock}${stats.sync.lagBlocks !== null ? ` (${stats.sync.lagBlocks} behind head)` : ""}`
          : "connecting to backend…"}
      </footer>
    </div>
  );
}
