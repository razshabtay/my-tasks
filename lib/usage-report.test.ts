import { describe, expect, it } from "vitest";
import {
  alertAction,
  balanceOf,
  buildLowBalanceAlert,
  buildReport,
  fmtUsd,
  israelDay,
  israelHour,
  parseCredits,
  parseKeyInfo,
  parseUsage,
  reportDue,
} from "./usage-report";

// Sunday 2026-12-06 09:00 in Israel (UTC+2 in winter)
const SUNDAY = Date.UTC(2026, 11, 6, 7, 0);

describe("usage report helpers", () => {
  it("reads OpenRouter's key and credits answers, and ignores junk", () => {
    expect(parseKeyInfo({ data: { usage: 11.5, limit: 50, limit_remaining: 38.5 } })).toEqual({ usage: 11.5, limit: 50, remaining: 38.5 });
    expect(parseKeyInfo({ data: { usage: 3, limit: null, limit_remaining: null } })).toEqual({ usage: 3, limit: null, remaining: null });
    expect(parseKeyInfo({ data: {} })).toBeNull();
    expect(parseKeyInfo(null)).toBeNull();
    expect(parseCredits({ data: { total_credits: 20, total_usage: 4.5 } })).toEqual({ total: 20, used: 4.5 });
    expect(parseCredits({ error: "forbidden" })).toBeNull();
    expect(parseUsage({ cost: 0.0012, prompt_tokens: 243.4, completion_tokens: 20 })).toEqual({ cost: 0.0012, promptTokens: 243, completionTokens: 20 });
    expect(parseUsage({ cost: "x", prompt_tokens: -3 })).toEqual({ cost: 0, promptTokens: 0, completionTokens: 0 });
    expect(parseUsage(undefined)).toBeNull();
  });

  it("takes the limit that runs out first", () => {
    const key = { usage: 11.5, limit: 50, remaining: 38.5 };
    expect(balanceOf(key, null)).toEqual({ remaining: 38.5, of: 50, source: "key" });
    expect(balanceOf(key, { total: 20, used: 15 })).toEqual({ remaining: 5, of: 20, source: "account" });
    expect(balanceOf(null, { total: 20, used: 4 })).toEqual({ remaining: 16, of: 20, source: "account" });
    expect(balanceOf({ usage: 1, limit: null, remaining: null }, null)).toEqual({ remaining: null, of: null, source: null });
  });

  it("alerts once at one dollar and re-arms after a top-up", () => {
    expect(alertAction(1, false)).toBe("send");
    expect(alertAction(0.4, false)).toBe("send");
    expect(alertAction(1.01, false)).toBe("none");
    expect(alertAction(0.4, true)).toBe("none");
    expect(alertAction(1.2, true)).toBe("none"); // not topped up enough yet
    expect(alertAction(20, true)).toBe("rearm");
    expect(alertAction(null, false)).toBe("none");
  });

  it("knows the hour in Israel, winter and summer", () => {
    expect(israelHour(Date.UTC(2026, 11, 10, 10, 0))).toBe(12); // UTC+2
    expect(israelHour(Date.UTC(2026, 6, 9, 9, 0))).toBe(12); // UTC+3 (summer time)
    expect(israelHour(Date.UTC(2026, 11, 9, 22, 30))).toBe(0); // just after midnight, never 24
  });

  it("sends the report on Thursday from noon, once, or the day after if it was missed", () => {
    const thuNoon = Date.UTC(2026, 11, 10, 10, 0); // Thursday 12:00 Israel
    const thuMorning = Date.UTC(2026, 11, 10, 9, 0); // Thursday 11:00 Israel
    const fri = Date.UTC(2026, 11, 11, 10, 0);
    const sun = Date.UTC(2026, 11, 13, 10, 0);
    expect(israelDay(thuNoon)).toBe("2026-12-10");
    expect(reportDue(thuMorning, null)).toBe(false); // the first run of the day, before noon in winter
    expect(reportDue(thuNoon, null)).toBe(true);
    expect(reportDue(thuNoon, "2026-12-03")).toBe(true);
    expect(reportDue(thuNoon, "2026-12-10")).toBe(false); // already sent today (the second run)
    expect(reportDue(fri, "2026-12-10")).toBe(false);
    expect(reportDue(fri, "2026-12-03")).toBe(true); // last Thursday's mail was the last one, and this Thursday's never went out
    expect(reportDue(Date.UTC(2026, 11, 4, 10, 0), "2026-12-03")).toBe(false); // the day after a report
    expect(reportDue(sun, null)).toBe(false);
    expect(reportDue(Date.UTC(2026, 6, 9, 9, 5), "2026-07-02")).toBe(true); // summer: the first run is already 12:05
  });

  it("formats money", () => {
    expect(fmtUsd(38.4231)).toBe("$38.42");
    expect(fmtUsd(0.3128)).toBe("$0.313");
    expect(fmtUsd(0.00128)).toBe("$0.0013");
    expect(fmtUsd(0.08)).toBe("$0.080");
    expect(fmtUsd(0)).toBe("$0.00");
  });

  it("writes the weekly report with what was spent on what", () => {
    const { subject, body } = buildReport({
      nowMs: SUNDAY,
      key: { usage: 11.58, limit: 50, remaining: 38.42 },
      balance: { remaining: 38.42, of: 50, source: "key" },
      week: [
        { feature: "agent", model: "openai/gpt-6-luna", cost: 0.31, calls: 45 },
        { feature: "transcribe", model: "google/gemini-2.5-flash-lite", cost: 0.08, calls: 120 },
      ],
      prevWeekTotal: 0.3,
      trackedTotal: 0.5,
      trackingSinceMs: Date.UTC(2026, 11, 1),
    });
    expect(subject).toContain("$0.390");
    expect(subject).toContain("$38.42");
    expect(body).toContain("נשאר: $38.42 מתוך $50.00 (77%)");
    expect(body).toContain("הוצאת עד היום, בסך הכל: $11.58");
    expect(body).toContain("- שיחות עם עוזרי: $0.310 (45 קריאות למודל)");
    expect(body).toContain("- תמלול הקלטות (מיקרופון): $0.080 (120 הקלטות)");
    expect(body).toContain("- openai/gpt-6-luna: $0.310");
    expect(body).toContain("בשבוע שלפניו: $0.300");
    expect(body).toMatch(/עוד כ-\d+ ימים/);
    expect(body).toContain("הפירוט לפי נושא נספר מ-01/12/2026");
    expect(body).toContain("$11.08");
  });

  it("marks a test mail and says when the next report comes", () => {
    const input = {
      nowMs: SUNDAY,
      key: null,
      balance: { remaining: 4.8, of: 5, source: "account" as const },
      week: [],
      prevWeekTotal: 0,
      trackedTotal: 0,
      trackingSinceMs: null,
    };
    const real = buildReport(input);
    const test = buildReport({ ...input, test: true });
    expect(real.subject.startsWith("בדיקה")).toBe(false);
    expect(test.subject.startsWith("בדיקה: ")).toBe(true);
    expect(test.body).toContain("זה מייל בדיקה");
    expect(real.body).not.toContain("זה מייל בדיקה");
    expect(real.body).toContain("יום חמישי ב-12:00");
  });

  it("copes with a quiet week and an unknown balance", () => {
    const { body } = buildReport({
      nowMs: SUNDAY,
      key: null,
      balance: { remaining: null, of: null, source: null },
      week: [],
      prevWeekTotal: 0,
      trackedTotal: 0,
      trackingSinceMs: null,
    });
    expect(body).toContain("לא ניתן לחשב");
    expect(body).toContain("לא היו קריאות ל-AI בשבוע הזה");
  });

  it("writes the low-balance alert with the right place to top up", () => {
    const key = buildLowBalanceAlert({ remaining: 0.83, of: 50, source: "key" }, SUNDAY);
    expect(key.subject).toContain("$0.830");
    expect(key.body).toContain("openrouter.ai/settings/keys");
    const acc = buildLowBalanceAlert({ remaining: 0.2, of: 20, source: "account" }, SUNDAY);
    expect(acc.body).toContain("openrouter.ai/settings/credits");
  });
});
