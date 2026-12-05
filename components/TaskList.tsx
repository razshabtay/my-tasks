"use client";

import { useMemo } from "react";
import { usePriorities } from "@/lib/store";
import type { Task } from "@/lib/types";
import { TaskRow } from "./TaskRow";

/** A flat list: open tasks by priority then date, done tasks last. */
export function TaskList({ tasks, showSpace = false, empty }: { tasks: Task[]; showSpace?: boolean; empty: string }) {
  const order = usePriorities();
  const sorted = useMemo(() => tasks.filter((t) => !t.deleted).sort(order.compareTasks), [tasks, order]);
  if (!sorted.length) {
    return <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">{empty}</div>;
  }
  return (
    <div className="max-w-3xl space-y-2">
      {sorted.map((t) => (
        <TaskRow key={t.id} task={t} showSpace={showSpace} />
      ))}
    </div>
  );
}
