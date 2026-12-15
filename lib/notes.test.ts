import { describe, expect, it } from "vitest";
import { DASHBOARD_NOTES, legacyNoteId, legacyNotes, notePreview, noteTitle, sortNotes } from "./notes";
import type { Note } from "./types";

const note = (id: string, updated_at: number): Note => ({ id, space_id: "s", text: "", created_at: 1, updated_at, deleted: false });

describe("noteTitle / notePreview", () => {
  it("the title is the first line that has text", () => {
    expect(noteTitle("רעיונות להרצאה\nנקודה ראשונה")).toBe("רעיונות להרצאה");
    expect(noteTitle("\n\n   שורה אחרי רווחים  \nעוד")).toBe("שורה אחרי רווחים");
  });
  it("an empty note is called 'פתק חדש'", () => {
    expect(noteTitle("")).toBe("פתק חדש");
    expect(noteTitle("  \n \n")).toBe("פתק חדש");
  });
  it("a very long first line is cut", () => {
    const t = noteTitle("א".repeat(100));
    expect(t.length).toBe(61);
    expect(t.endsWith("…")).toBe(true);
  });
  it("the preview is what follows the title, on one line", () => {
    expect(notePreview("כותרת\nשורה א\n\nשורה   ב")).toBe("שורה א שורה ב");
    expect(notePreview("רק כותרת")).toBe("");
    expect(notePreview("")).toBe("");
  });
});

describe("sortNotes", () => {
  it("newest edit first, and the input is not changed", () => {
    const a = note("a", 5);
    const b = note("b", 9);
    const input = [a, b];
    expect(sortNotes(input).map((n) => n.id)).toEqual(["b", "a"]);
    expect(input.map((n) => n.id)).toEqual(["a", "b"]);
  });
});

describe("legacyNotes (the old single notes become the first note)", () => {
  const spaces = [
    { id: "s1", note: "טקסט ישן", deleted: false },
    { id: "s2", note: "   ", deleted: false },
    { id: "s3", note: "של מרחב שנמחק", deleted: true },
    { id: "s4", note: "כבר הועבר", deleted: false },
  ];
  it("creates one note per space that has text, plus the dashboard's", () => {
    const out = legacyNotes(spaces, "פתק הדשבורד", new Set([legacyNoteId("s4")]));
    expect(out.map((n) => [n.id, n.space_id, n.text])).toEqual([
      ["note-s1", "s1", "טקסט ישן"],
      ["note-dashboard", DASHBOARD_NOTES, "פתק הדשבורד"],
    ]);
  });
  it("keeps the text exactly, and is as old as possible so a real edit anywhere always wins", () => {
    const [n] = legacyNotes([{ id: "s1", note: "  א\nב  ", deleted: false }], "", new Set());
    expect(n).toMatchObject({ text: "  א\nב  ", created_at: 1, updated_at: 1, deleted: false });
  });
  it("never makes a note again once it exists, even a deleted one; and settles", () => {
    const first = legacyNotes(spaces, "x", new Set());
    expect(legacyNotes(spaces, "x", new Set(first.map((n) => n.id)))).toEqual([]);
  });
  it("an empty dashboard note makes nothing", () => {
    expect(legacyNotes([], "  ", new Set())).toEqual([]);
  });
});

import { noteColorIndex } from "./notes";
describe("noteColorIndex", () => {
  it("is stable and within the palette", () => {
    for (const id of ["a", "note-dashboard", "9f2c-1", ""]) {
      const c = noteColorIndex(id);
      expect(c).toBe(noteColorIndex(id));
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThan(24);
    }
  });
});

describe("sortNotes by hand", () => {
  const n = (id: string, updated_at: number, sort?: number): Note => ({ ...note(id, updated_at), sort });
  it("unplaced notes first (newest edit), then placed ones by position; edits do not move a placed note", () => {
    const list = [n("p2", 90, 2), n("p1", 10, 1), n("new-old", 50), n("new-new", 99, 0)];
    expect(sortNotes(list).map((x) => x.id)).toEqual(["new-new", "new-old", "p1", "p2"]);
    expect(sortNotes([n("p1", 500, 1), n("p2", 1, 2)]).map((x) => x.id)).toEqual(["p1", "p2"]);
  });
});

import { noteColors, searchNotes } from "./notes";
describe("noteColors", () => {
  it("any 20 notes in a row all differ, all 24 colors get used, and it is stable", () => {
    const list = Array.from({ length: 400 }, (_, i) => ({ id: `id-${i}-${i * 7}` }));
    const m = noteColors(list);
    for (let i = 0; i + 20 <= list.length; i++) expect(new Set(list.slice(i, i + 20).map((x) => m.get(x.id))).size).toBe(20);
    expect(noteColors(list).get("id-5-35")).toBe(m.get("id-5-35"));
    expect(new Set(m.values()).size).toBe(24);
  });
  it("does not put a look-alike hue right under the note above", () => {
    const list = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}` }));
    const m = noteColors(list);
    for (let i = 1; i < list.length; i++) {
      const d = Math.abs(m.get(list[i].id)! - m.get(list[i - 1].id)!);
      expect(Math.min(d, 24 - d)).toBeGreaterThan(1);
    }
  });
});
describe("searchNotes", () => {
  const mk = (id: string, text: string, updated_at: number, deleted = false): Note => ({ id, space_id: "s", text, created_at: 1, updated_at, deleted });
  const list = [mk("a", "רעיונות\nלהרצאה על ריצה", 1), mk("b", "קניות\nחלב ולחם", 2), mk("c", "ריצה בבוקר\nרעיון", 3), mk("d", "ריצה", 4, true)];
  it("finds notes holding every word, newest first, ignoring deleted", () => {
    expect(searchNotes(list, "ריצה").map((x) => x.id)).toEqual(["c", "a"]);
    expect(searchNotes(list, "ריצה רעיון").map((x) => x.id)).toEqual(["c"]);
    expect(searchNotes(list, "   ")).toEqual([]);
    expect(searchNotes(list, "ריצה", 1)).toHaveLength(1);
  });
  it("gives a title and an excerpt around the hit", () => {
    const long = mk("l", `${"x ".repeat(200)}מילה נדירה ${"y ".repeat(200)}`, 5);
    const [m] = searchNotes([long], "נדירה");
    expect(m.excerpt).toContain("נדירה");
    expect(m.excerpt.startsWith("…")).toBe(true);
  });
});

describe("notes with rich text", () => {
  it("shows no Markdown marks in the title, the preview and the search excerpt", () => {
    const text = "# **חשוב** מאוד\n- [x] קנה חלב\n1. שלח מייל";
    expect(noteTitle(text)).toBe("חשוב מאוד");
    expect(notePreview(text)).toBe("☑ קנה חלב 1. שלח מייל");
    const hit = searchNotes([{ id: "n", space_id: "s", text, created_at: 1, updated_at: 1, deleted: false }], "חלב")[0];
    expect(hit.title).toBe("חשוב מאוד");
    expect(hit.excerpt).not.toMatch(/[*#]|\[x\]/);
  });
});
