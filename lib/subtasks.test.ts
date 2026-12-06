import { describe, expect, it } from "vitest";
import { MAX_SUBTASKS, cleanSubtasks, moveSubtask, newSubtask, subtaskProgress } from "./subtasks";

describe("subtasks", () => {
  it("makes a trimmed, open item", () => {
    const s = newSubtask("  לקנות חלב  ", "a1");
    expect(s).toEqual({ id: "a1", title: "לקנות חלב", done: false });
  });

  it("keeps only well-formed items with unique ids", () => {
    const out = cleanSubtasks([
      { id: "a", title: "אחד", done: true },
      { id: "a", title: "כפול", done: false },
      { id: "b", title: "   ", done: false },
      { title: "בלי מזהה" },
      null,
      "x",
      { id: "c", title: "שלוש" },
    ]);
    expect(out).toEqual([
      { id: "a", title: "אחד", done: true },
      { id: "c", title: "שלוש", done: false },
    ]);
  });

  it("is an empty list for anything that is not a list", () => {
    expect(cleanSubtasks(undefined)).toEqual([]);
    expect(cleanSubtasks(null)).toEqual([]);
    expect(cleanSubtasks({ id: "a" })).toEqual([]);
  });

  it("caps the list", () => {
    const many = Array.from({ length: MAX_SUBTASKS + 20 }, (_, i) => ({ id: `i${i}`, title: `t${i}`, done: false }));
    expect(cleanSubtasks(many)).toHaveLength(MAX_SUBTASKS);
  });

  it("counts progress, and says nothing for an empty checklist", () => {
    expect(subtaskProgress([])).toBeNull();
    expect(
      subtaskProgress([
        { id: "a", title: "a", done: true },
        { id: "b", title: "b", done: false },
        { id: "c", title: "c", done: true },
      ]),
    ).toEqual({ done: 2, total: 3 });
  });

  it("moves an item and leaves the original list alone", () => {
    const list = ["a", "b", "c", "d"].map((id) => ({ id, title: id, done: false }));
    expect(moveSubtask(list, 0, 2).map((s) => s.id)).toEqual(["b", "c", "a", "d"]);
    expect(moveSubtask(list, 3, 0).map((s) => s.id)).toEqual(["d", "a", "b", "c"]);
    expect(moveSubtask(list, 1, 1).map((s) => s.id)).toEqual(["a", "b", "c", "d"]);
    expect(moveSubtask(list, 9, 0).map((s) => s.id)).toEqual(["a", "b", "c", "d"]);
    expect(list.map((s) => s.id)).toEqual(["a", "b", "c", "d"]);
  });
});
