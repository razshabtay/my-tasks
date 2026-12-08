import { weekday } from "./dates";
import { followDueChange } from "./recurrence";
import type { Repeat, Task } from "./types";

/**
 * A repeating task that is carried to a new day takes the repetition with it: "the same date every month" follows the new date (see
 * `followDueChange`), and a week rule with chosen weekdays moves each of them by the same number of days ("every Sunday" carried to
 * Monday becomes "every Monday"). A rule without chosen weekdays already follows the due date by itself.
 */
export function followRollover(r: Repeat, oldDue: string, newDue: string): Repeat {
  const moved = followDueChange(r, oldDue, newDue);
  if (moved.unit === "week" && moved.weekdays?.length) {
    const delta = (weekday(newDue) - weekday(oldDue) + 7) % 7;
    if (delta) return { ...moved, weekdays: moved.weekdays.map((d) => (d + delta) % 7).sort((a, b) => a - b) };
  }
  return moved;
}

export interface Rollover {
  id: string;
  due_date: string;
  repeat?: Repeat;
}

/** Open tasks whose day has passed move to today (repeating ones with their repetition following). Done, deleted and undated tasks stay. */
export function rolloverUpdates(tasks: readonly Task[], today: string): Rollover[] {
  return tasks.flatMap((t) => {
    if (t.deleted || t.done || t.due_date === null || t.due_date >= today) return [];
    return [{ id: t.id, due_date: today, ...(t.repeat ? { repeat: followRollover(t.repeat, t.due_date, today) } : {}) }];
  });
}
