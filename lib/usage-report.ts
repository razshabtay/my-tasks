import { AGENT_NAME } from "./agentName";
import { diffDays, weekday } from "./dates";

/** Pure helpers for the weekly AI-spend email and the low-balance alert (no network, no database). */

/** The alert goes out when the money left drops to this much or less. */
export const LOW_BALANCE_USD = 1;
/** After an alert, the next one waits until the balance was topped up above this. */
export const REARM_USD = 1.5;
export const REPORT_TZ = "Asia/Jerusalem";

export interface KeyInfo {
  /** everything this key ever spent, in USD */
  usage: number;
  /** the key's own spending cap, if it has one */
  limit: number | null;
  /** what is left under that cap */
  remaining: number | null;
}

export interface Credits {
  total: number;
  used: number;
}

export interface Balance {
  /** the money still available, the smaller of the key's cap and the account's credit; null when neither is known */
  remaining: number | null;
  /** the amount that remaining is measured against (the cap, or the credit bought) */
  of: number | null;
  /** which of the two limits is the one that runs out first */
  source: "key" | "account" | null;
}

export interface UsageRow {
  feature: string;
  model: string;
  cost: number;
  calls: number;
}

const finite = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** OpenRouter's GET /api/v1/key answer: { data: { usage, limit, limit_remaining, ... } } */
export function parseKeyInfo(json: unknown): KeyInfo | null {
  const d = (json as { data?: Record<string, unknown> } | null)?.data;
  const usage = finite(d?.usage);
  if (!d || usage === null) return null;
  return { usage, limit: finite(d.limit), remaining: finite(d.limit_remaining) };
}

/** OpenRouter's GET /api/v1/credits answer: { data: { total_credits, total_usage } } */
export function parseCredits(json: unknown): Credits | null {
  const d = (json as { data?: Record<string, unknown> } | null)?.data;
  const total = finite(d?.total_credits);
  const used = finite(d?.total_usage);
  return total !== null && used !== null ? { total, used } : null;
}

export function balanceOf(key: KeyInfo | null, credits: Credits | null): Balance {
  const options: { remaining: number; of: number | null; source: "key" | "account" }[] = [];
  if (key?.remaining != null) options.push({ remaining: key.remaining, of: key.limit, source: "key" });
  if (credits) options.push({ remaining: credits.total - credits.used, of: credits.total, source: "account" });
  if (!options.length) return { remaining: null, of: null, source: null };
  return options.reduce((a, b) => (b.remaining < a.remaining ? b : a));
}

/** What the usage object of an OpenRouter answer says about this call. */
export function parseUsage(usage: unknown): { cost: number; promptTokens: number; completionTokens: number } | null {
  const u = usage as Record<string, unknown> | null;
  if (!u || typeof u !== "object") return null;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);
  return { cost: n(u.cost), promptTokens: Math.round(n(u.prompt_tokens)), completionTokens: Math.round(n(u.completion_tokens)) };
}

/** 'YYYY-MM-DD' of that moment in Israel. */
export function israelDay(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: REPORT_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/** The report goes out on Thursday at noon, Israel time. */
export const REPORT_WEEKDAY = 4;
export const REPORT_HOUR = 12;

/** 0-23 in Israel. */
export function israelHour(ms: number): number {
  const h = new Intl.DateTimeFormat("en-GB", { timeZone: REPORT_TZ, hour: "2-digit", hourCycle: "h23" }).format(new Date(ms));
  return Number(h) % 24;
}

/**
 * True from Thursday 12:00 (once that day), or on any later day once more than a week has passed since the last report
 * (the Thursday one failed). The cron job calls this twice a day, so the winter/summer clock change never misses the hour.
 */
export function reportDue(nowMs: number, lastDay: string | null): boolean {
  if (israelHour(nowMs) < REPORT_HOUR) return false;
  const today = israelDay(nowMs);
  if (lastDay === today) return false;
  if (weekday(today) === REPORT_WEEKDAY) return true;
  return lastDay !== null && diffDays(today, lastDay) >= 8;
}

/** "send": balance is low and no alert went out yet; "rearm": it was topped up; "none": nothing to do. */
export function alertAction(remaining: number | null, alreadyAlerted: boolean): "send" | "rearm" | "none" {
  if (remaining === null) return "none";
  if (remaining <= LOW_BALANCE_USD && !alreadyAlerted) return "send";
  if (remaining > REARM_USD && alreadyAlerted) return "rearm";
  return "none";
}

export function fmtUsd(n: number): string {
  const v = Math.abs(n);
  const digits = v === 0 ? 2 : v >= 1 ? 2 : v >= 0.01 ? 3 : 4;
  return `${n < 0 ? "-" : ""}$${v.toFixed(digits)}`;
}

const FEATURE_LABEL: Record<string, { name: string; unit: string }> = {
  agent: { name: `שיחות עם ${AGENT_NAME}`, unit: "קריאות למודל" },
  transcribe: { name: "תמלול הקלטות (מיקרופון)", unit: "הקלטות" },
  botti: { name: "הודעות שבאו מבוטי", unit: "קריאות למודל" },
};

function dayLabel(day: string): string {
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}`;
}

export interface ReportInput {
  nowMs: number;
  key: KeyInfo | null;
  balance: Balance;
  /** the last 7 days, per feature and model */
  week: UsageRow[];
  /** spend in the 7 days before that */
  prevWeekTotal: number;
  /** all spend the app itself recorded, and when it started recording */
  trackedTotal: number;
  trackingSinceMs: number | null;
  /** a test mail: says so in the subject */
  test?: boolean;
}

export function buildReport(i: ReportInput): { subject: string; body: string } {
  const weekTotal = i.week.reduce((s, r) => s + r.cost, 0);
  const lines: string[] = [];
  if (i.test) lines.push("זה מייל בדיקה. הדוח האמיתי יגיע כל יום חמישי ב-12:00.", "");
  lines.push(`דוח שבועי: כמה עולה ה-AI של "המשימות שלי"`, dayLabel(israelDay(i.nowMs)), "");

  const b = i.balance;
  if (b.remaining !== null) {
    const pct = b.of && b.of > 0 ? ` מתוך ${fmtUsd(b.of)} (${Math.max(0, Math.round((b.remaining / b.of) * 100))}%)` : "";
    lines.push(`נשאר: ${fmtUsd(b.remaining)}${pct}`);
    lines.push(b.source === "key" ? "(זו המגבלה שהוגדרה למפתח של האפליקציה ב-OpenRouter)" : "(זו היתרה בחשבון OpenRouter)");
  } else {
    lines.push("נשאר: לא ניתן לחשב (אין מגבלה על המפתח וליתרת החשבון אין גישה)");
  }
  const spentAll = i.key?.usage ?? i.trackedTotal;
  lines.push(`הוצאת עד היום, בסך הכל: ${fmtUsd(spentAll)}`, "");

  lines.push(`ב-7 הימים האחרונים: ${fmtUsd(weekTotal)} (בשבוע שלפניו: ${fmtUsd(i.prevWeekTotal)})`);
  if (i.week.length) {
    const byFeature = new Map<string, { cost: number; calls: number }>();
    for (const r of i.week) {
      const f = byFeature.get(r.feature) ?? { cost: 0, calls: 0 };
      f.cost += r.cost;
      f.calls += r.calls;
      byFeature.set(r.feature, f);
    }
    lines.push("", "על מה:");
    for (const [feature, f] of [...byFeature].sort((a, b2) => b2[1].cost - a[1].cost)) {
      const l = FEATURE_LABEL[feature] ?? { name: feature, unit: "קריאות" };
      lines.push(`- ${l.name}: ${fmtUsd(f.cost)} (${f.calls} ${l.unit})`);
    }
    const byModel = new Map<string, number>();
    for (const r of i.week) byModel.set(r.model, (byModel.get(r.model) ?? 0) + r.cost);
    lines.push("", "לפי מודל:");
    for (const [model, cost] of [...byModel].sort((a, b2) => b2[1] - a[1])) lines.push(`- ${model}: ${fmtUsd(cost)}`);
  } else {
    lines.push("לא היו קריאות ל-AI בשבוע הזה.");
  }

  if (b.remaining !== null && weekTotal > 0) {
    const perDay = weekTotal / 7;
    const days = Math.floor(b.remaining / perDay);
    lines.push("", `בקצב של השבוע האחרון (${fmtUsd(perDay)} ליום) היתרה תספיק ל${days > 730 ? "יותר משנתיים" : `עוד כ-${days} ימים`}.`);
  }

  if (i.trackingSinceMs) {
    const gap = i.key ? i.key.usage - i.trackedTotal : 0;
    lines.push("", `הפירוט לפי נושא נספר מ-${dayLabel(israelDay(i.trackingSinceMs))}.` + (gap > 0.005 ? ` עוד ${fmtUsd(gap)} הוצאו לפני כן או בבדיקות ולא מסווגים.` : ""));
  }

  lines.push("", "הדוח הבא יישלח ביום חמישי ב-12:00. אם יישאר דולר אחד או פחות, תקבל מייל התראה נפרד.");
  const subject = `דוח AI שבועי: הוצאת ${fmtUsd(weekTotal)} השבוע${b.remaining !== null ? `, נשארו ${fmtUsd(b.remaining)}` : ""}`;
  return { subject: i.test ? `בדיקה: ${subject}` : subject, body: lines.join("\n") };
}

export function buildLowBalanceAlert(b: Balance, nowMs: number): { subject: string; body: string } {
  const left = b.remaining !== null ? fmtUsd(Math.max(0, b.remaining)) : "פחות מדולר";
  const where =
    b.source === "key"
      ? "מגבלת המפתח של האפליקציה ב-OpenRouter. כדי להמשיך אפשר להגדיל אותה: https://openrouter.ai/settings/keys"
      : "היתרה בחשבון OpenRouter. כדי להמשיך צריך להוסיף יתרה: https://openrouter.ai/settings/credits";
  return {
    subject: `התראה: נשאר רק ${left} ל-AI של "המשימות שלי"`,
    body: [
      `התראה: נשאר רק ${left}.`,
      "",
      `כשזה ייגמר, הסוכן והתמלול של האפליקציה יפסיקו לעבוד (שאר האפליקציה ממשיכה כרגיל).`,
      `זו ${where}`,
      "",
      `נבדק ב-${dayLabel(israelDay(nowMs))}. המייל הזה נשלח פעם אחת, ואם תוסיף יתרה ההתראה תתחדש.`,
    ].join("\n"),
  };
}
