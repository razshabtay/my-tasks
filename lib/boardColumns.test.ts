import { describe, expect, it } from "vitest";
import { buildColumns, buildMonthColumns } from "./boardColumns";
import { MANUAL_BASE, makePriorityOrder } from "./priority";
import type { Task } from "./types";

const TODAY = "2026-12-05";
const order = makePriorityOrder();

let n = 0;
function task(p: Partial<Task>): Task {
  n++;
  return {
    id: `t${n}`,
    space_id: "s1",
    title: `task ${n}`,
    priorities: [],
    status: "todo",
    done: false,
    done_at: null,
    due_date: null,
    note: "",
    subtasks: [],
    labels: [],
    repeat: null,
    repeat_count: 0,
    sort: 0,
    created_at: n,
    updated_at: n,
    deleted: false,
    ...p,
  };
}

describe("buildColumns", () => {
  const overdue = task({ due_date: "2026-12-01", priorities: ["red"] });
  const today = task({ due_date: TODAY, priorities: ["green"] });
  const inSeven = task({ due_date: "2026-12-11" });
  const inTen = task({ due_date: "2026-12-14" });
  const later = task({ due_date: "2027-02-01" });
  const undated = task({});
  const done = task({ due_date: "2026-12-06", done: true, done_at: 5 });
  const deleted = task({ due_date: TODAY, deleted: true });
  const all = [overdue, today, inSeven, inTen, later, undated, done, deleted];

  it("7 days: exactly 7 day columns; overdue, done, deleted, far and undated tasks are not on the board", () => {
    const cols = buildColumns(all, TODAY, 7, order);
    expect(cols.map((c) => c.key)).toEqual([TODAY, "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
    const shown = cols.flatMap((c) => c.tasks);
    expect(cols.find((c) => c.key === TODAY)!.tasks).toEqual([today]);
    expect(cols.find((c) => c.key === "2026-12-11")!.tasks).toEqual([inSeven]);
    for (const t of [overdue, later, undated, done, deleted, inTen]) expect(shown).not.toContain(t);
  });

  it("5 days: 5 day columns (today to +4)", () => {
    const cols = buildColumns(all, TODAY, 5, order);
    expect(cols.map((c) => c.key)).toEqual([TODAY, "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(cols.find((c) => c.key === TODAY)!.tasks).toEqual([today]);
  });

  it("10 days reaches day +9", () => {
    const cols = buildColumns(all, TODAY, 10, order);
    expect(cols.map((c) => c.key)).toContain("2026-12-14");
    expect(cols.find((c) => c.key === "2026-12-14")!.tasks).toEqual([inTen]);
  });

  it("the day columns are always there, even with no tasks", () => {
    const cols = buildColumns([today], TODAY, 7, order);
    expect(cols).toHaveLength(7);
    expect(cols[0]).toMatchObject({ key: TODAY, title: "היום", tone: "today", due: TODAY, drop: true, canAdd: true });
    expect(cols[1].title).toBe("מחר");
  });

  it("each day is in traffic-light order on its own", () => {
    const blue = task({ due_date: TODAY, priorities: ["blue"] });
    const red = task({ due_date: TODAY, priorities: ["red"] });
    const purple = task({ due_date: TODAY, priorities: ["purple", "pink"] });
    const pink = task({ due_date: TODAY, priorities: ["pink"] });
    const plain = task({ due_date: TODAY });
    const col = buildColumns([plain, pink, blue, red, purple], TODAY, 7, order)[0];
    expect(col.tasks).toEqual([purple, red, blue, pink, plain]);
  });

  it("a hand-placed order inside a day is kept", () => {
    const a = task({ due_date: TODAY, priorities: ["blue"], sort: MANUAL_BASE });
    const b = task({ due_date: TODAY, priorities: ["red"], sort: MANUAL_BASE + 1 });
    expect(buildColumns([b, a], TODAY, 7, order)[0].tasks).toEqual([a, b]);
  });
});

describe("only completed tasks", () => {
  it("a board built for completed tasks holds just those, in their day", () => {
    const doneToday = task({ due_date: TODAY, done: true, done_at: 3 });
    const openToday = task({ due_date: TODAY });
    const cols = buildColumns([doneToday, openToday], TODAY, 7, order, true);
    expect(cols.find((c) => c.key === TODAY)!.tasks).toEqual([doneToday]);
  });
});

describe("buildMonthColumns (the 'later' board)", () => {
  const a = task({ due_date: "2026-12-14" }); // day +9: still a day column
  const b = task({ due_date: "2026-12-15" }); // day +10: first far day
  const c = task({ due_date: "2026-12-30", priorities: ["blue"] });
  const c2 = task({ due_date: "2026-12-30", priorities: ["red"] });
  const d = task({ due_date: "2027-02-03" });
  const e = task({ due_date: "2027-01-10" });
  const noDate = task({});
  const past = task({ due_date: "2026-11-01" });
  const doneFar = task({ due_date: "2027-01-10", done: true, done_at: 1 });
  const gone = task({ due_date: "2027-01-11", deleted: true });
  const all = [d, c, noDate, a, e, b, past, doneFar, gone, c2];

  it("one column per month that has tasks, in calendar order, starting after the 10-day board", () => {
    const cols = buildMonthColumns(all, TODAY, order);
    expect(cols.map((x) => x.key)).toEqual(["month:2026-12", "month:2027-01", "month:2027-02"]);
    expect(cols.map((x) => x.title)).toEqual(["דצמבר", "ינואר", "פברואר"]);
    expect(cols.flatMap((x) => x.tasks)).not.toContain(a);
    expect(cols.flatMap((x) => x.tasks)).toEqual([b, c2, c, e, d]);
  });
  it("inside a month: by date, then by priority", () => {
    expect(buildMonthColumns(all, TODAY, order)[0].tasks).toEqual([b, c2, c]);
  });
  it("shows the year only for another year; cards show their own date; nothing drops or adds", () => {
    const cols = buildMonthColumns(all, TODAY, order);
    expect(cols[0].sub).toBeUndefined();
    expect(cols[1].sub).toBe("2027");
    expect(cols[0]).toMatchObject({ drop: false, canAdd: false, showDue: true });
  });
  it("no far tasks, no columns; the completed filter shows the completed far tasks", () => {
    expect(buildMonthColumns([a, noDate, past], TODAY, order)).toEqual([]);
    expect(buildMonthColumns(all, TODAY, order, true).flatMap((x) => x.tasks)).toEqual([doneFar]);
  });
});
