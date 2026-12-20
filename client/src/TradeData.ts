// Trade journal data model + normalization (no UI): split out of
// TradeSection.tsx so the app shell can normalize entries at
// startup without loading the whole trade section — journal,
// time and news are lazy-loaded on first open (see App.tsx),
// which keeps reload/startup fast.

export type TradeDirection = 'long' | 'short';
export type TradeStatus = 'open' | 'win' | 'loss' | 'breakeven';
export type TradeSectionId = 'hub' | 'journal' | 'time' | 'news';

// A checklist item belongs to one of the three checklist boxes in the
// trade form: the selected setups' checklists, the important
// checklists, or the plain checklist. Setup items remember their setup.
export type TradeChecklistGroup = 'setup' | 'important' | 'general';
export type TradeChecklistItem = {
  id: string;
  text: string;
  done: boolean;
  group?: TradeChecklistGroup;
  setup?: string;
};
// Psychology answers recorded with the trade: mood key, focus 1–5 and
// yes/no answers keyed by question id (calm, followedPlan, fomo,
// revenge, respectedStop, riskOk).
export type TradePsychology = {
  mood?: string;
  focus?: number;
  answers?: Record<string, boolean>;
};

export type TradeJournalEntry = {
  id: string;
  accountId?: string; // journal account this trade belongs to
  symbol: string;
  direction: TradeDirection;
  status: TradeStatus;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM
  session?: string;
  lot?: number;
  pnl?: number; // dollars, signed NET result (after commission)
  commission?: number; // dollars, >= 0; gross = pnl + commission
  setup?: string; // first setup, kept as a mirror for older readers
  setups?: string[]; // every setup chosen for this trade
  checklist?: TradeChecklistItem[]; // this trade's own checklist snapshot
  psychology?: TradePsychology;
  tags?: string[];
  note?: string;
  image?: string; // first chart photo (mirror of images[0], older readers)
  images?: string[]; // chart photos, data URLs (max 10)
  voice?: string; // voice note, data URL
  voiceDuration?: number; // seconds
  // Telegram channel post(s) for this trade, so deleting the
  // trade can delete its channel message(s) + pinned line.
  telegramMessageIds?: number[];
  telegramChannel?: string;
};

const TRADE_STATUSES: TradeStatus[] = ['open', 'win', 'loss', 'breakeven'];

function isDateKey(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function finiteNumber(value: unknown): number | undefined {
  const num = Number(value);
  return Number.isFinite(num) && num !== 0 ? num : undefined;
}

const PSYCHOLOGY_KEYS = [
  'calm',
  'followedPlan',
  'fomo',
  'revenge',
  'respectedStop',
  'riskOk'
];

function normalizeChecklist(raw: unknown): TradeChecklistItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items: TradeChecklistItem[] = raw
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as Record<string, unknown>).text === 'string' &&
        Boolean(String((item as Record<string, unknown>).text).trim())
    )
    .map((item, index): TradeChecklistItem => ({
      id:
        typeof item.id === 'string' && item.id
          ? item.id.slice(0, 80)
          : `trade-check-${index}`,
      text: String(item.text).trim().slice(0, 300),
      done: item.done === true,
      group:
        item.group === 'setup' ||
        item.group === 'important' ||
        item.group === 'general'
          ? item.group
          : undefined,
      setup:
        typeof item.setup === 'string' && item.setup.trim()
          ? item.setup.trim().slice(0, 200)
          : undefined
    }))
    .slice(0, 200);
  return items.length ? items : undefined;
}

function normalizePsychology(raw: unknown): TradePsychology | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const parsed = raw as Record<string, unknown>;
  const answers: Record<string, boolean> = {};
  if (parsed.answers && typeof parsed.answers === 'object') {
    for (const key of PSYCHOLOGY_KEYS) {
      const value = (parsed.answers as Record<string, unknown>)[key];
      if (typeof value === 'boolean') answers[key] = value;
    }
  }
  const mood =
    typeof parsed.mood === 'string' && parsed.mood.trim()
      ? parsed.mood.trim().slice(0, 40)
      : undefined;
  const focusNum = Number(parsed.focus);
  const focus =
    Number.isFinite(focusNum) && focusNum >= 1 && focusNum <= 5
      ? Math.round(focusNum)
      : undefined;
  if (!mood && !focus && !Object.keys(answers).length) return undefined;
  return {
    mood,
    focus,
    answers: Object.keys(answers).length ? answers : undefined
  };
}

// Photos and voice notes live as data URLs inside the app data, so
// only bounded data URLs of the right kind survive a restore. Photo
// subtypes stay broad (jpg/bmp/avif/heic and friends, plus an
// optional charset) so a photo the phone saved is never silently
// stripped here on the next load.
function normalizeMediaDataUrl(
  raw: unknown,
  kind: 'image' | 'audio',
  maxLength: number
): string | undefined {
  if (typeof raw !== 'string' || raw.length > maxLength) return undefined;
  // Fast header check only: this runs on every journal render (the
  // page re-renders each second), and a regex over megabytes of
  // base64 photo data made the whole section lag. The payload is
  // only sanity-checked at its two ends.
  const comma = raw.indexOf(',');
  if (comma < 0 || comma > 120 || raw.length - comma < 16) return undefined;
  const header = raw.slice(0, comma).toLowerCase();
  const headerOk =
    kind === 'image'
      ? /^data:image\/[a-z0-9.+-]+(;charset=[a-z0-9-]+)?;base64$/.test(header)
      : /^data:audio\/[a-z0-9.+-]+(;codecs=[a-z0-9.,-]+)?;base64$/.test(header);
  if (!headerOk) return undefined;
  const head = raw.slice(comma + 1, comma + 65);
  const tail = raw.slice(-64);
  if (!/^[A-Za-z0-9+/=]+$/.test(head) || !/^[A-Za-z0-9+/=]+$/.test(tail))
    return undefined;
  // A photo whose payload does not match its declared type can
  // never render (the huge empty box in trade details) and can
  // never be sent — drop it instead of keeping broken data.
  if (kind === 'image') {
    const magic: Record<string, string> = {
      'data:image/jpeg;base64': '/9j/',
      'data:image/jpg;base64': '/9j/',
      'data:image/png;base64': 'iVBORw0KGgo',
      'data:image/gif;base64': 'R0lGOD',
      'data:image/webp;base64': 'UklGR'
    };
    const expected = magic[header];
    if (expected && !head.startsWith(expected)) return undefined;
  }
  return raw;
}

// A trade can carry several setups; older trades only have the single
// setup string, which becomes a one-item list.
function normalizeSetups(x: Record<string, unknown>): string[] {
  const list = Array.isArray(x.setups)
    ? x.setups.filter(
        (s): s is string => typeof s === 'string' && Boolean(s.trim())
      )
    : [];
  const single =
    typeof x.setup === 'string' && x.setup.trim() ? [x.setup] : [];
  return [...new Set((list.length ? list : single).map((s) => s.trim().slice(0, 200)))]
    .filter(Boolean)
    .slice(0, 20);
}

// Net result after broker commission: profit shrinks, loss grows.
export function netPnl(gross: number, commission: number): number {
  return Math.round((gross - Math.abs(commission)) * 100) / 100;
}

// True when sampled canvas pixels are (nearly) one flat colour — the
// signature of a canvas encode that drew nothing (black photo bug).
export function isUniformPixelSample(data: ArrayLike<number>): boolean {
  let min = 255;
  let max = 0;
  let samples = 0;
  const stride = Math.max(4, Math.floor(data.length / 4 / 2000) * 4);
  for (let i = 0; i + 2 < data.length; i += stride) {
    const lum =
      0.2126 * (data[i] || 0) +
      0.7152 * (data[i + 1] || 0) +
      0.0722 * (data[i + 2] || 0);
    if (lum < min) min = lum;
    if (lum > max) max = lum;
    samples++;
  }
  return samples > 0 && max - min < 8;
}

export const MAX_TRADE_PHOTOS = 10;

// All photos of a trade: the images array, with the legacy single
// image migrated in when the array is absent.
export function tradePhotos(
  entry: Pick<TradeJournalEntry, 'image' | 'images'>
): string[] {
  const list = Array.isArray(entry.images)
    ? entry.images.filter((x) => typeof x === 'string' && x)
    : [];
  if (entry.image && !list.includes(entry.image)) list.unshift(entry.image);
  return [...new Set(list)].slice(0, MAX_TRADE_PHOTOS);
}

function normalizeTradePhotos(x: Record<string, unknown>): string[] {
  const raw = [
    ...(Array.isArray(x.images) ? x.images : []),
    ...(typeof x.image === 'string' ? [x.image] : [])
  ];
  const out: string[] = [];
  for (const item of raw) {
    const clean = normalizeMediaDataUrl(item, 'image', 2_000_000);
    if (clean && !out.includes(clean)) out.push(clean);
    if (out.length >= MAX_TRADE_PHOTOS) break;
  }
  return out;
}

export function normalizeTradeJournal(raw: unknown): TradeJournalEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (x): x is Record<string, unknown> =>
        Boolean(x) &&
        typeof x === 'object' &&
        typeof (x as Record<string, unknown>).symbol === 'string' &&
        String((x as Record<string, unknown>).symbol).trim().length > 0
    )
    .slice(0, 2000)
    .map((x, i) => ({
      id: typeof x.id === 'string' && x.id ? x.id : `trade-${i}`,
      accountId:
        typeof x.accountId === 'string' && x.accountId.trim()
          ? x.accountId.trim().slice(0, 80)
          : undefined,
      symbol: String(x.symbol).trim().slice(0, 60),
      direction: x.direction === 'short' ? 'short' : 'long',
      status: TRADE_STATUSES.includes(x.status as TradeStatus)
        ? (x.status as TradeStatus)
        : 'open',
      date: isDateKey(x.date) ? x.date : new Date().toISOString().slice(0, 10),
      time:
        typeof x.time === 'string' && /^\d{2}:\d{2}$/.test(x.time)
          ? x.time
          : undefined,
      // Four market sessions plus outside-session. Older Sydney/Tokyo
      // trades belong to Asia; crypto / empty / unknown becomes outside.
      session:
        x.session === 'آسیا' ||
        x.session === 'لندن' ||
        x.session === 'نیویورک' ||
        x.session === 'کلوز لندن' ||
        x.session === 'خارج از سشن'
          ? x.session
          : x.session === 'سیدنی' || x.session === 'توکیو'
            ? 'آسیا'
            : 'خارج از سشن',
      lot:
        finiteNumber(x.lot) !== undefined && Number(x.lot) > 0
          ? Number(x.lot)
          : undefined,
      pnl:
        x.pnl === 0 || finiteNumber(x.pnl) !== undefined
          ? Number(x.pnl)
          : undefined,
      commission:
        finiteNumber(x.commission) !== undefined && Number(x.commission) > 0
          ? Math.round(Math.abs(Number(x.commission)) * 100) / 100
          : undefined,
      setup: normalizeSetups(x)[0],
      setups: normalizeSetups(x).length ? normalizeSetups(x) : undefined,
      tags: Array.isArray(x.tags)
        ? x.tags
            .filter((tag): tag is string => typeof tag === 'string' && Boolean(tag.trim()))
            .map((tag) => tag.trim().slice(0, 60))
            .slice(0, 12)
        : undefined,
      checklist: normalizeChecklist(x.checklist),
      psychology: normalizePsychology(x.psychology),
      note:
        typeof x.note === 'string' && x.note.trim()
          ? x.note.trim().slice(0, 1000)
          : undefined,
      image: normalizeTradePhotos(x)[0],
      images: normalizeTradePhotos(x).length ? normalizeTradePhotos(x) : undefined,
      voice: normalizeMediaDataUrl(x.voice, 'audio', 4_000_000),
      voiceDuration:
        finiteNumber(x.voiceDuration) !== undefined &&
        Number(x.voiceDuration) > 0
          ? Math.min(3600, Math.round(Number(x.voiceDuration)))
          : undefined,
      telegramMessageIds: Array.isArray(x.telegramMessageIds)
        ? [
            ...new Set(
              x.telegramMessageIds
                .map((id) => Number(id))
                .filter((id) => Number.isInteger(id) && id > 0)
            )
          ].slice(0, 20)
        : undefined,
      telegramChannel:
        typeof x.telegramChannel === 'string' && x.telegramChannel.trim()
          ? x.telegramChannel.trim().slice(0, 100)
          : undefined
    }));
}
