import { describe, expect, it } from "vitest";
import { MANUAL_BASE, compareInDay } from "./priority";
import type { Task } from "./types";

function task(id: string, priority: Task["priority"], sort = 0): Task {
  return {
    id,
    space_id: "s",
    title: id,
    priority,
    status: "todo",
    done: false,
    done_at: null,
    due_date: "2026-12-07",
    note: "",
    labels: [],
    repeat: null,
    repeat_count: 0,
    sort,
    created_at: 1,
    updated_at: 1,
    deleted: false,
  };
}

describe("compareInDay", () => {
  it("falls back to priority when nothing was placed by hand (even if an import left sort numbers)", () => {
    const list = [task("blue", "blue", 5), task("red", "red", 40), task("green", "green", 2)];
    expect(list.sort(compareInDay).map((t) => t.id)).toEqual(["red", "green", "blue"]);
  });
  it("keeps the hand-placed order whatever the priorities are", () => {
    const list = [task("a", "red", MANUAL_BASE + 2), task("b", "blue", MANUAL_BASE + 0), task("c", "green", MANUAL_BASE + 1)];
    expect(list.sort(compareInDay).map((t) => t.id)).toEqual(["b", "c", "a"]);
  });
  it("puts a new unplaced task above the hand-placed ones", () => {
    const list = [task("placed", "red", MANUAL_BASE), task("fresh", "blue")];
    expect(list.sort(compareInDay).map((t) => t.id)).toEqual(["fresh", "placed"]);
  });
});
