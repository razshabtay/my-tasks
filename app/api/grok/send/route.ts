import { delegateToGrok, grokConfigured } from "@/lib/agent/external";
import { addInboxItem } from "@/lib/agent/inbox-server";
import { checkPin, clientIp, rateLimit } from "@/lib/guard";

/** POST { message, pin } -> { ok }. The user writes to Botti directly from the app. Needs the PIN, like every outward action. */
export async function POST(req: Request) {
  if (!(await rateLimit(`grok-send:${clientIp(req)}`, 20, 10 * 60_000))) {
    return Response.json({ error: "יותר מדי בקשות, נסה שוב בעוד כמה דקות." }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as { message?: unknown; pin?: unknown } | null;
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 2000) : "";
  if (!message) return Response.json({ error: "אין מה לשלוח." }, { status: 400 });
  if (!grokConfigured()) return Response.json({ error: "החיבור לבוטי עוד לא הוגדר בשרת." }, { status: 503 });

  const pin = await checkPin(req, body?.pin);
  if (pin === "unset") return Response.json({ error: "ה-PIN עוד לא הוגדר בשרת (ACTIONS_PIN)." }, { status: 503 });
  if (pin === "missing") return Response.json({ error: "צריך להזין PIN.", needPin: true }, { status: 401 });
  if (pin === "wrong") return Response.json({ error: "ה-PIN שגוי.", needPin: true }, { status: 401 });
  if (pin === "locked") return Response.json({ error: "יותר מדי ניסיונות. נסה שוב בעוד כמה דקות." }, { status: 429 });

  try {
    const res = await delegateToGrok(message);
    if (!res.ok) return Response.json({ error: "בוטי לא קיבל את ההודעה. נסה שוב עוד רגע." }, { status: 502 });
  } catch (e) {
    console.error("grok send failed", e);
    return Response.json({ error: "השליחה לבוטי נכשלה." }, { status: 502 });
  }
  await addInboxItem({ direction: "out", text: message }).catch((e) => console.error("inbox write failed", e));
  return Response.json({ ok: true });
}
