import type { Subtask } from "./types";

export const MAX_SUBTASKS = 100;
export const MAX_SUBTASK_TITLE = 300;

/** One more line for the checklist (not done yet). */
export function newSubtask(title: string, id: string = crypto.randomUUID()): Subtask {
  return { id, title: title.trim().slice(0, MAX_SUBTASK_TITLE), done: false };
}

/** What comes back from the server or an old record: only well-formed items, at most MAX_SUBTASKS, no repeated ids. */
export function cleanSubtasks(raw: unknown): Subtask[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Subtask[] = [];
  for (const x of raw) {
    if (out.length >= MAX_SUBTASKS) break;
    const o = x as Partial<Subtask> | null;
    if (!o || typeof o.id !== "string" || !o.id || o.id.length > 80 || seen.has(o.id)) continue;
    const title = typeof o.title === "string" ? o.title.trim().slice(0, MAX_SUBTASK_TITLE) : "";
    if (!title) continue;
    seen.add(o.id);
    out.push({ id: o.id, title, done: o.done === true });
  }
  return out;
}

/** "2/5" progress for the badge on a task; null when it has no checklist. */
export function subtaskProgress(subtasks: readonly Subtask[]): { done: number; total: number } | null {
  if (!subtasks.length) return null;
  return { done: subtasks.filter((s) => s.done).length, total: subtasks.length };
}

/** Moves the item `from` to the place `to` (indexes in the current list). */
export function moveSubtask(list: readonly Subtask[], from: number, to: number): Subtask[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
