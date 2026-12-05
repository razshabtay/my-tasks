import { addDays } from "./dates";
import { compareInDay, compareTasks } from "./priority";
import type { Task } from "./types";

export type RangeKey = "7" | "10" | "all";

export interface DayGroup {
  date: string;
  tasks: Task[];
}

export interface RangeView {
  overdue: Task[];
  days: DayGroup[];
  /** only populated for the "all" view */
  undated: Task[];
  done: Task[];
}

/** Last day (inclusive) shown by a range, or null for "all". 7 days = today + 6. */
export function rangeEnd(range: RangeKey, today: string): string | null {
  if (range === "all") return null;
  return addDays(today, Number(range) - 1);
}

/**
 * Splits a space's tasks for the 7 / 10 day / all views.
 * - 7/10: overdue (open, due before today) · one group per day with tasks · done tasks in range.
 * - all:  same grouping but with no end date, plus the undated tasks.
 */
export function buildRangeView(tasks: Task[], range: RangeKey, today: string): RangeView {
  const end = rangeEnd(range, today);
  const open = tasks.filter((t) => !t.deleted && !t.done).sort(compareTasks);
  const overdue = open.filter((t) => t.due_date !== null && t.due_date < today);
  const upcoming = open.filter((t) => t.due_date !== null && t.due_date >= today && (end === null || t.due_date <= end));
  const byDay = new Map<string, Task[]>();
  for (const t of upcoming) {
    const arr = byDay.get(t.due_date!) ?? [];
    arr.push(t);
    byDay.set(t.due_date!, arr);
  }
  const days = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, ts]) => ({ date, tasks: ts.sort(compareInDay) }));
  const undated = range === "all" ? open.filter((t) => t.due_date === null) : [];
  const done = tasks
    .filter((t) => !t.deleted && t.done && (range === "all" || (t.due_date !== null && t.due_date <= (end ?? t.due_date))))
    .sort((a, b) => (b.done_at ?? 0) - (a.done_at ?? 0));
  return { overdue, days, undated, done };
}

/** The flat "all tasks" list: open tasks by priority, then due date; done tasks last. */
export function flatSorted(tasks: Task[]): Task[] {
  return tasks.filter((t) => !t.deleted).sort(compareTasks);
}
