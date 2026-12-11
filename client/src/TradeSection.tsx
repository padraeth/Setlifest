import { useEffect, useMemo, useRef, useState } from 'react';
import {
ChevronRight,
Clock,
Funnel,
Newspaper,
NotebookPen
} from 'lucide-react';
import { api } from './api';
import TradeJournal from './TradeJournal';
import TradeTime from './TradeTime';

// ترید (home tab): three sections — ژورنال (the user's own trade journal,
// persisted with the rest of the app data), زمان (a 24-hour session ring
// for the New York / London Close / Asia / London windows plus a market
// tab, computed from New York time so daylight-saving shifts apply
// automatically) and خبر (the Forex Factory economic calendar from the
// getForexCalendar server action, shown in New York time with the next
// important event, day chips and one فیلتر panel; cached locally and
// refreshed automatically every 12 hours — no manual refresh button).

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
  pnl?: number; // dollars, signed
  setup?: string; // first setup, kept as a mirror for older readers
  setups?: string[]; // every setup chosen for this trade
  checklist?: TradeChecklistItem[]; // this trade's own checklist snapshot
  psychology?: TradePsychology;
  tags?: string[];
  note?: string;
  image?: string; // chart photo, downscaled data URL
  voice?: string; // voice note, data URL
  voiceDuration?: number; // seconds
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
  const pattern =
    kind === 'image'
      ? /^data:image\/[a-z0-9.+-]+(;charset=[a-z0-9-]+)?;base64,[A-Za-z0-9+/=]+$/i
      : /^data:audio\/[a-z0-9.+-]+(;codecs=[a-z0-9.,-]+)?;base64,[A-Za-z0-9+/=]+$/i;
  return pattern.test(raw) ? raw : undefined;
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
      image: normalizeMediaDataUrl(x.image, 'image', 2_000_000),
      voice: normalizeMediaDataUrl(x.voice, 'audio', 4_000_000),
      voiceDuration:
        finiteNumber(x.voiceDuration) !== undefined &&
        Number(x.voiceDuration) > 0
          ? Math.min(3600, Math.round(Number(x.voiceDuration)))
          : undefined
    }));
}

const card =
  'bg-[#0E1118] border border-white/[0.09] shadow-[0_14px_34px_rgba(0,0,0,0.55)]';
const primaryBtn =
  'bg-[#1D4ED8] hover:bg-[#2563EB] active:scale-[0.98] text-white shadow-lg shadow-[#1D4ED8]/30 transition-all';

export default function TradeSection({
  isEn,
  entries,
  onChange,
  onBack,
  onSectionChange,
  initialSection = 'hub'
}: {
  isEn: boolean;
  entries: TradeJournalEntry[];
  onChange: (next: TradeJournalEntry[]) => void;
  onBack: () => void;
  onSectionChange: (section: TradeSectionId) => void;
  // Deep link from the 1×1 shortcut widget / 5×3 trade widget: open
  // straight on ژورنال, زمان or خبر instead of the hub.
  initialSection?: TradeSectionId;
}) {
  const [section, setSection] = useState<TradeSectionId>(initialSection);
  const t = (fa: string, en: string) => (isEn ? en : fa);

  useEffect(() => {
    onSectionChange(section);
  }, [section, onSectionChange]);

  const BackIcon = (
    <ChevronRight className={`w-4 h-4 ${isEn ? 'rotate-180' : ''}`} />
  );
  const backButton = (label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#11151F] border border-white/[0.09] text-sm font-bold text-white/85 hover:text-white"
      aria-label={label}
    >
      {BackIcon}
      <span>{label}</span>
    </button>
  );

  if (section === 'journal') {
    // The journal renders its own header row: ژورنال back button, then the
    // accounts box and the general-settings gear on the opposite side.
    return (
      <TradeJournal
        isEn={isEn}
        entries={entries}
        onChange={onChange}
        onBack={() => setSection('hub')}
      />
    );
  }
  if (section === 'time') {
    return (
      <div className="space-y-4">
        {backButton(t('زمان', 'Time'), () => setSection('hub'))}
        <TradeTime isEn={isEn} />
      </div>
    );
  }
  if (section === 'news') {
    return (
      <div className="space-y-4">
        {backButton(t('خبر', 'News'), () => setSection('hub'))}
        <TradeNews isEn={isEn} />
      </div>
    );
  }

  const boxes = [
    {
      id: 'journal' as const,
      title: t('ژورنال', 'Journal'),
      icon: NotebookPen
    },
    { id: 'time' as const, title: t('زمان', 'Time'), icon: Clock },
    { id: 'news' as const, title: t('خبر', 'News'), icon: Newspaper }
  ];
  return (
    <div className="space-y-4">
      {backButton(t('ترید', 'Trade'), onBack)}
      {boxes.map((box) => (
        <button
          key={box.id}
          type="button"
          onClick={() => setSection(box.id)}
          aria-label={box.title}
          className={`w-full rounded-[30px] p-7 sm:p-8 flex flex-col items-center text-center gap-4 transition-all duration-200 active:scale-[0.98] hover:border-[#3B82F6]/60 hover:bg-[#131824] group ${card}`}
        >
          <span className="w-16 h-16 rounded-[20px] bg-[#1D4ED8] border border-[#3B82F6]/50 flex items-center justify-center shadow-lg shadow-[#1D4ED8]/30 group-hover:scale-105 transition-transform duration-200">
            <box.icon className="w-8 h-8 text-white" aria-hidden="true" />
          </span>
          <span className="text-xl font-black text-white tracking-tight">
            {box.title}
          </span>
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------- news

// خبر: the Forex Factory economic calendar (this week) from the
// getForexCalendar server action, in the user's reference layout and
// Setlifest blue: a «خبر مهم بعدی» card with a live countdown, day chips
// (weekday + Jalali day, red dot only), a فیلتر pill and each event in its
// own separate box. All event times and day groupings are New York
// time. The فیلتر
// panel holds this week / a specific day, currency and impact (شدت
// خبر), the last two multi-select — nothing selected means everything.
// No manual refresh: the last calendar is cached in localStorage so
// reopening renders instantly, and it is refetched automatically once
// it is 12 hours old. No search, no other sources.

type ForexImpact = 'High' | 'Medium' | 'Low' | 'Holiday';

type ForexEvent = {
  id: string;
  title: string;
  currency: string;
  impact: ForexImpact;
  at: string | null;
  date: string;
  forecast: string;
  previous: string;
  url: string;
};

const CURRENCY_ORDER = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'AUD',
  'NZD',
  'CAD',
  'CHF',
  'CNY'
];

const IMPACT_META: Record<
  ForexImpact,
  { fa: string; en: string; dot: string; text: string; bar: string; bars: number }
> = {
  High: {
    fa: 'زیاد',
    en: 'High',
    dot: 'bg-[#F87171]',
    text: 'text-[#FCA5A5]',
    bar: '#F87171',
    bars: 3
  },
  Medium: {
    fa: 'متوسط',
    en: 'Medium',
    dot: 'bg-[#FB923C]',
    text: 'text-[#FDBA74]',
    bar: '#FB923C',
    bars: 2
  },
  Low: {
    fa: 'کم',
    en: 'Low',
    dot: 'bg-[#FACC15]',
    text: 'text-[#FDE047]',
    bar: '#FACC15',
    bars: 1
  },
  Holiday: {
    fa: 'تعطیل',
    en: 'Holiday',
    dot: 'bg-white/40',
    text: 'text-white/55',
    bar: 'rgba(255,255,255,0.35)',
    bars: 0
  }
};
const IMPACT_ORDER: ForexImpact[] = ['High', 'Medium', 'Low', 'Holiday'];

// New York calendar day (YYYY-MM-DD) of an instant — event times, the
// day chips and the weekly grouping all use New York days.
const NEW_YORK_DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

function newYorkDayKey(date: Date): string {
  return NEW_YORK_DAY_FORMATTER.format(date);
}

// Sunday is not shown in خبر at all: no Sunday day box, no Sunday
// group in the weekly view and no Sunday events — the market is
// closed, so the week on screen runs Monday to Friday.
function isSundayDayKey(dayKey: string): boolean {
  return new Date(`${dayKey}T12:00:00Z`).getUTCDay() === 0;
}

const FOREX_CACHE_KEY = 'setlifest_forex_calendar_v1';
const FOREX_REFRESH_MS = 12 * 60 * 60 * 1000;
// After a failed/stale automatic attempt, wait this long before trying
// again instead of hitting the feed every minute.
const FOREX_RETRY_MS = 5 * 60 * 1000;

type CachedForexCalendar = {
  events: ForexEvent[];
  fetchedAt: string;
};

function readForexCalendarCache(): CachedForexCalendar | null {
  try {
    const raw = window.localStorage.getItem(FOREX_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedForexCalendar>;
    if (
      typeof parsed.fetchedAt !== 'string' ||
      !Number.isFinite(Date.parse(parsed.fetchedAt)) ||
      !Array.isArray(parsed.events)
    ) {
      return null;
    }
    const events = parsed.events
      .filter(
        (event): event is ForexEvent =>
          Boolean(event) &&
          typeof event === 'object' &&
          typeof event.id === 'string' &&
          typeof event.title === 'string' &&
          typeof event.currency === 'string' &&
          IMPACT_ORDER.includes(event.impact) &&
          (event.at === null ||
            (typeof event.at === 'string' &&
              Number.isFinite(Date.parse(event.at)))) &&
          typeof event.date === 'string' &&
          typeof event.forecast === 'string' &&
          typeof event.previous === 'string' &&
          typeof event.url === 'string'
      )
      .slice(0, 500);
    return events.length > 0
      ? { events, fetchedAt: parsed.fetchedAt }
      : null;
  } catch {
    return null;
  }
}

function writeForexCalendarCache(cache: CachedForexCalendar) {
  try {
    window.localStorage.setItem(FOREX_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Storage full/blocked: the in-memory copy still renders.
  }
}

// The خبر filter settings (day/week choice, specific day, currencies,
// impacts) are kept in localStorage, so reopening خبر shows the same
// filters the user last set instead of starting over.
const FOREX_FILTERS_KEY = 'setlifest_forex_news_filters_v1';

type StoredNewsFilters = {
  period: 'daily' | 'weekly';
  selectedDay: string | null;
  currencies: string[];
  impacts: ForexImpact[];
};

function readNewsFilters(): StoredNewsFilters {
  const fallback: StoredNewsFilters = {
    period: 'daily',
    selectedDay: null,
    currencies: [],
    impacts: []
  };
  try {
    const raw = window.localStorage.getItem(FOREX_FILTERS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredNewsFilters>;
    return {
      period: parsed.period === 'weekly' ? 'weekly' : 'daily',
      selectedDay:
        typeof parsed.selectedDay === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(parsed.selectedDay)
          ? parsed.selectedDay
          : null,
      currencies: Array.isArray(parsed.currencies)
        ? [
            ...new Set(
              parsed.currencies.filter(
                (code): code is string =>
                  typeof code === 'string' && /^[A-Z]{3}$/.test(code)
              )
            )
          ].slice(0, 20)
        : [],
      impacts: Array.isArray(parsed.impacts)
        ? IMPACT_ORDER.filter((impact) => parsed.impacts?.includes(impact))
        : []
    };
  } catch {
    return fallback;
  }
}

function writeNewsFilters(filters: StoredNewsFilters) {
  try {
    window.localStorage.setItem(FOREX_FILTERS_KEY, JSON.stringify(filters));
  } catch {
    // Storage blocked: the filters still apply for this visit.
  }
}

export function CurrencyFlag({ currency }: { currency: string }) {
  const className =
    'h-[22px] w-8 shrink-0 rounded-[4px] ring-1 ring-white/25';
  const canton = (
    <>
      <rect width="16" height="11" fill="#1D4ED8" />
      <path d="M0 0 L16 11 M16 0 L0 11" stroke="#FFFFFF" strokeWidth="2" />
      <path d="M8 0 V11 M0 5.5 H16" stroke="#FFFFFF" strokeWidth="3" />
      <path d="M8 0 V11 M0 5.5 H16" stroke="#DC2626" strokeWidth="1.6" />
    </>
  );
  switch (currency) {
    case 'USD':
      return (
        <svg viewBox="0 0 36 24" className={className} aria-hidden="true">
          <rect width="36" height="24" fill="#FFFFFF" />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <rect
              key={i}
              y={i * 3.43}
              width="36"
              height="1.72"
              fill="#DC2626"
            />
          ))}
          <rect width="17" height="12" fill="#1E3A8A" />
          {[3, 7, 11, 15].map((x) =>
            [3, 6.5, 10].map((y) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r="1" fill="#FFFFFF" />
            ))
          )}
        </svg>
      );
    case 'EUR':
      return (
        <svg viewBox="0 0 36 24" className={className} aria-hidden="true">
          <rect width="36" height="24" fill="#1D4ED8" />
          {Array.from({ length: 12 }, (_, i) => {
            const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
            return (
              <circle
                key={i}
                cx={18 + 7 * Math.cos(angle)}
                cy={12 + 7 * Math.sin(angle)}
                r="1.3"
                fill="#FACC15"
              />
            );
          })}
        </svg>
      );
    case 'GBP':
      return (
        <svg viewBox="0 0 36 24" className={className} aria-hidden="true">
          <rect width="36" height="24" fill="#1E3A8A" />
          <path d="M0 0 L36 24 M36 0 L0 24" stroke="#FFFFFF" strokeWidth="4" />
          <path d="M0 0 L36 24 M36 0 L0 24" stroke="#DC2626" strokeWidth="1.6" />
          <path d="M18 0 V24 M0 12 H36" stroke="#FFFFFF" strokeWidth="7" />
          <path d="M18 0 V24 M0 12 H36" stroke="#DC2626" strokeWidth="4" />
        </svg>
      );
    case 'JPY':
      return (
        <svg viewBox="0 0 36 24" className={className} aria-hidden="true">
          <rect width="36" height="24" fill="#FFFFFF" />
          <circle cx="18" cy="12" r="5.5" fill="#DC2626" />
        </svg>
      );
    case 'AUD':
      return (
        <svg viewBox="0 0 36 24" className={className} aria-hidden="true">
          <rect width="36" height="24" fill="#1E3A8A" />
          {canton}
          {[
            [8, 18],
            [26, 5],
            [29, 10],
            [26, 15],
            [23, 10]
          ].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" fill="#FFFFFF" />
          ))}
        </svg>
      );
    case 'NZD':
      return (
        <svg viewBox="0 0 36 24" className={className} aria-hidden="true">
          <rect width="36" height="24" fill="#1E3A8A" />
          {canton}
          {[
            [26, 4],
            [29, 9],
            [27, 14],
            [24, 19]
          ].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" fill="#DC2626" />
          ))}
        </svg>
      );
    case 'CAD':
      return (
        <svg viewBox="0 0 36 24" className={className} aria-hidden="true">
          <rect width="36" height="24" fill="#FFFFFF" />
          <rect width="8" height="24" fill="#DC2626" />
          <rect x="28" width="8" height="24" fill="#DC2626" />
          <path
            d="M18 4 L20 8 L23 6 L21.5 10 L25 10 L21 13 L23 16 L19 14.5 L19 20 L17 20 L17 14.5 L13 16 L15 13 L11 10 L14.5 10 L13 6 L16 8 Z"
            fill="#DC2626"
          />
        </svg>
      );
    case 'CHF':
      return (
        <svg viewBox="0 0 36 24" className={className} aria-hidden="true">
          <rect width="36" height="24" fill="#DC2626" />
          <path d="M18 5 V19 M11 12 H25" stroke="#FFFFFF" strokeWidth="4.5" />
        </svg>
      );
    case 'CNY':
      return (
        <svg viewBox="0 0 36 24" className={className} aria-hidden="true">
          <rect width="36" height="24" fill="#DC2626" />
          <circle cx="8" cy="7" r="3" fill="#FACC15" />
          {[
            [15, 3.5],
            [17, 7],
            [17, 11],
            [15, 14.5]
          ].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="1.3" fill="#FACC15" />
          ))}
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 36 24" className={className} aria-hidden="true">
          <rect width="36" height="24" fill="#1D4ED8" />
          <text
            x="18"
            y="15"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="8"
            fontWeight="800"
          >
            {currency}
          </text>
        </svg>
      );
  }
}

function ImpactBars({ impact }: { impact: ForexImpact }) {
  const meta = IMPACT_META[impact];
  return (
    <span
      dir="ltr"
      className="flex shrink-0 items-end gap-[3px]"
      aria-hidden="true"
    >
      {[8, 12, 16].map((height, index) => (
        <span
          key={height}
          className="w-[4px] rounded-full"
          style={{
            height,
            backgroundColor:
              index < meta.bars ? meta.bar : 'rgba(255,255,255,0.14)'
          }}
        />
      ))}
    </span>
  );
}

// «خبر مهم بعدی»: the next high-impact event with a live
// hours : minutes : seconds countdown (reference layout, Setlifest blue).
function NextImportantCard({
  event,
  isEn
}: {
  event: ForexEvent | null;
  isEn: boolean;
}) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const totalSeconds =
    event?.at
      ? Math.max(0, Math.floor((new Date(event.at).getTime() - now.getTime()) / 1000))
      : 0;
  const boxes = [
    Math.floor(totalSeconds / 3600),
    Math.floor((totalSeconds % 3600) / 60),
    totalSeconds % 60
  ];
  const eventTime = event?.at
    ? new Intl.DateTimeFormat(isEn ? 'en-GB' : 'fa-IR', {
        timeZone: 'America/New_York',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      }).format(new Date(event.at))
    : t('تمام روز', 'All day');
  const title = event ? (
    <span
      dir="ltr"
      className="block text-[17px] font-black leading-snug text-white break-words text-left"
    >
      {event.title}
    </span>
  ) : null;

  return (
    <section
      className="relative overflow-hidden rounded-[28px] border border-white/[0.09] px-5 py-5"
      style={{
        background: 'linear-gradient(160deg, #10141D 0%, #0B0F16 100%)'
      }}
      aria-label={t('خبر مهم بعدی', 'Next important event')}
    >
      <p className="flex items-center gap-2 text-sm font-black text-[#FCA5A5]">
        <span
          className="h-2.5 w-2.5 rounded-full bg-[#F87171]"
          aria-hidden="true"
        />
        {t('خبر مهم بعدی', 'Next important event')}
      </p>

      <div className="mt-3 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          {event ? (
            <>
              <div className="flex items-center gap-2">
                <CurrencyFlag currency={event.currency} />
                <span
                  dir="ltr"
                  className="shrink-0 text-[15px] font-black text-[#7DD3FC]"
                >
                  {event.currency}
                </span>
                <span className="min-w-0 flex-1">
                  {event.url ? (
                    <a
                      href={event.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t(
                        `مشاهده در فارکس فکتوری: ${event.title}`,
                        `View on Forex Factory: ${event.title}`
                      )}
                    >
                      {title}
                    </a>
                  ) : (
                    title
                  )}
                </span>
              </div>
              <p className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs font-bold text-white/60">
                <span
                  dir="ltr"
                  className="inline-flex h-7 min-w-[54px] items-center justify-center rounded-[9px] border border-white/[0.09] bg-white/[0.04] px-2 text-[13px] font-black tabular-nums text-white"
                >
                  {eventTime}
                </span>
                <ImpactBars impact={event.impact} />
                <span
                  className={`font-black ${IMPACT_META[event.impact].text}`}
                >
                  {t(IMPACT_META[event.impact].fa, IMPACT_META[event.impact].en)}
                </span>
              </p>
              <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-bold text-white/55">
                <span>
                  {t('پیش‌بینی', 'Forecast')}{' '}
                  <span dir="ltr" className="font-black tabular-nums text-white/90">
                    {event.forecast || '—'}
                  </span>
                </span>
                <span>
                  {t('قبلی', 'Previous')}{' '}
                  <span dir="ltr" className="font-black tabular-nums text-white/90">
                    {event.previous || '—'}
                  </span>
                </span>
              </p>
            </>
          ) : (
            <p className="text-sm font-bold leading-relaxed text-white/60">
              {t(
                'خبر مهم پیش‌رویی در تقویم این هفته نیست.',
                'No upcoming high-impact event in this week’s calendar.'
              )}
            </p>
          )}
        </div>

        <div
          dir="ltr"
          className="flex shrink-0 items-center gap-1"
          role="timer"
          aria-label={
            event
              ? t(
                  `${boxes[0]} ساعت و ${boxes[1]} دقیقه تا خبر مهم بعدی`,
                  `${boxes[0]} hours and ${boxes[1]} minutes to the next important event`
                )
              : t('شمارش معکوس خبر مهم بعدی', 'Next important event countdown')
          }
        >
          {boxes.map((value, index) => (
            <span key={index} className="flex items-center gap-1">
              {index > 0 && (
                <span className="text-base font-black text-white/30" aria-hidden="true">
                  :
                </span>
              )}
              <span className="flex h-11 min-w-[36px] items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04] px-1.5 text-lg font-black tabular-nums text-white sm:h-14 sm:min-w-[52px] sm:text-[30px]">
                {event ? String(value).padStart(2, '0') : '--'}
              </span>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function TradeNews({ isEn }: { isEn: boolean }) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  // Render the cached calendar immediately (fast reopen/reload); the
  // network is only touched when there is no cache or it is 12h old.
  const [initialCache] = useState<CachedForexCalendar | null>(() =>
    readForexCalendarCache()
  );
  const [events, setEvents] = useState<ForexEvent[]>(
    () => initialCache?.events ?? []
  );
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialCache ? 'ready' : 'loading'
  );
  const [fetchedAt, setFetchedAt] = useState<string | null>(
    initialCache?.fetchedAt ?? null
  );
  const [stale, setStale] = useState(
    initialCache
      ? Date.now() - Date.parse(initialCache.fetchedAt) >= FOREX_REFRESH_MS
      : false
  );
  // Filter settings restore from the last visit (see FOREX_FILTERS_KEY).
  const [initialFilters] = useState<StoredNewsFilters>(() =>
    readNewsFilters()
  );
  const [period, setPeriod] = useState<'daily' | 'weekly'>(
    initialFilters.period
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  // A specific day picked in the filter panel; null = today (daily view).
  const [selectedDay, setSelectedDay] = useState<string | null>(
    initialFilters.selectedDay
  );
  const [currencyFilter, setCurrencyFilter] = useState<string[]>(
    initialFilters.currencies
  );
  const [impactFilter, setImpactFilter] = useState<ForexImpact[]>(
    initialFilters.impacts
  );

  useEffect(() => {
    writeNewsFilters({
      period,
      selectedDay,
      currencies: currencyFilter,
      impacts: impactFilter
    });
  }, [period, selectedDay, currencyFilter, impactFilter]);
  const [now, setNow] = useState(() => new Date());
  const mountedRef = useRef(true);
  const hasEventsRef = useRef(Boolean(initialCache));
  const fetchedAtRef = useRef<string | null>(initialCache?.fetchedAt ?? null);
  const loadInFlightRef = useRef(false);
  const lastAttemptRef = useRef(0);

  const load = async (force: boolean) => {
    if (loadInFlightRef.current) return;
    const nowMs = Date.now();
    const fetchedMs = fetchedAtRef.current
      ? Date.parse(fetchedAtRef.current)
      : NaN;
    // Automatic updates only: fresh enough means no network at all.
    if (!force && Number.isFinite(fetchedMs) && nowMs - fetchedMs < FOREX_REFRESH_MS) {
      return;
    }
    if (
      !force &&
      lastAttemptRef.current > 0 &&
      nowMs - lastAttemptRef.current < FOREX_RETRY_MS
    ) {
      return;
    }
    loadInFlightRef.current = true;
    lastAttemptRef.current = nowMs;
    try {
      const result = await api.getForexCalendar({});
      if (!mountedRef.current) return;
      if (result.ok && result.events.length > 0) {
        hasEventsRef.current = true;
        fetchedAtRef.current = result.fetchedAt;
        writeForexCalendarCache({
          events: result.events,
          fetchedAt: result.fetchedAt
        });
        setEvents(result.events);
        setFetchedAt(result.fetchedAt);
        setStale(result.stale);
        setStatus('ready');
      } else if (!hasEventsRef.current) {
        setStatus('error');
      } else {
        setStale(true);
      }
    } catch {
      if (!mountedRef.current) return;
      if (!hasEventsRef.current) setStatus('error');
      else setStale(true);
    } finally {
      loadInFlightRef.current = false;
    }
  };
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    mountedRef.current = true;
    void loadRef.current(false);
    // One minute tick keeps «بعدی»/past dimming current and fires the
    // automatic 12-hour update as soon as the cache ages out.
    const clockId = window.setInterval(() => {
      setNow(new Date());
      void loadRef.current(false);
    }, 60_000);
    return () => {
      mountedRef.current = false;
      window.clearInterval(clockId);
    };
  }, []);

  const count = (value: number) =>
    isEn ? String(value) : value.toLocaleString('fa-IR');
  const relativeTime = (iso: string | null) => {
    if (!iso) return '';
    const diffMinutes = Math.max(
      0,
      Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
    );
    if (diffMinutes < 1) return t('همین حالا', 'Just now');
    if (diffMinutes < 60)
      return t(`${count(diffMinutes)} دقیقه پیش`, `${count(diffMinutes)}m ago`);
    const hours = Math.floor(diffMinutes / 60);
    if (hours < 24) return t(`${count(hours)} ساعت پیش`, `${count(hours)}h ago`);
    const days = Math.floor(hours / 24);
    return t(`${count(days)} روز پیش`, `${count(days)}d ago`);
  };

  const eventDayKey = (event: ForexEvent) =>
    event.at ? newYorkDayKey(new Date(event.at)) : event.date;

  // Sunday events never reach the screen (see isSundayDayKey).
  const displayEvents = useMemo(
    () =>
      events.filter(
        (event) =>
          !isSundayDayKey(
            event.at ? newYorkDayKey(new Date(event.at)) : event.date
          )
      ),
    [events]
  );

  const currencies = useMemo(() => {
    const present = new Set(displayEvents.map((event) => event.currency));
    const ordered = CURRENCY_ORDER.filter((code) => present.has(code));
    const extras = [...present]
      .filter((code) => !CURRENCY_ORDER.includes(code))
      .sort();
    return [...ordered, ...extras];
  }, [displayEvents]);

  const todayKey = newYorkDayKey(now);

  // Days present in this week's feed (New York days), for the day chips
  // and the «روز مشخص» choices inside the filter panel (the feed carries
  // no other week to pick). Each day carries its high-impact count.
  const availableDays = useMemo(() => {
    const days = new Map<
      string,
      { key: string; count: number; highCount: number; anchorAt: string | null }
    >();
    for (const event of displayEvents) {
      const key = event.at ? newYorkDayKey(new Date(event.at)) : event.date;
      const day = days.get(key);
      if (day) {
        day.count += 1;
        if (event.impact === 'High') day.highCount += 1;
        if (!day.anchorAt && event.at) day.anchorAt = event.at;
      } else {
        days.set(key, {
          key,
          count: 1,
          highCount: event.impact === 'High' ? 1 : 0,
          anchorAt: event.at
        });
      }
    }
    return [...days.values()].sort((a, b) =>
      a.key < b.key ? -1 : a.key > b.key ? 1 : 0
    );
  }, [displayEvents]);

  const visibleDayKey = selectedDay ?? todayKey;
  const filtered = displayEvents.filter((event) => {
    if (
      currencyFilter.length > 0 &&
      !currencyFilter.includes(event.currency)
    ) {
      return false;
    }
    if (impactFilter.length > 0 && !impactFilter.includes(event.impact)) {
      return false;
    }
    return true;
  });
  const dailyEvents = filtered.filter(
    (event) => eventDayKey(event) === visibleDayKey
  );
  const visible = period === 'daily' ? dailyEvents : filtered;
  const dayTotal = displayEvents.filter(
    (event) => eventDayKey(event) === visibleDayKey
  ).length;
  const dayHigh = displayEvents.filter(
    (event) =>
      eventDayKey(event) === visibleDayKey && event.impact === 'High'
  ).length;
  const weekHigh = displayEvents.filter(
    (event) => event.impact === 'High'
  ).length;
  const nextEventId = visible.find(
    (event) => event.at && new Date(event.at).getTime() > now.getTime()
  )?.id;
  // «خبر مهم بعدی»: the next high-impact event still ahead (the currency
  // filter applies; the impact filter does not hide it).
  const nextImportant =
    displayEvents.find(
      (event) =>
        event.impact === 'High' &&
        event.at &&
        new Date(event.at).getTime() > now.getTime() &&
        (currencyFilter.length === 0 ||
          currencyFilter.includes(event.currency))
    ) ?? null;
  // Four day chips around today / the selected day, like the reference.
  const focusDayIndex = Math.max(
    0,
    availableDays.findIndex((day) => day.key === visibleDayKey)
  );
  const dayWindowStart = Math.min(
    Math.max(0, focusDayIndex - 1),
    Math.max(0, availableDays.length - 4)
  );
  const dayWindow = availableDays.slice(dayWindowStart, dayWindowStart + 4);

  // A remembered specific day stays while it is in this week's feed;
  // once the feed has rolled past it, fall back to today instead of an
  // empty day. Currency/impact filters are kept as set regardless.
  useEffect(() => {
    if (
      selectedDay &&
      availableDays.length > 0 &&
      !availableDays.some((day) => day.key === selectedDay)
    ) {
      setSelectedDay(null);
    }
  }, [selectedDay, availableDays]);

  const weeklyGroups = useMemo(() => {
    const groups = new Map<string, ForexEvent[]>();
    for (const event of filtered) {
      const key = event.at ? newYorkDayKey(new Date(event.at)) : event.date;
      const group = groups.get(key);
      if (group) group.push(event);
      else groups.set(key, [event]);
    }
    return [...groups.entries()].sort((a, b) =>
      a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayEvents, currencyFilter, impactFilter]);

  const toggleCurrency = (code: string) =>
    setCurrencyFilter((prev) =>
      prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]
    );
  const toggleImpact = (impact: ForexImpact) =>
    setImpactFilter((prev) =>
      prev.includes(impact)
        ? prev.filter((x) => x !== impact)
        : [...prev, impact]
    );

  const activeFilterCount =
    (selectedDay ? 1 : 0) +
    (currencyFilter.length > 0 ? 1 : 0) +
    (impactFilter.length > 0 ? 1 : 0);

  const selectToday = () => {
    setSelectedDay(null);
    setPeriod('daily');
  };
  const selectWeek = () => {
    setSelectedDay(null);
    setPeriod('weekly');
  };
  const selectSpecificDay = (dayKey: string) => {
    setSelectedDay(dayKey);
    setPeriod('daily');
  };
  const clearFilters = () => {
    setCurrencyFilter([]);
    setImpactFilter([]);
    selectToday();
  };

  const chipCls = (active: boolean) =>
    `px-3 py-1.5 rounded-full text-xs font-black border transition ${
      active
        ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
        : 'bg-[#161B26] border-white/[0.1] text-white/65 hover:text-white'
    }`;

  const timeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(isEn ? 'en-GB' : 'fa-IR', {
        timeZone: 'America/New_York',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      }),
    [isEn]
  );
  const eventTime = (event: ForexEvent) =>
    event.at ? timeFormatter.format(new Date(event.at)) : t('تمام روز', 'All day');

  const dayDate = (dayKey: string, anchorAt?: string | null) =>
    anchorAt ? new Date(anchorAt) : new Date(`${dayKey}T12:00:00Z`);

  const dayHeader = (dayKey: string, group: ForexEvent[] = []) => {
    const anchor = group.find((event) => event.at)?.at;
    const label = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: 'America/New_York',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(dayDate(dayKey, anchor));
    return dayKey === todayKey ? `${label} • ${t('امروز', 'Today')}` : label;
  };

  const dayChipLabel = (day: { key: string; anchorAt: string | null }) => {
    const label = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: 'America/New_York',
      weekday: 'short',
      day: 'numeric',
      month: 'short'
    }).format(dayDate(day.key, day.anchorAt));
    return day.key === todayKey
      ? `${label} • ${t('امروز', 'Today')}`
      : label;
  };

  const dayWeekday = (day: { key: string; anchorAt: string | null }) =>
    day.key === todayKey
      ? t('امروز', 'Today')
      : new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
          timeZone: 'America/New_York',
          weekday: 'long'
        }).format(dayDate(day.key, day.anchorAt));

  // The big number in each day box is the Jalali day of the month.
  const dayNumber = (day: { key: string; anchorAt: string | null }) =>
    new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: 'America/New_York',
      day: 'numeric'
    }).format(dayDate(day.key, day.anchorAt));

  const renderEvent = (event: ForexEvent) => {
    const meta = IMPACT_META[event.impact];
    const isPast = event.at
      ? new Date(event.at).getTime() <= now.getTime()
      : false;
    const isNext = event.id === nextEventId;
    const content = (
      <>
        <span
          className="absolute bottom-3 start-0 top-3 w-[3px] rounded-full"
          style={{ backgroundColor: meta.bar }}
          aria-hidden="true"
        />
        <span className="grid grid-cols-[60px_78px_minmax(0,1fr)] items-center gap-x-2.5">
          <span
            dir={event.at ? 'ltr' : undefined}
            className={`flex h-8 items-center justify-center rounded-[10px] border border-white/[0.09] bg-white/[0.04] px-1 text-center font-black tabular-nums text-white ${
              event.at ? 'text-[13px]' : 'text-[10px] leading-tight'
            }`}
          >
            {eventTime(event)}
          </span>
          <span className="flex items-center gap-1.5">
            <CurrencyFlag currency={event.currency} />
            <span
              dir="ltr"
              className="shrink-0 text-sm font-black text-[#7DD3FC]"
            >
              {event.currency}
            </span>
          </span>
          <span
            dir="ltr"
            className="min-w-0 text-[15px] font-black leading-snug text-white break-words text-left"
          >
            {event.title}
            {isNext && (
              <span className="ms-2 inline-block rounded-full border border-[#3B82F6]/50 bg-[#1D4ED8]/25 px-2 py-0.5 align-middle text-[10px] font-black text-[#93C5FD]">
                {t('بعدی', 'Next')}
              </span>
            )}
          </span>
        </span>
        <span className="mt-2 grid grid-cols-[60px_78px_minmax(0,1fr)] items-center gap-x-2.5 text-[12px] font-bold text-white/50">
          <span className="flex justify-center">
            <ImpactBars impact={event.impact} />
          </span>
          <span className={`text-center text-[11px] font-black ${meta.text}`}>
            {t(meta.fa, meta.en)}
          </span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              {t('پیش‌بینی', 'Forecast')}{' '}
              <span dir="ltr" className="font-black tabular-nums text-white/90">
                {event.forecast || '—'}
              </span>
            </span>
            <span>
              {t('قبلی', 'Previous')}{' '}
              <span dir="ltr" className="font-black tabular-nums text-white/90">
                {event.previous || '—'}
              </span>
            </span>
          </span>
        </span>
      </>
    );
    // Each event is its own separate box, spaced from the next one.
    const rowClass = `relative block rounded-[20px] border px-4 py-3.5 shadow-[0_10px_26px_rgba(0,0,0,0.45)] transition hover:border-white/[0.18] ${
      isNext
        ? 'border-[#3B82F6]/60 bg-[#101A2E]'
        : 'border-white/[0.09] bg-[#0E1118]'
    } ${isPast ? 'opacity-50' : ''}`;
    return (
      <article key={event.id}>
        {event.url ? (
          <a
            href={event.url}
            target="_blank"
            rel="noopener noreferrer"
            className={rowClass}
            aria-label={t(
              `مشاهده در فارکس فکتوری: ${event.title}`,
              `View on Forex Factory: ${event.title}`
            )}
          >
            {content}
          </a>
        ) : (
          <div className={rowClass}>{content}</div>
        )}
      </article>
    );
  };

  const statusLine =
    status === 'ready' ? (
      <p className="text-center text-[11px] font-bold text-white/40">
        {period === 'weekly'
          ? t(
              `فارکس فکتوری • ساعت‌ها به وقت نیویورک • این هفته ${count(displayEvents.length)} خبر${weekHigh > 0 ? ` (${count(weekHigh)} خبر مهم)` : ''}${fetchedAt ? ` • به‌روزرسانی ${relativeTime(fetchedAt)}` : ''}${stale ? ' (ممکن است خبر تازه‌تری آمده باشد)' : ''}`,
              `Forex Factory • New York times • ${count(displayEvents.length)} events this week${weekHigh > 0 ? ` (${count(weekHigh)} high impact)` : ''}${fetchedAt ? ` • updated ${relativeTime(fetchedAt)}` : ''}${stale ? ' (newer data may exist)' : ''}`
            )
          : t(
              `فارکس فکتوری • ساعت‌ها به وقت نیویورک • ${selectedDay ? dayHeader(visibleDayKey) : 'امروز'} ${count(dayTotal)} خبر${dayHigh > 0 ? ` (${count(dayHigh)} خبر مهم)` : ''}${fetchedAt ? ` • به‌روزرسانی ${relativeTime(fetchedAt)}` : ''}${stale ? ' (ممکن است خبر تازه‌تری آمده باشد)' : ''}`,
              `Forex Factory • New York times • ${selectedDay ? dayHeader(visibleDayKey) : 'Today'}: ${count(dayTotal)} events${dayHigh > 0 ? ` (${count(dayHigh)} high impact)` : ''}${fetchedAt ? ` • updated ${relativeTime(fetchedAt)}` : ''}${stale ? ' (newer data may exist)' : ''}`
            )}
      </p>
    ) : null;

  if (status === 'loading') {
    return (
      <div
        className={`rounded-[22px] p-8 text-center text-sm font-bold text-white/55 ${card}`}
        aria-label={t('در حال گرفتن خبرها', 'Loading news')}
      >
        {t(
          'در حال گرفتن تقویم فارکس فکتوری…',
          'Fetching the Forex Factory calendar…'
        )}
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className={`rounded-[22px] p-6 text-center space-y-3 ${card}`}>
        <Newspaper
          className="w-8 h-8 text-[#60A5FA] mx-auto"
          aria-hidden="true"
        />
        <p className="text-sm font-black text-white">
          {t(
            'تقویم فارکس فکتوری الان در دسترس نیست.',
            'The Forex Factory calendar is unavailable right now.'
          )}
        </p>
        <button
          type="button"
          onClick={() => {
            setStatus('loading');
            void load(true);
          }}
          className={`px-5 py-2.5 rounded-2xl text-sm font-black ${primaryBtn}`}
        >
          {t('دوباره تلاش کن', 'Try again')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <NextImportantCard event={nextImportant} isEn={isEn} />

      {/* Day chips (weekday + Jalali day, red dot only), plus the filter pill. */}
      <div className="flex items-stretch gap-2">
        {dayWindow.map((day) => {
          const selected =
            period === 'daily' && visibleDayKey === day.key;
          return (
            <button
              key={day.key}
              type="button"
              aria-pressed={selected}
              aria-label={t(
                `خبرهای ${dayChipLabel(day)}`,
                `Events on ${dayChipLabel(day)}`
              )}
              onClick={() =>
                day.key === todayKey
                  ? selectToday()
                  : selectSpecificDay(day.key)
              }
              className={`min-w-0 flex-1 rounded-[22px] border px-1 py-3 text-center transition ${
                selected
                  ? 'border-[#3B82F6] bg-[#1D4ED8] text-white'
                  : 'border-white/[0.09] bg-[#0E1118] text-white hover:border-[#3B82F6]/50'
              }`}
            >
              <span
                className={`block truncate text-[11px] leading-4 font-black ${
                  selected
                    ? 'text-white'
                    : day.key === todayKey
                      ? 'text-[#7DD3FC]'
                      : 'text-white/55'
                }`}
              >
                {dayWeekday(day)}
              </span>
              <span className="mt-0.5 block text-[26px] font-black leading-none tabular-nums">
                {dayNumber(day)}
              </span>
              <span className="mt-2 flex h-2 items-center justify-center">
                {day.highCount > 0 && (
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full bg-[#DC2626] ${
                      selected ? 'ring-1 ring-white/70' : ''
                    }`}
                  />
                )}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={filtersOpen}
          aria-controls="forex-news-filters"
          aria-label={t('فیلتر خبرها', 'Filter news')}
          onClick={() => setFiltersOpen((open) => !open)}
          className={`flex w-[76px] shrink-0 items-center justify-center gap-2 self-center rounded-full border px-2 py-3.5 transition ${
            filtersOpen || activeFilterCount > 0
              ? 'border-[#3B82F6] bg-[#1D4ED8]/20 text-white'
              : 'border-[#2563EB]/50 bg-[#0E1118] text-[#93C5FD] hover:text-white'
          }`}
        >
          <Funnel className="h-5 w-5" aria-hidden="true" />
          {activeFilterCount > 0 && (
            <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-[#2563EB] px-1 text-xs font-black tabular-nums text-white">
              {count(activeFilterCount)}
            </span>
          )}
        </button>
      </div>

      {filtersOpen && (
        <section
          id="forex-news-filters"
          className={`space-y-4 rounded-[22px] p-4 ${card}`}
          aria-label={t('فیلترهای خبر', 'News filters')}
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-black text-white">
              {t('فیلترها', 'Filters')}
            </h3>
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-full border border-white/[0.1] bg-[#161B26] px-3 py-1.5 text-xs font-black text-white/65 hover:text-white"
            >
              {t('حذف همه فیلترها', 'Clear all filters')}
            </button>
          </div>

          <div
            className="space-y-2"
            role="group"
            aria-label={t('فیلتر روز یا هفته', 'Day or week filter')}
          >
            <p className="text-[11px] font-black text-white/50">
              {t('روز / هفته', 'Day / week')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={period === 'daily' && !selectedDay}
                onClick={selectToday}
                className={chipCls(period === 'daily' && !selectedDay)}
              >
                {t('امروز', 'Today')}
              </button>
              <button
                type="button"
                aria-pressed={period === 'weekly'}
                onClick={selectWeek}
                className={chipCls(period === 'weekly')}
              >
                {t('این هفته', 'This week')}
              </button>
              {availableDays.map((day) => (
                <button
                  key={day.key}
                  type="button"
                  aria-pressed={selectedDay === day.key}
                  aria-label={t(
                    `خبرهای روز ${dayChipLabel(day)}`,
                    `Events on ${dayChipLabel(day)}`
                  )}
                  onClick={() => selectSpecificDay(day.key)}
                  className={chipCls(selectedDay === day.key)}
                >
                  {dayChipLabel(day)}
                </button>
              ))}
            </div>
          </div>

          <div
            className="space-y-2"
            role="group"
            aria-label={t('فیلتر ارز', 'Currency filter')}
          >
            <p className="text-[11px] font-black text-white/50">
              {t('ارز', 'Currency')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={currencyFilter.length === 0}
                onClick={() => setCurrencyFilter([])}
                className={chipCls(currencyFilter.length === 0)}
              >
                {t('همه', 'All')}
              </button>
              {currencies.map((code) => (
                <button
                  key={code}
                  type="button"
                  dir="ltr"
                  aria-pressed={currencyFilter.includes(code)}
                  aria-label={t(`فیلتر ارز ${code}`, `Filter currency ${code}`)}
                  onClick={() => toggleCurrency(code)}
                  className={chipCls(currencyFilter.includes(code))}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>

          <div
            className="space-y-2"
            role="group"
            aria-label={t('فیلتر شدت خبر', 'Impact filter')}
          >
            <p className="text-[11px] font-black text-white/50">
              {t('شدت خبر', 'Impact')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={impactFilter.length === 0}
                onClick={() => setImpactFilter([])}
                className={chipCls(impactFilter.length === 0)}
              >
                {t('همه', 'All')}
              </button>
              {IMPACT_ORDER.map((impact) => (
                <button
                  key={impact}
                  type="button"
                  aria-pressed={impactFilter.includes(impact)}
                  aria-label={t(
                    `فیلتر شدت خبر ${IMPACT_META[impact].fa}`,
                    `Filter impact ${IMPACT_META[impact].en}`
                  )}
                  onClick={() => toggleImpact(impact)}
                  style={
                    impactFilter.includes(impact)
                      ? { borderColor: IMPACT_META[impact].bar }
                      : undefined
                  }
                  className={`${chipCls(impactFilter.includes(impact))} flex items-center gap-1.5`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${IMPACT_META[impact].dot}`}
                    aria-hidden="true"
                  />
                  {t(IMPACT_META[impact].fa, IMPACT_META[impact].en)}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen(false)}
            className={`w-full rounded-2xl py-2.5 text-sm font-black ${primaryBtn}`}
          >
            {t('مشاهده خبرها', 'View news')}
          </button>
        </section>
      )}

      {visible.length === 0 ? (
        <div className={`rounded-[22px] p-6 text-center space-y-3 ${card}`}>
          <p className="text-sm font-bold text-white/55">
            {period === 'daily' && dayTotal === 0
              ? t(
                  `برای ${selectedDay ? dayHeader(visibleDayKey) : 'امروز'} خبری در تقویم فارکس فکتوری نیست.`,
                  `No Forex Factory events for ${selectedDay ? dayHeader(visibleDayKey) : 'today'}.`
                )
              : t(
                  'خبری با این فیلتر پیدا نشد.',
                  'No event matches this filter.'
                )}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-2xl border border-white/[0.12] bg-[#161B26] px-5 py-2.5 text-sm font-black text-white/80 hover:text-white"
              >
                {t('حذف فیلترها', 'Clear filters')}
              </button>
            )}
            {period === 'daily' && (
              <button
                type="button"
                onClick={selectWeek}
                className={`px-5 py-2.5 rounded-2xl text-sm font-black ${primaryBtn}`}
              >
                {t('مشاهده هفتگی', 'View weekly')}
              </button>
            )}
          </div>
        </div>
      ) : period === 'daily' ? (
        <section
          className="space-y-2.5"
          aria-label={t(
            `خبرهای ${dayHeader(visibleDayKey, dailyEvents)}`,
            `Events for ${dayHeader(visibleDayKey, dailyEvents)}`
          )}
        >
          {dailyEvents.map(renderEvent)}
        </section>
      ) : (
        <div className="space-y-5">
          {weeklyGroups.map(([dayKey, group]) => (
            <section
              key={dayKey}
              className="space-y-2"
              aria-label={dayHeader(dayKey, group)}
            >
              <h3
                className={`px-1 text-xs font-black ${
                  dayKey === todayKey ? 'text-[#93C5FD]' : 'text-white/55'
                }`}
              >
                {dayHeader(dayKey, group)}
              </h3>
              <div className="space-y-2.5">{group.map(renderEvent)}</div>
            </section>
          ))}
        </div>
      )}

      {statusLine}
    </div>
  );
}
