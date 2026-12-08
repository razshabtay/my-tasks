import { describe, expect, it } from "vitest";
import { advanceRecurring, describeRepeat, followDueChange, nextOccurrence, normalizeRepeat, occursOn } from "./recurrence";
import type { Repeat } from "./types";

// 2026-12-05 is a Saturday.
const TODAY = "2026-12-05";

describe("nextOccurrence", () => {
  it("daily", () => {
    expect(nextOccurrence({ unit: "day", interval: 1 }, "2026-12-05", "2026-12-05")).toBe("2026-12-06");
  });
  it("every 20 days follows the lattice from the anchor", () => {
    expect(nextOccurrence({ unit: "day", interval: 20 }, "2026-12-15", "2026-12-15")).toBe("2027-01-04");
  });
  it("weekly on the same weekday as the anchor", () => {
    // 2026-12-10 is a Thursday
    expect(nextOccurrence({ unit: "week", interval: 1 }, "2026-12-10", "2026-12-10")).toBe("2026-12-17");
  });
  it("weekly on several days", () => {
    const r: Repeat = { unit: "week", interval: 1, weekdays: [0, 2] }; // Sun + Tue
    expect(nextOccurrence(r, "2026-12-06", "2026-12-06")).toBe("2026-12-08"); // Sun -> Tue
    expect(nextOccurrence(r, "2026-12-08", "2026-12-08")).toBe("2026-12-13"); // Tue -> next Sun
  });
  it("every 2 weeks skips the odd week", () => {
    const r: Repeat = { unit: "week", interval: 2, weekdays: [1] };
    expect(nextOccurrence(r, "2026-12-07", "2026-12-07")).toBe("2026-12-21");
  });
  it("work days Sun-Thu skip Fri/Sat", () => {
    const r: Repeat = { unit: "week", interval: 1, weekdays: [0, 1, 2, 3, 4] };
    expect(nextOccurrence(r, "2026-12-03", "2026-12-03")).toBe("2026-12-06"); // Thu -> Sun
  });
  it("monthly on a date", () => {
    const r: Repeat = { unit: "month", interval: 1, monthMode: "date", dayOfMonth: 13 };
    expect(nextOccurrence(r, "2026-12-13", "2026-12-13")).toBe("2027-01-13");
  });
  it("monthly on the 31st clamps to the end of short months but does not drift", () => {
    const r: Repeat = { unit: "month", interval: 1, monthMode: "date", dayOfMonth: 31 };
    expect(nextOccurrence(r, "2027-01-31", "2027-01-31")).toBe("2027-02-28");
    expect(nextOccurrence(r, "2027-02-28", "2027-02-28")).toBe("2027-03-31");
  });
  it("every 3 months", () => {
    const r: Repeat = { unit: "month", interval: 3, monthMode: "date", dayOfMonth: 7 };
    expect(nextOccurrence(r, "2027-02-07", "2027-02-07")).toBe("2027-05-07");
  });
  it("last day of the month", () => {
    const r: Repeat = { unit: "month", interval: 1, monthMode: "last" };
    expect(nextOccurrence(r, "2027-01-31", "2027-01-31")).toBe("2027-02-28");
    expect(nextOccurrence(r, "2028-01-31", "2028-01-31")).toBe("2028-02-29");
  });
  it("Nth weekday of the month", () => {
    const r: Repeat = { unit: "month", interval: 1, monthMode: "nth", nth: 1, nthWeekday: 2 }; // first Tuesday
    expect(nextOccurrence(r, "2026-12-01", "2026-12-01")).toBe("2027-01-05");
    const last: Repeat = { unit: "month", interval: 1, monthMode: "nth", nth: -1, nthWeekday: 5 }; // last Friday
    expect(nextOccurrence(last, "2026-12-25", "2026-12-25")).toBe("2027-01-29");
  });
  it("yearly, including Feb 29", () => {
    expect(nextOccurrence({ unit: "year", interval: 1 }, "2027-01-04", "2027-01-04")).toBe("2028-01-04");
    expect(nextOccurrence({ unit: "year", interval: 1 }, "2028-02-29", "2028-02-29")).toBe("2029-02-28");
  });
  it("stops after the end date", () => {
    const r: Repeat = { unit: "day", interval: 1, end: { type: "date", date: "2026-12-07" } };
    expect(nextOccurrence(r, "2026-12-06", "2026-12-06")).toBe("2026-12-07");
    expect(nextOccurrence(r, "2026-12-07", "2026-12-07")).toBeNull();
  });
});

describe("occursOn", () => {
  it("never before the anchor", () => {
    expect(occursOn({ unit: "day", interval: 1 }, "2026-12-10", "2026-12-09")).toBe(false);
  });
});

describe("advanceRecurring (checking off a recurring task)", () => {
  it("daily task due today jumps to tomorrow", () => {
    expect(advanceRecurring("2026-12-05", { unit: "day", interval: 1 }, 0, TODAY)).toEqual({
      finished: false,
      due_date: "2026-12-06",
      repeat_count: 1,
      repeat: { unit: "day", interval: 1 },
    });
  });
  it("completing early moves to the occurrence after the due date, not after today", () => {
    // weekly Thursday due 12-10, done on Saturday 12-05 -> 12-17
    const a = advanceRecurring("2026-12-10", { unit: "week", interval: 1 }, 3, TODAY);
    expect(a).toEqual({ finished: false, due_date: "2026-12-17", repeat_count: 4, repeat: { unit: "week", interval: 1 } });
  });
  it("an overdue task skips missed occurrences and lands in the future", () => {
    // weekly on Thursday, due 12-03 (overdue), done on 12-05 -> 12-10
    const a = advanceRecurring("2026-12-03", { unit: "week", interval: 1 }, 0, TODAY);
    expect(a).toMatchObject({ finished: false, due_date: "2026-12-10" });
  });
  it("finishes after N occurrences", () => {
    const r: Repeat = { unit: "day", interval: 1, end: { type: "count", count: 3 } };
    expect(advanceRecurring("2026-12-05", r, 1, TODAY)).toMatchObject({ finished: false, repeat_count: 2 });
    expect(advanceRecurring("2026-12-05", r, 2, TODAY)).toMatchObject({ finished: true, repeat_count: 3 });
  });
  it("finishes when the next occurrence is past the end date", () => {
    const r: Repeat = { unit: "day", interval: 1, end: { type: "date", date: "2026-12-05" } };
    expect(advanceRecurring("2026-12-05", r, 0, TODAY)).toMatchObject({ finished: true });
  });
  it("a recurring task without due date starts from today", () => {
    expect(advanceRecurring(null, { unit: "day", interval: 2 }, 0, TODAY)).toMatchObject({
      finished: false,
      due_date: "2026-12-07",
    });
  });
});

describe("normalizeRepeat", () => {
  it("rejects garbage and clamps values", () => {
    expect(normalizeRepeat(null)).toBeNull();
    expect(normalizeRepeat({ unit: "hour" })).toBeNull();
    expect(normalizeRepeat({ unit: "day", interval: -4 })).toEqual({ unit: "day", interval: 1 });
    expect(normalizeRepeat({ unit: "week", interval: 1, weekdays: [3, 3, 9, 1] })).toEqual({
      unit: "week",
      interval: 1,
      weekdays: [1, 3],
    });
  });
});

describe("describeRepeat", () => {
  it("speaks Hebrew", () => {
    expect(describeRepeat({ unit: "day", interval: 1 })).toBe("כל יום");
    expect(describeRepeat({ unit: "day", interval: 20 })).toBe("כל 20 ימים");
    expect(describeRepeat({ unit: "week", interval: 1, weekdays: [0, 2] })).toBe("כל שבוע בימים א׳, ג׳");
    expect(describeRepeat({ unit: "month", interval: 1, monthMode: "date", dayOfMonth: 13 })).toBe("כל חודש בתאריך 13");
    expect(describeRepeat({ unit: "month", interval: 3, monthMode: "date", dayOfMonth: 7 })).toBe("כל 3 חודשים בתאריך 7");
    expect(describeRepeat({ unit: "month", interval: 1, monthMode: "last" })).toBe("כל חודש ביום האחרון בחודש");
    expect(describeRepeat({ unit: "year", interval: 1 })).toBe("כל שנה");
  });
});

describe("followDueChange", () => {
  it("moves a monthly same-date rule together with the due date", () => {
    expect(followDueChange({ unit: "month", interval: 1, dayOfMonth: 5 }, "2026-12-05", "2026-12-08")).toEqual({
      unit: "month",
      interval: 1,
      dayOfMonth: 8,
    });
  });
  it("keeps a customised monthly day", () => {
    const r = { unit: "month" as const, interval: 1, dayOfMonth: 20 };
    expect(followDueChange(r, "2026-12-05", "2026-12-08")).toBe(r);
  });
  it("leaves other rules alone", () => {
    const r = { unit: "week" as const, interval: 1, weekdays: [1] };
    expect(followDueChange(r, "2026-12-07", "2026-12-08")).toBe(r);
  });
});
