import { describe, expect, it } from "vitest";
import { blocksToMarkdown, domToBlocks, markdownToPlain, parseBlocks, parseInline, type MiniNode } from "./noteMarkdown";

const rt = (md: string) => blocksToMarkdown(parseBlocks(md));

describe("noteMarkdown", () => {
  it("round-trips every block type", () => {
    const md = ["# כותרת", "טקסט רגיל", "- תבליט", "1. אחד", "2. שניים", "- [ ] לעשות", "- [x] נעשה"].join("\n");
    expect(rt(md)).toBe(md);
  });

  it("parses bold and italic, and keeps them", () => {
    expect(parseInline("a **b** *c* ***d***")).toEqual([
      { text: "a " },
      { text: "b", b: true },
      { text: " " },
      { text: "c", i: true },
      { text: " " },
      { text: "d", b: true, i: true },
    ]);
    expect(rt("a **b** *c* ***d***")).toBe("a **b** *c* ***d***");
  });

  it("leaves lone or spaced asterisks as text", () => {
    expect(parseInline("2 * 3 * 4")).toEqual([{ text: "2 * 3 * 4" }]);
    expect(parseInline("**abc")).toEqual([{ text: "**abc" }]);
    expect(rt("2 * 3 * 4")).toBe("2 \\* 3 \\* 4");
    expect(parseInline("2 \\* 3 \\* 4")).toEqual([{ text: "2 * 3 * 4" }]);
  });

  it("keeps typed text that looks like markup as text", () => {
    const blocks = [{ t: "p" as const, runs: [{ text: "- not a bullet" }] }, { t: "p" as const, runs: [{ text: "# x" }] }, { t: "p" as const, runs: [{ text: "1. y" }] }];
    const md = blocksToMarkdown(blocks);
    expect(parseBlocks(md)).toEqual(blocks);
  });

  it("numbers consecutive numbered lines and restarts after another block", () => {
    const blocks = parseBlocks("5. a\n9. b\nx\n3. c");
    expect(blocksToMarkdown(blocks)).toBe("1. a\n2. b\nx\n1. c");
  });

  it("moves spaces out of the marks", () => {
    expect(blocksToMarkdown([{ t: "p", runs: [{ text: "a" }, { text: " b ", b: true }, { text: "c" }] }])).toBe("a **b** c");
  });

  it("reads old plain notes as they were", () => {
    expect(rt("שורה ראשונה\n\nסוף")).toBe("שורה ראשונה\n\nסוף");
    expect(parseBlocks(rt("C:\\dir\\file"))[0].runs).toEqual([{ text: "C:\\dir\\file" }]);
    expect(markdownToPlain("שלום\nעולם", false)).toBe("שלום\nעולם");
  });

  it("makes plain text for titles and previews", () => {
    const md = "# כותרת\n- א\n- [x] ב\n1. ג\n**ד**";
    expect(markdownToPlain(md, false)).toBe("כותרת\nא\nב\nג\nד");
    expect(markdownToPlain(md)).toBe("כותרת\n• א\n☑ ב\n1. ג\nד");
  });

  it("turns editor html into blocks", () => {
    const t = (text: string): MiniNode => ({ name: "#text", text });
    const root: MiniNode = {
      name: "div",
      children: [
        { name: "div", attrs: { "data-t": "h" }, children: [t("כותרת")] },
        { name: "div", attrs: { "data-t": "todo", "data-done": "1" }, children: [{ name: "b", children: [t("חזק")] }, t(" רגיל")] },
        { name: "div", attrs: { "data-t": "ul" }, children: [{ name: "br" }] },
        t("טקסט חופשי"),
        { name: "span", attrs: { style: "font-style: italic" }, children: [t(" נטוי")] },
      ],
    };
    expect(blocksToMarkdown(domToBlocks(root))).toBe("# כותרת\n- [x] **חזק** רגיל\n- \nטקסט חופשי *נטוי*");
  });

  it("drops empty lines at the end only", () => {
    expect(rt("a\n\nb\n\n")).toBe("a\n\nb");
  });
});
