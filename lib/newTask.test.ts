import { describe, expect, it } from "vitest";
import { BUILTIN_PRIORITIES } from "./priority";
import { newTaskDefaults } from "./newTask";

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
