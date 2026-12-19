import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Standalone build (GitHub / own domain). The client root is client/,
// the production build lands in client/dist, and in development the
// /actions calls are proxied to the standalone Bun server
// (server/src/standalone.ts, port 8787). A relative base keeps the
// same build working at the root of setlifest.cv, under a GitHub
// Pages subpath (padraeth.github.io/Setlifest/), and inside the
// Capacitor Android app.
export default defineConfig({
  root: "client",
  base: "./",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 2500,
    target: "es2022",
    modulePreload: { polyfill: false },
    reportCompressedSize: false,
  },
  server: {
    port: 5173,
    proxy: {
      "/actions": "http://localhost:8787",
    },
  },
});
