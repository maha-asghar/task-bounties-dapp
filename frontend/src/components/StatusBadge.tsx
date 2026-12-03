import type { TaskStatus } from "../lib/types";

export function StatusBadge({ status }: { status: TaskStatus }) {
  return <span className={`badge badge-${status}`}>{status}</span>;
}
