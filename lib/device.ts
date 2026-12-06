/**
 * True on an iPhone. The class is put on <html> before the first paint by the small script in app/layout.tsx (the same check that
 * makes the text a little larger there). Only meaningful in the browser, after the page has loaded.
 */
export function isIphone(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("iphone");
}
