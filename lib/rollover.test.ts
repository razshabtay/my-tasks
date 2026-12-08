import { describe, expect, it } from "vitest";
import { advanceRecurring, describeRepeat, normalizeRepeat } from "./recurrence";
import { rolloverUpdates } from "./rollover";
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
  it("a repeating task keeps its rule exactly and remembers the day it was scheduled for", () => {
    const rule: Repeat = { unit: "week", interval: 1, weekdays: [2] }; // every Tuesday
    const t = task({ due_date: "2026-12-08", repeat: rule });
    expect(rolloverUpdates([t], TODAY)).toEqual([{ id: t.id, due_date: TODAY, repeat: { ...rule, anchor: "2026-12-08" } }]);
  });
  it("an earlier carry-over is not forgotten when it is carried again", () => {
    const t = task({ due_date: "2026-12-08", repeat: { unit: "day", interval: 1, anchor: "2026-12-05" } });
    expect(rolloverUpdates([t], TODAY)[0].repeat?.anchor).toBe("2026-12-05");
  });
});

describe("a carried-over repeating task keeps the rhythm", () => {
  it("every Tuesday, not done on Tuesday: carried to Wednesday, done there, the next one is the next Tuesday", () => {
    const rule: Repeat = { unit: "week", interval: 1, weekdays: [2] };
    const [u] = rolloverUpdates([task({ due_date: "2026-12-08", repeat: rule })], TODAY);
    const adv = advanceRecurring(u.due_date, u.repeat!, 0, TODAY);
    expect(adv).toMatchObject({ finished: false, due_date: "2026-12-15", repeat: rule }); // no anchor left
  });
  it("a weekly rule without chosen weekdays stays on its weekday (Tuesday), not on the day it was done", () => {
    const rule: Repeat = { unit: "week", interval: 1 };
    const [u] = rolloverUpdates([task({ due_date: "2026-12-08", repeat: rule })], TODAY);
    expect(advanceRecurring(u.due_date, u.repeat!, 0, TODAY)).toMatchObject({ due_date: "2026-12-15" });
  });
  it("monthly on the same date stays on that date", () => {
    const rule: Repeat = { unit: "month", interval: 1, monthMode: "date" };
    const [u] = rolloverUpdates([task({ due_date: "2026-12-05", repeat: rule })], TODAY);
    expect(advanceRecurring(u.due_date, u.repeat!, 0, TODAY)).toMatchObject({ due_date: "2027-01-05" });
  });
  it("missed several days of a daily rule: the next is tomorrow, nothing piles up", () => {
    const [u] = rolloverUpdates([task({ due_date: "2026-12-06", repeat: { unit: "day", interval: 1 } })], TODAY);
    expect(advanceRecurring(u.due_date, u.repeat!, 0, TODAY)).toMatchObject({ due_date: "2026-12-10" });
  });
  it("every 2 weeks keeps its phase", () => {
    const rule: Repeat = { unit: "week", interval: 2 };
    const [u] = rolloverUpdates([task({ due_date: "2026-12-08", repeat: rule })], TODAY); // Tuesday
    expect(advanceRecurring(u.due_date, u.repeat!, 0, TODAY)).toMatchObject({ due_date: "2026-12-22" });
  });
  it("the rule is still described by its original weekday", () => {
    expect(describeRepeat({ unit: "week", interval: 1, anchor: "2026-12-08" }, TODAY)).toContain("ג׳");
  });
  it("the marker survives cleaning of untrusted input, and only as a real date", () => {
    expect(normalizeRepeat({ unit: "day", interval: 1, anchor: "2026-12-08" })?.anchor).toBe("2026-12-08");
    expect(normalizeRepeat({ unit: "day", interval: 1, anchor: "soon" })?.anchor).toBeUndefined();
  });
});
