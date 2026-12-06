import { describe, expect, it } from "vitest";
import {
  IDLE_MS,
  MAX_CHATS,
  MAX_MESSAGES,
  STORAGE_KEY,
  isStale,
  loadChats,
  newChat,
  removeChat,
  saveChats,
  settleCards,
  titleOf,
  upsertChat,
  whenLabel,
  type Chat,
  type ChatMessage,
} from "./agent-chats";

const msg = (id: number, role: ChatMessage["role"], text: string): ChatMessage => ({ id, role, text });
const chat = (id: string, updated: number, messages: ChatMessage[] = [msg(1, "user", "שלום")]): Chat => ({ id, started: updated, updated, messages });

describe("agent chats", () => {
  it("titles a chat by the first thing the user said", () => {
    expect(titleOf(chat("a", 1, [msg(1, "assistant", "היי"), msg(2, "user", "  מה  יש\nלי היום? ")]))).toBe("מה יש לי היום?");
    expect(titleOf(chat("a", 1, [msg(1, "user", "א".repeat(80))]))).toBe(`${"א".repeat(60)}…`);
    expect(titleOf(chat("a", 1, []))).toBe("שיחה ריקה");
  });

  it("keeps the newest first and replaces a chat that is saved again", () => {
    let list: Chat[] = [];
    list = upsertChat(list, chat("a", 10));
    list = upsertChat(list, chat("b", 20));
    list = upsertChat(list, chat("a", 30, [msg(1, "user", "שלום"), msg(2, "assistant", "היי")]));
    expect(list.map((c) => c.id)).toEqual(["a", "b"]);
    expect(list[0].messages).toHaveLength(2);
  });

  it("caps how many chats and how many messages are kept", () => {
    let list: Chat[] = [];
    for (let i = 0; i < MAX_CHATS + 5; i++) list = upsertChat(list, chat(`c${i}`, i));
    expect(list).toHaveLength(MAX_CHATS);
    expect(list[0].id).toBe(`c${MAX_CHATS + 4}`);
    const long = Array.from({ length: MAX_MESSAGES + 10 }, (_, i) => msg(i, "user", `m${i}`));
    expect(upsertChat([], chat("x", 1, long))[0].messages).toHaveLength(MAX_MESSAGES);
  });

  it("removes a chat", () => {
    expect(removeChat([chat("a", 1), chat("b", 2)], "a").map((c) => c.id)).toEqual(["b"]);
  });

  it("shows an unanswered approval card as expired", () => {
    const card = { id: "k", tool: "delete_tasks", summary: "s", count: 1, preview: [], requiresPin: true, state: "idle" as const };
    const done = { ...card, id: "d", state: "done" as const };
    const c = settleCards(chat("a", 1, [{ ...msg(1, "assistant", "x"), cards: [card, done] }]));
    expect(c.messages[0].cards?.map((k) => k.state)).toEqual(["expired", "done"]);
  });

  it("starts clean only after a long pause", () => {
    const c = chat("a", 1_000);
    expect(isStale(c, 1_000 + IDLE_MS - 1)).toBe(false);
    expect(isStale(c, 1_000 + IDLE_MS + 1)).toBe(true);
    expect(isStale(newChat(1_000, "n"), 1_000 + IDLE_MS * 5)).toBe(false); // an empty chat is never "old"
  });

  it("round-trips through storage and ignores junk", () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(loadChats(storage)).toEqual([]);
    saveChats([chat("a", 5), chat("b", 9)], storage);
    expect(loadChats(storage).map((c) => c.id)).toEqual(["b", "a"]);
    mem.set(STORAGE_KEY, "not json");
    expect(loadChats(storage)).toEqual([]);
    mem.set(STORAGE_KEY, JSON.stringify([{ id: 1 }, chat("ok", 3), chat("empty", 4, [])]));
    expect(loadChats(storage).map((c) => c.id)).toEqual(["ok"]);
    expect(loadChats(null)).toEqual([]);
  });

  it("labels when a chat happened", () => {
    const now = new Date(2026, 11, 6, 15, 0).getTime();
    expect(whenLabel(new Date(2026, 11, 6, 9, 5).getTime(), now)).toMatch(/^היום · /);
    expect(whenLabel(new Date(2026, 11, 5, 23, 59).getTime(), now)).toMatch(/^אתמול · /);
    expect(whenLabel(new Date(2026, 10, 20, 8, 0).getTime(), now)).toMatch(/^20\/11 · /);
  });
});
