/**
 * Rich text of notes. A note is still ONE string (`notes.text`), written as light Markdown, one block per line:
 *   `# title`, `- bullet`, `1. numbered`, `- [ ] to do` / `- [x] done`, anything else is a paragraph;
 * inside a line `**bold**` and `*italic*`. A backslash escapes `\`, `*` and a line start that would look like a block (`\# `, `\- `, `\1. `),
 * so any typed text survives a round trip. Notes written before this existed are plain text and read the same (a line starting with
 * "- " just becomes a bullet). Everything here is pure (no DOM): the editor turns its HTML into MiniNode first, so it can be tested.
 */

export type BlockType = "p" | "h" | "ul" | "ol" | "todo";
export interface Run {
  text: string;
  b?: boolean;
  i?: boolean;
}
export interface Block {
  t: BlockType;
  done?: boolean;
  runs: Run[];
}

/** The little part of a DOM node the converter needs. */
export interface MiniNode {
  /** lower-case tag name, or "#text" */
  name: string;
  text?: string;
  attrs?: Record<string, string>;
  children?: MiniNode[];
}

const ESCAPABLE = /[\\*#\-0-9]/;

function mergeRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const last = out[out.length - 1];
    if (last && !!last.b === !!r.b && !!last.i === !!r.i) last.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

/** One line's text with `**` and `*` marks, as runs. A mark only counts when it has a partner and no space on its inner side. */
export function parseInline(s: string): Run[] {
  const runs: Run[] = [];
  let buf = "";
  let b = false;
  let it = false;
  const flush = () => {
    if (buf) runs.push({ text: buf, ...(b ? { b: true } : {}), ...(it ? { i: true } : {}) });
    buf = "";
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\" && i + 1 < s.length && ESCAPABLE.test(s[i + 1])) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (c === "*") {
      let done = false;
      for (const n of [3, 2, 1]) {
        if (!s.startsWith("*".repeat(n), i)) continue;
        const wantB = n >= 2;
        const wantI = n === 1 || n === 3;
        const closing = (!wantB || b) && (!wantI || it) && i > 0 && !/\s/.test(s[i - 1]);
        const opening = (!wantB || !b) && (!wantI || !it) && i + n < s.length && !/\s/.test(s[i + n]) && s.indexOf("*".repeat(n), i + n + 1) > 0;
        if (closing || opening) {
          flush();
          if (wantB) b = !b;
          if (wantI) it = !it;
          i += n;
          done = true;
          break;
        }
      }
      if (done) continue;
      buf += "*";
      i++;
      continue;
    }
    buf += c;
    i++;
  }
  flush();
  return mergeRuns(runs);
}

/** Runs back to a line of text with marks (spaces at the edge of a bold/italic stretch are moved outside the marks). */
function runsToText(runs: Run[]): string {
  return mergeRuns(runs)
    .map((r) => {
      const esc = r.text.replace(/\\/g, "\\\\").replace(/\*/g, "\\*");
      if (!r.b && !r.i) return esc;
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(esc)!;
      if (!m[2]) return esc;
      const mark = r.b && r.i ? "***" : r.b ? "**" : "*";
      return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
    })
    .join("");
}

export function parseBlocks(md: string): Block[] {
  return md.split(/\r?\n/).map((line): Block => {
    let m: RegExpExecArray | null;
    if ((m = /^# (.*)$/.exec(line))) return { t: "h", runs: parseInline(m[1]) };
    if ((m = /^- \[( |x|X)\](?: (.*))?$/.exec(line))) return { t: "todo", done: m[1] !== " ", runs: parseInline(m[2] ?? "") };
    if ((m = /^- (.*)$/.exec(line))) return { t: "ul", runs: parseInline(m[1]) };
    if ((m = /^\d+\. (.*)$/.exec(line))) return { t: "ol", runs: parseInline(m[1]) };
    return { t: "p", runs: parseInline(line) };
  });
}

const looksLikeBlock = /^(#( |$)|- |\d+\. )/;

export function blocksToMarkdown(blocks: readonly Block[]): string {
  const lines: string[] = [];
  let n = 0;
  for (const b of blocks) {
    const text = runsToText(b.runs);
    if (b.t === "ol") n++;
    else n = 0;
    if (b.t === "h") lines.push(`# ${text}`);
    else if (b.t === "ul") lines.push(`- ${text}`);
    else if (b.t === "ol") lines.push(`${n}. ${text}`);
    else if (b.t === "todo") lines.push(`- [${b.done ? "x" : " "}] ${text}`);
    else lines.push(looksLikeBlock.test(text) ? `\\${text}` : text);
  }
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

/** The text of a block-less reading of a note: for the title, the list preview, search and sharing. */
export function markdownToPlain(md: string, marks = true): string {
  let n = 0;
  return parseBlocks(md)
    .map((b) => {
      const text = b.runs.map((r) => r.text).join("");
      if (b.t === "ol") n++;
      else n = 0;
      if (!marks) return text;
      if (b.t === "ul") return `• ${text}`;
      if (b.t === "ol") return `${n}. ${text}`;
      if (b.t === "todo") return `${b.done ? "☑" : "☐"} ${text}`;
      return text;
    })
    .join("\n");
}

function inlineRuns(node: MiniNode, b: boolean, i: boolean, out: Run[]) {
  if (node.name === "#text") {
    const text = (node.text ?? "").replace(/[ \n\r]/g, " ");
    if (text) out.push({ text, ...(b ? { b: true } : {}), ...(i ? { i: true } : {}) });
    return;
  }
  if (node.name === "br") return;
  const style = node.attrs?.style ?? "";
  const nb = b || node.name === "b" || node.name === "strong" || /font-weight:\s*(bold|[6-9]00)/.test(style);
  const ni = i || node.name === "i" || node.name === "em" || /font-style:\s*italic/.test(style);
  for (const c of node.children ?? []) inlineRuns(c, nb, ni, out);
}

const BLOCK_TAGS = new Set(["div", "p", "li", "h1", "h2", "h3", "ul", "ol"]);

/** What the editor holds (a list of line elements) back to blocks. Stray text or inline elements between lines become a paragraph. */
export function domToBlocks(root: MiniNode): Block[] {
  const blocks: Block[] = [];
  let loose: Run[] | null = null;
  const closeLoose = () => {
    if (loose) blocks.push({ t: "p", runs: mergeRuns(loose) });
    loose = null;
  };
  for (const c of root.children ?? []) {
    if (BLOCK_TAGS.has(c.name)) {
      closeLoose();
      const runs: Run[] = [];
      inlineRuns({ name: "span", children: c.children }, false, false, runs);
      const t = (c.attrs?.["data-t"] as BlockType | undefined) ?? "p";
      const type: BlockType = t === "h" || t === "ul" || t === "ol" || t === "todo" ? t : "p";
      blocks.push({ t: type, ...(type === "todo" ? { done: c.attrs?.["data-done"] === "1" } : {}), runs: mergeRuns(runs) });
    } else if (c.name === "br") {
      closeLoose();
      blocks.push({ t: "p", runs: [] });
    } else {
      loose ??= [];
      inlineRuns(c, false, false, loose);
    }
  }
  closeLoose();
  return blocks.length ? blocks : [{ t: "p", runs: [] }];
}
