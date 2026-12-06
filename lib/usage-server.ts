import { after } from "next/server";
import { query } from "./db";
import { parseUsage, type UsageRow } from "./usage-report";

export const DAY_MS = 86_400_000;

export async function recordUsage(feature: string, model: string, usage: unknown): Promise<void> {
  const u = parseUsage(usage);
  if (!u) return;
  await query("INSERT INTO ai_usage (ts, feature, model, cost, prompt_tokens, completion_tokens) VALUES ($1,$2,$3,$4,$5,$6)", [
    Date.now(),
    feature.slice(0, 40),
    model.slice(0, 120),
    u.cost,
    u.promptTokens,
    u.completionTokens,
  ]);
}

/** Remembers what an AI call cost, after the answer was already sent (never slows or breaks the request). */
export function trackUsage(feature: string, model: string, usage: unknown): void {
  const run = () => recordUsage(feature, model, usage).catch((e) => console.error("usage not recorded", e));
  try {
    after(run);
  } catch {
    void run();
  }
}

/** Spend per feature and model since `fromMs`. */
export async function usageSince(fromMs: number, toMs: number = Date.now() + DAY_MS): Promise<UsageRow[]> {
  return query<UsageRow>(
    `SELECT feature, model, COALESCE(SUM(cost), 0)::float8 AS cost, COUNT(*)::int AS calls
       FROM ai_usage WHERE ts >= $1 AND ts < $2 GROUP BY feature, model ORDER BY cost DESC`,
    [fromMs, toMs],
  );
}

export async function usageTotals(): Promise<{ total: number; since: number | null }> {
  const rows = await query<{ total: number; since: number | null }>("SELECT COALESCE(SUM(cost), 0)::float8 AS total, MIN(ts) AS since FROM ai_usage");
  return { total: rows[0]?.total ?? 0, since: rows[0]?.since ?? null };
}
