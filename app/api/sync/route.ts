import { applyChanges, pullChanges } from "@/lib/sync-server";
import type { SyncPayload } from "@/lib/types";

export const maxDuration = 30;

/**
 * POST { since: number, changes?: SyncPayload } -> applies the client's changes (last-write-wins)
 * and returns everything newer than `since`. Passing no changes is a plain pull.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { since?: unknown; changes?: SyncPayload } | null;
  if (!body) return Response.json({ error: "bad request" }, { status: 400 });
  const since = typeof body.since === "number" && body.since >= 0 ? body.since : 0;
  try {
    if (body.changes) await applyChanges(body.changes);
    const pulled = await pullChanges(since);
    return Response.json(pulled, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("sync failed", e);
    return Response.json({ error: "sync failed" }, { status: 500 });
  }
}
