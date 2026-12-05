import { appBase, gmailConfigured, kvDelete, kvGet, kvSet, redirectUri } from "@/lib/agent/external";

export const dynamic = "force-dynamic";

function back(req: Request, result: "connected" | "error") {
  return Response.redirect(`${appBase(req)}/?google=${result}`, 302);
}

/** Google sends the user back here with ?code&state. The state must be one we issued in the last 10 minutes. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!gmailConfigured() || !code || !state || !/^[a-f0-9]{48}$/.test(state)) return back(req, "error");

  const saved = await kvGet<{ at: number }>(`google_state:${state}`);
  await kvDelete(`google_state:${state}`);
  if (!saved || Date.now() - saved.at > 10 * 60_000) return back(req, "error");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
      client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
      redirect_uri: redirectUri(req),
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as { refresh_token?: string; error?: string } | null;
  if (!res?.ok || !json?.refresh_token) {
    console.error("google code exchange failed", res?.status, json?.error);
    return back(req, "error");
  }
  await kvSet("google", { refresh_token: json.refresh_token, connected_at: Date.now() });
  return back(req, "connected");
}
