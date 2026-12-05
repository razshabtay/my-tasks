/** All dates are plain 'YYYY-MM-DD' strings, so there are no timezone surprises. */

const pad = (n: number) => String(n).padStart(2, "0");

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Today's date in the device's local timezone. */
export function todayStr(now: Date = new Date()): string {
  return toDateStr(now);
}

export function isDateStr(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function parseDate(s: string): { y: number; m: number; d: number } {
  const [y, m, d] = s.split("-").map(Number);
  return { y, m, d };
}

function utcMs(s: string): number {
  const { y, m, d } = parseDate(s);
  return Date.UTC(y, m - 1, d);
}

export function addDays(s: string, n: number): string {
  const d = new Date(utcMs(s) + n * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** a - b in whole days */
export function diffDays(a: string, b: string): number {
  return Math.round((utcMs(a) - utcMs(b)) / 86400000);
}

/** 0 = Sunday .. 6 = Saturday */
export function weekday(s: string): number {
  return new Date(utcMs(s)).getUTCDay();
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function makeDate(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** null sorts last */
export function compareDue(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

export const DAY_SHORT = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];
export const DAY_LONG = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

function dm(s: string): string {
  const { m, d } = parseDate(s);
  return `${d}/${m}`;
}

export function formatShort(s: string, today?: string): string {
  const { y } = parseDate(s);
  if (today && parseDate(today).y !== y) return `${dm(s)}/${String(y).slice(2)}`;
  return dm(s);
}

export type DueTone = "overdue" | "today" | "soon" | "future";

export function formatDue(due: string, today: string): { text: string; tone: DueTone } {
  const diff = diffDays(due, today);
  if (diff === 0) return { text: "היום", tone: "today" };
  if (diff === 1) return { text: "מחר", tone: "soon" };
  if (diff === -1) return { text: "אתמול", tone: "overdue" };
  if (diff < 0) return { text: `לפני ${-diff} ימים · ${formatShort(due, today)}`, tone: "overdue" };
  if (diff <= 6) return { text: `יום ${DAY_SHORT[weekday(due)]} · ${dm(due)}`, tone: "soon" };
  return { text: formatShort(due, today), tone: "future" };
}

export function formatDayHeading(date: string, today: string): string {
  const diff = diffDays(date, today);
  const base = `${DAY_LONG[weekday(date)]} ${dm(date)}`;
  if (diff === 0) return `היום · ${base}`;
  if (diff === 1) return `מחר · ${base}`;
  return base;
}
