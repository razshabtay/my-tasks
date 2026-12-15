import { describe, expect, it } from "vitest";
import { BOTTI_MAX, taskMessageForBotti } from "./taskContext";

describe("taskMessageForBotti", () => {
  it("describes the task, then the request", () => {
    const m = taskMessageForBotti(
      { title: "לקנות חלב", space: "בית", due: "2026-12-16", labels: ["קניות"], subtasks: [{ title: "תנובה", done: true }, { title: "שמנת", done: false }] },
      " תמצא לי מחירים ",
    );
    expect(m).toContain('משימה "לקנות חלב"');
    expect(m).toContain("מרחב: בית");
    expect(m).toContain("#קניות");
    expect(m).toContain("✓ תנובה; ○ שמנת");
    expect(m.endsWith("הבקשה שלי: תמצא לי מחירים")).toBe(true);
  });
  it("shortens the note, never the request, when too long", () => {
    const m = taskMessageForBotti({ title: "t", note: "א".repeat(5000) }, "הבקשה המלאה שלי");
    expect(m.length).toBeLessThanOrEqual(BOTTI_MAX);
    expect(m.endsWith("הבקשה שלי: הבקשה המלאה שלי")).toBe(true);
    expect(m).toContain("…");
  });
});
