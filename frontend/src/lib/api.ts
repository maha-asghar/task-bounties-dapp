// Typed client for the Express backend. The frontend never reads the chain for data - the backend is the read layer.
import { API_URL } from "../config";
import type { Account, Leaderboard, Page, Stats, TaskDetail, TaskStatus, TaskSummary } from "./types";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { signal, headers: { accept: "application/json" } });
  } catch {
    throw new ApiError(0, "Cannot reach the backend. Is it running?");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  tasks: (status?: TaskStatus, page = 1, signal?: AbortSignal) =>
    get<Page<TaskSummary>>(`/api/tasks?page=${page}${status ? `&status=${status}` : ""}`, signal),
  task: (id: number, signal?: AbortSignal) => get<TaskDetail>(`/api/tasks/${id}`, signal),
  account: (address: string, signal?: AbortSignal) => get<Account>(`/api/accounts/${address}`, signal),
  leaderboard: (signal?: AbortSignal) => get<Leaderboard>("/api/leaderboard", signal),
  stats: (signal?: AbortSignal) => get<Stats>("/api/stats", signal),
};
