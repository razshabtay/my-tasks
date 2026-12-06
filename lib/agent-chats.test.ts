import { describe, expect, it } from "vitest";
import {
  IDLE_MS,
  MAX_CHATS,
  MAX_MESSAGES,
  STORAGE_KEY,
  isStale,
  loadChats,
  mergeChats,
  mergeRemovals,
  newChat,
  removeChat,
  sanitizeChat,
  sanitizeRemovals,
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

  it("merges this device with the cloud: the newer copy wins and deletions stick", () => {
    const local = [chat("a", 10), chat("b", 50, [msg(1, "user", "מקומי"), msg(2, "assistant", "ok")])];
    const remote = [chat("b", 20, [msg(1, "user", "ישן")]), chat("c", 30), chat("d", 40)];
    expect(mergeChats(local, remote, []).map((c) => c.id)).toEqual(["b", "d", "c", "a"]);
    expect(mergeChats(local, remote, []).find((c) => c.id === "b")?.messages).toHaveLength(2);
    // deleted after its last message: gone; continued after the deletion: stays
    expect(mergeChats(local, remote, [{ id: "d", at: 40 }, { id: "c", at: 10 }]).map((c) => c.id)).toEqual(["b", "c", "a"]);
    expect(mergeChats([], [], [])).toEqual([]);
    const many = Array.from({ length: MAX_CHATS + 5 }, (_, i) => chat(`c${i}`, i + 1));
    expect(mergeChats(many, [], [])).toHaveLength(MAX_CHATS);
  });

  it("keeps the newest deletion per conversation and forgets old ones", () => {
    const now = 100 * 86_400_000;
    expect(mergeRemovals([{ id: "a", at: now - 10 }], [{ id: "a", at: now - 5 }, { id: "b", at: now - 20 }], now)).toEqual([
      { id: "a", at: now - 5 },
      { id: "b", at: now - 20 },
    ]);
    expect(mergeRemovals([{ id: "old", at: 1 }], [], now)).toEqual([]);
    expect(sanitizeRemovals([{ id: "x", at: 5 }, { id: 3, at: 1 }, null, { id: "y" }])).toEqual([{ id: "x", at: 5 }]);
    expect(sanitizeRemovals("nope")).toEqual([]);
  });

  it("only accepts a well-formed conversation from outside", () => {
    expect(sanitizeChat(null)).toBeNull();
    expect(sanitizeChat({ id: "", started: 1, updated: 1, messages: [msg(1, "user", "x")] })).toBeNull();
    expect(sanitizeChat({ id: "a", started: "1", updated: 1, messages: [msg(1, "user", "x")] })).toBeNull();
    expect(sanitizeChat({ id: "a", started: 1, updated: 1, messages: [] })).toBeNull();
    expect(sanitizeChat({ id: "a", started: 1, updated: 1, messages: [{ id: 1, role: "system", text: "x" }] })).toBeNull();
    const ok = sanitizeChat({
      id: "a",
      started: 1,
      updated: 2,
      extra: "dropped",
      messages: [
        { id: 1, role: "user", text: "ש".repeat(9000), junk: 1 },
        { id: 2, role: "assistant", text: "x", kind: "error" },
        { id: 3, role: "oops", text: "skipped" },
        {
          id: 4,
          role: "assistant",
          text: "",
          cards: [{ id: "k", tool: "delete_tasks", summary: "s", count: 2, preview: ["a", 5, "b"], requiresPin: true, state: "idle", evil: true }, { id: "bad" }],
        },
      ],
    });
    expect(ok?.messages.map((m) => m.id)).toEqual([1, 2, 4]);
    expect(ok?.messages[0].text).toHaveLength(8000);
    expect(ok?.messages[1].kind).toBe("error");
    expect(ok?.messages[2].cards).toEqual([{ id: "k", tool: "delete_tasks", summary: "s", count: 2, preview: ["a", "b"], requiresPin: true, state: "idle" }]);
    expect("extra" in (ok as object)).toBe(false);
    const long = Array.from({ length: MAX_MESSAGES + 20 }, (_, i) => msg(i, "user", "m"));
    expect(sanitizeChat({ id: "a", started: 1, updated: 1, messages: long })?.messages).toHaveLength(MAX_MESSAGES);
  });

  it("labels when a chat happened", () => {
    const now = new Date(2026, 11, 6, 15, 0).getTime();
    expect(whenLabel(new Date(2026, 11, 6, 9, 5).getTime(), now)).toMatch(/^היום · /);
    expect(whenLabel(new Date(2026, 11, 5, 23, 59).getTime(), now)).toMatch(/^אתמול · /);
    expect(whenLabel(new Date(2026, 10, 20, 8, 0).getTime(), now)).toMatch(/^20\/11 · /);
  });
});
