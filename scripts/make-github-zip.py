#!/usr/bin/env python3
"""Build the complete GitHub-ready Setlifest project ZIP.

Usage:
    python3 scripts/make-github-zip.py

Writes:
    setlifest-github.zip   (at the project root — a standalone file
                            to share/upload; it is NOT bundled into
                            the app and there is no download button
                            for it inside the app)

The archive contains the full frontend + backend source, every config
file, README, .gitignore, the logo / 1024x1024 icon assets and the
widget modules, adapted to run standalone (Vite + Bun) outside Muse:
the three Muse-specific client files (main.tsx, api.ts and the
actionFields macro import in App.tsx) are swapped for standalone
equivalents with the same behaviour, and package.json drops the Muse
SDK in favour of Vite. Everything else is byte-for-byte the project
source. The permanent-password verifier is stripped from the export
(see collect_files), so the archive is safe to put on GitHub.

The export is deployment-ready for GitHub: a static build for GitHub
Pages (custom domain setlifest.cv via CNAME; the client reads the
TGJU dollar rate and the Forex Factory calendar directly / from the
shipped data snapshots when no server answers), a complete PWA
(manifest + service worker + icons in client/public/), the Capacitor
Android project (android/ + capacitor.config.ts), and GitHub Actions
workflows for the Pages deploy (with a 4-hourly data refresh) and
the Android APK build (.github/workflows/).
"""

import hashlib
import io
import json
import re
import sys
import zipfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOP = "setlifest"

# Standalone-only dependency versions (the rest are read from the
# project package.json so the export never drifts from the app).
VITE_VERSION = "^6.3.5"
PLUGIN_REACT_VERSION = "^4.4.1"
TAILWIND_VITE_VERSION = "^4.1.13"
CAPACITOR_VERSION = "^9.2.0"

STANDALONE_MAIN_TSX = """\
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
"""

STANDALONE_API_TS = r'''
// Client for the three Setlifest backend calls. The same build runs
// in three homes, and this file picks the right path by itself:
//
//   1. With the standalone server (server/src/standalone.ts): the
//      calls go to POST ./actions, exactly as inside Muse.
//   2. Static hosting (GitHub Pages at setlifest.cv) and the Android
//      app (Capacitor): there is no server, so the dollar rate is
//      read straight from TGJU (its mirrors send CORS headers) and
//      the economic calendar straight from the Forex Factory feed
//      (natively in the Android app, where CapacitorHttp is not
//      bound by CORS). When a direct read is impossible — the Forex
//      Factory feed sends no CORS headers, so a browser blocks it —
//      the same-origin snapshot shipped with the deploy
//      (data/forex-calendar.json, refreshed by the Pages workflow
//      every 4 hours) is used instead. The snapshot's fetchedAt is
//      reported honestly, so the app can show how fresh it is.
//   3. The permanent recovery password can only be checked by a
//      server (its hash must never ship in public client code), so
//      on static hosting that check simply never passes; the normal
//      persistent login is unaffected.
import { Capacitor, CapacitorHttp } from "@capacitor/core";

export type UsdTomanRateResult = {
  ok: boolean;
  rateToman: number | null;
  rateRial: number | null;
  asOf: string | null;
  fetchedAt: string;
  changePercent: number | null;
  source: string;
  sourceUrl: string;
  error: string | null;
};

export type ForexEvent = {
  id: string;
  title: string;
  currency: string;
  impact: "High" | "Medium" | "Low" | "Holiday";
  at: string | null;
  date: string;
  forecast: string;
  previous: string;
  url: string;
};

export type ForexCalendarResult = {
  ok: boolean;
  events: ForexEvent[];
  fetchedAt: string;
  stale: boolean;
  error: string | null;
};

// ---- Server path (standalone hosting) ----
// Probed once: after the first failed ./actions call the client
// stays in static mode for the session instead of posting to a
// missing endpoint every minute.
let serverAvailable: boolean | null = null;

async function callServerAction<T>(
  action: string,
  args: unknown,
): Promise<T | null> {
  try {
    const response = await fetch("./actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, args }),
    });
    if (!response.ok) {
      throw new Error(`Setlifest server error (${response.status})`);
    }
    const data = (await response.json()) as T;
    serverAvailable = true;
    return data;
  } catch {
    serverAvailable = false;
    return null;
  }
}

// ---- Direct reads (static hosting / Android app) ----
async function fetchText(url: string): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    // Native HTTP is not bound by CORS, so the Forex Factory feed
    // can be read directly inside the Android app.
    const response = await CapacitorHttp.get({
      url,
      headers: { Accept: "application/json, text/xml" },
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status} for ${url}`);
    }
    return typeof response.data === "string"
      ? response.data
      : JSON.stringify(response.data);
  }
  const response = await fetch(url, {
    headers: { Accept: "application/json, text/xml" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  return response.text();
}

async function fetchJson(url: string): Promise<unknown> {
  return JSON.parse(await fetchText(url)) as unknown;
}

// TGJU quotes the free-market dollar (price_dollar_rl) in Rial;
// Toman is Rial / 10. call2-call4 and the widget endpoint send
// `Access-Control-Allow-Origin: *`, so a browser can read them
// directly; call1 is kept last for the native app.
const TGJU_SOURCE_URL = "https://www.tgju.org/profile/price_dollar_rl";
const TGJU_MIRRORS = [
  "https://call2.tgju.org/ajax.json",
  "https://call3.tgju.org/ajax.json",
  "https://call4.tgju.org/ajax.json",
  "https://call1.tgju.org/ajax.json",
];
const TGJU_WIDGET_URL =
  "https://api.tgju.org/v1/widget/tmp?keys=price_dollar_rl";

function parseRateNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value !== "string") return null;
  const normalized = value
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[^0-9.]/g, "");
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function toUsdRateResult(
  rateRial: number | null,
  asOf: unknown,
  changePercent: unknown,
): UsdTomanRateResult | null {
  // Same sanity band as the server: a changed feed shape must never
  // turn into a silently wrong conversion.
  if (!rateRial || rateRial < 100_000 || rateRial > 100_000_000) return null;
  return {
    ok: true,
    rateRial,
    rateToman: rateRial / 10,
    asOf:
      typeof asOf === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(asOf)
        ? asOf
        : null,
    fetchedAt: new Date().toISOString(),
    changePercent:
      typeof changePercent === "number" && Number.isFinite(changePercent)
        ? changePercent
        : null,
    source: "TGJU",
    sourceUrl: TGJU_SOURCE_URL,
    error: null,
  };
}

async function fetchUsdRateDirect(): Promise<UsdTomanRateResult | null> {
  for (const url of TGJU_MIRRORS) {
    try {
      const data = (await fetchJson(url)) as {
        current?: Record<
          string,
          { p?: unknown; ts?: unknown; dp?: unknown } | undefined
        >;
      };
      const dollar = data?.current?.price_dollar_rl;
      const rate = toUsdRateResult(
        parseRateNumber(dollar?.p),
        dollar?.ts,
        dollar?.dp,
      );
      if (rate) return rate;
    } catch {
      // Try the next mirror.
    }
  }
  try {
    const data = (await fetchJson(TGJU_WIDGET_URL)) as {
      response?: {
        indicators?: Array<{ p?: unknown; dp?: unknown; updated_at?: unknown }>;
      };
    };
    const dollar = data?.response?.indicators?.[0];
    return toUsdRateResult(
      parseRateNumber(dollar?.p),
      dollar?.updated_at,
      dollar?.dp,
    );
  } catch {
    return null;
  }
}

// Forex Factory economic calendar (the faireconomy feed). XML first
// (it carries the per-event forexfactory.com links), JSON as twin.
const FF_XML_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.xml";
const FF_JSON_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
const FOREX_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const FOREX_SNAPSHOT_RETRY_MS = 30 * 60 * 1000;

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function xmlTag(block: string, tag: string): string {
  const match = block.match(
    new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"),
  );
  return match?.[1] ? decodeXmlEntities(match[1]).trim() : "";
}

function normalizeImpact(value: unknown): ForexEvent["impact"] {
  return value === "High" || value === "Medium" || value === "Holiday"
    ? value
    : "Low";
}

function validForexFactoryUrl(value: string): string {
  try {
    const parsed = new URL(value);
    if (
      parsed.protocol === "https:" &&
      (parsed.hostname === "forexfactory.com" ||
        parsed.hostname.endsWith(".forexfactory.com"))
    ) {
      return value;
    }
  } catch {
    // Not a URL — drop it.
  }
  return "";
}

function makeForexEvent(
  raw: Omit<ForexEvent, "id">,
  index: number,
): ForexEvent | null {
  if (!raw.title || !/^[A-Z]{3}$/.test(raw.currency)) return null;
  return {
    ...raw,
    title: raw.title.slice(0, 200),
    forecast: raw.forecast.slice(0, 40),
    previous: raw.previous.slice(0, 40),
    id: `${raw.at ?? raw.date}|${raw.currency}|${raw.title}|${index}`,
  };
}

function sortForexEvents(events: ForexEvent[]): ForexEvent[] {
  return events.sort((a, b) => {
    const aKey = a.at ?? `${a.date}T00:00:00.000Z`;
    const bKey = b.at ?? `${b.date}T00:00:00.000Z`;
    return aKey < bKey ? -1 : aKey > bKey ? 1 : 0;
  });
}

function parseForexFactoryXml(xml: string): ForexEvent[] {
  const events: ForexEvent[] = [];
  const blocks = xml.match(/<event(?:\s[^>]*)?>[\s\S]*?<\/event>/gi) || [];
  blocks.forEach((block, index) => {
    const dateMatch = xmlTag(block, "date").match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (!dateMatch) return;
    const [, month = "01", day = "01", year = "1970"] = dateMatch;
    const date = `${year}-${month}-${day}`;
    const timeMatch = xmlTag(block, "time").match(/^(\d{1,2}):(\d{2})(am|pm)$/i);
    let at: string | null = null;
    if (timeMatch) {
      const [, hourText = "0", minuteText = "0", meridiem = "am"] = timeMatch;
      let hour = Number(hourText) % 12;
      if (meridiem.toLowerCase() === "pm") hour += 12;
      at = new Date(
        Date.UTC(
          Number(year),
          Number(month) - 1,
          Number(day),
          hour,
          Number(minuteText),
        ),
      ).toISOString();
    }
    const event = makeForexEvent(
      {
        title: xmlTag(block, "title"),
        currency: xmlTag(block, "country").toUpperCase(),
        impact: normalizeImpact(xmlTag(block, "impact")),
        at,
        date,
        forecast: xmlTag(block, "forecast"),
        previous: xmlTag(block, "previous"),
        url: validForexFactoryUrl(xmlTag(block, "url")),
      },
      index,
    );
    if (event) events.push(event);
  });
  return sortForexEvents(events);
}

function parseForexFactoryJson(data: unknown): ForexEvent[] {
  if (!Array.isArray(data)) return [];
  const events: ForexEvent[] = [];
  data.forEach((row, index) => {
    if (!row || typeof row !== "object") return;
    const item = row as Record<string, unknown>;
    const atMs = typeof item.date === "string" ? Date.parse(item.date) : NaN;
    if (!Number.isFinite(atMs)) return;
    const event = makeForexEvent(
      {
        title: typeof item.title === "string" ? item.title.trim() : "",
        currency:
          typeof item.country === "string"
            ? item.country.trim().toUpperCase()
            : "",
        impact: normalizeImpact(item.impact),
        at: new Date(atMs).toISOString(),
        date: new Date(atMs).toISOString().slice(0, 10),
        forecast: typeof item.forecast === "string" ? item.forecast.trim() : "",
        previous: typeof item.previous === "string" ? item.previous.trim() : "",
        url: "",
      },
      index,
    );
    if (event) events.push(event);
  });
  return sortForexEvents(events);
}

async function fetchForexCalendarDirect(): Promise<ForexEvent[]> {
  try {
    const events = parseForexFactoryXml(await fetchText(FF_XML_URL));
    if (events.length > 0) return events;
  } catch {
    // Blocked by CORS in a browser, or the feed is down: try the twin.
  }
  try {
    return parseForexFactoryJson(await fetchJson(FF_JSON_URL));
  } catch {
    return [];
  }
}

// ---- Same-origin snapshots shipped with the static deploy ----
// Written by scripts/fetch-static-data.ts (the Pages workflow runs
// it before every build and every 4 hours on a schedule).
async function fetchUsdRateSnapshot(): Promise<UsdTomanRateResult | null> {
  try {
    const data = (await fetchJson("./data/usd-rate.json")) as Partial<
      UsdTomanRateResult
    >;
    if (data?.ok && typeof data.rateToman === "number" && data.rateToman > 0) {
      return {
        ok: true,
        rateToman: data.rateToman,
        rateRial:
          typeof data.rateRial === "number" ? data.rateRial : data.rateToman * 10,
        asOf: typeof data.asOf === "string" ? data.asOf : null,
        fetchedAt:
          typeof data.fetchedAt === "string"
            ? data.fetchedAt
            : new Date().toISOString(),
        changePercent:
          typeof data.changePercent === "number" ? data.changePercent : null,
        source: "TGJU",
        sourceUrl: TGJU_SOURCE_URL,
        error: null,
      };
    }
  } catch {
    // No snapshot shipped with this build.
  }
  return null;
}

async function fetchForexCalendarSnapshot(): Promise<ForexCalendarResult | null> {
  try {
    const data = (await fetchJson("./data/forex-calendar.json")) as Partial<
      ForexCalendarResult
    >;
    if (data?.ok && Array.isArray(data.events) && data.events.length > 0) {
      const fetchedAt =
        typeof data.fetchedAt === "string"
          ? data.fetchedAt
          : new Date().toISOString();
      const fetchedMs = Date.parse(fetchedAt);
      return {
        ok: true,
        events: data.events,
        fetchedAt,
        stale:
          !Number.isFinite(fetchedMs) ||
          Date.now() - fetchedMs >= FOREX_CACHE_TTL_MS,
        error: null,
      };
    }
  } catch {
    // No snapshot shipped with this build.
  }
  return null;
}

// ---- Public API (same three calls in every home) ----
let usdRateCache: { value: UsdTomanRateResult; fetchedAtMs: number } | null =
  null;
let forexCalendarCache: {
  value: ForexCalendarResult;
  fetchedAtMs: number;
  ttlMs: number;
} | null = null;

export const api = {
  // Server-only by design (see the header note). Always probed, so
  // recovery works whenever the standalone server is there.
  verifyPermanentPassword: async (args: {
    password: string;
  }): Promise<{ ok: boolean }> => {
    const result = await callServerAction<{ ok: boolean }>(
      "verifyPermanentPassword",
      args,
    );
    return result ?? { ok: false };
  },

  getUsdTomanRate: async (
    _args: Record<string, never> = {},
  ): Promise<UsdTomanRateResult> => {
    if (serverAvailable !== false) {
      const result = await callServerAction<UsdTomanRateResult>(
        "getUsdTomanRate",
        {},
      );
      if (result) return result;
    }
    const nowMs = Date.now();
    if (usdRateCache && nowMs - usdRateCache.fetchedAtMs < 30_000) {
      return usdRateCache.value;
    }
    const fresh =
      (await fetchUsdRateDirect()) ?? (await fetchUsdRateSnapshot());
    if (fresh) {
      usdRateCache = { value: fresh, fetchedAtMs: nowMs };
      return fresh;
    }
    if (usdRateCache) return usdRateCache.value;
    return {
      ok: false,
      rateToman: null,
      rateRial: null,
      asOf: null,
      fetchedAt: new Date(nowMs).toISOString(),
      changePercent: null,
      source: "TGJU",
      sourceUrl: TGJU_SOURCE_URL,
      error: "rate_unavailable",
    };
  },

  getForexCalendar: async (
    _args: Record<string, never> = {},
  ): Promise<ForexCalendarResult> => {
    if (serverAvailable !== false) {
      const result = await callServerAction<ForexCalendarResult>(
        "getForexCalendar",
        {},
      );
      if (result) return result;
    }
    const nowMs = Date.now();
    if (
      forexCalendarCache &&
      nowMs - forexCalendarCache.fetchedAtMs < forexCalendarCache.ttlMs
    ) {
      return forexCalendarCache.value;
    }
    const directEvents = await fetchForexCalendarDirect();
    if (directEvents.length > 0) {
      const value: ForexCalendarResult = {
        ok: true,
        events: directEvents,
        fetchedAt: new Date(nowMs).toISOString(),
        stale: false,
        error: null,
      };
      forexCalendarCache = {
        value,
        fetchedAtMs: nowMs,
        ttlMs: FOREX_CACHE_TTL_MS,
      };
      return value;
    }
    const snapshot = await fetchForexCalendarSnapshot();
    if (snapshot) {
      forexCalendarCache = {
        value: snapshot,
        fetchedAtMs: nowMs,
        ttlMs: FOREX_SNAPSHOT_RETRY_MS,
      };
      return snapshot;
    }
    if (forexCalendarCache) {
      return { ...forexCalendarCache.value, stale: true };
    }
    return {
      ok: false,
      events: [],
      fetchedAt: new Date(nowMs).toISOString(),
      stale: false,
      error: "calendar_unavailable",
    };
  },
};
'''

VITE_CONFIG_TS = """\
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
"""

GITIGNORE = """\
# Dependencies
node_modules/

# Build output
dist/
client/dist/
server/dist/
.vite/
*.tsbuildinfo

# Environment / secrets
.env
.env.*
!.env.example

# Local data (the app keeps its data in the browser; never commit it)
*.db
*.db-shm
*.db-wal
setlifest-backup-*.json

# Generated project archive at the repo root (regenerate: bun run zip)
/setlifest-github.zip

# Android / Capacitor generated files (regenerated by `bunx cap sync`)
android/.gradle/
android/app/build/
android/build/
android/local.properties
android/app/src/main/assets/public/
android/app/src/main/assets/capacitor.config.json
android/app/src/main/assets/capacitor.plugins.json
android/capacitor-cordova-android-plugins/
*.keystore
*.jks
*.p12
keystore.properties
github-secrets-to-add.txt

# OS / editor
.DS_Store
*.log
.idea/
.vscode/
"""

ENV_EXAMPLE = """\
# Port for the standalone server (server/src/standalone.ts).
PORT=8787

# Permanent recovery password verifier (forgot-password flow).
# Generate your own salt + hash (see README) and put them ONLY here /
# in your server environment — never commit the real values.
SETLIFEST_PERMANENT_PASSWORD_SALT=
SETLIFEST_PERMANENT_PASSWORD_HASH=
"""


README_MD = """\
# Setlifest — Personal Life OS

![Setlifest](client/src/assets/setlifest-logo.png)

ستلایفست یک «سیستم‌عامل زندگی شخصی» فارسی/انگلیسی است: عادت‌ها، هدف‌ها و
کارها، نقشه راه گره‌ای (Roadmap)، بخش ترید (ژورنال، زمان سشن‌ها، خبرهای
تقویم اقتصادی)، کتابخانه (دوره‌ها، کتاب‌ها، فیلم و سریال، لیست خرید،
بهترین لحظات، سفرها، چالش‌ها و مدیریت مالی دلاری/پس‌انداز/هدف مالی)،
تقویم شمسی، «زمان» (تایمر، پومودورو و آلارم بیداری با چالش)، ماشین حساب
علمی و دستیار هوش مصنوعی داخل برنامه که به همه بخش‌ها دسترسی دارد.

ورود برنامه ماندگار است: یک بار که رمز را بزنید، دفعات بعد برنامه مستقیم
بدون پرسیدن رمز باز می‌شود؛ برای قفل‌کردن دوباره از تنظیمات گزینه
«خروج از حساب» را بزنید.

## پیش‌نیاز

- [Bun](https://bun.sh) نسخه 1.3 یا جدیدتر (مدیر بسته و ران‌تایم سرور)
- Node.js نسخه 24 یا جدیدتر فقط برای Capacitor CLI (ساخت اپ اندروید)
- پایتون 3 فقط برای ساخت دوباره فایل ZIP پروژه لازم است (اختیاری)

## نصب و اجرا

```bash
bun install
```

### حالت توسعه (دو ترمینال)

```bash
# ترمینال ۱ — سرور بک‌اند (پورت 8787)
bun run server

# ترمینال ۲ — فرانت‌اند با Vite (پورت 5173، درخواست‌های /actions پروکسی می‌شوند)
bun run dev
```

بعد در مرورگر باز کنید: <http://localhost:5173>

### حالت نهایی (Production)

```bash
bun run build   # ساخت فرانت‌اند در client/dist
bun run start   # سرور مستقل: هم فایل‌های ساخته‌شده را سرو می‌کند هم /actions را
```

بعد در مرورگر باز کنید: <http://localhost:8787> — پورت با متغیر محیطی
`PORT` عوض می‌شود (نمونه در `.env.example`).

### بررسی تایپ‌ها

```bash
bun run typecheck
```

## ورود پیش‌فرض — حتماً عوضش کنید

- نام کاربری: `admin` — رمز: `123`
- بعد از اولین ورود، از **تنظیمات ← اطلاعات ورود** نام کاربری و رمز را
  عوض کنید. ورود ماندگار است و فقط با «خروج از حساب» در تنظیمات یا
  تغییر اطلاعات ورود، دفعه بعد دوباره رمز پرسیده می‌شود.
- «رمز همیشگی» بازیابی (فراموشی رمز) داخل کد و داخل این ZIP نیست؛ فقط
  هش SHA-256 نمک‌دار آن روی سرور خودتان نگه داشته می‌شود تا از روی
  ریپوی عمومی قابل حدس‌زدن نباشد. برای فعال‌کردنش روی سرور خودتان:
  یک نمک و هش تازه بسازید و در فایل `.env` (کنار `package.json`، از روی
  `.env.example`) بگذارید؛ مقادیر واقعی را هرگز روی GitHub نگذارید.

  ```bash
  python3 -c "import hashlib, secrets; salt = secrets.token_hex(16); pw = input('permanent password: '); print('SETLIFEST_PERMANENT_PASSWORD_SALT=' + salt); print('SETLIFEST_PERMANENT_PASSWORD_HASH=' + hashlib.sha256(f'{salt}:{pw}'.encode()).hexdigest())"
  ```

  تا وقتی این دو متغیر تنظیم نشده باشند، بررسی رمز همیشگی همیشه رد
  می‌شود و بقیه برنامه عادی کار می‌کند.

## ساختار پروژه

```
setlifest/
├── client/
│   ├── index.html              # نقطه ورود Vite
│   ├── public/
│   │   ├── manifest.webmanifest# مانیفست PWA (قابل نصب شدن)
│   │   ├── sw.js               # سرویس‌ورکر (آفلاین + نصب)
│   │   ├── icons/              # آیکون‌های PWA (۱۹۲/۵۱۲/ماسک‌پذیر/اپل)
│   │   ├── data/               # اسنپ‌شات نرخ دلار و تقویم اقتصادی (حالت استاتیک)
│   │   ├── CNAME               # دامنه setlifest.cv برای GitHub Pages
│   │   └── favicon.png
│   └── src/
│       ├── App.tsx             # بدنه اصلی برنامه (همه بخش‌ها)
│       ├── RoadmapWorkspace.tsx# بوم گره‌ای نقشه راه
│       ├── TradeSection.tsx    # ترید: ژورنال / زمان / خبر
│       ├── TradeJournal.tsx    # ژورنال و تحلیل معاملات
│       ├── TradeTime.tsx       # سشن‌های بازار و ساعت
│       ├── PersianCalendar.tsx # تقویم شمسی و مناسبت‌ها
│       ├── CalculatorBox.tsx   # ماشین حساب علمی
│       ├── Widgets.tsx         # ماژول‌های ویجت (۱×۱، ۵×۳ ترید، ۲×۲ کارها، پومودورو/تایمر)
│       ├── storageMirror.ts    # ذخیره‌سازی مطمئن (localStorage + آینه IndexedDB)
│       ├── api.ts              # سه فراخوانی بک‌اند؛ با سرور از ./actions، بدون سرور مستقیم از منبع عمومی
│       ├── main.tsx            # ورود React
│       ├── theme.css           # Tailwind CSS v4
│       └── assets/             # لوگو و آیکون ۱۰۲۴×۱۰۲۴
├── server/
│   └── src/
│       ├── core.ts             # منطق بک‌اند (بدون فریم‌ورک)
│       ├── standalone.ts       # سرور مستقل Bun (استاتیک + /actions)
│       ├── actions.ts          # آداپتر Muse (در اجرای مستقل لازم نیست)
│       └── schema.ts           # اسکیمای دیتابیس (فعلاً خالی؛ داده در مرورگر است)
├── android/                    # پروژه اندروید Capacitor (ساخت APK)
├── drizzle/                    # مایگریشن‌های SQL
├── scripts/
│   ├── make-github-zip.py      # ساخت دوباره ZIP کامل پروژه
│   └── fetch-static-data.ts    # تازه‌کردن اسنپ‌شات‌های حالت استاتیک
├── .github/workflows/
│   ├── pages.yml               # دیپلوی GitHub Pages (+ تازه‌سازی داده هر ۴ ساعت)
│   └── android.yml             # ساخت APK اندروید
├── capacitor.config.ts         # پیکربندی اپ اندروید (cv.setlifest.app)
├── CNAME                       # دامنه setlifest.cv
├── vite.config.ts
├── package.json
├── tsconfig.base.json
├── .gitignore
└── .env.example
```

## بک‌اند

سرور فقط سه کار انجام می‌دهد و بقیه برنامه سمت مرورگر است:

| اکشن | کار |
|---|---|
| `verifyPermanentPassword` | بررسی رمز همیشگی بازیابی (هش نمک‌دار سمت سرور) |
| `getUsdTomanRate` | قیمت لحظه‌ای دلار آزاد از TGJU (هر یک دقیقه در برنامه به‌روز می‌شود) |
| `getForexCalendar` | تقویم اقتصادی هفته از Forex Factory (کش ۱۲ ساعته) |

همه با `POST /actions` و بدنه `{ "action": "...", "args": { ... } }`
صدا زده می‌شوند. منطق مشترک در `server/src/core.ts` است؛
`server/src/standalone.ts` آن را برای اجرای مستقل سرو می‌کند و
`server/src/actions.ts` همان منطق را داخل Muse ارائه می‌دهد.

### حالت استاتیک (GitHub Pages و اپ اندروید، بدون سرور)

همان بیلد روی هاست استاتیک هم کامل کار می‌کند؛ کلاینت خودش تشخیص
می‌دهد سروری هست یا نه (`client/src/api.ts`):

- **قیمت دلار** مستقیم از TGJU خوانده می‌شود (آینه‌های TGJU هدر CORS
  دارند) و هر یک دقیقه خودکار به‌روز می‌شود.
- **تقویم اقتصادی** مستقیم از فید Forex Factory خوانده می‌شود؛ چون
  این فید هدر CORS ندارد و مرورگر جلوی خواندن مستقیمش را می‌گیرد،
  روی وب از اسنپ‌شات هم‌دامنه `data/forex-calendar.json` استفاده
  می‌شود که ورک‌فلوی Pages قبل از هر دیپلوی و هر ۴ ساعت یک بار با
  `bun run fetch-data` تازه‌اش می‌کند (در اپ اندروید خواندن مستقیم
  با HTTP بومی Capacitor انجام می‌شود).
- **ورود ماندگار** و همه داده‌ها سمت مرورگر/اپ هستند و بدون سرور هم
  سالم می‌مانند.
- فقط **رمز همیشگی بازیابی** به سرور نیاز دارد (هش آن نباید داخل کد
  عمومی باشد)؛ روی هاست استاتیک آن بررسی همیشه رد می‌شود و بقیه
  برنامه عادی کار می‌کند.

## داده‌ها و ذخیره‌سازی

- همه داده‌ها (متن، عکس، ویس، تراکنش، معامله، کار، عادت و…) همان لحظه
  در مرورگر ذخیره و در IndexedDB آینه می‌شوند تا با بستن و بازکردن
  برنامه یا پاک‌شدن حافظه مرورگر از بین نروند.
- از **تنظیمات ← بکاپ‌گیری** می‌توانید بکاپ کامل (همه اطلاعات + عکس‌ها و
  ویس‌ها) بگیرید و بازیابی کنید؛ با وصل‌کردن حساب گوگل، همین بکاپ کامل
  خودکار در Google Drive شما ذخیره می‌شود.
- برای کارکردن ورود گوگل روی دامنه خودتان، باید آدرس دامنه (Origin) را
  در Google Cloud Console در OAuth Client ثبت کنید.
- هوش مصنوعی داخل برنامه از **تنظیمات ← ثبت هوش مصنوعی** با کلید API
  خودتان (Gemini و…) فعال می‌شود؛ کلید فقط در مرورگر شما می‌ماند.

## وب، PWA و اپ اندروید

### GitHub Pages و دامنه setlifest.cv

1. محتویات این پروژه را در ریشه ریپو بگذارید (نه خود فایل ZIP و نه
   داخل یک پوشه اضافه) و روی شاخه `main` پوش کنید.
2. در ریپو: **Settings ← Pages ← Build and deployment ← Source** را
   روی **GitHub Actions** بگذارید. ورک‌فلوی
   `.github/workflows/pages.yml` با هر پوش، دستی از تب Actions، و هر
   ۴ ساعت (برای تازه‌ماندن تقویم اقتصادی) بیلد استاتیک را دیپلوی
   می‌کند.
3. دامنه از فایل `CNAME` خوانده می‌شود (`setlifest.cv`). در پنل DNS
   دامنه این رکوردها را بسازید تا دامنه به GitHub Pages وصل شود:

   | نوع | نام | مقدار |
   |---|---|---|
   | A | `@` | `185.199.108.153` |
   | A | `@` | `185.199.109.153` |
   | A | `@` | `185.199.110.153` |
   | A | `@` | `185.199.111.153` |
   | AAAA | `@` | `2606:50c0:8000::153` |
   | AAAA | `@` | `2606:50c0:8001::153` |
   | AAAA | `@` | `2606:50c0:8002::153` |
   | AAAA | `@` | `2606:50c0:8003::153` |
   | CNAME | `www` | `padraeth.github.io` |

4. بعد از سبز شدن بررسی DNS در **Settings ← Pages**، گزینه
   **Enforce HTTPS** را روشن کنید.
5. برای ورود گوگل روی دامنه، آدرس `https://setlifest.cv` را در
   Google Cloud Console در OAuth Client به‌عنوان Authorized
   JavaScript origin ثبت کنید.

### PWA (نصب روی گوشی و دسکتاپ)

بیلد وب یک PWA کامل است: `manifest.webmanifest` و سرویس‌ورکر
(`client/public/sw.js`) با آیکون‌های ۱۹۲/۵۱۲/ماسک‌پذیر. روی
setlifest.cv در مرورگر گوشی «Add to Home Screen / نصب برنامه» را
بزنید؛ برنامه مثل یک اپ جدا باز می‌شود و آفلاین هم بالا می‌آید
(داده‌ها روی خود گوشی می‌مانند).

### اپ اندروید (Capacitor)

پروژه اندروید در پوشه `android/` آماده است (`capacitor.config.ts`،
شناسه `cv.setlifest.app`). ساده‌ترین راه ساخت APK همان GitHub است:
ورک‌فلوی `.github/workflows/android.yml` با هر پوش روی `main` (یا
دستی از تب Actions) APK را می‌سازد؛ فایل آماده در همان اجرای
ورک‌فلو، بخش **Artifacts** با نام `setlifest-apk` قابل دانلود و
نصب مستقیم روی گوشی است.

ساخت محلی (Android Studio یا SDK + JDK 21):

```bash
bun install
bun run cap:sync        # بیلد وب + همگام‌سازی با پروژه اندروید
cd android
./gradlew assembleDebug # APK در app/build/outputs/apk/debug/
```

APK دیباگ برای نصب شخصی کافی است؛ برای انتشار (Play Store) باید
بیلد Release با کی‌استور خودتان امضا شود — کی‌استور را هرگز روی
GitHub نگذارید (در `.gitignore` هست).

### ویجت‌ها

ماژول‌های ویجت داخل کد هستند (`client/src/Widgets.tsx`): میانبر ۱×۱
بخش‌ها، ویجت ۵×۳ ترید (سشن‌ها + تقویم اقتصادی)، ویجت ۲×۲ کارهای هفتگی
و ویجت پومودورو/تایمر. فعلاً در رابط کاربری نمایش داده نمی‌شوند؛
آیکون ۱۰۲۴×۱۰۲۴ در `client/src/assets/setlifest-icon.png` و لوگوی
شفاف در `client/src/assets/setlifest-logo.png` است.

## ساخت دوباره ZIP پروژه

```bash
bun run zip
# یا: python3 scripts/make-github-zip.py
```

ZIP تازه با نام `setlifest-github.zip` در ریشه پروژه ساخته می‌شود؛
فایل برنامه داخل خود سایت نیست و دکمه دانلودی برای آن در برنامه وجود
ندارد — همین فایل جدا را هرجا خواستید بفرستید یا آپلود کنید.

## گذاشتن روی GitHub

```bash
git init
git add .
git commit -m "Setlifest — Personal Life OS"
git branch -M main
git remote add origin https://github.com/<username>/setlifest.git
git push -u origin main
```

---

## English summary

Setlifest is a Persian/English personal life OS: habits, goals and
tasks, a node-based roadmap, a trade section (journal, market-session
times, Forex Factory economic calendar), a library (courses, books,
movies/series, shopping, best moments, trips, challenges, dollar
finance / savings / financial goals), a Jalali calendar, timer /
pomodoro / wake-up alarms, a scientific calculator, and an in-app AI
assistant with access to every section. Login is persistent: enter the
password once and the app opens straight inside next time; use
**Settings → Log Out** to lock it again.

Run it with Bun: `bun install`, then `bun run server` + `bun run dev`
for development, or `bun run build` + `bun run start` for production
(<http://localhost:8787>). Default login is `admin` / `123` — change
it in Settings right away. All data lives in the browser
(localStorage mirrored to IndexedDB) with full backup/restore and
optional Google Drive sync. The backend (`server/src/core.ts`) only
verifies the permanent recovery password (salted hash), fetches the
TGJU dollar rate, and fetches the Forex Factory calendar.

Deployment: the same build runs statically on GitHub Pages (custom
domain `setlifest.cv` via `CNAME`; `.github/workflows/pages.yml`
deploys on push and every 4 hours to refresh the data snapshots in
`client/public/data/`), as an installable PWA (manifest + service
worker), and as an Android app through Capacitor (`android/`,
`capacitor.config.ts`, app id `cv.setlifest.app`;
`.github/workflows/android.yml` builds a downloadable APK artifact).
Without a server the client reads the TGJU rate directly and the
Forex Factory calendar directly (Android) or from the shipped
same-origin snapshot (web, because that feed sends no CORS headers);
only the permanent recovery password needs a server.
"""


def read_text(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def replace_once(text: str, old: str, new: str, where: str) -> str:
    if old not in text:
        raise SystemExit(f"export transform failed: pattern not found in {where}:\n{old}")
    return text.replace(old, new, 1)


def standalone_app_tsx() -> bytes:
    text = read_text("client/src/App.tsx")
    if "@hatch/space-sdk/fields" not in text:
        # Already the standalone version (regenerating from an
        # extracted archive): nothing to swap.
        return text.encode("utf-8")
    text = replace_once(
        text,
        "import { actionFields } from '@hatch/space-sdk/fields' with { type: 'macro' };\n"
        "import type { Actions } from '../../server/src/actions';\n"
        "\n"
        "const FIELDS = actionFields<typeof Actions>();",
        "// Input limits for the server calls (mirrors server/src/core.ts).\n"
        "const FIELDS = {\n"
        "  verifyPermanentPassword: { password: { maxLength: 200 } }\n"
        "};",
        "client/src/App.tsx",
    )
    return text.encode("utf-8")


def standalone_index_html() -> bytes:
    text = read_text("client/index.html")
    if 'src="/src/main.tsx"' in text:
        # Already the standalone version (regenerating from an
        # extracted archive).
        return text.encode("utf-8")
    text = replace_once(text, '<html lang="en">', '<html lang="fa">', "client/index.html")
    # Relative asset paths: the same build must work at the root of
    # setlifest.cv, under a GitHub Pages subpath, and in the
    # Capacitor Android app.
    text = replace_once(
        text,
        '<link rel="icon" href="data:," />',
        '<link rel="icon" type="image/png" href="favicon.png" />\n'
        '    <link rel="manifest" href="manifest.webmanifest" />\n'
        '    <link rel="apple-touch-icon" href="icons/apple-touch-icon.png" />\n'
        '    <meta name="theme-color" content="#06080D" />\n'
        '    <meta name="mobile-web-app-capable" content="yes" />\n'
        '    <meta name="apple-mobile-web-app-capable" content="yes" />\n'
        '    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />\n'
        '    <meta name="apple-mobile-web-app-title" content="Setlifest" />\n'
        '    <meta name="description" content="Setlifest — Personal Life OS" />',
        "client/index.html",
    )
    # Drop the Muse-specific favicon comment above the icon link.
    text = text.replace(
        "    <!-- Empty inline icon: stops the browser fetching /favicon.ico, which\n"
        "         lives outside the space's routes and fails auth. -->\n",
        "",
    )
    text = replace_once(
        text,
        '<script src="./src/main.tsx" type="module"></script>',
        '<script src="/src/main.tsx" type="module"></script>',
        "client/index.html",
    )
    text = replace_once(
        text,
        'data-generated-space-root=""',
        'data-setlifest-root=""',
        "client/index.html",
    )
    return text.encode("utf-8")


def standalone_package_json() -> bytes:
    source = json.loads(read_text("package.json"))
    deps = dict(source.get("dependencies", {}))
    deps.pop("@hatch/space-sdk", None)
    # Capacitor: @capacitor/core powers the native HTTP path in
    # client/src/api.ts, @capacitor/android is the Android platform.
    deps.update(
        {
            "@capacitor/android": CAPACITOR_VERSION,
            "@capacitor/core": CAPACITOR_VERSION,
        }
    )
    dev_deps = dict(source.get("devDependencies", {}))
    dev_deps.update(
        {
            "vite": VITE_VERSION,
            "@vitejs/plugin-react": PLUGIN_REACT_VERSION,
            "@tailwindcss/vite": TAILWIND_VITE_VERSION,
            "@capacitor/cli": CAPACITOR_VERSION,
        }
    )
    package = {
        "name": "setlifest",
        "version": source.get("version", "1.1.7"),
        "private": True,
        "description": "Setlifest — Personal Life OS (habits, goals, roadmap, trade journal, library, finance, Jalali calendar, timer, calculator, in-app AI).",
        "type": "module",
        "packageManager": source.get("packageManager", "bun@1.3.10"),
        "scripts": {
            "dev": "vite",
            "server": "bun --hot server/src/standalone.ts",
            "build": "vite build",
            "preview": "vite preview",
            "start": "bun server/src/standalone.ts",
            "typecheck": "tsc --noEmit -p client/tsconfig.json && tsc --noEmit -p server/tsconfig.json",
            "fetch-data": "bun scripts/fetch-static-data.ts",
            "cap:sync": "bun run build && cap sync android",
            "android:open": "cap open android",
            "zip": "python3 scripts/make-github-zip.py",
        },
        "dependencies": dict(sorted(deps.items())),
        "devDependencies": dict(sorted(dev_deps.items())),
    }
    return (json.dumps(package, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def standalone_tsconfig_base() -> bytes:
    base = json.loads(read_text("tsconfig.base.json"))
    options = base.get("compilerOptions", {})
    options.pop("incremental", None)
    options.pop("tsBuildInfoFile", None)
    return (json.dumps(base, indent=2) + "\n").encode("utf-8")


CLIENT_TSCONFIG = {
    "extends": "../tsconfig.base.json",
    "compilerOptions": {
        "lib": ["ES2022", "DOM", "DOM.Iterable"],
        "jsx": "react-jsx",
        "types": ["vite/client", "react", "react-dom"],
        "noEmit": True,
    },
    "include": ["src/**/*"],
}

# actions.ts is the Muse adapter (needs the Muse SDK), so the
# standalone typecheck covers core.ts + standalone.ts + schema.ts.
SERVER_TSCONFIG = {
    "extends": "../tsconfig.base.json",
    "compilerOptions": {
        "lib": ["ES2022"],
        "types": ["bun-types"],
        "noEmit": True,
    },
    "include": ["src/**/*"],
    "exclude": ["src/actions.ts"],
}


def collect_files() -> dict:
    files = {}

    # Frontend source (byte-for-byte, except the three standalone swaps).
    for path in sorted((ROOT / "client/src").rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(ROOT).as_posix()
        if rel == "client/src/App.tsx":
            files[rel] = standalone_app_tsx()
        elif rel == "client/src/main.tsx":
            files[rel] = STANDALONE_MAIN_TSX.encode("utf-8")
        elif rel == "client/src/api.ts":
            files[rel] = STANDALONE_API_TS.encode("utf-8")
        else:
            files[rel] = path.read_bytes()

    files["client/index.html"] = standalone_index_html()
    # PWA + static-hosting files, byte-for-byte: manifest, service
    # worker, icons, CNAME (setlifest.cv), .nojekyll and the data
    # snapshots the static client falls back to.
    for path in sorted((ROOT / "client/public").rglob("*")):
        if path.is_file():
            files[path.relative_to(ROOT).as_posix()] = path.read_bytes()
    files["client/tsconfig.json"] = (
        json.dumps(CLIENT_TSCONFIG, indent=2) + "\n"
    ).encode("utf-8")

    # Backend source (core + standalone + Muse adapter + schema).
    # core.ts is stripped of the private deployment's permanent-
    # password verifier fallback: the ZIP / public repo must never
    # carry a salt+hash that could be brute-forced offline. The
    # standalone server reads both from its environment instead.
    # (Stripped generically — this script ships inside the ZIP, so it
    # must not contain the verifier values itself.)
    for path in sorted((ROOT / "server/src").glob("*.ts")):
        rel = path.relative_to(ROOT).as_posix()
        if rel == "server/src/core.ts":
            text = path.read_text(encoding="utf-8")
            text, stripped = re.subn(
                r'(let permanentPassword(?:Salt|Hash) =\s*)"[^"]*"',
                r'\1""',
                text,
            )
            if stripped != 2:
                raise SystemExit(
                    f"export transform failed: stripped {stripped} verifier fallbacks in {rel}, expected 2"
                )
            files[rel] = text.encode("utf-8")
        else:
            files[rel] = path.read_bytes()
    files["server/tsconfig.json"] = (
        json.dumps(SERVER_TSCONFIG, indent=2) + "\n"
    ).encode("utf-8")

    # Database migrations.
    for path in sorted((ROOT / "drizzle").rglob("*")):
        if path.is_file():
            files[path.relative_to(ROOT).as_posix()] = path.read_bytes()

    # GitHub Actions workflows (Pages deploy + Android APK build).
    for path in sorted((ROOT / ".github/workflows").glob("*.yml")):
        if path.is_file():
            files[path.relative_to(ROOT).as_posix()] = path.read_bytes()

    # Capacitor Android project (source only: generated build output
    # and the synced web assets are recreated by `bunx cap sync`).
    android_skip_parts = (
        "/.gradle/",
        "/build/",
        "/app/src/main/assets/public/",
        "capacitor-cordova-android-plugins/",
    )
    android_skip_names = {
        "local.properties",
        "github-secrets-to-add.txt",
        "capacitor.config.json",
        "capacitor.plugins.json",
    }
    for path in sorted((ROOT / "android").rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(ROOT).as_posix()
        if path.name in android_skip_names:
            continue
        if rel.endswith("/res/xml/config.xml"):
            continue
        if any(part in f"/{rel}" for part in android_skip_parts):
            continue
        files[rel] = path.read_bytes()

    # Project root: configs, docs and the scripts.
    files["package.json"] = standalone_package_json()
    files["tsconfig.base.json"] = standalone_tsconfig_base()
    files["vite.config.ts"] = VITE_CONFIG_TS.encode("utf-8")
    files["capacitor.config.ts"] = (ROOT / "capacitor.config.ts").read_bytes()
    files["CNAME"] = (ROOT / "CNAME").read_bytes()
    files[".gitignore"] = GITIGNORE.encode("utf-8")
    files[".env.example"] = ENV_EXAMPLE.encode("utf-8")
    files["scripts/make-github-zip.py"] = Path(__file__).read_bytes()
    files["scripts/fetch-static-data.ts"] = (
        ROOT / "scripts/fetch-static-data.ts"
    ).read_bytes()

    return files


REQUIRED = [
    ".gitignore",
    ".env.example",
    "package.json",
    "vite.config.ts",
    "tsconfig.base.json",
    "client/index.html",
    "client/tsconfig.json",
    "client/public/favicon.png",
    "client/public/manifest.webmanifest",
    "client/public/sw.js",
    "client/public/CNAME",
    "client/public/oauth-callback.html",
    "android/app/src/main/java/cv/setlifest/app/MainActivity.java",
    "android/app/src/main/java/cv/setlifest/app/SetlifestNativePlugin.java",
    "android/app/src/main/java/cv/setlifest/app/WidgetData.java",
    "android/app/src/main/java/cv/setlifest/app/ShortcutWidget.java",
    "android/app/src/main/java/cv/setlifest/app/ShortcutConfigActivity.java",
    "android/app/src/main/java/cv/setlifest/app/TradeWidget.java",
    "android/app/src/main/java/cv/setlifest/app/TasksWidget.java",
    "android/app/src/main/java/cv/setlifest/app/WidgetArt.java",
    "android/app/src/main/java/cv/setlifest/app/WidgetConfigActivity.java",
    "android/app/src/main/java/cv/setlifest/app/WidgetRefreshReceiver.java",
    "android/app/src/main/res/drawable/widget_edit_bg.xml",
    "android/app/src/main/res/layout/widget_shortcut.xml",
    "android/app/src/main/res/layout/widget_trade.xml",
    "android/app/src/main/res/layout/widget_tasks.xml",
    "android/app/src/main/res/xml/widget_shortcut_info.xml",
    "android/app/src/main/res/xml/widget_trade_info.xml",
    "android/app/src/main/res/xml/widget_tasks_info.xml",
    "android/app/src/main/assets/fonts/Vazirmatn-Regular.ttf",
    "android/app/src/main/assets/fonts/Vazirmatn-Medium.ttf",
    "android/app/src/main/assets/fonts/Vazirmatn-Bold.ttf",
    "client/public/icons/icon-192.png",
    "client/public/icons/icon-512.png",
    "client/public/icons/icon-maskable-512.png",
    "client/public/icons/apple-touch-icon.png",
    "client/public/data/usd-rate.json",
    "client/public/data/forex-calendar.json",
    "CNAME",
    "capacitor.config.ts",
    ".github/workflows/pages.yml",
    ".github/workflows/android.yml",
    "android/app/build.gradle",
    "android/app/src/main/AndroidManifest.xml",
    "android/gradlew",
    "client/src/App.tsx",
    "client/src/Widgets.tsx",
    "client/src/assets/setlifest-logo.png",
    "client/src/assets/setlifest-logo.jpg",
    "client/src/assets/setlifest-icon.png",
    "client/src/assets/Vazirmatn-var.woff2",
    "client/src/RoadmapData.ts",
    "client/src/TradeData.ts",
    "android/app/src/main/res/drawable/widget_section_calculator.xml",
    "server/src/core.ts",
    "server/src/standalone.ts",
    "server/src/actions.ts",
    "server/src/schema.ts",
    "server/tsconfig.json",
    "scripts/make-github-zip.py",
    "scripts/fetch-static-data.ts",
]

FORBIDDEN_PARTS = [
    "README",
    "node_modules/",
    "app.db",
    ".harness/",
    "audits/",
    "DATA-PLAN",
    "space.json",
    ".space-build",
    "dist/",
    ".bun-cache/",
    ".gradle/",
    "local.properties",
    "assets/public/",
    ".keystore",
    ".jks",
    ".p12",
    "keystore.b64",
    "github-secrets-to-add",
]


def main() -> int:
    files = collect_files()
    for rel in REQUIRED:
        if rel not in files:
            raise SystemExit(f"missing required file in export: {rel}")
    for rel in files:
        for part in FORBIDDEN_PARTS:
            if part in rel:
                raise SystemExit(f"forbidden file in export: {rel}")
    core_source = read_text("server/src/core.ts")
    verifier_values = re.findall(
        r'let permanentPassword(?:Salt|Hash) =\s*"([^"]+)"',
        core_source,
    )
    for rel, payload in files.items():
        for value in verifier_values:
            if value.encode("utf-8") in payload:
                raise SystemExit(
                    f"permanent-password verifier leaked into export: {rel}"
                )

    # Proven workflow guard: signing MUST decode the committed
    # keystore.b64 to android/keystore.jks. A keystore-secret
    # variant overwrote keystore.b64 and broke CI signing (v1.5.7);
    # never let it into the ZIP again.
    android_yml = files[".github/workflows/android.yml"].decode("utf-8")
    for needle in (
        "base64 -d keystore.b64 > android/keystore.jks",
        "KEYSTORE_PATH: ${{ github.workspace }}/android/keystore.jks",
        "oven-sh/setup-bun",
        "bun install --no-cache",
        "bunx cap sync android",
        "contents: write",
    ):
        if needle not in android_yml:
            raise SystemExit(f"android.yml missing proven line: {needle}")
    forbidden_workflow = (b"KEYSTORE_" + b"B64", b"RUNNER_TEMP/" + b"keystore")
    for rel, payload in files.items():
        if rel == "scripts/make-github-zip.py":
            continue
        if any(marker in payload for marker in forbidden_workflow):
            raise SystemExit(f"forbidden keystore-secret workflow variant in export: {rel}")
    pages_yml = files[".github/workflows/pages.yml"].decode("utf-8")
    for needle in (
        'cron: "17 */4 * * *"',
        "bun run fetch-data",
        "cp client/dist/index.html client/dist/404.html",
        "path: client/dist",
    ):
        if needle not in pages_yml:
            raise SystemExit(f"pages.yml missing proven line: {needle}")

    now = datetime.now()
    date_time = (now.year, now.month, now.day, now.hour, now.minute, now.second)
    buffer = io.BytesIO()
    with zipfile.ZipFile(
        buffer, "w", zipfile.ZIP_DEFLATED, compresslevel=9
    ) as archive:
        for rel in sorted(files):
            info = zipfile.ZipInfo(f"{TOP}/{rel}", date_time=date_time)
            info.compress_type = zipfile.ZIP_DEFLATED
            # gradlew (and any shell script) must stay executable.
            executable = rel.endswith("/gradlew") or rel.endswith(".sh")
            info.external_attr = (0o755 if executable else 0o644) << 16
            archive.writestr(info, files[rel])
    payload = buffer.getvalue()

    (ROOT / "setlifest-github.zip").write_bytes(payload)

    print(f"setlifest-github.zip: {len(files)} files, {len(payload)} bytes")
    print(f"sha256: {hashlib.sha256(payload).hexdigest()}")
    for rel in sorted(files):
        print(f"  {TOP}/{rel} ({len(files[rel])} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
