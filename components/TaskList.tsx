"use client";

import { useMemo } from "react";
import { staggerDelay } from "@/lib/motion";
import { usePriorities } from "@/lib/store";
import type { Task } from "@/lib/types";
import { TaskRow } from "./TaskRow";

/** A flat list: open tasks by priority then date, done tasks last. */
export function TaskList({ tasks, showSpace = false, empty }: { tasks: Task[]; showSpace?: boolean; empty: string }) {
  const order = usePriorities();
  const sorted = useMemo(() => tasks.filter((t) => !t.deleted).sort(order.compareTasks), [tasks, order]);
  if (!sorted.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
        <div className="fx-bob mb-2 text-3xl" aria-hidden>
          🌱
        </div>
        <div>{empty}</div>
      </div>
    );
  }
  return (
    <div className="max-w-3xl space-y-2">
      {sorted.map((t, i) => (
        // data-slot: the place a deleted task's card closes up (see collapseCard); the rows arrive one after another
        <div key={t.id} data-slot className="fx-card-in" style={{ animationDelay: `${staggerDelay(i)}ms` }}>
          <TaskRow task={t} showSpace={showSpace} />
        </div>
      ))}
    </div>
  );
}
