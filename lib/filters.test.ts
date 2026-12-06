import { describe, expect, it } from "vitest";
import { NO_PRIORITY, applyFilters, countActive, describeFilters, emptyFilters, labelsOf, normalizeFilters, type TaskFilters } from "./filters";
import type { Task } from "./types";

const TODAY = "2026-12-05";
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
const ctx = { today: TODAY, photoTaskIds: new Set<string>() };
const f = (p: Partial<TaskFilters>): TaskFilters => ({ ...emptyFilters(), ...p });
const ids = (ts: Task[]) => ts.map((t) => t.id);

describe("priorities", () => {
  const red = task({ priorities: ["red"] });
  const yellow = task({ priorities: ["yellow"] });
  const redPink = task({ priorities: ["red", "pink"] });
  const green = task({ priorities: ["green"] });
  const none = task({});
  const all = [red, yellow, redPink, green, none];

  it("all red: tasks that carry red, also when they carry other priorities", () => {
    expect(ids(applyFilters(all, f({ priorities: ["red"] }), ctx))).toEqual(ids([red, redPink]));
  });
  it("red or yellow", () => {
    expect(ids(applyFilters(all, f({ priorities: ["red", "yellow"] }), ctx))).toEqual(ids([red, yellow, redPink]));
  });
  it("red and pink together", () => {
    expect(ids(applyFilters(all, f({ priorities: ["red", "pink"], priorityMode: "all" }), ctx))).toEqual(ids([redPink]));
  });
  it("without priority", () => {
    expect(ids(applyFilters(all, f({ priorities: [NO_PRIORITY] }), ctx))).toEqual(ids([none]));
  });
  it("without priority or green", () => {
    expect(ids(applyFilters(all, f({ priorities: [NO_PRIORITY, "green"] }), ctx))).toEqual(ids([green, none]));
  });
});

describe("dates", () => {
  const overdue = task({ due_date: "2026-12-01" });
  const today = task({ due_date: TODAY });
  const tomorrow = task({ due_date: "2026-12-06" });
  const day7 = task({ due_date: "2026-12-11" });
  const day8 = task({ due_date: "2026-12-12" });
  const day10 = task({ due_date: "2026-12-14" });
  const far = task({ due_date: "2027-03-01" });
  const undated = task({});
  const all = [overdue, today, tomorrow, day7, day8, day10, far, undated];

  it("today + tomorrow", () => {
    expect(ids(applyFilters(all, f({ dates: ["today", "tomorrow"] }), ctx))).toEqual(ids([today, tomorrow]));
  });
  it("7 days starts today (overdue is not part of it) and ends at today+6", () => {
    expect(ids(applyFilters(all, f({ dates: ["week"] }), ctx))).toEqual(ids([today, tomorrow, day7]));
  });
  it("10 days", () => {
    expect(ids(applyFilters(all, f({ dates: ["ten"] }), ctx))).toEqual(ids([today, tomorrow, day7, day8, day10]));
  });
  it("a stored filter that still carries the removed overdue preset just drops it", () => {
    expect(normalizeFilters({ dates: ["overdue", "today"] }).dates).toEqual(["today"]);
  });
  it("later = after 10 days", () => {
    expect(ids(applyFilters(all, f({ dates: ["later"] }), ctx))).toEqual(ids([far]));
  });
  it("custom range is inclusive and open-ended on either side", () => {
    expect(ids(applyFilters(all, f({ from: "2026-12-06", to: "2026-12-12" }), ctx))).toEqual(ids([tomorrow, day7, day8]));
    expect(ids(applyFilters(all, f({ from: "2026-12-14" }), ctx))).toEqual(ids([day10, far]));
    expect(ids(applyFilters(all, f({ to: "2026-12-01" }), ctx))).toEqual(ids([overdue]));
  });
  it("custom range adds to the presets", () => {
    expect(ids(applyFilters(all, f({ dates: ["today"], from: "2027-01-01" }), ctx))).toEqual(ids([today, far]));
  });
});

describe("the rest", () => {
  it("spaces", () => {
    const a = task({ space_id: "a" });
    const b = task({ space_id: "b" });
    const c = task({ space_id: "c" });
    expect(ids(applyFilters([a, b, c], f({ spaces: ["a", "c"] }), ctx))).toEqual(ids([a, c]));
  });
  it("combines conditions: red, in space a, today or tomorrow", () => {
    const hit = task({ space_id: "a", priorities: ["red"], due_date: TODAY });
    const wrongSpace = task({ space_id: "b", priorities: ["red"], due_date: TODAY });
    const wrongPrio = task({ space_id: "a", priorities: ["blue"], due_date: TODAY });
    const wrongDay = task({ space_id: "a", priorities: ["red"], due_date: "2026-12-20" });
    const filters = f({ spaces: ["a"], priorities: ["red"], dates: ["today", "tomorrow"] });
    expect(ids(applyFilters([hit, wrongSpace, wrongPrio, wrongDay], filters, ctx))).toEqual(ids([hit]));
  });
  it("completed or not: all, only open, only completed", () => {
    const open = task({});
    const done = task({ done: true, done_at: 1 });
    expect(ids(applyFilters([open, done], f({ show: "open" }), ctx))).toEqual(ids([open]));
    expect(ids(applyFilters([open, done], f({ show: "done" }), ctx))).toEqual(ids([done]));
    expect(ids(applyFilters([open, done], f({}), ctx))).toEqual(ids([open, done]));
  });
  it("repeating, note, photos, labels, text", () => {
    const rep = task({ repeat: { unit: "day", interval: 1 } });
    const note = task({ note: "משהו חשוב" });
    const photo = task({});
    const labelled = task({ labels: ["בית", "דחוף"], title: "לקנות חלב" });
    const all = [rep, note, photo, labelled];
    expect(ids(applyFilters(all, f({ repeat: "yes" }), ctx))).toEqual(ids([rep]));
    expect(ids(applyFilters(all, f({ repeat: "no" }), ctx))).toEqual(ids([note, photo, labelled]));
    expect(ids(applyFilters(all, f({ hasNote: true }), ctx))).toEqual(ids([note]));
    expect(ids(applyFilters(all, f({ hasPhotos: true }), { ...ctx, photoTaskIds: new Set([photo.id]) }))).toEqual(ids([photo]));
    expect(ids(applyFilters(all, f({ labels: ["דחוף", "אחר"] }), ctx))).toEqual(ids([labelled]));
    expect(ids(applyFilters(all, f({ text: "חלב" }), ctx))).toEqual(ids([labelled]));
    expect(ids(applyFilters(all, f({ text: "חשוב" }), ctx))).toEqual(ids([note]));
  });
  it("no filter returns the same list", () => {
    const all = [task({}), task({ done: true })];
    expect(applyFilters(all, emptyFilters(), ctx)).toBe(all);
  });
});

describe("helpers", () => {
  it("countActive counts conditions, not values", () => {
    expect(countActive(emptyFilters())).toBe(0);
    expect(countActive(f({ priorities: ["red", "yellow"], dates: ["today", "tomorrow"], text: "x" }))).toBe(3);
    expect(countActive(f({ from: "2026-12-06" }))).toBe(1);
  });
  it("normalizeFilters repairs junk", () => {
    expect(normalizeFilters(null)).toEqual(emptyFilters());
    const out = normalizeFilters({ priorities: ["red", 5, "red"], dates: ["today", "bogus"], status: "doing", from: "tomorrow", repeat: "yes", priorityMode: "all" });
    expect(out.priorities).toEqual(["red"]);
    expect(out.dates).toEqual(["today"]);
    expect(out.show).toBe("any"); // a stale "doing" from the removed status filter means nothing now
    expect(normalizeFilters({ status: "done" }).show).toBe("done"); // "open" / "done" from old saved filters still work
    expect(normalizeFilters({ show: "open" }).show).toBe("open");
    expect(out.from).toBeNull();
    expect(out.repeat).toBe("yes");
    expect(out.priorityMode).toBe("all");
  });
  it("labelsOf: most used first, deleted tasks ignored", () => {
    const ts = [task({ labels: ["a", "b"] }), task({ labels: ["b"] }), task({ labels: ["c"], deleted: true })];
    expect(labelsOf(ts)).toEqual(["b", "a"]);
  });
  it("describeFilters gives one chip per condition and each can be cleared", () => {
    const names = { priority: (id: string) => (id === "red" ? "אדום" : id), space: (id: string) => id };
    const filters = f({ priorities: ["red", NO_PRIORITY], dates: ["today"], text: "חלב" });
    const chips = describeFilters(filters, names);
    expect(chips.map((c) => c.key)).toEqual(["priorities", "dates", "text"]);
    expect(chips[0].label).toBe("עדיפות: אדום, בלי עדיפות");
    expect(countActive(chips[1].clear(filters))).toBe(2);
  });
});
