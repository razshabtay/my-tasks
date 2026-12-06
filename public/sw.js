/* My Tasks service worker: lets the whole app open and run without a network connection.
 * - The app is a single document ("/"), so caching it (plus its hashed assets) is enough.
 * - Data lives in IndexedDB and is synced by the page itself, never through this worker.
 */
const VERSION = "v1";
const SHELL = `shell-${VERSION}`;
const ASSETS = `assets-${VERSION}`;
const PHOTOS = `photos-${VERSION}`;
const KEEP = [SHELL, ASSETS, PHOTOS];

/** Fetches the hashed JS/CSS a document references into the assets cache (the ones already there are skipped). */
async function warmAssets(html) {
  const urls = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)) urls.add(m[1]);
  const assets = await caches.open(ASSETS);
  await Promise.all([...urls].map(async (u) => ((await assets.match(u)) ? null : assets.add(u).catch(() => {}))));
}

async function precacheShell() {
  const cache = await caches.open(SHELL);
  const res = await fetch("/", { cache: "reload" });
  if (!res.ok) return;
  await cache.put("/", res.clone());
  // Warm the hashed JS/CSS the document references, so the very first offline launch works.
  await warmAssets(await res.text());
  await Promise.all(["/icon-192.png", "/icon-512.png", "/manifest.webmanifest"].map((u) => cache.add(u).catch(() => {})));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell().catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (!KEEP.includes(k)) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
}

async function networkFirstShell(request) {
  const cache = await caches.open(SHELL);
  try {
    const res = await Promise.race([fetch(request), timeout(4000)]);
    // Only the app document itself is the offline shell; other pages (e.g. /privacy) must not overwrite it.
    if (res.ok && new URL(request.url).pathname === "/") cache.put("/", res.clone());
    return res;
  } catch {
    return (await cache.match("/")) || new Response("offline", { status: 503, headers: { "Content-Type": "text/plain" } });
  }
}

/**
 * Opening the app: the saved document is shown at once, whatever the connection is like (the data is on the device anyway), and a
 * fresh copy is fetched behind it for the next launch. Waiting for the network first made every launch on a slow connection wait
 * for it (up to 4 s) before anything appeared. When the fresh copy differs, its scripts are saved too and the open page is told, so
 * it can offer to reload.
 */
async function openShell(event) {
  const cache = await caches.open(SHELL);
  const saved = await cache.match("/", { ignoreSearch: true });
  if (!saved) return networkFirstShell(event.request); // very first visit: nothing saved yet
  event.waitUntil(refreshShell(cache, saved.clone())); // a copy: the page is reading `saved` itself
  return saved;
}

async function refreshShell(cache, saved) {
  try {
    const res = await fetch("/", { cache: "no-cache" });
    if (!res.ok) return;
    const html = await res.clone().text();
    const changed = html !== (await saved.text());
    await warmAssets(html); // before the new document is saved, so it never points at scripts this device does not have
    await cache.put("/", res);
    if (changed) for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ type: "new-version" });
  } catch {
    /* offline or slow: the saved copy keeps serving */
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const fresh = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit || fresh;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(url.pathname === "/" ? openShell(event) : networkFirstShell(request));
    return;
  }
  if (url.pathname.startsWith("/api/attachments/")) {
    event.respondWith(cacheFirst(request, PHOTOS));
    return;
  }
  if (url.pathname.startsWith("/api/")) return; // sync, agent, transcribe: always live
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, ASSETS));
    return;
  }
  event.respondWith(staleWhileRevalidate(request, SHELL));
});
