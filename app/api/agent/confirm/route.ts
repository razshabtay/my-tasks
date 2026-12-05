import { loadPriorityOrder, loadScopeSpaces } from "@/lib/agent/server-tasks";
import { perform, type Payload } from "@/lib/agent/tools";
import { query } from "@/lib/db";
import { checkPin, clientIp, rateLimit } from "@/lib/guard";

export const maxDuration = 60;

interface StoredPending {
  payload: Payload;
  today: string;
  spaceIds: string[];
  summary: string;
  requiresPin: boolean;
}

/** POST { id, approve, pin? } -> { message, changed }. The only place a parked action is executed. */
export async function POST(req: Request) {
  if (!(await rateLimit(`confirm:${clientIp(req)}`, 60, 10 * 60_000))) {
    return Response.json({ error: "יותר מדי בקשות, נסה שוב בעוד כמה דקות." }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as { id?: unknown; approve?: unknown; pin?: unknown } | null;
  if (!body || typeof body.id !== "string") return Response.json({ error: "בקשה לא תקינה." }, { status: 400 });

  const rows = await query<{ payload: StoredPending; created_at: number }>("SELECT payload, created_at FROM agent_pending WHERE id = $1", [body.id]);
  const row = rows[0];
  if (!row) return Response.json({ error: "הפעולה כבר טופלה או שפג תוקפה." }, { status: 404 });

  if (body.approve !== true) {
    await query("DELETE FROM agent_pending WHERE id = $1", [body.id]);
    return Response.json({ message: "בוטל. לא שיניתי כלום.", changed: false });
  }
  if (Date.now() - Number(row.created_at) > 30 * 60_000) {
    await query("DELETE FROM agent_pending WHERE id = $1", [body.id]);
    return Response.json({ error: "פג תוקף האישור (מעל 30 דקות). בקש שוב מהסוכן." }, { status: 410 });
  }

  const stored = row.payload;
  if (stored.requiresPin) {
    const pin = await checkPin(req, body.pin);
    if (pin === "unset") return Response.json({ error: "ה-PIN עוד לא הוגדר בשרת (ACTIONS_PIN)." }, { status: 503 });
    if (pin === "missing") return Response.json({ error: "צריך להזין PIN.", needPin: true }, { status: 401 });
    if (pin === "wrong") return Response.json({ error: "ה-PIN שגוי.", needPin: true }, { status: 401 });
    if (pin === "locked") return Response.json({ error: "יותר מדי ניסיונות. נסה שוב בעוד כמה דקות." }, { status: 429 });
  }

  // claim it first so a double tap cannot run it twice
  const claimed = await query("DELETE FROM agent_pending WHERE id = $1 RETURNING id", [body.id]);
  if (!claimed.length) return Response.json({ error: "הפעולה כבר טופלה." }, { status: 409 });

  try {
    const [spaces, order] = await Promise.all([loadScopeSpaces(stored.spaceIds), loadPriorityOrder()]);
    const out = await perform(stored.payload, { today: stored.today, spaces, order });
    return Response.json({ message: out.message, changed: out.changed });
  } catch (e) {
    console.error("confirm perform failed", e);
    return Response.json({ error: e instanceof Error ? e.message : "הפעולה נכשלה." }, { status: 500 });
  }
}
