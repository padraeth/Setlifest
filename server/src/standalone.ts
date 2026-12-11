// Standalone Setlifest server (GitHub / own-domain hosting).
//
//   bun run build   # builds the client into client/dist (Vite)
//   bun run start   # this server: static client + POST /actions
//
// It serves the built client and answers the same three backend calls
// the app makes inside Muse, using the shared logic in ./core.ts:
//   POST /actions  { "action": "verifyPermanentPassword", "args": { "password": "…" } }
//   POST /actions  { "action": "getUsdTomanRate", "args": {} }
//   POST /actions  { "action": "getForexCalendar", "args": {} }
// Port comes from the PORT environment variable (default 8787).
import {
  configurePermanentPasswordVerifier,
  getForexCalendar,
  getUsdTomanRate,
  verifyPermanentPassword,
} from "./core";

// Permanent recovery password verifier from the server environment
// (never committed to the repo — see README / .env.example).
configurePermanentPasswordVerifier(
  Bun.env.SETLIFEST_PERMANENT_PASSWORD_SALT,
  Bun.env.SETLIFEST_PERMANENT_PASSWORD_HASH,
);

const PORT = Number(Bun.env.PORT || 8787);
const CLIENT_DIST = decodeURIComponent(
  new URL("../../client/dist/", import.meta.url).pathname,
);

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".zip": "application/zip",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

async function handleAction(request: Request): Promise<Response> {
  let payload: { action?: unknown; args?: unknown };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }
  const args =
    payload.args && typeof payload.args === "object"
      ? (payload.args as Record<string, unknown>)
      : {};
  switch (payload.action) {
    case "verifyPermanentPassword": {
      const password = typeof args.password === "string" ? args.password : "";
      if (password.length > 200) {
        return jsonResponse({ error: "password_too_long" }, 400);
      }
      return jsonResponse(await verifyPermanentPassword(password));
    }
    case "getUsdTomanRate":
      return jsonResponse(await getUsdTomanRate());
    case "getForexCalendar":
      return jsonResponse(await getForexCalendar());
    default:
      return jsonResponse({ error: "unknown_action" }, 404);
  }
}

async function serveStatic(pathname: string): Promise<Response> {
  const decoded = decodeURIComponent(pathname);
  const relative = decoded === "/" ? "index.html" : decoded.slice(1);
  // Never escape client/dist.
  if (relative.split("/").includes("..")) {
    return new Response("Not found", { status: 404 });
  }
  const file = Bun.file(CLIENT_DIST + relative);
  if (await file.exists()) {
    const dot = relative.lastIndexOf(".");
    const ext = dot >= 0 ? relative.slice(dot).toLowerCase() : "";
    return new Response(file, {
      headers: {
        "Content-Type": CONTENT_TYPES[ext] || "application/octet-stream",
        "Cache-Control": relative.startsWith("assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      },
    });
  }
  // SPA fallback: unknown paths open the app.
  const index = Bun.file(`${CLIENT_DIST}index.html`);
  if (await index.exists()) {
    return new Response(index, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  }
  return new Response(
    "Setlifest client is not built yet. Run: bun install && bun run build",
    { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
}

const server = Bun.serve({
  port: PORT,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/actions") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "method_not_allowed" }, 405);
      }
      return handleAction(request);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    return serveStatic(url.pathname);
  },
});

console.log(`Setlifest standalone server: http://localhost:${server.port}`);
