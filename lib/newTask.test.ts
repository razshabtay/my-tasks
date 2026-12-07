import { describe, expect, it } from "vitest";
import { BUILTIN_PRIORITIES } from "./priority";
import { newTaskDefaults, quickPriorities } from "./newTask";

describe("quickPriorities (the priority picked in the quick-add row)", () => {
  const known = new Set(["yellow", "red", "custom1"]);
  const exists = (id: string) => known.has(id);
  it("is yellow when nothing was picked", () => {
    expect(quickPriorities(null, exists)).toEqual(["yellow"]);
    expect(quickPriorities(undefined, exists)).toEqual(["yellow"]);
  });
  it("is the one picked by hand", () => {
    expect(quickPriorities("red", exists)).toEqual(["red"]);
    expect(quickPriorities("custom1", exists)).toEqual(["custom1"]);
  });
  it("falls back to yellow when the picked priority was deleted meanwhile", () => {
    expect(quickPriorities("gone", exists)).toEqual(["yellow"]);
  });
  it("gives a fresh list every time", () => {
    const a = quickPriorities(null, exists);
    a.push("red");
    expect(quickPriorities(null, exists)).toEqual(["yellow"]);
  });
});

describe("newTaskDefaults", () => {
  it("a new task is yellow and due today", () => {
    expect(newTaskDefaults(undefined, "2026-12-07")).toEqual({ priorities: ["yellow"], due: "2026-12-07" });
  });
  it("keeps the day of the column it was added from", () => {
    expect(newTaskDefaults("2026-12-10", "2026-12-07").due).toBe("2026-12-10");
  });
  it("keeps 'no date' when it was asked for on purpose (the undated column)", () => {
    expect(newTaskDefaults(null, "2026-12-07").due).toBeNull();
  });
  it("is still yellow when the date is given", () => {
    expect(newTaskDefaults("2026-12-10", "2026-12-07").priorities).toEqual(["yellow"]);
    expect(newTaskDefaults(null, "2026-12-07").priorities).toEqual(["yellow"]);
  });
  it("gives a fresh list every time, so one task can never change another's priorities", () => {
    const a = newTaskDefaults(undefined, "2026-12-07");
    a.priorities.push("red");
    expect(newTaskDefaults(undefined, "2026-12-07").priorities).toEqual(["yellow"]);
  });
  it("the yellow it points at is a built-in priority, which is always there", () => {
    expect(BUILTIN_PRIORITIES.some((p) => p.id === "yellow")).toBe(true);
  });
});
