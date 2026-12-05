import { timingSafeEqual } from "node:crypto";
import { AgentError, runAgent } from "@/lib/agent/engine";
import { grokInboundConfigured } from "@/lib/agent/external";
import { addInboxItem } from "@/lib/agent/inbox-server";
import { loadPriorityOrder, loadScopeSpaces } from "@/lib/agent/server-tasks";
import { clientIp, rateLimit } from "@/lib/guard";

export const maxDuration = 60;

/** Today's date in Israel. The server runs in UTC, so the date has to be computed for the user's own zone. */
function israelToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function keyOk(header: string | null): boolean {
  const expected = process.env.GROK_INBOUND_KEY?.trim();
  if (!expected || !header) return false;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return false;
  const a = Buffer.from(m[1].trim());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Botti (the user's Grok Bot) talks back here. POST { message } with `Authorization: Bearer <GROK_INBOUND_KEY>`.
 * Tasks and reminders are added by themselves; anything else is parked for the user's approval (with the PIN).
 * The reply only says how many things were added and how many wait: no task text, no ids.
 */
export async function POST(req: Request) {
  if (!grokInboundConfigured()) return Response.json({ error: "not enabled" }, { status: 503 });
  const ip = clientIp(req);
  // wrong keys are throttled hard so the key cannot be guessed; right ones are throttled loosely
  if (!keyOk(req.headers.get("authorization"))) {
    const allowed = await rateLimit(`inbound-bad:${ip}`, 10, 10 * 60_000);
    return Response.json({ error: "unauthorized" }, { status: allowed ? 401 : 429 });
  }
  if (!(await rateLimit("inbound-ok", 60, 10 * 60_000))) return Response.json({ error: "too many requests" }, { status: 429 });

  const body = (await req.json().catch(() => null)) as { message?: unknown } | null;
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 4000) : "";
  if (!message) return Response.json({ error: "message is required" }, { status: 400 });

  const spaces = await loadScopeSpaces([]);
  if (!spaces.length) return Response.json({ error: "no spaces" }, { status: 409 });

  try {
    const order = await loadPriorityOrder();
    const out = await runAgent({
      messages: [{ role: "user", content: `הודעה מבוטי:\n${message}` }],
      ctx: { today: israelToday(), spaces, order, source: "grok" },
      tz: "Asia/Jerusalem",
    });
    await addInboxItem({ direction: "in", text: message, added: out.added, reply: out.reply, pending: out.pending });
    return Response.json({ ok: true, added: out.added.length, awaiting: out.pending.length });
  } catch (e) {
    if (e instanceof AgentError) {
      // still keep what Botti said, so the user can see it even though the agent could not handle it
      await addInboxItem({ direction: "in", text: message, reply: "לא הצלחתי לטפל בהודעה הזאת אוטומטית." }).catch(() => {});
      return Response.json({ error: e.message }, { status: e.status });
    }
    console.error("inbound grok failed", e);
    return Response.json({ error: "server error" }, { status: 500 });
  }
}
