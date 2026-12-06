/**
 * True on an iPhone. The class is put on <html> before the first paint by the small script in app/layout.tsx (the same check that
 * makes the text a little larger there). Only meaningful in the browser, after the page has loaded.
 */
export function isIphone(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("iphone");
}

/**
 * True on an iPad. Since iPadOS 13 an iPad says it is a Mac, so the telling sign is a Mac that has a touch screen
 * (no Mac has one); older iPads still say "iPad".
 */
export function isIpad(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

/**
 * iPhone and iPad put their own bar (arrows and a check mark) above the keyboard whenever a text field takes focus, and no web page
 * can hide it. So a form that opens on one of them should not grab the keyboard by itself: the bar then shows only when a field is touched.
 */
export function avoidAutoKeyboard(): boolean {
  return isIphone() || isIpad();
}
