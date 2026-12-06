import { timingSafeEqual } from "node:crypto";
import { kvDelete, kvGet, kvSet, sendGmail } from "@/lib/agent/external";
import { plainWithSignature, rtlHtml } from "@/lib/email-html";
import { DAY_MS, usageSince, usageTotals } from "@/lib/usage-server";
import {
  alertAction,
  balanceOf,
  buildLowBalanceAlert,
  buildReport,
  israelDay,
  parseCredits,
  parseKeyInfo,
  reportDue,
} from "@/lib/usage-report";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

async function openRouterGet(path: string, apiKey: string): Promise<unknown> {
  const res = await fetch(`https://openrouter.ai/api/v1${path}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  }).catch(() => null);
  return res?.ok ? res.json().catch(() => null) : null;
}

/**
 * Called twice a day by Vercel Cron (see vercel.json, 09:00 and 10:00 UTC) with `Authorization: Bearer CRON_SECRET`.
 * - mails a "dedicated" alert once when the money left drops to $1 or less (and re-arms after a top-up);
 * - mails the weekly spend report on Thursday at noon, Israel time (two runs so that 12:00 is reached in winter and summer time).
 * Testing: ?dry=1 only shows what would be sent, ?force=report / ?force=alert send even when not due.
 */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET?.trim()) return Response.json({ error: "CRON_SECRET is not set." }, { status: 503 });
  if (!authorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return Response.json({ error: "OPENROUTER_API_KEY is not set." }, { status: 503 });

  const url = new URL(req.url);
  const dry = url.searchParams.get("dry") === "1";
  const force = url.searchParams.get("force");
  const to = process.env.REPORT_EMAIL?.trim();
  const now = Date.now();

  const [keyJson, creditsJson] = await Promise.all([openRouterGet("/key", apiKey), openRouterGet("/credits", apiKey)]);
  const key = parseKeyInfo(keyJson);
  const credits = parseCredits(creditsJson);
  const balance = balanceOf(key, credits);
  const out: Record<string, unknown> = { dry, balance, key, credits, keyReadable: !!key, creditsReadable: !!credits, emailSet: !!to };
  let failed = false;

  async function deliver(mail: { subject: string; body: string }): Promise<boolean> {
    if (!to) {
      out.error = "REPORT_EMAIL is not set.";
      failed = true;
      return false;
    }
    try {
      await sendGmail({ to, subject: mail.subject, body: plainWithSignature(mail.body), html: rtlHtml(mail.body) });
      return true;
    } catch (e) {
      console.error("usage mail failed", e);
      out.error = e instanceof Error ? e.message : "send failed";
      failed = true;
      return false;
    }
  }

  // 1. low balance
  const alerted = !!(await kvGet("usage-alert"));
  let action = alertAction(balance.remaining, alerted);
  if (force === "alert") action = "send";
  out.alertAction = action;
  if (action === "rearm" && !dry) await kvDelete("usage-alert");
  if (action === "send") {
    const mail = buildLowBalanceAlert(balance, now);
    if (dry) out.alertPreview = mail;
    else if (await deliver(mail)) {
      if (force !== "alert") await kvSet("usage-alert", { sentAt: now });
      out.alertSent = true;
    }
  }

  // 2. weekly report
  const last = await kvGet<{ day?: string }>("usage-report");
  const due = force === "report" || reportDue(now, last?.day ?? null);
  out.reportDue = due;
  if (due) {
    const [week, prev, totals] = await Promise.all([usageSince(now - 7 * DAY_MS), usageSince(now - 14 * DAY_MS, now - 7 * DAY_MS), usageTotals()]);
    const mail = buildReport({
      nowMs: now,
      key,
      balance,
      week,
      prevWeekTotal: prev.reduce((s, r) => s + r.cost, 0),
      trackedTotal: totals.total,
      trackingSinceMs: totals.since,
      test: force === "report",
    });
    if (dry) out.reportPreview = mail;
    else if (await deliver(mail)) {
      // a test mail does not count as this week's report
      if (force !== "report") await kvSet("usage-report", { day: israelDay(now) });
      out.reportSent = true;
    }
  }

  return Response.json(out, { status: failed ? 500 : 200, headers: { "Cache-Control": "no-store" } });
}
