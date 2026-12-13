// ویجت‌ها (Widgets): the home-screen widget modules for the app build
// (Android packaging / GitHub).
//
// INSTALLED AS REAL ANDROID WIDGETS (v1.1.0, 2026-12-12): the four
// widgets below now exist as native home-screen widgets in
// android/app/src/main/java/cv/setlifest/app/ (ShortcutWidget,
// TradeWidget, TasksWidget, TimerWidget), fed by the snapshot the
// web app pushes through SetlifestNativePlugin. This file stays the
// in-app live preview / configuration page and is still NOT MOUNTED
// IN THE UI (no widgets section on Home, no entry in Settings);
// re-mount WidgetsPage if the user asks for in-app configuration.
//
//   1×1  shortcut — the app icon; the first tap asks which section it
//        belongs to (e.g. ماشین حساب), then it carries that section's
//        name and icon and a tap opens the section directly.
//   5×4  trade (۵ افقی × ۴ عمودی) — ONE type per widget, chosen in its edit/config:
//        «زمان» («سشن‌های من» with the circular session clock, live
//        countdown, session colours and the same background as the
//        ترید > زمان box) OR «خبر» (the economic calendar, like
//        ترید > خبر) — never both in one widget. Countdowns are
//        never negative: on the weekend the زمان type shows the
//        market-closed state with the countdown to Monday's open.
//   2×2  tasks — aurora (شفق) background with only «کارهای روزانه»
//        centred; tapping opens its settings to pick which week or
//        month, then that period's daily tasks show automatically,
//        tickable in place.
//   4×2  timer — ONE type per widget, chosen in its edit/config:
//        «پومودورو» (with the pomodoro progress circle, like the
//        in-app pomodoro) OR «تایمر» (normal timer). Play/pause on
//        the widget; a tap opens زمان on that mode.
//
// Widget choices persist in localStorage (`setlifest_widgets_v1`, so
// they ride along in the complete backup like every setlifest_* key).
// Empty sections show an honest empty state until data is entered.
import { useEffect, useMemo, useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  BookOpen,
  Calculator,
  CalendarDays,
  ChartCandlestick,
  Check,
  Clock,
  Film,
  Globe,
  GraduationCap,
  Home,
  Layers,
  Library,
  ListTodo,
  Newspaper,
  NotebookPen,
  Pause,
  Pencil,
  Plane,
  Play,
  RefreshCw,
  Route,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Target,
  Timer,
  Trophy,
  Wallet,
  X
} from 'lucide-react';
import { api } from './api';
import {
  formatZoneClock,
  getTradeSessionsSnapshot,
  localizeDigits,
  minutesInZone
} from './TradeTime';
import logoUrl from './assets/setlifest-logo.png';

// ------------------------------------------------------------ sections

export type WidgetSection = {
  id: string;
  fa: string;
  en: string;
  icon: typeof Calculator;
};

// Every section the 1×1 shortcut can point at. App.tsx maps each id to
// the real navigation (tab + sub-view), so the widget opens exactly
// the section it shows.
export const WIDGET_SECTIONS: WidgetSection[] = [
  { id: 'home', fa: 'خانه', en: 'Home', icon: Home },
  { id: 'calculator', fa: 'ماشین حساب', en: 'Calculator', icon: Calculator },
  { id: 'trade', fa: 'ترید', en: 'Trade', icon: ChartCandlestick },
  { id: 'trade-journal', fa: 'ژورنال ترید', en: 'Trade Journal', icon: NotebookPen },
  { id: 'trade-time', fa: 'زمان ترید', en: 'Trade Time', icon: Clock },
  { id: 'trade-news', fa: 'خبر ترید', en: 'Trade News', icon: Newspaper },
  { id: 'habits', fa: 'عادات', en: 'Habits', icon: Layers },
  { id: 'good-habits', fa: 'عادت‌های خوب', en: 'Good Habits', icon: ShieldCheck },
  { id: 'bad-habits', fa: 'عادت‌های بد', en: 'Bad Habits', icon: AlertTriangle },
  { id: 'roadmap', fa: 'نقشه راه', en: 'Roadmap', icon: Route },
  { id: 'time', fa: 'زمان', en: 'Time', icon: Timer },
  { id: 'pomodoro', fa: 'پومودورو', en: 'Pomodoro', icon: Timer },
  { id: 'alarm', fa: 'آلارم', en: 'Alarm', icon: AlarmClock },
  { id: 'calendar', fa: 'تقویم', en: 'Calendar', icon: CalendarDays },
  { id: 'tasks', fa: 'کارها', en: 'Tasks', icon: ListTodo },
  { id: 'goals', fa: 'هدف‌ها', en: 'Goals', icon: Target },
  { id: 'library', fa: 'کتابخانه', en: 'Library', icon: Library },
  { id: 'courses', fa: 'دوره‌ها', en: 'Courses', icon: GraduationCap },
  { id: 'challenges', fa: 'چلنج', en: 'Challenges', icon: Trophy },
  { id: 'books', fa: 'کتاب‌ها', en: 'Books', icon: BookOpen },
  { id: 'movies', fa: 'فیلم و سریال', en: 'Movies & Series', icon: Film },
  { id: 'shopping', fa: 'لیست خرید', en: 'Shopping List', icon: ShoppingCart },
  { id: 'moments', fa: 'بهترین لحظات', en: 'Best Moments', icon: Sparkles },
  { id: 'trips', fa: 'سفرها', en: 'Trips', icon: Plane },
  { id: 'finance', fa: 'مدیریت مالی', en: 'Finance', icon: Wallet },
  { id: 'settings', fa: 'تنظیمات', en: 'Settings', icon: Settings }
];

// ------------------------------------------------------------ config

type TradeWidgetView = 'sessions' | 'news';
type TimerWidgetView = 'pomodoro' | 'timer';

type WidgetConfig = {
  shortcutSection: string | null; // 1×1 target; null = not chosen yet
  tradeView: TradeWidgetView;
  timerView: TimerWidgetView;
};

const WIDGETS_KEY = 'setlifest_widgets_v1';

function loadWidgetConfig(): WidgetConfig {
  const fallback: WidgetConfig = {
    shortcutSection: null,
    tradeView: 'sessions',
    timerView: 'pomodoro'
  };
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(WIDGETS_KEY) || 'null'
    ) as Partial<WidgetConfig> | null;
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      shortcutSection:
        typeof parsed.shortcutSection === 'string' &&
        WIDGET_SECTIONS.some((s) => s.id === parsed.shortcutSection)
          ? parsed.shortcutSection
          : null,
      // Older saves could hold 'both'; a trade widget is now exactly
      // one type, so 'both' becomes زمان.
      tradeView: parsed.tradeView === 'news' ? 'news' : 'sessions',
      timerView: parsed.timerView === 'timer' ? 'timer' : 'pomodoro'
    };
  } catch {
    return fallback;
  }
}

// ------------------------------------------------------------ shared bits

const card =
  'bg-[#0E1118] border border-white/[0.09] shadow-[0_14px_34px_rgba(0,0,0,0.55)]';

function digits(text: string, isEn: boolean): string {
  return localizeDigits(text, isEn);
}

const pad2 = (value: number) => String(value).padStart(2, '0');

// HH:MM:SS countdown; hours keep growing past 24 (weekend close).
function countdownHms(targetMs: number, nowMs: number, isEn: boolean): string {
  const total = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return digits(`${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`, isEn);
}

// Timer clock: MM:SS, or H:MM:SS past an hour.
function timerClock(totalSec: number, isEn: boolean): string {
  const total = Math.max(0, Math.ceil(totalSec));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return digits(
    hours > 0
      ? `${hours}:${pad2(minutes)}:${pad2(seconds)}`
      : `${pad2(minutes)}:${pad2(seconds)}`,
    isEn
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel
}: {
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex rounded-2xl bg-[#161B26] border border-white/[0.08] p-1 gap-1"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`flex-1 min-w-0 rounded-xl px-2 py-2 text-[11px] font-black transition ${
            value === option.id
              ? 'bg-[#1D4ED8] text-white shadow-lg shadow-[#1D4ED8]/30'
              : 'text-white/55 hover:text-white'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function WidgetBlock({
  title,
  size,
  isEn,
  children,
  config
}: {
  title: string;
  size: string;
  isEn: boolean;
  children: React.ReactNode;
  config?: React.ReactNode;
}) {
  return (
    <section className={`rounded-[28px] p-5 space-y-4 ${card}`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-black text-white">{title}</h3>
        <span
          dir="ltr"
          className="rounded-full bg-[#1D4ED8]/20 border border-[#3B82F6]/40 px-2.5 py-1 text-[11px] font-black text-[#93C5FD] tabular-nums"
        >
          {digits(size, isEn)}
        </span>
      </div>
      {/* Home-screen backdrop: a dot grid like the launcher the widget
          will sit on, so the preview reads at widget scale. */}
      <div
        className="rounded-[24px] border border-white/[0.06] bg-[#080B12] px-3 py-5 flex justify-center"
        style={{
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1.5px)',
          backgroundSize: '22px 22px'
        }}
      >
        {children}
      </div>
      {config}
    </section>
  );
}

// ------------------------------------------------------------ 1×1 shortcut

function ShortcutWidget({
  isEn,
  section,
  onTap,
  onPick
}: {
  isEn: boolean;
  section: WidgetSection | null;
  onTap: () => void;
  onPick: () => void;
}) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  const Icon = section?.icon;
  return (
    <div className="relative w-[30%] max-w-[118px] min-w-[92px]">
      <button
        type="button"
        onClick={onTap}
        aria-label={
          section
            ? t(
                `ویجت ${section.fa} — باز کردن بخش`,
                `${section.en} widget — open section`
              )
            : t('ویجت میانبر — انتخاب بخش', 'Shortcut widget — choose a section')
        }
        className="w-full aspect-square rounded-[28%] bg-gradient-to-b from-[#131A2A] to-[#0B0F18] border border-white/[0.12] shadow-[0_16px_36px_rgba(0,0,0,0.6)] flex flex-col items-center justify-center gap-1.5 px-2 active:scale-[0.97] transition"
      >
        {section && Icon ? (
          <>
            <span className="w-11 h-11 rounded-2xl bg-[#1D4ED8] border border-[#3B82F6]/50 shadow-lg shadow-[#1D4ED8]/30 flex items-center justify-center">
              <Icon className="w-6 h-6 text-white" aria-hidden="true" />
            </span>
            <span className="text-[11px] font-black text-white leading-tight text-center">
              {isEn ? section.en : section.fa}
            </span>
          </>
        ) : (
          <>
            <img
              src={logoUrl}
              alt=""
              className="w-14 h-auto max-h-11 object-contain"
            />
            <span className="text-[11px] font-black text-white leading-tight">
              Setlifest
            </span>
          </>
        )}
      </button>
      {section && (
        <button
          type="button"
          onClick={onPick}
          aria-label={t('تغییر بخش ویجت', 'Change widget section')}
          className="absolute -top-2 -end-2 w-8 h-8 rounded-full bg-[#1D4ED8] border border-[#3B82F6]/60 shadow-lg shadow-[#1D4ED8]/40 flex items-center justify-center text-white active:scale-95 transition"
        >
          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function SectionPicker({
  isEn,
  selectedId,
  onSelect,
  onClose
}: {
  isEn: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('انتخاب بخش ویجت', 'Choose the widget section')}
      onClick={onClose}
    >
      <div
        className={`w-full max-w-md max-h-[86vh] overflow-y-auto rounded-t-[30px] sm:rounded-[30px] p-5 space-y-4 ${card}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-black text-white">
            {t('این ویجت برای کدام بخش باشد؟', 'Which section is this widget for?')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('بستن', 'Close')}
            className="w-9 h-9 rounded-xl bg-[#161B26] border border-white/[0.1] flex items-center justify-center text-white/70 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="grid grid-cols-4 gap-2.5">
          {WIDGET_SECTIONS.map((section) => {
            const Icon = section.icon;
            const selected = section.id === selectedId;
            return (
              <button
                key={section.id}
                type="button"
                aria-pressed={selected}
                onClick={() => onSelect(section.id)}
                className={`rounded-2xl px-1.5 py-3 flex flex-col items-center gap-1.5 border transition active:scale-[0.97] ${
                  selected
                    ? 'bg-[#1D4ED8]/25 border-[#3B82F6] shadow-lg shadow-[#1D4ED8]/25'
                    : 'bg-[#161B26] border-white/[0.08] hover:border-[#3B82F6]/50'
                }`}
              >
                <span
                  className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                    selected
                      ? 'bg-[#1D4ED8] border border-[#3B82F6]/60'
                      : 'bg-[#0E1118] border border-white/[0.1]'
                  }`}
                >
                  <Icon className="w-5 h-5 text-white" aria-hidden="true" />
                </span>
                <span className="text-[10px] font-black text-white leading-tight text-center">
                  {isEn ? section.en : section.fa}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ 5×4 trade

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

// Same local cache the خبر section keeps, so the widget and the news
// page share one calendar and one 12-hour refresh rhythm.
const FOREX_CACHE_KEY = 'setlifest_forex_calendar_v1';
const FOREX_REFRESH_MS = 12 * 60 * 60 * 1000;

function readForexCache(): { events: ForexEvent[]; fetchedAt: string } | null {
  try {
    const raw = window.localStorage.getItem(FOREX_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      events?: unknown;
      fetchedAt?: unknown;
    };
    if (
      typeof parsed.fetchedAt !== 'string' ||
      !Number.isFinite(Date.parse(parsed.fetchedAt)) ||
      !Array.isArray(parsed.events)
    ) {
      return null;
    }
    const events = parsed.events.filter(
      (event): event is ForexEvent =>
        Boolean(event) &&
        typeof event === 'object' &&
        typeof (event as ForexEvent).id === 'string' &&
        typeof (event as ForexEvent).title === 'string' &&
        typeof (event as ForexEvent).currency === 'string'
    );
    return events.length > 0
      ? { events, fetchedAt: parsed.fetchedAt }
      : null;
  } catch {
    return null;
  }
}

const FOREX_FILTERS_KEY = 'setlifest_forex_news_filters_v1';

function readNewsFilters(): { currencies: string[]; impacts: ForexImpact[] } {
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(FOREX_FILTERS_KEY) || 'null'
    ) as { currencies?: unknown; impacts?: unknown } | null;
    if (!parsed || typeof parsed !== 'object')
      return { currencies: [], impacts: [] };
    return {
      currencies: Array.isArray(parsed.currencies)
        ? parsed.currencies.filter(
            (code): code is string =>
              typeof code === 'string' && /^[A-Z]{3}$/.test(code)
          )
        : [],
      impacts: Array.isArray(parsed.impacts)
        ? (['High', 'Medium', 'Low', 'Holiday'] as ForexImpact[]).filter(
            (impact) => (parsed.impacts as unknown[]).includes(impact)
          )
        : []
    };
  } catch {
    return { currencies: [], impacts: [] };
  }
}

function useForexEvents(): {
  events: ForexEvent[];
  status: 'loading' | 'ready' | 'error';
  retry: () => void;
} {
  const [cache, setCache] = useState(readForexCache);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    cache ? 'ready' : 'loading'
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const current = readForexCache();
    const fresh =
      current &&
      Date.now() - Date.parse(current.fetchedAt) < FOREX_REFRESH_MS;
    if (fresh && attempt === 0) {
      setCache(current);
      setStatus('ready');
      return;
    }
    let cancelled = false;
    if (!current) setStatus('loading');
    api
      .getForexCalendar({})
      .then((result) => {
        if (cancelled) return;
        if (result.ok && result.events.length > 0) {
          const next = { events: result.events, fetchedAt: result.fetchedAt };
          try {
            window.localStorage.setItem(FOREX_CACHE_KEY, JSON.stringify(next));
          } catch {
            // Storage full/blocked: the in-memory copy still renders.
          }
          setCache(next);
          setStatus('ready');
        } else if (!current) {
          setStatus('error');
        }
      })
      .catch(() => {
        if (!cancelled && !current) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return {
    events: cache?.events ?? [],
    status,
    retry: () => setAttempt((n) => n + 1)
  };
}

const IMPACT_BADGE: Record<ForexImpact, string> = {
  High: 'bg-red-500/20 text-red-400 border-red-500/40',
  Medium: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  Low: 'bg-white/[0.08] text-white/55 border-white/[0.14]',
  Holiday: 'bg-purple-500/20 text-purple-300 border-purple-500/40'
};

// Tehran calendar day of an instant, for امروز / فردا labels.
function tehranDayKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function eventDayLabel(at: Date, now: Date, isEn: boolean): string {
  const key = tehranDayKey(at);
  if (key === tehranDayKey(now)) return isEn ? 'Today' : 'امروز';
  if (key === tehranDayKey(new Date(now.getTime() + 24 * 3600 * 1000))) {
    return isEn ? 'Tomorrow' : 'فردا';
  }
  // Jalali weekday + day, in both languages like the rest of the app.
  return new Intl.DateTimeFormat(
    isEn ? 'en-u-ca-persian' : 'fa-IR-u-ca-persian',
    { timeZone: 'Asia/Tehran', weekday: 'long', day: 'numeric', month: 'long' }
  ).format(at);
}

// The circular 24-hour session clock: one coloured arc per session
// (Tehran hours), a hand for now, and the live countdown in the
// centre — to the active session's close or the next session's start.
function SessionClock({
  isEn,
  now,
  snapshot
}: {
  isEn: boolean;
  now: Date;
  snapshot: ReturnType<typeof getTradeSessionsSnapshot>;
}) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  const R = 52;
  const C = 2 * Math.PI * R;
  const nowMinutes = minutesInZone(now, 'Asia/Tehran');
  const handAngle = (nowMinutes / 1440) * Math.PI * 2 - Math.PI / 2;
  const reopenAt = snapshot.reopenAt;
  const primary = snapshot.primary;
  const centre = reopenAt
    ? {
        clock: countdownHms(reopenAt.getTime(), now.getTime(), isEn),
        label: t('تا باز شدن بازار', 'until market opens')
      }
    : primary
      ? {
          clock: countdownHms(primary.target.getTime(), now.getTime(), isEn),
          label: primary.open
            ? t(
                `تا پایان ${primary.fa}`,
                `until ${primary.en} closes`
              )
            : t(
                `تا شروع ${primary.fa}`,
                `until ${primary.en} opens`
              )
        }
      : { clock: '', label: '' };

  return (
    <div className="relative w-[104px] h-[104px] shrink-0">
      <svg viewBox="0 0 120 120" className="w-full h-full" aria-hidden="true">
        <circle
          cx="60"
          cy="60"
          r={R}
          fill="none"
          stroke="rgba(255,255,255,0.07)"
          strokeWidth="7"
        />
        {Array.from({ length: 24 }, (_, hour) => {
          const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
          const inner = hour % 6 === 0 ? R - 9 : R - 6;
          return (
            <line
              key={hour}
              x1={60 + inner * Math.cos(angle)}
              y1={60 + inner * Math.sin(angle)}
              x2={60 + (R - 4) * Math.cos(angle)}
              y2={60 + (R - 4) * Math.sin(angle)}
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="1.2"
            />
          );
        })}
        {snapshot.sessions.map((session) => {
          const startMin = minutesInZone(session.start, 'Asia/Tehran');
          const durationMin = Math.min(
            1439,
            Math.max(10, (session.end.getTime() - session.start.getTime()) / 60000)
          );
          const length = (durationMin / 1440) * C;
          return (
            <circle
              key={session.id}
              cx="60"
              cy="60"
              r={R}
              fill="none"
              stroke={session.color}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={`${Math.max(2, length - 3)} ${C}`}
              strokeDashoffset={-(startMin / 1440) * C}
              transform="rotate(-90 60 60)"
              opacity={reopenAt || session.finished ? 0.22 : session.open ? 1 : 0.75}
            />
          );
        })}
        <line
          x1="60"
          y1="60"
          x2={60 + (R - 12) * Math.cos(handAngle)}
          y2={60 + (R - 12) * Math.sin(handAngle)}
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle
          cx={60 + (R - 12) * Math.cos(handAngle)}
          cy={60 + (R - 12) * Math.sin(handAngle)}
          r="3"
          fill="#2DD4BF"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
        {centre.clock ? (
          <>
            <span
              dir="ltr"
              className="text-[13px] font-black text-[#2DD4BF] tabular-nums leading-none"
            >
              {centre.clock}
            </span>
            <span className="mt-1 text-[9px] font-bold text-white/55 leading-tight">
              {centre.label}
            </span>
          </>
        ) : (
          <span className="text-[10px] font-bold text-white/45">
            {t('سشنی انتخاب نشده', 'No sessions selected')}
          </span>
        )}
      </div>
    </div>
  );
}

function TradeWidget({
  isEn,
  now,
  view,
  onOpenTime,
  onOpenNews
}: {
  isEn: boolean;
  now: Date;
  view: TradeWidgetView;
  onOpenTime: () => void;
  onOpenNews: () => void;
}) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  // Sessions recomputed on a 5-second rhythm; countdowns tick each
  // second from the snapshot's targets.
  const snapshotKey = Math.floor(now.getTime() / 5000);
  const snapshot = useMemo(
    () => getTradeSessionsSnapshot(new Date()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshotKey]
  );
  const { events, status, retry } = useForexEvents();

  const upcoming = useMemo(() => {
    const nowMs = now.getTime();
    return events
      .filter((event) => {
        if (!event.at) return false;
        const atMs = Date.parse(event.at);
        return Number.isFinite(atMs) && atMs > nowMs;
      })
      .sort((a, b) => Date.parse(a.at ?? '') - Date.parse(b.at ?? ''));
    // Recomputed each minute; the countdown itself ticks per second.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, Math.floor(now.getTime() / 60000)]);
  // The news widget follows the filters set inside the app's خبر
  // section (currencies + impacts; nothing chosen = everything).
  const newsFilters = readNewsFilters();
  const shown = upcoming.filter(
    (event) =>
      (newsFilters.currencies.length === 0 ||
        newsFilters.currencies.includes(event.currency)) &&
      (newsFilters.impacts.length === 0 ||
        newsFilters.impacts.includes(event.impact))
  );
  const filterPill =
    newsFilters.currencies.length === 0 && newsFilters.impacts.length === 0
      ? t('همه خبرها', 'All events')
      : [
          newsFilters.currencies.slice(0, 3).join(' · '),
          newsFilters.impacts
            .map((impact) =>
              isEn
                ? impact
                : impact === 'High'
                  ? 'مهم'
                  : impact === 'Medium'
                    ? 'متوسط'
                    : impact === 'Low'
                      ? 'کم'
                      : 'تعطیل'
            )
            .join(' · ')
        ]
          .filter(Boolean)
          .join(' — ');
  const nextEvent = shown[0] ?? null;
  // The following rows sit under one day label (e.g. فردا), so they
  // are the next events of that same Tehran day.
  const followingFirst = shown[1] ?? null;
  const following = followingFirst?.at
    ? shown
        .slice(1)
        .filter(
          (event) =>
            event.at &&
            tehranDayKey(new Date(event.at)) ===
              tehranDayKey(new Date(followingFirst.at ?? ''))
        )
        .slice(0, 2)
    : [];
  const followingDay =
    following[0]?.at != null
      ? eventDayLabel(new Date(following[0].at), now, isEn)
      : '';

  const sessionsPart = (
    <button
      type="button"
      onClick={onOpenTime}
      aria-label={t('سشن‌های من — باز کردن زمان ترید', 'My sessions — open trade time')}
      className="w-full text-start active:scale-[0.995] transition"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-teal-400/15 border border-teal-300/30 flex items-center justify-center">
            <Globe className="w-4 h-4 text-[#2DD4BF]" aria-hidden="true" />
          </span>
          <span className="text-[15px] font-black text-white">
            {t('سشن‌های من', 'My Sessions')}
          </span>
        </span>
        <span dir="ltr" className="text-[11px] font-bold text-white/40 tabular-nums">
          {formatZoneClock(now, 'Asia/Tehran', isEn)}
        </span>
      </span>
      {snapshot.reopenAt ? (
        <span className="mt-2 block text-center">
          <span className="block text-sm font-black text-white">
            {t('بازار بسته است', 'Market is closed')}
          </span>
          <span className="mt-0.5 block text-[11px] font-bold text-white/55">
            {t(
              `بازار روز دوشنبه باز می‌شود · ${formatZoneClock(snapshot.reopenAt, 'Asia/Tehran', isEn)} به وقت تهران`,
              `Opens Monday · ${formatZoneClock(snapshot.reopenAt, 'Asia/Tehran', isEn)} Tehran`
            )}
          </span>
        </span>
      ) : null}
      <span className="mt-2.5 flex items-center gap-3">
        <span className="flex-1 min-w-0 space-y-1.5">
          {snapshot.sessions.length === 0 ? (
            <span className="block text-[11px] font-bold text-white/45">
              {t(
                'سشنی انتخاب نشده است؛ از زمان ترید انتخاب کنید.',
                'No sessions selected; pick them in Trade Time.'
              )}
            </span>
          ) : (
            snapshot.sessions.map((session) => (
              <span
                key={session.id}
                className={`flex items-center justify-between gap-2 ${
                  snapshot.reopenAt || session.finished ? 'opacity-40' : ''
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: session.color }}
                    aria-hidden="true"
                  />
                  <span className="text-[12px] font-black text-white truncate">
                    {isEn ? session.en : session.fa}
                  </span>
                  {session.open && !snapshot.reopenAt && (
                    <span className="rounded-full bg-emerald-400/15 border border-emerald-300/35 px-1.5 py-px text-[9px] font-black text-emerald-300 shrink-0">
                      {t('باز است', 'Open')}
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-bold text-white/50 whitespace-nowrap">
                  {t('شروع', 'Opens')}{' '}
                  <span dir="ltr" className="tabular-nums">
                    {formatZoneClock(session.start, 'Asia/Tehran', isEn)}
                  </span>
                </span>
              </span>
            ))
          )}
        </span>
        <SessionClock isEn={isEn} now={now} snapshot={snapshot} />
      </span>
    </button>
  );

  const newsPart = (
    <div>
      <button
        type="button"
        onClick={onOpenNews}
        aria-label={t('تقویم اقتصادی — باز کردن خبر ترید', 'Economic calendar — open trade news')}
        className="w-full text-start active:scale-[0.995] transition"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-teal-400/15 border border-teal-300/30 flex items-center justify-center">
              <CalendarDays className="w-4 h-4 text-[#2DD4BF]" aria-hidden="true" />
            </span>
            <span className="text-[15px] font-black text-white">
              {t('تقویم اقتصادی', 'Economic Calendar')}
            </span>
          </span>
          {nextEvent && (
            <span className="rounded-full bg-white/[0.07] border border-white/[0.1] px-2 py-0.5 text-[10px] font-black text-white/60">
              {filterPill}
            </span>
          )}
        </span>

        {status === 'loading' ? (
          <span className="mt-3 block text-center text-[11px] font-bold text-white/45">
            {t('در حال گرفتن خبرها…', 'Fetching the calendar…')}
          </span>
        ) : status === 'error' ? (
          <span className="mt-3 block text-center text-[11px] font-bold text-white/45">
            {t(
              'تقویم اقتصادی الان در دسترس نیست.',
              'The economic calendar is unavailable right now.'
            )}
          </span>
        ) : !nextEvent ? (
          <span className="mt-3 block text-center text-[11px] font-bold text-white/45">
            {t(
              'خبر پیش‌رویی با فیلترهای برنامه نیست.',
              'No upcoming event matches the app filters.'
            )}
          </span>
        ) : (
          <>
            <span className="mt-2.5 flex items-start gap-3">
              <span className="shrink-0 text-center">
                <span
                  dir="ltr"
                  className="block text-[17px] font-black text-red-400 tabular-nums leading-none"
                >
                  {countdownHms(Date.parse(nextEvent.at ?? ''), now.getTime(), isEn)}
                </span>
                <span className="mt-1 block text-[9px] font-bold text-white/45">
                  {t('تا خبر بعدی', 'until next event')}
                </span>
              </span>
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-2">
                  <span
                    dir="ltr"
                    className="text-[16px] font-black text-white truncate text-left"
                  >
                    {nextEvent.title}
                  </span>
                  <span
                    className={`rounded-lg border px-1.5 py-px text-[10px] font-black shrink-0 ${IMPACT_BADGE[nextEvent.impact]}`}
                  >
                    {nextEvent.currency}
                  </span>
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] font-black text-white/70">
                  <span dir="ltr" className="tabular-nums">
                    {nextEvent.at
                      ? formatZoneClock(new Date(nextEvent.at), 'Asia/Tehran', isEn)
                      : ''}
                  </span>
                  {nextEvent.forecast && (
                    <span>
                      {t('پیش‌بینی', 'Forecast')}{' '}
                      <span dir="ltr">{nextEvent.forecast}</span>
                    </span>
                  )}
                  {nextEvent.previous && (
                    <span>
                      {t('قبلی', 'Previous')}{' '}
                      <span dir="ltr">{nextEvent.previous}</span>
                    </span>
                  )}
                </span>
              </span>
            </span>
            {following.length > 0 && (
              <span className="mt-2.5 block border-t border-white/[0.08] pt-2">
                <span className="block text-[11px] font-black text-[#2DD4BF]">
                  {followingDay}
                </span>
                {following.map((event) => (
                  <span
                    key={event.id}
                    className="mt-1 flex items-center gap-2"
                  >
                    <span
                      dir="ltr"
                      className="flex-1 min-w-0 truncate text-left text-[13px] font-black text-white/95"
                    >
                      {event.title}
                    </span>
                    <span
                      className={`rounded-lg border px-1.5 py-px text-[10px] font-black shrink-0 ${IMPACT_BADGE[event.impact]}`}
                    >
                      {event.currency}
                    </span>
                    <span
                      dir="ltr"
                      className="text-[11px] font-bold text-white/50 tabular-nums shrink-0"
                    >
                      {event.at
                        ? formatZoneClock(new Date(event.at), 'Asia/Tehran', isEn)
                        : ''}
                    </span>
                  </span>
                ))}
              </span>
            )}
          </>
        )}
      </button>
      {status === 'error' && (
        <button
          type="button"
          onClick={retry}
          className="mt-2 mx-auto flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] px-3 py-1.5 text-[11px] font-black text-white active:scale-95 transition"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          {t('تلاش دوباره', 'Retry')}
        </button>
      )}
    </div>
  );

  return (
    <div className="w-full max-w-[430px] rounded-[26px] bg-gradient-to-b from-[#0D1526] to-[#0A0E17] border border-white/[0.12] shadow-[0_18px_40px_rgba(0,0,0,0.6)] px-4 py-3.5">
      {view === 'sessions' ? sessionsPart : newsPart}
    </div>
  );
}

// ------------------------------------------------------------ 2×2 tasks

export type WidgetTaskItem = {
  id: string;
  parentId?: string; // set for toggle sub-items
  title: string;
  done: boolean;
};

export type WidgetTaskDay = {
  id: string; // sat..fri
  labelFa: string;
  labelEn: string;
  items: WidgetTaskItem[];
};

const JALALI_MONTHS_FA = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'
];
const JALALI_MONTHS_EN = [
  'Farvardin', 'Ordibehesht', 'Khordad', 'Tir', 'Mordad', 'Shahrivar',
  'Mehr', 'Aban', 'Azar', 'Dey', 'Bahman', 'Esfand'
];
const WEEK_NAMES_FA = ['هفته اول', 'هفته دوم', 'هفته سوم', 'هفته چهارم'];
const WEEK_NAMES_EN = ['Week 1', 'Week 2', 'Week 3', 'Week 4'];
const TODAY_DAY_IDS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// Aurora (شفق) backdrop for the tasks widget: northern-lights ribbons
// over the app's dark blue, nothing written on it but the title.
const AURORA_BG =
  'radial-gradient(120% 70% at 85% -10%, rgba(45,212,191,0.38), transparent 55%),' +
  'radial-gradient(110% 65% at 10% 0%, rgba(74,222,128,0.26), transparent 52%),' +
  'radial-gradient(130% 80% at 50% 115%, rgba(124,58,237,0.34), transparent 58%),' +
  'radial-gradient(90% 60% at 95% 90%, rgba(59,130,246,0.30), transparent 55%),' +
  'linear-gradient(180deg, #0A1220 0%, #070B14 100%)';

function TasksWidget({
  isEn,
  month,
  week,
  days,
  configured,
  onOpenSettings,
  onToggleItem
}: {
  isEn: boolean;
  month: number | null;
  week: number | null;
  rangeLabel: string;
  days: WidgetTaskDay[];
  // False until the user picks a week/month in the widget settings:
  // the resting widget is only «کارهای روزانه» centred on aurora.
  configured: boolean;
  onOpenSettings: () => void;
  onToggleItem: (item: WidgetTaskItem) => void;
}) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  const hasWeek = month !== null && week !== null;
  const todayId = TODAY_DAY_IDS[new Date().getDay()] ?? 'sat';
  const total = days.reduce((sum, day) => sum + day.items.length, 0);
  const done = days.reduce(
    (sum, day) => sum + day.items.filter((item) => item.done).length,
    0
  );

  if (!configured || total === 0) {
    return (
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label={t(
          'کارهای روزانه — تنظیمات ویجت',
          'Daily Tasks — widget settings'
        )}
        className="w-[62%] max-w-[248px] min-w-[196px] aspect-square rounded-[26px] border border-white/[0.14] shadow-[0_18px_40px_rgba(0,0,0,0.6)] flex items-center justify-center active:scale-[0.99] transition"
        style={{ background: AURORA_BG }}
      >
        <span className="text-[22px] font-black text-white tracking-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]">
          {t('کارهای روزانه', 'Daily Tasks')}
        </span>
      </button>
    );
  }

  return (
    <div
      className="w-[62%] max-w-[248px] min-w-[196px] aspect-square rounded-[26px] border border-white/[0.14] shadow-[0_18px_40px_rgba(0,0,0,0.6)] px-3.5 py-3 flex flex-col"
      style={{ background: AURORA_BG }}
    >
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label={t(
          'کارهای روزانه — تغییر هفته یا ماه',
          'Daily tasks — change week or month'
        )}
        className="w-full text-center shrink-0 active:scale-[0.99] transition"
      >
        <span className="block text-[15px] font-black text-white leading-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]">
          {t('کارهای روزانه', 'Daily Tasks')}
        </span>
      </button>

      <div className="flex-1 min-h-0 overflow-y-auto mt-2 space-y-2 pe-0.5">
          {days.map((day) => (
            <div key={day.id}>
              <p
                className={`text-[10px] font-black ${
                  day.id === todayId ? 'text-[#60A5FA]' : 'text-white/45'
                }`}
              >
                {isEn ? day.labelEn : day.labelFa}
                {day.id === todayId ? ` · ${t('امروز', 'Today')}` : ''}
              </p>
              {day.items.length === 0 ? (
                <p className="text-[10px] font-bold text-white/30">
                  {t('بدون کار', 'No tasks')}
                </p>
              ) : (
                <ul className="mt-0.5 space-y-1">
                  {day.items.map((item) => (
                    <li key={`${item.parentId ?? ''}:${item.id}`}>
                      <button
                        type="button"
                        onClick={() => onToggleItem(item)}
                        aria-pressed={item.done}
                        aria-label={item.title}
                        className="w-full flex items-center gap-1.5 text-start active:scale-[0.99] transition"
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            item.done
                              ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                              : 'bg-transparent border-white/30 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />
                        </span>
                        <span
                          dir="auto"
                          className={`flex-1 min-w-0 truncate text-[11px] font-bold ${
                            item.done
                              ? 'text-white/40 line-through'
                              : 'text-white/90'
                          }`}
                        >
                          {item.title}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
      </div>

      {hasWeek && total > 0 && (
        <div className="shrink-0 mt-2">
          <div className="flex items-center justify-between text-[10px] font-black text-white/50">
            <span>{t('پیشرفت هفته', 'Week progress')}</span>
            <span dir="ltr" className="tabular-nums">
              {digits(`${done}/${total}`, isEn)}
            </span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#1D4ED8] transition-all duration-300"
              style={{ width: `${Math.round((done / total) * 100)}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------ 4×2 timer

export type WidgetTimerInfo = {
  pomoPhase: 'focus' | 'break' | 'longBreak';
  pomoRound: number;
  pomoRounds: number;
  pomoRemainingSec: number;
  pomoDurationSec: number;
  pomoRunning: boolean;
  pomoFinished: boolean;
  timerRemainingSec: number;
  timerDurationSec: number;
  timerRunning: boolean;
  timerFinished: boolean;
};

function TimerHalf({
  isEn,
  title,
  subtitle,
  clock,
  progress,
  running,
  finished,
  onOpen,
  onToggle
}: {
  isEn: boolean;
  title: string;
  subtitle: string;
  clock: string;
  progress: number; // 0..1 remaining
  running: boolean;
  finished: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  const ringR = 52;
  const ringC = 2 * Math.PI * ringR;
  const fraction = Math.max(0, Math.min(1, progress));
  const accent = finished ? '#22C55E' : '#3B82F6';
  const headAngle = ((-90 + (1 - fraction) * 360) * Math.PI) / 180;
  return (
    <div className="flex-1 min-w-0 flex flex-col items-center justify-center gap-1.5 px-2 py-1">
      <button
        type="button"
        onClick={onOpen}
        aria-label={t(`${title} — باز کردن زمان`, `${title} — open Time`)}
        className="flex flex-col items-center gap-1 active:scale-[0.98] transition"
      >
        <span className="flex items-center gap-1.5">
          <Timer className="w-3.5 h-3.5 text-[#60A5FA]" aria-hidden="true" />
          <span className="text-[12px] font-black text-white">{title}</span>
        </span>
        {/* The pomodoro/timer progress circle, same design as the
            in-app ring: thin arc on a faint track, quiet ticks, a dot
            at the arc's head, the clock in the middle. */}
        <span className="relative block w-[118px] h-[118px]">
          <svg viewBox="0 0 120 120" className="block w-full h-full" aria-hidden="true">
            <circle cx="60" cy="60" r="48" fill="#0A0D13" stroke="rgba(255,255,255,0.06)" />
            {Array.from({ length: 12 }, (_, i) => {
              const a = ((i * 30 - 90) * Math.PI) / 180;
              return (
                <line
                  key={i}
                  x1={60 + 40 * Math.cos(a)}
                  y1={60 + 40 * Math.sin(a)}
                  x2={60 + 44 * Math.cos(a)}
                  y2={60 + 44 * Math.sin(a)}
                  stroke="rgba(255,255,255,0.16)"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              );
            })}
            <circle cx="60" cy="60" r={ringR} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="5" />
            <circle
              cx="60"
              cy="60"
              r={ringR}
              fill="none"
              stroke={accent}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={ringC}
              strokeDashoffset={ringC * (1 - fraction)}
              transform="rotate(-90 60 60)"
              style={{ transition: 'stroke-dashoffset 0.3s linear' }}
            />
            {fraction > 0.001 && fraction < 0.999 && (
              <circle
                cx={60 + ringR * Math.cos(headAngle)}
                cy={60 + ringR * Math.sin(headAngle)}
                r="3.2"
                fill="#FFFFFF"
                stroke={accent}
                strokeWidth="2"
              />
            )}
          </svg>
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-4 text-center">
            <span
              dir="ltr"
              className={`text-[21px] font-black tabular-nums leading-none ${
                finished ? 'text-emerald-300' : 'text-white'
              }`}
            >
              {clock}
            </span>
            <span className="text-[9px] font-bold text-white/50 leading-tight">
              {subtitle}
            </span>
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={onToggle}
        aria-label={
          running
            ? t(`توقف ${title}`, `Pause ${title}`)
            : t(`شروع ${title}`, `Start ${title}`)
        }
        className="mt-0.5 w-10 h-10 rounded-full bg-[#1D4ED8] border border-[#3B82F6]/60 shadow-lg shadow-[#1D4ED8]/35 flex items-center justify-center text-white active:scale-95 transition"
      >
        {running ? (
          <Pause className="w-4.5 h-4.5" aria-hidden="true" />
        ) : (
          <Play className="w-4.5 h-4.5" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

function TimerWidget({
  isEn,
  info,
  view,
  onOpenMode,
  onTogglePomodoro,
  onToggleTimer
}: {
  isEn: boolean;
  info: WidgetTimerInfo;
  view: TimerWidgetView;
  onOpenMode: (mode: 'pomodoro' | 'normal') => void;
  onTogglePomodoro: () => void;
  onToggleTimer: () => void;
}) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  const phaseLabel =
    info.pomoPhase === 'break'
      ? t('استراحت کوتاه', 'Short break')
      : info.pomoPhase === 'longBreak'
        ? t('استراحت بلند', 'Long break')
        : t('تمرکز', 'Focus');
  const pomoSubtitle = info.pomoFinished
    ? t('تمام شد', 'Finished')
    : `${phaseLabel} · ${t('دور', 'Round')} ${digits(
        `${info.pomoRound}/${info.pomoRounds}`,
        isEn
      )}${info.pomoRunning ? '' : ` · ${t('متوقف', 'Paused')}`}`;
  const timerSubtitle = info.timerFinished
    ? t('تمام شد', 'Finished')
    : info.timerRunning
      ? t('در حال اجرا', 'Running')
      : t('آماده', 'Ready');

  return (
    <div className="w-full max-w-[300px] rounded-[26px] bg-gradient-to-b from-[#0D1526] to-[#0A0E17] border border-white/[0.12] shadow-[0_18px_40px_rgba(0,0,0,0.6)] px-3 py-3 flex items-stretch">
      {view === 'pomodoro' ? (
        <TimerHalf
          isEn={isEn}
          title={t('پومودورو', 'Pomodoro')}
          subtitle={pomoSubtitle}
          clock={timerClock(info.pomoRemainingSec, isEn)}
          progress={
            info.pomoDurationSec > 0
              ? info.pomoRemainingSec / info.pomoDurationSec
              : 0
          }
          running={info.pomoRunning}
          finished={info.pomoFinished}
          onOpen={() => onOpenMode('pomodoro')}
          onToggle={onTogglePomodoro}
        />
      ) : (
        <TimerHalf
          isEn={isEn}
          title={t('تایمر', 'Timer')}
          subtitle={timerSubtitle}
          clock={timerClock(info.timerRemainingSec, isEn)}
          progress={
            info.timerDurationSec > 0
              ? info.timerRemainingSec / info.timerDurationSec
              : 0
          }
          running={info.timerRunning}
          finished={info.timerFinished}
          onOpen={() => onOpenMode('normal')}
          onToggle={onToggleTimer}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------ widgets page

export default function WidgetsPage({
  isEn,
  onNavigate,
  taskMonth,
  taskWeek,
  taskRangeLabel,
  taskDays,
  onSelectTaskWeek,
  onToggleTaskItem,
  timerInfo,
  onOpenTimerMode,
  onTogglePomodoro,
  onToggleTimer
}: {
  isEn: boolean;
  onNavigate: (sectionId: string) => void;
  taskMonth: number | null;
  taskWeek: number | null;
  taskRangeLabel: string;
  taskDays: WidgetTaskDay[];
  onSelectTaskWeek: (month: number | null, week: number | null) => void;
  onToggleTaskItem: (item: WidgetTaskItem) => void;
  timerInfo: WidgetTimerInfo;
  onOpenTimerMode: (mode: 'pomodoro' | 'normal') => void;
  onTogglePomodoro: () => void;
  onToggleTimer: () => void;
}) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  const [config, setConfig] = useState<WidgetConfig>(loadWidgetConfig);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Tasks widget: resting title-only until a week/month is picked in
  // its settings (tapping the widget opens them).
  const [tasksConfigured, setTasksConfigured] = useState(false);
  const [tasksSettingsOpen, setTasksSettingsOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  // Week picker draft: applied to کارها as soon as both halves are set.
  const [draftMonth, setDraftMonth] = useState<number | null>(taskMonth);
  const [draftWeek, setDraftWeek] = useState<number | null>(taskWeek);

  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(WIDGETS_KEY, JSON.stringify(config));
    } catch {
      // Storage blocked: choices still apply for this visit.
    }
  }, [config]);

  useEffect(() => {
    setDraftMonth(taskMonth);
    setDraftWeek(taskWeek);
  }, [taskMonth, taskWeek]);

  const shortcutSection =
    WIDGET_SECTIONS.find((s) => s.id === config.shortcutSection) ?? null;

  const applyWeekDraft = (month: number | null, week: number | null) => {
    setDraftMonth(month);
    setDraftWeek(week);
    if (month !== null && week !== null) onSelectTaskWeek(month, week);
  };

  const selectClass =
    'flex-1 min-w-0 rounded-2xl bg-[#161B26] border border-white/[0.12] px-3 py-2.5 text-xs font-black text-white outline-none focus:border-[#3B82F6]';

  return (
    <div className="space-y-4">
      <div className={`rounded-[28px] p-5 flex items-center gap-4 ${card}`}>
        <img
          src={logoUrl}
          alt={t('لوگوی Setlifest', 'Setlifest logo')}
          className="w-20 h-auto shrink-0"
        />
        <div className="min-w-0">
          <h2 className="text-lg font-black text-white">
            {t('ویجت‌های Setlifest', 'Setlifest Widgets')}
          </h2>
          <p className="mt-1 text-xs font-bold text-white/55 leading-relaxed">
            {t(
              'پیش‌نمایش زندهٔ ویجت‌های صفحهٔ اصلی گوشی؛ هر ویجت را همین‌جا تنظیم کنید تا در نسخهٔ اپ همان‌طور دیده شود.',
              'Live previews of the phone home-screen widgets; configure each one here and the app version will look the same.'
            )}
          </p>
        </div>
      </div>

      <WidgetBlock
        title={t('ویجت میانبر', 'Shortcut Widget')}
        size="1×1"
        isEn={isEn}
        config={
          <div className="space-y-2">
            <p className="text-[11px] font-bold text-white/50 leading-relaxed">
              {shortcutSection
                ? t(
                    `با زدن روی ویجت، مستقیم بخش «${shortcutSection.fa}» باز می‌شود. برای تغییر بخش، روی مداد بزنید.`,
                    `Tapping the widget opens ${shortcutSection.en} directly. Tap the pencil to change the section.`
                  )
                : t(
                    'روی ویجت بزنید و انتخاب کنید برای کدام بخش باشد؛ بعد اسم و آیکن همان بخش روی ویجت می‌آید.',
                    'Tap the widget and choose its section; its name and icon will appear on the widget.'
                  )}
            </p>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="w-full rounded-2xl bg-[#161B26] border border-white/[0.1] px-4 py-2.5 text-xs font-black text-white hover:border-[#3B82F6]/60 transition"
            >
              {shortcutSection
                ? t(
                    `بخش فعلی: ${shortcutSection.fa} — تغییر`,
                    `Current section: ${shortcutSection.en} — change`
                  )
                : t('انتخاب بخش', 'Choose a section')}
            </button>
          </div>
        }
      >
        <ShortcutWidget
          isEn={isEn}
          section={shortcutSection}
          onTap={() => {
            if (shortcutSection) onNavigate(shortcutSection.id);
            else setPickerOpen(true);
          }}
          onPick={() => setPickerOpen(true)}
        />
      </WidgetBlock>

      <WidgetBlock
        title={t('ویجت ترید', 'Trade Widget')}
        size="5×4"
        isEn={isEn}
        config={
          <div className="space-y-2.5">
            <Segmented
              ariaLabel={t('نمایش ویجت ترید', 'Trade widget view')}
              value={config.tradeView}
              onChange={(tradeView) =>
                setConfig((prev) => ({ ...prev, tradeView }))
              }
              options={[
                { id: 'sessions', label: t('زمان', 'Time') },
                { id: 'news', label: t('خبر', 'News') }
              ]}
            />
            <p className="text-[11px] font-bold text-white/50 leading-relaxed">
              {t(
                'هر ویجت ترید فقط یک نوع است: زمان یا خبر (۵ افقی × ۴ عمودی). فیلترهای خبر از تنظیمات بخش خبر داخل برنامه گرفته می‌شود و ساعت‌ها به وقت تهران است.',
                'Each trade widget is exactly one type: Time or News (5 wide × 4 tall). News filters come from the in-app News settings; times are Tehran time.'
              )}
            </p>
          </div>
        }
      >
        <TradeWidget
          isEn={isEn}
          now={now}
          view={config.tradeView}
          onOpenTime={() => onNavigate('trade-time')}
          onOpenNews={() => onNavigate('trade-news')}
        />
      </WidgetBlock>

      <WidgetBlock
        title={t('ویجت کارها', 'Tasks Widget')}
        size="2×2"
        isEn={isEn}
        config={
          <div className="space-y-2.5">
            <div className="flex gap-2">
              <select
                aria-label={t('ماه هفته', 'Week month')}
                className={selectClass}
                value={draftMonth ?? ''}
                onChange={(e) =>
                  applyWeekDraft(
                    e.target.value ? Number(e.target.value) : null,
                    draftWeek
                  )
                }
              >
                <option value="">{t('ماه', 'Month')}</option>
                {(isEn ? JALALI_MONTHS_EN : JALALI_MONTHS_FA).map(
                  (name, index) => (
                    <option key={name} value={index + 1}>
                      {name}
                    </option>
                  )
                )}
              </select>
              <select
                aria-label={t('هفته', 'Week')}
                className={selectClass}
                value={draftWeek ?? ''}
                onChange={(e) =>
                  applyWeekDraft(
                    draftMonth,
                    e.target.value ? Number(e.target.value) : null
                  )
                }
              >
                <option value="">{t('هفته', 'Week')}</option>
                {(isEn ? WEEK_NAMES_EN : WEEK_NAMES_FA).map((name, index) => (
                  <option key={name} value={index + 1}>
                    {name}
                  </option>
                ))}
              </select>
              {(taskMonth !== null || draftMonth !== null) && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftMonth(null);
                    setDraftWeek(null);
                    onSelectTaskWeek(null, null);
                  }}
                  aria-label={t('حذف هفته انتخاب‌شده', 'Clear selected week')}
                  className="px-3 rounded-2xl bg-[#161B26] border border-white/[0.1] text-white/60 hover:text-white transition shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <p className="text-[11px] font-bold text-white/50 leading-relaxed">
              {t(
                'روی ویجت بزنید تا تنظیماتش بیاید: انتخاب کنید کارهای روزانه برای کدام هفته و کدام ماه باشد؛ بعد از انتخاب، کارهای همان دوره خودکار در ویجت می‌آید و تیک هر کار از روی خود ویجت زده می‌شود.',
                'Tap the widget for its settings: choose which week and month the daily tasks belong to; after choosing, that period’s tasks show automatically and each task can be ticked on the widget.'
              )}
            </p>
          </div>
        }
      >
        <TasksWidget
          isEn={isEn}
          month={taskMonth}
          week={taskWeek}
          rangeLabel={taskRangeLabel}
          days={taskDays}
          configured={tasksConfigured}
          onOpenSettings={() => setTasksSettingsOpen(true)}
          onToggleItem={onToggleTaskItem}
        />
      </WidgetBlock>

      <WidgetBlock
        title={t('ویجت زمان', 'Time Widget')}
        size="4×2"
        isEn={isEn}
        config={
          <div className="space-y-2.5">
            <Segmented
              ariaLabel={t('نمایش ویجت تایمر', 'Timer widget view')}
              value={config.timerView}
              onChange={(timerView) =>
                setConfig((prev) => ({ ...prev, timerView }))
              }
              options={[
                { id: 'pomodoro', label: t('پومودورو', 'Pomodoro') },
                { id: 'timer', label: t('تایمر', 'Timer') }
              ]}
            />
            <p className="text-[11px] font-bold text-white/50 leading-relaxed">
              {t(
                'هر ویجت زمان فقط یکی است: تایمر یا پومودورو (با دایرهٔ پومودورو). شروع و توقف از روی خود ویجت، و با زدن روی ویجت بخش زمان باز می‌شود.',
                'Each time widget is exactly one: Timer or Pomodoro (with the pomodoro circle). Start and pause from the widget itself; tap it to open Time.'
              )}
            </p>
          </div>
        }
      >
        <TimerWidget
          isEn={isEn}
          info={timerInfo}
          view={config.timerView}
          onOpenMode={onOpenTimerMode}
          onTogglePomodoro={onTogglePomodoro}
          onToggleTimer={onToggleTimer}
        />
      </WidgetBlock>

      {tasksSettingsOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('تنظیمات ویجت کارهای روزانه', 'Daily Tasks widget settings')}
          onClick={() => setTasksSettingsOpen(false)}
        >
          <div
            className={`w-full max-w-md rounded-t-[30px] sm:rounded-[30px] p-5 space-y-4 ${card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-black text-white">
                {t(
                  'کارهای روزانه برای کدام هفته و ماه باشد؟',
                  'Which week and month are these daily tasks for?'
                )}
              </h3>
              <button
                type="button"
                onClick={() => setTasksSettingsOpen(false)}
                aria-label={t('بستن', 'Close')}
                className="w-9 h-9 rounded-xl bg-[#161B26] border border-white/[0.1] flex items-center justify-center text-white/70 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex gap-2">
              <select
                aria-label={t('ماه', 'Month')}
                className={selectClass}
                value={draftMonth ?? ''}
                onChange={(e) =>
                  applyWeekDraft(
                    e.target.value ? Number(e.target.value) : null,
                    draftWeek
                  )
                }
              >
                <option value="">{t('ماه', 'Month')}</option>
                {(isEn ? JALALI_MONTHS_EN : JALALI_MONTHS_FA).map(
                  (name, index) => (
                    <option key={name} value={index + 1}>
                      {name}
                    </option>
                  )
                )}
              </select>
              <select
                aria-label={t('هفته', 'Week')}
                className={selectClass}
                value={draftWeek ?? ''}
                onChange={(e) =>
                  applyWeekDraft(
                    draftMonth,
                    e.target.value ? Number(e.target.value) : null
                  )
                }
              >
                <option value="">{t('هفته', 'Week')}</option>
                {(isEn ? WEEK_NAMES_EN : WEEK_NAMES_FA).map((name, index) => (
                  <option key={name} value={index + 1}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={draftMonth === null || draftWeek === null}
              onClick={() => {
                setTasksConfigured(true);
                setTasksSettingsOpen(false);
              }}
              className="w-full rounded-2xl bg-[#1D4ED8] px-4 py-3 text-sm font-black text-white disabled:opacity-40 active:scale-[0.99] transition"
            >
              {t('تایید', 'Confirm')}
            </button>
          </div>
        </div>
      )}

      {pickerOpen && (
        <SectionPicker
          isEn={isEn}
          selectedId={config.shortcutSection}
          onClose={() => setPickerOpen(false)}
          onSelect={(id) => {
            setConfig((prev) => ({ ...prev, shortcutSection: id }));
            setPickerOpen(false);
          }}
        />
      )}
    </div>
  );
}
