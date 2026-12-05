import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { transaction } from "../db";
import { INBOX_KEY, INBOX_MAX, readInbox, type InboxItem, type InboxPending, type InboxPendingState } from "../inbox";

/**
 * Read-modify-write of the inbox setting. The server is its only writer; the advisory lock serialises
 * writers (the settings row may not exist yet, so there is nothing to lock with FOR UPDATE on the first write).
 */
async function mutate(fn: (items: InboxItem[]) => InboxItem[]): Promise<void> {
  await transaction(async (c: PoolClient) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('inbox'))");
    const { rows } = await c.query<{ value: unknown; updated_at: number }>("SELECT value, updated_at FROM settings WHERE key = $1", [INBOX_KEY]);
    const before = readInbox(rows[0]?.value);
    const next = fn(before).slice(0, INBOX_MAX);
    if (JSON.stringify(next) === JSON.stringify(before)) return; // nothing changed: do not wake every device for nothing
    const updatedAt = Math.max(Date.now(), Number(rows[0]?.updated_at ?? 0) + 1);
    await c.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2::jsonb, $3)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at, seq = nextval('sync_seq')`,
      [INBOX_KEY, JSON.stringify(next), updatedAt],
    );
  });
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export async function addInboxItem(input: {
  direction: InboxItem["direction"];
  text: string;
  added?: string[];
  reply?: string;
  pending?: Omit<InboxPending, "state" | "message">[];
}): Promise<void> {
  const item: InboxItem = {
    id: randomUUID(),
    direction: input.direction,
    text: clip(input.text.trim(), 1500),
    added: (input.added ?? []).slice(0, 10).map((t) => clip(t, 120)),
    ...(input.reply ? { reply: clip(input.reply.trim(), 400) } : {}),
    pending: (input.pending ?? []).slice(0, 10).map((p) => ({
      id: p.id,
      tool: p.tool,
      summary: clip(p.summary, 200),
      count: p.count,
      preview: p.preview.slice(0, 6).map((l) => clip(l, 100)),
      requiresPin: p.requiresPin,
      state: "waiting" as const,
    })),
    created_at: Date.now(),
  };
  await mutate((items) => [item, ...items]);
}

/** After an action that came in through the inbox was approved / rejected / expired. A no-op for any other pending id. */
export async function setPendingState(pendingId: string, state: InboxPendingState, message?: string): Promise<void> {
  await mutate((items) =>
    items.map((i) =>
      i.pending.some((p) => p.id === pendingId)
        ? { ...i, pending: i.pending.map((p) => (p.id === pendingId ? { ...p, state, ...(message ? { message: clip(message, 200) } : {}) } : p)) }
        : i,
    ),
  );
}

export async function dismissInboxItem(id: string): Promise<void> {
  await mutate((items) => items.filter((i) => i.id !== id));
}

export async function clearInbox(): Promise<void> {
  await mutate(() => []);
}
