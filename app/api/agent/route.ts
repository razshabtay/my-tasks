import { isDateStr, todayStr } from "@/lib/dates";
import { AgentError, cleanMessages, runAgent } from "@/lib/agent/engine";
import { loadPriorityOrder, loadScopeSpaces } from "@/lib/agent/server-tasks";
import { clientIp, rateLimit } from "@/lib/guard";

export const maxDuration = 60;

/**
 * POST { messages, scope: string[], today, tz } -> { reply, pending, changed }
 * `scope` is the list of space ids the user selected in the chat header. The server enforces it:
 * every tool only ever sees tasks of those spaces, whatever the model asks for.
 */
export async function POST(req: Request) {
  if (!(await rateLimit(`agent:${clientIp(req)}`, 40, 10 * 60_000))) {
    return Response.json({ error: "יותר מדי בקשות, נסה שוב בעוד כמה דקות." }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "בקשה לא תקינה." }, { status: 400 });

  const messages = cleanMessages(body.messages);
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return Response.json({ error: "אין הודעה לשלוח." }, { status: 400 });
  }
  const scopeIds = Array.isArray(body.scope) ? body.scope.filter((x): x is string => typeof x === "string").slice(0, 100) : [];
  const spaces = await loadScopeSpaces(scopeIds);
  if (!spaces.length) return Response.json({ error: "לא נבחר אף מרחב." }, { status: 400 });

  const today = isDateStr(body.today) ? body.today : todayStr();
  const tz = typeof body.tz === "string" && body.tz.length < 60 ? body.tz : "Asia/Jerusalem";

  try {
    const order = await loadPriorityOrder();
    const out = await runAgent({ messages, ctx: { today, spaces, order }, tz });
    return Response.json(out);
  } catch (e) {
    if (e instanceof AgentError) return Response.json({ error: e.message }, { status: e.status });
    console.error("agent failed", e);
    return Response.json({ error: "משהו השתבש בשרת." }, { status: 500 });
  }
}
