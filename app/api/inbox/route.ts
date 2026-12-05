import { clearInbox, dismissInboxItem } from "@/lib/agent/inbox-server";
import { clientIp, rateLimit } from "@/lib/guard";

/**
 * POST { id } removes one conversation item, POST { all: true } clears the list.
 * Only the server writes the inbox setting (devices just receive it with the normal sync), so removal goes through here.
 */
export async function POST(req: Request) {
  if (!(await rateLimit(`inbox:${clientIp(req)}`, 60, 10 * 60_000))) {
    return Response.json({ error: "יותר מדי בקשות, נסה שוב בעוד כמה דקות." }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as { id?: unknown; all?: unknown } | null;
  if (body?.all === true) {
    await clearInbox();
    return Response.json({ ok: true });
  }
  if (typeof body?.id === "string" && body.id.length < 80) {
    await dismissInboxItem(body.id);
    return Response.json({ ok: true });
  }
  return Response.json({ error: "בקשה לא תקינה." }, { status: 400 });
}
