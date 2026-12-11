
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
