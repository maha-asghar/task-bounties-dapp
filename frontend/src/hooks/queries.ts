// Server state via TanStack Query: caching, background refetch, faster polling while something is still pending.
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { TaskStatus } from "../lib/types";

export const keys = {
  tasks: (status?: TaskStatus) => ["tasks", status ?? "all"] as const,
  task: (id: number) => ["task", id] as const,
  account: (address?: string) => ["account", address] as const,
  leaderboard: ["leaderboard"] as const,
  stats: ["stats"] as const,
};

export const useTasks = (status?: TaskStatus) =>
  useQuery({ queryKey: keys.tasks(status), queryFn: ({ signal }) => api.tasks(status, 1, signal), refetchInterval: 10_000 });

export const useTask = (id: number) =>
  useQuery({
    queryKey: keys.task(id),
    queryFn: ({ signal }) => api.task(id, signal),
    // Poll faster until everything about this task is final on-chain
    refetchInterval: (q) => {
      const t = q.state.data;
      const pending = t && (!t.confirmed || t.submissions.some((s) => !s.confirmed) || (t.payout && !t.payout.confirmed));
      return pending || t?.status === "submitted" ? 4_000 : 15_000;
    },
  });

export const useAccount = (address?: string) =>
  useQuery({ queryKey: keys.account(address), queryFn: ({ signal }) => api.account(address!, signal), enabled: !!address, refetchInterval: 10_000 });

export const useLeaderboard = () => useQuery({ queryKey: keys.leaderboard, queryFn: ({ signal }) => api.leaderboard(signal), refetchInterval: 30_000 });

export const useStats = () => useQuery({ queryKey: keys.stats, queryFn: ({ signal }) => api.stats(signal), refetchInterval: 15_000 });
