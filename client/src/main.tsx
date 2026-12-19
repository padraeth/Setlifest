import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

const rootEl = document.querySelector<HTMLElement>("[data-setlifest-root]");
if (!rootEl) {
  throw new Error("missing Setlifest root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// PWA: register the service worker (client/public/sw.js) so the web
// build is installable and opens offline. Production only — the dev
// server and the Android app (which already bundles the files) do
// not need it, and a relative path keeps it working on the custom
// domain, under a GitHub Pages subpath, and on any other host.
if (
  import.meta.env.PROD &&
  "serviceWorker" in navigator &&
  window.location.protocol.startsWith("http")
) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Installation is best-effort; the app works without it.
    });
  });
}
