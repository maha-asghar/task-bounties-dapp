// Types of the backend API responses (keep in sync with backend/src/api).
export type TaskStatus = "open" | "submitted" | "completed" | "cancelled" | "expired";
export type SubmissionResult = "pending" | "approved" | "rejected";

export interface Page<T> {
  page: number;
  pageSize: number;
  total: number;
  items: T[];
}

export interface TaskSummary {
  id: number;
  title: string;
  poster: string;
  rewardWei: string;
  deadline: string;
  postedAt: string;
  status: TaskStatus;
  submissionCount: number;
  confirmed: boolean;
}

export interface SubmissionItem {
  worker: string;
  proof: string;
  txHash: string;
  blockNumber: number;
  submittedAt: string;
  result: SubmissionResult;
  confirmed: boolean;
}

export interface TaskDetail {
  id: number;
  title: string;
  description: string;
  poster: string;
  rewardWei: string;
  deadline: string;
  postedAt: string;
  status: TaskStatus;
  postedTx: string;
  confirmed: boolean;
  currentWorker: string | null;
  payout: { worker: string; amountWei: string; txHash: string; paidAt: string; confirmed: boolean } | null;
  cancelled: { txHash: string; confirmed: boolean } | null;
  submissions: SubmissionItem[];
}

export interface Account {
  address: string;
  earnedWei: string;
  tasksCompleted: number;
  posted: { id: number; title: string; rewardWei: string; deadline: string; status: TaskStatus; waitingForReview: boolean }[];
  submissions: {
    taskId: number;
    title: string;
    rewardWei: string;
    proof: string;
    txHash: string;
    submittedAt: string;
    result: SubmissionResult;
    confirmed: boolean;
  }[];
}

export interface LeaderRow {
  address: string;
  tasks: number;
  totalWei: string;
}

export interface Leaderboard {
  workers: LeaderRow[];
  posters: LeaderRow[];
}

export interface Stats {
  tasks: number;
  openTasks: number;
  completedTasks: number;
  totalPaidWei: string;
  uniqueWorkers: number;
  sync: { lastConfirmedBlock: number; chainHead: number | null; lagBlocks: number | null; webhookEnabled: boolean };
}
