import { randomBytes } from "node:crypto";
import { GMAIL_SCOPE, gmailConfigured, kvSet, redirectUri } from "@/lib/agent/external";
import { checkPin } from "@/lib/guard";

export const dynamic = "force-dynamic";

/** POST { pin } -> { url }. The PIN travels in the body (never in a URL); the page then navigates to Google's consent screen. */
export async function POST(req: Request) {
  if (!gmailConfigured()) {
    return Response.json({ error: "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET עוד לא הוגדרו בשרת." }, { status: 503 });
  }
  const body = (await req.json().catch(() => null)) as { pin?: unknown } | null;
  const pin = await checkPin(req, body?.pin);
  if (pin === "unset") return Response.json({ error: "ה-PIN עוד לא הוגדר בשרת (ACTIONS_PIN)." }, { status: 503 });
  if (pin === "missing") return Response.json({ error: "צריך להזין PIN.", needPin: true }, { status: 401 });
  if (pin === "wrong") return Response.json({ error: "ה-PIN שגוי.", needPin: true }, { status: 401 });
  if (pin === "locked") return Response.json({ error: "יותר מדי ניסיונות. נסה שוב בעוד כמה דקות." }, { status: 429 });

  const state = randomBytes(24).toString("hex");
  await kvSet(`google_state:${state}`, { at: Date.now() });
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return Response.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
}
