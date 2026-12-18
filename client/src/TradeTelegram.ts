// Trade → Telegram channel automation.
//
// When a new trade is added in the journal (or the manual button in
// trade detail is tapped), the full trade — all four journal boxes,
// only the filled fields, plus its chart photo — is posted to the
// user's Telegram channel through their own bot.
//
// The bot token is the user's secret: it lives only in this device's
// local storage under its own key, which App.tsx excludes from the
// complete backup / Google sync, and it is never part of the AI
// snapshot. Nothing here is hardcoded.

import type { TradeJournalEntry } from './TradeData';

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
const title = (text: string) => `<b>${esc(text)}</b>`;
const field = (label: string, value: string) =>
  `<b>${esc(label)} :</b> ${esc(value)}`;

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

const DEFAULT_QUESTIONS = [
  { key: 'calm', fa: 'قبل از ورود آرام بودم؟', en: 'Was I calm before entering?' },
  {
    key: 'followedPlan',
    fa: 'طبق پلن و ستاپ وارد شدم؟',
    en: 'Did I enter by the plan and setup?'
  },
  { key: 'fomo', fa: 'فومو داشتم؟', en: 'Did I have FOMO?' },
  { key: 'revenge', fa: 'معامله انتقامی بود؟', en: 'Was this a revenge trade?' },
  {
    key: 'respectedStop',
    fa: 'به حد ضرر پایبند ماندم؟',
    en: 'Did I respect the stop loss?'
  },
  {
    key: 'riskOk',
    fa: 'حجم و ریسک طبق مدیریت سرمایه بود؟',
    en: 'Were volume and risk within money management?'
  }
];
const DEFAULT_MOODS = [
  { key: 'calm', fa: 'آرام', en: 'Calm' },
  { key: 'confident', fa: 'مطمئن', en: 'Confident' },
  { key: 'anxious', fa: 'مضطرب', en: 'Anxious' },
  { key: 'rushed', fa: 'عجول', en: 'Rushed' },
  { key: 'fearful', fa: 'ترسیده', en: 'Fearful' },
  { key: 'tired', fa: 'خسته', en: 'Tired' }
];

// Clean channel post, in the shape of his example channel: hashtag
// symbol first, then the four journal boxes separated by headers,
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
      lines.push(title(`${groupTitle} (${doneCount}/${items.length}) :`));
      for (const item of items)
        lines.push(`${item.done ? '✅' : '⬜'} ${esc(item.text)}`);
    }
  }

  // ۳) روانشناسی
  const psych = entry.psychology;
  if (psych && (psych.mood || psych.focus || psych.answers)) {
    const psychLines: string[] = [];
    if (psych.mood) {
      const mood = (options.moods || DEFAULT_MOODS).find(
        (m) => m.key === psych.mood
      );
      psychLines.push(
        field(
          t('حس و حال', 'Mood'),
          mood ? (isEn ? mood.en : mood.fa) : psych.mood
        )
      );
    }
    if (psych.focus)
      psychLines.push(field(t('تمرکز', 'Focus'), `${psych.focus} / 5`));
    const questions = options.psychologyQuestions?.length
      ? options.psychologyQuestions
      : DEFAULT_QUESTIONS;
    for (const question of questions) {
      const answer = psych.answers?.[question.key];
      if (typeof answer !== 'boolean') continue;
      psychLines.push(
        `<b>${esc(isEn ? question.en : question.fa)}</b> ${
          answer ? t('بله', 'Yes') : t('نه', 'No')
        }`
      );
    }
    if (psychLines.length)
      lines.push(
        '',
        DIVIDER,
        title(`🧠 ${t('روانشناسی', 'Psychology')}`),
        ...psychLines
      );
  }

  // ۴) ثبت اطلاعات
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

export async function sendTradeToTelegram(
  settings: TradeTelegramSettings,
  entry: TradeJournalEntry,
  options: TelegramFormatOptions
): Promise<TelegramSendResult> {
  if (!settings.botToken)
    return { ok: false, error: 'no-token' };
  const text = formatTradeTelegramMessage(entry, options);
  if (entry.image) {
    let photoError = '';
    try {
      const blob = dataUrlToBlob(entry.image);
      const ext =
        blob.type === 'image/png'
          ? 'png'
          : blob.type === 'image/webp'
            ? 'webp'
            : 'jpg';
      const form = new FormData();
      form.append('chat_id', normalizeChannel(settings.channel));
      form.append('photo', blob, `trade.${ext}`);
      // Caption cap is 1024: short posts ride with the photo, long
      // ones go as photo first, then the full text right after.
      if (text.length <= 1024) {
        form.append('caption', text);
        form.append('parse_mode', 'HTML');
      }
      const photo = await telegramCall(settings.botToken, 'sendPhoto', form);
      if (!photo.ok) photoError = photo.error || 'sendPhoto failed';
      else if (text.length > 1024) return sendLongText(settings, text);
      else return photo;
    } catch (error) {
      photoError =
        error instanceof Error ? error.message : 'photo unreadable';
    }
    // The photo failed: the text still goes out, but the result says
    // so plainly instead of claiming full success.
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
