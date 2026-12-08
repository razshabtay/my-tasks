import { DAY_LONG, DAY_SHORT, addDays, daysInMonth, diffDays, formatShort, parseDate, weekday } from "./dates";
import type { Repeat } from "./types";

const MAX_INTERVAL = 365;

/** Cleans untrusted input (UI / agent / DB) into a valid Repeat, or null. */
export function normalizeRepeat(x: unknown): Repeat | null {
  if (!x || typeof x !== "object") return null;
  const r = x as Partial<Repeat>;
  if (r.unit !== "day" && r.unit !== "week" && r.unit !== "month" && r.unit !== "year") return null;
  const interval = Math.min(MAX_INTERVAL, Math.max(1, Math.floor(Number(r.interval) || 1)));
  const out: Repeat = { unit: r.unit, interval };
  if (r.unit === "week" && Array.isArray(r.weekdays)) {
    const w = [...new Set(r.weekdays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
    if (w.length) out.weekdays = w;
  }
  if (r.unit === "month") {
    const mode = r.monthMode === "nth" || r.monthMode === "last" ? r.monthMode : "date";
    out.monthMode = mode;
    if (mode === "date") {
      const d = Math.floor(Number(r.dayOfMonth));
      if (d >= 1 && d <= 31) out.dayOfMonth = d;
    }
    if (mode === "nth") {
      const nth = Math.floor(Number(r.nth));
      out.nth = nth === -1 || (nth >= 1 && nth <= 4) ? nth : 1;
      const wd = Math.floor(Number(r.nthWeekday));
      out.nthWeekday = wd >= 0 && wd <= 6 ? wd : 0;
    }
  }
  if (typeof r.anchor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.anchor)) out.anchor = r.anchor;
  const e = r.end;
  if (e && typeof e === "object") {
    if (e.type === "date" && typeof e.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.date)) {
      out.end = { type: "date", date: e.date };
    } else if (e.type === "count") {
      const c = Math.floor(Number(e.count));
      if (c >= 1) out.end = { type: "count", count: Math.min(c, 1000) };
    }
  }
  return out;
}

function weekStart(s: string): string {
  return addDays(s, -weekday(s));
}

/**
 * Is `d` an occurrence of rule `r` whose schedule is anchored at `anchor` (the task's due date)?
 * Occurrences are always on or after the anchor.
 */
export function occursOn(r: Repeat, anchor: string, d: string): boolean {
  if (d < anchor) return false;
  const n = Math.max(1, Math.floor(r.interval || 1));
  switch (r.unit) {
    case "day":
      return diffDays(d, anchor) % n === 0;
    case "week": {
      const weeks = Math.floor(diffDays(weekStart(d), weekStart(anchor)) / 7);
      if (weeks % n !== 0) return false;
      const days = r.weekdays && r.weekdays.length ? r.weekdays : [weekday(anchor)];
      return days.includes(weekday(d));
    }
    case "month": {
      const a = parseDate(anchor);
      const c = parseDate(d);
      const months = c.y * 12 + c.m - (a.y * 12 + a.m);
      if (months % n !== 0) return false;
      const dim = daysInMonth(c.y, c.m);
      if (r.monthMode === "last") return c.d === dim;
      if (r.monthMode === "nth") {
        if (weekday(d) !== (r.nthWeekday ?? 0)) return false;
        const nth = r.nth ?? 1;
        return nth === -1 ? c.d + 7 > dim : Math.ceil(c.d / 7) === nth;
      }
      return c.d === Math.min(r.dayOfMonth ?? a.d, dim);
    }
    case "year": {
      const a = parseDate(anchor);
      const c = parseDate(d);
      if ((c.y - a.y) % n !== 0 || c.m !== a.m) return false;
      return c.d === Math.min(a.d, daysInMonth(c.y, c.m));
    }
  }
}

/** First occurrence strictly after `after`, or null if the series has ended / none found. */
export function nextOccurrence(r: Repeat, anchor: string, after: string): string | null {
  const n = Math.max(1, Math.floor(r.interval || 1));
  const perUnit = r.unit === "day" ? 1 : r.unit === "week" ? 7 : r.unit === "month" ? 31 : 366;
  const limit = perUnit * n + 400;
  let d = addDays(after < anchor ? addDays(anchor, -1) : after, 1);
  for (let i = 0; i < limit; i++, d = addDays(d, 1)) {
    if (occursOn(r, anchor, d)) {
      if (r.end?.type === "date" && d > r.end.date) return null;
      return d;
    }
  }
  return null;
}

/** The rule without the carried-over marker (the task is on a real occurrence again). */
export function withoutAnchor(r: Repeat): Repeat {
  if (r.anchor === undefined) return r;
  const { anchor, ...rest } = r;
  void anchor;
  return rest;
}

export type Advance =
  | { finished: false; due_date: string; repeat_count: number; repeat: Repeat }
  | { finished: true; repeat_count: number };

/**
 * Called when a recurring task is checked off. The task does not stay "done": its due date jumps to the
 * next occurrence — the first one after both the current due date and today. When the series is over the
 * task is finished normally.
 */
export function advanceRecurring(
  dueDate: string | null,
  repeat: Repeat,
  repeatCount: number,
  today: string,
): Advance {
  const anchor = repeat.anchor ?? dueDate ?? today; // a carried-over task keeps the rhythm of its original day
  const after = dueDate && dueDate > today ? dueDate : today;
  const count = repeatCount + 1;
  if (repeat.end?.type === "count" && count >= repeat.end.count) return { finished: true, repeat_count: count };
  const next = nextOccurrence(repeat, anchor, after);
  if (!next) return { finished: true, repeat_count: count };
  return { finished: false, due_date: next, repeat_count: count, repeat: withoutAnchor(repeat) };
}

const NTH_WORD: Record<number, string> = { 1: "הראשון", 2: "השני", 3: "השלישי", 4: "הרביעי", [-1]: "האחרון" };

/** Hebrew description of a rule, e.g. "כל שבוע בימים א׳, ג׳". */
export function describeRepeat(r: Repeat, dueOrAnchor?: string | null, today?: string): string {
  const anchor = r.anchor ?? dueOrAnchor;
  const n = r.interval || 1;
  let s: string;
  switch (r.unit) {
    case "day":
      s = n === 1 ? "כל יום" : `כל ${n} ימים`;
      break;
    case "week": {
      const days = r.weekdays && r.weekdays.length ? r.weekdays : anchor ? [weekday(anchor)] : [];
      const dayTxt = days.length ? ` ב${days.length === 1 ? "יום " : "ימים "}${days.map((d) => DAY_SHORT[d]).join(", ")}` : "";
      const isWorkdays = days.length === 5 && [0, 1, 2, 3, 4].every((d) => days.includes(d));
      if (n === 1 && isWorkdays) s = "בכל יום עבודה (א׳–ה׳)";
      else s = (n === 1 ? "כל שבוע" : `כל ${n} שבועות`) + dayTxt;
      break;
    }
    case "month": {
      const base = n === 1 ? "כל חודש" : `כל ${n} חודשים`;
      if (r.monthMode === "last") s = `${base} ביום האחרון בחודש`;
      else if (r.monthMode === "nth") s = `${base} ביום ${DAY_LONG[r.nthWeekday ?? 0]} ${NTH_WORD[r.nth ?? 1]}`;
      else {
        const day = r.dayOfMonth ?? (anchor ? parseDate(anchor).d : null);
        s = day ? `${base} בתאריך ${day}` : base;
      }
      break;
    }
    case "year":
      s = n === 1 ? "כל שנה" : `כל ${n} שנים`;
      break;
  }
  if (r.end?.type === "date") s += ` · עד ${formatShort(r.end.date, today)}`;
  if (r.end?.type === "count") s += ` · ${r.end.count} פעמים`;
  return s;
}

/**
 * When a repeating task's date moves, a monthly "same date" rule follows it
 * (unless the user customised the day), so the next occurrence does not snap back.
 */
export function followDueChange(r: Repeat, oldDue: string | null, newDue: string): Repeat {
  if (r.unit === "month" && (r.monthMode ?? "date") === "date" && oldDue) {
    const old = parseDate(oldDue);
    if ((r.dayOfMonth ?? old.d) === old.d) return { ...r, dayOfMonth: parseDate(newDue).d };
  }
  return r;
}
