/* Setlifest service worker (PWA).
 *
 * Strategy:
 *  - App shell + static assets (same origin): stale-while-revalidate,
 *    so the installed app opens instantly and offline, and picks up a
 *    new deploy on the next open.
 *  - Page navigations: network-first, falling back to the cached
 *    shell when offline.
 *  - data/*.json snapshots (dollar rate / economic calendar):
 *    network-first, cached copy only as an offline fallback.
 *  - Everything else (POST ./actions, TGJU, Forex Factory, the AI
 *    APIs, Google): straight to the network, never cached. Google
 *    Fonts are the one cross-origin exception (cache-first) so the
 *    Vazirmatn font also works offline.
 */
const VERSION = "setlifest-v1";
const SHELL_CACHE = `${VERSION}-shell`;
const RUNTIME_CACHE = `${VERSION}-runtime`;
const FONT_CACHE = `${VERSION}-fonts`;

const SHELL_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./favicon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // Best effort: one missing file must not block installation.
      await Promise.allSettled(SHELL_URLS.map((url) => cache.add(url)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, RUNTIME_CACHE, FONT_CACHE]);
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => !keep.has(name)).map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached =
      (await cache.match(request, { ignoreSearch: true })) ||
      (fallbackUrl
        ? await cache.match(fallbackUrl, { ignoreSearch: true })
        : undefined);
    if (cached) return cached;
    throw error;
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request)
    .then((response) => {
      if (response && (response.ok || response.type === "opaque")) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => undefined);
  if (cached) {
    // Refresh in the background; serve the cached copy now.
    network.catch(() => undefined);
    return cached;
  }
  const response = await network;
  if (response) return response;
  throw new Error("offline and not cached");
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) {
    if (
      url.hostname === "fonts.googleapis.com" ||
      url.hostname === "fonts.gstatic.com"
    ) {
      event.respondWith(staleWhileRevalidate(request, FONT_CACHE));
    }
    // TGJU / Forex Factory / AI / Google: network only, never cached.
    return;
  }

  // The backend endpoint is never cached (POSTs already bypass above).
  if (url.pathname.endsWith("/actions")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, SHELL_CACHE, "./index.html"));
    return;
  }

  if (url.pathname.includes("/data/") && url.pathname.endsWith(".json")) {
    event.respondWith(networkFirst(request, RUNTIME_CACHE));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
});
