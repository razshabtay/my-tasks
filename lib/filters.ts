import { addDays } from "./dates";
import type { Task } from "./types";

/** "no priority" as a value in `TaskFilters.priorities` (every other value is a priority id). */
export const NO_PRIORITY = "none";

export type DatePreset = "overdue" | "today" | "tomorrow" | "week" | "ten" | "undated" | "later";
export type StatusFilter = "any" | "open" | "doing" | "todo" | "done";

export interface TaskFilters {
  /** priority ids (and NO_PRIORITY); empty = no priority filter */
  priorities: string[];
  /** "any": the task has at least one of them · "all": it has every one of them */
  priorityMode: "any" | "all";
  /** space ids; empty = all spaces */
  spaces: string[];
  /** date presets; a task passes if it fits ANY of them (or the custom range); empty = any date */
  dates: DatePreset[];
  /** custom due-date range, inclusive; either end may be empty */
  from: string | null;
  to: string | null;
  status: StatusFilter;
  repeat: "any" | "yes" | "no";
  hasNote: boolean;
  hasPhotos: boolean;
  /** labels; the task needs at least one */
  labels: string[];
  text: string;
}

export function emptyFilters(): TaskFilters {
  return {
    priorities: [],
    priorityMode: "any",
    spaces: [],
    dates: [],
    from: null,
    to: null,
    status: "any",
    repeat: "any",
    hasNote: false,
    hasPhotos: false,
    labels: [],
    text: "",
  };
}

export const DATE_PRESETS: DatePreset[] = ["overdue", "today", "tomorrow", "week", "ten", "undated", "later"];
export const DATE_LABEL: Record<DatePreset, string> = {
  overdue: "באיחור",
  today: "היום",
  tomorrow: "מחר",
  week: "7 ימים",
  ten: "10 ימים",
  undated: "ללא תאריך",
  later: "אחרי 10 ימים",
};
export const STATUS_LABEL: Record<StatusFilter, string> = {
  any: "הכול",
  open: "פתוחות",
  doing: "בביצוע",
  todo: "טרם התחיל",
  done: "בוצעו",
};

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const strings = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 80))].slice(0, max) : [];

/** Whatever was stored (localStorage, a saved filter, an old version) -> a valid filter. */
export function normalizeFilters(raw: unknown): TaskFilters {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const base = emptyFilters();
  return {
    priorities: strings(o.priorities, 60),
    priorityMode: o.priorityMode === "all" ? "all" : "any",
    spaces: strings(o.spaces, 100),
    dates: strings(o.dates, 10).filter((d): d is DatePreset => (DATE_PRESETS as string[]).includes(d)),
    from: isDate(o.from) ? o.from : base.from,
    to: isDate(o.to) ? o.to : base.to,
    status: typeof o.status === "string" && o.status in STATUS_LABEL ? (o.status as StatusFilter) : base.status,
    repeat: o.repeat === "yes" || o.repeat === "no" ? o.repeat : "any",
    hasNote: o.hasNote === true,
    hasPhotos: o.hasPhotos === true,
    labels: strings(o.labels, 60),
    text: typeof o.text === "string" ? o.text.slice(0, 200) : "",
  };
}

/** How many separate conditions are switched on (for the badge on the filter button). */
export function countActive(f: TaskFilters): number {
  return [
    f.priorities.length > 0,
    f.spaces.length > 0,
    f.dates.length > 0 || !!f.from || !!f.to,
    f.status !== "any",
    f.repeat !== "any",
    f.hasNote,
    f.hasPhotos,
    f.labels.length > 0,
    f.text.trim() !== "",
  ].filter(Boolean).length;
}

export interface FilterCtx {
  today: string;
  /** ids of tasks that have at least one photo */
  photoTaskIds: ReadonlySet<string>;
}

function matchesDate(due: string | null, f: TaskFilters, today: string): boolean {
  const custom = !!f.from || !!f.to;
  if (!f.dates.length && !custom) return true;
  if (custom && due && (!f.from || due >= f.from) && (!f.to || due <= f.to)) return true;
  return f.dates.some((p) => {
    switch (p) {
      case "undated":
        return due === null;
      case "overdue":
        return due !== null && due < today;
      case "today":
        return due === today;
      case "tomorrow":
        return due === addDays(today, 1);
      case "week":
        return due !== null && due >= today && due <= addDays(today, 6);
      case "ten":
        return due !== null && due >= today && due <= addDays(today, 9);
      case "later":
        return due !== null && due > addDays(today, 9);
    }
  });
}

function matchesPriorities(t: Task, f: TaskFilters): boolean {
  if (!f.priorities.length) return true;
  const wantsNone = f.priorities.includes(NO_PRIORITY);
  const need = f.priorities.filter((p) => p !== NO_PRIORITY);
  if (f.priorityMode === "all") {
    if (wantsNone) return need.length === 0 && t.priorities.length === 0;
    return need.every((p) => t.priorities.includes(p));
  }
  if (wantsNone && t.priorities.length === 0) return true;
  return need.some((p) => t.priorities.includes(p));
}

export function matchesFilters(t: Task, f: TaskFilters, ctx: FilterCtx): boolean {
  if (f.spaces.length && !f.spaces.includes(t.space_id)) return false;
  if (!matchesPriorities(t, f)) return false;
  if (!matchesDate(t.due_date, f, ctx.today)) return false;
  switch (f.status) {
    case "open":
      if (t.done) return false;
      break;
    case "doing":
      if (t.done || t.status !== "doing") return false;
      break;
    case "todo":
      if (t.done || t.status !== "todo") return false;
      break;
    case "done":
      if (!t.done) return false;
      break;
  }
  if (f.repeat === "yes" && !t.repeat) return false;
  if (f.repeat === "no" && t.repeat) return false;
  if (f.hasNote && !t.note.trim()) return false;
  if (f.hasPhotos && !ctx.photoTaskIds.has(t.id)) return false;
  if (f.labels.length && !f.labels.some((l) => t.labels.includes(l))) return false;
  const q = f.text.trim().toLowerCase();
  if (q && !`${t.title}\n${t.note}\n${t.labels.join(" ")}`.toLowerCase().includes(q)) return false;
  return true;
}

export function applyFilters(tasks: Task[], f: TaskFilters, ctx: FilterCtx): Task[] {
  return countActive(f) === 0 ? tasks : tasks.filter((t) => matchesFilters(t, f, ctx));
}

/** Every label in use, most used first. */
export function labelsOf(tasks: Task[]): string[] {
  const n = new Map<string, number>();
  for (const t of tasks) if (!t.deleted) for (const l of t.labels) n.set(l, (n.get(l) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "he")).map(([l]) => l);
}

export interface FilterChip {
  key: string;
  label: string;
  /** the filters with just this condition switched off */
  clear: (f: TaskFilters) => TaskFilters;
}

/** One readable chip per active condition. `names` turns ids into names. */
export function describeFilters(
  f: TaskFilters,
  names: { priority: (id: string) => string; space: (id: string) => string },
): FilterChip[] {
  const chips: FilterChip[] = [];
  if (f.priorities.length) {
    const list = f.priorities.map((p) => (p === NO_PRIORITY ? "בלי עדיפות" : names.priority(p)));
    chips.push({
      key: "priorities",
      label: `עדיפות: ${list.join(f.priorityMode === "all" ? " וגם " : ", ")}`,
      clear: (x) => ({ ...x, priorities: [] }),
    });
  }
  if (f.spaces.length) {
    chips.push({ key: "spaces", label: `מרחב: ${f.spaces.map(names.space).join(", ")}`, clear: (x) => ({ ...x, spaces: [] }) });
  }
  if (f.dates.length || f.from || f.to) {
    const parts = f.dates.map((d) => DATE_LABEL[d]);
    if (f.from || f.to) parts.push(`${f.from ?? "…"} עד ${f.to ?? "…"}`);
    chips.push({ key: "dates", label: `תאריך: ${parts.join(", ")}`, clear: (x) => ({ ...x, dates: [], from: null, to: null }) });
  }
  if (f.status !== "any") chips.push({ key: "status", label: STATUS_LABEL[f.status], clear: (x) => ({ ...x, status: "any" }) });
  if (f.repeat !== "any") {
    chips.push({ key: "repeat", label: f.repeat === "yes" ? "חוזרות" : "לא חוזרות", clear: (x) => ({ ...x, repeat: "any" }) });
  }
  if (f.hasNote) chips.push({ key: "note", label: "עם הערה", clear: (x) => ({ ...x, hasNote: false }) });
  if (f.hasPhotos) chips.push({ key: "photos", label: "עם תמונה", clear: (x) => ({ ...x, hasPhotos: false }) });
  if (f.labels.length) chips.push({ key: "labels", label: `תגית: ${f.labels.map((l) => `#${l}`).join(", ")}`, clear: (x) => ({ ...x, labels: [] }) });
  if (f.text.trim()) chips.push({ key: "text", label: `״${f.text.trim()}״`, clear: (x) => ({ ...x, text: "" }) });
  return chips;
}
