import { compareDue } from "./dates";
import type { Task } from "./types";

/**
 * A task can carry any number of priorities. They are user-editable definitions
 * (built-ins below + ones the user makes), kept in the synced setting `priorities`.
 *
 * Where a task sorts is decided by ONE of its priorities (`effective`):
 *   1. purple ("זבנג וגמרנו") if it has it: always first, whatever else the task carries;
 *   2. else pink ("כשבארץ יתעוררו") if it has it: beats the other colours, so red+pink sorts as pink;
 *   3. else the one that stands highest in the list (red, yellow, green, blue, then the user's own).
 * No priority at all sorts last.
 */
export interface PriorityDef {
  id: string;
  name: string;
  /** what it means, for tooltips and the agent */
  long: string;
  color: string;
  builtin: boolean;
}

export const TOP_PRIORITY = "purple";
export const LAST_PRIORITY = "pink";
export const NO_PRIORITY_COLOR = "#9ca3af";

/** Default order = the sort order: purple, then the traffic light, then pink. */
export const BUILTIN_PRIORITIES: PriorityDef[] = [
  { id: "purple", name: "זבנג וגמרנו", long: "זבנג וגמרנו (תמיד ראשון)", color: "#9940de", builtin: true },
  { id: "red", name: "אדום", long: "עדיפות ראשונה", color: "#e5383b", builtin: true },
  { id: "yellow", name: "צהוב", long: "עדיפות שנייה", color: "#f5b301", builtin: true },
  { id: "green", name: "ירוק", long: "עדיפות שלישית", color: "#22a559", builtin: true },
  { id: "blue", name: "כחול", long: "עדיפות רביעית", color: "#2f80ed", builtin: true },
  { id: "pink", name: "כשבארץ יתעוררו", long: "כשבארץ יתעוררו (אחרי הרמזור)", color: "#ff7ba3", builtin: true },
];

export const DEFAULT_PRIORITIES = BUILTIN_PRIORITIES;

/** Shape stored in settings['priorities']: the full ordered list; only custom ones carry a name and colour. */
export interface SavedPriority {
  id: string;
  name?: string;
  color?: string;
}

const ID_MAX = 40;
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Merges the saved list with the built-ins (which are always there). Saved order wins; purple always leads. */
export function resolvePriorities(saved: unknown): PriorityDef[] {
  const builtin = new Map(BUILTIN_PRIORITIES.map((d) => [d.id, d]));
  const out: PriorityDef[] = [];
  const seen = new Set<string>();
  if (Array.isArray(saved)) {
    for (const e of saved as Partial<SavedPriority>[]) {
      const id = typeof e?.id === "string" ? e.id.trim().slice(0, ID_MAX) : "";
      if (!id || seen.has(id)) continue;
      const b = builtin.get(id);
      if (b) {
        out.push(b);
        seen.add(id);
        continue;
      }
      const name = typeof e.name === "string" ? e.name.trim().slice(0, 40) : "";
      if (!name || typeof e.color !== "string" || !HEX.test(e.color)) continue;
      out.push({ id, name, long: name, color: e.color, builtin: false });
      seen.add(id);
    }
  }
  // a built-in that is missing from the saved list goes back after the last of the built-ins that precede it by default
  BUILTIN_PRIORITIES.forEach((b, i) => {
    if (seen.has(b.id)) return;
    let at = 0;
    for (let j = 0; j < i; j++) {
      const k = out.findIndex((d) => d.id === BUILTIN_PRIORITIES[j].id);
      if (k >= 0) at = Math.max(at, k + 1);
    }
    out.splice(at, 0, b);
    seen.add(b.id);
  });
  const top = out.findIndex((d) => d.id === TOP_PRIORITY);
  if (top > 0) out.unshift(...out.splice(top, 1));
  return out;
}

/** The list to store: ids, plus name and colour for the custom ones. */
export function toSaved(defs: PriorityDef[]): SavedPriority[] {
  return defs.map((d) => (d.builtin ? { id: d.id } : { id: d.id, name: d.name, color: d.color }));
}

/** A fresh id for a user-made priority. */
export function newPriorityId(): string {
  return `p_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
}

/**
 * Cleans a task's priority list: unique ids, max 30. A record from an older app version only has the single
 * `priority` string: use it when the list is missing ("none" = no priority).
 */
export function normalizePriorities(raw: unknown, legacy?: unknown): string[] {
  const source: unknown[] = Array.isArray(raw)
    ? raw
    : typeof legacy === "string" && legacy && legacy !== "none"
      ? [legacy]
      : [];
  const out: string[] = [];
  for (const x of source) {
    if (typeof x !== "string") continue;
    const id = x.trim().slice(0, ID_MAX);
    if (id && id !== "none" && !out.includes(id)) out.push(id);
    if (out.length >= 30) break;
  }
  return out;
}

/** Finds a priority by id or by name ("red", "אדום", "כשבארץ יתעוררו"). null when nothing matches. */
export function findPriority(ref: unknown, defs: PriorityDef[]): PriorityDef | null {
  if (typeof ref !== "string") return null;
  const r = ref.trim();
  if (!r) return null;
  const lower = r.toLowerCase();
  return (
    defs.find((d) => d.id === r || d.id === lower) ??
    defs.find((d) => d.name === r) ??
    defs.find((d) => d.name.includes(r) || (r.length > 2 && r.includes(d.name))) ??
    null
  );
}

/** Hand-placed order inside a day column: `sort = MANUAL_BASE + position`. Smaller values mean "never placed by hand". */
export const MANUAL_BASE = 1_000_000;

export function isManual(t: Pick<Task, "sort">): boolean {
  return t.sort >= MANUAL_BASE;
}

export interface PriorityOrder {
  defs: PriorityDef[];
  byId: Map<string, PriorityDef>;
  /** the priority that decides the task's place (and colour), or null = none */
  effective(priorities: readonly string[]): PriorityDef | null;
  /** smaller = earlier. purple = -1, then list position, no priority = list length */
  rank(t: { priorities: readonly string[] }): number;
  /** open tasks first, then priority, due date (undated last), manual position, creation time */
  compareTasks(a: Task, b: Task): number;
  /**
   * One day column. Tasks the user placed by hand keep their order; the others are slotted in by priority
   * (each goes before the first hand-placed task that ranks worse than it).
   */
  orderDay(tasks: Task[]): Task[];
}

export function makePriorityOrder(defs: PriorityDef[] = DEFAULT_PRIORITIES): PriorityOrder {
  const byId = new Map(defs.map((d) => [d.id, d]));
  const index = new Map(defs.map((d, i) => [d.id, i]));
  const none = defs.length;

  const effective = (priorities: readonly string[]): PriorityDef | null => {
    let best: PriorityDef | null = null;
    let hasTop = false;
    let hasLast = false;
    for (const id of priorities) {
      const d = byId.get(id);
      if (!d) continue;
      if (id === TOP_PRIORITY) hasTop = true;
      if (id === LAST_PRIORITY) hasLast = true;
      if (!best || index.get(id)! < index.get(best.id)!) best = d;
    }
    if (hasTop) return byId.get(TOP_PRIORITY)!;
    if (hasLast) return byId.get(LAST_PRIORITY)!;
    return best;
  };

  const rank = (t: { priorities: readonly string[] }): number => {
    const d = effective(t.priorities ?? []);
    if (!d) return none;
    return d.id === TOP_PRIORITY ? -1 : index.get(d.id)!;
  };

  const compareTasks = (a: Task, b: Task): number => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    const pr = rank(a) - rank(b);
    if (pr) return pr;
    const due = compareDue(a.due_date, b.due_date);
    if (due) return due;
    if (a.sort !== b.sort) return a.sort - b.sort;
    return a.created_at - b.created_at;
  };

  const orderDay = (tasks: Task[]): Task[] => {
    const placed = tasks.filter(isManual).sort((a, b) => a.sort - b.sort || a.created_at - b.created_at);
    const auto = tasks.filter((t) => !isManual(t)).sort(compareTasks);
    if (!placed.length) return auto;
    const out = [...placed];
    for (const t of auto) {
      const r = rank(t);
      const at = out.findIndex((m) => rank(m) > r);
      if (at < 0) out.push(t);
      else out.splice(at, 0, t);
    }
    return out;
  };

  return { defs, byId, effective, rank, compareTasks, orderDay };
}

const DEFAULT_ORDER = makePriorityOrder(DEFAULT_PRIORITIES);

/** What the older single `priority` column gets: the built-in that decides the task's place, else "none". */
export function legacyPriority(priorities: readonly string[]): string {
  return DEFAULT_ORDER.effective(priorities)?.id ?? "none";
}
