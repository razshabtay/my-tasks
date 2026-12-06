import { describe, expect, it } from "vitest";
import { SIGNATURE, plainWithSignature, rtlHtml } from "./email-html";

const BODY = [
  "זה מייל בדיקה. הדוח האמיתי יגיע כל יום חמישי ב-12:00.",
  "",
  'דוח שבועי: כמה עולה ה-AI של "המשימות שלי"',
  "06/12/2026",
  "",
  "נשאר: $4.82 מתוך $5.00 (96%)",
  "",
  "על מה:",
  "- תמלול הקלטות (מיקרופון): $0.0006 (4 הקלטות)",
  "",
  "לפי מודל:",
  "- google/gemini-2.5-flash-lite: $0.0006",
  "",
  "כדי להוסיף יתרה: https://openrouter.ai/settings/credits",
].join("\n");

describe("right-to-left mail", () => {
  const html = rtlHtml(BODY);

  it("is aligned to the right at every level", () => {
    expect(html).toContain('<html lang="he" dir="rtl">');
    expect(html).toContain('<body dir="rtl"');
    expect(html).toMatch(/<div dir="rtl" style="[^"]*direction:rtl;text-align:right/);
    expect(html).not.toMatch(/text-align:left/);
  });

  it("ends with the signature, in both versions", () => {
    expect(html.trim().endsWith("</html>")).toBe(true);
    expect(html.indexOf(SIGNATURE)).toBeGreaterThan(html.indexOf("openrouter.ai"));
    expect(SIGNATURE).toBe("נשלח ממערכת ניהול המשימות שלי");
    expect(plainWithSignature("שלום").endsWith(SIGNATURE)).toBe(true);
  });

  it("makes the test notice a note, the first real line a title, and bullets a list", () => {
    expect(html).toContain("background:#fef3c7");
    expect(html).toMatch(/<h1[^>]*>דוח שבועי/);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toMatch(/<ul[^>]*><li[^>]*>תמלול הקלטות/);
    expect(html).toMatch(/<p style="margin:12px 0 2px;font-weight:700">על מה:<\/p>/);
  });

  it("keeps amounts, model names and links left-to-right inside the Hebrew", () => {
    expect(html).toContain('<bdi dir="ltr">$4.82</bdi>');
    expect(html).toContain('<bdi dir="ltr">google/gemini-2.5-flash-lite</bdi>: <bdi dir="ltr">$0.0006</bdi>');
    expect(html).toContain('<a href="https://openrouter.ai/settings/credits" dir="ltr"');
    expect(html).toContain("<bdi dir=\"ltr\">AI</bdi>");
  });

  it("escapes what it is given", () => {
    const evil = rtlHtml('כותרת\n- <script>alert("x")</script> & עוד');
    expect(evil).not.toContain("<script");
    expect(evil).not.toContain('"x"');
    expect(evil).toContain('&lt;<bdi dir="ltr">script</bdi>&gt;');
    expect(evil).toContain("&amp;");
    expect(evil).not.toContain("&<bdi");
  });

  it("does not swallow the punctuation after a link", () => {
    expect(rtlHtml("כותרת\nראו (https://example.com/a).")).toContain('href="https://example.com/a" dir="ltr"');
    expect(rtlHtml("כותרת\nראו (https://example.com/a).")).toContain("</a>).");
  });
});
