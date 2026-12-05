import { DAY_LONG, addDays, formatShort, weekday } from "./dates";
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

/** Just today's column (the "היום" button): no later days. */
export function todayColumn(tasks: Task[], today: string, order: PriorityOrder, done = false): Column {
  return dayColumn(tasks.filter(shown(done)), today, 0, today, order);
}

/**
 * The day board: one column per day for `days` days starting today · later · undated.
 * There is no overdue column or overdue concept anywhere in the app (by choice): tasks with a past date are only in the full list ("כל המשימות").
 * The later column is ordered by priority only; the day columns and the undated one also keep
 * the order you placed by hand (see `PriorityOrder.orderDay`).
 */
export function buildColumns(tasks: Task[], today: string, days: number, order: PriorityOrder, done = false): Column[] {
  const open = tasks.filter(shown(done));
  const lastDay = addDays(today, days - 1);
  const cols: Column[] = [];
  for (let i = 0; i < days; i++) cols.push(dayColumn(open, addDays(today, i), i, today, order));
  const later = open.filter((t) => t.due_date !== null && t.due_date > lastDay).sort(order.compareTasks);
  if (later.length) cols.push({ key: "later", title: "מאוחר יותר", tasks: later, tone: "muted", drop: false, canAdd: false, showDue: true });
  const undated = order.orderDay(open.filter((t) => t.due_date === null));
  if (undated.length) cols.push({ key: "undated", title: "ללא תאריך", tasks: undated, tone: "muted", drop: true, canAdd: true, showDue: false });
  return cols;
}
