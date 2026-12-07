import type { Priority } from "./types";

/**
 * What a brand-new task starts with: yellow ("צהוב", a built-in, so it is always there) and the day it is added from.
 * `due` is the day the "+" that opened the sheet stands for: undefined = no such place (a plain "+"), so today;
 * a date = that day's column; null = on purpose no date (the undated column).
 */
export function newTaskDefaults(due: string | null | undefined, today: string): { priorities: Priority[]; due: string | null } {
  return { priorities: ["yellow"], due: due === undefined ? today : due };
}
