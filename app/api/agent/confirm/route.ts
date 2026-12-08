import { setPendingState } from "@/lib/agent/inbox-server";
import { loadPriorityOrder, loadScopeSpaces } from "@/lib/agent/server-tasks";
import { perform, type Payload } from "@/lib/agent/tools";
import { AGENT_NAME } from "@/lib/agentName";
import { query } from "@/lib/db";
import { checkPin, clientIp, rateLimit } from "@/lib/guard";

export const maxDuration = 60;

interface StoredPending {
  payload: Payload;
  today: string;
  spaceIds: string[];
  summary: string;
  requiresPin: boolean;
  /** how long the approval stays valid (Botti's requests live longer than the chat's) */
  ttlMs?: number;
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

  const stored = row.payload;
  // the inbox shows what happened to a request that came from Botti; it is best-effort and never blocks the answer
  const note = (state: "approved" | "rejected" | "expired", message?: string) =>
    setPendingState(body.id as string, state, message).catch((e) => console.error("inbox update failed", e));

  if (body.approve !== true) {
    await query("DELETE FROM agent_pending WHERE id = $1", [body.id]);
    await note("rejected");
    return Response.json({ message: "בוטל. לא שיניתי כלום.", changed: false });
  }
  const ttl = stored.ttlMs ?? 30 * 60_000;
  if (Date.now() - Number(row.created_at) > ttl) {
    await query("DELETE FROM agent_pending WHERE id = $1", [body.id]);
    await note("expired");
    return Response.json({ error: stored.ttlMs ? "פג תוקף האישור. בקש מבוטי שוב." : `פג תוקף האישור (מעל 30 דקות). בקש שוב מ${AGENT_NAME}.` }, { status: 410 });
  }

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
    await note("approved", out.message);
    return Response.json({ message: out.message, changed: out.changed });
  } catch (e) {
    console.error("confirm perform failed", e);
    return Response.json({ error: e instanceof Error ? e.message : "הפעולה נכשלה." }, { status: 500 });
  }
}
