import { describe, expect, it } from "vitest";
import { followRollover, rolloverUpdates } from "./rollover";
import type { Repeat, Task } from "./types";

const TODAY = "2026-12-09"; // a Wednesday
let n = 0;
const task = (p: Partial<Task>): Task => {
  n++;
  return { id: `t${n}`, space_id: "s", title: "x", priorities: [], status: "todo", done: false, done_at: null, due_date: null, note: "", subtasks: [], labels: [], repeat: null, repeat_count: 0, sort: 0, created_at: n, updated_at: n, deleted: false, ...p };
};

describe("rolloverUpdates", () => {
  it("open tasks of a past day move to today; today, the future, undated, done and deleted stay", () => {
    const old = task({ due_date: "2026-12-08" });
    const older = task({ due_date: "2026-11-01" });
    const stay = [task({ due_date: TODAY }), task({ due_date: "2026-12-20" }), task({}), task({ due_date: "2026-12-01", done: true }), task({ due_date: "2026-12-01", deleted: true })];
    expect(rolloverUpdates([old, older, ...stay], TODAY)).toEqual([
      { id: old.id, due_date: TODAY },
      { id: older.id, due_date: TODAY },
    ]);
  });
  it("settles: once moved nothing is left to move", () => {
    const t = task({ due_date: "2026-12-01" });
    const [u] = rolloverUpdates([t], TODAY);
    expect(rolloverUpdates([{ ...t, due_date: u.due_date }], TODAY)).toEqual([]);
  });
  it("a repeating task moves with its repetition following", () => {
    const rep: Repeat = { unit: "week", interval: 1, weekdays: [0] }; // every Sunday
    const t = task({ due_date: "2026-12-06", repeat: rep }); // Sunday
    expect(rolloverUpdates([t], TODAY)).toEqual([{ id: t.id, due_date: TODAY, repeat: { unit: "week", interval: 1, weekdays: [3] } }]);
  });
});

describe("followRollover", () => {
  it("weekly with weekdays: every day moves by the same number of days, wrapping the week", () => {
    const r: Repeat = { unit: "week", interval: 1, weekdays: [0, 4] };
    expect(followRollover(r, "2026-12-06", "2026-12-08").weekdays).toEqual([2, 6]); // Sun->Tue, Thu->Sat
    expect(followRollover({ ...r, weekdays: [5, 6] }, "2026-12-05", "2026-12-07").weekdays).toEqual([0, 1]); // Fri,Sat -> Sun,Mon
  });
  it("weekly without chosen weekdays, daily and yearly are left as they are", () => {
    const w: Repeat = { unit: "week", interval: 1 };
    expect(followRollover(w, "2026-12-06", "2026-12-09")).toEqual(w);
    const d: Repeat = { unit: "day", interval: 2 };
    expect(followRollover(d, "2026-12-06", "2026-12-09")).toEqual(d);
  });
  it("monthly on the same date follows the new date", () => {
    const m: Repeat = { unit: "month", interval: 1, monthMode: "date" };
    expect(followRollover(m, "2026-12-05", "2026-12-09")).toMatchObject({ dayOfMonth: 9 });
  });
});
