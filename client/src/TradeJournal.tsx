import { useEffect, useMemo, useRef, useState } from 'react';
import {
Activity,
ArrowDownToLine,
Banknote,
BarChart3,
Brain,
CalendarDays,
Check,
ChevronDown,
ChevronLeft,
ChevronRight,
Clock,
ImagePlus,
Layers,
ListChecks,
Mic,
NotebookPen,
Pencil,
PieChart,
Plus,
Search,
Settings,
Square,
Target,
Trash2,
TrendingUp,
Wallet,
X
} from 'lucide-react';
import type {
TradeChecklistGroup,
TradeDirection,
TradeJournalEntry,
TradeStatus
} from './TradeData';
import {
  isUniformPixelSample,
  MAX_TRADE_PHOTOS,
  netPnl,
  tradePhotos
} from './TradeData';
import { CurrencyFlag } from './TradeSection';
import {
  deleteTradeFromTelegram,
  loadTelegramSettings,
  sendTradeToTelegram
} from './TradeTelegram';
import {
  isChecklistEnterKey,
  isChecklistEnterInput,
  isEmptyItemBackspace
} from './checklistKeys';

// ژورنال ترید: a full statistics dashboard over the user's own journal
// entries (dashboard + trades tabs), in the layout of the reference app
// the user sent, restyled minimal in Setlifest blue. Every number is
// computed from the entries themselves. The header row carries the
// ژورنال back button with, on the opposite side, a small accounts box
// (tap to switch / add / remove accounts — every stat is computed for
// the active account only) and a settings gear opening the general
// settings: account settings and setup settings (each setup's gear
// opens its checklist). The challenge map appears only for prop
// accounts and carries its own settings gear inside its section.
// Accounts, setups, symbols and challenge settings are the user's own
// editable configuration kept in localStorage; trades carry their
// accountId in the app data.

const card =
  'bg-[#0E1118] border border-white/[0.09] shadow-[0_14px_34px_rgba(0,0,0,0.55)]';
const cardStrong =
  'bg-[#11151F] border border-white/[0.11] shadow-[0_18px_44px_rgba(0,0,0,0.65)]';
const inputCls =
  'bg-[#161B26] border border-white/[0.12] text-white placeholder-white/40 focus:border-[#3B82F6] focus:bg-[#1A202E] outline-none transition-all';
const primaryBtn =
  'bg-[#1D4ED8] hover:bg-[#2563EB] active:scale-[0.98] text-white shadow-lg shadow-[#1D4ED8]/30 transition-all';

const GREEN = '#34D399';
const RED = '#F87171';
const BLUE = '#3B82F6';

// The four sessions from the زمان section, plus outside-session.
const SESSIONS = [
  'آسیا',
  'لندن',
  'نیویورک',
  'کلوز لندن',
  'خارج از سشن'
] as const;
const OUTSIDE_SESSION = 'خارج از سشن';
const SESSION_EN: Record<string, string> = {
  آسیا: 'Asia',
  لندن: 'London',
  نیویورک: 'New York',
  'کلوز لندن': 'London Close',
  'خارج از سشن': 'Outside session'
};

// Every setup chosen for a trade (older trades carry only the single
// setup string).
function setupsOf(entry: TradeJournalEntry): string[] {
  if (entry.setups?.length) return entry.setups;
  return entry.setup?.trim() ? [entry.setup.trim()] : [];
}

// Session windows in New York time, the same definitions as the زمان
// section (which also lets the user retime them; those custom times
// are read back here so detection follows them). Weekdays are the
// New York start day, 0 = Sunday.
const SESSION_WINDOWS: Array<{
  id: string;
  name: string;
  startMin: number;
  endMin: number;
  weekdays: number[];
}> = [
  { id: 'asia', name: 'آسیا', startMin: 20 * 60, endMin: 24 * 60, weekdays: [0, 1, 2, 3, 4] },
  { id: 'london', name: 'لندن', startMin: 2 * 60, endMin: 5 * 60, weekdays: [1, 2, 3, 4, 5] },
  { id: 'newyork', name: 'نیویورک', startMin: 7 * 60, endMin: 10 * 60, weekdays: [1, 2, 3, 4, 5] },
  { id: 'london-close', name: 'کلوز لندن', startMin: 10 * 60, endMin: 12 * 60, weekdays: [1, 2, 3, 4, 5] }
];
const SESSION_TIMES_KEY = 'setlifest_trade_session_times_v1';

function zonePartsOf(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value || '';
  const weekdayIndex: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6
  };
  return {
    year: Number(value('year')),
    month: Number(value('month')),
    day: Number(value('day')),
    weekday: weekdayIndex[value('weekday')] ?? 0,
    hour: Number(value('hour')) % 24,
    minute: Number(value('minute')),
    second: Number(value('second'))
  };
}

// The instant a Tehran wall-clock date + time occurs at.
function tehranTimeToUtc(dateKey: string, time: string): Date | null {
  const dateMatch = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = time.match(/^(\d{2}):(\d{2})$/);
  if (!dateMatch || !timeMatch) return null;
  const [, y = '1970', mo = '1', d = '1'] = dateMatch;
  const [, h = '0', mi = '0'] = timeMatch;
  const desired = Date.UTC(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi)
  );
  let utc = desired;
  for (let i = 0; i < 3; i++) {
    const local = zonePartsOf(new Date(utc), 'Asia/Tehran');
    const localAsUtc = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second
    );
    const offset = localAsUtc - Math.floor(utc / 1000) * 1000;
    const next = desired - offset;
    if (next === utc) break;
    utc = next;
  }
  return new Date(utc);
}

// Which session a Tehran date + time falls in, e.g. 11:00 in Tehran is
// inside the London window, so the form sets سشن to لندن by itself.
function detectSession(dateKey: string, time: string): string {
  const instant = tehranTimeToUtc(dateKey, time);
  if (!instant) return OUTSIDE_SESSION;
  const ny = zonePartsOf(instant, 'America/New_York');
  const minutes = ny.hour * 60 + ny.minute;
  let customTimes: Record<string, { startMin: number; endMin: number }> = {};
  try {
    const raw = window.localStorage.getItem(SESSION_TIMES_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === 'object') {
      customTimes = parsed as Record<
        string,
        { startMin: number; endMin: number }
      >;
    }
  } catch {
    // Default windows below.
  }
  for (const windowDef of SESSION_WINDOWS) {
    const custom = customTimes[windowDef.id];
    const startMin =
      custom &&
      Number.isInteger(custom.startMin) &&
      custom.startMin >= 0 &&
      custom.startMin < 1440
        ? custom.startMin
        : windowDef.startMin;
    const endMin =
      custom &&
      Number.isInteger(custom.endMin) &&
      custom.endMin > 0 &&
      custom.endMin <= 1440 &&
      custom.endMin !== startMin
        ? custom.endMin
        : windowDef.endMin;
    const wraps = endMin <= startMin;
    const inside = wraps
      ? minutes >= startMin || minutes < endMin
      : minutes >= startMin && minutes < endMin;
    if (!inside) continue;
    // A window that wrapped past midnight started the day before.
    const startWeekday =
      wraps && minutes < endMin ? (ny.weekday + 6) % 7 : ny.weekday;
    if (windowDef.weekdays.includes(startWeekday)) return windowDef.name;
  }
  return OUTSIDE_SESSION;
}

const WEEKDAY_FA = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
const WEEKDAY_FULL_FA = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه'
];
const WEEKDAY_EN = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

// روانشناسی: quick yes/no questions recorded with each trade.
// goodWhen marks which answer is the healthy one, for the chip colour.
const PSYCHOLOGY_QUESTIONS = [
  {
    key: 'calm',
    fa: 'قبل از ورود آرام بودم؟',
    en: 'Was I calm before entering?',
    goodWhen: true
  },
  {
    key: 'followedPlan',
    fa: 'طبق پلن و ستاپ وارد شدم؟',
    en: 'Did I enter by the plan and setup?',
    goodWhen: true
  },
  {
    key: 'fomo',
    fa: 'ترس از جا ماندن (FOMO) داشتم؟',
    en: 'Did I have FOMO?',
    goodWhen: false
  },
  {
    key: 'revenge',
    fa: 'برای جبران ضرر قبلی وارد شدم؟',
    en: 'Was this a revenge trade?',
    goodWhen: false
  },
  {
    key: 'respectedStop',
    fa: 'به حد ضرر پایبند ماندم؟',
    en: 'Did I respect the stop loss?',
    goodWhen: true
  },
  {
    key: 'riskOk',
    fa: 'حجم و ریسک طبق مدیریت سرمایه بود؟',
    en: 'Were volume and risk within money management?',
    goodWhen: true
  }
] as const;
// The questions themselves are editable in تنظیمات ثبت معامله and kept
// in the journal settings; the list above is only the starting set.
type PsychologyQuestion = {
  key: string;
  fa: string;
  en: string;
  goodWhen: boolean;
};
const DEFAULT_PSYCHOLOGY_QUESTIONS: PsychologyQuestion[] =
  PSYCHOLOGY_QUESTIONS.map((question) => ({ ...question }));
function sanitizePsychologyQuestions(raw: unknown): PsychologyQuestion[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_PSYCHOLOGY_QUESTIONS.map((question) => ({ ...question }));
  }
  const seen = new Set<string>();
  const result: PsychologyQuestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const key =
      typeof row.key === 'string' ? row.key.trim().slice(0, 80) : '';
    const fa = typeof row.fa === 'string' ? row.fa.trim().slice(0, 300) : '';
    const en = typeof row.en === 'string' ? row.en.trim().slice(0, 300) : '';
    if (!key || seen.has(key) || (!fa && !en)) continue;
    seen.add(key);
    result.push({
      key,
      fa: fa || en,
      en: en || fa,
      goodWhen: row.goodWhen !== false
    });
    if (result.length >= 50) break;
  }
  return result;
}
const PSYCHOLOGY_MOODS = [
  { key: 'calm', fa: 'آرام', en: 'Calm' },
  { key: 'confident', fa: 'مطمئن', en: 'Confident' },
  { key: 'anxious', fa: 'مضطرب', en: 'Anxious' },
  { key: 'rushed', fa: 'عجول', en: 'Rushed' },
  { key: 'fearful', fa: 'ترسیده', en: 'Fearful' },
  { key: 'tired', fa: 'خسته', en: 'Tired' }
] as const;

// Challenge settings: only the balance is dollars — target and both
// drawdowns are percents. `dailyMode: 'daily'` computes the daily
// drawdown percent from today's starting balance; 'initial' from the
// starting balance. Any of the three limits may be null (left empty in
// the settings): that challenge simply has no such limit, and its
// section is not shown on the challenge map at all.
type ChallengeSettings = {
  initialBalance: number;
  target: number | null; // percent of initialBalance, null = no target
  maxDrawdown: number | null; // percent of initialBalance, null = no limit
  dailyDrawdown: number | null; // percent (see dailyMode), null = no limit
  dailyMode: 'daily' | 'initial';
  percentMode: true;
};
const DEFAULT_CHALLENGE: ChallengeSettings = {
  initialBalance: 1000,
  target: 10,
  maxDrawdown: 10,
  dailyDrawdown: 5,
  dailyMode: 'daily',
  percentMode: true
};

function sanitizeChallenge(raw: unknown): ChallengeSettings {
  const parsed = (raw || {}) as Partial<ChallengeSettings> & {
    percentMode?: unknown;
    dailyMode?: unknown;
  };
  const pick = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;
  const initialBalance = pick(
    parsed.initialBalance,
    DEFAULT_CHALLENGE.initialBalance
  );
  // Older saves stored target/drawdowns in dollars; convert them to
  // percents of the starting balance once.
  const toPct = (v: unknown, fallback: number) => {
    // An explicitly saved null means "no limit" and stays null; only a
    // missing/invalid value from an older save falls back to a default.
    if (v === null) return null;
    const value = pick(v, NaN);
    if (!Number.isFinite(value)) return fallback;
    return parsed.percentMode === true
      ? value
      : Math.round((value / initialBalance) * 10000) / 100;
  };
  return {
    initialBalance,
    target: toPct(parsed.target, 10),
    maxDrawdown: toPct(parsed.maxDrawdown, 10),
    dailyDrawdown: toPct(parsed.dailyDrawdown, 5),
    dailyMode: parsed.dailyMode === 'initial' ? 'initial' : 'daily',
    percentMode: true
  };
}

// General journal settings: the user's accounts (prop accounts show
// the challenge map), the active account, their setups with a
// checklist per setup, their saved symbols, the saved default open
// trade, and the per-account challenge settings.
type TradeAccount = { id: string; name: string; isProp?: boolean };
// A withdrawal takes money out of an account: it is not a trade loss,
// but the balance, equity curve and challenge map all reflect it.
type AccountWithdrawal = {
  id: string;
  accountId: string;
  amount: number;
  date: string;
  note?: string;
};
type SetupChecklistItem = {
  id: string;
  text: string;
  done: boolean;
  group?: TradeChecklistGroup;
  setup?: string;
};
type DefaultTrade = {
  accountId?: string;
  symbol: string;
  direction: TradeDirection;
  session: string;
  lot: string;
  setup: string;
  setups: string[];
  tags: string;
};
// Every part of the trade form is always shown (the show/hide switches
// were removed from تنظیمات ثبت معامله); the shape is kept so older
// saved settings still load.
type TradeFormSettings = {
  symbol: boolean;
  account: boolean;
  direction: boolean;
  result: boolean;
  date: boolean;
  time: boolean;
  session: boolean;
  lot: boolean;
  pnl: boolean;
  setups: boolean;
  setupChecklist: boolean;
  importantChecklist: boolean;
  generalChecklist: boolean;
  psychology: boolean;
  tags: boolean;
  note: boolean;
  image: boolean;
  voice: boolean;
};
const DEFAULT_FORM_SETTINGS: TradeFormSettings = {
  symbol: true,
  account: true,
  direction: true,
  result: true,
  date: true,
  time: true,
  session: true,
  lot: true,
  pnl: true,
  setups: true,
  setupChecklist: true,
  importantChecklist: true,
  generalChecklist: true,
  psychology: true,
  tags: true,
  note: true,
  image: true,
  voice: true
};
function sanitizeFormSettings(_raw: unknown): TradeFormSettings {
  return { ...DEFAULT_FORM_SETTINGS };
}
type JournalSettings = {
  accounts: TradeAccount[];
  activeAccountId: string;
  setups: string[];
  setupChecklists: Record<string, SetupChecklistItem[]>;
  // Saved checklist templates for the other two checklist boxes:
  // چک‌لیست‌های مهم and چک‌لیست, managed in تنظیمات ثبت معامله (the
  // form itself only ticks them).
  importantChecklist: SetupChecklistItem[];
  generalChecklist: SetupChecklistItem[];
  // سوالات روانشناسی, also managed in تنظیمات ثبت معامله.
  psychologyQuestions: PsychologyQuestion[];
  formSettings: TradeFormSettings;
  symbols: string[];
  defaultTrade?: DefaultTrade;
  demoSeeded?: boolean;
  withdrawals: AccountWithdrawal[];
  challengeByAccount: Record<string, ChallengeSettings>;
};
const JOURNAL_SETTINGS_KEY = 'setlifest_trade_journal_settings_v2';
const LEGACY_CHALLENGE_KEY = 'setlifest_trade_journal_challenge_v1';
const MAIN_ACCOUNT_ID = 'main';

function sanitizeChecklistItems(raw: unknown): SetupChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as Record<string, unknown>).text === 'string' &&
        Boolean(String((item as Record<string, unknown>).text).trim())
    )
    .map((item, index) => ({
      id:
        typeof item.id === 'string' && item.id
          ? item.id.slice(0, 80)
          : `check-${index}`,
      text: String(item.text).trim().slice(0, 300),
      done: item.done === true
    }))
    .slice(0, 100);
}

function sanitizeSetupChecklists(
  raw: unknown
): Record<string, SetupChecklistItem[]> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, SetupChecklistItem[]> = {};
  for (const [setup, items] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(items)) continue;
    result[setup.slice(0, 200)] = sanitizeChecklistItems(items);
  }
  return result;
}

function sanitizeSymbols(raw: unknown, fromEntries: string[]): string[] {
  const list = Array.isArray(raw)
    ? raw.filter(
        (symbol): symbol is string =>
          typeof symbol === 'string' && Boolean(symbol.trim())
      )
    : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const symbol of [...list, ...fromEntries]) {
    const clean = symbol.trim().slice(0, 60);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= 100) break;
  }
  return result;
}

function sanitizeDefaultTrade(raw: unknown): DefaultTrade | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const parsed = raw as Partial<DefaultTrade>;
  if (typeof parsed.symbol !== 'string' || !parsed.symbol.trim()) {
    return undefined;
  }
  const setups = [
    ...new Set(
      (Array.isArray(parsed.setups)
        ? parsed.setups.filter(
            (s): s is string => typeof s === 'string' && Boolean(s.trim())
          )
        : typeof parsed.setup === 'string' && parsed.setup.trim()
          ? [parsed.setup]
          : []
      ).map((s) => s.trim().slice(0, 200))
    )
  ].slice(0, 20);
  return {
    accountId:
      typeof parsed.accountId === 'string' && parsed.accountId.trim()
        ? parsed.accountId.trim().slice(0, 80)
        : undefined,
    symbol: parsed.symbol.trim().slice(0, 60),
    direction: parsed.direction === 'short' ? 'short' : 'long',
    session:
      typeof parsed.session === 'string' &&
      (SESSIONS as readonly string[]).includes(parsed.session)
        ? parsed.session
        : OUTSIDE_SESSION,
    lot: typeof parsed.lot === 'string' ? parsed.lot.slice(0, 30) : '',
    setup: setups[0] || '',
    setups,
    tags: typeof parsed.tags === 'string' ? parsed.tags.slice(0, 300) : ''
  };
}

function sanitizeWithdrawals(raw: unknown): AccountWithdrawal[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (w): w is Record<string, unknown> =>
        Boolean(w) &&
        typeof w === 'object' &&
        typeof (w as Record<string, unknown>).accountId === 'string' &&
        Boolean(String((w as Record<string, unknown>).accountId).trim()) &&
        typeof (w as Record<string, unknown>).amount === 'number' &&
        Number.isFinite((w as Record<string, unknown>).amount as number) &&
        ((w as Record<string, unknown>).amount as number) > 0 &&
        typeof (w as Record<string, unknown>).date === 'string' &&
        isDateKey(String((w as Record<string, unknown>).date))
    )
    .map((w, index) => ({
      id:
        typeof w.id === 'string' && w.id
          ? w.id.slice(0, 80)
          : `withdrawal-${index}`,
      accountId: String(w.accountId).trim().slice(0, 80),
      amount: w.amount as number,
      date: String(w.date),
      note:
        typeof w.note === 'string' && w.note.trim()
          ? w.note.trim().slice(0, 300)
          : undefined
    }))
    .slice(0, 1000);
}

function loadJournalSettings(
  entries: TradeJournalEntry[],
  isEn: boolean
): JournalSettings {
  const mainName = isEn ? 'Main account' : 'حساب اصلی';
  const setupsFromEntries = [
    ...new Set(entries.flatMap((x) => setupsOf(x)))
  ].slice(0, 100);
  const symbolsFromEntries = entries.map((x) => x.symbol);
  // Accounts referenced by restored trades but missing from the stored
  // list keep their grouping under a plain numbered name.
  const withEntryAccounts = (settings: JournalSettings): JournalSettings => {
    const known = new Set(settings.accounts.map((a) => a.id));
    const extra: TradeAccount[] = [];
    for (const entry of entries) {
      const id = entry.accountId;
      if (id && !known.has(id)) {
        known.add(id);
        const n = settings.accounts.length + extra.length + 1;
        extra.push({
          id,
          name: isEn ? `Account ${n}` : `حساب ${n.toLocaleString('fa-IR')}`
        });
      }
    }
    return extra.length
      ? { ...settings, accounts: [...settings.accounts, ...extra] }
      : settings;
  };
  try {
    const raw = window.localStorage.getItem(JOURNAL_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<JournalSettings>;
      const accounts = (Array.isArray(parsed.accounts) ? parsed.accounts : [])
        .filter(
          (a): a is TradeAccount =>
            Boolean(a) &&
            typeof a.id === 'string' &&
            Boolean(a.id.trim()) &&
            typeof a.name === 'string' &&
            Boolean(a.name.trim())
        )
        .map((a) => ({
          id: a.id.trim().slice(0, 80),
          name: a.name.trim().slice(0, 80),
          isProp: a.isProp === true
        }))
        .filter((a, i, list) => list.findIndex((b) => b.id === a.id) === i)
        .slice(0, 50);
      if (accounts.length) {
        const challengeByAccount: Record<string, ChallengeSettings> = {};
        if (parsed.challengeByAccount && typeof parsed.challengeByAccount === 'object') {
          for (const [id, value] of Object.entries(parsed.challengeByAccount)) {
            challengeByAccount[id] = sanitizeChallenge(value);
          }
        }
        return withEntryAccounts({
          accounts,
          activeAccountId: accounts.some((a) => a.id === parsed.activeAccountId)
            ? (parsed.activeAccountId as string)
            : (accounts[0]?.id ?? MAIN_ACCOUNT_ID),
          setups: Array.isArray(parsed.setups)
            ? [
                ...new Set(
                  parsed.setups
                    .filter((s): s is string => typeof s === 'string' && Boolean(s.trim()))
                    .map((s) => s.trim().slice(0, 200))
                )
              ].slice(0, 100)
            : setupsFromEntries,
          setupChecklists: sanitizeSetupChecklists(parsed.setupChecklists),
          importantChecklist: sanitizeChecklistItems(
            parsed.importantChecklist
          ),
          generalChecklist: sanitizeChecklistItems(parsed.generalChecklist),
          psychologyQuestions: sanitizePsychologyQuestions(
            parsed.psychologyQuestions
          ),
          formSettings: sanitizeFormSettings(parsed.formSettings),
          symbols: sanitizeSymbols(parsed.symbols, symbolsFromEntries),
          defaultTrade: sanitizeDefaultTrade(parsed.defaultTrade),
          demoSeeded: parsed.demoSeeded === true,
          withdrawals: sanitizeWithdrawals(parsed.withdrawals),
          challengeByAccount
        });
      }
    }
  } catch {
    // Fall through to the migrated defaults below.
  }
  // First run with accounts: one main account (all existing trades),
  // setups seeded from the trades themselves, and the old single
  // challenge settings carried over to the main account.
  let legacyChallenge = DEFAULT_CHALLENGE;
  try {
    const legacyRaw = window.localStorage.getItem(LEGACY_CHALLENGE_KEY);
    if (legacyRaw) legacyChallenge = sanitizeChallenge(JSON.parse(legacyRaw));
  } catch {
    // Keep the defaults.
  }
  return withEntryAccounts({
    accounts: [{ id: MAIN_ACCOUNT_ID, name: mainName, isProp: false }],
    activeAccountId: MAIN_ACCOUNT_ID,
    setups: setupsFromEntries,
    setupChecklists: {},
    importantChecklist: [],
    generalChecklist: [],
    psychologyQuestions: DEFAULT_PSYCHOLOGY_QUESTIONS.map((question) => ({
      ...question
    })),
    formSettings: { ...DEFAULT_FORM_SETTINGS },
    symbols: sanitizeSymbols([], symbolsFromEntries),
    withdrawals: [],
    challengeByAccount: { [MAIN_ACCOUNT_ID]: legacyChallenge }
  });
}

// ------------------------------------------------------------ date helpers

function dateKeyOf(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}
function todayKey(): string {
  return dateKeyOf(new Date());
}
function parseKey(key: string): Date {
  return new Date(`${key}T12:00:00`);
}
function addDaysKey(key: string, days: number): string {
  const d = parseKey(key);
  d.setDate(d.getDate() + days);
  return dateKeyOf(d);
}
// Weeks run Saturday..Friday, as in the reference journal.
function weekStartKey(key: string): string {
  const d = parseKey(key);
  const sinceSaturday = (d.getDay() + 1) % 7;
  return addDaysKey(key, -sinceSaturday);
}
function weekdayIndexSatFirst(key: string): number {
  return (parseKey(key).getDay() + 1) % 7;
}
function isDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

// Jalali (Shamsi) naming for the Saturday–Friday trade weeks, e.g.
// «هفته سوم آذر» with the week's Jalali day range underneath. The
// week's month and ordinal come from its middle day, so a week that
// straddles two Jalali months is named for the month most of it is in.
const JALALI_MONTHS_FA = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند'
];
const JALALI_MONTHS_EN = [
  'Farvardin',
  'Ordibehesht',
  'Khordad',
  'Tir',
  'Mordad',
  'Shahrivar',
  'Mehr',
  'Aban',
  'Azar',
  'Dey',
  'Bahman',
  'Esfand'
];
const WEEK_ORDINAL_FA = ['اول', 'دوم', 'سوم', 'چهارم', 'پنجم'];
const persianDateFormatter = new Intl.DateTimeFormat(
  'en-US-u-ca-persian-nu-latn',
  { year: 'numeric', month: 'numeric', day: 'numeric' }
);
type JalaliParts = { year: number; month: number; day: number };
function jalaliPartsOfKey(key: string): JalaliParts {
  const out: JalaliParts = { year: 0, month: 0, day: 0 };
  for (const part of persianDateFormatter.formatToParts(parseKey(key))) {
    if (part.type === 'year') out.year = Number(part.value.replace(/\D/g, ''));
    if (part.type === 'month') out.month = Number(part.value);
    if (part.type === 'day') out.day = Number(part.value);
  }
  return out;
}
function jalaliWeekInfo(weekStart: string): {
  ordinal: number;
  month: number;
  year: number;
  start: JalaliParts;
  end: JalaliParts;
} {
  const middle = jalaliPartsOfKey(addDaysKey(weekStart, 3));
  return {
    ordinal: Math.min(5, Math.max(1, Math.ceil(middle.day / 7))),
    month: middle.month,
    year: middle.year,
    start: jalaliPartsOfKey(weekStart),
    end: jalaliPartsOfKey(addDaysKey(weekStart, 6))
  };
}

function parseSignedInput(value: string): number | null {
  const normalized = String(value || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٫٬]/g, (sep) => (sep === '٫' ? '.' : ''))
    .replace(/[,،\s]/g, '')
    .replace(/−/g, '-');
  if (!normalized || normalized === '-' || normalized === '.') return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

const FLAG_CODES = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF', 'CNY'];
function symbolFlags(symbol: string): string[] {
  const upper = symbol.toUpperCase().replace(/[^A-Z]/g, '');
  const found: string[] = [];
  for (const code of FLAG_CODES) {
    if (upper.includes(code) && !found.includes(code)) found.push(code);
  }
  // Keep the pair order as written in the symbol (EURUSD -> EUR, USD).
  return found
    .sort((a, b) => upper.indexOf(a) - upper.indexOf(b))
    .slice(0, 2);
}

// ------------------------------------------------------------------- types

type Stats = {
  count: number;
  wins: number;
  losses: number;
  breakevens: number;
  open: number;
  net: number;
  grossWin: number;
  grossLoss: number;
  winRate: number | null;
};

function statsOf(rows: TradeJournalEntry[]): Stats {
  const wins = rows.filter((x) => x.status === 'win').length;
  const losses = rows.filter((x) => x.status === 'loss').length;
  const pnlRows = rows.filter((x) => typeof x.pnl === 'number');
  return {
    count: rows.length,
    wins,
    losses,
    breakevens: rows.filter((x) => x.status === 'breakeven').length,
    open: rows.filter((x) => x.status === 'open').length,
    net: pnlRows.reduce((s, x) => s + (x.pnl || 0), 0),
    grossWin: pnlRows
      .filter((x) => (x.pnl || 0) > 0)
      .reduce((s, x) => s + (x.pnl || 0), 0),
    grossLoss: Math.abs(
      pnlRows
        .filter((x) => (x.pnl || 0) < 0)
        .reduce((s, x) => s + (x.pnl || 0), 0)
    ),
    winRate: wins + losses > 0 ? (wins / (wins + losses)) * 100 : null
  };
}

type GroupStat = { name: string; stats: Stats };
function groupStats(
  rows: TradeJournalEntry[],
  keyOf: (x: TradeJournalEntry) => string
): GroupStat[] {
  const map = new Map<string, TradeJournalEntry[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }
  return [...map.entries()]
    .map(([name, list]) => ({ name, stats: statsOf(list) }))
    .sort((a, b) => b.stats.net - a.stats.net);
}

type JournalForm = {
  open: boolean;
  editingId: string | null;
  accountId: string;
  symbol: string;
  direction: TradeDirection;
  status: TradeStatus;
  date: string;
  time: string;
  session: string;
  // True while سشن follows the entered ساعت by itself; a manual tap on
  // a session turns it off until the time changes again.
  sessionAuto: boolean;
  lot: string;
  pnl: string;
  commission: string;
  // The نتیجه: سود or ضرر, picked with the two buttons under نتیجه.
  // Neither picked means the trade is still open.
  pnlSign: 'profit' | 'loss' | null;
  setups: string[];
  checklist: SetupChecklistItem[];
  psychMood: string;
  psychFocus: number;
  psychAnswers: Record<string, boolean>;
  tags: string;
  note: string;
  images: string[];
  voice: string;
  voiceDuration: number;
  confirmDelete: boolean;
  error: string;
};

const emptyForm = (): JournalForm => ({
  open: false,
  editingId: null,
  accountId: MAIN_ACCOUNT_ID,
  symbol: '',
  direction: 'long',
  status: 'open',
  date: todayKey(),
  time: '',
  session: OUTSIDE_SESSION,
  sessionAuto: false,
  lot: '',
  pnl: '',
  commission: '',
  pnlSign: null,
  setups: [],
  checklist: [],
  psychMood: '',
  psychFocus: 0,
  psychAnswers: {},
  tags: '',
  note: '',
  images: [],
  voice: '',
  voiceDuration: 0,
  confirmDelete: false,
  error: ''
});

type Period = 'all' | 'month' | 'week' | 'days30' | 'today';

// Stable module-level pieces: defining these inside the component made
// React remount every section on each render (the journal re-renders
// every second for the daily-reset countdown), which closed the
// performance-period menu the moment it opened.
function Section({
  title,
  icon: Icon,
  extra,
  onTitleClick,
  children
}: {
  title: string;
  icon: typeof Activity;
  extra?: React.ReactNode;
  onTitleClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className={`rounded-[26px] p-4 sm:p-5 ${card}`} aria-label={title}>
      <div className="flex items-center gap-2.5 mb-4">
        <span className="w-9 h-9 rounded-xl bg-[#1D4ED8]/25 border border-[#3B82F6]/40 flex items-center justify-center shrink-0">
          <Icon className="w-[18px] h-[18px] text-[#93C5FD]" aria-hidden="true" />
        </span>
        {onTitleClick ? (
          <button
            type="button"
            onClick={onTitleClick}
            aria-label={title}
            className="flex-1 min-w-0 text-start text-[15px] font-black text-white hover:text-[#93C5FD] transition"
          >
            {title}
          </button>
        ) : (
          <h3 className="flex-1 text-[15px] font-black text-white">{title}</h3>
        )}
        {extra}
      </div>
      {children}
    </section>
  );
}

function EmptyLine({ text }: { text: string }) {
  return <p className="text-xs font-bold text-white/40 text-center py-2">{text}</p>;
}

function BuySellChip({ direction }: { direction: TradeDirection }) {
  return (
    <span
      dir="ltr"
      className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-black ${
        direction === 'long'
          ? 'bg-green-400/15 border-green-400/40 text-green-300'
          : 'bg-red-500/15 border-red-500/40 text-red-300'
      }`}
    >
      {direction === 'long' ? 'Buy ↑' : 'Sell ↓'}
    </span>
  );
}

function SymbolFlags({ symbol }: { symbol: string }) {
  const flags = symbolFlags(symbol);
  if (!flags.length) return null;
  return (
    <span className="flex shrink-0" aria-hidden="true">
      {flags.map((code, i) => (
        <span key={code} className={i > 0 ? '-ms-2.5' : ''}>
          <CurrencyFlag currency={code} />
        </span>
      ))}
    </span>
  );
}

export default function TradeJournal({
  isEn,
  entries: allEntries,
  onChange,
  onBack
}: {
  isEn: boolean;
  entries: TradeJournalEntry[];
  onChange: (next: TradeJournalEntry[]) => void;
  onBack: () => void;
}) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  const allEntriesRef = useRef(allEntries);
  allEntriesRef.current = allEntries;
  const [tab, setTab] = useState<'dashboard' | 'trades'>('dashboard');
  const [form, setForm] = useState<JournalForm>(emptyForm);
  const [period, setPeriod] = useState<Period>('all');
  const [periodOpen, setPeriodOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | TradeStatus>('all');
  const [collapsedWeeks, setCollapsedWeeks] = useState<Set<string>>(new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [detailTradeId, setDetailTradeId] = useState<string | null>(null);
  // Trade → Telegram automation feedback (never blocks saving).
  const [telegramToast, setTelegramToast] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [telegramSendingId, setTelegramSendingId] = useState<string | null>(
    null
  );
  const telegramToastTimer = useRef<number | null>(null);
  const showTelegramToast = (ok: boolean, text: string) => {
    setTelegramToast({ ok, text });
    if (telegramToastTimer.current !== null)
      window.clearTimeout(telegramToastTimer.current);
    telegramToastTimer.current = window.setTimeout(
      () => setTelegramToast(null),
      6000
    );
  };
  const [photoFull, setPhotoFull] = useState<number | null>(null);
  const [photoBroken, setPhotoBroken] = useState<Record<string, boolean>>({});
  const [journalSettings, setJournalSettings] = useState<JournalSettings>(() =>
    loadJournalSettings(allEntries, isEn)
  );
  // The AI assistant can change journal settings (accounts/setups/…)
  // from its chat while this page is open: reload them live.
  useEffect(() => {
    const onStorageChanged = (event: Event) => {
      const keys = (event as CustomEvent<{ keys?: string[] }>).detail?.keys;
      if (!keys || keys.includes(JOURNAL_SETTINGS_KEY)) {
        setJournalSettings(loadJournalSettings(allEntries, isEn));
      }
    };
    window.addEventListener('setlifest:storage-changed', onStorageChanged);
    return () =>
      window.removeEventListener('setlifest:storage-changed', onStorageChanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEn]);
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [challengeSettingsOpen, setChallengeSettingsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [newAccountOpen, setNewAccountOpen] = useState(false);
  const [newAccountName, setNewAccountName] = useState('');
  const [newAccountBalance, setNewAccountBalance] = useState('');
  const [newAccountIsProp, setNewAccountIsProp] = useState(false);
  const [newSetupName, setNewSetupName] = useState('');
  const [setupChecklistSetup, setSetupChecklistSetup] = useState<string | null>(
    null
  );
  const [newChecklistText, setNewChecklistText] = useState('');
  const [symbolOpen, setSymbolOpen] = useState(false);
  const [addingSymbol, setAddingSymbol] = useState(false);
  const [newSymbol, setNewSymbol] = useState('');
  const [accountsError, setAccountsError] = useState('');
  const [setupsError, setSetupsError] = useState('');
  const [confirmDeleteAccountId, setConfirmDeleteAccountId] =
    useState<string | null>(null);
  const [accountSettingsId, setAccountSettingsId] = useState<string | null>(
    null
  );
  const [withdrawalDraft, setWithdrawalDraft] = useState({
    amount: '',
    date: todayKey(),
    note: '',
    error: '',
    saved: false
  });
  const [confirmDeleteWithdrawalId, setConfirmDeleteWithdrawalId] = useState<
    string | null
  >(null);
  const [setupsView, setSetupsView] = useState(false);
  const [selectedSetup, setSelectedSetup] = useState<string | null>(null);
  // Trade-form boxes: مشخصات اصلی ترید / سیستم / روانشناسی / ثبت اطلاعات.
  const [formSections, setFormSections] = useState({
    main: true,
    system: true,
    psychology: false,
    info: false
  });
  // Create-inputs of تنظیمات ثبت معامله: the important and plain
  // checklist boxes, plus a new psychology question.
  const [formImportantChecklistText, setFormImportantChecklistText] =
    useState('');
  const [formGeneralChecklistText, setFormGeneralChecklistText] =
    useState('');
  const [newPsychologyQuestionText, setNewPsychologyQuestionText] =
    useState('');
  const [formSettingsOpen, setFormSettingsOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const recorderChunksRef = useRef<Blob[]>([]);
  const recorderDiscardRef = useRef(false);
  const recordingTimerRef = useRef<number | null>(null);

  const stopRecordingTracks = () => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
    recorderStreamRef.current = null;
  };
  // Leaving the journal mid-recording releases the microphone.
  useEffect(
    () => () => {
      recorderDiscardRef.current = true;
      try {
        recorderRef.current?.stop();
      } catch {
        // Already stopped.
      }
      stopRecordingTracks();
    },
    []
  );

  const saveJournalSettings = (next: JournalSettings) => {
    setJournalSettings(next);
    try {
      window.localStorage.setItem(JOURNAL_SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // Settings simply will not persist on this device.
    }
  };
  const sendEntryToTelegram = async (
    entry: TradeJournalEntry,
    manual: boolean
  ) => {
    const settings = loadTelegramSettings();
    if (!settings.botToken || (!manual && !settings.enabled)) return;
    setTelegramSendingId(entry.id);
    const accountName = journalSettings.accounts.find(
      (a) => a.id === entry.accountId
    )?.name;
    const result = await sendTradeToTelegram(settings, entry, {
      isEn,
      accountName,
      psychologyQuestions: journalSettings.psychologyQuestions,
      moods: PSYCHOLOGY_MOODS.map((m) => ({ ...m })),
      // Index update runs in the background so the send feels
      // fast; only its failure is reported, as its own toast.
      onIndexResult: (index) => {
        if (!index.ok || index.indexError)
          showTelegramToast(
            false,
            t(
              `ترید ارسال شد ولی ایندکس پین‌شده به‌روز نشد: ${index.indexError || index.error || ''}`,
              `Trade sent, but the pinned index was not updated: ${index.indexError || index.error || ''}`
            )
          );
      }
    });
    setTelegramSendingId(null);
    // Remember the channel message(s) on the trade so deleting
    // the trade later deletes them + its pinned line.
    if (result.messageIds?.length) {
      const ids = [
        ...new Set([
          ...(entry.telegramMessageIds ?? []),
          ...result.messageIds
        ])
      ];
      onChange(
        allEntriesRef.current.map((x) =>
          x.id === entry.id
            ? { ...x, telegramMessageIds: ids, telegramChannel: settings.channel }
            : x
        )
      );
    }
    if (result.ok)
      showTelegramToast(
        true,
        t('✅ ترید در کانال تلگرام ارسال شد.', '✅ Trade sent to the Telegram channel.')
      );
    else if (result.error?.startsWith('photo:'))
      showTelegramToast(
        false,
        t(
          `متن ترید ارسال شد ولی عکس نرفت: ${result.error.slice(6).trim()}`,
          `Trade text sent, but the photo failed: ${result.error.slice(6).trim()}`
        )
      );
    else
      showTelegramToast(
        false,
        t(
          `ارسال به تلگرام نشد: ${result.error || ''}`,
          `Telegram send failed: ${result.error || ''}`
        )
      );
  };
  const activeAccount =
    journalSettings.accounts.find((a) => a.id === journalSettings.activeAccountId) ??
    journalSettings.accounts[0] ?? { id: MAIN_ACCOUNT_ID, name: t('حساب اصلی', 'Main account') };
  const challenge =
    journalSettings.challengeByAccount[activeAccount.id] ?? DEFAULT_CHALLENGE;
  // Trades without an account (recorded before accounts existed) and
  // trades pointing at an unknown account belong to the first account.
  const effectiveAccountId = (entry: TradeJournalEntry): string =>
    entry.accountId &&
    journalSettings.accounts.some((a) => a.id === entry.accountId)
      ? entry.accountId
      : (journalSettings.accounts[0]?.id ?? MAIN_ACCOUNT_ID);
  // Every stat below is computed for the active account only.
  const entries = allEntries.filter(
    (x) => effectiveAccountId(x) === activeAccount.id
  );
  const [calCursor, setCalCursor] = useState(() => {
    const key = todayKey();
    return addDaysKey(key, -(jalaliPartsOfKey(key).day - 1));
  });
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // ------------------------------------------------------------- formatting
  const num = (value: number, digits = 2) =>
    value.toLocaleString(isEn ? 'en-US' : 'fa-IR', {
      maximumFractionDigits: digits
    });
  const count = (value: number) =>
    isEn ? String(value) : value.toLocaleString('fa-IR');
  const money = (value: number, signed = true) => {
    const sign = value < 0 ? '−' : signed && value > 0 ? '+' : '';
    return `${sign}${num(Math.abs(value))}$`;
  };
  const moneyCompact = (value: number) => {
    const sign = value < 0 ? '−' : value > 0 ? '+' : '';
    return `${sign}${num(Math.abs(value), Math.abs(value) >= 100 ? 0 : 1)}`;
  };
  const pct = (value: number | null, digits = 0) =>
    value === null ? '—' : isEn ? `${num(value, digits)}%` : `${num(value, digits)}٪`;
  const pnlCls = (value: number) =>
    value < 0 ? 'text-[#F87171]' : value > 0 ? 'text-[#34D399]' : 'text-white/70';
  const dateLabel = (key: string) => {
    const today = todayKey();
    if (key === today) return t('امروز', 'Today');
    if (key === addDaysKey(today, -1)) return t('دیروز', 'Yesterday');
    if (!isDateKey(key)) return key;
    const parts = jalaliPartsOfKey(key);
    const faDigits = (value: number) =>
      String(value).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] || d);
    return `${faDigits(parts.day)} ${JALALI_MONTHS_FA[parts.month - 1] || ''} ${faDigits(parts.year)}`;
  };
  // Full Shamsi date under native date inputs (which show Gregorian).
  const fullJalaliLabel = (key: string) => {
    if (!isDateKey(key)) return '';
    const parts = jalaliPartsOfKey(key);
    const faDigits = (value: number) =>
      String(value).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] || d);
    const weekday =
      ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'][
        parseKey(key).getDay()
      ] || '';
    return `${weekday}، ${faDigits(parts.day)} ${JALALI_MONTHS_FA[parts.month - 1] || ''} ${faDigits(parts.year)}`;
  };
  const timeLabel = (time?: string) =>
    time
      ? isEn
        ? time
        : time.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] || d)
      : '';

  // -------------------------------------------------------------- derived
  const sortedDesc = useMemo(
    () =>
      [...entries].sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        const at = a.time || '';
        const bt = b.time || '';
        return at < bt ? 1 : at > bt ? -1 : 0;
      }),
    [entries]
  );
  const chrono = useMemo(() => [...sortedDesc].reverse(), [sortedDesc]);

  const today = todayKey();
  const thisWeekStart = weekStartKey(today);
  const thisWeekEnd = addDaysKey(thisWeekStart, 6);
  const todayJalali = jalaliPartsOfKey(today);

  const all = statsOf(entries);
  const weekRows = entries.filter(
    (x) => x.date >= thisWeekStart && x.date <= thisWeekEnd
  );
  const monthRows = entries.filter((x) => {
    if (!isDateKey(x.date)) return false;
    const parts = jalaliPartsOfKey(x.date);
    return parts.year === todayJalali.year && parts.month === todayJalali.month;
  });
  const todayRows = entries.filter((x) => x.date === today);
  const weekStats = statsOf(weekRows);
  const monthStats = statsOf(monthRows);
  const todayStats = statsOf(todayRows);

  const periodRows = useMemo(() => {
    switch (period) {
      case 'today':
        return todayRows;
      case 'week':
        return weekRows;
      case 'month':
        return monthRows;
      case 'days30':
        return entries.filter((x) => x.date >= addDaysKey(today, -29));
      default:
        return entries;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, entries, today]);
  const periodStats = statsOf(periodRows);

  // Withdrawals of the active account, newest first for the lists.
  const accountWithdrawals = journalSettings.withdrawals
    .filter((w) => w.accountId === activeAccount.id)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const totalWithdrawn = accountWithdrawals.reduce(
    (sum, w) => sum + w.amount,
    0
  );

  // Equity curve from the starting balance, trade by trade, with each
  // withdrawal dropping the balance on its day (after that day's
  // trades), so the balance and challenge map reflect withdrawals.
  const equity = useMemo(() => {
    const events: Array<{ date: string; time: string; delta: number }> = [];
    for (const row of chrono) {
      if (typeof row.pnl === 'number') {
        events.push({ date: row.date, time: row.time || '', delta: row.pnl });
      }
    }
    for (const w of journalSettings.withdrawals) {
      if (w.accountId === activeAccount.id) {
        events.push({ date: w.date, time: '99:99', delta: -w.amount });
      }
    }
    events.sort((a, b) =>
      a.date !== b.date
        ? a.date < b.date
          ? -1
          : 1
        : a.time < b.time
          ? -1
          : a.time > b.time
            ? 1
            : 0
    );
    const points: number[] = [challenge.initialBalance];
    let balance = challenge.initialBalance;
    for (const event of events) {
      balance += event.delta;
      points.push(balance);
    }
    return points;
  }, [
    chrono,
    journalSettings.withdrawals,
    activeAccount.id,
    challenge.initialBalance
  ]);
  const currentBalance = equity[equity.length - 1] ?? challenge.initialBalance;
  // Total drawdown is counted from the starting balance toward the
  // floor: while the account is in profit none of it is used.
  const currentDrawdown = Math.max(
    0,
    challenge.initialBalance - currentBalance
  );

  const pnlRows = entries.filter((x) => typeof x.pnl === 'number');
  // Best trade is only a profitable trade; with no profit there is no
  // best trade yet (a losing trade must never show as best, in green).
  // Worst trade likewise only exists once a trade actually lost money.
  const best = pnlRows
    .filter((x) => (x.pnl || 0) > 0)
    .reduce<TradeJournalEntry | null>(
      (acc, x) => (!acc || (x.pnl || 0) > (acc.pnl || 0) ? x : acc),
      null
    );
  const worst = pnlRows
    .filter((x) => (x.pnl || 0) < 0)
    .reduce<TradeJournalEntry | null>(
      (acc, x) => (!acc || (x.pnl || 0) < (acc.pnl || 0) ? x : acc),
      null
    );

  // A trade with several setups counts in each of them.
  const setupGroups = ((): GroupStat[] => {
    const map = new Map<string, TradeJournalEntry[]>();
    for (const row of entries) {
      const names = setupsOf(row);
      for (const name of names.length
        ? names
        : [t('بدون ستاپ', 'No setup')]) {
        const list = map.get(name);
        if (list) list.push(row);
        else map.set(name, [row]);
      }
    }
    return [...map.entries()]
      .map(([name, list]) => ({ name, stats: statsOf(list) }))
      .sort((a, b) => b.stats.net - a.stats.net);
  })();
  const symbolGroups = groupStats(entries, (x) => x.symbol.toUpperCase());
  const sessionGroups = groupStats(
    entries.filter((x) => x.session),
    (x) => (isEn ? SESSION_EN[x.session || ''] || x.session || '' : x.session || '')
  );
  const weekdayPnl = useMemo(() => {
    const values = [0, 0, 0, 0, 0, 0, 0];
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const row of entries) {
      const idx = weekdayIndexSatFirst(row.date);
      counts[idx] = (counts[idx] || 0) + 1;
      if (typeof row.pnl === 'number') values[idx] = (values[idx] || 0) + row.pnl;
    }
    return { values, counts };
  }, [entries]);
  // Weekday performance shows Monday–Friday only (no Saturday/Sunday).
  const TRADING_WEEKDAYS = [2, 3, 4, 5, 6];
  // Best day only once a weekday is actually in profit; otherwise no
  // weekday is crowned (a flat/losing week has no best day).
  const bestWeekday = (() => {
    const profitable = TRADING_WEEKDAYS.filter(
      (i) => (weekdayPnl.values[i] || 0) > 0
    );
    return profitable.length
      ? profitable.reduce((bestIdx, i) =>
          (weekdayPnl.values[i] || 0) > (weekdayPnl.values[bestIdx] || 0)
            ? i
            : bestIdx
        )
      : -1;
  })();

  // Challenge map numbers. Target/drawdowns are percents; the dollar
  // amounts below are derived from them.
  const dayStartBalance =
    challenge.initialBalance +
    entries
      .filter((x) => x.date < today && typeof x.pnl === 'number')
      .reduce((s, x) => s + (x.pnl || 0), 0) -
    accountWithdrawals
      .filter((w) => w.date < today)
      .reduce((s, w) => s + w.amount, 0);
  const targetAmount =
    challenge.target === null
      ? null
      : (challenge.initialBalance * challenge.target) / 100;
  const maxDrawdownAmount =
    challenge.maxDrawdown === null
      ? null
      : (challenge.initialBalance * challenge.maxDrawdown) / 100;
  const dailyBase =
    challenge.dailyMode === 'daily'
      ? dayStartBalance
      : challenge.initialBalance;
  const dailyDrawdownAmount =
    challenge.dailyDrawdown === null
      ? null
      : (dailyBase * challenge.dailyDrawdown) / 100;
  const targetBalance =
    targetAmount === null ? null : challenge.initialBalance + targetAmount;
  const floorBalance =
    maxDrawdownAmount === null
      ? null
      : challenge.initialBalance - maxDrawdownAmount;
  const toTarget =
    targetBalance === null
      ? 0
      : Math.max(0, targetBalance - currentBalance);
  const targetProgress =
    targetAmount !== null && targetAmount > 0
      ? Math.min(1, Math.max(0, (currentBalance - challenge.initialBalance) / targetAmount))
      : 0;
  const drawdownUsedPct =
    maxDrawdownAmount !== null && maxDrawdownAmount > 0
      ? Math.min(100, (currentDrawdown / maxDrawdownAmount) * 100)
      : 0;
  const dailyFloor =
    dailyDrawdownAmount === null
      ? null
      : dayStartBalance - dailyDrawdownAmount;
  const dailyDrawdownUsed = Math.max(0, dayStartBalance - currentBalance);
  const dailyDrawdownUsedPct =
    dailyDrawdownAmount !== null && dailyDrawdownAmount > 0
      ? Math.min(100, (dailyDrawdownUsed / dailyDrawdownAmount) * 100)
      : 0;
  // Big outcome message: crossing the daily or total loss limit fails
  // the challenge; reaching the target passes it. A limit left empty
  // (null) can never trigger either. Failure wins if both happen.
  const challengeFailedDaily =
    activeAccount.isProp === true &&
    dailyDrawdownAmount !== null &&
    dailyDrawdownAmount > 0 &&
    dailyDrawdownUsed >= dailyDrawdownAmount - 0.005;
  const challengeFailedTotal =
    activeAccount.isProp === true &&
    maxDrawdownAmount !== null &&
    maxDrawdownAmount > 0 &&
    currentDrawdown >= maxDrawdownAmount - 0.005;
  const challengePassed =
    activeAccount.isProp === true &&
    !challengeFailedDaily &&
    !challengeFailedTotal &&
    targetBalance !== null &&
    currentBalance >= targetBalance - 0.005;
  const resetIn = useMemo(() => {
    const now = new Date(nowMs);
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    const diff = Math.max(0, midnight.getTime() - now.getTime());
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    const pad = (v: number) => String(v).padStart(2, '0');
    const text = `${pad(h)}:${pad(m)}:${pad(s)}`;
    return isEn ? text : text.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] || d);
  }, [nowMs, isEn]);

  // ------------------------------------------------------------ trades tab
  const statusMeta: Record<TradeStatus, { fa: string; en: string; cls: string }> = {
    open: {
      fa: 'باز',
      en: 'Open',
      cls: 'bg-[#1D4ED8]/20 border-[#3B82F6]/50 text-[#93C5FD]'
    },
    win: {
      fa: 'سود',
      en: 'Profit',
      cls: 'bg-green-400/15 border-green-400/40 text-green-300'
    },
    loss: {
      fa: 'ضرر',
      en: 'Loss',
      cls: 'bg-red-500/15 border-red-500/40 text-red-300'
    },
    breakeven: {
      fa: 'سر‌به‌سر',
      en: 'Breakeven',
      cls: 'bg-white/10 border-white/20 text-white/70'
    }
  };

  const visible = sortedDesc.filter((x) => {
    if (filter !== 'all' && x.status !== filter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const haystack = [
      x.symbol,
      setupsOf(x).join(' '),
      x.note || '',
      x.session || '',
      SESSION_EN[x.session || ''] || '',
      (x.tags || []).join(' '),
      x.direction === 'long' ? 'buy لانگ خرید' : 'sell شورت فروش',
      statusMeta[x.status].fa,
      statusMeta[x.status].en,
      x.status === 'win' ? 'برد' : x.status === 'loss' ? 'باخت' : ''
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
  const weekGroups = useMemo(() => {
    const map = new Map<string, TradeJournalEntry[]>();
    for (const row of visible) {
      const start = weekStartKey(row.date);
      const list = map.get(start);
      if (list) list.push(row);
      else map.set(start, [row]);
    }
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [visible]);

  // ---------------------------------------------------------------- actions
  // The three checklist boxes each have a saved template: one per
  // setup, the important checklists, and the plain checklist. The form
  // works on this trade's own copy, ticked per trade.
  const checklistTemplateFor = (
    group: TradeChecklistGroup,
    setup?: string
  ): SetupChecklistItem[] =>
    group === 'setup'
      ? journalSettings.setupChecklists[setup || ''] || []
      : group === 'important'
        ? journalSettings.importantChecklist
        : journalSettings.generalChecklist;
  const templateItemsFor = (
    group: TradeChecklistGroup,
    setup?: string
  ): SetupChecklistItem[] =>
    checklistTemplateFor(group, setup).map((item) => ({
      ...item,
      done: false,
      group,
      setup: group === 'setup' ? setup : undefined
    }));
  // Saved templates for the chosen setups plus the important and plain
  // boxes, merged over the trade's own checklist so ticks already made
  // on this trade stay, and newly saved items always show up.
  const mergedChecklist = (
    setups: string[],
    existing: SetupChecklistItem[]
  ): SetupChecklistItem[] => {
    const normalizedExisting: SetupChecklistItem[] = existing.map((item) => ({
      ...item,
      group: item.group || ('setup' as TradeChecklistGroup),
      setup: item.setup || (item.group ? undefined : setups[0])
    }));
    const keyOf = (item: SetupChecklistItem) =>
      `${item.group || 'setup'}|${item.setup || ''}|${item.text.trim().toLowerCase()}`;
    const seen = new Set(normalizedExisting.map(keyOf));
    const merged: SetupChecklistItem[] = [...normalizedExisting];
    const templateGroups: Array<{
      group: TradeChecklistGroup;
      setup?: string;
    }> = [
      ...setups.map((setup) => ({
        group: 'setup' as TradeChecklistGroup,
        setup
      })),
      { group: 'important' },
      { group: 'general' }
    ];
    for (const { group, setup } of templateGroups) {
      for (const item of templateItemsFor(group, setup)) {
        if (seen.has(keyOf(item))) continue;
        seen.add(keyOf(item));
        merged.push(item);
      }
    }
    return merged.slice(0, 200);
  };
  const resetFormChecklistInputs = () => {
    setFormImportantChecklistText('');
    setFormGeneralChecklistText('');
    setNewPsychologyQuestionText('');
    setFormSettingsOpen(false);
  };
  const openNew = () => {
    setSymbolOpen(false);
    setAddingSymbol(false);
    setNewSymbol('');
    resetFormChecklistInputs();
    setFormSections({
      main: true,
      system: true,
      psychology: false,
      info: false
    });
    const saved = journalSettings.defaultTrade;
    const setups = saved?.setups?.length
      ? saved.setups
      : saved?.setup
        ? [saved.setup]
        : [];
    setForm({
      ...emptyForm(),
      open: true,
      accountId:
        saved?.accountId &&
        journalSettings.accounts.some((a) => a.id === saved.accountId)
          ? saved.accountId
          : activeAccount.id,
      // A saved «ثبت پیش‌فرض» pre-fills the next open trade.
      symbol: saved?.symbol || '',
      direction: saved?.direction || 'long',
      status: 'open',
      session: saved?.session || OUTSIDE_SESSION,
      lot: saved?.lot || '',
      setups,
      checklist: mergedChecklist(setups, []),
      tags: saved?.tags || ''
    });
  };
  const openEdit = (entry: TradeJournalEntry) => {
    setSymbolOpen(false);
    setAddingSymbol(false);
    setNewSymbol('');
    resetFormChecklistInputs();
    const hasPsychology = Boolean(
      entry.psychology &&
        (entry.psychology.mood ||
          entry.psychology.focus ||
          Object.keys(entry.psychology.answers || {}).length)
    );
    setFormSections({
      main: true,
      system: true,
      psychology: hasPsychology,
      info: Boolean(
        entry.note || entry.tags?.length || tradePhotos(entry).length || entry.voice
      )
    });
    setForm({
      open: true,
      editingId: entry.id,
      accountId: effectiveAccountId(entry),
      symbol: entry.symbol,
      direction: entry.direction,
      status: entry.status,
      date: entry.date,
      time: entry.time || '',
      session:
        entry.session &&
        (SESSIONS as readonly string[]).includes(entry.session)
          ? entry.session
          : OUTSIDE_SESSION,
      sessionAuto: false,
      lot: entry.lot !== undefined ? String(entry.lot) : '',
      pnl:
        entry.pnl !== undefined
          ? String(
              Math.round((entry.pnl + (entry.commission || 0)) * 100) / 100
            )
          : '',
      commission:
        entry.commission !== undefined ? String(entry.commission) : '',
      pnlSign:
        entry.pnl !== undefined &&
        entry.pnl + (entry.commission || 0) !== 0
          ? entry.pnl + (entry.commission || 0) < 0
            ? 'loss'
            : 'profit'
          : entry.status === 'win'
            ? 'profit'
            : entry.status === 'loss'
              ? 'loss'
              : null,
      setups: setupsOf(entry),
      checklist: mergedChecklist(
        setupsOf(entry),
        (entry.checklist || []).map((item) => ({ ...item }))
      ),
      psychMood: entry.psychology?.mood || '',
      psychFocus: entry.psychology?.focus || 0,
      psychAnswers: { ...(entry.psychology?.answers || {}) },
      tags: (entry.tags || []).join('، '),
      note: entry.note || '',
      images: tradePhotos(entry),
      voice: entry.voice || '',
      voiceDuration: entry.voiceDuration || 0,
      confirmDelete: false,
      error: ''
    });
  };
  const closeForm = () => {
    // Closing mid-recording discards the take and frees the mic.
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderDiscardRef.current = true;
      try {
        recorderRef.current.stop();
      } catch {
        // Already stopped.
      }
    }
    stopRecordingTracks();
    setRecording(false);
    setSymbolOpen(false);
    setAddingSymbol(false);
    setForm((prev) => ({ ...prev, open: false }));
  };

  const saveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (recording) {
      setFormSections((prev) => ({ ...prev, info: true }));
      setForm((prev) => ({
        ...prev,
        error: t(
          'اول ضبط ویس را متوقف کن.',
          'Stop the voice recording first.'
        )
      }));
      return;
    }
    const symbol = form.symbol.trim();
    if (!symbol) {
      setForm((prev) => ({
        ...prev,
        error: t('نماد معامله را وارد کنید.', 'Enter the trade symbol.')
      }));
      return;
    }
    const pnlRaw = form.pnl.trim() ? parseSignedInput(form.pnl) : null;
    // The سود / ضرر buttons decide the sign of the amount.
    const pnl =
      pnlRaw === null
        ? null
        : form.pnlSign === 'loss'
          ? -Math.abs(pnlRaw)
          : form.pnlSign === 'profit'
            ? Math.abs(pnlRaw)
            : pnlRaw;
    const lot = form.lot.trim() ? parseSignedInput(form.lot) : null;
    const commissionRaw = form.commission.trim()
      ? parseSignedInput(form.commission)
      : null;
    const commission =
      commissionRaw === null ? 0 : Math.abs(commissionRaw);
    // Stored pnl is the NET result: commission comes off a profit
    // and is added onto a loss.
    const net =
      pnl !== null
        ? netPnl(pnl, commission)
        : commission > 0
          ? -commission
          : null;
    if (
      (form.pnl.trim() && pnl === null) ||
      (form.commission.trim() && commissionRaw === null) ||
      (form.lot.trim() && (lot === null || lot <= 0))
    ) {
      setForm((prev) => ({
        ...prev,
        error: t(
          'حجم یا سود/ضرر را درست وارد کنید.',
          'Check the volume or profit/loss.'
        )
      }));
      return;
    }
    // نتیجه is just سود / ضرر now: neither picked (and no amount)
    // keeps the trade open; a zero amount is breakeven.
    const status: TradeStatus =
      net !== null
        ? net > 0
          ? 'win'
          : net < 0
            ? 'loss'
            : 'breakeven'
        : form.pnlSign === 'profit'
          ? 'win'
          : form.pnlSign === 'loss'
            ? 'loss'
            : 'open';
    const chosenSetups = [
      ...new Set(
        form.setups.map((s) => s.trim().slice(0, 200)).filter(Boolean)
      )
    ].slice(0, 20);
    const tags = form.tags
      .split(/[,،]/)
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 12);
    const row: TradeJournalEntry = {
      id:
        form.editingId ||
        `trade-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      accountId: journalSettings.accounts.some((a) => a.id === form.accountId)
        ? form.accountId
        : activeAccount.id,
      symbol: symbol.slice(0, 60),
      direction: form.direction,
      status,
      date: isDateKey(form.date) ? form.date : todayKey(),
      time: /^\d{2}:\d{2}$/.test(form.time) ? form.time : undefined,
      session: (SESSIONS as readonly string[]).includes(form.session)
        ? form.session
        : OUTSIDE_SESSION,
      lot: lot !== null ? lot : undefined,
      pnl: net !== null ? net : undefined,
      commission: commission > 0 ? commission : undefined,
      setup: chosenSetups[0],
      setups: chosenSetups.length ? chosenSetups : undefined,
      checklist: form.checklist.length
        ? form.checklist.slice(0, 200).map((item) => ({
            id: item.id,
            text: item.text.trim().slice(0, 300),
            done: item.done,
            group: item.group,
            setup: item.setup
          }))
        : undefined,
      psychology:
        form.psychMood ||
        form.psychFocus ||
        Object.keys(form.psychAnswers).length
          ? {
              mood: form.psychMood || undefined,
              focus: form.psychFocus || undefined,
              answers: Object.keys(form.psychAnswers).length
                ? { ...form.psychAnswers }
                : undefined
            }
          : undefined,
      tags: tags.length ? tags : undefined,
      note: form.note.trim() ? form.note.trim().slice(0, 1000) : undefined,
      image: form.images[0] || undefined,
      images: form.images.length ? form.images.slice(0, MAX_TRADE_PHOTOS) : undefined,
      voice: form.voice || undefined,
      voiceDuration: form.voice ? form.voiceDuration || undefined : undefined,
      telegramMessageIds: form.editingId
        ? allEntries.find((x) => x.id === form.editingId)
            ?.telegramMessageIds
        : undefined,
      telegramChannel: form.editingId
        ? allEntries.find((x) => x.id === form.editingId)?.telegramChannel
        : undefined
    };
    onChange(
      form.editingId
        ? allEntries.map((x) => (x.id === form.editingId ? row : x))
        : [row, ...allEntries]
    );
    // Setups or a symbol typed by hand join their lists for next time.
    const nextSetups = [
      ...journalSettings.setups,
      ...chosenSetups.filter(
        (setup) => !journalSettings.setups.includes(setup)
      )
    ].slice(0, 100);
    const nextSymbols = sanitizeSymbols(journalSettings.symbols, [row.symbol]);
    if (
      nextSetups.length !== journalSettings.setups.length ||
      nextSymbols.length !== journalSettings.symbols.length
    ) {
      saveJournalSettings({
        ...journalSettings,
        setups: nextSetups,
        symbols: nextSymbols
      });
    }
    closeForm();
    // New trade → Telegram channel automation (edits never re-send;
    // saving is already done, a failure only shows a toast).
    if (!form.editingId) void sendEntryToTelegram(row, false);
  };

  // «ثبت پیش‌فرض»: keep the current open-trade choices so the next
  // new-trade form opens with them already filled in.
  const saveDefaultTrade = () => {
    const symbol = form.symbol.trim();
    if (!symbol) {
      setForm((prev) => ({
        ...prev,
        error: t('اول نماد را انتخاب کنید.', 'Choose a symbol first.')
      }));
      setSymbolOpen(true);
      return;
    }
    const chosenSetups = [
      ...new Set(
        form.setups.map((s) => s.trim().slice(0, 200)).filter(Boolean)
      )
    ].slice(0, 20);
    saveJournalSettings({
      ...journalSettings,
      symbols: sanitizeSymbols(journalSettings.symbols, [symbol]),
      setups: [
        ...journalSettings.setups,
        ...chosenSetups.filter(
          (setup) => !journalSettings.setups.includes(setup)
        )
      ].slice(0, 100),
      defaultTrade: {
        accountId: form.accountId,
        symbol: symbol.slice(0, 60),
        direction: form.direction,
        session: (SESSIONS as readonly string[]).includes(form.session)
          ? form.session
          : OUTSIDE_SESSION,
        lot: form.lot.trim(),
        setup: chosenSetups[0] || '',
        setups: chosenSetups,
        tags: form.tags.trim().slice(0, 300)
      }
    });
    setForm((prev) => ({ ...prev, error: '' }));
  };
  const isCurrentDefault = (() => {
    const saved = journalSettings.defaultTrade;
    const chosenSetups = [...form.setups];
    return Boolean(
      saved &&
        saved.accountId === form.accountId &&
        saved.symbol === form.symbol.trim() &&
        saved.direction === form.direction &&
        saved.session === form.session &&
        saved.lot === form.lot.trim() &&
        JSON.stringify(saved.setups || []) ===
          JSON.stringify(chosenSetups) &&
        saved.tags === form.tags.trim()
    );
  })();

  const addSymbol = () => {
    const symbol = newSymbol.trim().toUpperCase().slice(0, 60);
    if (!symbol) {
      setForm((prev) => ({
        ...prev,
        error: t('نماد را وارد کنید.', 'Enter the symbol.')
      }));
      return;
    }
    saveJournalSettings({
      ...journalSettings,
      symbols: sanitizeSymbols(journalSettings.symbols, [symbol])
    });
    setForm((prev) => ({ ...prev, symbol, error: '' }));
    setNewSymbol('');
    setAddingSymbol(false);
    setSymbolOpen(false);
  };
  const deleteSymbol = (symbol: string) => {
    saveJournalSettings({
      ...journalSettings,
      symbols: journalSettings.symbols.filter(
        (item) => item.toLowerCase() !== symbol.toLowerCase()
      )
    });
  };

  // The two سود / ضرر buttons under نتیجه: they set the sign of the
  // amount and the trade result together. Tapping the chosen one
  // again clears it, back to an open trade.
  const applyPnlSign = (sign: 'profit' | 'loss') => {
    setForm((prev) => {
      if (prev.pnlSign === sign) {
        return { ...prev, pnlSign: null, status: 'open', error: '' };
      }
      const parsed = prev.pnl.trim() ? parseSignedInput(prev.pnl) : null;
      return {
        ...prev,
        pnlSign: sign,
        pnl:
          parsed === null
            ? prev.pnl
            : String(sign === 'loss' ? -Math.abs(parsed) : Math.abs(parsed)),
        status: sign === 'profit' ? 'win' : 'loss',
        error: ''
      };
    });
  };
  const onPnlChange = (value: string) => {
    setForm((prev) => {
      if (prev.pnlSign) {
        // Keep the chosen side: typed digits take its sign.
        const digits = value.replace(/^[\s+\-−]+/, '');
        return {
          ...prev,
          pnl: digits
            ? prev.pnlSign === 'loss'
              ? `-${digits}`
              : digits
            : ''
        };
      }
      const trimmed = value.trim();
      const pnlSign = trimmed.startsWith('-') || trimmed.startsWith('−')
        ? 'loss'
        : trimmed
          ? 'profit'
          : null;
      return {
        ...prev,
        pnl: value,
        pnlSign,
        status:
          pnlSign === 'profit'
            ? 'win'
            : pnlSign === 'loss'
              ? 'loss'
              : 'open'
      };
    });
  };

  // ساعت drives سشن by itself: 11:00 in Tehran is London, so the
  // session option follows the entered time until tapped by hand.
  const onTradeDateTimeChange = (date: string, time: string) => {
    setForm((prev) => ({
      ...prev,
      date,
      time,
      session: time ? detectSession(date, time) : prev.session,
      sessionAuto: Boolean(time)
    }));
  };

  // Choosing setups is multi-select; each chosen setup brings its own
  // saved checklist into the چک‌لیست ستاپ box.
  const toggleFormSetup = (setup: string) => {
    setForm((prev) => {
      const chosen = prev.setups.includes(setup);
      const setups = chosen
        ? prev.setups.filter((s) => s !== setup)
        : [...prev.setups, setup];
      const checklist = chosen
        ? prev.checklist.filter(
            (item) => !(item.group === 'setup' && item.setup === setup)
          )
        : [
            ...prev.checklist,
            ...templateItemsFor('setup', setup).filter(
              (item) =>
                !prev.checklist.some(
                  (row) =>
                    row.group === 'setup' &&
                    row.setup === setup &&
                    row.text.trim().toLowerCase() ===
                      item.text.trim().toLowerCase()
                )
            )
          ];
      return { ...prev, setups, checklist: checklist.slice(0, 200) };
    });
  };
  // سیستم checklist boxes: ticking is per trade. Items are created in
  // تنظیمات ثبت معامله (important/plain) or in each setup's own
  // settings (setup checklist), never inside the form; deleting an
  // item removes the saved one too.
  const saveChecklistTemplate = (
    group: TradeChecklistGroup,
    setup: string | undefined,
    items: SetupChecklistItem[]
  ) => {
    const clean = items
      .map((item) => ({ id: item.id, text: item.text, done: false }))
      .slice(0, 100);
    if (group === 'setup' && setup) {
      saveJournalSettings({
        ...journalSettings,
        setupChecklists: {
          ...journalSettings.setupChecklists,
          [setup]: clean
        }
      });
    } else if (group === 'important') {
      saveJournalSettings({ ...journalSettings, importantChecklist: clean });
    } else if (group === 'general') {
      saveJournalSettings({ ...journalSettings, generalChecklist: clean });
    }
  };
  const addFormChecklistItem = (
    group: TradeChecklistGroup,
    setup: string | undefined,
    rawText: string,
    clearInput: () => void
  ) => {
    const text = rawText.trim().slice(0, 300);
    if (!text) {
      setForm((prev) => ({
        ...prev,
        error: t('متن مورد چک‌لیست را بنویس.', 'Write the checklist item.')
      }));
      return;
    }
    const template = checklistTemplateFor(group, setup);
    const existingItem = template.find(
      (row) => row.text.trim().toLowerCase() === text.toLowerCase()
    );
    const item: SetupChecklistItem = existingItem
      ? {
          ...existingItem,
          done: false,
          group,
          setup: group === 'setup' ? setup : undefined
        }
      : {
          id: `trade-check-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          text,
          done: false,
          group,
          setup: group === 'setup' ? setup : undefined
        };
    if (!existingItem) {
      saveChecklistTemplate(group, setup, [...template, item]);
    }
    setForm((prev) =>
      prev.checklist.some(
        (row) =>
          row.group === group &&
          row.setup === item.setup &&
          row.text.trim().toLowerCase() === text.toLowerCase()
      )
        ? { ...prev, error: '' }
        : {
            ...prev,
            checklist: [...prev.checklist, item].slice(0, 200),
            error: ''
          }
    );
    clearInput();
  };
  const deleteFormChecklistItem = (item: SetupChecklistItem) => {
    const group = item.group || 'general';
    const template = checklistTemplateFor(group, item.setup);
    if (
      template.some(
        (row) =>
          row.id === item.id ||
          row.text.trim().toLowerCase() ===
            item.text.trim().toLowerCase()
      )
    ) {
      saveChecklistTemplate(
        group,
        item.setup,
        template.filter(
          (row) =>
            row.id !== item.id &&
            row.text.trim().toLowerCase() !==
              item.text.trim().toLowerCase()
        )
      );
    }
    setForm((prev) => ({
      ...prev,
      checklist: prev.checklist.filter((row) => row.id !== item.id)
    }));
  };

  // ثبت اطلاعات: chart photo. Bulletproof path, learned the hard
  // way: createImageBitmap in phone webviews can hand back a bitmap
  // that draws as solid black on canvas (blank preview in the form,
  // black photo in Telegram) while every size/decode check passes.
  // So: read the file as a data URL and decode it with an Image
  // element — the same path every working photo picker in the app
  // uses. A reasonably sized JPEG/PNG/WebP is stored as-is (no
  // canvas at all); only big photos go through canvas, and the
  // encoded result is pixel-checked for the flat-black signature,
  // falling back to the original file instead of storing black.
  const readTradePhoto = async (file: File): Promise<string | null> => {
    const looksLikeImage =
      file.type.startsWith('image/') ||
      (!file.type &&
        /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name));
    if (!looksLikeImage) return null;
    try {
      const original = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          typeof reader.result === 'string'
            ? resolve(reader.result)
            : reject(new Error('read'));
        reader.onerror = () => reject(new Error('read'));
        reader.readAsDataURL(file);
      });
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('decode'));
        el.src = original;
      });
      try {
        await img.decode();
      } catch {
        // onload already proved it decodes; decode() is a bonus.
      }
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      if (!width || !height) throw new Error('decode');
      const webSafe = /^data:image\/(jpeg|jpg|png|webp);base64,/.test(
        original
      );
      // Typical chart screenshots land here: stored untouched, so
      // what he picked is exactly what shows and what Telegram gets.
      if (webSafe && original.length <= 1_200_000) {
        return original;
      }
      let maxSide = 1280;
      let dataUrl = '';
      for (let attempt = 0; attempt < 5; attempt++) {
        const scale = Math.min(1, maxSide / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx2d = canvas.getContext('2d', {
          willReadFrequently: true
        });
        if (!ctx2d) throw new Error('no canvas');
        ctx2d.fillStyle = '#11151F';
        ctx2d.fillRect(0, 0, canvas.width, canvas.height);
        ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);
        // Flat-colour canvas = the draw silently produced black.
        // Never store that: fall back to the original file.
        let uniform = false;
        try {
          const px = ctx2d.getImageData(
            0,
            0,
            canvas.width,
            canvas.height
          ).data;
          uniform = isUniformPixelSample(px);
        } catch {
          uniform = false;
        }
        if (uniform) {
          if (webSafe && original.length <= 1_900_000) {
            return original;
          }
          throw new Error('blank encode');
        }
        dataUrl = canvas.toDataURL(
          'image/jpeg',
          attempt === 0 ? 0.82 : attempt === 1 ? 0.7 : 0.56
        );
        if (dataUrl.length > 2_000 && dataUrl.length <= 520_000) break;
        if (dataUrl.length <= 2_000) throw new Error('blank encode');
        maxSide = Math.round(maxSide * 0.72);
      }
      if (!dataUrl || dataUrl.length > 900_000) throw new Error('too large');
      // Prove the exact stored string renders before accepting it.
      await new Promise<void>((resolve, reject) => {
        const probe = new Image();
        probe.onload = () =>
          probe.naturalWidth > 0 ? resolve() : reject(new Error('decode'));
        probe.onerror = () => reject(new Error('decode'));
        probe.src = dataUrl;
      });
      return dataUrl;
    } catch {
      return null;
    }
  };

  // Several photos can be picked at once and more added later;
  // each is read through the same bulletproof path and appended.
  const onTradeImagesChange = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_TRADE_PHOTOS - form.images.length;
    if (room <= 0) {
      setForm((prev) => ({
        ...prev,
        error: t(
          `حداکثر ${MAX_TRADE_PHOTOS} عکس برای هر ترید.`,
          `At most ${MAX_TRADE_PHOTOS} photos per trade.`
        )
      }));
      return;
    }
    const picked = [...files].slice(0, room);
    const added: string[] = [];
    for (const file of picked) {
      const dataUrl = await readTradePhoto(file);
      if (dataUrl) added.push(dataUrl);
    }
    setForm((prev) => ({
      ...prev,
      images: [...prev.images, ...added].slice(0, MAX_TRADE_PHOTOS),
      error:
        added.length < picked.length
          ? t(
              'بعضی عکس‌ها خوانده نشدند؛ بقیه اضافه شدند.',
              'Some photos could not be read; the rest were added.'
            )
          : ''
    }));
  };

  // ثبت اطلاعات: voice note recorded in the form, with no time limit;
  // recording stops only when the user taps stop.
  const finishVoiceBlob = (blob: Blob, seconds: number) => {
    if (blob.size > 2_800_000) {
      setForm((prev) => ({
        ...prev,
        error: t(
          'ویس خیلی بزرگ شد؛ کوتاه‌تر ضبط کن.',
          'The voice note is too large; record a shorter one.'
        )
      }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const src = reader.result;
      if (typeof src !== 'string') return;
      setForm((prev) => ({
        ...prev,
        voice: src,
        voiceDuration: seconds,
        error: ''
      }));
    };
    reader.readAsDataURL(blob);
  };
  const startVoiceRecording = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setForm((prev) => ({
        ...prev,
        error: t(
          'ضبط ویس در این مرورگر ممکن نیست.',
          'Voice recording is not available in this browser.'
        )
      }));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true
      });
      const mimeType = [
        'audio/webm;codecs=opus',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/webm'
      ].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined
      );
      recorderRef.current = recorder;
      recorderStreamRef.current = stream;
      recorderChunksRef.current = [];
      recorderDiscardRef.current = false;
      const startedAt = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recorderChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const seconds = Math.max(
          1,
          Math.round((Date.now() - startedAt) / 1000)
        );
        stopRecordingTracks();
        setRecording(false);
        setRecordingSeconds(0);
        if (recorderDiscardRef.current) return;
        const blob = new Blob(recorderChunksRef.current, {
          type: recorder.mimeType || mimeType || 'audio/webm'
        });
        if (blob.size > 0) finishVoiceBlob(blob, seconds);
      };
      recorder.start();
      setRecording(true);
      setRecordingSeconds(0);
      setForm((prev) => ({ ...prev, error: '' }));
      recordingTimerRef.current = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        setRecordingSeconds(seconds);
      }, 250);
    } catch {
      stopRecordingTracks();
      setRecording(false);
      setForm((prev) => ({
        ...prev,
        error: t(
          'دسترسی به میکروفون داده نشد.',
          'Microphone access was denied.'
        )
      }));
    }
  };
  const stopVoiceRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };
  const voiceDurationLabel = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    const text = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return isEn
      ? text
      : text.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] || d);
  };

  const deleteEntry = (id: string) => {
    const entry = allEntriesRef.current.find((x) => x.id === id);
    onChange(allEntriesRef.current.filter((x) => x.id !== id));
    setConfirmDeleteId(null);
    closeForm();
    // Deleting a trade deletes its Telegram channel message(s)
    // and its line in the pinned index too.
    if (entry) {
      const settings = loadTelegramSettings();
      if (settings.botToken) {
        void deleteTradeFromTelegram(settings, entry, isEn).then(
          (result) => {
            if (result.ok)
              showTelegramToast(
                true,
                t(
                  '✅ پیام ترید از کانال تلگرام و پین حذف شد.',
                  '✅ Trade post and pinned line deleted from Telegram.'
                )
              );
            else if (result.error !== 'no-telegram-message')
              showTelegramToast(
                false,
                t(
                  `حذف از تلگرام نشد: ${result.error || ''}`,
                  `Telegram delete failed: ${result.error || ''}`
                )
              );
          }
        );
      }
    }
  };
  const saveChallenge = (next: ChallengeSettings) => {
    saveJournalSettings({
      ...journalSettings,
      challengeByAccount: {
        ...journalSettings.challengeByAccount,
        [activeAccount.id]: next
      }
    });
  };

  // ------------------------------------------------- accounts and setups
  const selectAccount = (id: string) => {
    saveJournalSettings({ ...journalSettings, activeAccountId: id });
    setConfirmDeleteAccountId(null);
  };
  const addAccount = () => {
    const name = newAccountName.trim().slice(0, 80);
    if (!name) {
      setAccountsError(t('اسم حساب را وارد کنید.', 'Enter the account name.'));
      return;
    }
    if (
      journalSettings.accounts.some(
        (a) => a.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      setAccountsError(
        t('حسابی با این اسم هست.', 'An account with this name already exists.')
      );
      return;
    }
    const balance = parseSignedInput(newAccountBalance);
    if (balance === null || balance <= 0) {
      setAccountsError(
        t('موجودی حساب را درست وارد کنید.', 'Enter a valid account balance.')
      );
      return;
    }
    const id = `account-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    saveJournalSettings({
      ...journalSettings,
      accounts: [
        ...journalSettings.accounts,
        { id, name, isProp: newAccountIsProp }
      ],
      activeAccountId: id,
      // The new account starts from the entered balance and the current
      // account's other challenge settings; a prop account edits them
      // from its challenge map.
      challengeByAccount: {
        ...journalSettings.challengeByAccount,
        [id]: { ...challenge, initialBalance: balance }
      }
    });
    setNewAccountName('');
    setNewAccountBalance('');
    setNewAccountIsProp(false);
    setNewAccountOpen(false);
    setAccountsError('');
  };
  const cancelNewAccount = () => {
    setNewAccountName('');
    setNewAccountBalance('');
    setNewAccountIsProp(false);
    setNewAccountOpen(false);
    setAccountsError('');
  };
  const toggleAccountProp = (account: TradeAccount) => {
    saveJournalSettings({
      ...journalSettings,
      accounts: journalSettings.accounts.map((a) =>
        a.id === account.id ? { ...a, isProp: !a.isProp } : a
      )
    });
  };
  const addWithdrawal = (account: TradeAccount) => {
    const amount = parseSignedInput(withdrawalDraft.amount);
    if (amount === null || amount <= 0) {
      setWithdrawalDraft((prev) => ({
        ...prev,
        saved: false,
        error: t(
          'مبلغ برداشت را درست وارد کنید.',
          'Enter a valid withdrawal amount.'
        )
      }));
      return;
    }
    if (!isDateKey(withdrawalDraft.date)) {
      setWithdrawalDraft((prev) => ({
        ...prev,
        saved: false,
        error: t('تاریخ برداشت را انتخاب کنید.', 'Choose the withdrawal date.')
      }));
      return;
    }
    const note = withdrawalDraft.note.trim().slice(0, 300);
    saveJournalSettings({
      ...journalSettings,
      withdrawals: [
        ...journalSettings.withdrawals,
        {
          id: `withdrawal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          accountId: account.id,
          amount,
          date: withdrawalDraft.date,
          note: note || undefined
        }
      ].slice(-1000)
    });
    setWithdrawalDraft({
      amount: '',
      date: todayKey(),
      note: '',
      error: '',
      saved: true
    });
  };
  const deleteWithdrawal = (id: string) => {
    saveJournalSettings({
      ...journalSettings,
      withdrawals: journalSettings.withdrawals.filter((w) => w.id !== id)
    });
    setConfirmDeleteWithdrawalId(null);
  };
  const renameAccount = (account: TradeAccount, rawName: string): boolean => {
    const name = rawName.trim().slice(0, 80);
    if (!name) {
      setAccountsError(t('اسم حساب نمی‌تواند خالی باشد.', 'The account name cannot be empty.'));
      return false;
    }
    if (
      journalSettings.accounts.some(
        (a) => a.id !== account.id && a.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      setAccountsError(
        t('حسابی با این اسم هست.', 'An account with this name already exists.')
      );
      return false;
    }
    setAccountsError('');
    if (name !== account.name) {
      saveJournalSettings({
        ...journalSettings,
        accounts: journalSettings.accounts.map((a) =>
          a.id === account.id ? { ...a, name } : a
        )
      });
    }
    return true;
  };
  const deleteAccount = (account: TradeAccount) => {
    const remaining = journalSettings.accounts.filter((a) => a.id !== account.id);
    const target = remaining[0];
    if (!target) return;
    // The account's trades move to the first remaining account instead
    // of being deleted with it.
    const moved = allEntries.map((x) =>
      effectiveAccountId(x) === account.id ? { ...x, accountId: target.id } : x
    );
    if (moved.some((x, i) => x !== allEntries[i])) onChange(moved);
    const challengeByAccount = { ...journalSettings.challengeByAccount };
    delete challengeByAccount[account.id];
    saveJournalSettings({
      ...journalSettings,
      accounts: remaining,
      activeAccountId:
        journalSettings.activeAccountId === account.id
          ? target.id
          : journalSettings.activeAccountId,
      // Withdrawals follow the trades to the remaining account.
      withdrawals: journalSettings.withdrawals.map((w) =>
        w.accountId === account.id ? { ...w, accountId: target.id } : w
      ),
      challengeByAccount
    });
    setConfirmDeleteAccountId(null);
  };
  const addSetup = () => {
    const name = newSetupName.trim().slice(0, 200);
    if (!name) {
      setSetupsError(t('اسم ستاپ را وارد کنید.', 'Enter the setup name.'));
      return;
    }
    if (journalSettings.setups.some((s) => s.toLowerCase() === name.toLowerCase())) {
      setSetupsError(t('این ستاپ هست.', 'This setup already exists.'));
      return;
    }
    saveJournalSettings({
      ...journalSettings,
      setups: [...journalSettings.setups, name].slice(0, 100),
      setupChecklists: {
        ...journalSettings.setupChecklists,
        [name]: journalSettings.setupChecklists[name] || []
      }
    });
    setNewSetupName('');
    setSetupsError('');
  };
  const renameSetup = (oldName: string, rawName: string): boolean => {
    const name = rawName.trim().slice(0, 200);
    if (!name) {
      setSetupsError(t('اسم ستاپ نمی‌تواند خالی باشد.', 'The setup name cannot be empty.'));
      return false;
    }
    if (
      journalSettings.setups.some(
        (s) => s !== oldName && s.toLowerCase() === name.toLowerCase()
      )
    ) {
      setSetupsError(t('این ستاپ هست.', 'This setup already exists.'));
      return false;
    }
    setSetupsError('');
    if (name !== oldName) {
      const setupChecklists = { ...journalSettings.setupChecklists };
      setupChecklists[name] = setupChecklists[oldName] || [];
      delete setupChecklists[oldName];
      const savedDefault = journalSettings.defaultTrade;
      saveJournalSettings({
        ...journalSettings,
        setups: journalSettings.setups.map((s) => (s === oldName ? name : s)),
        setupChecklists,
        defaultTrade: savedDefault
          ? {
              ...savedDefault,
              setup: savedDefault.setup === oldName ? name : savedDefault.setup,
              setups: (savedDefault.setups || []).map((s) =>
                s === oldName ? name : s
              )
            }
          : savedDefault
      });
      if (setupChecklistSetup === oldName) setSetupChecklistSetup(name);
      // Trades recorded with the old name follow the rename.
      if (allEntries.some((x) => setupsOf(x).includes(oldName))) {
        onChange(
          allEntries.map((x) => {
            if (!setupsOf(x).includes(oldName)) return x;
            const setups = setupsOf(x).map((s) =>
              s === oldName ? name : s
            );
            return {
              ...x,
              setup: setups[0],
              setups,
              checklist: x.checklist?.map((item) =>
                item.setup === oldName ? { ...item, setup: name } : item
              )
            };
          })
        );
      }
    }
    return true;
  };
  const deleteSetup = (name: string) => {
    // Past trades keep their setup text; it just stops being offered.
    const setupChecklists = { ...journalSettings.setupChecklists };
    delete setupChecklists[name];
    saveJournalSettings({
      ...journalSettings,
      setups: journalSettings.setups.filter((s) => s !== name),
      setupChecklists
    });
    if (setupChecklistSetup === name) setSetupChecklistSetup(null);
  };
  const saveSetupChecklist = (
    setup: string,
    items: SetupChecklistItem[]
  ) => {
    saveJournalSettings({
      ...journalSettings,
      setupChecklists: {
        ...journalSettings.setupChecklists,
        [setup]: items.slice(0, 100)
      }
    });
  };
  const addChecklistItem = (setup: string) => {
    const text = newChecklistText.trim().slice(0, 300);
    if (!text) {
      setSetupsError(
        t('متن چک‌لیست را وارد کنید.', 'Enter the checklist item.')
      );
      return;
    }
    saveSetupChecklist(setup, [
      ...(journalSettings.setupChecklists[setup] || []),
      {
        id: `check-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        text,
        done: false
      }
    ]);
    setNewChecklistText('');
    setSetupsError('');
  };

  // ---------------------------------------------------------- small pieces
  const BreakdownRows = ({
    groups,
    onSelect
  }: {
    groups: GroupStat[];
    onSelect?: (name: string) => void;
  }) => {
    const maxAbs = Math.max(1, ...groups.map((g) => Math.abs(g.stats.net)));
    return (
      <div className="space-y-3.5">
        {groups.map((g) => {
          const body = (
            <>
              <span className="flex items-baseline gap-2">
                <span dir="auto" className="flex-1 min-w-0 text-sm font-black text-white break-words">
                  {g.name}
                </span>
                <span dir="ltr" className={`text-sm font-black ${pnlCls(g.stats.net)}`}>
                  {money(g.stats.net)}
                </span>
                {onSelect &&
                  (isEn ? (
                    <ChevronRight className="w-4 h-4 shrink-0 self-center text-white/40" aria-hidden="true" />
                  ) : (
                    <ChevronLeft className="w-4 h-4 shrink-0 self-center text-white/40" aria-hidden="true" />
                  ))}
              </span>
              <span className="mt-1.5 h-2 rounded-full bg-white/[0.07] overflow-hidden flex">
                <span
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.max(3, (Math.abs(g.stats.net) / maxAbs) * 100)}%`,
                    background: g.stats.net < 0 ? RED : GREEN
                  }}
                />
              </span>
              <span className="mt-1 block text-[11px] font-bold text-white/45">
                {t(
                  `معاملات: ${count(g.stats.count)} • نرخ برد: ${pct(g.stats.winRate)}`,
                  `Trades: ${count(g.stats.count)} • Win rate: ${pct(g.stats.winRate)}`
                )}
              </span>
            </>
          );
          return onSelect ? (
            <button
              key={g.name}
              type="button"
              onClick={() => onSelect(g.name)}
              aria-label={t(`داشبورد ستاپ ${g.name}`, `Setup dashboard ${g.name}`)}
              className="block w-full text-start rounded-2xl px-2 py-1.5 -mx-2 hover:bg-white/[0.04] transition"
            >
              {body}
            </button>
          ) : (
            <div key={g.name}>{body}</div>
          );
        })}
      </div>
    );
  };

  const RecentRow = ({ entry }: { entry: TradeJournalEntry }) => (
    <button
      key={entry.id}
      type="button"
      onClick={() => setDetailTradeId(entry.id)}
      aria-label={t(
        `مشاهده اطلاعات معامله ${entry.symbol}`,
        `View trade details ${entry.symbol}`
      )}
      className="relative w-full rounded-xl bg-[#11151F] border border-white/[0.08] px-3 py-2 text-start overflow-hidden"
    >
      <span
        className="absolute inset-y-0 start-0 w-1"
        style={{
          background:
            entry.pnl === undefined
              ? BLUE
              : entry.pnl < 0
                ? RED
                : entry.pnl > 0
                  ? GREEN
                  : 'rgba(255,255,255,0.35)'
        }}
        aria-hidden="true"
      />
      <span className="flex items-center gap-2 min-h-0">
        <SymbolFlags symbol={entry.symbol} />
        <span dir="ltr" className="text-[13px] font-black text-white whitespace-nowrap">
          {entry.symbol.toUpperCase()}
        </span>
        <span className="flex-1 min-w-0" />
        <span className="shrink-0 text-end leading-tight">
          <span className="block text-[11px] font-bold text-white/45 whitespace-nowrap">
            {dateLabel(entry.date)}
          </span>
          {entry.time ? (
            <span dir="ltr" className="block text-[11px] font-bold text-white/35 whitespace-nowrap tabular-nums">
              {timeLabel(entry.time)}
            </span>
          ) : null}
        </span>
        <span
          dir="ltr"
          className={`shrink-0 text-[13px] font-black whitespace-nowrap ${
            entry.pnl === undefined ? 'text-white/40' : pnlCls(entry.pnl)
          }`}
        >
          {entry.pnl === undefined ? '—' : money(entry.pnl)}
        </span>
      </span>
    </button>
  );

  // Donut of the win rate for the performance card.
  const donut = (() => {
    const rate = periodStats.winRate ?? 0;
    const r = 52;
    const circumference = 2 * Math.PI * r;
    return (
      <div className="relative w-[132px] h-[132px] shrink-0" aria-hidden="true">
        <svg viewBox="0 0 132 132" className="w-full h-full -rotate-90">
          <circle cx="66" cy="66" r={r} fill="none" stroke={RED} strokeWidth="15" opacity="0.85" />
          <circle
            cx="66"
            cy="66"
            r={r}
            fill="none"
            stroke={GREEN}
            strokeWidth="15"
            strokeDasharray={`${(rate / 100) * circumference} ${circumference}`}
            strokeLinecap="butt"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[26px] font-black text-white">
          {pct(periodStats.winRate)}
        </span>
      </div>
    );
  })();

  const equityChart = (height: number) => {
    const w = 320;
    const h = height;
    const min = Math.min(...equity, challenge.initialBalance);
    const max = Math.max(...equity, challenge.initialBalance);
    const span = max - min || 1;
    const pad = span * 0.12;
    const lo = min - pad;
    const hi = max + pad;
    const points = equity.map((value, i) => {
      // Persian reads right-to-left: the first trade starts at the
      // right, so a first loss dips down first and then rises.
      const frac = equity.length > 1 ? i / (equity.length - 1) : 0.5;
      const x = (isEn ? frac : 1 - frac) * w;
      const y = h - ((value - lo) / (hi - lo)) * h;
      return [x, y] as const;
    });
    const rising = currentBalance >= challenge.initialBalance;
    const stroke = rising ? GREEN : RED;
    const initialY = h - ((challenge.initialBalance - lo) / (hi - lo)) * h;
    // Glowing beam between the starting-balance line and the equity
    // line: green where the curve is above it (profit), red where it
    // is below (loss). Segments are split exactly where the curve
    // crosses the baseline, and consecutive same-colour stretches are
    // merged into one run so the fill has no seams.
    type GlowRun = { profit: boolean; pts: Array<readonly [number, number]> };
    const runs: GlowRun[] = [];
    const flats: Array<
      readonly [readonly [number, number], readonly [number, number]]
    > = [];
    const pushRun = (
      profit: boolean,
      from: readonly [number, number],
      to: readonly [number, number]
    ) => {
      const last = runs[runs.length - 1];
      const lastPt = last?.pts[last.pts.length - 1];
      if (
        last &&
        last.profit === profit &&
        lastPt &&
        Math.abs(lastPt[0] - from[0]) < 0.01 &&
        Math.abs(lastPt[1] - from[1]) < 0.01
      ) {
        last.pts.push(to);
      } else {
        runs.push({ profit, pts: [from, to] });
      }
    };
    for (let i = 0; i + 1 < points.length; i += 1) {
      const from = points[i];
      const to = points[i + 1];
      if (!from || !to) continue;
      const dFrom = (equity[i] ?? challenge.initialBalance) - challenge.initialBalance;
      const dTo =
        (equity[i + 1] ?? challenge.initialBalance) - challenge.initialBalance;
      if (dFrom === 0 && dTo === 0) {
        flats.push([from, to]);
        continue;
      }
      if ((dFrom > 0 && dTo < 0) || (dFrom < 0 && dTo > 0)) {
        const frac = Math.abs(dFrom) / (Math.abs(dFrom) + Math.abs(dTo));
        const cross = [
          from[0] + (to[0] - from[0]) * frac,
          initialY
        ] as const;
        pushRun(dFrom > 0, from, cross);
        pushRun(dTo > 0, cross, to);
      } else {
        pushRun(dFrom > 0 || dTo > 0, from, to);
      }
    }
    const glowId = `equity-glow-${height}`;
    return (
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full"
        style={{ height }}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          {/* Brightest at the equity line, fading into the baseline. */}
          <linearGradient id={`${glowId}-profit`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={GREEN} stopOpacity="0.45" />
            <stop offset="100%" stopColor={GREEN} stopOpacity="0.04" />
          </linearGradient>
          <linearGradient id={`${glowId}-loss`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={RED} stopOpacity="0.04" />
            <stop offset="100%" stopColor={RED} stopOpacity="0.45" />
          </linearGradient>
        </defs>
        {runs.map((run, i) => {
          const first = run.pts[0];
          const lastPt = run.pts[run.pts.length - 1];
          if (!first || !lastPt) return null;
          const area = [
            ...run.pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`),
            `${lastPt[0].toFixed(1)},${initialY.toFixed(1)}`,
            `${first[0].toFixed(1)},${initialY.toFixed(1)}`
          ].join(' ');
          return (
            <polygon
              key={`glow-${i}`}
              points={area}
              fill={`url(#${glowId}-${run.profit ? 'profit' : 'loss'})`}
            />
          );
        })}
        <line
          x1="0"
          x2={w}
          y1={initialY}
          y2={initialY}
          stroke="rgba(255,255,255,0.18)"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        {flats.map(([from, to], i) => (
          <line
            key={`flat-${i}`}
            x1={from[0]}
            y1={from[1]}
            x2={to[0]}
            y2={to[1]}
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="2.5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {runs.length ? (
          runs.map((run, i) => (
            <polyline
              key={`line-${i}`}
              points={run.pts
                .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
                .join(' ')}
              fill="none"
              stroke={run.profit ? GREEN : RED}
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              style={{
                filter: `drop-shadow(0 0 5px ${
                  run.profit ? 'rgba(52,211,153,0.55)' : 'rgba(248,113,113,0.55)'
                })`
              }}
            />
          ))
        ) : (
          <polyline
            points={points
              .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
              .join(' ')}
            fill="none"
            stroke={stroke}
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {points[0] && (
          <circle cx={points[0][0]} cy={points[0][1]} r="3.5" fill="#fff" />
        )}
        {points[points.length - 1] && (
          <circle
            cx={points[points.length - 1]?.[0]}
            cy={points[points.length - 1]?.[1]}
            r="3.5"
            fill={stroke}
          />
        )}
      </svg>
    );
  };

  const statCard = (
    label: string,
    value: React.ReactNode,
    sub?: React.ReactNode,
    icon?: typeof Activity
  ) => (
    <div className={`rounded-[22px] p-4 ${card}`}>
      <div className="flex items-center gap-2">
        {icon &&
          (() => {
            const Icon = icon;
            return (
              <span className="w-8 h-8 rounded-lg bg-[#1D4ED8]/25 border border-[#3B82F6]/40 flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4 text-[#93C5FD]" aria-hidden="true" />
              </span>
            );
          })()}
        <p className="text-[11px] font-black text-white/55">{label}</p>
      </div>
      <div className="mt-2 text-[19px] font-black text-white break-words">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] font-bold text-white/45">{sub}</div>}
    </div>
  );

  const openSetupsDashboard = (setup: string | null) => {
    setSelectedSetup(setup);
    setSetupsView(true);
  };

  // ------------------------------------------------------------- dashboard
  const periodOptions: Array<{ id: Period; fa: string; en: string }> = [
    { id: 'all', fa: 'کل دوره', en: 'All time' },
    { id: 'month', fa: 'این ماه', en: 'This month' },
    { id: 'week', fa: 'این هفته', en: 'This week' },
    { id: 'days30', fa: '۳۰ روز اخیر', en: 'Last 30 days' },
    { id: 'today', fa: 'امروز', en: 'Today' }
  ];

  const activePeriod =
    periodOptions.find((option) => option.id === period) ?? periodOptions[0];

  const dashboard = (
    <div className="space-y-4">
      {/* Balance, above every other box: account name, the balance
          on its own line, then the since-start result as a pill
          under it — nothing overlaps at phone width. */}
      <div
        className={`rounded-[26px] p-5 flex items-start gap-3.5 ${cardStrong}`}
        aria-label={t('موجودی فعلی', 'Current balance')}
      >
        <span className="w-12 h-12 rounded-2xl bg-[#1D4ED8]/25 border border-[#3B82F6]/40 flex items-center justify-center shrink-0">
          <Wallet className="w-6 h-6 text-[#93C5FD]" aria-hidden="true" />
        </span>
        <div className="flex-1 min-w-0">
          <p dir="auto" className="text-xs font-black text-white/55 truncate">
            {activeAccount.name}
          </p>
          <p
            dir="ltr"
            className="mt-1 text-[clamp(24px,8vw,34px)] leading-none font-black text-white text-start whitespace-nowrap"
          >
            {money(currentBalance, false)}
          </p>
          <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#161B26] border border-white/[0.08] px-3 py-1">
            <span dir="ltr" className={`text-xs font-black ${pnlCls(all.net)}`}>
              {money(all.net)}
            </span>
            <span className="text-[11px] font-bold text-white/45">
              {t('از شروع', 'since start')}
            </span>
          </p>
          {totalWithdrawn > 0 && (
            <p className="mt-2 flex items-center gap-1 text-[11px] font-bold text-white/50">
              <ArrowDownToLine className="w-3.5 h-3.5 text-[#93C5FD]" aria-hidden="true" />
              {t(
                `برداشت‌ها: ${count(accountWithdrawals.length)} برداشت • `,
                `Withdrawals: ${count(accountWithdrawals.length)} • `
              )}
              <span dir="ltr" className="font-black text-white/75">
                {money(-totalWithdrawn)}
              </span>
            </p>
          )}
        </div>
      </div>

      {/* Performance donut */}
      <Section
        title={t('عملکرد', 'Performance')}
        icon={PieChart}
        extra={
          <div className="relative">
            <button
              type="button"
              onClick={() => setPeriodOpen((v) => !v)}
              aria-haspopup="listbox"
              aria-expanded={periodOpen}
              aria-label={t('بازه عملکرد', 'Performance period')}
              className="flex items-center gap-1.5 rounded-full bg-[#161B26] border border-white/[0.12] ps-3.5 pe-2.5 py-2 text-xs font-black text-white/85 hover:text-white"
            >
              {activePeriod ? t(activePeriod.fa, activePeriod.en) : ''}
              <ChevronDown
                className={`w-3.5 h-3.5 text-white/50 transition-transform ${periodOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {periodOpen && (
              <>
                <button
                  type="button"
                  aria-label={t('بستن بازه عملکرد', 'Close performance period')}
                  onClick={() => setPeriodOpen(false)}
                  className="fixed inset-0 z-10 cursor-default"
                />
                <div
                  role="listbox"
                  aria-label={t('بازه عملکرد', 'Performance period')}
                  className={`absolute ${isEn ? 'right-0' : 'left-0'} top-full mt-2 z-20 w-44 rounded-2xl p-1.5 ${cardStrong}`}
                >
                  {periodOptions.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="option"
                      aria-selected={period === option.id}
                      onClick={() => {
                        setPeriod(option.id);
                        setPeriodOpen(false);
                      }}
                      className={`w-full flex items-center gap-2 rounded-xl px-3 py-2.5 text-start text-[13px] font-black transition ${
                        period === option.id
                          ? 'bg-[#1D4ED8] text-white'
                          : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <span className="flex-1">{t(option.fa, option.en)}</span>
                      {period === option.id && (
                        <Check className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        }
      >
        <div className="flex items-center gap-4">
          {donut}
          <div className="flex-1 min-w-0 space-y-2.5">
            {[
              {
                label: t('معاملات', 'Trades'),
                value: count(periodStats.count),
                cls: 'text-white'
              },
              {
                label: t('برد', 'Wins'),
                value: count(periodStats.wins),
                cls: 'text-[#34D399]'
              },
              {
                label: t('باخت', 'Losses'),
                value: count(periodStats.losses),
                cls: 'text-[#F87171]'
              },
              {
                label: t('نرخ برد', 'Win rate'),
                value: pct(periodStats.winRate, 1),
                cls: 'text-white'
              },
              {
                label: t('سود خالص', 'Net profit'),
                value: money(periodStats.net),
                cls: pnlCls(periodStats.net)
              }
            ].map((row) => (
              <div key={row.label} className="flex items-baseline gap-2">
                <span className="flex-1 text-xs font-bold text-white/55">{row.label}</span>
                <span dir="ltr" className={`text-[15px] font-black ${row.cls}`}>
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-3">
        {statCard(
          t('معاملات این هفته', 'Trades this week'),
          count(weekStats.count),
          t(
            `${count(weekStats.wins)} برد • ${count(weekStats.losses)} باخت`,
            `${count(weekStats.wins)} wins • ${count(weekStats.losses)} losses`
          ),
          Activity
        )}
        {statCard(
          t('نرخ برد این ماه', 'Win rate this month'),
          pct(monthStats.winRate, 1),
          t(
            `${count(monthStats.count)} معامله در این ماه`,
            `${count(monthStats.count)} trades this month`
          ),
          Target
        )}
        {statCard(
          t('سود خالص این ماه', 'Net profit this month'),
          <span dir="ltr" className={pnlCls(monthStats.net)}>
            {money(monthStats.net)}
          </span>,
          undefined,
          Wallet
        )}
        {statCard(
          t('سود/ضرر امروز', "Today's profit/loss"),
          <span dir="ltr" className={pnlCls(todayStats.net)}>
            {money(todayStats.net)}
          </span>,
          t(
            `${count(todayStats.count)} معامله امروز`,
            `${count(todayStats.count)} trades today`
          ),
          CalendarDays
        )}
      </div>

      {/* Challenge map: prop accounts only, with its own settings gear */}
      {activeAccount.isProp && (
      <Section
        title={t('نقشه‌ی چالش', 'Challenge map')}
        icon={Target}
        extra={
          <span className="flex items-center gap-1.5">
            {challenge.dailyDrawdown !== null && (
              <span className="flex items-center gap-1.5 rounded-full bg-[#161B26] border border-white/[0.1] px-3 py-1.5 text-[11px] font-bold text-white/55">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                {t('ریست تا', 'Reset in')}
                <span dir="ltr" className="font-black text-white/85 tabular-nums">
                  {resetIn}
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={() => setChallengeSettingsOpen(true)}
              aria-label={t('تنظیمات نقشه‌ی چالش', 'Challenge map settings')}
              className="w-9 h-9 rounded-xl bg-[#161B26] border border-white/[0.1] flex items-center justify-center text-white/70 hover:text-white hover:border-[#3B82F6]/60 transition shrink-0"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </button>
          </span>
        }
      >
        {/* Only the limits that are set get a section; a limit left
            empty in the settings is not shown at all. */}
        <div className="space-y-3">
          {[
            ...(challenge.target !== null
              ? [
                  {
                    label: t('هدف سود', 'Profit target'),
                    pctLabel: pct(challenge.target),
                    main: t(
                      `${money(toTarget, false)} تا هدف مانده`,
                      `${money(toTarget, false)} left to target`
                    ),
                    barPct: Math.max(2, targetProgress * 100),
                    barColor: '#34D399',
                    sub: t(
                      `${pct(targetProgress * 100)} از مسیر انجام شده`,
                      `${pct(targetProgress * 100)} of the way there`
                    )
                  }
                ]
              : []),
            ...(challenge.maxDrawdown !== null
              ? [
                  {
                    label: t('حداکثر افت کل', 'Max total drawdown'),
                    pctLabel: pct(challenge.maxDrawdown),
                    main: t(
                      `${money(Math.max(0, (maxDrawdownAmount ?? 0) - currentDrawdown), false)} مانده`,
                      `${money(Math.max(0, (maxDrawdownAmount ?? 0) - currentDrawdown), false)} left`
                    ),
                    barPct: Math.max(2, drawdownUsedPct),
                    barColor: '#FACC15',
                    sub: t(
                      `${pct(drawdownUsedPct)} مصرف شده`,
                      `${pct(drawdownUsedPct)} used`
                    )
                  }
                ]
              : []),
            ...(challenge.dailyDrawdown !== null
              ? [
                  {
                    label: t('حداکثر افت روزانه', 'Max daily drawdown'),
                    pctLabel: `${pct(challenge.dailyDrawdown)}${challenge.dailyMode === 'daily' ? ' • daily' : ''}`,
                    main: t(
                      `${money(Math.max(0, (dailyDrawdownAmount ?? 0) - dailyDrawdownUsed), false)} امروز مانده`,
                      `${money(Math.max(0, (dailyDrawdownAmount ?? 0) - dailyDrawdownUsed), false)} left today`
                    ),
                    barPct: Math.max(2, dailyDrawdownUsedPct),
                    barColor: '#F87171',
                    sub:
                      challenge.dailyMode === 'daily'
                        ? t(
                            `از موجودی شروع امروز (${money(dayStartBalance, false)}) حساب می‌شود`,
                            `Counted from today's starting balance (${money(dayStartBalance, false)})`
                          )
                        : t(
                            `${pct(dailyDrawdownUsedPct)} مصرف شده`,
                            `${pct(dailyDrawdownUsedPct)} used`
                          )
                  }
                ]
              : [])
          ].map((box) => (
            <div key={box.label}>
              <div className="flex items-baseline gap-2">
                <p className="flex-1 min-w-0 text-[13px] font-black text-white/85">
                  {box.label}{' '}
                  <span dir="ltr" className="text-white/45">
                    {box.pctLabel}
                  </span>
                </p>
                <p dir="ltr" className="text-[13px] font-black text-white">
                  {box.main}
                </p>
              </div>
              <div className="mt-1.5 h-2.5 rounded-full bg-white/[0.07] overflow-hidden flex">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${box.barPct}%`, background: box.barColor }}
                />
              </div>
              <p className="mt-1 text-[11px] font-bold text-white/45">{box.sub}</p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setChallengeOpen((v) => !v)}
          aria-expanded={challengeOpen}
          className="mt-3.5 flex items-center gap-1.5 rounded-full bg-[#161B26] border border-white/[0.1] px-3.5 py-2 text-xs font-black text-white/75 hover:text-white"
        >
          <BarChart3 className="w-4 h-4" aria-hidden="true" />
          {t('نمودار و جزئیات', 'Chart and details')}
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${challengeOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        {challengeOpen && (
          <div className="mt-3 space-y-3">
            {equityChart(90)}
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs font-bold text-white/60">
              {[
                [t('موجودی شروع', 'Starting balance'), money(challenge.initialBalance, false)],
                [t('موجودی فعلی', 'Current balance'), money(currentBalance, false)],
                ...(targetBalance !== null
                  ? [[t('موجودی هدف', 'Target balance'), money(targetBalance, false)] as [string, string]]
                  : []),
                ...(floorBalance !== null
                  ? [[t('کمترین موجودی مجاز', 'Lowest allowed balance'), money(floorBalance, false)] as [string, string]]
                  : []),
                ...(dailyFloor !== null
                  ? [[t('کمترین موجودی مجاز امروز', "Today's lowest allowed"), money(dailyFloor, false)] as [string, string]]
                  : []),
                ...(totalWithdrawn > 0
                  ? [
                      [
                        t('مجموع برداشت', 'Total withdrawn'),
                        money(-totalWithdrawn)
                      ] as [string, string]
                    ]
                  : [])
              ].map(([label, value]) => (
                <p key={label} className="flex items-baseline gap-2">
                  <span className="flex-1">{label}</span>
                  <span dir="ltr" className="font-black text-white/85">
                    {value}
                  </span>
                </p>
              ))}
            </div>
          </div>
        )}
      </Section>
      )}

      {/* Equity curve */}
      <Section
        title={t('منحنی رشد', 'Equity curve')}
        icon={TrendingUp}
        extra={
          <span dir="ltr" className={`text-base font-black ${pnlCls(all.net)}`}>
            {money(currentBalance, false)}
          </span>
        }
      >
        {pnlRows.length ? (
          <>
            {equityChart(110)}
            <div className="mt-1.5 flex text-[11px] font-bold text-white/40">
              <span className="flex-1">
                {t('شروع', 'Start')}:{' '}
                <span dir="ltr">{money(challenge.initialBalance, false)}</span>
              </span>
              <span>
                {t('پایان', 'End')}:{' '}
                <span dir="ltr">{money(currentBalance, false)}</span>
              </span>
            </div>
          </>
        ) : (
          <EmptyLine
            text={t(
              'با ثبت سود/ضرر معامله‌ها منحنی رشد ساخته می‌شود.',
              'Record trade profit/loss to build the equity curve.'
            )}
          />
        )}
      </Section>

      {/* Daily P/L calendar */}
      <Section
        title={t('سود/زیان روزانه', 'Daily profit/loss')}
        icon={CalendarDays}
        extra={<span className="text-xs font-bold text-white/45">{t('این ماه', 'This month')}</span>}
      >
        {(() => {
          const monthStart = calCursor;
          const startParts = jalaliPartsOfKey(monthStart);
          let daysInMonth = 0;
          while (daysInMonth < 31) {
            const parts = jalaliPartsOfKey(addDaysKey(monthStart, daysInMonth));
            if (parts.year !== startParts.year || parts.month !== startParts.month)
              break;
            daysInMonth += 1;
          }
          const monthEnd = addDaysKey(monthStart, daysInMonth - 1);
          const offset = weekdayIndexSatFirst(monthStart);
          const dayPnl = new Map<string, number>();
          const dayCount = new Map<string, number>();
          for (const row of entries) {
            if (row.date < monthStart || row.date > monthEnd) continue;
            dayCount.set(row.date, (dayCount.get(row.date) || 0) + 1);
            if (typeof row.pnl === 'number')
              dayPnl.set(row.date, (dayPnl.get(row.date) || 0) + row.pnl);
          }
          const maxAbs = Math.max(1, ...[...dayPnl.values()].map((v) => Math.abs(v)));
          const monthNames = isEn ? JALALI_MONTHS_EN : JALALI_MONTHS_FA;
          const monthName = `${monthNames[startParts.month - 1] || ''} ${count(startParts.year)}`;
          const move = (delta: number) =>
            setCalCursor((prev) => {
              if (delta > 0) {
                const parts = jalaliPartsOfKey(prev);
                let length = 0;
                while (length < 31) {
                  const next = jalaliPartsOfKey(addDaysKey(prev, length));
                  if (next.year !== parts.year || next.month !== parts.month)
                    break;
                  length += 1;
                }
                return addDaysKey(prev, length);
              }
              const before = addDaysKey(prev, -1);
              return addDaysKey(before, -(jalaliPartsOfKey(before).day - 1));
            });
          const isCurrentMonth =
            startParts.year === todayJalali.year &&
            startParts.month === todayJalali.month;
          return (
            <>
              <div className="flex items-center gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => move(-1)}
                  aria-label={t('ماه قبل', 'Previous month')}
                  className="w-8 h-8 rounded-lg bg-[#161B26] border border-white/[0.1] flex items-center justify-center text-white/70"
                >
                  <ChevronRight className={`w-4 h-4 ${isEn ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                <p className="flex-1 text-center text-sm font-black text-white">{monthName}</p>
                {!isCurrentMonth && (
                  <button
                    type="button"
                    onClick={() => {
                      const key = todayKey();
                      setCalCursor(
                        addDaysKey(key, -(jalaliPartsOfKey(key).day - 1))
                      );
                    }}
                    className="rounded-full bg-[#1D4ED8]/25 border border-[#3B82F6]/40 px-3 py-1 text-[11px] font-black text-[#93C5FD]"
                  >
                    {t('امروز', 'Today')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => move(1)}
                  aria-label={t('ماه بعد', 'Next month')}
                  className="w-8 h-8 rounded-lg bg-[#161B26] border border-white/[0.1] flex items-center justify-center text-white/70"
                >
                  <ChevronLeft className={`w-4 h-4 ${isEn ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
              </div>
              <div
                className="grid grid-cols-7 gap-1.5 mb-1.5"
                dir={isEn ? 'ltr' : 'rtl'}
                aria-hidden="true"
              >
                {(isEn ? WEEKDAY_EN : WEEKDAY_FA).map((label) => (
                  <span key={label} className="text-center text-[11px] font-black text-white/40">
                    {label}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5" dir={isEn ? 'ltr' : 'rtl'}>
                {Array.from({ length: offset }, (_, i) => (
                  <span key={`blank-${i}`} />
                ))}
                {Array.from({ length: daysInMonth }, (_, i) => {
                  const day = i + 1;
                  const key = addDaysKey(monthStart, i);
                  const pnl = dayPnl.get(key);
                  const traded = dayCount.has(key);
                  const intensity =
                    pnl === undefined ? 0 : 0.25 + 0.55 * (Math.abs(pnl) / maxAbs);
                  return (
                    <div
                      key={key}
                      className={`rounded-xl border px-0.5 py-1.5 text-center min-h-[52px] flex flex-col items-center justify-center ${
                        key === today
                          ? 'border-[#3B82F6]'
                          : 'border-white/[0.07]'
                      }`}
                      style={{
                        background:
                          pnl === undefined || pnl === 0
                            ? 'rgba(255,255,255,0.03)'
                            : pnl > 0
                              ? `rgba(52,211,153,${intensity})`
                              : `rgba(248,113,113,${intensity})`
                      }}
                      aria-label={`${dateLabel(key)}${traded ? ` ${money(pnl || 0)}` : ''}`}
                    >
                      <span
                        className={`text-xs font-black ${traded ? 'text-white' : 'text-white/40'}`}
                      >
                        {count(day)}
                      </span>
                      {pnl !== undefined && (
                        <span dir="ltr" className="text-[10px] font-black text-white leading-tight">
                          {moneyCompact(pnl)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          );
        })()}
      </Section>

      {/* Weekday performance */}
      <Section
        title={t('عملکرد روزهای هفته', 'Weekday performance')}
        icon={BarChart3}
        extra={
          bestWeekday >= 0 ? (
            <span className="text-xs font-bold text-white/45">
              {t('بهترین روز', 'Best day')}:{' '}
              <span className="text-[#34D399] font-black">
                {isEn ? WEEKDAY_EN[bestWeekday] : WEEKDAY_FULL_FA[bestWeekday]}
              </span>
            </span>
          ) : undefined
        }
      >
        {(() => {
          const maxAbs = Math.max(
            1,
            ...TRADING_WEEKDAYS.map((i) => Math.abs(weekdayPnl.values[i] || 0))
          );
          return (
            <div className="grid grid-cols-5 gap-2" dir={isEn ? 'ltr' : 'rtl'}>
              {TRADING_WEEKDAYS.map((i) => {
                const value = weekdayPnl.values[i] || 0;
                return (
                <div key={i} className="flex flex-col items-center">
                  <div className="relative h-28 w-full flex flex-col items-center">
                    <div className="absolute top-1/2 inset-x-0 h-px bg-white/[0.14]" aria-hidden="true" />
                    {value !== 0 && (
                      <div
                        className={`absolute w-[70%] max-w-9 rounded-md ${
                          i === bestWeekday && value > 0
                            ? 'outline outline-1 outline-dashed outline-[#34D399]/70 outline-offset-2'
                            : ''
                        }`}
                        style={{
                          height: `${Math.max(6, (Math.abs(value) / maxAbs) * 52)}%`,
                          ...(value > 0
                            ? { bottom: '50%', background: GREEN }
                            : { top: '50%', background: RED })
                        }}
                        aria-hidden="true"
                      />
                    )}
                    {value === 0 && (
                      <div
                        className="absolute top-1/2 -translate-y-1/2 w-[70%] max-w-9 h-[3px] rounded bg-white/25"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <span className="mt-1.5 text-xs font-black text-white/70">
                    {isEn ? WEEKDAY_EN[i] : WEEKDAY_FA[i]}
                  </span>
                  <span dir="ltr" className={`text-[11px] font-black ${pnlCls(value)}`}>
                    {weekdayPnl.counts[i] ? moneyCompact(value) : '—'}
                  </span>
                </div>
                );
              })}
            </div>
          );
        })()}
      </Section>

      {/* Setup performance: tap the title, the dashboard button or a
          setup row to open the full setups dashboard. */}
      <Section
        title={t('عملکرد ستاپ‌ها', 'Setup performance')}
        icon={Layers}
        onTitleClick={() => openSetupsDashboard(null)}
        extra={
          <button
            type="button"
            onClick={() => openSetupsDashboard(null)}
            aria-label={t('داشبورد', 'Dashboard')}
            className="flex items-center gap-1 rounded-full bg-[#1D4ED8]/25 border border-[#3B82F6]/40 px-3 py-1.5 text-[11px] font-black text-[#93C5FD] hover:text-white transition shrink-0"
          >
            {t('داشبورد', 'Dashboard')}
            {isEn ? (
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        }
      >
        {setupGroups.length ? (
          BreakdownRows({
            groups: setupGroups,
            onSelect: (name) => openSetupsDashboard(name)
          })
        ) : (
          <EmptyLine text={t('هنوز معامله‌ای ثبت نشده است.', 'No trades recorded yet.')} />
        )}
      </Section>

      {/* Deeper analysis */}
      <Section title={t('تحلیل بیشتر', 'Deeper analysis')} icon={Activity}>
        {entries.length ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              {[
                {
                  label: t('بهترین معامله', 'Best trade'),
                  value:
                    best && best.pnl !== undefined
                      ? `${best.symbol.toUpperCase()} ${money(best.pnl)}`
                      : '—',
                  cls: 'text-[#34D399]'
                },
                {
                  label: t('بدترین معامله', 'Worst trade'),
                  value:
                    worst && worst.pnl !== undefined
                      ? `${worst.symbol.toUpperCase()} ${money(worst.pnl)}`
                      : '—',
                  cls: 'text-[#F87171]'
                }
              ].map((row) => (
                <div key={row.label}>
                  <p className="text-[11px] font-black text-white/50">{row.label}</p>
                  <p dir="ltr" className={`mt-0.5 text-[15px] font-black text-start break-words ${row.cls}`}>
                    {row.value}
                  </p>
                </div>
              ))}
            </div>

            {sessionGroups.length > 0 && (
              <div>
                <p className="text-xs font-black text-white/60 mb-2.5">
                  {t('عملکرد بر اساس سشن', 'Performance by session')}
                </p>
                {BreakdownRows({ groups: sessionGroups })}
              </div>
            )}

            <div>
              <p className="text-xs font-black text-white/60 mb-2.5">
                {t('عملکرد بر اساس نماد', 'Performance by symbol')}
              </p>
              {BreakdownRows({ groups: symbolGroups.slice(0, 8) })}
            </div>
          </div>
        ) : (
          <EmptyLine text={t('هنوز معامله‌ای ثبت نشده است.', 'No trades recorded yet.')} />
        )}
      </Section>

      {/* Recent trades */}
      <Section
        title={t('معاملات اخیر', 'Recent trades')}
        icon={Layers}
        extra={
          entries.length ? (
            <span className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab('trades')}
                className="text-xs font-black text-[#93C5FD] hover:text-white"
              >
                {t('مشاهده همه', 'View all')}
              </button>
            </span>
          ) : undefined
        }
      >
        {sortedDesc.length ? (
          <div className="space-y-2">
            {sortedDesc.slice(0, 5).map((entry) => (
              RecentRow({ entry })
            ))}
          </div>
        ) : (
          <EmptyLine
            text={t(
              'با + اولین معامله‌ات را ثبت کن تا آمار ژورنال ساخته شود.',
              'Tap + to record your first trade and build the journal stats.'
            )}
          />
        )}
      </Section>
    </div>
  );

  // -------------------------------------------------------------- trades tab
  // Compact trade box: date, symbol and amount only. The session /
  // setup line under the symbol, the checklist and mood chips, the
  // سود / ضرر chip, the tag chips (خبر and the like) and the note text
  // are gone — the coloured edge (green/red) says which it is, and
  // tapping the box shows everything (note and photo included) in
  // boxed sections.
  const TradeCard = ({ entry }: { entry: TradeJournalEntry }) => {
    const meta = statusMeta[entry.status];
    const confirming = confirmDeleteId === entry.id;
    return (
      <article
        key={entry.id}
        role="button"
        tabIndex={0}
        onClick={() => setDetailTradeId(entry.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setDetailTradeId(entry.id);
          }
        }}
        className="relative rounded-[22px] bg-[#0E1118] border border-white/[0.09] px-4 py-3 overflow-hidden cursor-pointer hover:border-[#3B82F6]/50 transition"
        aria-label={t(
          `مشاهده اطلاعات معامله ${entry.symbol}`,
          `View trade details ${entry.symbol}`
        )}
      >
        <span
          className="absolute inset-y-0 start-0 w-1.5"
          style={{
            background:
              entry.pnl === undefined
                ? BLUE
                : entry.pnl < 0
                  ? RED
                  : entry.pnl > 0
                    ? GREEN
                    : 'rgba(255,255,255,0.35)'
          }}
          aria-hidden="true"
        />
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold text-white/45">
            {dateLabel(entry.date)}
            {entry.time ? `، ${timeLabel(entry.time)}` : ''}
          </span>
          {(entry.status === 'open' || entry.status === 'breakeven') && (
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-black ${meta.cls}`}
            >
              {t(meta.fa, meta.en)}
            </span>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openEdit(entry);
            }}
            aria-label={t(`ویرایش معامله ${entry.symbol}`, `Edit trade ${entry.symbol}`)}
            className="w-8 h-8 rounded-xl bg-[#161B26] border border-white/[0.1] flex items-center justify-center text-white/60 hover:text-white"
          >
            <Pencil className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (confirming) deleteEntry(entry.id);
              else setConfirmDeleteId(entry.id);
            }}
            aria-label={t(`حذف معامله ${entry.symbol}`, `Delete trade ${entry.symbol}`)}
            className={`h-8 rounded-xl border flex items-center justify-center gap-1.5 px-2 text-xs font-black ${
              confirming
                ? 'bg-red-500/25 border-red-400/60 text-red-200'
                : 'bg-[#161B26] border-white/[0.1] text-red-300/80 hover:text-red-300'
            }`}
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            {confirming && t('حذف شود؟', 'Delete?')}
          </button>
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <SymbolFlags symbol={entry.symbol} />
          <span dir="ltr" className="text-base font-black text-white break-words">
            {entry.symbol.toUpperCase()}
          </span>
          <BuySellChip direction={entry.direction} />
          <span className="flex-1" />
          <span
            dir="ltr"
            className={`text-base font-black ${
              entry.pnl === undefined ? 'text-white/40' : pnlCls(entry.pnl)
            }`}
          >
            {entry.pnl === undefined ? '—' : money(entry.pnl)}
          </span>
        </div>
      </article>
    );
  };

  const tradesTab = (
    <div className="space-y-3.5">
      <div className="relative">
        <Search
          className="w-4 h-4 text-white/40 absolute top-1/2 -translate-y-1/2 start-4 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('جستجو در نماد، ستاپ، نتیجه، تگ…', 'Search symbol, setup, result, tag…')}
          aria-label={t('جستجو در معامله‌ها', 'Search trades')}
          className={`w-full rounded-2xl ps-11 pe-4 py-3.5 text-sm ${inputCls}`}
        />
      </div>

      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label={t('فیلتر معامله‌ها', 'Filter trades')}
      >
        {(
          [
            { id: 'all', fa: 'همه', en: 'All' },
            { id: 'win', fa: 'برد', en: 'Win' },
            { id: 'loss', fa: 'باخت', en: 'Loss' },
            { id: 'breakeven', fa: 'سر‌به‌سر', en: 'Breakeven' }
          ] as const
        ).map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={filter === option.id}
            onClick={() => setFilter(option.id)}
            className={`px-3.5 py-2 rounded-full text-xs font-black border transition ${
              filter === option.id
                ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                : 'bg-[#161B26] border-white/[0.1] text-white/65 hover:text-white'
            }`}
          >
            {t(option.fa, option.en)}
          </button>
        ))}
      </div>

      {entries.length === 0 ? (
        <div className={`rounded-[22px] p-6 text-center space-y-2 ${card}`}>
          <p className="text-sm font-black text-white">
            {t('هنوز معامله‌ای ثبت نشده است.', 'No trades recorded yet.')}
          </p>
          <p className="text-xs font-bold text-white/45">
            {t(
              'با + اولین معامله‌ات را ثبت کن تا آمار ژورنال ساخته شود.',
              'Tap + to record your first trade and build the journal stats.'
            )}
          </p>
        </div>
      ) : visible.length === 0 ? (
        <div className={`rounded-[22px] p-5 text-center text-xs font-bold text-white/45 ${card}`}>
          {t('معامله‌ای با این جستجو پیدا نشد.', 'No trade matches this search.')}
        </div>
      ) : (
        <>
          {weekGroups.map(([start, rows]) => {
            const groupStatsWeek = statsOf(rows);
            const collapsed = collapsedWeeks.has(start);
            const week = jalaliWeekInfo(start);
            const monthNames = isEn ? JALALI_MONTHS_EN : JALALI_MONTHS_FA;
            const weekTitle = isEn
              ? `Week ${week.ordinal} of ${monthNames[week.month - 1] || ''}`
              : `هفته ${WEEK_ORDINAL_FA[week.ordinal - 1] || ''} ${monthNames[week.month - 1] || ''}`;
            const rangeLabel =
              week.start.month === week.end.month &&
              week.start.year === week.end.year
                ? `${count(week.start.day)} ${t('تا', 'to')} ${count(week.end.day)} ${monthNames[week.end.month - 1] || ''} ${count(week.end.year)}`
                : `${count(week.start.day)} ${monthNames[week.start.month - 1] || ''}${week.start.year !== week.end.year ? ` ${count(week.start.year)}` : ''} ${t('تا', 'to')} ${count(week.end.day)} ${monthNames[week.end.month - 1] || ''} ${count(week.end.year)}`;
            const isCurrentWeek = start === thisWeekStart;
            return (
              <section
                key={start}
                className="space-y-2.5"
                aria-label={`${weekTitle} • ${rangeLabel}`}
              >
                <button
                  type="button"
                  aria-expanded={!collapsed}
                  aria-label={`${weekTitle} • ${rangeLabel}`}
                  onClick={() =>
                    setCollapsedWeeks((prev) => {
                      const next = new Set(prev);
                      if (next.has(start)) next.delete(start);
                      else next.add(start);
                      return next;
                    })
                  }
                  className={`w-full rounded-[20px] px-3.5 py-3 text-start ${card}`}
                >
                  <span className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-xl bg-[#1D4ED8]/25 border border-[#3B82F6]/40 flex items-center justify-center shrink-0">
                      <CalendarDays className="w-[18px] h-[18px] text-[#93C5FD]" aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="whitespace-nowrap text-[15px] font-black leading-tight text-white">
                        {weekTitle}
                      </span>
                      {isCurrentWeek && (
                        <span className="shrink-0 whitespace-nowrap rounded-full bg-[#1D4ED8] px-2 py-0.5 text-[10px] font-black leading-tight text-white">
                          {t('این هفته', 'This week')}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-white/50 transition-transform ${collapsed ? '-rotate-90' : ''}`}
                      aria-hidden="true"
                    />
                  </span>
                  <span className="mt-2 flex items-center justify-between gap-3 ps-[46px]">
                    <span className="min-w-0 text-[11px] font-bold leading-snug text-white/45">
                      {rangeLabel}
                      {' • '}
                      {t(
                        `${count(rows.length)} معامله • نرخ برد ${pct(groupStatsWeek.winRate)}`,
                        `${count(rows.length)} ${rows.length === 1 ? 'trade' : 'trades'} • Win rate ${pct(groupStatsWeek.winRate)}`
                      )}
                    </span>
                    <span
                      dir="ltr"
                      className={`shrink-0 whitespace-nowrap text-[15px] font-black leading-tight ${pnlCls(groupStatsWeek.net)}`}
                    >
                      {money(groupStatsWeek.net)}
                    </span>
                  </span>
                </button>
                {!collapsed &&
                  rows.map((entry) => TradeCard({ entry }))}
              </section>
            );
          })}
        </>
      )}
    </div>
  );

  // ------------------------------------------------------ setups dashboard
  // Full dashboard for the setups, opened from «عملکرد ستاپ‌ها»: a
  // comparison of every setup plus a detailed page per setup, all
  // computed from the active account's trades.
  const setupsDashboard = (() => {
    const noSetupName = t('بدون ستاپ', 'No setup');
    const setupNamesOf = (x: TradeJournalEntry) =>
      setupsOf(x).length ? setupsOf(x) : [noSetupName];
    const groupByName = new Map(setupGroups.map((g) => [g.name, g.stats]));
    const setupNames = [
      ...setupGroups.map((g) => g.name),
      ...journalSettings.setups.filter((s) => !groupByName.has(s))
    ];
    const allSetupStats = setupNames.map((name) => ({
      name,
      stats: groupByName.get(name) ?? statsOf([])
    }));
    const effectiveSelected =
      selectedSetup && setupNames.includes(selectedSetup)
        ? selectedSetup
        : null;
    const selectSetup = (name: string | null) => {
      setSelectedSetup(name);
      document
        .getElementById('setups-dashboard-top')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const tradedSetups = allSetupStats.filter((g) => g.stats.count > 0);
    const profitableSetups = tradedSetups.filter((g) => g.stats.net > 0);
    const bestSetup = profitableSetups.length
      ? profitableSetups.reduce((a, b) => (b.stats.net > a.stats.net ? b : a))
      : null;
    const losingSetups = tradedSetups.filter((g) => g.stats.net < 0);
    const worstSetup = losingSetups.length
      ? losingSetups.reduce((a, b) => (b.stats.net < a.stats.net ? b : a))
      : null;
    const tradesWithSetup = entries.filter(
      (x) => setupsOf(x).length > 0
    ).length;

    const detailRows = effectiveSelected
      ? sortedDesc.filter((x) => setupNamesOf(x).includes(effectiveSelected))
      : [];
    const detailStats = statsOf(detailRows);
    const detailChrono = [...detailRows].reverse();
    const detailCurve: number[] = [0];
    {
      let running = 0;
      for (const row of detailChrono) {
        if (typeof row.pnl === 'number') {
          running += row.pnl;
          detailCurve.push(running);
        }
      }
    }
    const detailBest = detailRows
      .filter((x) => typeof x.pnl === 'number' && (x.pnl || 0) > 0)
      .reduce<TradeJournalEntry | null>(
        (acc, x) => (!acc || (x.pnl || 0) > (acc.pnl || 0) ? x : acc),
        null
      );
    const detailWorst = detailRows
      .filter((x) => typeof x.pnl === 'number' && (x.pnl || 0) < 0)
      .reduce<TradeJournalEntry | null>(
        (acc, x) => (!acc || (x.pnl || 0) < (acc.pnl || 0) ? x : acc),
        null
      );
    const detailSessions = groupStats(
      detailRows.filter((x) => x.session),
      (x) => (isEn ? SESSION_EN[x.session || ''] || x.session || '' : x.session || '')
    );
    const detailSymbols = groupStats(detailRows, (x) =>
      x.symbol.toUpperCase()
    );
    const detailWeekday = TRADING_WEEKDAYS.map((i) => {
      const rows = detailRows.filter(
        (x) => weekdayIndexSatFirst(x.date) === i
      );
      return {
        index: i,
        count: rows.length,
        net: rows.reduce((s, x) => s + (x.pnl || 0), 0)
      };
    });
    const detailMonths = (() => {
      const map = new Map<
        string,
        { sort: number; label: string; net: number; count: number }
      >();
      for (const row of detailRows) {
        const parts = jalaliPartsOfKey(row.date);
        const key = `${parts.year}-${parts.month}`;
        const monthNames = isEn ? JALALI_MONTHS_EN : JALALI_MONTHS_FA;
        const existing = map.get(key);
        if (existing) {
          existing.net += row.pnl || 0;
          existing.count += 1;
        } else {
          map.set(key, {
            sort: parts.year * 12 + parts.month,
            label: `${monthNames[parts.month - 1] || ''} ${count(parts.year)}`,
            net: row.pnl || 0,
            count: 1
          });
        }
      }
      return [...map.values()].sort((a, b) => a.sort - b.sort).slice(-6);
    })();
    const detailChecklist = effectiveSelected
      ? journalSettings.setupChecklists[effectiveSelected] || []
      : [];
    const curveChart = (points: number[], height: number) => {
      const w = 320;
      const min = Math.min(...points, 0);
      const max = Math.max(...points, 0);
      const span = max - min || 1;
      const pad = span * 0.12;
      const lo = min - pad;
      const hi = max + pad;
      const coords = points.map((value, i) => {
        const frac = points.length > 1 ? i / (points.length - 1) : 0.5;
        const x = (isEn ? frac : 1 - frac) * w;
        const y = height - ((value - lo) / (hi - lo)) * height;
        return [x, y] as const;
      });
      const line = coords
        .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
        .join(' ');
      const rising = (points[points.length - 1] || 0) >= 0;
      const stroke = rising ? GREEN : RED;
      const zeroY = height - ((0 - lo) / (hi - lo)) * height;
      return (
        <svg
          viewBox={`0 0 ${w} ${height}`}
          className="w-full"
          style={{ height }}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line
            x1="0"
            x2={w}
            y1={zeroY}
            y2={zeroY}
            stroke="rgba(255,255,255,0.18)"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          <polyline
            points={line}
            fill="none"
            stroke={stroke}
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          {coords[0] && (
            <circle cx={coords[0][0]} cy={coords[0][1]} r="3.5" fill="#fff" />
          )}
          {coords[coords.length - 1] && (
            <circle
              cx={coords[coords.length - 1]?.[0]}
              cy={coords[coords.length - 1]?.[1]}
              r="3.5"
              fill={stroke}
            />
          )}
        </svg>
      );
    };

    return (
      <div id="setups-dashboard-top" className="space-y-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              effectiveSelected ? selectSetup(null) : setSetupsView(false)
            }
            aria-label={
              effectiveSelected
                ? t('همه ستاپ‌ها', 'All setups')
                : t('بازگشت به داشبورد', 'Back to dashboard')
            }
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#11151F] border border-white/[0.09] text-sm font-bold text-white/85 hover:text-white shrink-0"
          >
            <ChevronRight
              className={`w-4 h-4 ${isEn ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
            <span>
              {effectiveSelected
                ? t('همه ستاپ‌ها', 'All setups')
                : t('داشبورد', 'Dashboard')}
            </span>
          </button>
          <div className="flex-1 min-w-0">
            <h3 className="text-base font-black text-white break-words">
              {t('داشبورد', 'Dashboard')}
            </h3>
            <p className="text-[11px] font-bold text-white/45">
              <span dir="auto">{activeAccount.name}</span>
              {' • '}
              {t('کل دوره', 'All time')}
            </p>
          </div>
        </div>

        {/* Setups in one table: tap a row to select that setup. */}
        {setupNames.length > 0 && (
          <div
            className={`rounded-[22px] overflow-hidden ${card}`}
            role="group"
            aria-label={t('انتخاب ستاپ', 'Choose setup')}
          >
            <div className="grid grid-cols-[1fr_52px_58px_88px] items-center gap-2 px-3.5 py-2.5 text-[11px] font-black text-white/45">
              <span>{t('ستاپ', 'Setup')}</span>
              <span className="text-center">{t('معامله', 'Trades')}</span>
              <span className="text-center">{t('نرخ برد', 'Win rate')}</span>
              <span className="text-end">{t('سود/ضرر', 'Profit/loss')}</span>
            </div>
            {[
              {
                name: null as string | null,
                label: t('همه ستاپ‌ها', 'All setups'),
                stats: all
              },
              ...allSetupStats.map((g) => ({
                name: g.name as string | null,
                label: g.name,
                stats: g.stats
              }))
            ].map((row) => {
              const selected = effectiveSelected === row.name;
              return (
                <button
                  key={row.name ?? '__all__'}
                  type="button"
                  aria-pressed={selected}
                  aria-label={
                    row.name
                      ? t(
                          `انتخاب ستاپ ${row.name}`,
                          `Select setup ${row.name}`
                        )
                      : t('همه ستاپ‌ها', 'All setups')
                  }
                  onClick={() => selectSetup(row.name)}
                  className={`w-full grid grid-cols-[1fr_52px_58px_88px] items-center gap-2 px-3.5 py-3 border-t border-white/[0.07] text-start transition ${
                    selected
                      ? 'bg-[#1D4ED8]/20'
                      : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                          : 'bg-[#161B26] border-white/[0.15] text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <span
                      dir="auto"
                      className={`min-w-0 text-sm font-black break-words ${
                        selected ? 'text-white' : 'text-white/80'
                      }`}
                    >
                      {row.label}
                    </span>
                  </span>
                  <span
                    dir="ltr"
                    className="text-center text-sm font-black text-white/85"
                  >
                    {count(row.stats.count)}
                  </span>
                  <span
                    dir="ltr"
                    className="text-center text-sm font-black text-white/85"
                  >
                    {pct(row.stats.winRate)}
                  </span>
                  <span
                    dir="ltr"
                    className={`text-end text-sm font-black ${pnlCls(row.stats.net)}`}
                  >
                    {money(row.stats.net)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {setupNames.length === 0 ? (
          <div className={`rounded-[22px] p-6 text-center space-y-2 ${card}`}>
            <p className="text-sm font-black text-white">
              {t('هنوز ستاپی ثبت نشده است.', 'No setups yet.')}
            </p>
            <p className="text-xs font-bold text-white/45">
              {t(
                'از تنظیمات ژورنال ستاپ اضافه کن یا هنگام ثبت معامله ستاپش را بنویس.',
                'Add a setup in the journal settings, or write it when recording a trade.'
              )}
            </p>
          </div>
        ) : !effectiveSelected ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              {statCard(
                t('تعداد ستاپ‌ها', 'Setups'),
                count(setupNames.length),
                t(
                  `${count(tradedSetups.length)} ستاپ معامله دارد`,
                  `${count(tradedSetups.length)} with trades`
                ),
                Layers
              )}
              {statCard(
                t('معاملات دارای ستاپ', 'Trades with a setup'),
                count(tradesWithSetup),
                t(
                  `از ${count(entries.length)} معامله`,
                  `of ${count(entries.length)} trades`
                ),
                Activity
              )}
              {statCard(
                t('بهترین ستاپ', 'Best setup'),
                bestSetup ? (
                  <span dir="auto" className="text-[15px]">
                    {bestSetup.name}
                  </span>
                ) : (
                  '—'
                ),
                bestSetup ? (
                  <span dir="ltr" className={pnlCls(bestSetup.stats.net)}>
                    {money(bestSetup.stats.net)}
                  </span>
                ) : undefined,
                TrendingUp
              )}
              {statCard(
                t('ضعیف‌ترین ستاپ', 'Weakest setup'),
                worstSetup ? (
                  <span dir="auto" className="text-[15px]">
                    {worstSetup.name}
                  </span>
                ) : (
                  '—'
                ),
                worstSetup ? (
                  <span dir="ltr" className={pnlCls(worstSetup.stats.net)}>
                    {money(worstSetup.stats.net)}
                  </span>
                ) : undefined,
                BarChart3
              )}
            </div>

            <Section
              title={t('مقایسه ستاپ‌ها', 'Setup comparison')}
              icon={BarChart3}
            >
              {BreakdownRows({
                groups: allSetupStats,
                onSelect: (name) => selectSetup(name)
              })}
            </Section>

          </>
        ) : (
          <>
            {/* The selected setup's name and dollar report, in one
                big box below the setups table. */}
            <div
              className={`rounded-[26px] p-5 ${cardStrong}`}
              aria-label={t(
                `گزارش ستاپ ${effectiveSelected}`,
                `Setup report ${effectiveSelected}`
              )}
            >
              <p className="text-[11px] font-black text-white/50">
                {t('ستاپ انتخاب‌شده', 'Selected setup')}
              </p>
              <div className="mt-1.5 flex flex-wrap items-end gap-x-4 gap-y-1">
                <h4
                  dir="auto"
                  className="flex-1 min-w-0 text-[26px] leading-tight font-black text-white break-words"
                >
                  {effectiveSelected}
                </h4>
                <span
                  dir="ltr"
                  className={`text-[34px] leading-none font-black ${pnlCls(detailStats.net)}`}
                >
                  {money(detailStats.net)}
                </span>
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2 text-center">
                {[
                  {
                    label: t('معامله', 'Trades'),
                    value: count(detailStats.count),
                    cls: 'text-white'
                  },
                  {
                    label: t('برد', 'Wins'),
                    value: count(detailStats.wins),
                    cls: 'text-[#34D399]'
                  },
                  {
                    label: t('باخت', 'Losses'),
                    value: count(detailStats.losses),
                    cls: 'text-[#F87171]'
                  },
                  {
                    label: t('نرخ برد', 'Win rate'),
                    value: pct(detailStats.winRate, 1),
                    cls: 'text-white'
                  }
                ].map((row) => (
                  <div
                    key={row.label}
                    className="rounded-2xl bg-[#161B26] border border-white/[0.08] px-1 py-2.5"
                  >
                    <span
                      dir="ltr"
                      className={`block text-base font-black ${row.cls}`}
                    >
                      {row.value}
                    </span>
                    <span className="mt-0.5 block text-[10px] font-bold text-white/45">
                      {row.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {detailRows.length === 0 ? (
              <div className={`rounded-[22px] p-6 text-center ${card}`}>
                <p className="text-sm font-black text-white">
                  {t(
                    'هنوز معامله‌ای با این ستاپ ثبت نشده است.',
                    'No trades with this setup yet.'
                  )}
                </p>
              </div>
            ) : (
              <>
                <Section
                  title={t('منحنی سود ستاپ', 'Setup profit curve')}
                  icon={TrendingUp}
                  extra={
                    <span
                      dir="ltr"
                      className={`text-base font-black ${pnlCls(detailStats.net)}`}
                    >
                      {money(detailStats.net)}
                    </span>
                  }
                >
                  {curveChart(detailCurve, 110)}
                  <div className="mt-1.5 flex text-[11px] font-bold text-white/40">
                    <span className="flex-1">
                      {t('شروع', 'Start')}: <span dir="ltr">{money(0, false)}</span>
                    </span>
                    <span>
                      {t('پایان', 'End')}:{' '}
                      <span dir="ltr" className={pnlCls(detailStats.net)}>
                        {money(detailStats.net)}
                      </span>
                    </span>
                  </div>
                </Section>

                <div className="grid grid-cols-2 gap-3">
                  {statCard(
                    t('بهترین معامله ستاپ', 'Best setup trade'),
                    detailBest && detailBest.pnl !== undefined ? (
                      <span dir="ltr" className="text-[#34D399]">
                        {money(detailBest.pnl)}
                      </span>
                    ) : (
                      '—'
                    ),
                    detailBest
                      ? `${detailBest.symbol.toUpperCase()} • ${dateLabel(detailBest.date)}`
                      : undefined,
                    TrendingUp
                  )}
                  {statCard(
                    t('بدترین معامله ستاپ', 'Worst setup trade'),
                    detailWorst && detailWorst.pnl !== undefined ? (
                      <span dir="ltr" className="text-[#F87171]">
                        {money(detailWorst.pnl)}
                      </span>
                    ) : (
                      '—'
                    ),
                    detailWorst
                      ? `${detailWorst.symbol.toUpperCase()} • ${dateLabel(detailWorst.date)}`
                      : undefined,
                    BarChart3
                  )}
                </div>

                {detailMonths.length > 0 && (
                  <Section
                    title={t('عملکرد ماهانه ستاپ', 'Setup monthly performance')}
                    icon={CalendarDays}
                  >
                    <div className="space-y-3">
                      {detailMonths.map((month) => {
                        const maxAbs = Math.max(
                          1,
                          ...detailMonths.map((m) => Math.abs(m.net))
                        );
                        return (
                          <div key={month.label}>
                            <div className="flex items-baseline gap-2">
                              <span className="flex-1 text-sm font-black text-white">
                                {month.label}
                              </span>
                              <span className="text-[11px] font-bold text-white/45">
                                {t(
                                  `${count(month.count)} معامله`,
                                  `${count(month.count)} trades`
                                )}
                              </span>
                              <span
                                dir="ltr"
                                className={`text-sm font-black ${pnlCls(month.net)}`}
                              >
                                {money(month.net)}
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 rounded-full bg-white/[0.07] overflow-hidden flex">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max(3, (Math.abs(month.net) / maxAbs) * 100)}%`,
                                  background: month.net < 0 ? RED : GREEN
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Section>
                )}

                <Section
                  title={t('روزهای هفته ستاپ', 'Setup weekdays')}
                  icon={BarChart3}
                >
                  <div className="grid grid-cols-5 gap-2" dir={isEn ? 'ltr' : 'rtl'}>
                    {detailWeekday.map((day) => (
                      <div
                        key={day.index}
                        className="rounded-2xl bg-[#11151F] border border-white/[0.08] px-1 py-2.5 text-center"
                      >
                        <span className="block text-sm font-black text-white/70">
                          {isEn
                            ? WEEKDAY_EN[day.index]
                            : WEEKDAY_FA[day.index]}
                        </span>
                        <span
                          dir="ltr"
                          className={`mt-1 block text-[12px] font-black ${pnlCls(day.net)}`}
                        >
                          {day.count ? moneyCompact(day.net) : '—'}
                        </span>
                        <span className="mt-0.5 block text-[10px] font-bold text-white/40">
                          {t(
                            `${count(day.count)} معامله`,
                            `${count(day.count)} trades`
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </Section>

                {detailSessions.length > 0 && (
                  <Section
                    title={t('ستاپ بر اساس سشن', 'Setup by session')}
                    icon={Clock}
                  >
                    {BreakdownRows({ groups: detailSessions })}
                  </Section>
                )}

                {detailSymbols.length > 0 && (
                  <Section
                    title={t('ستاپ بر اساس نماد', 'Setup by symbol')}
                    icon={Layers}
                  >
                    {BreakdownRows({ groups: detailSymbols.slice(0, 8) })}
                  </Section>
                )}

                {detailChecklist.length > 0 && (
                  <Section
                    title={t('چک‌لیست ستاپ', 'Setup checklist')}
                    icon={ListChecks}
                  >
                    <ul className="space-y-1">
                      {detailChecklist.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center gap-2.5 px-1 py-1.5"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-white shrink-0"
                            aria-hidden="true"
                          />
                          <span className="flex-1 min-w-0 text-sm font-bold text-white/85 break-words">
                            {item.text}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}

                <Section
                  title={t('معاملات اخیر ستاپ', 'Recent setup trades')}
                  icon={Layers}
                  extra={
                    effectiveSelected !== noSetupName ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSearch(effectiveSelected);
                          setTab('trades');
                          setSetupsView(false);
                        }}
                        className="text-xs font-black text-[#93C5FD] hover:text-white shrink-0"
                      >
                        {t('مشاهده همه', 'View all')}
                      </button>
                    ) : undefined
                  }
                >
                  <div className="space-y-2">
                    {detailRows.slice(0, 5).map((entry) => RecentRow({ entry }))}
                  </div>
                </Section>
              </>
            )}
          </>
        )}
      </div>
    );
  })();

  // ------------------------------------------------------------------ form
  const fieldLabel = 'block text-xs font-black text-white/70 mb-1.5';
  const fieldInput = `w-full rounded-2xl px-4 py-3.5 text-sm ${inputCls}`;
  // Date/time fields: tighter padding and LTR digits so the native
  // control stays inside its half of the row on phones.
  const dateTimeInput = `w-full min-w-0 max-w-full box-border rounded-2xl px-2.5 py-3.5 text-[13px] ${inputCls}`;

  // One collapsible box of the trade form. Called directly (not as a
  // component) so the fields inside never remount while typing.
  const renderFormSection = ({
    id,
    title,
    icon: Icon,
    summary,
    children
  }: {
    id: keyof typeof formSections;
    title: string;
    icon: typeof Activity;
    summary?: string;
    children: React.ReactNode;
  }) => {
    const open = formSections[id];
    return (
      <section
        className="rounded-[22px] bg-[#11151F] border border-white/[0.09] overflow-hidden"
        aria-label={title}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-label={title}
          onClick={() =>
            setFormSections((prev) => ({ ...prev, [id]: !prev[id] }))
          }
          className="w-full flex items-center gap-2.5 px-4 py-3.5 text-start"
        >
          <span className="w-8 h-8 rounded-lg bg-[#1D4ED8]/25 border border-[#3B82F6]/40 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4 text-[#93C5FD]" aria-hidden="true" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-black text-white">
              {title}
            </span>
            {summary && (
              <span
                dir="auto"
                className="block text-[11px] font-bold text-white/45 break-words"
              >
                {summary}
              </span>
            )}
          </span>
          <ChevronDown
            className={`w-4 h-4 shrink-0 text-white/50 transition-transform ${
              open ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>
        {open && (
          <div className="px-4 pb-4 pt-1 space-y-4 border-t border-white/[0.06]">
            {children}
          </div>
        )}
      </section>
    );
  };

  // Gear beside the ثبت معامله title: تنظیمات ثبت معامله holds only
  // سوالات روانشناسی and the main checklists (چک‌لیست‌های مهم and
  // چک‌لیست). The setup checklist is managed in each setup's own
  // settings, and the form itself only ticks/answers these.
  const formSettings = journalSettings.formSettings;
  const savePsychologyQuestions = (questions: PsychologyQuestion[]) => {
    saveJournalSettings({
      ...journalSettings,
      psychologyQuestions: questions.slice(0, 50)
    });
  };
  const addPsychologyQuestion = () => {
    const text = newPsychologyQuestionText.trim().slice(0, 300);
    if (!text) {
      setForm((prev) => ({
        ...prev,
        error: t('متن سوال روانشناسی را بنویس.', 'Write the psychology question.')
      }));
      return;
    }
    savePsychologyQuestions([
      ...journalSettings.psychologyQuestions,
      {
        key: `psych-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        fa: text,
        en: text,
        goodWhen: true
      }
    ]);
    setNewPsychologyQuestionText('');
    setForm((prev) => ({ ...prev, error: '' }));
  };
  const deletePsychologyQuestion = (key: string) => {
    savePsychologyQuestions(
      journalSettings.psychologyQuestions.filter(
        (question) => question.key !== key
      )
    );
    setForm((prev) => {
      if (!(key in prev.psychAnswers)) return prev;
      const answers = { ...prev.psychAnswers };
      delete answers[key];
      return { ...prev, psychAnswers: answers };
    });
  };
  const renameChecklistTemplateItem = (
    group: 'important' | 'general',
    item: SetupChecklistItem,
    rawText: string
  ): boolean => {
    const text = rawText.trim().slice(0, 300);
    if (!text) return false;
    const template = checklistTemplateFor(group);
    if (
      template.some(
        (row) =>
          row.id !== item.id &&
          row.text.trim().toLowerCase() === text.toLowerCase()
      )
    ) {
      return false;
    }
    saveChecklistTemplate(
      group,
      undefined,
      template.map((row) => (row.id === item.id ? { ...row, text } : row))
    );
    setForm((prev) => ({
      ...prev,
      checklist: prev.checklist.map((row) =>
        row.group === group && row.id === item.id ? { ...row, text } : row
      )
    }));
    return true;
  };
  // One main-checklist editor of تنظیمات ثبت معامله. Called directly
  // (not as a component) so the inputs never remount while typing.
  const renderSettingsChecklistEditor = ({
    group,
    title,
    value,
    onChange,
    placeholder,
    ariaLabel
  }: {
    group: 'important' | 'general';
    title: string;
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    ariaLabel: string;
  }) => {
    const items = checklistTemplateFor(group);
    // Focus another item input of this editor (or the add input when
    // itemId is null) with the caret at the end.
    const focusChecklistInput = (itemId: string | null) => {
      const el = document.querySelector<HTMLInputElement>(
        itemId
          ? `[data-checklist-edit="${group}:${itemId}"]`
          : `[data-checklist-add="${group}"]`
      );
      if (el) {
        el.focus();
        const len = el.value.length;
        try {
          el.setSelectionRange(len, len);
        } catch {
          /* ignore */
        }
      }
    };
    // Enter/next: straight to the next item (no trailing space needed);
    // blurring this input commits the rename. On the last item, land
    // on the add input below.
    const checklistEnter = (itemIndex: number) => {
      const next = items[itemIndex + 1];
      focusChecklistInput(next ? next.id : null);
    };
    // Backspace on an emptied item: delete it, land on the item above.
    const checklistBackspaceEmpty = (
      item: SetupChecklistItem,
      itemIndex: number
    ) => {
      const prev = items[itemIndex - 1];
      const next = items[itemIndex + 1];
      deleteFormChecklistItem({ ...item, group });
      requestAnimationFrame(() =>
        focusChecklistInput(prev ? prev.id : next ? next.id : null)
      );
    };
    return (
      <div className="space-y-2.5">
        <p className="flex items-center gap-2 text-xs font-black text-white/70">
          <ListChecks
            className="w-4 h-4 text-[#93C5FD] shrink-0"
            aria-hidden="true"
          />
          {title}
        </p>
        {items.length === 0 ? (
          <p className="text-[11px] font-bold text-white/40 py-1">
            {t(
              'هنوز موردی نیست؛ اولین مورد را اضافه کن.',
              'No items yet; add the first one.'
            )}
          </p>
        ) : (
          <div className="space-y-2">
            {items.map((item, itemIndex) => (
              <div key={item.id} className="flex items-center gap-2">
                <input
                  key={`${item.id}-${item.text}`}
                  defaultValue={item.text}
                  data-checklist-edit={`${group}:${item.id}`}
                  enterKeyHint="next"
                  aria-label={t(
                    `متن چک‌لیست ${item.text}`,
                    `Checklist item ${item.text}`
                  )}
                  onBlur={(e) => {
                    if (
                      !renameChecklistTemplateItem(group, item, e.target.value)
                    ) {
                      e.target.value = item.text;
                    }
                  }}
                  onKeyDown={(e) => {
                    if (isChecklistEnterKey(e.key)) {
                      e.preventDefault();
                      checklistEnter(itemIndex);
                    } else if (
                      !e.nativeEvent.isComposing &&
                      isEmptyItemBackspace(e.key, undefined, e.currentTarget)
                    ) {
                      e.preventDefault();
                      checklistBackspaceEmpty(item, itemIndex);
                    }
                  }}
                  onBeforeInput={(e) => {
                    if (isChecklistEnterInput(e.nativeEvent.inputType)) {
                      e.preventDefault();
                      checklistEnter(itemIndex);
                    } else if (isEmptyItemBackspace(undefined, e.nativeEvent.inputType, e.currentTarget)) {
                      e.preventDefault();
                      checklistBackspaceEmpty(item, itemIndex);
                    }
                  }}
                  className={`flex-1 min-w-0 rounded-2xl px-4 py-3 text-sm font-bold ${inputCls}`}
                />
                <button
                  type="button"
                  aria-label={t(
                    `حذف مورد ${item.text}`,
                    `Delete item ${item.text}`
                  )}
                  onClick={() =>
                    deleteFormChecklistItem({ ...item, group })
                  }
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-red-300/80 hover:text-red-300 hover:bg-red-500/10"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          <input
            value={value}
            data-checklist-add={group}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addFormChecklistItem(group, undefined, value, () =>
                  onChange('')
                );
              }
            }}
            placeholder={placeholder}
            aria-label={ariaLabel}
            className={`flex-1 min-w-0 rounded-2xl px-4 py-3 text-sm ${inputCls}`}
          />
          <button
            type="button"
            onClick={() =>
              addFormChecklistItem(group, undefined, value, () => onChange(''))
            }
            aria-label={t(`ساختن مورد ${ariaLabel}`, `Create item ${ariaLabel}`)}
            className={`shrink-0 flex items-center gap-1.5 rounded-2xl px-4 py-3 text-sm font-black ${primaryBtn}`}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {t('افزودن', 'Add')}
          </button>
        </div>
      </div>
    );
  };
  const renderFormSettingsPanel = () => (
    <section
      className="rounded-[22px] bg-[#11151F] border border-[#3B82F6]/40 p-4 space-y-4"
      aria-label={t('تنظیمات ثبت معامله', 'Trade form settings')}
    >
      <div className="flex items-center gap-2">
        <Settings className="w-4 h-4 text-[#93C5FD]" aria-hidden="true" />
        <h4 className="flex-1 text-sm font-black text-white">
          {t('تنظیمات ثبت معامله', 'Trade form settings')}
        </h4>
      </div>

      <div className="space-y-2.5">
        <p className="flex items-center gap-2 text-xs font-black text-white/70">
          <Brain
            className="w-4 h-4 text-[#93C5FD] shrink-0"
            aria-hidden="true"
          />
          {t('سوالات روانشناسی', 'Psychology questions')}
        </p>
        {journalSettings.psychologyQuestions.length === 0 ? (
          <p className="text-[11px] font-bold text-white/40 py-1">
            {t(
              'هنوز سوالی نیست؛ اولین سوال را اضافه کن.',
              'No questions yet; add the first one.'
            )}
          </p>
        ) : (
          <div className="space-y-2">
            {journalSettings.psychologyQuestions.map((question) => {
              const label = t(question.fa, question.en);
              return (
                <div key={question.key} className="flex items-center gap-2">
                  <input
                    key={`${question.key}-${label}`}
                    defaultValue={label}
                    aria-label={t(
                      `متن سوال ${label}`,
                      `Question text ${label}`
                    )}
                    onBlur={(e) => {
                      const text = e.target.value.trim().slice(0, 300);
                      if (!text) {
                        e.target.value = label;
                        return;
                      }
                      if (text !== label) {
                        savePsychologyQuestions(
                          journalSettings.psychologyQuestions.map((row) =>
                            row.key === question.key
                              ? isEn
                                ? { ...row, en: text }
                                : { ...row, fa: text }
                              : row
                          )
                        );
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                    }}
                    className={`flex-1 min-w-0 rounded-2xl px-4 py-3 text-sm font-bold ${inputCls}`}
                  />
                  <button
                    type="button"
                    aria-label={t(
                      `پاسخ خوب سوال ${label}`,
                      `Good answer for ${label}`
                    )}
                    onClick={() =>
                      savePsychologyQuestions(
                        journalSettings.psychologyQuestions.map((row) =>
                          row.key === question.key
                            ? { ...row, goodWhen: !row.goodWhen }
                            : row
                        )
                      )
                    }
                    className="shrink-0 rounded-full bg-[#161B26] border border-white/[0.12] px-3 py-2 text-[11px] font-black text-white/70 hover:text-white whitespace-nowrap"
                  >
                    {question.goodWhen
                      ? t('بله = خوب', 'Yes = good')
                      : t('خیر = خوب', 'No = good')}
                  </button>
                  <button
                    type="button"
                    aria-label={t(`حذف سوال ${label}`, `Delete question ${label}`)}
                    onClick={() => deletePsychologyQuestion(question.key)}
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-red-300/80 hover:text-red-300 hover:bg-red-500/10"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div className="flex items-center gap-2">
          <input
            value={newPsychologyQuestionText}
            onChange={(e) => setNewPsychologyQuestionText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addPsychologyQuestion();
              }
            }}
            placeholder={t('سوال جدید روانشناسی…', 'New psychology question…')}
            aria-label={t('سوال جدید روانشناسی', 'New psychology question')}
            className={`flex-1 min-w-0 rounded-2xl px-4 py-3 text-sm ${inputCls}`}
          />
          <button
            type="button"
            onClick={addPsychologyQuestion}
            aria-label={t('افزودن سوال روانشناسی', 'Add psychology question')}
            className={`shrink-0 flex items-center gap-1.5 rounded-2xl px-4 py-3 text-sm font-black ${primaryBtn}`}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {t('افزودن', 'Add')}
          </button>
        </div>
      </div>

      <div className="border-t border-white/[0.08]" aria-hidden="true" />

      {renderSettingsChecklistEditor({
        group: 'important',
        title: t('چک‌لیست‌های مهم', 'Important checklists'),
        value: formImportantChecklistText,
        onChange: setFormImportantChecklistText,
        placeholder: t('مورد جدید چک‌لیست مهم…', 'New important checklist item…'),
        ariaLabel: t('مورد جدید چک‌لیست‌های مهم', 'New important checklist item')
      })}

      <div className="border-t border-white/[0.08]" aria-hidden="true" />

      {renderSettingsChecklistEditor({
        group: 'general',
        title: t('چک‌لیست', 'Checklist'),
        value: formGeneralChecklistText,
        onChange: setFormGeneralChecklistText,
        placeholder: t('مورد جدید چک‌لیست…', 'New checklist item…'),
        ariaLabel: t('مورد جدید چک‌لیست', 'New checklist item')
      })}
    </section>
  );

  // One checklist box of the سیستم section. Called directly (not as a
  // component) so the create inputs never remount while typing.
  const renderChecklistItems = (items: SetupChecklistItem[]) =>
    items.length === 0 ? null : (
      <div className="space-y-2">
        {items.map((item) => (
          <div
            key={`${item.group || 'general'}-${item.setup || ''}-${item.id}`}
            className="flex items-center gap-2 rounded-2xl bg-[#11151F] border border-white/[0.08] px-2.5 py-2"
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={item.done}
              aria-label={t(`تیک ${item.text}`, `Check ${item.text}`)}
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  checklist: prev.checklist.map((row) =>
                    row.id === item.id &&
                    row.group === item.group &&
                    row.setup === item.setup
                      ? { ...row, done: !row.done }
                      : row
                  )
                }))
              }
              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 transition ${
                item.done
                  ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                  : 'bg-[#161B26] border-white/[0.15] text-transparent'
              }`}
            >
              <Check className="w-4 h-4" aria-hidden="true" />
            </button>
            <span
              className={`flex-1 min-w-0 text-sm font-bold break-words ${
                item.done ? 'text-white/45 line-through' : 'text-white/85'
              }`}
            >
              {item.text}
            </span>
            <button
              type="button"
              aria-label={t(
                `حذف مورد ${item.text}`,
                `Delete item ${item.text}`
              )}
              onClick={() => deleteFormChecklistItem(item)}
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-red-300/70 hover:text-red-300 hover:bg-red-500/10"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    );
  const renderChecklistBox = ({
    title,
    items,
    children
  }: {
    title: string;
    items: SetupChecklistItem[];
    children: React.ReactNode;
  }) => (
    <section
      className="rounded-[20px] bg-[#161B26] border border-white/[0.09] p-3.5"
      aria-label={title}
    >
      <div className="flex items-center gap-2 mb-2.5">
        <ListChecks
          className="w-4 h-4 text-[#93C5FD] shrink-0"
          aria-hidden="true"
        />
        <h4 className="flex-1 min-w-0 text-[13px] font-black text-white">
          {title}
        </h4>
        {items.length > 0 && (
          <span className="text-[11px] font-bold text-white/45 shrink-0">
            {count(items.filter((item) => item.done).length)}
            {' / '}
            {count(items.length)}
          </span>
        )}
      </div>
      {children}
    </section>
  );

  const formModal = form.open && (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeForm();
      }}
    >
      <form
        onSubmit={saveForm}
        className={`w-full max-w-md rounded-[30px] p-4 sm:p-6 max-h-[88vh] overflow-y-auto overflow-x-hidden space-y-4 ${cardStrong}`}
        aria-label={
          form.editingId ? t('ویرایش معامله', 'Edit trade') : t('ثبت معامله', 'New trade')
        }
      >
        <div className="flex items-center gap-2.5">
          <h3 className="flex-1 min-w-0 text-lg font-black text-white">
            {form.editingId ? t('ویرایش معامله', 'Edit Trade') : t('ثبت معامله', 'New Trade')}
          </h3>
          <button
            type="button"
            onClick={() => setFormSettingsOpen((value) => !value)}
            aria-expanded={formSettingsOpen}
            aria-label={t('تنظیمات ثبت معامله', 'Trade form settings')}
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition ${
              formSettingsOpen
                ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                : 'bg-white/10 border-white/[0.08] hover:bg-white/20 text-white'
            }`}
          >
            <Settings className="w-5 h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={closeForm}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
            aria-label={t('بستن', 'Close')}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {formSettingsOpen && renderFormSettingsPanel()}

        {(formSettings.symbol ||
          formSettings.account ||
          formSettings.direction ||
          formSettings.result ||
          formSettings.date ||
          formSettings.time ||
          formSettings.session ||
          formSettings.lot ||
          formSettings.pnl) &&
          renderFormSection({
          id: 'main',
          title: t('مشخصات اصلی ترید', 'Main trade details'),
          icon: Activity,
          summary: form.symbol
            ? `${form.symbol.toUpperCase()}${form.pnl.trim() ? ` • ${form.pnl.trim()}$` : ''}`
            : undefined,
          children: (
            <>
        {formSettings.symbol && (
        <div>
          <span className={fieldLabel}>{t('نماد', 'Symbol')}</span>
          <button
            type="button"
            onClick={() => setSymbolOpen((value) => !value)}
            aria-haspopup="listbox"
            aria-expanded={symbolOpen}
            aria-label={t('انتخاب نماد', 'Choose symbol')}
            className={`w-full rounded-2xl px-4 py-3.5 text-sm flex items-center gap-2.5 ${inputCls} ${
              symbolOpen ? 'border-[#3B82F6]' : ''
            }`}
          >
            {form.symbol ? (
              <>
                <SymbolFlags symbol={form.symbol} />
                <span dir="ltr" className="flex-1 text-start font-black text-white">
                  {form.symbol.toUpperCase()}
                </span>
              </>
            ) : (
              <span className="flex-1 text-start font-bold text-white/45">
                {t('انتخاب نماد', 'Choose symbol')}
              </span>
            )}
            <ChevronDown
              className={`w-4 h-4 shrink-0 text-white/50 transition-transform ${
                symbolOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>
          {symbolOpen && (
            <div
              role="listbox"
              aria-label={t('نمادهای ثبت‌شده', 'Saved symbols')}
              className="mt-2 rounded-2xl bg-[#11151F] border border-white/[0.1] p-2 space-y-1"
            >
              {sanitizeSymbols(journalSettings.symbols, [form.symbol]).map(
                (symbol) => {
                  const selected =
                    form.symbol.toLowerCase() === symbol.toLowerCase();
                  return (
                    <div key={symbol} className="flex items-center gap-1.5">
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          setForm((prev) => ({
                            ...prev,
                            symbol,
                            error: ''
                          }));
                          setSymbolOpen(false);
                          setAddingSymbol(false);
                        }}
                        className={`flex-1 min-w-0 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-start transition ${
                          selected
                            ? 'bg-[#1D4ED8] text-white'
                            : 'text-white/75 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <SymbolFlags symbol={symbol} />
                        <span dir="ltr" className="flex-1 font-black">
                          {symbol.toUpperCase()}
                        </span>
                        {selected && (
                          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSymbol(symbol)}
                        aria-label={t(
                          `حذف نماد ${symbol}`,
                          `Delete symbol ${symbol}`
                        )}
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-red-300/70 hover:text-red-300 hover:bg-red-500/10"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  );
                }
              )}
              {addingSymbol ? (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    value={newSymbol}
                    onChange={(e) => setNewSymbol(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addSymbol();
                      }
                    }}
                    placeholder={t(
                      'مثلاً: EURUSD یا XAUUSD',
                      'e.g. EURUSD or XAUUSD'
                    )}
                    aria-label={t('نماد جدید', 'New symbol')}
                    dir="ltr"
                    autoFocus
                    className={`flex-1 min-w-0 rounded-xl px-3.5 py-3 text-sm ${inputCls}`}
                  />
                  <button
                    type="button"
                    onClick={addSymbol}
                    className={`shrink-0 rounded-xl px-4 py-3 text-sm font-black ${primaryBtn}`}
                  >
                    {t('ثبت نماد', 'Save symbol')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingSymbol(false);
                      setNewSymbol('');
                    }}
                    aria-label={t('انصراف از افزودن نماد', 'Cancel adding symbol')}
                    className="w-10 h-10 rounded-xl bg-[#161B26] border border-white/[0.1] flex items-center justify-center shrink-0 text-white/70"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingSymbol(true)}
                  aria-label={t('افزودن نماد', 'Add symbol')}
                  className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#3B82F6]/50 bg-[#1D4ED8]/10 px-3 py-3 text-sm font-black text-[#93C5FD] hover:text-white transition"
                >
                  <Plus className="w-5 h-5" aria-hidden="true" />
                  {t('افزودن نماد', 'Add symbol')}
                </button>
              )}
            </div>
          )}
        </div>
        )}

        {formSettings.account && (
        <div>
          <span className={fieldLabel}>{t('حساب', 'Account')}</span>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={t('حساب معامله', 'Trade account')}
          >
            {journalSettings.accounts.map((account) => (
              <button
                key={account.id}
                type="button"
                aria-pressed={form.accountId === account.id}
                onClick={() =>
                  setForm((prev) => ({ ...prev, accountId: account.id }))
                }
                className={`px-3.5 py-2 rounded-full text-xs font-black border transition ${
                  form.accountId === account.id
                    ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                    : 'bg-[#161B26] border-white/[0.1] text-white/60 hover:text-white'
                }`}
              >
                <span dir="auto">{account.name}</span>
              </button>
            ))}
          </div>
        </div>
        )}

        {(formSettings.direction || formSettings.result) && (
        <div
          className={`grid gap-3 ${
            formSettings.direction && formSettings.result
              ? 'grid-cols-2'
              : 'grid-cols-1'
          }`}
        >
          {formSettings.direction && (
          <div>
            <span className={fieldLabel}>{t('جهت', 'Direction')}</span>
            <div
              className="grid grid-cols-2 gap-2"
              role="group"
              aria-label={t('جهت معامله', 'Trade direction')}
            >
              {(
                [
                  { id: 'long', label: 'Buy' },
                  { id: 'short', label: 'Sell' }
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={form.direction === option.id}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, direction: option.id }))
                  }
                  className={`py-3 rounded-2xl text-sm font-black border transition ${
                    form.direction === option.id
                      ? option.id === 'long'
                        ? 'bg-green-500/25 border-green-400/60 text-green-200'
                        : 'bg-red-500/25 border-red-400/60 text-red-200'
                      : 'bg-[#161B26] border-white/[0.1] text-white/60'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          )}
          {formSettings.result && (
          <div>
            <span className={fieldLabel}>{t('نتیجه', 'Result')}</span>
            <div
              className="grid grid-cols-2 gap-2"
              role="group"
              aria-label={t('نتیجه معامله', 'Trade result')}
            >
              <button
                type="button"
                aria-pressed={form.pnlSign === 'profit'}
                onClick={() => applyPnlSign('profit')}
                className={`py-3 rounded-2xl text-sm font-black border transition ${
                  form.pnlSign === 'profit'
                    ? 'bg-green-400/25 border-green-400/60 text-green-200'
                    : 'bg-[#161B26] border-white/[0.1] text-white/60 hover:text-white'
                }`}
              >
                {t('سود', 'Profit')}
              </button>
              <button
                type="button"
                aria-pressed={form.pnlSign === 'loss'}
                onClick={() => applyPnlSign('loss')}
                className={`py-3 rounded-2xl text-sm font-black border transition ${
                  form.pnlSign === 'loss'
                    ? 'bg-red-500/25 border-red-400/60 text-red-200'
                    : 'bg-[#161B26] border-white/[0.1] text-white/60 hover:text-white'
                }`}
              >
                {t('ضرر', 'Loss')}
              </button>
            </div>
          </div>
          )}
        </div>
        )}

        {(formSettings.date || formSettings.time) && (
        <div
          className={`grid gap-3 ${
            formSettings.date && formSettings.time
              ? 'grid-cols-2'
              : 'grid-cols-1'
          }`}
        >
          {formSettings.date && (
          <div className="min-w-0">
            <label htmlFor="trade-date" className={fieldLabel}>
              {t('روز', 'Day')}
            </label>
            <input
              id="trade-date"
              aria-label={t('روز معامله', 'Trade day')}
              type="date"
              dir="ltr"
              value={form.date}
              onChange={(e) =>
                onTradeDateTimeChange(e.target.value, form.time)
              }
              className={`setlifest-date ${dateTimeInput}`}
            />
            {form.date && (
              <p dir="rtl" className="mt-1.5 text-[11px] font-black text-[#93C5FD] text-start">
                {fullJalaliLabel(form.date)}
              </p>
            )}
          </div>
          )}
          {formSettings.time && (
          <div className="min-w-0">
            <label htmlFor="trade-time" className={fieldLabel}>
              {t('ساعت', 'Time')}
            </label>
            <input
              id="trade-time"
              aria-label={t('ساعت معامله', 'Trade time')}
              type="time"
              dir="ltr"
              value={form.time}
              onChange={(e) =>
                onTradeDateTimeChange(form.date, e.target.value)
              }
              className={dateTimeInput}
            />
          </div>
          )}
        </div>
        )}

        {formSettings.session && (
        <div>
          <span className="flex items-baseline gap-2 mb-1.5">
            <span className="text-xs font-black text-white/70">
              {t('سشن', 'Session')}
            </span>
            {form.sessionAuto && form.time && (
              <span className="text-[11px] font-bold text-[#93C5FD]">
                {t(
                  'از روی ساعت تشخیص داده شد',
                  'Detected from the time'
                )}
              </span>
            )}
          </span>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={t('سشن معامله', 'Trade session')}
          >
            {SESSIONS.map((session) => (
              <button
                key={session}
                type="button"
                aria-pressed={form.session === session}
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    session,
                    sessionAuto: false
                  }))
                }
                className={`px-3.5 py-2 rounded-full text-xs font-black border transition ${
                  form.session === session
                    ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                    : 'bg-[#161B26] border-white/[0.1] text-white/60 hover:text-white'
                }`}
              >
                {isEn ? SESSION_EN[session] : session}
              </button>
            ))}
          </div>
        </div>
        )}

        {(formSettings.lot || formSettings.pnl) && (
        <div
          className={`grid gap-3 ${
            formSettings.lot && formSettings.pnl
              ? 'grid-cols-2'
              : 'grid-cols-1'
          }`}
        >
          {formSettings.lot && (
          <div>
            <label htmlFor="trade-lot" className={fieldLabel}>
              {t('حجم (لات)', 'Volume (lots)')}
            </label>
            <input
              id="trade-lot"
              inputMode="decimal"
              dir="ltr"
              value={form.lot}
              onChange={(e) => setForm((prev) => ({ ...prev, lot: e.target.value }))}
              placeholder="0.01"
              className={`${fieldInput} text-center`}
            />
          </div>
          )}
          {formSettings.pnl && (
          <div>
            <label htmlFor="trade-pnl" className={fieldLabel}>
              {t('سود/ضرر', 'Profit/loss')}
            </label>
            <input
              id="trade-pnl"
              inputMode="decimal"
              dir="ltr"
              value={form.pnl}
              onChange={(e) => onPnlChange(e.target.value)}
              placeholder={t('مثلاً: 50', 'e.g. 50')}
              style={{
                color:
                  form.pnlSign === 'loss'
                    ? RED
                    : form.pnlSign === 'profit'
                      ? GREEN
                      : undefined
              }}
              className={`${fieldInput} text-center`}
            />
          </div>
          )}
        </div>
        )}
        {formSettings.pnl && (
        <div>
          <label htmlFor="trade-commission" className={fieldLabel}>
            {t('کمیسیون ($)', 'Commission ($)')}
          </label>
          <input
            id="trade-commission"
            inputMode="decimal"
            dir="ltr"
            value={form.commission}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, commission: e.target.value }))
            }
            placeholder={t('مثلاً: 2.5', 'e.g. 2.5')}
            className={`${fieldInput} text-center`}
          />
          {form.pnl.trim() && form.commission.trim() && (
            <p className="mt-1.5 text-center text-[11px] font-bold text-white/45">
              {t('نتیجه خالص بعد از کمیسیون: ', 'Net after commission: ')}
              <span dir="ltr" className="font-black text-white/80">
                {(() => {
                  const gross = parseSignedInput(form.pnl);
                  const comm = parseSignedInput(form.commission);
                  if (gross === null || comm === null) return '—';
                  const signed =
                    form.pnlSign === 'loss'
                      ? -Math.abs(gross)
                      : form.pnlSign === 'profit'
                        ? Math.abs(gross)
                        : gross;
                  return money(netPnl(signed, comm));
                })()}
              </span>
            </p>
          )}
        </div>
        )}

            </>
          )
        })}

        {(formSettings.setups ||
          formSettings.setupChecklist ||
          formSettings.importantChecklist ||
          formSettings.generalChecklist) &&
          renderFormSection({
          id: 'system',
          title: t('سیستم', 'System'),
          icon: ListChecks,
          summary:
            [
              form.setups.join('، '),
              form.checklist.length
                ? t(
                    `چک‌لیست ${count(form.checklist.filter((item) => item.done).length)} از ${count(form.checklist.length)}`,
                    `Checklist ${form.checklist.filter((item) => item.done).length} of ${form.checklist.length}`
                  )
                : ''
            ]
              .filter(Boolean)
              .join(' • ') || undefined,
          children: (
            <>
        {formSettings.setups && (
        <div>
          <span className={fieldLabel}>
            {t('ستاپ / استراتژی', 'Setup / strategy')}
          </span>
          {journalSettings.setups.length === 0 ? (
            <p className="text-[11px] font-bold text-white/40 py-1">
              {t(
                'هنوز ستاپی نیست؛ از تنظیمات ستاپ‌ها اضافه کن.',
                'No setups yet; add one in the setup settings.'
              )}
            </p>
          ) : (
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label={t('ستاپ‌های من', 'My setups')}
            >
              {journalSettings.setups.map((setup) => {
                const chosen = form.setups.includes(setup);
                return (
                  <button
                    key={setup}
                    type="button"
                    aria-pressed={chosen}
                    aria-label={t(
                      `انتخاب ستاپ ${setup}`,
                      `Choose setup ${setup}`
                    )}
                    onClick={() => toggleFormSetup(setup)}
                    className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-black border transition ${
                      chosen
                        ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                        : 'bg-[#161B26] border-white/[0.1] text-white/60 hover:text-white'
                    }`}
                  >
                    {chosen && (
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span dir="auto">{setup}</span>
                  </button>
                );
              })}
            </div>
          )}
          {form.setups.length > 1 && (
            <p className="mt-2 text-[11px] font-bold text-white/45">
              {t(
                `${count(form.setups.length)} ستاپ انتخاب شده؛ چک‌لیست همه‌شان پایین آمده است.`,
                `${count(form.setups.length)} setups chosen; all their checklists are below.`
              )}
            </p>
          )}
        </div>
        )}

        {(formSettings.setupChecklist ||
          formSettings.importantChecklist ||
          formSettings.generalChecklist) && (
          <div
            className="border-t border-white/[0.12]"
            aria-hidden="true"
          />
        )}

        {formSettings.setupChecklist &&
          renderChecklistBox({
            title: t('چک‌لیست ستاپ', 'Setup checklist'),
            items: form.checklist.filter(
              (item) => item.group === 'setup'
            ),
            children:
              form.setups.length === 0 ? (
                <p className="text-[11px] font-bold text-white/40 py-1">
                  {t(
                    'ستاپ را انتخاب کن تا چک‌لیستی که برایش نوشتی بیاید.',
                    'Choose a setup to load the checklist you wrote for it.'
                  )}
                </p>
              ) : (
                <div className="space-y-4">
                  {form.setups.map((setup) => {
                    const items = form.checklist.filter(
                      (item) =>
                        item.group === 'setup' && item.setup === setup
                    );
                    return (
                      <div key={setup}>
                        <p
                          dir="auto"
                          className="mb-2 flex items-center gap-2 text-xs font-black text-[#93C5FD]"
                        >
                          <span className="flex-1 min-w-0 break-words">
                            {setup}
                          </span>
                          {items.length > 0 && (
                            <span className="text-[11px] font-bold text-white/45 shrink-0">
                              {count(
                                items.filter((item) => item.done).length
                              )}
                              {' / '}
                              {count(items.length)}
                            </span>
                          )}
                        </p>
                        {items.length === 0 ? (
                          <p className="text-[11px] font-bold text-white/40 py-1">
                            {t(
                              'برای این ستاپ هنوز چک‌لیستی نیست؛ از تنظیمات ستاپ‌ها برایش بساز.',
                              'No checklist for this setup yet; create one in the setup settings.'
                            )}
                          </p>
                        ) : (
                          renderChecklistItems(items)
                        )}
                      </div>
                    );
                  })}
                </div>
              )
          })}

        {formSettings.importantChecklist &&
          renderChecklistBox({
            title: t('چک‌لیست‌های مهم', 'Important checklists'),
            items: form.checklist.filter(
              (item) => item.group === 'important'
            ),
            children: (
              <>
                {form.checklist.some(
                  (item) => item.group === 'important'
                ) ? (
                  renderChecklistItems(
                    form.checklist.filter(
                      (item) => item.group === 'important'
                    )
                  )
                ) : (
                  <p className="text-[11px] font-bold text-white/40 py-1">
                    {t(
                      'هنوز موردی نیست؛ از تنظیمات ثبت معامله بساز.',
                      'No items yet; create them in the trade form settings.'
                    )}
                  </p>
                )}
              </>
            )
          })}

        {formSettings.generalChecklist &&
          renderChecklistBox({
            title: t('چک‌لیست', 'Checklist'),
            items: form.checklist.filter(
              (item) => item.group === 'general'
            ),
            children: (
              <>
                {form.checklist.some(
                  (item) => item.group === 'general'
                ) ? (
                  renderChecklistItems(
                    form.checklist.filter(
                      (item) => item.group === 'general'
                    )
                  )
                ) : (
                  <p className="text-[11px] font-bold text-white/40 py-1">
                    {t(
                      'هنوز موردی نیست؛ از تنظیمات ثبت معامله بساز.',
                      'No items yet; create them in the trade form settings.'
                    )}
                  </p>
                )}
              </>
            )
          })}

            </>
          )
        })}

        {formSettings.psychology &&
          renderFormSection({
          id: 'psychology',
          title: t('روانشناسی', 'Psychology'),
          icon: Brain,
          summary:
            [
              form.psychMood
                ? (() => {
                    const mood = PSYCHOLOGY_MOODS.find(
                      (m) => m.key === form.psychMood
                    );
                    return mood ? t(mood.fa, mood.en) : form.psychMood;
                  })()
                : '',
              Object.keys(form.psychAnswers).length
                ? t(
                    `${count(Object.keys(form.psychAnswers).length)} پاسخ`,
                    `${Object.keys(form.psychAnswers).length} answers`
                  )
                : ''
            ]
              .filter(Boolean)
              .join(' • ') || undefined,
          children: (
            <>
              <div>
                <span className={fieldLabel}>
                  {t('حال‌وهوای قبل از معامله', 'Mood before the trade')}
                </span>
                <div
                  className="flex flex-wrap gap-2"
                  role="group"
                  aria-label={t('حال‌وهوای معامله', 'Trade mood')}
                >
                  {PSYCHOLOGY_MOODS.map((mood) => (
                    <button
                      key={mood.key}
                      type="button"
                      aria-pressed={form.psychMood === mood.key}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          psychMood:
                            prev.psychMood === mood.key ? '' : mood.key
                        }))
                      }
                      className={`px-3.5 py-2 rounded-full text-xs font-black border transition ${
                        form.psychMood === mood.key
                          ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                          : 'bg-[#161B26] border-white/[0.1] text-white/60 hover:text-white'
                      }`}
                    >
                      {t(mood.fa, mood.en)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className={fieldLabel}>
                  {t('تمرکز (۱ تا ۵)', 'Focus (1 to 5)')}
                </span>
                <div
                  className="grid grid-cols-5 gap-2"
                  role="group"
                  aria-label={t('امتیاز تمرکز', 'Focus score')}
                >
                  {[1, 2, 3, 4, 5].map((score) => (
                    <button
                      key={score}
                      type="button"
                      aria-pressed={form.psychFocus === score}
                      aria-label={t(
                        `تمرکز ${count(score)}`,
                        `Focus ${score}`
                      )}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          psychFocus:
                            prev.psychFocus === score ? 0 : score
                        }))
                      }
                      className={`py-2.5 rounded-2xl text-sm font-black border transition ${
                        form.psychFocus >= score && form.psychFocus > 0
                          ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                          : 'bg-[#161B26] border-white/[0.1] text-white/60 hover:text-white'
                      }`}
                    >
                      {count(score)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                {journalSettings.psychologyQuestions.length === 0 && (
                  <p className="text-[11px] font-bold text-white/40 py-1">
                    {t(
                      'هنوز سوالی نیست؛ از تنظیمات ثبت معامله اضافه کن.',
                      'No questions yet; add them in the trade form settings.'
                    )}
                  </p>
                )}
                {journalSettings.psychologyQuestions.map((question) => {
                  const answer = form.psychAnswers[question.key];
                  return (
                    <div
                      key={question.key}
                      className="flex items-center gap-2 rounded-2xl bg-[#161B26] border border-white/[0.08] px-3 py-2.5"
                    >
                      <span className="flex-1 min-w-0 text-[13px] font-bold text-white/85 break-words">
                        {t(question.fa, question.en)}
                      </span>
                      <span
                        className="flex gap-1.5 shrink-0"
                        role="group"
                        aria-label={t(question.fa, question.en)}
                      >
                        {[
                          { value: true, label: t('بله', 'Yes') },
                          { value: false, label: t('خیر', 'No') }
                        ].map((option) => {
                          const selected = answer === option.value;
                          const healthy =
                            option.value === question.goodWhen;
                          return (
                            <button
                              key={option.label}
                              type="button"
                              aria-pressed={selected}
                              aria-label={`${t(question.fa, question.en)} ${option.label}`}
                              onClick={() =>
                                setForm((prev) => {
                                  const answers = {
                                    ...prev.psychAnswers
                                  };
                                  if (
                                    answers[question.key] === option.value
                                  ) {
                                    delete answers[question.key];
                                  } else {
                                    answers[question.key] = option.value;
                                  }
                                  return {
                                    ...prev,
                                    psychAnswers: answers
                                  };
                                })
                              }
                              className={`px-3 py-1.5 rounded-full text-[11px] font-black border transition ${
                                selected
                                  ? healthy
                                    ? 'bg-green-400/25 border-green-400/60 text-green-200'
                                    : 'bg-red-500/25 border-red-400/60 text-red-200'
                                  : 'bg-[#11151F] border-white/[0.1] text-white/55 hover:text-white'
                              }`}
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )
        })}

        {(formSettings.tags ||
          formSettings.note ||
          formSettings.image ||
          formSettings.voice) &&
          renderFormSection({
          id: 'info',
          title: t('ثبت اطلاعات', 'Record info'),
          icon: NotebookPen,
          summary:
            [
              form.note.trim() ? t('یادداشت', 'Note') : '',
              form.tags.trim() ? t('تگ', 'Tags') : '',
              form.images.length ? t(`عکس (${form.images.length})`, `Photos (${form.images.length})`) : '',
              form.voice ? t('ویس', 'Voice') : ''
            ]
              .filter(Boolean)
              .join(' • ') || undefined,
          children: (
            <>
        {formSettings.tags && (
        <div>
          <label htmlFor="trade-tags" className={fieldLabel}>
            {t('تگ‌ها', 'Tags')}
          </label>
          <input
            id="trade-tags"
            value={form.tags}
            onChange={(e) => setForm((prev) => ({ ...prev, tags: e.target.value }))}
            placeholder={t('با ویرگول جدا کن؛ مثلاً: خبر، انتقامی', 'Comma separated, e.g. news, revenge')}
            className={fieldInput}
          />
        </div>
        )}

        {formSettings.note && (
        <div>
          <label htmlFor="trade-note" className={fieldLabel}>
            {t('یادداشت', 'Note')}
          </label>
          <textarea
            id="trade-note"
            value={form.note}
            onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
            rows={3}
            placeholder={t(
              'دلیل معامله، حس‌وحال، درسی که گرفتی…',
              'Reason for the trade, emotions, lesson learned…'
            )}
            className={`${fieldInput} resize-none`}
          />
        </div>
        )}

        {formSettings.image && (
        <div>
          <span className={fieldLabel}>
            {t('عکس‌ها', 'Photos')}
            {form.images.length > 0 && (
              <span className="text-white/40"> ({form.images.length}/{MAX_TRADE_PHOTOS})</span>
            )}
          </span>
          {form.images.length > 0 && (
            <div className="grid grid-cols-3 gap-2 mb-2">
              {form.images.map((src, i) => (
                <div key={i} className="relative">
                  <img
                    src={src}
                    alt={t(`عکس معامله ${i + 1}`, `Trade photo ${i + 1}`)}
                    className="w-full h-24 object-cover bg-black rounded-2xl border border-white/[0.1]"
                  />
                  <button
                    type="button"
                    aria-label={t(`حذف عکس ${i + 1}`, `Delete photo ${i + 1}`)}
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        images: prev.images.filter((_, j) => j !== i)
                      }))
                    }
                    className="absolute top-1.5 end-1.5 w-7 h-7 rounded-full bg-black/70 border border-white/25 flex items-center justify-center text-white"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {form.images.length < MAX_TRADE_PHOTOS && (
            <label className="w-full flex items-center justify-center gap-2 rounded-2xl border border-dashed border-[#3B82F6]/50 bg-[#1D4ED8]/10 px-4 py-4 text-sm font-black text-[#93C5FD] cursor-pointer">
              <ImagePlus className="w-5 h-5" aria-hidden="true" />
              <span>
                {form.images.length
                  ? t('افزودن عکس بیشتر', 'Add more photos')
                  : t('ثبت عکس (چندتا هم می‌شود)', 'Add photos (several at once)')}
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                aria-label={t('ثبت عکس معامله', 'Add trade photos')}
                className="hidden"
                onChange={(e) => {
                  void onTradeImagesChange(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>
        )}

        {formSettings.voice && (
        <div>
          <span className={fieldLabel}>{t('ویس', 'Voice note')}</span>
          {recording ? (
            <button
              type="button"
              onClick={stopVoiceRecording}
              aria-label={t('توقف ضبط ویس', 'Stop voice recording')}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-red-500/20 border border-red-400/50 px-4 py-4 text-sm font-black text-red-200"
            >
              <span
                className="w-2.5 h-2.5 rounded-full bg-red-400 animate-pulse"
                aria-hidden="true"
              />
              <Square className="w-4 h-4" aria-hidden="true" />
              {t('توقف ضبط', 'Stop recording')}
              <span dir="ltr">{voiceDurationLabel(recordingSeconds)}</span>
            </button>
          ) : form.voice ? (
            <div className="space-y-2">
              <audio
                controls
                src={form.voice}
                aria-label={t('ویس معامله', 'Trade voice note')}
                className="w-full h-10"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={startVoiceRecording}
                  aria-label={t('ضبط دوباره ویس', 'Record voice again')}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-2xl bg-[#161B26] border border-white/[0.1] px-4 py-3 text-sm font-black text-white/80"
                >
                  <Mic className="w-4 h-4" aria-hidden="true" />
                  {t('ضبط دوباره', 'Record again')}
                  {form.voiceDuration > 0 && (
                    <span dir="ltr" className="text-white/45">
                      {voiceDurationLabel(form.voiceDuration)}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={t('حذف ویس معامله', 'Delete trade voice note')}
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      voice: '',
                      voiceDuration: 0
                    }))
                  }
                  className="flex items-center justify-center gap-1.5 rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm font-black text-red-300"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  {t('حذف ویس', 'Delete voice')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={startVoiceRecording}
              aria-label={t('ضبط ویس', 'Record voice note')}
              className="w-full flex items-center justify-center gap-2 rounded-2xl border border-dashed border-[#3B82F6]/50 bg-[#1D4ED8]/10 px-4 py-4 text-sm font-black text-[#93C5FD]"
            >
              <Mic className="w-5 h-5" aria-hidden="true" />
              {t('ضبط ویس', 'Record voice')}
            </button>
          )}
        </div>
        )}

            </>
          )
        })}

        {form.error && (
          <p className="text-xs font-bold text-red-300" role="alert">
            {form.error}
          </p>
        )}

        <div className="flex items-stretch gap-2.5">
          <button
            type="submit"
            className={`flex-1 py-3.5 rounded-2xl text-sm font-black ${primaryBtn}`}
          >
            {form.editingId
              ? t('ذخیره تغییرات', 'Save changes')
              : t('ثبت معامله', 'Add trade')}
          </button>
          {!form.editingId && form.status === 'open' && (
            <button
              type="button"
              onClick={saveDefaultTrade}
              aria-pressed={isCurrentDefault}
              className={`shrink-0 px-4 py-3.5 rounded-2xl text-sm font-black border flex items-center gap-1.5 transition ${
                isCurrentDefault
                  ? 'bg-green-400/15 border-green-400/50 text-green-300'
                  : 'bg-[#161B26] border-[#3B82F6]/50 text-[#93C5FD] hover:text-white'
              }`}
            >
              {isCurrentDefault && (
                <Check className="w-4 h-4" aria-hidden="true" />
              )}
              {isCurrentDefault
                ? t('پیش‌فرض شد', 'Default saved')
                : t('ثبت پیش‌فرض', 'Save as default')}
            </button>
          )}
        </div>
        {!form.editingId && form.status === 'open' && (
          <p className="-mt-2 text-[11px] font-bold text-white/45">
            {t(
              'با «ثبت پیش‌فرض» همین انتخاب‌ها برای معامله باز بعدی می‌مانند.',
              '“Save as default” keeps these choices for the next open trade.'
            )}
          </p>
        )}
        {form.editingId && (
          <button
            type="button"
            onClick={() => {
              if (!form.confirmDelete) {
                setForm((prev) => ({ ...prev, confirmDelete: true }));
              } else if (form.editingId) {
                deleteEntry(form.editingId);
              }
            }}
            className={`w-full py-3 rounded-2xl text-sm font-black border flex items-center justify-center gap-2 ${
              form.confirmDelete
                ? 'bg-red-500/25 border-red-400/60 text-red-200'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
            aria-label={t('حذف معامله', 'Delete trade')}
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            {form.confirmDelete
              ? t('برای حذف دوباره بزن', 'Tap again to delete')
              : t('حذف معامله', 'Delete trade')}
          </button>
        )}
      </form>
    </div>
  );

  // ------------------------------------------- general settings + accounts
  const [settingsDraft, setSettingsDraft] = useState<
    Record<'initialBalance' | 'target' | 'maxDrawdown' | 'dailyDrawdown', string>
  >({
    initialBalance: '',
    target: '',
    maxDrawdown: '',
    dailyDrawdown: ''
  });
  const [settingsDailyMode, setSettingsDailyMode] = useState<
    'daily' | 'initial'
  >('daily');
  const [settingsError, setSettingsError] = useState('');
  useEffect(() => {
    if (challengeSettingsOpen) {
      setSettingsDraft({
        initialBalance: String(challenge.initialBalance),
        target: challenge.target === null ? '' : String(challenge.target),
        maxDrawdown:
          challenge.maxDrawdown === null ? '' : String(challenge.maxDrawdown),
        dailyDrawdown:
          challenge.dailyDrawdown === null
            ? ''
            : String(challenge.dailyDrawdown)
      });
      setSettingsDailyMode(challenge.dailyMode);
      setSettingsError('');
    }
    // Reload the draft when the modal opens or the active account changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challengeSettingsOpen, activeAccount.id]);

  const renderPropToggle = (
    checked: boolean,
    onToggle: () => void,
    label: string
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className="flex items-center gap-2.5 text-start shrink-0"
    >
      <span
        className={`relative w-11 h-6 rounded-full border transition shrink-0 ${
          checked
            ? 'bg-[#1D4ED8] border-[#3B82F6]'
            : 'bg-[#161B26] border-white/[0.15]'
        }`}
        aria-hidden="true"
      >
        <span
          className="absolute top-1/2 -translate-y-1/2 rounded-full bg-white transition-all"
          style={{
            width: 18,
            height: 18,
            insetInlineStart: checked ? 22 : 3
          }}
        />
      </span>
      <span className="text-xs font-black text-white/80 whitespace-nowrap">
        {t('پراپ است', 'Prop account')}
      </span>
    </button>
  );

  // Rendered by direct call (not as a component) so typing in the name
  // fields never remounts them.
  const renderAccountsManager = (onSelect?: () => void) => (
    <div className="space-y-2.5">
      {journalSettings.accounts.map((account) => {
        const isActive = account.id === activeAccount.id;
        const tradeCount = allEntries.filter(
          (x) => effectiveAccountId(x) === account.id
        ).length;
        const confirming = confirmDeleteAccountId === account.id;
        const target = journalSettings.accounts.find((a) => a.id !== account.id);
        const settingsOpenForAccount = accountSettingsId === account.id;
        const withdrawalsOfAccount = journalSettings.withdrawals
          .filter((w) => w.accountId === account.id)
          .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
        const withdrawnOfAccount = withdrawalsOfAccount.reduce(
          (sum, w) => sum + w.amount,
          0
        );
        return (
          <div
            key={account.id}
            className={`rounded-2xl border p-3 space-y-2.5 ${
              isActive
                ? 'bg-[#1D4ED8]/15 border-[#3B82F6]/50'
                : 'bg-[#11151F] border-white/[0.08]'
            }`}
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={isActive}
                aria-label={t(
                  `انتخاب حساب ${account.name}`,
                  `Select account ${account.name}`
                )}
                onClick={() => {
                  selectAccount(account.id);
                  onSelect?.();
                }}
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                  isActive
                    ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                    : 'bg-[#161B26] border-white/[0.1] text-white/50 hover:text-white'
                }`}
              >
                {isActive ? (
                  <Check className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <Wallet className="w-5 h-5" aria-hidden="true" />
                )}
              </button>
              <input
                key={`${account.id}-${account.name}`}
                defaultValue={account.name}
                aria-label={t(`اسم حساب ${account.name}`, `Account name ${account.name}`)}
                onBlur={(e) => {
                  if (!renameAccount(account, e.target.value)) {
                    e.target.value = account.name;
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                className={`flex-1 min-w-0 rounded-xl px-3 py-2.5 text-sm font-black ${inputCls}`}
              />
              <span className="shrink-0 flex flex-col items-center gap-1">
                <span className="text-[11px] font-bold text-white/45 whitespace-nowrap">
                  {t(`${count(tradeCount)} معامله`, `${count(tradeCount)} trades`)}
                </span>
                {account.isProp && (
                  <span className="rounded-full bg-[#1D4ED8]/30 border border-[#3B82F6]/50 px-2 py-0.5 text-[10px] font-black text-[#93C5FD]">
                    {t('پراپ', 'Prop')}
                  </span>
                )}
                {withdrawnOfAccount > 0 && (
                  <span className="text-[10px] font-bold text-white/40 whitespace-nowrap">
                    {t('برداشت', 'Withdrawn')}{' '}
                    <span dir="ltr">{money(-withdrawnOfAccount)}</span>
                  </span>
                )}
              </span>
              <span className="flex flex-col gap-2 shrink-0">
                {journalSettings.accounts.length > 1 && (
                  <button
                    type="button"
                    aria-label={t(`حذف حساب ${account.name}`, `Delete account ${account.name}`)}
                    onClick={() =>
                      setConfirmDeleteAccountId(confirming ? null : account.id)
                    }
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                      confirming
                        ? 'bg-red-500/25 border-red-400/60 text-red-200'
                        : 'bg-[#161B26] border-white/[0.1] text-red-300/80 hover:text-red-300'
                    }`}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  aria-expanded={settingsOpenForAccount}
                  aria-label={t(
                    `تنظیمات حساب ${account.name}`,
                    `Account settings ${account.name}`
                  )}
                  onClick={() => {
                    if (settingsOpenForAccount) {
                      setAccountSettingsId(null);
                    } else {
                      setAccountSettingsId(account.id);
                      setWithdrawalDraft({
                        amount: '',
                        date: todayKey(),
                        note: '',
                        error: '',
                        saved: false
                      });
                      setConfirmDeleteWithdrawalId(null);
                    }
                  }}
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition ${
                    settingsOpenForAccount
                      ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                      : 'bg-[#161B26] border-white/[0.1] text-white/70 hover:text-white hover:border-[#3B82F6]/60'
                  }`}
                >
                  <Settings className="w-4 h-4" aria-hidden="true" />
                </button>
              </span>
            </div>
            {settingsOpenForAccount && (
              <div className="border-t border-white/[0.08] pt-3 space-y-3.5">
                <div className="flex items-center gap-2 ps-1">
                  {renderPropToggle(
                    Boolean(account.isProp),
                    () => toggleAccountProp(account),
                    t(
                      `پراپ است • ${account.name}`,
                      `Prop account • ${account.name}`
                    )
                  )}
                  <span className="text-[11px] font-bold text-white/45">
                    {account.isProp
                      ? t('نقشه‌ی چالش نشان داده می‌شود', 'Challenge map is shown')
                      : t(
                          'اگر فعال باشد، نقشه‌ی چالش می‌آید.',
                          'When on, the challenge map is shown.'
                        )}
                  </span>
                </div>

                <div className="rounded-2xl bg-[#0E1118] border border-white/[0.08] p-3.5 space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-[#1D4ED8]/25 border border-[#3B82F6]/40 flex items-center justify-center shrink-0">
                      <Banknote className="w-4 h-4 text-[#93C5FD]" aria-hidden="true" />
                    </span>
                    <p className="flex-1 text-sm font-black text-white">
                      {t('برداشت', 'Withdrawal')}
                    </p>
                    {withdrawnOfAccount > 0 && (
                      <span className="text-end">
                        <span dir="ltr" className="block text-sm font-black text-white/85">
                          {money(-withdrawnOfAccount)}
                        </span>
                        <span className="block text-[10px] font-bold text-white/45">
                          {t(
                            `مجموع ${count(withdrawalsOfAccount.length)} برداشت`,
                            `${count(withdrawalsOfAccount.length)} withdrawals total`
                          )}
                        </span>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-bold text-white/45">
                    {t(
                      'برداشت از موجودی این حساب کم می‌شود و در داشبورد، منحنی رشد و نقشه‌ی چالش ثبت می‌شود.',
                      'A withdrawal lowers this account balance and is reflected in the dashboard, equity curve and challenge map.'
                    )}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor={`withdrawal-amount-${account.id}`}
                        className={fieldLabel}
                      >
                        {t('مبلغ برداشت (دلار)', 'Withdrawal amount (dollars)')}
                      </label>
                      <input
                        id={`withdrawal-amount-${account.id}`}
                        aria-label={t(
                          `مبلغ برداشت ${account.name}`,
                          `Withdrawal amount ${account.name}`
                        )}
                        inputMode="decimal"
                        dir="ltr"
                        value={withdrawalDraft.amount}
                        onChange={(e) =>
                          setWithdrawalDraft((prev) => ({
                            ...prev,
                            amount: e.target.value,
                            error: '',
                            saved: false
                          }))
                        }
                        placeholder={t('مثلاً: 200', 'e.g. 200')}
                        className={`${fieldInput} text-center`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`withdrawal-date-${account.id}`}
                        className={fieldLabel}
                      >
                        {t('تاریخ برداشت', 'Withdrawal date')}
                      </label>
                      <input
                        id={`withdrawal-date-${account.id}`}
                        aria-label={t(
                          `تاریخ برداشت ${account.name}`,
                          `Withdrawal date ${account.name}`
                        )}
                        type="date"
                        value={withdrawalDraft.date}
                        onChange={(e) =>
                          setWithdrawalDraft((prev) => ({
                            ...prev,
                            date: e.target.value,
                            error: '',
                            saved: false
                          }))
                        }
                        dir="ltr"
                        className={`setlifest-date ${dateTimeInput}`}
                      />
                      {withdrawalDraft.date && (
                        <p dir="rtl" className="mt-1.5 text-[11px] font-black text-[#93C5FD] text-start">
                          {fullJalaliLabel(withdrawalDraft.date)}
                        </p>
                      )}
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor={`withdrawal-note-${account.id}`}
                      className={fieldLabel}
                    >
                      {t('یادداشت برداشت (اختیاری)', 'Withdrawal note (optional)')}
                    </label>
                    <input
                      id={`withdrawal-note-${account.id}`}
                      aria-label={t(
                        `یادداشت برداشت ${account.name}`,
                        `Withdrawal note ${account.name}`
                      )}
                      value={withdrawalDraft.note}
                      onChange={(e) =>
                        setWithdrawalDraft((prev) => ({
                          ...prev,
                          note: e.target.value,
                          saved: false
                        }))
                      }
                      placeholder={t('مثلاً: برداشت سود ماه', 'e.g. Monthly profit payout')}
                      className={fieldInput}
                    />
                  </div>
                  {withdrawalDraft.error && (
                    <p className="text-xs font-bold text-red-300" role="alert">
                      {withdrawalDraft.error}
                    </p>
                  )}
                  {withdrawalDraft.saved && (
                    <p className="flex items-center gap-1.5 text-xs font-black text-[#34D399]" role="status">
                      <Check className="w-4 h-4" aria-hidden="true" />
                      {t(
                        'برداشت ثبت شد و موجودی ژورنال به‌روز شد.',
                        'Withdrawal recorded and the journal balance updated.'
                      )}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => addWithdrawal(account)}
                    aria-label={t(
                      `ثبت برداشت ${account.name}`,
                      `Record withdrawal ${account.name}`
                    )}
                    className={`w-full py-3 rounded-2xl text-sm font-black flex items-center justify-center gap-2 ${primaryBtn}`}
                  >
                    <ArrowDownToLine className="w-4 h-4" aria-hidden="true" />
                    {t('ثبت برداشت', 'Record withdrawal')}
                  </button>

                  {withdrawalsOfAccount.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-black text-white/60">
                        {t('برداشت‌های ثبت‌شده', 'Recorded withdrawals')}
                      </p>
                      {withdrawalsOfAccount.map((w) => {
                        const confirmingWithdrawal =
                          confirmDeleteWithdrawalId === w.id;
                        return (
                          <div
                            key={w.id}
                            className="flex items-center gap-2 rounded-2xl bg-[#11151F] border border-white/[0.08] px-3 py-2.5"
                          >
                            <span className="flex-1 min-w-0">
                              <span className="block text-xs font-black text-white/85">
                                {dateLabel(w.date)}
                              </span>
                              {w.note && (
                                <span dir="auto" className="block text-[11px] font-bold text-white/45 break-words">
                                  {w.note}
                                </span>
                              )}
                            </span>
                            <span dir="ltr" className="shrink-0 text-sm font-black text-[#F87171]">
                              {money(-w.amount)}
                            </span>
                            <button
                              type="button"
                              aria-label={t(
                                `حذف برداشت ${money(w.amount, false)}`,
                                `Delete withdrawal ${money(w.amount, false)}`
                              )}
                              onClick={() =>
                                confirmingWithdrawal
                                  ? deleteWithdrawal(w.id)
                                  : setConfirmDeleteWithdrawalId(w.id)
                              }
                              className={`h-9 rounded-xl border flex items-center justify-center gap-1.5 px-2.5 text-xs font-black shrink-0 ${
                                confirmingWithdrawal
                                  ? 'bg-red-500/25 border-red-400/60 text-red-200'
                                  : 'bg-[#161B26] border-white/[0.1] text-red-300/80 hover:text-red-300'
                              }`}
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                              {confirmingWithdrawal &&
                                t('حذف شود؟', 'Delete?')}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
            {confirming && target && (
              <div className="flex flex-wrap items-center gap-2">
                <p className="flex-1 min-w-[160px] text-[11px] font-bold text-white/60">
                  {t(
                    `معامله‌های این حساب به «${target.name}» منتقل می‌شوند.`,
                    `This account's trades move to "${target.name}".`
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => deleteAccount(account)}
                  className="rounded-xl bg-red-500/25 border border-red-400/60 px-3.5 py-2 text-xs font-black text-red-200"
                >
                  {t('حذف حساب', 'Delete account')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAccountId(null)}
                  className="rounded-xl bg-[#161B26] border border-white/[0.1] px-3.5 py-2 text-xs font-black text-white/70"
                >
                  {t('انصراف', 'Cancel')}
                </button>
              </div>
            )}
          </div>
        );
      })}
      {!newAccountOpen ? (
        <button
          type="button"
          aria-expanded={false}
          onClick={() => {
            setAccountsError('');
            setNewAccountOpen(true);
          }}
          className={`w-full flex items-center justify-center gap-2 rounded-2xl px-5 py-4 text-base font-black ${primaryBtn}`}
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
          {t('افزودن حساب', 'Add account')}
        </button>
      ) : (
        <div
          role="group"
          aria-label={t('افزودن حساب', 'Add account')}
          className="rounded-2xl bg-[#11151F] border border-white/[0.08] p-3.5 space-y-3"
        >
          <div>
            <label htmlFor="new-account-name" className={fieldLabel}>
              {t('اسم حساب', 'Account name')}
            </label>
            <input
              id="new-account-name"
              autoFocus
              value={newAccountName}
              onChange={(e) => setNewAccountName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addAccount();
                }
              }}
              placeholder={t('اسم حساب جدید…', 'New account name…')}
              aria-label={t('اسم حساب جدید', 'New account name')}
              className={fieldInput}
            />
          </div>
          <div>
            <label htmlFor="new-account-balance" className={fieldLabel}>
              {t('موجودی (دلار)', 'Balance (dollars)')}
            </label>
            <input
              id="new-account-balance"
              inputMode="decimal"
              dir="ltr"
              value={newAccountBalance}
              onChange={(e) => setNewAccountBalance(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addAccount();
                }
              }}
              placeholder={t('مثلاً: 1000', 'e.g. 1000')}
              aria-label={t('موجودی حساب جدید', 'New account balance')}
              className={`${fieldInput} text-center`}
            />
          </div>
          <div className="flex items-center gap-2 px-1 py-1">
            {renderPropToggle(
              newAccountIsProp,
              () => setNewAccountIsProp((value) => !value),
              t('پراپ است • حساب جدید', 'Prop account • new account')
            )}
            <span className="text-[11px] font-bold text-white/45">
              {t(
                'اگر فعال باشد، نقشه‌ی چالش برای حساب جدید می‌آید.',
                'When on, the new account gets the challenge map.'
              )}
            </span>
          </div>
          <div className="flex items-stretch gap-2.5">
            <button
              type="button"
              onClick={addAccount}
              className={`flex-1 flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-black ${primaryBtn}`}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              {t('افزودن حساب', 'Add account')}
            </button>
            <button
              type="button"
              onClick={cancelNewAccount}
              className="shrink-0 rounded-2xl bg-[#161B26] border border-white/[0.1] px-4 py-3.5 text-sm font-black text-white/70 hover:text-white"
            >
              {t('انصراف', 'Cancel')}
            </button>
          </div>
        </div>
      )}
      {accountsError && (
        <p className="text-xs font-bold text-red-300" role="alert">
          {accountsError}
        </p>
      )}
    </div>
  );

  const renderSetupsManager = () => (
    <div className="space-y-2.5">
      {journalSettings.setups.length === 0 && (
        <p className="text-xs font-bold text-white/40 text-center py-1">
          {t('هنوز ستاپی ثبت نشده است.', 'No setups yet.')}
        </p>
      )}
      {journalSettings.setups.map((setup) => (
        <div key={setup} className="flex items-center gap-2">
          <input
            key={setup}
            defaultValue={setup}
            aria-label={t(`اسم ستاپ ${setup}`, `Setup name ${setup}`)}
            onBlur={(e) => {
              if (!renameSetup(setup, e.target.value)) e.target.value = setup;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            className={`flex-1 min-w-0 rounded-2xl px-4 py-3 text-sm font-black ${inputCls}`}
          />
          <button
            type="button"
            aria-label={t(
              `تنظیمات ستاپ ${setup}`,
              `Setup settings ${setup}`
            )}
            onClick={() => {
              setSetupChecklistSetup(setup);
              setNewChecklistText('');
              setSetupsError('');
            }}
            className="relative w-11 h-11 rounded-2xl bg-[#161B26] border border-white/[0.1] flex items-center justify-center shrink-0 text-white/70 hover:text-white hover:border-[#3B82F6]/60 transition"
          >
            <Settings className="w-5 h-5" aria-hidden="true" />
            {(journalSettings.setupChecklists[setup]?.length || 0) > 0 && (
              <span className="absolute top-0.5 end-0.5 min-w-4 h-4 px-0.5 rounded-full bg-[#1D4ED8] border border-[#3B82F6] text-[9px] font-black text-white flex items-center justify-center">
                {count(journalSettings.setupChecklists[setup]?.length || 0)}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-label={t(`حذف ستاپ ${setup}`, `Delete setup ${setup}`)}
            onClick={() => deleteSetup(setup)}
            className="w-11 h-11 rounded-2xl bg-[#161B26] border border-white/[0.1] flex items-center justify-center shrink-0 text-red-300/80 hover:text-red-300"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <input
          value={newSetupName}
          onChange={(e) => setNewSetupName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addSetup();
            }
          }}
          placeholder={t('اسم ستاپ جدید…', 'New setup name…')}
          aria-label={t('اسم ستاپ جدید', 'New setup name')}
          className={`flex-1 min-w-0 rounded-2xl px-4 py-3 text-sm ${inputCls}`}
        />
        <button
          type="button"
          onClick={addSetup}
          className={`shrink-0 flex items-center gap-1.5 rounded-2xl px-4 py-3 text-sm font-black ${primaryBtn}`}
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          {t('افزودن ستاپ', 'Add setup')}
        </button>
      </div>
      {setupsError && (
        <p className="text-xs font-bold text-red-300" role="alert">
          {setupsError}
        </p>
      )}
    </div>
  );

  const settingsSectionTitle = (title: string) => (
    <h4 className="text-sm font-black text-white pt-1">{title}</h4>
  );

  const settingsModal = settingsOpen && (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSettingsOpen(false);
      }}
    >
      <div
        className={`w-full max-w-md rounded-[30px] p-6 max-h-[88vh] overflow-y-auto space-y-4 ${cardStrong}`}
        role="dialog"
        aria-label={t('تنظیمات کلی ژورنال', 'Journal settings')}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black text-white">
            {t('تنظیمات کلی', 'Settings')}
          </h3>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
            aria-label={t('بستن', 'Close')}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <p className="-mt-2 text-[11px] font-bold text-white/45">
          {t(
            'تغییر حساب و ستاپ همان لحظه ذخیره می‌شود.',
            'Account and setup changes save right away.'
          )}
        </p>

        {settingsSectionTitle(t('تنظیمات حساب‌ها', 'Account settings'))}
        {renderAccountsManager()}

        {settingsSectionTitle(t('تنظیمات ستاپ‌ها', 'Setup settings'))}
        {renderSetupsManager()}
      </div>
    </div>
  );

  // Challenge settings live inside the challenge-map section itself.
  const challengeSettingsModal = challengeSettingsOpen && (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) setChallengeSettingsOpen(false);
      }}
    >
      <form
        className={`w-full max-w-md rounded-[30px] p-6 max-h-[88vh] overflow-y-auto space-y-4 ${cardStrong}`}
        aria-label={t('تنظیمات نقشه‌ی چالش', 'Challenge map settings')}
        onSubmit={(e) => {
          e.preventDefault();
          // Only the starting balance is required. A limit left empty
          // means this challenge has no such limit: it is saved as
          // null and its section disappears from the challenge map.
          const initialBalance = parseSignedInput(settingsDraft.initialBalance);
          const optionalLimit = (raw: string) =>
            raw.trim() === '' ? null : parseSignedInput(raw);
          const target = optionalLimit(settingsDraft.target);
          const maxDrawdown = optionalLimit(settingsDraft.maxDrawdown);
          const dailyDrawdown = optionalLimit(settingsDraft.dailyDrawdown);
          const badLimit = (value: number | null, raw: string) =>
            raw.trim() !== '' && (value === null || value <= 0);
          if (
            initialBalance === null ||
            initialBalance <= 0 ||
            badLimit(target, settingsDraft.target) ||
            badLimit(maxDrawdown, settingsDraft.maxDrawdown) ||
            badLimit(dailyDrawdown, settingsDraft.dailyDrawdown)
          ) {
            setSettingsError(
              t(
                'موجودی شروع باید عدد مثبت باشد؛ هر حدی را هم که وارد می‌کنی باید عدد مثبت باشد، یا خالی بماند.',
                'The starting balance must be a positive number; each limit you enter must be positive too, or left empty.'
              )
            );
            return;
          }
          saveChallenge({
            initialBalance,
            target,
            maxDrawdown,
            dailyDrawdown,
            dailyMode: settingsDailyMode,
            percentMode: true
          });
          setChallengeSettingsOpen(false);
        }}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black text-white">
            {t(
              `تنظیمات نقشه‌ی چالش • ${activeAccount.name}`,
              `Challenge map settings • ${activeAccount.name}`
            )}
          </h3>
          <button
            type="button"
            onClick={() => setChallengeSettingsOpen(false)}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
            aria-label={t('بستن', 'Close')}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <p className="-mt-2 text-[11px] font-bold leading-5 text-white/45">
          {t(
            'لازم نیست همه قسمت‌ها را پر کنی؛ هر حدی که این چالش ندارد را خالی بگذار تا بخشش نمایش داده نشود.',
            'You do not have to fill every field; leave any limit this challenge does not have empty and its section will not be shown.'
          )}
        </p>
        {(
          [
            ['initialBalance', t('موجودی شروع (دلار)', 'Starting balance (dollars)')],
            ['target', t('هدف سود (درصد)', 'Profit target (percent)')],
            ['maxDrawdown', t('حداکثر افت کل (درصد)', 'Max total drawdown (percent)')],
            ['dailyDrawdown', t('حداکثر افت روزانه (درصد)', 'Max daily drawdown (percent)')]
          ] as Array<[keyof typeof settingsDraft, string]>
        ).map(([key, label]) => (
          <div key={key}>
            <label htmlFor={`challenge-${key}`} className={fieldLabel}>
              {label}
            </label>
            <input
              id={`challenge-${key}`}
              aria-label={label}
              inputMode="decimal"
              dir="ltr"
              placeholder={
                key === 'initialBalance'
                  ? undefined
                  : t('خالی = بدون حد', 'Empty = no limit')
              }
              value={settingsDraft[key]}
              onChange={(e) =>
                setSettingsDraft((prev) => ({ ...prev, [key]: e.target.value }))
              }
              className={`${fieldInput} text-center`}
            />
          </div>
        ))}
        {settingsDraft.dailyDrawdown.trim() !== '' && (
        <div>
          <p className={fieldLabel}>
            {t(
              'افت روزانه از کدام موجودی حساب شود؟',
              'Daily drawdown counted from which balance?'
            )}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  id: 'daily' as const,
                  label: 'daily',
                  desc: t(
                    'درصد از موجودی شروع هر روز',
                    'Percent of each day’s starting balance'
                  )
                },
                {
                  id: 'initial' as const,
                  label: t('موجودی شروع', 'Starting balance'),
                  desc: t(
                    'درصد از موجودی شروع چالش',
                    'Percent of the challenge starting balance'
                  )
                }
              ]
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={settingsDailyMode === option.id}
                aria-label={option.label}
                onClick={() => setSettingsDailyMode(option.id)}
                className={`rounded-2xl px-3 py-3 text-start border transition ${
                  settingsDailyMode === option.id
                    ? 'bg-[#1D4ED8]/20 border-[#3B82F6] text-white'
                    : 'bg-[#161B26] border-white/[0.12] text-white/70 hover:text-white'
                }`}
              >
                <span dir="ltr" className="block text-sm font-black">
                  {option.label}
                </span>
                <span className="block text-[11px] font-medium text-white/50 mt-1 leading-relaxed">
                  {option.desc}
                </span>
              </button>
            ))}
          </div>
        </div>
        )}
        {settingsError && (
          <p className="text-xs font-bold text-red-300" role="alert">
            {settingsError}
          </p>
        )}
        <button
          type="submit"
          className={`w-full py-3.5 rounded-2xl text-sm font-black ${primaryBtn}`}
        >
          {t('ذخیره تنظیمات چالش', 'Save challenge settings')}
        </button>
      </form>
    </div>
  );

  // Each setup's gear opens its own checklist.
  const setupChecklistModal = setupChecklistSetup && (
    <div
      className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSetupChecklistSetup(null);
      }}
    >
      <div
        className={`w-full max-w-md rounded-[30px] p-6 max-h-[88vh] overflow-y-auto space-y-4 ${cardStrong}`}
        role="dialog"
        aria-label={t(
          `چک‌لیست ستاپ ${setupChecklistSetup}`,
          `Setup checklist ${setupChecklistSetup}`
        )}
      >
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-[#1D4ED8]/25 border border-[#3B82F6]/40 flex items-center justify-center shrink-0">
            <ListChecks className="w-[18px] h-[18px] text-[#93C5FD]" aria-hidden="true" />
          </span>
          <h3 className="flex-1 min-w-0 text-base font-black text-white break-words">
            {t(
              `چک‌لیست ستاپ • ${setupChecklistSetup}`,
              `Setup checklist • ${setupChecklistSetup}`
            )}
          </h3>
          <button
            type="button"
            onClick={() => setSetupChecklistSetup(null)}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
            aria-label={t('بستن', 'Close')}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2">
          {(journalSettings.setupChecklists[setupChecklistSetup] || []).length ===
            0 && (
            <p className="text-xs font-bold text-white/40 text-center py-2">
              {t(
                'هنوز موردی برای این ستاپ نیست؛ اولین مورد را اضافه کن.',
                'No items for this setup yet; add the first one.'
              )}
            </p>
          )}
          {(journalSettings.setupChecklists[setupChecklistSetup] || []).map(
            (item) => (
              <div
                key={item.id}
                className="flex items-center gap-2 rounded-2xl bg-[#11151F] border border-white/[0.08] p-2"
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={item.done}
                  aria-label={t(
                    `تیک ${item.text}`,
                    `Check ${item.text}`
                  )}
                  onClick={() =>
                    saveSetupChecklist(
                      setupChecklistSetup,
                      (journalSettings.setupChecklists[setupChecklistSetup] || []).map(
                        (row) =>
                          row.id === item.id ? { ...row, done: !row.done } : row
                      )
                    )
                  }
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition ${
                    item.done
                      ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                      : 'bg-[#161B26] border-white/[0.15] text-transparent hover:text-white/40'
                  }`}
                >
                  <Check className="w-5 h-5" aria-hidden="true" />
                </button>
                <input
                  key={`${item.id}-${item.text}`}
                  defaultValue={item.text}
                  aria-label={t(
                    `متن چک‌لیست ${item.text}`,
                    `Checklist item ${item.text}`
                  )}
                  onBlur={(e) => {
                    const text = e.target.value.trim().slice(0, 300);
                    if (!text) {
                      e.target.value = item.text;
                      return;
                    }
                    if (text !== item.text) {
                      saveSetupChecklist(
                        setupChecklistSetup,
                        (journalSettings.setupChecklists[setupChecklistSetup] || []).map(
                          (row) => (row.id === item.id ? { ...row, text } : row)
                        )
                      );
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  className={`flex-1 min-w-0 rounded-xl px-3 py-2.5 text-sm font-bold ${inputCls} ${
                    item.done ? 'line-through opacity-60' : ''
                  }`}
                />
                <button
                  type="button"
                  aria-label={t(
                    `حذف مورد ${item.text}`,
                    `Delete item ${item.text}`
                  )}
                  onClick={() =>
                    saveSetupChecklist(
                      setupChecklistSetup,
                      (journalSettings.setupChecklists[setupChecklistSetup] || []).filter(
                        (row) => row.id !== item.id
                      )
                    )
                  }
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-red-300/80 hover:text-red-300 hover:bg-red-500/10"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            value={newChecklistText}
            onChange={(e) => setNewChecklistText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addChecklistItem(setupChecklistSetup);
              }
            }}
            placeholder={t('مورد جدید چک‌لیست…', 'New checklist item…')}
            aria-label={t('مورد جدید چک‌لیست', 'New checklist item')}
            className={`flex-1 min-w-0 rounded-2xl px-4 py-3 text-sm ${inputCls}`}
          />
          <button
            type="button"
            onClick={() => addChecklistItem(setupChecklistSetup)}
            className={`shrink-0 flex items-center gap-1.5 rounded-2xl px-4 py-3 text-sm font-black ${primaryBtn}`}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {t('افزودن', 'Add')}
          </button>
        </div>
        {(journalSettings.setupChecklists[setupChecklistSetup] || []).some(
          (item) => item.done
        ) && (
          <button
            type="button"
            onClick={() =>
              saveSetupChecklist(
                setupChecklistSetup,
                (journalSettings.setupChecklists[setupChecklistSetup] || []).map(
                  (item) => ({ ...item, done: false })
                )
              )
            }
            className="w-full py-2.5 rounded-2xl bg-[#161B26] border border-white/[0.1] text-xs font-black text-white/70 hover:text-white"
          >
            {t('برداشتن همه تیک‌ها', 'Uncheck all')}
          </button>
        )}
        {setupsError && (
          <p className="text-xs font-bold text-red-300" role="alert">
            {setupsError}
          </p>
        )}
      </div>
    </div>
  );


  // Full trade details, opened by tapping a trade in the list: every
  // field plus the photo and voice note, centered, closed with ×.
  const detailTrade = detailTradeId
    ? allEntries.find((x) => x.id === detailTradeId) || null
    : null;
  // Trade details, opened by tapping a trade: each part in its own
  // clean box — مشخصات اصلی ترید، سیستم، روانشناسی، ثبت اطلاعات — and a
  // box only appears when it has something in it.
  const detailBoxCls =
    'rounded-[22px] bg-[#0E1118] border border-white/[0.09] p-4 space-y-3';
  const detailBoxTitleCls = 'text-[13px] font-black text-[#93C5FD]';
  const tradeDetailModal = detailTrade && (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) setDetailTradeId(null);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t(
          `اطلاعات معامله ${detailTrade.symbol}`,
          `Trade details ${detailTrade.symbol}`
        )}
        className={`w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain touch-pan-y rounded-[28px] p-5 space-y-3 ${cardStrong}`}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-1">
          <SymbolFlags symbol={detailTrade.symbol} />
          <span
            dir="ltr"
            className="min-w-0 text-lg font-black text-white break-words"
          >
            {detailTrade.symbol.toUpperCase()}
          </span>
          <BuySellChip direction={detailTrade.direction} />
          {(detailTrade.status === 'open' ||
            detailTrade.status === 'breakeven') && (
            <span
              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-black ${statusMeta[detailTrade.status].cls}`}
            >
              {t(statusMeta[detailTrade.status].fa, statusMeta[detailTrade.status].en)}
            </span>
          )}
          <button
            type="button"
            onClick={() => setDetailTradeId(null)}
            className="ms-auto w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
            aria-label={t('بستن', 'Close')}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <section
          aria-label={t('مشخصات اصلی ترید', 'Main trade details')}
          className={detailBoxCls}
        >
          <h3 className={detailBoxTitleCls}>
            {t('مشخصات اصلی ترید', 'Main trade details')}
          </h3>
          <div className="space-y-2 text-xs font-bold">
            {(
              [
                [
                  t('تاریخ', 'Date'),
                  `${dateLabel(detailTrade.date)}${detailTrade.time ? `، ${timeLabel(detailTrade.time)}` : ''}`
                ],
                detailTrade.session
                  ? [
                      t('سشن', 'Session'),
                      isEn
                        ? SESSION_EN[detailTrade.session] || detailTrade.session
                        : detailTrade.session
                    ]
                  : null,
                detailTrade.lot !== undefined
                  ? [
                      t('حجم', 'Volume'),
                      t(`${num(detailTrade.lot, 4)} لات`, `${num(detailTrade.lot, 4)} lots`)
                    ]
                  : null
              ] as Array<[string, string] | null>
            )
              .filter((row): row is [string, string] => Boolean(row))
              .map(([label, value]) => (
                <p key={label} className="flex items-baseline justify-between gap-3">
                  <span className="text-white/45 shrink-0">{label}</span>
                  <span dir="auto" className="text-end font-black text-white/90 break-words">
                    {value}
                  </span>
                </p>
              ))}
            {detailTrade.commission !== undefined &&
              detailTrade.pnl !== undefined && (
                <>
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="text-white/45 shrink-0">
                      {t('سود/ضرر', 'Profit/loss')}
                    </span>
                    <span dir="ltr" className="font-black text-white/90">
                      {money(detailTrade.pnl + detailTrade.commission)}
                    </span>
                  </p>
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="text-white/45 shrink-0">
                      {t('کمیسیون', 'Commission')}
                    </span>
                    <span dir="ltr" className="font-black text-white/90">
                      {money(-detailTrade.commission)}
                    </span>
                  </p>
                </>
              )}
            <p className="flex items-baseline justify-between gap-3">
              <span className="text-white/45 shrink-0">
                {detailTrade.commission !== undefined
                  ? t('نتیجه خالص', 'Net result')
                  : t('نتیجه', 'Result')}
              </span>
              <span
                dir="ltr"
                className={`text-sm font-black ${
                  detailTrade.pnl === undefined
                    ? 'text-white/40'
                    : pnlCls(detailTrade.pnl)
                }`}
              >
                {detailTrade.pnl === undefined ? '—' : money(detailTrade.pnl)}
              </span>
            </p>
          </div>
        </section>

        {(setupsOf(detailTrade).length > 0 ||
          (detailTrade.checklist && detailTrade.checklist.length > 0)) && (
          <section aria-label={t('سیستم', 'System')} className={detailBoxCls}>
            <h3 className={detailBoxTitleCls}>{t('سیستم', 'System')}</h3>
            {setupsOf(detailTrade).length > 0 && (
              <p className="flex items-baseline justify-between gap-3 text-xs font-bold">
                <span className="text-white/45 shrink-0">{t('ستاپ', 'Setup')}</span>
                <span dir="auto" className="text-end font-black text-white/90 break-words">
                  {setupsOf(detailTrade).join('، ')}
                </span>
              </p>
            )}
            {detailTrade.checklist &&
              detailTrade.checklist.length > 0 &&
              (() => {
                // Each checklist in its own box inside سیستم: the
                // setup checklist (one box per setup), then
                // چک‌لیست‌های مهم and the plain چک‌لیست. Older items
                // without a group are setup items.
                const items = detailTrade.checklist;
                const setupItems = items.filter(
                  (item) => !item.group || item.group === 'setup'
                );
                const setupNameOf = (item: SetupChecklistItem) =>
                  item.setup || setupsOf(detailTrade)[0] || '';
                const setupNames = [
                  ...new Set(setupItems.map(setupNameOf))
                ];
                const groups: Array<{
                  key: string;
                  title: string;
                  subtitle?: string;
                  items: SetupChecklistItem[];
                }> = [
                  ...setupNames.map((name) => ({
                    key: `setup-${name}`,
                    title: t('چک‌لیست ستاپ', 'Setup checklist'),
                    subtitle: name || undefined,
                    items: setupItems.filter(
                      (item) => setupNameOf(item) === name
                    )
                  })),
                  {
                    key: 'important',
                    title: t('چک‌لیست‌های مهم', 'Important checklists'),
                    items: items.filter((item) => item.group === 'important')
                  },
                  {
                    key: 'general',
                    title: t('چک‌لیست', 'Checklist'),
                    items: items.filter((item) => item.group === 'general')
                  }
                ].filter((group) => group.items.length > 0);
                return (
                  <div className="space-y-2.5">
                    {groups.map((group) => (
                      <div
                        key={group.key}
                        className="rounded-2xl bg-[#161B26] border border-white/[0.08] p-3 space-y-1.5"
                      >
                        <p className="flex items-baseline gap-2 text-xs font-black text-white/70">
                          <span>{group.title}</span>
                          {group.subtitle && (
                            <span
                              dir="auto"
                              className="min-w-0 break-words text-[#93C5FD]"
                            >
                              {group.subtitle}
                            </span>
                          )}
                          <span className="ms-auto shrink-0 font-bold text-white/45">
                            {count(
                              group.items.filter((item) => item.done).length
                            )}
                            {' / '}
                            {count(group.items.length)}
                          </span>
                        </p>
                        {group.items.map((item) => (
                          <p
                            key={item.id}
                            className="flex items-start gap-2 text-xs font-bold text-white/75"
                          >
                            <span
                              className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                                item.done ? 'bg-[#34D399]' : 'bg-white/35'
                              }`}
                              aria-hidden="true"
                            />
                            <span dir="auto" className="break-words">
                              {item.text}
                            </span>
                          </p>
                        ))}
                      </div>
                    ))}
                  </div>
                );
              })()}
          </section>
        )}

        {(detailTrade.psychology?.mood ||
          detailTrade.psychology?.focus ||
          (detailTrade.psychology?.answers &&
            Object.keys(detailTrade.psychology.answers).length > 0)) && (
          <section
            aria-label={t('روانشناسی', 'Psychology')}
            className={detailBoxCls}
          >
            <h3 className={detailBoxTitleCls}>{t('روانشناسی', 'Psychology')}</h3>
            {(detailTrade.psychology?.mood || detailTrade.psychology?.focus) && (
              <div className="space-y-2 text-xs font-bold">
                {detailTrade.psychology?.mood && (
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="text-white/45 shrink-0">{t('حال', 'Mood')}</span>
                    <span dir="auto" className="text-end font-black text-white/90 break-words">
                      {(() => {
                        const mood = PSYCHOLOGY_MOODS.find(
                          (m) => m.key === detailTrade.psychology?.mood
                        );
                        return mood
                          ? t(mood.fa, mood.en)
                          : detailTrade.psychology.mood;
                      })()}
                    </span>
                  </p>
                )}
                {detailTrade.psychology?.focus ? (
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="text-white/45 shrink-0">{t('تمرکز', 'Focus')}</span>
                    <span className="text-end font-black text-white/90">
                      {count(detailTrade.psychology.focus)} / {count(5)}
                    </span>
                  </p>
                ) : null}
              </div>
            )}
            {detailTrade.psychology?.answers &&
              Object.keys(detailTrade.psychology.answers).length > 0 && (
                <div className="space-y-1.5">
                  {Object.entries(detailTrade.psychology.answers).map(
                    ([key, answer]) => {
                      const question = journalSettings.psychologyQuestions.find(
                        (q) => q.key === key
                      );
                      return (
                        <p
                          key={key}
                          className="flex items-baseline gap-2 text-xs font-bold text-white/75"
                        >
                          <span dir="auto" className="flex-1 break-words">
                            {question ? t(question.fa, question.en) : key}
                          </span>
                          <span className={answer ? 'text-[#34D399]' : 'text-[#F87171]'}>
                            {answer ? t('بله', 'Yes') : t('نه', 'No')}
                          </span>
                        </p>
                      );
                    }
                  )}
                </div>
              )}
          </section>
        )}

        {(detailTrade.note ||
          (detailTrade.tags && detailTrade.tags.length > 0) ||
          tradePhotos(detailTrade).length > 0 ||
          detailTrade.voice) && (
          <section
            aria-label={t('ثبت اطلاعات', 'Recorded info')}
            className={detailBoxCls}
          >
            <h3 className={detailBoxTitleCls}>{t('ثبت اطلاعات', 'Recorded info')}</h3>
            {detailTrade.note && (
              <div className="space-y-1">
                <p className="text-xs font-black text-white/45">
                  {t('یادداشت', 'Note')}
                </p>
                <p className="text-sm font-bold text-white/80 break-words whitespace-pre-wrap leading-6">
                  {detailTrade.note}
                </p>
              </div>
            )}
            {detailTrade.tags && detailTrade.tags.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-black text-white/45">{t('تگ', 'Tags')}</p>
                <p className="flex flex-wrap gap-1.5">
                  {detailTrade.tags.map((tag) => (
                    <span
                      key={tag}
                      dir="auto"
                      className="rounded-full bg-[#1D4ED8]/20 border border-[#3B82F6]/35 px-2.5 py-0.5 text-[11px] font-black text-[#93C5FD]"
                    >
                      {tag}
                    </span>
                  ))}
                </p>
              </div>
            )}
            {/* The chart photos stay down here in ثبت اطلاعات. */}
            {tradePhotos(detailTrade).length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-black text-white/45">
                  {t('عکس‌ها', 'Photos')} ({tradePhotos(detailTrade).length})
                </p>
                <div className={
                  tradePhotos(detailTrade).length === 1
                    ? ''
                    : 'grid grid-cols-3 gap-2'
                }>
                  {tradePhotos(detailTrade).map((src, i) =>
                    photoBroken[`${detailTrade.id}-${i}`] ? (
                      <p
                        key={i}
                        className="rounded-2xl border border-white/[0.1] bg-black/40 px-3 py-3 text-[11px] font-bold leading-5 text-white/60"
                      >
                        {t(
                          'این عکس نمایش داده نمی‌شود؛ از ویرایش دوباره اضافه‌اش کن.',
                          'This photo cannot be shown; add it again from Edit.'
                        )}
                      </p>
                    ) : (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setPhotoFull(i)}
                        aria-label={t('نمایش کامل عکس', 'View photo full screen')}
                        className="block w-full cursor-pointer"
                      >
                        <img
                          src={src}
                          alt={t(
                            `عکس معامله ${detailTrade.symbol} ${i + 1}`,
                            `Trade photo ${detailTrade.symbol} ${i + 1}`
                          )}
                          decoding="async"
                          onError={() =>
                            setPhotoBroken((prev) => ({
                              ...prev,
                              [`${detailTrade.id}-${i}`]: true
                            }))
                          }
                          className={
                            tradePhotos(detailTrade).length === 1
                              ? 'mx-auto w-auto max-w-full max-h-[45dvh] object-contain rounded-[22px] border border-white/[0.1] bg-black/40'
                              : 'w-full h-24 object-cover rounded-2xl border border-white/[0.1] bg-black/40'
                          }
                        />
                      </button>
                    )
                  )}
                </div>
              </div>
            )}
            {detailTrade.voice && (
              <div className="space-y-1.5">
                <p className="text-xs font-black text-white/45">{t('ویس', 'Voice')}</p>
                <audio
                  controls
                  src={detailTrade.voice}
                  aria-label={t(
                    `ویس معامله ${detailTrade.symbol}`,
                    `Voice note ${detailTrade.symbol}`
                  )}
                  className="w-full h-10"
                />
              </div>
            )}
          </section>
        )}

        <button
          type="button"
          disabled={telegramSendingId === detailTrade.id}
          onClick={() => void sendEntryToTelegram(detailTrade, true)}
          className="w-full py-3 rounded-2xl bg-[#1D4ED8]/15 border border-[#3B82F6]/40 text-[#93C5FD] text-sm font-black flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {telegramSendingId === detailTrade.id && (
            <span className="w-3.5 h-3.5 rounded-full border-2 border-[#93C5FD]/30 border-t-[#93C5FD] animate-spin shrink-0" />
          )}
          {telegramSendingId === detailTrade.id
            ? t('در حال ارسال به تلگرام…', 'Sending to Telegram…')
            : t('ارسال به کانال تلگرام', 'Send to Telegram channel')}
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setDetailTradeId(null);
              openEdit(detailTrade);
            }}
            className={`flex-1 py-3 rounded-2xl text-sm font-black flex items-center justify-center gap-1.5 ${primaryBtn}`}
          >
            <Pencil className="w-4 h-4" aria-hidden="true" />
            {t('ویرایش', 'Edit')}
          </button>
          <button
            type="button"
            onClick={() => {
              if (confirmDeleteId === detailTrade.id) {
                deleteEntry(detailTrade.id);
                setDetailTradeId(null);
              } else {
                setConfirmDeleteId(detailTrade.id);
              }
            }}
            className={`px-4 py-3 rounded-2xl border text-sm font-black flex items-center justify-center gap-1.5 ${
              confirmDeleteId === detailTrade.id
                ? 'bg-red-500/25 border-red-400/60 text-red-200'
                : 'bg-red-500/10 border-red-500/25 text-red-300'
            }`}
            aria-label={t(
              `حذف معامله ${detailTrade.symbol}`,
              `Delete trade ${detailTrade.symbol}`
            )}
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            {confirmDeleteId === detailTrade.id
              ? t('حذف شود؟', 'Delete?')
              : t('حذف', 'Delete')}
          </button>
        </div>
      </div>
    </div>
  );

  const detailPhotos = detailTrade ? tradePhotos(detailTrade) : [];
  const photoOverlay = photoFull !== null && detailPhotos.length > 0 && (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('عکس معامله', 'Trade photo')}
      className="fixed inset-0 z-[60] bg-black/95"
    >
      <div
        className="flex h-full overflow-x-auto snap-x snap-mandatory"
        dir="ltr"
        ref={(el) => {
          if (el && photoFull !== null && !el.dataset.scrolled) {
            el.dataset.scrolled = '1';
            el.scrollLeft = photoFull * el.clientWidth;
          }
        }}
        onScroll={(e) => {
          const el = e.currentTarget;
          const i = Math.round(Math.abs(el.scrollLeft) / el.clientWidth);
          if (i !== photoFull && i >= 0 && i < detailPhotos.length)
            setPhotoFull(i);
        }}
      >
        {detailPhotos.map((src, i) => (
          <div
            key={i}
            className="snap-center shrink-0 w-full h-full flex items-center justify-center p-3"
            onClick={() => setPhotoFull(null)}
          >
            <img
              src={src}
              alt={t(
                `عکس معامله ${detailTrade?.symbol || ''} ${i + 1}`,
                `Trade photo ${detailTrade?.symbol || ''} ${i + 1}`
              )}
              decoding="async"
              className="max-w-full max-h-full object-contain rounded-2xl"
            />
          </div>
        ))}
      </div>
      {detailPhotos.length > 1 && (
        <span className="absolute bottom-5 start-1/2 -translate-x-1/2 rounded-full bg-white/10 border border-white/20 px-3 py-1 text-xs font-black text-white">
          {photoFull + 1} / {detailPhotos.length}
        </span>
      )}
      <button
        type="button"
        aria-label={t('بستن عکس', 'Close photo')}
        onClick={() => setPhotoFull(null)}
        className="absolute top-4 end-4 w-10 h-10 rounded-full bg-white/10 border border-white/20 flex items-center justify-center text-white"
      >
        <X className="w-5 h-5" aria-hidden="true" />
      </button>
    </div>
  );

  const accountsModal = accountsOpen && (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAccountsOpen(false);
      }}
    >
      <div
        className={`w-full max-w-md rounded-[30px] p-6 max-h-[88vh] overflow-y-auto space-y-4 ${cardStrong}`}
        role="dialog"
        aria-label={t('حساب‌ها', 'Accounts')}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black text-white">
            {t('حساب‌ها', 'Accounts')}
          </h3>
          <button
            type="button"
            onClick={() => setAccountsOpen(false)}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
            aria-label={t('بستن', 'Close')}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <p className="-mt-2 text-[11px] font-bold text-white/45">
          {t(
            'آمار ژورنال برای حساب انتخاب‌شده حساب می‌شود.',
            'Journal stats are computed for the selected account.'
          )}
        </p>
        {renderAccountsManager(() => setAccountsOpen(false))}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {telegramToast && (
        <div
          role="status"
          className={`rounded-2xl px-4 py-3 text-xs font-bold leading-relaxed border ${
            telegramToast.ok
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/15 border-red-500/30 text-red-300'
          }`}
        >
          {telegramToast.text}
        </div>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#11151F] border border-white/[0.09] text-sm font-bold text-white/85 hover:text-white"
          aria-label={t('ژورنال', 'Journal')}
        >
          <ChevronRight
            className={`w-4 h-4 ${isEn ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
          <span>{t('ژورنال', 'Journal')}</span>
        </button>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => setAccountsOpen(true)}
          aria-label={t(
            `حساب‌ها • ${activeAccount.name}`,
            `Accounts • ${activeAccount.name}`
          )}
          className="h-11 min-w-[96px] max-w-[170px] rounded-2xl bg-[#11151F] border border-white/[0.09] px-3 flex items-center gap-1.5 text-sm font-black text-white/90 hover:text-white hover:border-[#3B82F6]/60 transition"
        >
          <Wallet className="w-4 h-4 shrink-0 text-[#93C5FD]" aria-hidden="true" />
          <span dir="auto" className="flex-1 min-w-0 truncate text-start">
            {activeAccount.name}
          </span>
          <ChevronDown className="w-3.5 h-3.5 shrink-0 text-white/50" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label={t('تنظیمات کلی ژورنال', 'Journal settings')}
          className="w-11 h-11 rounded-2xl bg-[#11151F] border border-white/[0.09] flex items-center justify-center text-white/80 hover:text-white hover:border-[#3B82F6]/60 transition shrink-0"
        >
          <Settings className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* Big challenge outcome: shown on every journal tab as soon as
          the daily/total loss limit is crossed or the target is done. */}
      {(challengeFailedDaily || challengeFailedTotal || challengePassed) && (
        <div
          role="alert"
          className={`rounded-[26px] border-2 px-5 py-6 text-center ${
            challengePassed
              ? 'border-emerald-400/60 bg-emerald-400/[0.13]'
              : 'border-red-400/60 bg-red-500/[0.14]'
          }`}
        >
          <span
            className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full border-2 ${
              challengePassed
                ? 'border-emerald-300/70 bg-emerald-400/20 text-emerald-200'
                : 'border-red-300/70 bg-red-500/20 text-red-200'
            }`}
            aria-hidden="true"
          >
            {challengePassed ? (
              <Check className="h-8 w-8 stroke-[3]" />
            ) : (
              <X className="h-8 w-8 stroke-[3]" />
            )}
          </span>
          <p
            className={`mt-3 text-[27px] font-black leading-9 ${
              challengePassed ? 'text-emerald-200' : 'text-red-200'
            }`}
          >
            {challengePassed
              ? t('چالش شما پاس شد', 'Your challenge is passed')
              : t('چالش شما رد شد', 'Your challenge is failed')}
          </p>
          <p className="mt-1.5 text-sm font-bold leading-6 text-white/75">
            {challengePassed
              ? t(
                  'تارگت چالش کامل شد.',
                  'The challenge target is complete.'
                )
              : challengeFailedDaily && challengeFailedTotal
                ? t(
                    'از حد ضرر روزانه و حد ضرر کلی رد شدی.',
                    'You crossed both the daily and the total loss limit.'
                  )
                : challengeFailedDaily
                  ? t(
                      'از حد ضرر روزانه رد شدی.',
                      'You crossed the daily loss limit.'
                    )
                  : t(
                      'از حد ضرر کلی رد شدی.',
                      'You crossed the total loss limit.'
                    )}
          </p>
        </div>
      )}

      {!setupsView && (
      <div
        className="grid grid-cols-2 gap-2 rounded-[22px] bg-[#0E1118] border border-white/[0.09] p-1.5"
        role="tablist"
        aria-label={t('بخش‌های ژورنال', 'Journal sections')}
      >
        {(
          [
            { id: 'dashboard', fa: 'داشبورد', en: 'Dashboard' },
            { id: 'trades', fa: 'معاملات', en: 'Trades' }
          ] as const
        ).map((option) => (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={tab === option.id}
            onClick={() => setTab(option.id)}
            className={`py-2.5 rounded-2xl text-sm font-black transition ${
              tab === option.id
                ? 'bg-[#1D4ED8] text-white shadow-lg shadow-[#1D4ED8]/30'
                : 'text-white/60 hover:text-white'
            }`}
          >
            {t(option.fa, option.en)}
          </button>
        ))}
      </div>
      )}

      {!setupsView && (
      <button
        type="button"
        onClick={openNew}
        className={`w-full h-14 rounded-[24px] flex items-center justify-center gap-2 text-sm font-black ${primaryBtn}`}
        aria-label={t('ثبت معامله جدید', 'New trade')}
      >
        <Plus className="w-6 h-6 stroke-[2.5]" aria-hidden="true" />
        {t('ثبت معامله', 'Add trade')}
      </button>
      )}

      {setupsView
        ? setupsDashboard
        : tab === 'dashboard'
          ? dashboard
          : tradesTab}
      {formModal}
      {settingsModal}
      {challengeSettingsModal}
      {setupChecklistModal}
      {accountsModal}
      {tradeDetailModal}
      {photoOverlay}
    </div>
  );
}
