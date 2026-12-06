/** Turns the plain-text mails the app writes (Hebrew) into a right-to-left HTML mail, plus the signature they all end with. */

export const SIGNATURE = "נשלח ממערכת ניהול המשימות שלי";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Escapes a line and keeps the left-to-right pieces (amounts, model names, addresses) from being reordered by the
 * right-to-left text around them, which is what puts a colon or a bracket on the wrong side.
 */
const TOKEN = /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)])|(\$-?\d[\d.,]*)|([A-Za-z][A-Za-z0-9._/-]*[A-Za-z0-9])/g;

function inline(line: string): string {
  // split the raw text first and escape each piece on its own, so that entities such as &lt; are never mistaken for words
  let out = "";
  let last = 0;
  for (const m of line.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    out += esc(line.slice(last, at));
    out += m[1] ? `<a href="${esc(m[1])}" dir="ltr" style="color:#4f46e5">${esc(m[1])}</a>` : `<bdi dir="ltr">${esc(m[0])}</bdi>`;
    last = at + m[0].length;
  }
  return out + esc(line.slice(last));
}

/** The plain-text version: the body and, below it, the signature. */
export function plainWithSignature(body: string): string {
  return `${body}\n\n— ${SIGNATURE}`;
}

const NOTICE = /^זה מייל בדיקה/;

/** A full HTML document, aligned right: first line is the title, "- " lines are bullets, lines ending in ":" are headings. */
export function rtlHtml(body: string): string {
  const lines = body.split("\n");
  const titleAt = lines.findIndex((l) => l.trim() && !NOTICE.test(l));
  const out: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (!list.length) return;
    out.push(`<ul style="margin:4px 0 10px;padding:0 22px 0 0;direction:rtl;text-align:right">${list.join("")}</ul>`);
    list = [];
  };

  lines.forEach((raw, i) => {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
      return;
    }
    if (line.startsWith("- ")) {
      list.push(`<li style="margin:2px 0">${inline(line.slice(2))}</li>`);
      return;
    }
    flush();
    if (NOTICE.test(line)) out.push(`<p style="margin:0 0 14px;padding:8px 12px;background:#fef3c7;border-radius:8px;color:#92400e">${inline(line)}</p>`);
    else if (i === titleAt) out.push(`<h1 style="margin:0 0 4px;font-size:19px;line-height:1.4">${inline(line)}</h1>`);
    else if (line.endsWith(":")) out.push(`<p style="margin:12px 0 2px;font-weight:700">${inline(line)}</p>`);
    else out.push(`<p style="margin:2px 0">${inline(line)}</p>`);
  });
  flush();

  return `<!doctype html>
<html lang="he" dir="rtl">
<body dir="rtl" style="margin:0;padding:16px;background:#f1f5f9;direction:rtl;text-align:right;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a">
<div dir="rtl" style="max-width:560px;margin:0 auto;padding:20px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;direction:rtl;text-align:right;font-size:15px;line-height:1.6">
${out.join("\n")}
<div style="margin-top:22px;padding-top:12px;border-top:1px solid #e2e8f0;color:#64748b;font-size:13px;direction:rtl;text-align:right">${SIGNATURE}</div>
</div>
</body>
</html>`;
}
