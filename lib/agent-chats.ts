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
