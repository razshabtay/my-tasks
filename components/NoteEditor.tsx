"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { blocksToMarkdown, domToBlocks, parseBlocks, type Block, type BlockType, type MiniNode } from "@/lib/noteMarkdown";

/** The editor's HTML as the plain node tree the converter reads. */
function toMini(node: Node): MiniNode {
  if (node.nodeType === Node.TEXT_NODE) return { name: "#text", text: node.textContent ?? "" };
  const el = node as HTMLElement;
  const attrs: Record<string, string> = {};
  for (const a of Array.from(el.attributes ?? [])) attrs[a.name] = a.value;
  return { name: el.nodeName.toLowerCase(), attrs, children: Array.from(el.childNodes).map(toMini) };
}

function makeLine(b: Block): HTMLElement {
  const div = document.createElement("div");
  div.dataset.t = b.t;
  if (b.t === "todo" && b.done) div.dataset.done = "1";
  for (const r of b.runs) {
    let n: Node = document.createTextNode(r.text);
    if (r.i) {
      const e = document.createElement("i");
      e.appendChild(n);
      n = e;
    }
    if (r.b) {
      const e = document.createElement("b");
      e.appendChild(n);
      n = e;
    }
    div.appendChild(n);
  }
  if (!div.firstChild) div.appendChild(document.createElement("br"));
  return div;
}

/** A line with nothing in it needs a <br> or the caret cannot stand in it. */
function keepOpen(line: HTMLElement) {
  if (!line.textContent && !line.querySelector("br")) {
    line.textContent = "";
    line.appendChild(document.createElement("br"));
  }
}

const TOOLS: { label: string; title: string; run: "b" | "i" | BlockType; cls?: string }[] = [
  { label: "כותרת", title: "כותרת", run: "h", cls: "font-bold" },
  { label: "B", title: "מודגש", run: "b", cls: "font-extrabold" },
  { label: "I", title: "נטוי", run: "i", cls: "italic" },
  { label: "•", title: "תבליטים", run: "ul" },
  { label: "1.", title: "מספור", run: "ol" },
  { label: "☑", title: "רשימת סימון", run: "todo" },
];

/**
 * Visual note editor (like Apple Notes). The text is stored as light Markdown (lib/noteMarkdown.ts), one `<div data-t="…">` per line while
 * editing. Saved automatically (and offline) half a second after you stop typing, and when you leave.
 */
export function NoteEditor({ initial, onSave, placeholder, tint, tintStyle, tall, compact }: { initial: string; onSave: (text: string) => void; placeholder?: string; tint?: string; tintStyle?: CSSProperties; tall?: boolean; compact?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(initial);
  const save = useRef(onSave);
  const [empty, setEmpty] = useState(!initial.trim());
  useEffect(() => {
    save.current = onSave;
  });

  // fill the editor once; later edits live in the DOM itself
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    el.replaceChildren(...parseBlocks(initial).map(makeLine));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // flush a pending edit when leaving the tab
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        save.current(latest.current);
      }
    },
    [],
  );

  const changed = () => {
    const el = root.current;
    if (!el) return;
    const md = blocksToMarkdown(domToBlocks(toMini(el)));
    setEmpty(!md.trim());
    latest.current = md;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      save.current(md);
    }, 500);
  };

  const lineOf = (n: Node | null): HTMLElement | null => {
    const el = root.current;
    while (n && n.parentNode !== el) n = n.parentNode;
    return n && n !== el ? (n as HTMLElement) : null;
  };

  /** The lines the selection touches. */
  const selectedLines = (): HTMLElement[] => {
    const el = root.current;
    const sel = window.getSelection();
    if (!el || !sel || !sel.rangeCount) return [];
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return [];
    return (Array.from(el.children) as HTMLElement[]).filter((c) => range.intersectsNode(c));
  };

  const setType = (t: BlockType) => {
    const lines = selectedLines();
    if (!lines.length) return;
    const allSame = lines.every((l) => l.dataset.t === t);
    for (const l of lines) {
      l.dataset.t = allSame ? "p" : t;
      if (allSame || t !== "todo") delete l.dataset.done;
    }
    changed();
  };

  const tool = (run: "b" | "i" | BlockType) => {
    root.current?.focus();
    if (run === "b") document.execCommand("bold");
    else if (run === "i") document.execCommand("italic");
    else setType(run);
    changed();
  };

  const splitLine = () => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!range.collapsed) range.deleteContents();
    const line = lineOf(range.startContainer);
    if (!line) return;
    const t = (line.dataset.t as BlockType) ?? "p";
    if ((t === "ul" || t === "ol" || t === "todo") && !line.textContent) {
      line.dataset.t = "p";
      delete line.dataset.done;
      return;
    }
    const tail = document.createRange();
    tail.selectNodeContents(line);
    tail.setStart(range.startContainer, range.startOffset);
    const next = document.createElement("div");
    next.dataset.t = t === "h" ? "p" : t;
    next.appendChild(tail.extractContents());
    next.querySelectorAll("b,i").forEach((e) => {
      if (!e.textContent) e.remove();
    });
    line.querySelectorAll("b,i").forEach((e) => {
      if (!e.textContent) e.remove();
    });
    keepOpen(line);
    keepOpen(next);
    line.after(next);
    const r = document.createRange();
    r.setStart(next, 0);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      splitLine();
      changed();
      return;
    }
    if (e.key === "Backspace") {
      const sel = window.getSelection();
      if (sel && sel.isCollapsed && sel.rangeCount) {
        const range = sel.getRangeAt(0);
        const line = lineOf(range.startContainer);
        if (line && line.dataset.t !== "p") {
          const head = document.createRange();
          head.selectNodeContents(line);
          head.setEnd(range.startContainer, range.startOffset);
          if (!head.toString()) {
            e.preventDefault();
            line.dataset.t = "p";
            delete line.dataset.done;
            changed();
          }
        }
      }
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const lines = e.clipboardData.getData("text/plain").replace(/\r/g, "").split("\n");
    lines.forEach((l, i) => {
      if (i > 0) splitLine();
      if (l) document.execCommand("insertText", false, l);
    });
    changed();
  };

  /** A tap on the box in front of a to-do line ticks it. */
  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const line = e.target as HTMLElement;
    if (line.parentElement !== root.current || line.dataset.t !== "todo") return;
    if (e.clientX < line.getBoundingClientRect().right - 32) return;
    if (line.dataset.done) delete line.dataset.done;
    else line.dataset.done = "1";
    changed();
  };

  return (
    <div className={tall ? "max-w-4xl" : "max-w-3xl"}>
      <div className={compact ? "hidden" : "mb-2 flex flex-wrap gap-1.5"} role="toolbar" aria-label="עיצוב טקסט">
        {TOOLS.map((t) => (
          <button
            key={t.run}
            type="button"
            title={t.title}
            aria-label={t.title}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => tool(t.run)}
            className={`h-10 min-w-10 rounded-lg border border-slate-200 bg-white/80 px-3 text-sm text-slate-700 hover:bg-white ${t.cls ?? ""}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="relative">
        {empty && <div className="pointer-events-none absolute start-4 top-4 text-[0.9375rem] text-slate-400">{placeholder ?? "כתיבה חופשית: רעיונות, רשימות, כל מה שבא לך…"}</div>}
        <div
          ref={root}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="תוכן הפתק"
          dir="rtl"
          style={tintStyle}
          onInput={changed}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onClick={onClick}
          className={`note-ed ${compact ? "max-h-72 min-h-28 overflow-y-auto" : tall ? "min-h-[70vh]" : "min-h-[55vh]"} w-full rounded-xl border p-4 text-[0.9375rem] leading-relaxed text-slate-900 outline-none ${tint ?? "border-slate-200 bg-white focus:border-slate-400"}`}
        />
      </div>
      {!compact && <div className="mt-1 text-xs text-slate-400">נשמר אוטומטית</div>}
    </div>
  );
}
