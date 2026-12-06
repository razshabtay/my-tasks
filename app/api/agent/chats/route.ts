import { sanitizeChat, sanitizeRemovals, type Chat } from "@/lib/agent-chats";
import { listChats, saveChats } from "@/lib/agent/chats-server";
import { clientIp, rateLimit } from "@/lib/guard";

export const dynamic = "force-dynamic";

const MAX_BODY = 1_500_000;
const MAX_PER_CALL = 12;

function parseBody(text: string): { chats?: unknown; removed?: unknown } | null {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" ? (v as { chats?: unknown; removed?: unknown }) : null;
  } catch {
    return null;
  }
}

/** The agent's saved conversations, so a device can show the ones that were held on another device. */
export async function GET(req: Request) {
  if (!(await rateLimit(`chats:${clientIp(req)}`, 120, 10 * 60_000))) {
    return Response.json({ error: "יותר מדי בקשות, נסה שוב בעוד כמה דקות." }, { status: 429 });
  }
  return Response.json(await listChats(), { headers: { "Cache-Control": "no-store" } });
}

/** POST { chats, removed }: stores conversations this device changed and the ones it deleted. */
export async function POST(req: Request) {
  if (!(await rateLimit(`chats:${clientIp(req)}`, 120, 10 * 60_000))) {
    return Response.json({ error: "יותר מדי בקשות, נסה שוב בעוד כמה דקות." }, { status: 429 });
  }
  const text = await req.text();
  if (text.length > MAX_BODY) return Response.json({ error: "הבקשה גדולה מדי." }, { status: 413 });
  const body = parseBody(text);
  if (!body) return Response.json({ error: "בקשה לא תקינה." }, { status: 400 });
  const chats = (Array.isArray(body.chats) ? body.chats.slice(0, MAX_PER_CALL) : []).map(sanitizeChat).filter((c): c is Chat => !!c);
  await saveChats(chats, sanitizeRemovals(body.removed));
  return Response.json({ ok: true });
}
