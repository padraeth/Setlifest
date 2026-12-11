// Setlifest backend core — framework-free, so the exact same logic
// runs in both homes of the project:
//   - inside Muse, through the typed actions in ./actions.ts, and
//   - standalone (GitHub / own domain), through ./standalone.ts.
// The app itself runs client-side (state in localStorage). The server
// only: verifies the permanent recovery password for the
// forgot-password flow (only a salted SHA-256 hash, never the
// password itself), fetches the current Iranian free-market US
// dollar rate from TGJU for the تومان savings conversion, and fetches
// this week's Forex Factory economic calendar for the home ترید > خبر
// section.

// The permanent-password verifier (salt + salted SHA-256 hash). The
// built-in values below are only for the private Muse deployment:
// the GitHub export (scripts/make-github-zip.py) strips them out, so
// the project ZIP / public repo never carries a credential verifier
// that could be brute-forced offline. Standalone hosting injects its
// own verifier from the server environment via
// configurePermanentPasswordVerifier (see standalone.ts, README and
// .env.example); without it the recovery check simply never passes.
let permanentPasswordSalt = "";
let permanentPasswordHash =
  "";

export function configurePermanentPasswordVerifier(
  salt: string | undefined,
  hash: string | undefined,
): void {
  if (salt) permanentPasswordSalt = salt;
  if (hash) permanentPasswordHash = hash;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// TGJU quotes the free-market dollar (price_dollar_rl) in Rial; Toman is
// Rial / 10. The ajax mirrors carry the full Tehran timestamp of the last
// quote; the lightweight widget endpoint is the final fallback.
const TGJU_SOURCE_URL = "https://www.tgju.org/profile/price_dollar_rl";
const TGJU_MIRRORS = [
  "https://call1.tgju.org/ajax.json",
  "https://call2.tgju.org/ajax.json",
  "https://call3.tgju.org/ajax.json",
  "https://call4.tgju.org/ajax.json",
];
const TGJU_WIDGET_URL =
  "https://api.tgju.org/v1/widget/tmp?keys=price_dollar_rl";

type UsdRate = {
  rateRial: number;
  rateToman: number;
  asOf: string | null;
  changePercent: number | null;
};

let usdRateCache: { value: UsdRate; fetchedAtMs: number } | null = null;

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

function toUsdRate(
  rateRial: number | null,
  asOf: unknown,
  changePercent: unknown,
): UsdRate | null {
  // Sanity band for the free-market dollar in Rial, so a changed feed
  // shape can never turn into a silently wrong conversion.
  if (!rateRial || rateRial < 100_000 || rateRial > 100_000_000) return null;
  const pct =
    typeof changePercent === "number" && Number.isFinite(changePercent)
      ? changePercent
      : null;
  return {
    rateRial,
    rateToman: rateRial / 10,
    asOf:
      typeof asOf === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(asOf)
        ? asOf
        : null,
    changePercent: pct,
  };
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 (compatible; Setlifest/1.0)",
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`TGJU HTTP ${response.status}`);
  return response.json();
}

async function fetchUsdRateFromTgju(): Promise<UsdRate | null> {
  for (const url of TGJU_MIRRORS) {
    try {
      const data = (await fetchJson(url)) as {
        current?: Record<
          string,
          { p?: unknown; ts?: unknown; dp?: unknown } | undefined
        >;
      };
      const dollar = data?.current?.price_dollar_rl;
      const rate = toUsdRate(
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
        indicators?: Array<{ p?: unknown; dp?: unknown }>;
      };
    };
    const dollar = data?.response?.indicators?.[0];
    return toUsdRate(parseRateNumber(dollar?.p), null, dollar?.dp);
  } catch {
    return null;
  }
}

// ---- Trade news (home ترید > خبر): the Forex Factory economic calendar
// for the current week, fetched from the faireconomy feed Forex Factory
// publishes (tested 2026-12-08: the XML feed returned 104 events with
// title/country/date/time/impact/forecast/previous and a per-event
// forexfactory.com link; the JSON twin returned the same 104 events with
// ISO timestamps and is the fallback — there is no next-week file, it
// 404s). XML date/time are UTC (cross-checked against the JSON offsets).
// Cached in memory for 12 hours (the client also caches locally and
// only asks again once its copy is 12 hours old, so reloads are fast
// and updates are automatic); on a fetch failure the stale cache is
// served with its fetchedAt, never invented events.
const FF_XML_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.xml";
const FF_JSON_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
const FOREX_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

type ForexImpact = "High" | "Medium" | "Low" | "Holiday";

type ForexEvent = {
  id: string;
  title: string;
  currency: string;
  impact: ForexImpact;
  at: string | null; // ISO instant; null for all-day/tentative rows
  date: string; // feed calendar day, YYYY-MM-DD (used when at is null)
  forecast: string;
  previous: string;
  url: string; // per-event Forex Factory link, "" when the feed has none
};

let forexCalendarCache: { events: ForexEvent[]; fetchedAtMs: number } | null =
  null;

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

function normalizeImpact(value: unknown): ForexImpact {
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
    const dateMatch = xmlTag(block, "date").match(
      /^(\d{2})-(\d{2})-(\d{4})$/,
    );
    if (!dateMatch) return;
    const [, month = "01", day = "01", year = "1970"] = dateMatch;
    const date = `${year}-${month}-${day}`;
    const timeMatch = xmlTag(block, "time").match(
      /^(\d{1,2}):(\d{2})(am|pm)$/i,
    );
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
    const atMs =
      typeof item.date === "string" ? Date.parse(item.date) : NaN;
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
        forecast:
          typeof item.forecast === "string" ? item.forecast.trim() : "",
        previous:
          typeof item.previous === "string" ? item.previous.trim() : "",
        url: "",
      },
      index,
    );
    if (event) events.push(event);
  });
  return sortForexEvents(events);
}

async function fetchForexCalendar(): Promise<ForexEvent[]> {
  const headers = {
    Accept: "application/xml, application/json, text/xml",
    "User-Agent": "Mozilla/5.0 (compatible; Setlifest/1.0)",
  };
  try {
    const response = await fetch(FF_XML_URL, {
      headers,
      signal: AbortSignal.timeout(12_000),
    });
    if (response.ok) {
      const events = parseForexFactoryXml(await response.text());
      if (events.length > 0) return events;
    }
  } catch {
    // Fall through to the JSON twin.
  }
  try {
    const response = await fetch(FF_JSON_URL, {
      headers,
      signal: AbortSignal.timeout(12_000),
    });
    if (response.ok) return parseForexFactoryJson(await response.json());
  } catch {
    // No calendar this time; the caller serves the stale cache or errors.
  }
  return [];
}


// ---- Public backend API (shared by actions.ts and standalone.ts) ----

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

export type ForexCalendarResult = {
  ok: boolean;
  events: ForexEvent[];
  fetchedAt: string;
  stale: boolean;
  error: string | null;
};

export async function verifyPermanentPassword(
  password: string,
): Promise<{ ok: boolean }> {
  if (!permanentPasswordSalt || !permanentPasswordHash) {
    return { ok: false };
  }
  const hash = await sha256Hex(`${permanentPasswordSalt}:${password}`);
  return { ok: timingSafeEqual(hash, permanentPasswordHash) };
}

export async function getUsdTomanRate(): Promise<UsdTomanRateResult> {
  const nowMs = Date.now();
  if (!usdRateCache || nowMs - usdRateCache.fetchedAtMs > 30_000) {
    const fresh = await fetchUsdRateFromTgju();
    if (fresh) {
      usdRateCache = { value: fresh, fetchedAtMs: nowMs };
    }
  }
  const fetchedAt = new Date(usdRateCache?.fetchedAtMs ?? nowMs).toISOString();
  if (!usdRateCache) {
    return {
      ok: false,
      rateToman: null,
      rateRial: null,
      asOf: null,
      fetchedAt,
      changePercent: null,
      source: "TGJU",
      sourceUrl: TGJU_SOURCE_URL,
      error: "rate_unavailable",
    };
  }
  return {
    ok: true,
    rateToman: usdRateCache.value.rateToman,
    rateRial: usdRateCache.value.rateRial,
    asOf: usdRateCache.value.asOf,
    fetchedAt,
    changePercent: usdRateCache.value.changePercent,
    source: "TGJU",
    sourceUrl: TGJU_SOURCE_URL,
    error: null,
  };
}

export async function getForexCalendar(): Promise<ForexCalendarResult> {
  const nowMs = Date.now();
  const cacheFresh =
    forexCalendarCache &&
    nowMs - forexCalendarCache.fetchedAtMs < FOREX_CACHE_TTL_MS;
  if (!cacheFresh) {
    const fresh = await fetchForexCalendar();
    if (fresh.length > 0) {
      forexCalendarCache = { events: fresh, fetchedAtMs: nowMs };
    }
  }
  if (!forexCalendarCache) {
    return {
      ok: false,
      events: [],
      fetchedAt: new Date(nowMs).toISOString(),
      stale: false,
      error: "calendar_unavailable",
    };
  }
  return {
    ok: true,
    events: forexCalendarCache.events,
    fetchedAt: new Date(forexCalendarCache.fetchedAtMs).toISOString(),
    stale: nowMs - forexCalendarCache.fetchedAtMs >= FOREX_CACHE_TTL_MS,
    error: null,
  };
}
