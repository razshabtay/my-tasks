import { MAX_CHATS, type Chat, type Removal } from "../agent-chats";
import { query, transaction } from "../db";

const KEEP_LIVE = MAX_CHATS + 20;
const TOMBSTONE_MS = 90 * 86_400_000;

/** Every stored conversation (newest first) and the recent deletions. */
export async function listChats(): Promise<{ chats: Chat[]; removed: Removal[] }> {
  const live = await query<{ id: string; started: number; updated: number; messages: Chat["messages"] }>(
    "SELECT id, started, updated, messages FROM agent_chats WHERE NOT deleted ORDER BY updated DESC LIMIT $1",
    [MAX_CHATS],
  );
  const gone = await query<{ id: string; updated: number }>("SELECT id, updated FROM agent_chats WHERE deleted ORDER BY updated DESC LIMIT 100");
  return {
    chats: live.map((r) => ({ id: r.id, started: r.started, updated: r.updated, messages: r.messages })),
    removed: gone.map((r) => ({ id: r.id, at: r.updated })),
  };
}

/** Stores the newer copy of each conversation and the deletions; an older copy never replaces a newer one. */
export async function saveChats(chats: readonly Chat[], removed: readonly Removal[]): Promise<void> {
  await transaction(async (db) => {
    for (const c of chats) {
      await db.query(
        `INSERT INTO agent_chats (id, started, updated, messages, deleted) VALUES ($1,$2,$3,$4::jsonb,false)
         ON CONFLICT (id) DO UPDATE SET started = EXCLUDED.started, updated = EXCLUDED.updated, messages = EXCLUDED.messages, deleted = false
         WHERE agent_chats.updated < EXCLUDED.updated`,
        [c.id, c.started, c.updated, JSON.stringify(c.messages)],
      );
    }
    for (const r of removed) {
      await db.query(
        `INSERT INTO agent_chats (id, started, updated, messages, deleted) VALUES ($1,$2,$3,'[]'::jsonb,true)
         ON CONFLICT (id) DO UPDATE SET messages = '[]'::jsonb, deleted = true, updated = EXCLUDED.updated
         WHERE agent_chats.updated <= EXCLUDED.updated`,
        [r.id, r.at, r.at],
      );
    }
    // keep the table small: old tombstones and conversations beyond the newest few
    await db.query("DELETE FROM agent_chats WHERE deleted AND updated < $1", [Date.now() - TOMBSTONE_MS]);
    await db.query(
      `DELETE FROM agent_chats WHERE id IN (SELECT id FROM agent_chats WHERE NOT deleted ORDER BY updated DESC OFFSET $1)`,
      [KEEP_LIVE],
    );
  });
}
