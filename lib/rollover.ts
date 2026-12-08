import type { Task, Repeat } from "./types";

export interface Rollover {
  id: string;
  due_date: string;
  repeat?: Repeat;
}

/**
 * Open tasks whose day has passed move to today. Done, deleted and undated tasks stay.
 * A repeating task keeps its rule as it is and remembers the day it was really scheduled for (`repeat.anchor`, kept if it already has
 * one from an earlier carry-over), so when it is ticked off the next occurrence comes from the original rhythm (see `advanceRecurring`).
 */
export function rolloverUpdates(tasks: readonly Task[], today: string): Rollover[] {
  return tasks.flatMap((t) => {
    if (t.deleted || t.done || t.due_date === null || t.due_date >= today) return [];
    return [{ id: t.id, due_date: today, ...(t.repeat ? { repeat: { ...t.repeat, anchor: t.repeat.anchor ?? t.due_date } } : {}) }];
  });
}
