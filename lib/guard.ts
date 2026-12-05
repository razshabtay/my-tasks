import { timingSafeEqual } from "node:crypto";
import { query } from "./db";

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
}

/**
 * Fixed-window rate limit kept in Postgres (serverless instances share no memory).
 * Returns true when the call is allowed.
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
  const rows = await query<{ count: number }>(
    `INSERT INTO rate_limits (key, window_start, count) VALUES ($1, $2, 1)
     ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
     RETURNING count`,
    [key, windowStart],
  );
  // opportunistic cleanup of old windows
  if (Math.random() < 0.02) void query("DELETE FROM rate_limits WHERE window_start < $1", [Date.now() - 86_400_000]).catch(() => {});
  return (rows[0]?.count ?? 1) <= limit;
}

/** Checks the PIN sent with an external-action request. Wrong guesses are rate limited per IP. */
export async function checkPin(req: Request, pin: unknown): Promise<"ok" | "missing" | "wrong" | "locked" | "unset"> {
  const expected = process.env.ACTIONS_PIN?.trim();
  if (!expected) return "unset";
  const ip = clientIp(req);
  if (typeof pin !== "string" || !pin) return "missing";
  const a = Buffer.from(pin.trim());
  const b = Buffer.from(expected);
  const same = a.length === b.length && timingSafeEqual(a, b);
  if (same) return "ok";
  const allowed = await rateLimit(`pin:${ip}`, 5, 10 * 60_000);
  return allowed ? "wrong" : "locked";
}
