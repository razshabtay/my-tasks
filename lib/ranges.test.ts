import { describe, expect, it } from "vitest";
import { compareTasks } from "./priority";
import { buildRangeView, rangeEnd } from "./ranges";
import type { Priority, Task } from "./types";

const TODAY = "2026-12-05";

let n = 0;
function task(p: Partial<Task> & { priority?: Priority }): Task {
  n++;
  return {
    id: `t${n}`,
    space_id: "s1",
    title: `task ${n}`,
    priority: "none",
    status: "todo",
    done: false,
    done_at: null,
    due_date: null,
    note: "",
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

describe("compareTasks", () => {
  it("sorts red > yellow > green > blue > purple > pink > none, done last", () => {
    const order: Priority[] = ["none", "pink", "purple", "blue", "green", "yellow", "red"];
    const tasks = order.map((priority) => task({ priority }));
    const done = task({ priority: "red", done: true });
    const sorted = [done, ...tasks].sort(compareTasks).map((t) => t.priority + (t.done ? "-done" : ""));
    expect(sorted).toEqual(["red", "yellow", "green", "blue", "purple", "pink", "none", "red-done"]);
  });
  it("same priority: earlier due date first, undated last", () => {
    const a = task({ priority: "red", due_date: "2026-12-09" });
    const b = task({ priority: "red", due_date: "2026-12-07" });
    const c = task({ priority: "red", due_date: null });
    expect([a, c, b].sort(compareTasks)).toEqual([b, a, c]);
  });
});

describe("rangeEnd", () => {
  it("7 days = today + 6, 10 days = today + 9", () => {
    expect(rangeEnd("7", TODAY)).toBe("2026-12-11");
    expect(rangeEnd("10", TODAY)).toBe("2026-12-14");
    expect(rangeEnd("all", TODAY)).toBeNull();
  });
});

describe("buildRangeView", () => {
  const overdue = task({ due_date: "2026-12-01", priority: "red" });
  const today = task({ due_date: TODAY, priority: "green" });
  const inSeven = task({ due_date: "2026-12-11" });
  const inTen = task({ due_date: "2026-12-14" });
  const later = task({ due_date: "2027-02-01" });
  const undated = task({});
  const doneInRange = task({ due_date: "2026-12-06", done: true, done_at: 5 });
  const deleted = task({ due_date: TODAY, deleted: true });
  const all = [overdue, today, inSeven, inTen, later, undated, doneInRange, deleted];

  it("7 days: overdue + days up to +6, no undated", () => {
    const v = buildRangeView(all, "7", TODAY);
    expect(v.overdue).toEqual([overdue]);
    expect(v.days.map((d) => d.date)).toEqual([TODAY, "2026-12-11"]);
    expect(v.undated).toEqual([]);
    expect(v.done).toEqual([doneInRange]);
  });
  it("10 days includes day +9", () => {
    const v = buildRangeView(all, "10", TODAY);
    expect(v.days.map((d) => d.date)).toEqual([TODAY, "2026-12-11", "2026-12-14"]);
  });
  it("all: includes far tasks and undated", () => {
    const v = buildRangeView(all, "all", TODAY);
    expect(v.days.map((d) => d.date)).toContain("2027-02-01");
    expect(v.undated).toEqual([undated]);
  });
});
