import type { Priority } from "./types";

/** The priority every new task starts with: yellow ("צהוב"), a built-in, so it is always there. */
export const NEW_TASK_PRIORITY: Priority = "yellow";

/**
 * What a brand-new task starts with: yellow and the day it is added from.
 * `due` is the day the "+" that opened the sheet stands for: undefined = no such place (a plain "+"), so today;
 * a date = that day's column; null = on purpose no date (the undated column).
 */
export function newTaskDefaults(due: string | null | undefined, today: string): { priorities: Priority[]; due: string | null } {
  return { priorities: [NEW_TASK_PRIORITY], due: due === undefined ? today : due };
}

/**
 * The priorities of a task added from the quick row: the one picked by hand there, if it still exists (a custom priority can be
 * deleted meanwhile), otherwise the new-task default. Always a fresh list.
 */
export function quickPriorities(chosen: string | null | undefined, exists: (id: string) => boolean): Priority[] {
  return [chosen && exists(chosen) ? chosen : NEW_TASK_PRIORITY];
}
