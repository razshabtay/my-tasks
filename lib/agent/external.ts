import { query } from "../db";

/* ------------------------------------------------------------------ kv */

export async function kvGet<T>(key: string): Promise<T | null> {
  const rows = await query<{ value: T }>("SELECT value FROM kv WHERE key = $1", [key]);
  return rows[0]?.value ?? null;
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  await query(
    `INSERT INTO kv (key, value, updated_at) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
    [key, JSON.stringify(value), Date.now()],
  );
}

export async function kvDelete(key: string): Promise<void> {
  await query("DELETE FROM kv WHERE key = $1", [key]);
}

/* ---------------------------------------------------------------- Grok */
// Grok Bot has no public API. The one documented way in is a routine's webhook trigger:
// POST to the routine's URL with `Authorization: Bearer <key>` and a JSON body. A 200 only means
// "accepted"; the result shows up in the Bot's own chat, never back here.

export function grokConfigured(): boolean {
  return !!process.env.GROK_WEBHOOK_URL?.trim() && !!process.env.GROK_WEBHOOK_KEY?.trim();
}

/** Botti may send things back (tasks, reminders, requests) when the app has a key for it. */
export function grokInboundConfigured(): boolean {
  return !!process.env.GROK_INBOUND_KEY?.trim();
}

/** Where Botti posts to reach the app. Never includes the key: Botti keeps that in its own standing instructions. */
function inboundUrl(): string | null {
  const base =
    process.env.APP_URL?.trim().replace(/\/+$/, "") ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return base && grokInboundConfigured() ? `${base}/api/inbound/grok` : null;
}

export async function delegateToGrok(instruction: string): Promise<{ ok: boolean; status: number }> {
  const url = process.env.GROK_WEBHOOK_URL!.trim();
  const key = process.env.GROK_WEBHOOK_KEY!.trim();
  const reply = inboundUrl();
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      instruction,
      source: "my-tasks",
      sent_at: new Date().toISOString(),
      ...(reply
        ? {
            reply_to: {
              url: reply,
              method: "POST",
              auth: "Authorization: Bearer <the my-tasks key from your standing instructions>",
              body: { message: "<a task, a reminder or a request, in Hebrew>" },
            },
          }
        : {}),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) console.error("grok webhook failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
  return { ok: res.ok, status: res.status };
}

/* --------------------------------------------------------------- Gmail */
// Direct Google OAuth with the narrowest scope: sending only (gmail.send). The app can never read the inbox.

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";

/** Public base URL of the app (for OAuth redirects). APP_URL wins; otherwise the request's own origin. */
export function appBase(req: Request): string {
  return process.env.APP_URL?.trim().replace(/\/+$/, "") || new URL(req.url).origin;
}

export function redirectUri(req: Request): string {
  return `${appBase(req)}/api/google/callback`;
}

export function gmailConfigured(): boolean {
  return !!process.env.GOOGLE_CLIENT_ID?.trim() && !!process.env.GOOGLE_CLIENT_SECRET?.trim();
}

export async function gmailConnected(): Promise<boolean> {
  if (!gmailConfigured()) return false;
  return !!(await kvGet<{ refresh_token?: string }>("google"))?.refresh_token;
}

let cachedToken: { token: string; exp: number } | null = null;

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.exp > Date.now() + 30_000) return cachedToken.token;
  const saved = await kvGet<{ refresh_token?: string }>("google");
  if (!saved?.refresh_token) throw new Error("Gmail עוד לא מחובר");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
      client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
      refresh_token: saved.refresh_token,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !json.access_token) {
    console.error("google token refresh failed", res.status, json.error);
    throw new Error("החיבור ל-Gmail פג תוקף. צריך לחבר מחדש.");
  }
  cachedToken = { token: json.access_token, exp: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return json.access_token;
}

const b64 = (s: string) => Buffer.from(s, "utf-8").toString("base64");
const b64url = (s: string) => b64(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function isEmail(s: string): boolean {
  return /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(s) && s.length <= 254;
}

const wrap76 = (s: string) => (b64(s).match(/.{1,76}/g) ?? []).join("\r\n");

/** With `html`, the mail carries both versions (plain text for clients that cannot show HTML); without it, plain text only. */
export async function sendGmail(input: { to: string; subject: string; body: string; html?: string }): Promise<void> {
  const { to, subject, body, html } = input;
  if (!isEmail(to)) throw new Error("כתובת המייל לא תקינה");
  const head = [`To: ${to}`, `Subject: =?UTF-8?B?${b64(subject.replace(/[\r\n]+/g, " "))}?=`, "MIME-Version: 1.0"];
  let raw: string;
  if (html) {
    const boundary = `mt_${crypto.randomUUID().replace(/-/g, "")}`;
    const part = (type: string, text: string) =>
      [`--${boundary}`, `Content-Type: ${type}; charset="UTF-8"`, "Content-Transfer-Encoding: base64", "", wrap76(text)].join("\r\n");
    raw =
      [...head, `Content-Type: multipart/alternative; boundary="${boundary}"`].join("\r\n") +
      "\r\n\r\n" +
      [part("text/plain", body), part("text/html", html), `--${boundary}--`, ""].join("\r\n");
  } else {
    raw = [...head, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64"].join("\r\n") + "\r\n\r\n" + wrap76(body);
  }
  const token = await accessToken();
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: b64url(raw) }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    console.error("gmail send failed", res.status, (await res.text().catch(() => "")).slice(0, 400));
    throw new Error("שליחת המייל נכשלה");
  }
}
