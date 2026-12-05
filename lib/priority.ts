import { compareDue } from "./dates";
import type { Priority, Task } from "./types";

export interface PriorityDef {
  key: Priority;
  /** short colour name */
  label: string;
  /** meaning */
  long: string;
  color: string;
  rank: number;
}

/** Order = sort order: red, yellow, green, blue, purple (זבנג וגמרנו), pink (כשבארץ יתעוררו), grey (none). */
export const PRIORITIES: PriorityDef[] = [
  { key: "red", label: "אדום", long: "עדיפות ראשונה", color: "#e5383b", rank: 0 },
  { key: "yellow", label: "צהוב", long: "עדיפות שנייה", color: "#f5b301", rank: 1 },
  { key: "green", label: "ירוק", long: "עדיפות שלישית", color: "#22a559", rank: 2 },
  { key: "blue", label: "כחול", long: "עדיפות רביעית", color: "#2f80ed", rank: 3 },
  { key: "purple", label: "סגול", long: "זבנג וגמרנו", color: "#9940de", rank: 4 },
  { key: "pink", label: "ורוד", long: "כשבארץ יתעוררו", color: "#ff7ba3", rank: 5 },
  { key: "none", label: "אפור", long: "בלי עדיפות", color: "#9ca3af", rank: 6 },
];

const BY_KEY: Record<string, PriorityDef> = Object.fromEntries(PRIORITIES.map((p) => [p.key, p]));

export function priorityDef(p: Priority | string): PriorityDef {
  return BY_KEY[p] ?? BY_KEY.none;
}

export function isPriority(x: unknown): x is Priority {
  return typeof x === "string" && x in BY_KEY;
}

/** Open tasks first; then by priority; then due date (undated last); then manual order / creation time. */
export function compareTasks(a: Task, b: Task): number {
  if (a.done !== b.done) return a.done ? 1 : -1;
  const pr = priorityDef(a.priority).rank - priorityDef(b.priority).rank;
  if (pr) return pr;
  const due = compareDue(a.due_date, b.due_date);
  if (due) return due;
  if (a.sort !== b.sort) return a.sort - b.sort;
  return a.created_at - b.created_at;
}
