import { describe, expect, it } from "vitest";
import { buildColumns, todayColumn } from "./boardColumns";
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

  it("7 days: 7 day columns, later, undated; overdue, done and deleted are left out", () => {
    const cols = buildColumns(all, TODAY, 7, order);
    expect(cols.map((c) => c.key)).toEqual([
      TODAY,
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "later",
      "undated",
    ]);
    expect(cols.flatMap((c) => c.tasks)).not.toContain(overdue);
    expect(cols.find((c) => c.key === TODAY)!.tasks).toEqual([today]);
    expect(cols.find((c) => c.key === "2026-12-11")!.tasks).toEqual([inSeven]);
    expect(cols.find((c) => c.key === "later")!.tasks).toEqual([inTen, later]);
    expect(cols.find((c) => c.key === "undated")!.tasks).toEqual([undated]);
    expect(cols.flatMap((c) => c.tasks)).not.toContain(done);
  });

  it("10 days reaches day +9 and drops it from 'later'", () => {
    const cols = buildColumns(all, TODAY, 10, order);
    expect(cols.map((c) => c.key)).toContain("2026-12-14");
    expect(cols.find((c) => c.key === "2026-12-14")!.tasks).toEqual([inTen]);
    expect(cols.find((c) => c.key === "later")!.tasks).toEqual([later]);
  });

  it("empty later / undated columns are not shown, day columns always are", () => {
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
    expect(todayColumn([doneToday, openToday], TODAY, order, true).tasks).toEqual([doneToday]);
  });
});

describe("todayColumn", () => {
  it("is only today: no overdue, no other days", () => {
    const overdue = task({ due_date: "2026-12-01" });
    const today = task({ due_date: TODAY });
    const tomorrow = task({ due_date: "2026-12-06" });
    const col = todayColumn([overdue, today, tomorrow], TODAY, order);
    expect(col.key).toBe(TODAY);
    expect(col.tasks).toEqual([today]);
  });
});
