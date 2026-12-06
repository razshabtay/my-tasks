import type { PendingCard } from "@/components/pending";

/** The agent chat is remembered on this device, so an earlier conversation can be read (or continued) later. */
export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  kind?: "error";
  cards?: PendingCard[];
}

export interface Chat {
  id: string;
  started: number;
  updated: number;
  messages: ChatMessage[];
}

export const STORAGE_KEY = "agent-chats";
export const MAX_CHATS = 40;
export const MAX_MESSAGES = 80;
/** opening the agent after this long without a message starts a clean conversation */
export const IDLE_MS = 2 * 60 * 60 * 1000;

export function newChat(now: number = Date.now(), id: string = crypto.randomUUID()): Chat {
  return { id, started: now, updated: now, messages: [] };
}

/** First thing the user said, as a one-line title. */
export function titleOf(chat: Chat): string {
  const first = chat.messages.find((m) => m.role === "user")?.text ?? chat.messages[0]?.text ?? "";
  const line = first.replace(/\s+/g, " ").trim();
  if (!line) return "שיחה ריקה";
  return line.length > 60 ? `${line.slice(0, 60)}…` : line;
}

/** Adds the chat or replaces the one with the same id; newest first, and only the most recent MAX_CHATS are kept. */
export function upsertChat(list: readonly Chat[], chat: Chat): Chat[] {
  const trimmed: Chat = { ...chat, messages: chat.messages.slice(-MAX_MESSAGES) };
  const rest = list.filter((c) => c.id !== chat.id);
  return [trimmed, ...rest].sort((a, b) => b.updated - a.updated).slice(0, MAX_CHATS);
}

export function removeChat(list: readonly Chat[], id: string): Chat[] {
  return list.filter((c) => c.id !== id);
}

/** An approval card that was never answered cannot be answered from an old conversation: show it as expired. */
export function settleCards(chat: Chat): Chat {
  return {
    ...chat,
    messages: chat.messages.map((m) =>
      m.cards
        ? { ...m, cards: m.cards.map((c) => (c.state === "idle" || c.state === "busy" ? { ...c, state: "expired" as const, error: undefined } : c)) }
        : m,
    ),
  };
}

export function isStale(chat: Chat, now: number = Date.now(), idleMs: number = IDLE_MS): boolean {
  return chat.messages.length > 0 && now - chat.updated > idleMs;
}

/** One-line description of when a conversation happened, for the list. */
export function whenLabel(ts: number, now: number = Date.now()): string {
  const d = new Date(ts);
  const time = d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(new Date(now)) - startOfDay(d)) / 86_400_000);
  if (days === 0) return `היום · ${time}`;
  if (days === 1) return `אתמול · ${time}`;
  return `${d.getDate()}/${d.getMonth() + 1} · ${time}`;
}

/** A conversation that was deleted: the time it happened keeps another device's older copy from bringing it back. */
export interface Removal {
  id: string;
  at: number;
}

export const REMOVED_KEY = "agent-chats-removed";
export const MAX_REMOVALS = 100;
const REMOVAL_KEEP_MS = 90 * 86_400_000;
const MAX_TEXT = 8000;

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const str = (x: unknown, max: number): string | null => (typeof x === "string" ? x.slice(0, max) : null);
const CARD_STATES = new Set(["idle", "busy", "done", "rejected", "expired"]);

function cleanCard(x: unknown): PendingCard | null {
  const o = x as Record<string, unknown> | null;
  if (!o) return null;
  const id = str(o.id, 80);
  const tool = str(o.tool, 60);
  const summary = str(o.summary, 500);
  const count = num(o.count);
  if (!id || !tool || summary === null || count === null || typeof o.requiresPin !== "boolean" || !CARD_STATES.has(String(o.state))) return null;
  const preview = Array.isArray(o.preview) ? o.preview.filter((p): p is string => typeof p === "string").slice(0, 10).map((p) => p.slice(0, 300)) : [];
  const error = str(o.error, 300);
  return { id, tool, summary, count, preview, requiresPin: o.requiresPin, state: o.state as PendingCard["state"], ...(o.needPin === true ? { needPin: true } : {}), ...(error ? { error } : {}) };
}

/** Rebuilds a conversation from untrusted JSON (what a device sent to the cloud, or what the cloud sent back). Null if it is not one. */
export function sanitizeChat(x: unknown): Chat | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o.id !== "string" || !o.id || o.id.length > 64) return null;
  const started = num(o.started);
  const updated = num(o.updated);
  if (started === null || updated === null || !Array.isArray(o.messages)) return null;
  const messages: ChatMessage[] = [];
  for (const m of o.messages.slice(-MAX_MESSAGES)) {
    const r = m as Record<string, unknown> | null;
    const id = num(r?.id);
    const text = str(r?.text, MAX_TEXT);
    if (!r || id === null || text === null || (r.role !== "user" && r.role !== "assistant")) continue;
    const cards = Array.isArray(r.cards) ? r.cards.slice(0, 5).map(cleanCard).filter((c): c is PendingCard => !!c) : [];
    messages.push({ id, role: r.role, text, ...(r.kind === "error" ? { kind: "error" as const } : {}), ...(cards.length ? { cards } : {}) });
  }
  return messages.length ? { id: o.id, started, updated, messages } : null;
}

export function sanitizeRemovals(x: unknown): Removal[] {
  if (!Array.isArray(x)) return [];
  const out: Removal[] = [];
  for (const r of x.slice(0, MAX_REMOVALS)) {
    const o = r as Record<string, unknown> | null;
    const at = num(o?.at);
    if (o && typeof o.id === "string" && o.id && o.id.length <= 64 && at !== null) out.push({ id: o.id, at });
  }
  return out;
}

/** Newest deletion per conversation, recent ones only. */
export function mergeRemovals(a: readonly Removal[], b: readonly Removal[], now: number = Date.now()): Removal[] {
  const byId = new Map<string, number>();
  for (const r of [...a, ...b]) byId.set(r.id, Math.max(byId.get(r.id) ?? 0, r.at));
  return [...byId]
    .map(([id, at]) => ({ id, at }))
    .filter((r) => now - r.at < REMOVAL_KEEP_MS)
    .sort((x, y) => y.at - x.at)
    .slice(0, MAX_REMOVALS);
}

/**
 * Combines this device's conversations with the cloud's: the newer copy of each one wins, and a conversation
 * that was deleted (anywhere) after its last message is gone.
 */
export function mergeChats(local: readonly Chat[], remote: readonly Chat[], removed: readonly Removal[]): Chat[] {
  const gone = new Map(removed.map((r) => [r.id, r.at]));
  const byId = new Map<string, Chat>();
  for (const c of [...local, ...remote]) {
    const have = byId.get(c.id);
    if (!have || c.updated > have.updated) byId.set(c.id, c);
  }
  return [...byId.values()]
    .filter((c) => c.messages.length > 0 && !((gone.get(c.id) ?? -1) >= c.updated))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, MAX_CHATS);
}

export function loadRemoved(storage: Pick<Storage, "getItem"> | null = typeof localStorage === "undefined" ? null : localStorage): Removal[] {
  try {
    const raw = storage?.getItem(REMOVED_KEY);
    return raw ? sanitizeRemovals(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function saveRemoved(list: readonly Removal[], storage: Pick<Storage, "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage) {
  try {
    storage?.setItem(REMOVED_KEY, JSON.stringify(list));
  } catch {
    /* private mode or full */
  }
}

function isChat(x: unknown): x is Chat {
  const o = x as Partial<Chat> | null;
  return (
    !!o &&
    typeof o.id === "string" &&
    typeof o.started === "number" &&
    typeof o.updated === "number" &&
    Array.isArray(o.messages) &&
    o.messages.every((m) => !!m && typeof m.id === "number" && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
  );
}

export function loadChats(storage: Pick<Storage, "getItem"> | null = typeof localStorage === "undefined" ? null : localStorage): Chat[] {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isChat).filter((c) => c.messages.length > 0).map(settleCards).sort((a, b) => b.updated - a.updated).slice(0, MAX_CHATS);
  } catch {
    return [];
  }
}

export function saveChats(list: readonly Chat[], storage: Pick<Storage, "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* private mode or full: the conversation just will not be remembered */
  }
}
