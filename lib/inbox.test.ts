import { describe, expect, it } from "vitest";
import { attentionCount, readInbox, type InboxItem } from "./inbox";

function item(p: Partial<InboxItem>): InboxItem {
  return { id: "i", direction: "in", text: "x", added: [], pending: [], created_at: 100, ...p };
}
const waiting = { id: "p", tool: "delete_tasks", summary: "s", count: 1, preview: [], requiresPin: true, state: "waiting" as const };

describe("readInbox", () => {
  it("keeps good items and drops junk, whatever the stored value is", () => {
    const good = item({ id: "a" });
    expect(readInbox([good, { id: 5 }, null, "x", { id: "b", direction: "sideways", text: "", pending: [] }])).toEqual([good]);
    expect(readInbox(null)).toEqual([]);
    expect(readInbox({ not: "a list" })).toEqual([]);
  });
});

describe("attentionCount", () => {
  it("counts unseen messages from Botti, not ones already seen or ones you sent", () => {
    const items = [item({ id: "1", created_at: 100 }), item({ id: "2", created_at: 200 }), item({ id: "3", direction: "out", created_at: 300 })];
    expect(attentionCount(items, 0)).toBe(2);
    expect(attentionCount(items, 100)).toBe(1);
    expect(attentionCount(items, 200)).toBe(0);
  });
  it("a request still waiting for approval keeps counting after it was seen", () => {
    const items = [item({ id: "1", created_at: 100, pending: [waiting] })];
    expect(attentionCount(items, 999)).toBe(1);
  });
  it("an answered request stops counting", () => {
    const items = [item({ id: "1", created_at: 100, pending: [{ ...waiting, state: "approved" }] })];
    expect(attentionCount(items, 999)).toBe(0);
  });
  it("an item is counted once even if it is both new and waiting", () => {
    expect(attentionCount([item({ pending: [waiting, waiting] })], 0)).toBe(1);
  });
});
