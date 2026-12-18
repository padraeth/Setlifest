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
        : DEFAULT_TELEGRAM_SETTINGS.channel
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
  const result =
    entry.status === 'open'
      ? t('باز', 'Open')
      : entry.status === 'breakeven'
        ? t('سر به سر', 'Breakeven')
        : entry.status === 'win'
          ? t('سود', 'Win')
          : t('ضرر', 'Loss');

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
      `${result}${entry.pnl !== undefined ? ` (${money(entry.pnl)})` : ''}`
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

export type TelegramSendResult = { ok: boolean; error?: string };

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
        { method: 'POST', body, headers }
      );
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        description?: string;
      } | null;
      if (res.ok && data?.ok) return { ok: true };
      lastError = data?.description || `HTTP ${res.status}`;
      // Client errors (bad token, bot not admin, chat not found) will
      // not fix themselves on a retry.
      if (res.status < 500) break;
    } catch (error) {
      lastError =
        error instanceof Error ? error.message : 'network error';
    }
    if (attempt === 0)
      await new Promise((resolve) => setTimeout(resolve, 1200));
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
  while (rest.length > 4096) {
    let cut = rest.lastIndexOf('\n', 4096);
    if (cut < 1000) cut = 4096;
    const part = await sendText(settings, rest.slice(0, cut));
    if (!part.ok) return part;
    rest = rest.slice(cut).replace(/^\n+/, '');
  }
  return sendText(settings, rest);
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
  caption?: string
): Promise<TelegramSendResult> {
  const blob = dataUrlToBlob(dataUrl);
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
  const form = new FormData();
  form.append('chat_id', normalizeChannel(settings.channel));
  const media = photos.map((dataUrl, i) => {
    const blob = dataUrlToBlob(dataUrl);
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
  let sent = 0;
  for (let i = 0; i < photos.length; i++) {
    try {
      const one = await sendOnePhoto(
        settings,
        photos[i] as string,
        i === 0 ? caption : undefined
      );
      if (one.ok) sent++;
      else lastError = one.error || lastError;
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
    }
  }
  return sent === photos.length
    ? { ok: true }
    : { ok: false, error: lastError };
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
      else if (!caption) return sendLongText(settings, text);
      else return sent;
    } catch (error) {
      photoError =
        error instanceof Error ? error.message : 'photo unreadable';
    }
    // The photo(s) failed: the text still goes out, but the result
    // says so plainly instead of claiming full success.
    const textResult = await sendLongText(settings, text);
    if (!textResult.ok) return textResult;
    return { ok: false, error: `photo: ${photoError}` };
  }
  return sendLongText(settings, text);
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
