import { DAY_LONG, addDays, formatShort, parseDate, weekday } from "./dates";
import type { PriorityOrder } from "./priority";
import type { Task } from "./types";

export interface Column {
  key: string;
  title: string;
  sub?: string;
  tasks: Task[];
  tone: "today" | "normal" | "muted";
  /** due date a task dropped here (or added here) gets; undefined = no date */
  due?: string;
  /** tasks can be dropped (and re-ordered) here */
  drop: boolean;
  /** show the "+ add task" button */
  canAdd: boolean;
  /** show each card's own date pill (the column itself is not a single day) */
  showDue: boolean;
}

/** the tasks a board shows: the open ones, or (when the filter asks for "only completed") the completed ones */
const shown = (done: boolean) => (t: Task) => !t.deleted && t.done === done;

function dayColumn(open: Task[], date: string, index: number, today: string, order: PriorityOrder): Column {
  const wd = DAY_LONG[weekday(date)];
  return {
    key: date,
    title: index === 0 ? "היום" : index === 1 ? "מחר" : `יום ${wd}`,
    sub: index < 2 ? `${wd} · ${formatShort(date, today)}` : formatShort(date, today),
    tasks: order.orderDay(open.filter((t) => t.due_date === date)),
    tone: index === 0 ? "today" : "normal",
    due: date,
    drop: true,
    canAdd: true,
    showDue: false,
  };
}

/** The months board starts after the longest day board (10 days: today to +9). */
export const LATER_AFTER_DAYS = 10;

/**
 * The day board: one column per day for `days` days starting today. Nothing else: the far tasks live in the months board
 * (`buildMonthColumns`, the "מאוחר יותר" button) and the undated ones in the full list.
 * There is no overdue column or overdue concept anywhere in the app (by choice): tasks with a past date are only in the full list ("כל המשימות").
 * The day columns keep the order you placed by hand (see `PriorityOrder.orderDay`).
 */
export function buildColumns(tasks: Task[], today: string, days: number, order: PriorityOrder, done = false): Column[] {
  const open = tasks.filter(shown(done));
  const cols: Column[] = [];
  for (let i = 0; i < days; i++) cols.push(dayColumn(open, addDays(today, i), i, today, order));
  return cols;
}

const MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];

/**
 * The months board ("מאוחר יותר"): one column per month that has tasks, from the day after the longest day board onwards,
 * in calendar order; months without tasks are left out. Inside a month: by date, then by priority. Nothing can be dropped here.
 */
export function buildMonthColumns(tasks: Task[], today: string, order: PriorityOrder, done = false): Column[] {
  const lastDay = addDays(today, LATER_AFTER_DAYS - 1);
  const far = tasks.filter((t) => shown(done)(t) && t.due_date !== null && t.due_date > lastDay);
  const byMonth = new Map<string, Task[]>();
  for (const t of far) {
    const key = t.due_date!.slice(0, 7);
    byMonth.set(key, [...(byMonth.get(key) ?? []), t]);
  }
  const thisYear = parseDate(today).y;
  return [...byMonth.keys()].sort().map((key) => {
    const [y, m] = key.split("-").map(Number);
    return {
      key: `month:${key}`,
      title: MONTHS[m - 1],
      sub: y === thisYear ? undefined : String(y),
      tasks: byMonth.get(key)!.sort((a, b) => (a.due_date! < b.due_date! ? -1 : a.due_date! > b.due_date! ? 1 : order.compareTasks(a, b))),
      tone: "normal" as const,
      drop: false,
      canAdd: false,
      showDue: true,
    };
  });
}
