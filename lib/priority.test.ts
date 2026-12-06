import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRIORITIES,
  MANUAL_BASE,
  legacyPriority,
  makePriorityOrder,
  normalizePriorities,
  resolvePriorities,
  toSaved,
} from "./priority";
import type { Task } from "./types";

function task(id: string, priorities: string[], sort = 0, due: string | null = "2026-12-07"): Task {
  return {
    id,
    space_id: "s",
    title: id,
    priorities,
    status: "todo",
    done: false,
    done_at: null,
    due_date: due,
    note: "",
    subtasks: [],
    labels: [],
    repeat: null,
    repeat_count: 0,
    sort,
    created_at: 1,
    updated_at: 1,
    deleted: false,
  };
}

const order = makePriorityOrder();
const ids = (list: Task[]) => list.map((t) => t.id);

describe("rank rules", () => {
  it("purple, red, yellow, green, blue, pink, none", () => {
    const list = [
      task("none", []),
      task("pink", ["pink"]),
      task("blue", ["blue"]),
      task("green", ["green"]),
      task("yellow", ["yellow"]),
      task("red", ["red"]),
      task("purple", ["purple"]),
    ];
    expect(ids(list.sort(order.compareTasks))).toEqual(["purple", "red", "yellow", "green", "blue", "pink", "none"]);
  });
  it("purple beats every other priority, pink included", () => {
    const list = [task("red", ["red"]), task("purpleRed", ["red", "purple"]), task("purplePink", ["pink", "purple"])];
    expect(ids(list.sort(order.compareTasks)).slice(0, 2).sort()).toEqual(["purplePink", "purpleRed"]);
    expect(ids(list)[2]).toBe("red");
  });
  it("pink with any other colour counts as pink and sorts after the whole traffic light", () => {
    const list = [task("redPink", ["red", "pink"]), task("blue", ["blue"]), task("greenPink", ["green", "pink"]), task("none", [])];
    expect(ids(list.sort(order.compareTasks))).toEqual(["blue", "redPink", "greenPink", "none"]);
  });
  it("several traffic-light colours: the best one decides", () => {
    const list = [task("blueGreen", ["blue", "green"]), task("yellow", ["yellow"]), task("redBlue", ["blue", "red"])];
    expect(ids(list.sort(order.compareTasks))).toEqual(["redBlue", "yellow", "blueGreen"]);
  });
  it("same rank: earlier due date first, undated last; done tasks last of all", () => {
    const a = task("a", ["red"], 0, "2026-12-09");
    const b = task("b", ["red"], 0, "2026-12-07");
    const c = task("c", ["red"], 0, null);
    const d = { ...task("d", ["purple"]), done: true };
    expect(ids([a, c, d, b].sort(order.compareTasks))).toEqual(["b", "a", "c", "d"]);
  });
  it("a priority the list does not know about counts as none", () => {
    expect(ids([task("ghost", ["p_gone"]), task("red", ["red"])].sort(order.compareTasks))).toEqual(["red", "ghost"]);
  });
});

describe("custom priorities", () => {
  const defs = resolvePriorities([
    { id: "purple" },
    { id: "red" },
    { id: "p_x", name: "דחוף מאוד", color: "#112233" },
    { id: "yellow" },
    { id: "green" },
    { id: "blue" },
    { id: "pink" },
  ]);
  const o = makePriorityOrder(defs);
  it("a custom one sorts where the list puts it", () => {
    const list = [task("yellow", ["yellow"]), task("custom", ["p_x"]), task("red", ["red"])];
    expect(ids(list.sort(o.compareTasks))).toEqual(["red", "custom", "yellow"]);
  });
  it("pink still beats a custom colour on the same task", () => {
    const list = [task("customPink", ["p_x", "pink"]), task("blue", ["blue"])];
    expect(ids(list.sort(o.compareTasks))).toEqual(["blue", "customPink"]);
  });
  it("resolving drops broken entries and restores missing built-ins in place", () => {
    const r = resolvePriorities([{ id: "blue" }, { id: "p_bad", name: "", color: "#fff" }, { id: "red" }]);
    expect(r.map((d) => d.id)).toEqual(["purple", "blue", "red", "yellow", "green", "pink"]);
    expect(resolvePriorities(null).map((d) => d.id)).toEqual(BUILTIN_PRIORITIES.map((d) => d.id));
    expect(toSaved(defs)[2]).toEqual({ id: "p_x", name: "דחוף מאוד", color: "#112233" });
  });
  it("purple always stays first in the list", () => {
    expect(resolvePriorities([{ id: "red" }, { id: "purple" }])[0].id).toBe("purple");
  });
});

describe("orderDay", () => {
  it("is plain priority order when nothing was placed by hand (even with import-order sort numbers)", () => {
    const list = [task("blue", ["blue"], 5), task("red", ["red"], 40), task("green", ["green"], 2)];
    expect(ids(order.orderDay(list))).toEqual(["red", "green", "blue"]);
  });
  it("keeps the hand-placed order whatever the priorities are", () => {
    const list = [task("a", ["red"], MANUAL_BASE + 2), task("b", ["blue"], MANUAL_BASE + 0), task("c", ["green"], MANUAL_BASE + 1)];
    expect(ids(order.orderDay(list))).toEqual(["b", "c", "a"]);
  });
  it("slots a fresh task in by priority among hand-placed ones", () => {
    const placed = [task("p1", ["red"], MANUAL_BASE), task("p2", ["blue"], MANUAL_BASE + 1), task("p3", ["pink"], MANUAL_BASE + 2)];
    expect(ids(order.orderDay([...placed, task("freshGreen", ["green"])]))).toEqual(["p1", "freshGreen", "p2", "p3"]);
    expect(ids(order.orderDay([...placed, task("freshRed", ["red"])]))).toEqual(["p1", "freshRed", "p2", "p3"]);
    expect(ids(order.orderDay([...placed, task("freshNone", [])]))).toEqual(["p1", "p2", "p3", "freshNone"]);
  });
  it("fresh tasks of the same rank keep their own order (due date)", () => {
    const placed = [task("p1", ["blue"], MANUAL_BASE)];
    const list = [...placed, task("late", ["red"], 0, "2026-12-09"), task("early", ["red"], 0, "2026-12-07")];
    expect(ids(order.orderDay(list))).toEqual(["early", "late", "p1"]);
  });
});

describe("normalizing priorities", () => {
  it("dedupes, drops none and junk", () => {
    expect(normalizePriorities(["red", "red", "none", 5, " blue "])).toEqual(["red", "blue"]);
  });
  it("an older record with the single priority field", () => {
    expect(normalizePriorities(undefined, "purple")).toEqual(["purple"]);
    expect(normalizePriorities(undefined, "none")).toEqual([]);
    expect(normalizePriorities(undefined, undefined)).toEqual([]);
  });
  it("the list wins over the legacy field", () => {
    expect(normalizePriorities(["green"], "red")).toEqual(["green"]);
  });
  it("legacy column value for old app versions", () => {
    expect(legacyPriority(["red", "pink"])).toBe("pink");
    expect(legacyPriority(["blue", "green"])).toBe("green");
    expect(legacyPriority(["p_custom"])).toBe("none");
    expect(legacyPriority([])).toBe("none");
  });
});
