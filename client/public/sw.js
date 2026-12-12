/* Setlifest service worker (PWA).
 *
 * Strategy:
 *  - App shell + static assets (same origin): stale-while-revalidate,
 *    so the installed app opens instantly and offline, and picks up a
 *    new deploy on the next open.
 *  - Page navigations: network, but only briefly — if it has not
 *    answered within NAV_NETWORK_TIMEOUT_MS the cached shell is
 *    served immediately (reloads stay instant on slow connections)
 *    while the network response still updates the cache for the
 *    next open. Offline falls back to the cached shell.
 *  - data/*.json snapshots (dollar rate / economic calendar):
 *    network-first, cached copy only as an offline fallback.
 *  - Everything else (POST ./actions, TGJU, Forex Factory, the AI
 *    APIs, Google): straight to the network, never cached. The
 *    Vazirmatn font is self-hosted, so it is cached like the shell.
 */
const VERSION = "setlifest-v2";
const SHELL_CACHE = `${VERSION}-shell`;
const RUNTIME_CACHE = `${VERSION}-runtime`;
const NAV_NETWORK_TIMEOUT_MS = 700;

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
      const keep = new Set([SHELL_CACHE, RUNTIME_CACHE]);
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

// Navigation: give the network a short chance to deliver a fresh
// shell (so a new deploy shows right away on a good connection); if
// it is slower than that, serve the cached shell now and let the
// network finish in the background to refresh the cache. Waiting on
// the network unconditionally made every reload feel slow.
async function navigationResponse(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached =
    (await cache.match(request, { ignoreSearch: true })) ||
    (await cache.match("./index.html", { ignoreSearch: true }));
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        cache.put("./index.html", response.clone());
      }
      return response;
    })
    .catch(() => undefined);
  if (!cached) {
    const response = await network;
    if (response) return response;
    throw new Error("offline and no cached shell");
  }
  const winner = await Promise.race([
    network,
    new Promise((resolve) =>
      setTimeout(() => resolve(undefined), NAV_NETWORK_TIMEOUT_MS),
    ),
  ]);
  return winner && winner.ok ? winner : cached;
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
    // TGJU / Forex Factory / AI / Google: network only, never cached.
    return;
  }

  // The backend endpoint is never cached (POSTs already bypass above).
  if (url.pathname.endsWith("/actions")) return;

  if (request.mode === "navigate") {
    event.respondWith(navigationResponse(request));
    return;
  }

  if (url.pathname.includes("/data/") && url.pathname.endsWith(".json")) {
    event.respondWith(networkFirst(request, RUNTIME_CACHE));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
});
