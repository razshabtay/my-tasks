/**
 * The conversation with Botti (the user's Grok Bot): what it sent in, what was sent to it.
 * It lives in ONE synced setting ("inbox", a short list) that only the server writes, so devices simply
 * receive it with the normal sync and two writers can never overwrite each other.
 * Shared by the server and the client: no imports from either side.
 */

export const INBOX_KEY = "inbox";
/** Older items fall off the end. */
export const INBOX_MAX = 50;
/** Botti's requests that need approval stay available this long. */
export const GROK_PENDING_TTL_MS = 7 * 24 * 60 * 60_000;

export type InboxPendingState = "waiting" | "approved" | "rejected" | "expired";

export interface InboxPending {
  /** id in agent_pending, the thing /api/agent/confirm acts on */
  id: string;
  tool: string;
  summary: string;
  count: number;
  preview: string[];
  requiresPin: boolean;
  state: InboxPendingState;
  /** what happened when it was approved */
  message?: string;
}

export interface InboxItem {
  id: string;
  /** "in" = Botti sent it to the app · "out" = the app (or you) sent it to Botti */
  direction: "in" | "out";
  text: string;
  /** titles of the tasks the app added by itself from this message */
  added: string[];
  /** the agent's one-line summary of what it did */
  reply?: string;
  pending: InboxPending[];
  created_at: number;
}

export function isInboxItem(x: unknown): x is InboxItem {
  const o = x as Partial<InboxItem> | null;
  return !!o && typeof o.id === "string" && (o.direction === "in" || o.direction === "out") && typeof o.text === "string" && Array.isArray(o.pending);
}

export function readInbox(value: unknown): InboxItem[] {
  return Array.isArray(value) ? value.filter(isInboxItem) : [];
}

/** Items that still need a look: unseen messages from Botti, or an action waiting for approval. */
export function attentionCount(items: InboxItem[], seenAt: number): number {
  return items.filter((i) => (i.direction === "in" && i.created_at > seenAt) || i.pending.some((p) => p.state === "waiting")).length;
}
