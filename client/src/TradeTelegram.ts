// Trade → Telegram channel automation.
//
// When a new trade is added in the journal (or the manual button in
// trade detail is tapped), the full trade — the journal boxes (no psychology),
// only the filled fields, plus its chart photo — is posted to the
// user's Telegram channel through their own bot.
//
// The bot token is the user's secret: it lives only in this device's
// local storage under its own key, which App.tsx excludes from the
// complete backup / Google sync, and it is never part of the AI
// snapshot. Nothing here is hardcoded.

import { tradePhotos, type TradeJournalEntry } from './TradeData';

export const TELEGRAM_SETTINGS_KEY = 'setlifest_trade_telegram_v1';

export type TradeTelegramSettings = {
  enabled: boolean;
  botToken: string;
  channel: string; // @channel or numeric chat id
  // Pinned trade-index message maintained by the bot (local only,
  // same excluded storage key as the token). indexText is the exact
  // HTML last written, because the Bot API cannot fetch an arbitrary
  // message back to append to it.
  indexMessageId?: number;
  indexChannel?: string;
  indexText?: string;
};

export const DEFAULT_TELEGRAM_SETTINGS: TradeTelegramSettings = {
  enabled: false,
  botToken: '',
  channel: '@mytradesetup1'
};

export function normalizeTelegramSettings(
  raw: unknown
): TradeTelegramSettings {
  const parsed = (raw || {}) as Partial<TradeTelegramSettings>;
  return {
    enabled: parsed.enabled === true,
    botToken:
      typeof parsed.botToken === 'string'
        ? parsed.botToken.trim().slice(0, 200)
        : '',
    channel:
      typeof parsed.channel === 'string' && parsed.channel.trim()
        ? parsed.channel.trim().slice(0, 100)
        : DEFAULT_TELEGRAM_SETTINGS.channel,
    indexMessageId:
      typeof parsed.indexMessageId === 'number' &&
      Number.isFinite(parsed.indexMessageId)
        ? parsed.indexMessageId
        : undefined,
    indexChannel:
      typeof parsed.indexChannel === 'string'
        ? parsed.indexChannel.slice(0, 100)
        : undefined,
    indexText:
      typeof parsed.indexText === 'string'
        ? parsed.indexText.slice(0, 20000)
        : undefined
  };
}

export function loadTelegramSettings(): TradeTelegramSettings {
  try {
    const raw = window.localStorage.getItem(TELEGRAM_SETTINGS_KEY);
    return normalizeTelegramSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_TELEGRAM_SETTINGS };
  }
}

export function saveTelegramSettings(
  settings: TradeTelegramSettings
): TradeTelegramSettings {
  const clean = normalizeTelegramSettings(settings);
  try {
    window.localStorage.setItem(TELEGRAM_SETTINGS_KEY, JSON.stringify(clean));
  } catch {
    // Settings simply will not persist on this device.
  }
  return clean;
}

// ------------------------------------------------------------ formatting

export type TelegramFormatOptions = {
  isEn: boolean;
  accountName?: string;
  psychologyQuestions?: Array<{ key: string; fa: string; en: string }>;
  moods?: Array<{ key: string; fa: string; en: string }>;
  // Called when the pinned-index update finishes in the background,
  // so the trade-post result (and its toast) is not blocked on it.
  onIndexResult?: (result: TelegramSendResult) => void;
};

const SESSION_EN: Record<string, string> = {
  آسیا: 'Asia',
  لندن: 'London',
  نیویورک: 'New York',
  'کلوز لندن': 'London Close',
  'خارج از سشن': 'Outside session'
};

// Telegram HTML parse_mode: bold is the biggest emphasis Telegram
// offers (there is no font size), so section titles and field labels
// are bold. Every user-supplied value is escaped, and tags are
// opened and closed within a single line so long posts can still be
// split safely on line boundaries.
function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
const DIVIDER = '━━━━━━━━━━━━━━━';
const SUB_DIVIDER = '┈┈┈┈┈┈┈┈┈┈┈';
const title = (text: string) => `<b>${esc(text.toUpperCase())}</b>`;
// Every field line: bullet, ALL-CAPS bold label (• DATE : …).
const field = (label: string, value: string) =>
  `• <b>${esc(label.toUpperCase())} :</b> ${esc(value)}`;

function money(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}${Math.abs(value).toFixed(2)}$`;
}

function dateLabel(entry: TradeJournalEntry, isEn: boolean): string {
  const date = new Date(`${entry.date}T${entry.time || '12:00'}:00`);
  if (Number.isNaN(date.getTime())) return entry.date;
  if (isEn) {
    // Like his example channel: Tue 16 Dec '26
    const parts = new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: '2-digit'
    }).formatToParts(date);
    const get = (type: string) =>
      parts.find((p) => p.type === type)?.value || '';
    return `${get('weekday')} ${get('day')} ${get('month')} '${get('year')}`;
  }
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(date);
}

// Clean channel post, in the shape of his example channel: hashtag
// symbol first, then the journal boxes separated by headers (psychology excluded),
// only filled fields.
export function formatTradeTelegramMessage(
  entry: TradeJournalEntry,
  options: TelegramFormatOptions
): string {
  const { isEn } = options;
  const t = (fa: string, en: string) => (isEn ? en : fa);
  const symbol = entry.symbol.trim().toUpperCase();
  const hashtag = `#${symbol.replace(/[^A-Za-z0-9_]/g, '')}`;
  const direction =
    entry.direction === 'short' ? t('فروش', 'Sell') : t('خرید', 'Buy');
  const arrow = entry.direction === 'short' ? '↓' : '↑';
  // Net result: amount only, with a green/red square — no Win/Loss word.
  const result =
    entry.pnl !== undefined
      ? `${money(entry.pnl)} ${entry.pnl < 0 ? '🟥' : entry.pnl > 0 ? '🟩' : '⬜'}`
      : entry.status === 'open'
        ? t('باز', 'Open')
        : '0.00$ ⬜';

  // Top line is only the symbol hashtag, nothing else.
  const lines: string[] = [hashtag];

  // ۱) مشخصات اصلی ترید (direction lives here now)
  const main: string[] = [
    field(
      t('تاریخ', 'Date'),
      `${dateLabel(entry, isEn)}${entry.time ? ` — ${entry.time}` : ''}`
    ),
    field(t('نوع معامله', 'Direction'), `${direction} ${arrow}`)
  ];
  if (entry.session)
    main.push(
      field(
        t('سشن', 'Session'),
        isEn ? SESSION_EN[entry.session] || entry.session : entry.session
      )
    );
  if (options.accountName)
    main.push(field(t('حساب', 'Account'), options.accountName));
  if (entry.lot !== undefined)
    main.push(
      field(t('حجم', 'Volume'), `${entry.lot} ${t('لات', 'lots')}`)
    );
  if (entry.commission !== undefined && entry.pnl !== undefined) {
    main.push(
      field(
        t('سود/ضرر', 'Profit/loss'),
        money(entry.pnl + entry.commission)
      ),
      field(t('کمیسیون', 'Commission'), money(-entry.commission))
    );
  }
  main.push(
    field(
      entry.commission !== undefined
        ? t('نتیجه خالص', 'Net result')
        : t('نتیجه', 'Result'),
      result
    )
  );
  lines.push(
    '',
    DIVIDER,
    title(`📊 ${t('مشخصات اصلی ترید', 'Main trade details')}`),
    ...main
  );

  // ۲) سیستم
  const setups = entry.setups?.length
    ? entry.setups
    : entry.setup
      ? [entry.setup]
      : [];
  const checklist = entry.checklist || [];
  if (setups.length || checklist.length) {
    lines.push('', DIVIDER, title(`🧩 ${t('سیستم', 'System')}`));
    if (setups.length)
      lines.push(field(t('ستاپ', 'Setup'), setups.join('، ')));
    for (const group of ['setup', 'important', 'general'] as const) {
      const items = checklist.filter(
        (item) => (item.group || 'general') === group
      );
      if (!items.length) continue;
      const groupTitle =
        group === 'setup'
          ? `${t('چک‌لیست ستاپ', 'Setup checklist')}${
              items[0]?.setup ? ` ${items[0].setup}` : ''
            }`
          : group === 'important'
            ? t('چک‌لیست‌های مهم', 'Important checklists')
            : t('چک‌لیست', 'Checklist');
      const doneCount = items.filter((item) => item.done).length;
      lines.push(SUB_DIVIDER);
      lines.push(
        `• ${title(`${groupTitle} (${doneCount}/${items.length}) :`)}`
      );
      for (const item of items)
        // Bullet first, tick at the very end of the line. The bidi
        // isolate keeps Persian text intact so the tick renders at
        // the visual end instead of jumping to the start.
        lines.push(
          `• \u2068${esc(item.text)}\u2069 ${item.done ? '✅' : '⬜'}`
        );
    }
  }

  // ۳) ثبت اطلاعات (روانشناسی در پست تلگرام نمی‌آید)
  const info: string[] = [];
  if (entry.note) info.push(field(t('یادداشت', 'Note'), entry.note));
  if (entry.tags?.length)
    info.push(
      field(
        t('تگ', 'Tags'),
        entry.tags.map((tag) => `#${tag.replace(/\s+/g, '_')}`).join(' ')
      )
    );
  if (info.length)
    lines.push(
      '',
      DIVIDER,
      title(`📝 ${t('ثبت اطلاعات', 'Recorded info')}`),
      ...info
    );

  return lines.join('\n');
}

// ------------------------------------------------------------ sending

export type TelegramSendResult = {
  ok: boolean;
  error?: string;
  messageId?: number;
  messageIds?: number[];
  // Pinned-index outcome, reported to the user in the toast.
  indexNote?: 'created' | 'updated' | 'duplicate';
  indexError?: string;
  result?: unknown;
};

function normalizeChannel(channel: string): string {
  const clean = channel.trim();
  // Accept a pasted t.me link as well as @name / numeric id.
  const link = clean.match(/t\.me\/([A-Za-z0-9_]+)/);
  if (link) return `@${link[1]}`;
  if (/^-?\d+$/.test(clean)) return clean;
  return clean.startsWith('@') ? clean : `@${clean}`;
}

async function telegramCall(
  token: string,
  method: string,
  body: BodyInit,
  headers?: Record<string, string>
): Promise<TelegramSendResult> {
  let lastError = '';
  // One automatic retry for network / Telegram-side hiccups.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${token}/${method}`,
        {
          method: 'POST',
          body,
          headers,
          // Small JSON calls (index edit) may finish even if the
          // app is backgrounded right after the trade post.
          keepalive: typeof body === 'string' && body.length < 60000
        }
      );
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        description?: string;
        result?: unknown;
      } | null;
      if (res.ok && data?.ok) {
        const r = data.result as
          | { message_id?: number }
          | Array<{ message_id?: number }>
          | undefined;
        const messageIds = (Array.isArray(r) ? r : [r])
          .map((m) => m?.message_id)
          .filter((id): id is number => typeof id === 'number');
        return {
          ok: true,
          messageId: messageIds[0],
          messageIds,
          result: data.result
        };
      }
      lastError = data?.description || `HTTP ${res.status}`;
      // Client errors (bad token, bot not admin, chat not found) will
      // not fix themselves on a retry.
      if (res.status < 500) break;
    } catch (error) {
      lastError =
        error instanceof Error ? error.message : 'network error';
    }
    if (attempt === 0)
      await new Promise((resolve) => setTimeout(resolve, 350));
  }
  return { ok: false, error: lastError };
}

function sendText(
  settings: TradeTelegramSettings,
  text: string
): Promise<TelegramSendResult> {
  return telegramCall(
    settings.botToken,
    'sendMessage',
    JSON.stringify({
      chat_id: normalizeChannel(settings.channel),
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true
    }),
    { 'Content-Type': 'application/json' }
  );
}

// Telegram caps a message at 4096 chars; split on line boundaries.
async function sendLongText(
  settings: TradeTelegramSettings,
  text: string
): Promise<TelegramSendResult> {
  let rest = text;
  const ids: number[] = [];
  while (rest.length > 4096) {
    let cut = rest.lastIndexOf('\n', 4096);
    if (cut < 1000) cut = 4096;
    const part = await sendText(settings, rest.slice(0, cut));
    if (!part.ok) return { ...part, messageId: ids[0], messageIds: ids };
    ids.push(...(part.messageIds ?? []));
    rest = rest.slice(cut).replace(/^\n+/, '');
  }
  const last = await sendText(settings, rest);
  ids.push(...(last.messageIds ?? []));
  return ids.length
    ? { ...last, messageId: ids[0], messageIds: ids }
    : last;
}

// Decode a stored photo data URL by hand. fetch(dataURL) throws in
// some phone webviews, and the old catch then sent the text alone
// and reported success — the photo silently never reached Telegram.
export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new Error('bad photo data');
  const header = dataUrl.slice(0, comma);
  const mime =
    header.match(/^data:([^;,]+)/)?.[1]?.toLowerCase() || 'image/jpeg';
  const payload = dataUrl.slice(comma + 1);
  let bytes: Uint8Array;
  if (/;base64$/i.test(header)) {
    const binary = atob(payload.replace(/\s/g, ''));
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(payload));
  }
  if (!bytes.length) throw new Error('empty photo');
  return new Blob([bytes.buffer as ArrayBuffer], { type: mime });
}

// Large chart photos are the slow part of the upload on a mobile
// connection. Re-encode only big ones (max 1600px, JPEG q0.85 —
// chart text stays readable), in parallel for albums. Any doubt
// (decode failure, blank/black canvas — a known phone-webview bug,
// or no size win) falls back to the original bytes untouched.
async function preparePhotoBlob(dataUrl: string): Promise<Blob> {
  const original = dataUrlToBlob(dataUrl);
  if (original.size <= 450_000 || typeof document === 'undefined')
    return original;
  try {
    const url = URL.createObjectURL(original);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('photo decode failed'));
        el.src = url;
      });
      const scale = Math.min(
        1,
        1600 / Math.max(img.naturalWidth, img.naturalHeight)
      );
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return original;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      // Pixel check: a uniformly black/blank canvas means the
      // webview failed to decode — never send that.
      const sample = ctx.getImageData(
        0,
        0,
        Math.min(canvas.width, 64),
        Math.min(canvas.height, 64)
      ).data;
      let varied = false;
      for (let i = 4; i < sample.length; i += 16)
        if (
          sample[i] !== sample[0] ||
          sample[i + 1] !== sample[1] ||
          sample[i + 2] !== sample[2]
        ) {
          varied = true;
          break;
        }
      if (!varied) return original;
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.85)
      );
      return blob && blob.size < original.size ? blob : original;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return original;
  }
}

function photoExt(blob: Blob): string {
  return blob.type === 'image/png'
    ? 'png'
    : blob.type === 'image/webp'
      ? 'webp'
      : 'jpg';
}

async function sendOnePhoto(
  settings: TradeTelegramSettings,
  dataUrl: string,
  caption?: string,
  prepared?: Blob
): Promise<TelegramSendResult> {
  const blob = prepared ?? (await preparePhotoBlob(dataUrl));
  const form = new FormData();
  form.append('chat_id', normalizeChannel(settings.channel));
  form.append('photo', blob, `trade.${photoExt(blob)}`);
  if (caption) {
    form.append('caption', caption);
    form.append('parse_mode', 'HTML');
  }
  return telegramCall(settings.botToken, 'sendPhoto', form);
}

// Several photos go as one album (sendMediaGroup, caption on the
// first photo); if the album is refused, fall back to sending the
// photos one by one so they still arrive.
async function sendPhotoAlbum(
  settings: TradeTelegramSettings,
  photos: string[],
  caption?: string
): Promise<TelegramSendResult> {
  const blobs = await Promise.all(photos.map(preparePhotoBlob));
  const form = new FormData();
  form.append('chat_id', normalizeChannel(settings.channel));
  const media = blobs.map((blob, i) => {
    form.append(`photo${i}`, blob, `trade-${i + 1}.${photoExt(blob)}`);
    return {
      type: 'photo',
      media: `attach://photo${i}`,
      ...(i === 0 && caption
        ? { caption, parse_mode: 'HTML' }
        : {})
    };
  });
  form.append('media', JSON.stringify(media));
  const album = await telegramCall(
    settings.botToken,
    'sendMediaGroup',
    form
  );
  if (album.ok) return album;
  let lastError = album.error || 'sendMediaGroup failed';
  // Fallback sends run in parallel instead of one after another.
  const results = await Promise.all(
    photos.map(async (dataUrl, i) => {
      try {
        return await sendOnePhoto(
          settings,
          dataUrl,
          i === 0 ? caption : undefined,
          blobs[i]
        );
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'photo failed'
        } as TelegramSendResult;
      }
    })
  );
  const sent = results.filter((r) => r.ok).length;
  const ids = results.flatMap((r) => r.messageIds ?? []);
  lastError = results.find((r) => !r.ok)?.error || lastError;
  return sent === photos.length
    ? { ok: true, messageId: ids[0], messageIds: ids }
    : { ok: false, error: lastError, messageId: ids[0], messageIds: ids };
}


// ------------------------------------------------- pinned trade index
//
// His channel has a pinned message (trades + next year) and every
// sent trade should add one linked line to it: symbol, date,
// profit/loss, the whole line linking to the trade post.
//
// Telegram rule: a bot can edit only its OWN messages. So:
// - pinned message is the bot's -> edit it, appending the line;
// - pinned message is his (or none) -> the bot sends its own index
//   message copying his pinned text VERBATIM (TRADE / 2027 /
//   Journey : …), pins it, remembers its id + exact text locally,
//   and from then on only appends new trade lines — previous
//   texts are never changed or removed (his explicit instruction,
//   reversing the v1.6.1 header removal). His original pin is
//   never edited or deleted by us.

export function tradePostLink(channel: string, messageId: number): string {
  const clean = normalizeChannel(channel);
  if (clean.startsWith('@')) return `https://t.me/${clean.slice(1)}/${messageId}`;
  // Numeric supergroup/channel id: t.me/c/<id without -100>/<msg>
  const bare = clean.replace(/^-100/, '').replace(/^-/, '');
  return `https://t.me/c/${bare}/${messageId}`;
}

function shortDateLabel(entry: TradeJournalEntry, isEn: boolean): string {
  const date = new Date(`${entry.date}T${entry.time || '12:00'}:00`);
  if (Number.isNaN(date.getTime())) return entry.date;
  if (isEn)
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: '2-digit'
    })
      .format(date)
      .replace(/ (\d{2})$/, " '$1");
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(date);
}

// One index line, whole line a link: EURUSD — 19 Dec '26 — -10.76$
export function buildIndexLine(
  entry: TradeJournalEntry,
  isEn: boolean,
  link: string
): string {
  const symbol = entry.symbol.trim().toUpperCase();
  const result =
    entry.pnl !== undefined
      ? money(entry.pnl)
      : entry.status === 'open'
        ? isEn
          ? 'Open'
          : 'باز'
        : entry.status === 'breakeven'
          ? '0.00$'
          : '';
  const label = [symbol, shortDateLabel(entry, isEn), result]
    .filter(Boolean)
    .join(' — ');
  return `<a href="${esc(link)}">${esc(label)}</a>`;
}

// Previous index texts stay exactly as they are — appending a new
// trade line is the ONLY change ever made to the pinned message.
export function appendIndexLine(
  existingHtml: string,
  line: string,
  link: string
): { text: string; duplicate: boolean } {
  if (existingHtml.includes(`href="${link}"`))
    return { text: existingHtml, duplicate: true };
  const base = existingHtml.replace(/\s+$/, '');
  const sep = base.endsWith('Journey :') ? '\n\n' : '\n';
  return { text: base ? `${base}${sep}${line}` : line, duplicate: false };
}

const INDEX_LINK_LINE = /<a href="https:\/\/t\.me\//;

// His pinned header, exactly as in his screenshot:
// TRADE, blank lines, 2027, dashed line, Journey :
export const INDEX_HEADER =
  'TRADE\n\n\n2027\n----------------------------------------\nJourney :';

// Index text is always his header above the linked trade lines,
// nothing else — restoring it verbatim whenever an older build
// stripped or changed it.
export function ensureIndexHeader(html: string): string {
  const lines = html
    .split('\n')
    .filter((line) => INDEX_LINK_LINE.test(line));
  return lines.length
    ? `${INDEX_HEADER}\n\n${lines.join('\n')}`
    : INDEX_HEADER;
}

// Remove the linked line(s) pointing at the given post ids.
export function removeIndexLines(
  html: string,
  messageIds: number[]
): string {
  const kept = html
    .split('\n')
    .filter(
      (line) =>
        !messageIds.some((id) => line.includes(`/${id}"`))
    )
    .join('\n');
  return ensureIndexHeader(kept);
}

// True when the index still carries its previous (non-link) texts.
export function hasIndexHeader(html: string): boolean {
  return html
    .split('\n')
    .some((line) => line.trim() && !INDEX_LINK_LINE.test(line));
}

// The previous texts above the first trade line, verbatim.
export function indexHeaderPrefix(html: string): string {
  const lines = html.split('\n');
  const firstLink = lines.findIndex((line) => INDEX_LINK_LINE.test(line));
  return (firstLink < 0 ? lines : lines.slice(0, firstLink))
    .join('\n')
    .replace(/\s+$/, '');
}

// If an older build stripped the header from the stored index,
// put the previous texts back (from the channel's pinned message)
// above the existing trade lines. Nothing else is touched.
export function restoreIndexHeader(
  storedHtml: string,
  pinnedHtml: string
): string {
  if (hasIndexHeader(storedHtml) || !hasIndexHeader(pinnedHtml))
    return storedHtml;
  const header = indexHeaderPrefix(pinnedHtml);
  const lines = storedHtml.replace(/^\s+/, '');
  return header ? (lines ? `${header}\n\n${lines}` : header) : storedHtml;
}

type TgEntity = {
  type: string;
  offset: number;
  length: number;
  url?: string;
};

// Rebuild HTML from a message's text + entities so adopting his
// pinned message keeps its bold/links instead of flattening it.
export function entitiesToHtml(text: string, entities?: TgEntity[]): string {
  if (!entities?.length) return esc(text);
  const opens: Record<number, string[]> = {};
  const closes: Record<number, string[]> = {};
  const tagFor = (e: TgEntity): [string, string] | null => {
    switch (e.type) {
      case 'bold':
        return ['<b>', '</b>'];
      case 'italic':
        return ['<i>', '</i>'];
      case 'underline':
        return ['<u>', '</u>'];
      case 'strikethrough':
        return ['<s>', '</s>'];
      case 'code':
        return ['<code>', '</code>'];
      case 'text_link':
        return e.url ? [`<a href="${esc(e.url)}">`, '</a>'] : null;
      default:
        return null;
    }
  };
  for (const e of entities) {
    const tags = tagFor(e);
    if (!tags) continue;
    (opens[e.offset] ||= []).push(tags[0]);
    (closes[e.offset + e.length] ||= []).unshift(tags[1]);
  }
  let out = '';
  for (let i = 0; i <= text.length; i++) {
    out += (closes[i] || []).join('');
    out += (opens[i] || []).join('');
    if (i < text.length) out += esc(text[i] as string);
  }
  return out;
}

type TgMessage = {
  message_id: number;
  text?: string;
  caption?: string;
  entities?: TgEntity[];
  caption_entities?: TgEntity[];
  from?: { id?: number; is_bot?: boolean; username?: string };
};

async function telegramJson(
  settings: TradeTelegramSettings,
  method: string,
  payload: Record<string, unknown>
): Promise<TelegramSendResult> {
  return telegramCall(settings.botToken, method, JSON.stringify(payload), {
    'Content-Type': 'application/json'
  });
}

async function createAndPinIndex(
  settings: TradeTelegramSettings,
  baseHtml: string,
  line: string,
  link: string
): Promise<TelegramSendResult> {
  // Header exactly as his screenshot; only the new trade line is
  // added below the previous lines.
  const { text } = appendIndexLine(ensureIndexHeader(baseHtml), line, link);
  const sent = await telegramJson(settings, 'sendMessage', {
    chat_id: normalizeChannel(settings.channel),
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true
  });
  if (!sent.ok || !sent.messageId)
    return { ok: false, error: sent.error || 'index send failed' };
  const pinned = await telegramJson(settings, 'pinChatMessage', {
    chat_id: normalizeChannel(settings.channel),
    message_id: sent.messageId,
    disable_notification: true
  });
  saveTelegramSettings({
    ...settings,
    indexMessageId: sent.messageId,
    indexChannel: normalizeChannel(settings.channel),
    indexText: text
  });
  return pinned.ok
    ? { ok: true, indexNote: 'created' }
    : {
        ok: true,
        indexNote: 'created',
        indexError: `pin: ${pinned.error || ''}`
      };
}

type PinnedInfo = { botId?: number; pinned?: TgMessage; pinnedHtml: string };

// getMe + getChat in parallel; started while the trade photo is
// still uploading so the index update adds no waiting of its own.
async function fetchPinnedInfo(
  settings: TradeTelegramSettings
): Promise<PinnedInfo> {
  const channel = normalizeChannel(settings.channel);
  const [me, chat] = await Promise.all([
    telegramJson(settings, 'getMe', {}),
    telegramJson(settings, 'getChat', { chat_id: channel })
  ]);
  const pinned = (
    chat.result as { pinned_message?: TgMessage } | undefined
  )?.pinned_message;
  return {
    botId: (me.result as { id?: number } | undefined)?.id,
    pinned,
    pinnedHtml: pinned
      ? entitiesToHtml(
          pinned.text ?? pinned.caption ?? '',
          pinned.entities ?? pinned.caption_entities
        )
      : ''
  };
}

async function updatePinnedIndex(
  settings: TradeTelegramSettings,
  entry: TradeJournalEntry,
  isEn: boolean,
  postMessageId: number,
  prefetched?: Promise<PinnedInfo>
): Promise<TelegramSendResult> {
  const channel = normalizeChannel(settings.channel);
  const link = tradePostLink(settings.channel, postMessageId);
  const line = buildIndexLine(entry, isEn, link);

  // Known bot index message for this channel: append to stored text.
  if (
    settings.indexMessageId &&
    settings.indexChannel === channel &&
    settings.indexText !== undefined
  ) {
    // Header exactly as his screenshot (TRADE / 2027 / dashed
    // line / Journey :), previous trade lines kept below it.
    const baseHtml = ensureIndexHeader(settings.indexText);
    const { text, duplicate } = appendIndexLine(baseHtml, line, link);
    if (duplicate && text === settings.indexText)
      return { ok: true, indexNote: 'duplicate' };
    if (text.length <= 4096) {
      const edited = await telegramJson(settings, 'editMessageText', {
        chat_id: channel,
        message_id: settings.indexMessageId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      });
      if (edited.ok) {
        saveTelegramSettings({ ...settings, indexText: text });
        return { ok: true, indexNote: 'updated' };
      }
      if (!/message is not modified/i.test(edited.error || ''))
        return { ok: false, error: edited.error };
      saveTelegramSettings({ ...settings, indexText: text });
      return { ok: true, indexNote: 'updated' };
    }
    // Index full: continuation keeps the previous header texts
    // verbatim, then the new line. The old index stays untouched.
    return createAndPinIndex(settings, INDEX_HEADER, line, link);
  }

  // First time: look at the channel's pinned message. His index
  // target is https://t.me/mytradesetup1/8 (message_id 8); verify
  // getChat's pinned_message is that message when it is present.
  const { botId, pinned, pinnedHtml } = await (
    prefetched ?? fetchPinnedInfo(settings)
  );

  if (pinned && botId && pinned.from?.id === botId) {
    // Bot's own pinned message: adopt and edit it in place.
    const { text, duplicate } = appendIndexLine(
      ensureIndexHeader(pinnedHtml),
      line,
      link
    );
    if (duplicate) {
      saveTelegramSettings({
        ...settings,
        indexMessageId: pinned.message_id,
        indexChannel: channel,
        indexText: text
      });
      return { ok: true, indexNote: 'duplicate' };
    }
    const edited = await telegramJson(settings, 'editMessageText', {
      chat_id: channel,
      message_id: pinned.message_id,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true
    });
    if (!edited.ok) return { ok: false, error: edited.error };
    saveTelegramSettings({
      ...settings,
      indexMessageId: pinned.message_id,
      indexChannel: channel,
      indexText: text
    });
    return { ok: true, indexNote: 'updated' };
  }

  // His pinned message (bot cannot edit it) or none: bot index
  // copies his previous pinned text verbatim and appends only the
  // new trade line below it. Nothing of his is changed.
  return createAndPinIndex(settings, pinnedHtml, line, link);
}

export async function sendTradeToTelegram(
  settings: TradeTelegramSettings,
  entry: TradeJournalEntry,
  options: TelegramFormatOptions
): Promise<TelegramSendResult> {
  if (!settings.botToken)
    return { ok: false, error: 'no-token' };
  const text = formatTradeTelegramMessage(entry, options);
  const photos = tradePhotos(entry).slice(0, 10);
  // While the trade uploads, fetch pinned info in parallel — but
  // only when the index update will need it (first time, or a
  // stripped header to restore). Known index with its texts
  // intact needs no extra calls at all.
  const channel = normalizeChannel(settings.channel);
  const needsPinnedInfo =
    !settings.indexMessageId ||
    settings.indexChannel !== channel ||
    settings.indexText === undefined;
  const prefetched = needsPinnedInfo
    ? fetchPinnedInfo(settings).catch(
        (): PinnedInfo => ({ pinnedHtml: '' })
      )
    : undefined;
  let result: TelegramSendResult;
  if (photos.length) {
    let photoError = '';
    try {
      // Caption cap is 1024: short posts ride with the photo(s),
      // long ones go as photo(s) first, then the full text after.
      const caption = text.length <= 1024 ? text : undefined;
      const sent =
        photos.length === 1
          ? await sendOnePhoto(settings, photos[0] as string, caption)
          : await sendPhotoAlbum(settings, photos, caption);
      if (!sent.ok) photoError = sent.error || 'photo send failed';
      else if (!caption) {
        const textResult = await sendLongText(settings, text);
        const ids = [
          ...(sent.messageIds ?? []),
          ...(textResult.messageIds ?? [])
        ];
        result = { ...textResult, messageId: ids[0], messageIds: ids };
      } else result = sent;
    } catch (error) {
      photoError =
        error instanceof Error ? error.message : 'photo unreadable';
    }
    if (photoError) {
      // The photo(s) failed: the text still goes out, but the result
      // says so plainly instead of claiming full success.
      const textResult = await sendLongText(settings, text);
      result = textResult.ok
        ? { ...textResult, ok: false, error: `photo: ${photoError}` }
        : textResult;
    }
  } else {
    result = await sendLongText(settings, text);
  }
  // Trade post is in the channel: add its linked line to the
  // pinned index in the background — the send result/toast does
  // not wait for that extra round-trip. The outcome is reported
  // through onIndexResult (failures included), never silently.
  if (result!.messageId) {
    const postMessageId = result!.messageId;
    void (async () => {
      let index: TelegramSendResult;
      try {
        const fresh = loadTelegramSettings();
        index = await updatePinnedIndex(
          fresh.botToken ? fresh : settings,
          entry,
          options.isEn,
          postMessageId,
          prefetched
        );
      } catch (error) {
        index = {
          ok: false,
          error:
            error instanceof Error ? error.message : 'index update failed'
        };
      }
      options.onIndexResult?.(
        index.ok
          ? index
          : { ...index, indexError: index.error || 'index update failed' }
      );
    })();
  }
  return result!;
}

export function sendTelegramTest(
  settings: TradeTelegramSettings,
  isEn: boolean
): Promise<TelegramSendResult> {
  if (!settings.botToken) return Promise.resolve({ ok: false, error: 'no-token' });
  return sendText(
    settings,
    isEn
      ? '✅ Setlifest test — trade posts will appear here.'
      : '✅ تست Setlifest — تریدها اینجا ارسال می‌شوند.'
  );
}

// Deleting a trade in the app deletes its Telegram channel
// message(s) and removes its line from the pinned index.
// Message ids are stored on the trade at send time; for older
// trades sent before that, the id is recovered from the pinned
// index line matching this trade's symbol/date/result.
export async function deleteTradeFromTelegram(
  settings: TradeTelegramSettings,
  entry: TradeJournalEntry,
  isEn: boolean
): Promise<TelegramSendResult> {
  if (!settings.botToken) return { ok: false, error: 'no-token' };
  const channel = normalizeChannel(entry.telegramChannel || settings.channel);
  const ids = [...new Set(entry.telegramMessageIds ?? [])];
  const indexText = settings.indexText ?? '';
  if (!ids.length && indexText) {
    const label = buildIndexLine(entry, isEn, 'LINK')
      .replace(/<[^>]+>/g, '');
    for (const line of indexText.split('\n')) {
      if (!line.replace(/<[^>]+>/g, '').includes(label)) continue;
      const match = line.match(/href="https:\/\/t\.me\/[^"]+\/(\d+)"/);
      if (match) ids.push(Number(match[1]));
    }
  }
  if (!ids.length && !indexText)
    return { ok: false, error: 'no-telegram-message' };

  const errors: string[] = [];
  await Promise.all(
    ids.map(async (messageId) => {
      const deleted = await telegramJson(settings, 'deleteMessage', {
        chat_id: channel,
        message_id: messageId
      });
      // Already gone counts as deleted.
      if (
        !deleted.ok &&
        !/message to delete not found|message_id_invalid/i.test(
          deleted.error || ''
        )
      )
        errors.push(deleted.error || 'delete failed');
    })
  );

  // Remove its line from the pinned index, header untouched.
  if (
    ids.length &&
    settings.indexMessageId &&
    settings.indexChannel === channel &&
    settings.indexText !== undefined
  ) {
    const text = removeIndexLines(settings.indexText, ids);
    if (text !== settings.indexText) {
      const edited = await telegramJson(settings, 'editMessageText', {
        chat_id: channel,
        message_id: settings.indexMessageId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      });
      if (edited.ok || /message is not modified/i.test(edited.error || ''))
        saveTelegramSettings({ ...settings, indexText: text });
      else errors.push(edited.error || 'index edit failed');
    }
  }
  return errors.length
    ? { ok: false, error: errors.join('; '), messageIds: ids }
    : { ok: true, messageIds: ids };
}
