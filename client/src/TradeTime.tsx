import { useEffect, useMemo, useRef, useState } from 'react';
import { MoonStar, Settings } from 'lucide-react';

// زمان (trade tab): a minimal session ring for «سشن‌های من» —
// London Close, New York, London and Asia (in that list order), each
// in its own muted colour,
// over a faint aurora background. Session windows are defined in New
// York time (so their Tehran hours shift automatically with US daylight
// saving) and the gear settings let the user change each session's
// start/end (New York time, with the Tehran equivalent shown), its
// colour, and which sessions are shown; all are kept in localStorage.
// The ring is a 12-hour clock face like an ordinary clock, split into
// two halves the user can switch between with AM / PM buttons: the AM
// face is labelled 00 at the top, then 01, 02, … 11 clockwise; the PM
// face is labelled 12 at the top, then 13, 14, 15, … 23. It switches
// to the current half by itself when the basis clock passes noon or
// midnight (a manual AM/PM tap holds until the next such crossing),
// and each session arc shows only the part inside the viewed half.
// The ring, the listed hours and the
// finished darkening all follow the selected basis (ساعت من = Tehran,
// or نیویورک), so a session that already ran today in that basis —
// e.g. Asia in the Tehran morning — is darkened as finished even when
// its next window belongs to the next Tehran day, and everything
// resets at 24:00 in the basis. The centre counts down to the active
// session's close or the next session's start.

type SessionDef = {
  id: string;
  fa: string;
  en: string;
  timeZone: string; // anchor zone the window is defined in
  startMin: number; // anchor-local minutes from midnight
  endMin: number; // may be 1440 (midnight); <= startMin means next day
  weekdays: number[]; // anchor-local start weekdays, 0 = Sunday
  color: string;
};

const MY_SESSIONS: SessionDef[] = [
  {
    id: 'london-close',
    fa: 'کلوز لندن',
    en: 'London Close',
    timeZone: 'America/New_York',
    startMin: 10 * 60,
    endMin: 12 * 60,
    weekdays: [1, 2, 3, 4, 5],
    color: '#C2A36B'
  },
  {
    id: 'newyork',
    fa: 'نیویورک',
    en: 'New York',
    timeZone: 'America/New_York',
    startMin: 7 * 60,
    endMin: 10 * 60,
    weekdays: [1, 2, 3, 4, 5],
    color: '#D97B7B'
  },
  {
    id: 'london',
    fa: 'لندن',
    en: 'London',
    timeZone: 'America/New_York',
    startMin: 2 * 60,
    endMin: 5 * 60,
    weekdays: [1, 2, 3, 4, 5],
    color: '#7BAE7F'
  },
  {
    id: 'asia',
    fa: 'آسیا',
    en: 'Asia',
    timeZone: 'America/New_York',
    startMin: 20 * 60,
    endMin: 24 * 60,
    // Sunday evening through Thursday evening in New York.
    weekdays: [0, 1, 2, 3, 4],
    color: '#5FA8A0'
  }
];

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6
};

type ZoneParts = {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
  minute: number;
  second: number;
};

function zoneParts(date: Date, timeZone: string): ZoneParts {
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
  return {
    year: Number(value('year')),
    month: Number(value('month')),
    day: Number(value('day')),
    weekday: WEEKDAY_INDEX[value('weekday')] ?? 0,
    hour: Number(value('hour')) % 24,
    minute: Number(value('minute')),
    second: Number(value('second'))
  };
}

function addDays(
  parts: { year: number; month: number; day: number },
  offset: number
) {
  const date = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day + offset)
  );
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekday: date.getUTCDay()
  };
}

// The instant a wall-clock time (date + minutes) occurs in a timezone.
// Minutes past 1440 roll into the next day (overnight sessions).
function zonedTimeToUtc(
  dateParts: { year: number; month: number; day: number },
  minutes: number,
  timeZone: string
): Date {
  const desired = Date.UTC(
    dateParts.year,
    dateParts.month - 1,
    dateParts.day,
    0,
    minutes
  );
  let utc = desired;
  for (let i = 0; i < 3; i++) {
    const local = zoneParts(new Date(utc), timeZone);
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

type SessionState = {
  session: SessionDef;
  // The window shown on the ring and in the list: the active one, the
  // next one still to come today (basis day), or today's already
  // finished one.
  start: Date;
  end: Date;
  open: boolean;
  // Today's window in the selected basis (Tehran for ساعت من) has
  // already ended and the next one starts on a later basis day: shown
  // darkened as «تمام‌شده» until the basis clock resets at 24:00.
  finished: boolean;
  target: Date; // close when open, next start when closed
};

function sessionState(
  now: Date,
  session: SessionDef,
  basisTimeZone: string
): SessionState {
  const anchor = zoneParts(now, session.timeZone);
  const endMin =
    session.endMin <= session.startMin
      ? session.endMin + 1440
      : session.endMin;
  const occurrences: Array<{ start: Date; end: Date }> = [];
  for (let offset = -3; offset <= 8; offset++) {
    const date = addDays(anchor, offset);
    if (!session.weekdays.includes(date.weekday)) continue;
    occurrences.push({
      start: zonedTimeToUtc(date, session.startMin, session.timeZone),
      end: zonedTimeToUtc(date, endMin, session.timeZone)
    });
  }
  occurrences.sort((a, b) => a.start.getTime() - b.start.getTime());
  const active = occurrences.find(
    (occurrence) =>
      occurrence.start.getTime() <= now.getTime() &&
      now.getTime() < occurrence.end.getTime()
  );
  const next = occurrences.find(
    (occurrence) => occurrence.start.getTime() > now.getTime()
  );
  // Finished for today is judged in the selected basis, not the
  // anchor zone: in Tehran, Asia (04:30–08:30) has already run today
  // even though its next window starts tomorrow in Tehran, so it
  // darkens like London; at 24:00 Tehran the day rolls over and every
  // session is upcoming again. A session still to come later today in
  // the basis (Asia in the New York morning) is upcoming, not finished.
  const dayKey = (date: Date) => {
    const parts = zoneParts(date, basisTimeZone);
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const previous = [...occurrences]
    .reverse()
    .find((item) => item.end.getTime() <= now.getTime());
  const finished = Boolean(
    !active &&
      previous &&
      next &&
      dayKey(previous.end) === dayKey(now) &&
      dayKey(next.start) !== dayKey(now)
  );
  // Show today's finished window (darkened) rather than tomorrow's, so
  // the ring arc and the listed hours are today's until midnight.
  const occurrence =
    active ??
    (finished ? previous : next) ??
    next ??
    occurrences[occurrences.length - 1] ?? { start: now, end: now };
  return {
    session,
    start: occurrence.start,
    end: occurrence.end,
    open: Boolean(active),
    finished,
    target: active ? occurrence.end : (next?.start ?? occurrence.start)
  };
}

// Weekend close: once Friday 24:00 Tehran has passed (Saturday
// 00:00 Tehran) the whole زمان box closes and only says the market
// opens on Monday. It reopens when the market itself does — Sunday
// 17:00 New York time, which is early Monday in Tehran — and the
// session ring comes back by itself at that moment. Returns the
// reopening instant while closed, or null while the market week is
// running.
function marketReopenAt(now: Date): Date | null {
  const ny = zoneParts(now, 'America/New_York');
  const offsetToSunday = (7 - ny.weekday) % 7;
  let reopen = zonedTimeToUtc(
    addDays(ny, offsetToSunday),
    17 * 60,
    'America/New_York'
  );
  if (reopen.getTime() <= now.getTime()) {
    // This Sunday's 17:00 New York opening is already past.
    reopen = zonedTimeToUtc(
      addDays(ny, offsetToSunday + 7),
      17 * 60,
      'America/New_York'
    );
  }
  // The reopening is early Monday in Tehran; the box closes from the
  // Saturday 00:00 Tehran before it (Friday 24:00 Tehran).
  const reopenTehran = zoneParts(reopen, 'Asia/Tehran');
  const closeStart = zonedTimeToUtc(
    addDays(reopenTehran, -2),
    0,
    'Asia/Tehran'
  );
  return now.getTime() >= closeStart.getTime() &&
    now.getTime() < reopen.getTime()
    ? reopen
    : null;
}

function localizeDigits(text: string, isEn: boolean): string {
  return isEn
    ? text
    : text.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] ?? d);
}

function formatClock(
  date: Date,
  timeZone: string,
  isEn: boolean
): string {
  return new Intl.DateTimeFormat(isEn ? 'en-GB' : 'fa-IR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(date);
}

// A start–end range with each time isolated in its own flex item, so
// Persian digits can never flip the order (end before start) under the
// bidi algorithm; the range always reads start first, then end.
function TimeRange({
  start,
  end,
  timeZone,
  isEn,
  className = ''
}: {
  start: Date;
  end: Date;
  timeZone: string;
  isEn: boolean;
  className?: string;
}) {
  return (
    <span
      dir="ltr"
      className={`inline-flex items-center justify-center gap-1 whitespace-nowrap tabular-nums ${className}`}
    >
      <span>{formatClock(start, timeZone, isEn)}</span>
      <span aria-hidden="true" className="opacity-60">
        –
      </span>
      <span>{formatClock(end, timeZone, isEn)}</span>
    </span>
  );
}

function countdownParts(target: Date, now: Date) {
  const totalSeconds = Math.max(
    0,
    Math.floor((target.getTime() - now.getTime()) / 1000)
  );
  return {
    hours: Math.floor(totalSeconds / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60
  };
}

function countdownText(target: Date, now: Date, isEn: boolean): string {
  const { hours, minutes } = countdownParts(target, now);
  const pad = (value: number) => String(value).padStart(2, '0');
  return localizeDigits(`${pad(hours)}:${pad(minutes)}`, isEn);
}

function minutesInZone(date: Date, timeZone: string): number {
  const parts = zoneParts(date, timeZone);
  return parts.hour * 60 + parts.minute + parts.second / 60;
}

const RING_CENTER = 170;
const RING_RADIUS = 128;

// A 12-hour clock face: the half's first hour at the top (00 on the AM
// face, 12 on the PM face), hours running clockwise like an ordinary
// clock (03/15 right, 06/18 bottom, 09/21 left). Minutes are counted
// from the start of the viewed half, 0–720.
function polar(minutes: number, radius: number) {
  const angle = (minutes / 720) * Math.PI * 2 - Math.PI / 2;
  return {
    x: RING_CENTER + radius * Math.cos(angle),
    y: RING_CENTER + radius * Math.sin(angle)
  };
}

function arcPath(startMinutes: number, durationMinutes: number): string {
  // A full 12 hours would end where it starts; stop a hair short so
  // the arc still draws.
  const duration = Math.min(durationMinutes, 719.9);
  const start = polar(startMinutes, RING_RADIUS);
  const end = polar(startMinutes + duration, RING_RADIUS);
  const largeArc = duration > 360 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${RING_RADIUS} ${RING_RADIUS} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

const MY_SESSIONS_KEY = 'setlifest_trade_my_sessions_v1';
const SESSION_TIMES_KEY = 'setlifest_trade_session_times_v1';
const SESSION_COLORS_KEY = 'setlifest_trade_session_colors_v1';

// Muted swatches offered for each session's colour, plus a custom
// colour picker in the settings panel.
const SESSION_COLOR_OPTIONS: Array<{ value: string; fa: string; en: string }> =
  [
    { value: '#D97B7B', fa: 'قرمز ملایم', en: 'Soft red' },
    { value: '#C2A36B', fa: 'طلایی ملایم', en: 'Soft gold' },
    { value: '#5FA8A0', fa: 'فیروزه‌ای ملایم', en: 'Soft teal' },
    { value: '#7BAE7F', fa: 'سبز ملایم', en: 'Soft green' },
    { value: '#60A5FA', fa: 'آبی', en: 'Blue' },
    { value: '#A78BFA', fa: 'بنفش ملایم', en: 'Soft violet' },
    { value: '#F472B6', fa: 'صورتی ملایم', en: 'Soft pink' },
    { value: '#94A3B8', fa: 'خاکستری', en: 'Grey' }
  ];

type SessionTimes = Record<string, { startMin: number; endMin: number }>;

function readSelectedSessions(): string[] {
  try {
    const raw = window.localStorage.getItem(MY_SESSIONS_KEY);
    if (!raw) return MY_SESSIONS.map((session) => session.id);
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return MY_SESSIONS.map((session) => session.id);
    const selected = MY_SESSIONS.map((session) => session.id).filter((id) =>
      parsed.includes(id)
    );
    return selected.length > 0
      ? selected
      : MY_SESSIONS.map((session) => session.id);
  } catch {
    return MY_SESSIONS.map((session) => session.id);
  }
}

function readSessionTimes(): SessionTimes {
  try {
    const raw = window.localStorage.getItem(SESSION_TIMES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const times: SessionTimes = {};
    for (const session of MY_SESSIONS) {
      const entry = (parsed as Record<string, unknown>)[session.id];
      if (!entry || typeof entry !== 'object') continue;
      const { startMin, endMin } = entry as Record<string, unknown>;
      if (
        typeof startMin === 'number' &&
        typeof endMin === 'number' &&
        Number.isInteger(startMin) &&
        Number.isInteger(endMin) &&
        startMin >= 0 &&
        startMin < 1440 &&
        endMin > 0 &&
        endMin <= 1440 &&
        endMin !== startMin
      ) {
        times[session.id] = { startMin, endMin };
      }
    }
    return times;
  } catch {
    return {};
  }
}

type SessionColors = Record<string, string>;

function readSessionColors(): SessionColors {
  try {
    const raw = window.localStorage.getItem(SESSION_COLORS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const colors: SessionColors = {};
    for (const session of MY_SESSIONS) {
      const entry = (parsed as Record<string, unknown>)[session.id];
      if (typeof entry === 'string' && /^#[0-9a-fA-F]{6}$/.test(entry)) {
        colors[session.id] = entry;
      }
    }
    return colors;
  } catch {
    return {};
  }
}

const pad2 = (value: number) => String(value).padStart(2, '0');

// Minutes-from-midnight as an <input type="time"> value; 1440 (midnight
// at the end of the day) shows as 00:00.
function timeInputValue(minutes: number): string {
  const wrapped = ((minutes % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(wrapped / 60))}:${pad2(wrapped % 60)}`;
}

function parseTimeInput(value: string): number | null {
  const match = value.match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export default function TradeTime({ isEn }: { isEn: boolean }) {
  const t = (fa: string, en: string) => (isEn ? en : fa);
  const [now, setNow] = useState(() => new Date());
  const [basis, setBasis] = useState<'mine' | 'newyork'>('mine');
  // Which half of the day the ring face shows. Starts on the current
  // Tehran half and follows the basis clock across noon/midnight; the
  // AM / PM buttons let the user look at the other half meanwhile.
  const [halfView, setHalfView] = useState<'am' | 'pm'>(() =>
    minutesInZone(new Date(), 'Asia/Tehran') < 720 ? 'am' : 'pm'
  );
  const lastAutoHalfRef = useRef<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>(readSelectedSessions);
  const [customTimes, setCustomTimes] = useState<SessionTimes>(readSessionTimes);
  const [customColors, setCustomColors] =
    useState<SessionColors>(readSessionColors);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onStorageChanged = () => {
      setSelectedIds(readSelectedSessions());
      setCustomTimes(readSessionTimes());
      setCustomColors(readSessionColors());
    };
    window.addEventListener('setlifest:storage-changed', onStorageChanged);
    return () =>
      window.removeEventListener('setlifest:storage-changed', onStorageChanged);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(MY_SESSIONS_KEY, JSON.stringify(selectedIds));
    } catch {
      // Storage blocked: the choice still applies for this visit.
    }
  }, [selectedIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SESSION_TIMES_KEY, JSON.stringify(customTimes));
    } catch {
      // Storage blocked: the times still apply for this visit.
    }
  }, [customTimes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SESSION_COLORS_KEY,
        JSON.stringify(customColors)
      );
    } catch {
      // Storage blocked: the colours still apply for this visit.
    }
  }, [customColors]);

  const basisTimeZone =
    basis === 'mine' ? 'Asia/Tehran' : 'America/New_York';

  const sessionDefs = useMemo(
    () =>
      MY_SESSIONS.map((session) => {
        const custom = customTimes[session.id];
        const color = customColors[session.id];
        return {
          ...session,
          ...(custom ?? {}),
          ...(color ? { color } : {})
        };
      }),
    [customTimes, customColors]
  );
  const visibleDefs = useMemo(
    () => sessionDefs.filter((session) => selectedIds.includes(session.id)),
    [sessionDefs, selectedIds]
  );

  // Occurrences are recomputed each minute, and immediately when a
  // session boundary passes; countdowns tick every second.
  const minuteKey = Math.floor(now.getTime() / 60_000);
  const states = useMemo(
    () =>
      visibleDefs.map((session) =>
        sessionState(new Date(), session, basisTimeZone)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [minuteKey, visibleDefs, refreshKey, basisTimeZone]
  );

  useEffect(() => {
    if (states.some((state) => now.getTime() >= state.target.getTime())) {
      setRefreshKey((key) => key + 1);
    }
  }, [now, states]);

  // Tehran equivalents shown in the settings panel.
  const settingsStates = useMemo(
    () =>
      settingsOpen
        ? sessionDefs.map((session) =>
            sessionState(new Date(), session, 'Asia/Tehran')
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [minuteKey, sessionDefs, settingsOpen]
  );

  const primary = useMemo(() => {
    const active = states
      .filter((state) => state.open)
      .sort((a, b) => a.end.getTime() - b.end.getTime());
    if (active[0]) return active[0];
    // A finished session's shown window is in the past; the next start
    // (its target) is what the centre counts down to.
    return [...states].sort(
      (a, b) => a.target.getTime() - b.target.getTime()
    )[0];
  }, [states]);

  const primaryCountdown = primary
    ? countdownParts(primary.target, now)
    : { hours: 0, minutes: 0, seconds: 0 };
  const currentMinutes = minutesInZone(now, basisTimeZone);
  const currentHalf: 'am' | 'pm' = currentMinutes < 720 ? 'am' : 'pm';
  const halfStart = halfView === 'am' ? 0 : 720;
  const viewingCurrentHalf = halfView === currentHalf;

  // The face switches by itself when the basis clock crosses noon or
  // midnight (and when the basis itself changes); a manual AM / PM tap
  // is left alone until the next crossing.
  useEffect(() => {
    const key = `${basis}:${currentHalf}`;
    if (lastAutoHalfRef.current !== key) {
      lastAutoHalfRef.current = key;
      setHalfView(currentHalf);
    }
  }, [basis, currentHalf]);

  const markerMinutes = currentMinutes % 720;
  const markerInner = polar(markerMinutes, RING_RADIUS - 10);
  const markerOuter = polar(markerMinutes, RING_RADIUS + 6);
  const markerDot = polar(markerMinutes, RING_RADIUS + 9);

  // Each session's arc clipped to the viewed half: a session crossing
  // noon (London in Tehran) shows its morning part on the AM face and
  // its afternoon part on the PM face, and one crossing midnight
  // likewise. The neighbouring days' half-windows are checked too, so
  // an overnight session's after-midnight part lands on the AM face.
  const ringArcs = states.flatMap((state) => {
    const startMinutes = minutesInZone(state.start, basisTimeZone);
    const duration = (state.end.getTime() - state.start.getTime()) / 60_000;
    const segments: Array<{
      key: string;
      state: SessionState;
      start: number;
      duration: number;
    }> = [];
    for (const offset of [-1440, 0, 1440]) {
      const windowStart = halfStart + offset;
      const from = Math.max(startMinutes, windowStart);
      const to = Math.min(startMinutes + duration, windowStart + 720);
      if (to > from) {
        segments.push({
          key: `${state.session.id}-${offset}`,
          state,
          start: from - windowStart,
          duration: to - from
        });
      }
    }
    return segments;
  });

  const toggleSession = (id: string) =>
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      }
      return MY_SESSIONS.map((session) => session.id).filter(
        (sessionId) => sessionId === id || prev.includes(sessionId)
      );
    });

  const updateSessionTime = (
    session: SessionDef,
    field: 'startMin' | 'endMin',
    value: string
  ) => {
    const parsed = parseTimeInput(value);
    if (parsed === null) return;
    // An end of 00:00 means midnight at the end of the day.
    const minutes = field === 'endMin' && parsed === 0 ? 1440 : parsed;
    const next = { startMin: session.startMin, endMin: session.endMin };
    next[field] = minutes;
    if (next.startMin === next.endMin) return;
    setCustomTimes((prev) => ({ ...prev, [session.id]: next }));
  };

  const basisPill = (
    id: 'mine' | 'newyork',
    label: string,
    timeZone: string
  ) => (
    <button
      key={id}
      type="button"
      aria-pressed={basis === id}
      aria-label={t(`مبنای ساعت: ${label}`, `Clock basis: ${label}`)}
      onClick={() => setBasis(id)}
      className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition ${
        basis === id
          ? 'bg-white/[0.12] text-white'
          : 'text-white/45 hover:text-white/80'
      }`}
    >
      <span>{label}</span>
      <span
        dir="ltr"
        className="inline-block min-w-[46px] text-center tabular-nums [unicode-bidi:isolate]"
      >
        {formatClock(now, timeZone, isEn)}
      </span>
    </button>
  );

  // Weekend: the whole box is closed — no ring, no sessions, no
  // settings — just the reopening written in the middle. It opens
  // again by itself Sunday 17:00 New York (early Monday Tehran).
  const reopenAt = marketReopenAt(now);
  if (reopenAt) {
    const untilOpen = countdownParts(reopenAt, now);
    const openDays = Math.floor(untilOpen.hours / 24);
    const openClock = `${pad2(untilOpen.hours % 24)}:${pad2(untilOpen.minutes)}:${pad2(untilOpen.seconds)}`;
    return (
      <section
        className="relative isolate overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#070B12] px-4 py-5 sm:px-5"
        aria-label={t('بازار بسته است', 'Market closed')}
      >
        <div className="flex min-h-[420px] flex-col items-center justify-center text-center">
          <span
            className="flex h-16 w-16 items-center justify-center rounded-full border border-white/[0.09] bg-white/[0.04] text-[#7DD3FC]"
            aria-hidden="true"
          >
            <MoonStar className="h-8 w-8" />
          </span>
          <p className="mt-6 text-[26px] font-black leading-snug text-white">
            {t('بازار روز دوشنبه باز می‌شود', 'The market opens on Monday')}
          </p>
          <p className="mt-3 text-sm font-bold leading-relaxed text-white/55">
            {t('ساعت باز شدن بازار:', 'Market opening time:')}{' '}
            <span className="font-black text-white/85">
              {t('یک‌شنبه', 'Sunday')}{' '}
              <span dir="ltr" className="tabular-nums [unicode-bidi:isolate]">
                {localizeDigits('17:00', isEn)}
              </span>{' '}
              {t('به وقت نیویورک', 'New York time')}
            </span>
          </p>
          <p className="mt-1.5 text-sm font-bold leading-relaxed text-white/55">
            {t('دوشنبه', 'Monday')}{' '}
            <span
              dir="ltr"
              className="font-black tabular-nums text-white/85 [unicode-bidi:isolate]"
            >
              {formatClock(reopenAt, 'Asia/Tehran', isEn)}
            </span>{' '}
            {t('به وقت تهران', 'Tehran time')}
          </p>
          <p
            dir="ltr"
            role="timer"
            aria-label={t(
              `تا باز شدن بازار ${openDays} روز و ${openClock} مانده است`,
              `${openDays} days and ${openClock} until the market opens`
            )}
            className="mt-6 rounded-2xl border border-white/[0.09] bg-white/[0.04] px-5 py-3 text-xl font-black tabular-nums text-white"
          >
            {localizeDigits(
              openDays > 0 ? `${openDays} : ${openClock}` : openClock,
              isEn
            )}
          </p>
          <p className="mt-2 text-[11px] font-bold text-white/40">
            {openDays > 0
              ? t('روز : ساعت : دقیقه : ثانیه تا باز شدن بازار', 'days : hours : minutes : seconds until the market opens')
              : t('ساعت : دقیقه : ثانیه تا باز شدن بازار', 'hours : minutes : seconds until the market opens')}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      className="relative isolate overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#070B12] px-4 pb-5 pt-4 sm:px-5"
      aria-label={t('سشن‌های معاملاتی', 'Trading sessions')}
    >
      {/* Minimal aurora background: soft ribbons and a few faint stars,
          kept dim so the clock and text stay easy to read. */}
      <div
        className="pointer-events-none absolute inset-0 -z-10"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 400 620"
          preserveAspectRatio="none"
          className="h-full w-full"
        >
          <defs>
            <linearGradient id="trade-aurora-teal" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0" />
              <stop offset="35%" stopColor="#2DD4BF" stopOpacity="0.55" />
              <stop offset="70%" stopColor="#38BDF8" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="trade-aurora-violet" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0" />
              <stop offset="45%" stopColor="#8B5CF6" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#2DD4BF" stopOpacity="0" />
            </linearGradient>
            <filter id="trade-aurora-blur" x="-20%" y="-60%" width="140%" height="220%">
              <feGaussianBlur stdDeviation="16" />
            </filter>
          </defs>
          <g filter="url(#trade-aurora-blur)">
            <path
              d="M-30 120 C 70 40, 150 150, 240 80 C 320 20, 380 70, 430 40 L430 110 C 360 150, 300 90, 215 150 C 130 210, 50 130, -30 190 Z"
              fill="url(#trade-aurora-teal)"
              opacity="0.32"
            />
            <path
              d="M-30 210 C 80 140, 170 230, 260 165 C 335 112, 390 150, 430 125 L430 175 C 355 215, 295 160, 210 215 C 125 270, 45 200, -30 255 Z"
              fill="url(#trade-aurora-violet)"
              opacity="0.26"
            />
            <ellipse cx="200" cy="640" rx="260" ry="120" fill="#0E7490" opacity="0.16" />
          </g>
          {[
            [42, 52],
            [96, 30],
            [168, 64],
            [252, 36],
            [326, 58],
            [368, 96],
            [64, 300],
            [344, 318],
            [30, 452],
            [372, 470]
          ].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="1.3" fill="#FFFFFF" opacity="0.32" />
          ))}
        </svg>
      </div>
      <div className="relative">
      {/* Header: title and the settings gear. */}
      <div className="flex items-center gap-3">
        <h2 className="min-w-0 flex-1 text-[17px] font-extrabold text-white/90">
          {t('سشن‌های معاملاتی', 'Trading Sessions')}
        </h2>
        <button
          type="button"
          aria-expanded={settingsOpen}
          aria-label={t('تنظیم سشن‌ها', 'Session settings')}
          onClick={() => setSettingsOpen((open) => !open)}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
            settingsOpen
              ? 'border-white/20 bg-white/[0.12] text-white'
              : 'border-white/[0.09] bg-white/[0.04] text-white/60 hover:text-white'
          }`}
        >
          <Settings className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {settingsOpen && (
        <div
          className="mt-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3"
          aria-label={t('تنظیم سشن‌ها', 'Session settings')}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-extrabold text-white/85">
              {t('سشن‌های من', 'My sessions')}
            </p>
            <span className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCustomTimes({})}
                className="rounded-full border border-white/[0.1] px-3 py-1 text-[11px] font-bold text-white/55 transition hover:text-white"
              >
                {t('بازنشانی ساعت‌ها', 'Reset times')}
              </button>
              <button
                type="button"
                onClick={() => setCustomColors({})}
                className="rounded-full border border-white/[0.1] px-3 py-1 text-[11px] font-bold text-white/55 transition hover:text-white"
              >
                {t('بازنشانی رنگ‌ها', 'Reset colours')}
              </button>
            </span>
          </div>
          <p className="mt-1 text-[11px] font-bold leading-relaxed text-white/40">
            {t(
              'ساعت شروع و پایان هر سشن به وقت نیویورک است؛ معادل تهران کنار اسم سشن نوشته شده.',
              'Each session’s start and end are New York time; the Tehran equivalent is shown beside its name.'
            )}
          </p>

          <div className="mt-3 space-y-2">
            {sessionDefs.map((session, index) => {
              const selected = selectedIds.includes(session.id);
              const state = settingsStates[index];
              return (
                <div
                  key={session.id}
                  className="rounded-2xl border border-white/[0.07] bg-[#0E131C] p-3"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: session.color }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-extrabold text-white/90">
                        {t(session.fa, session.en)}
                      </span>
                      {state && (
                        <span className="flex items-center gap-1.5 text-[11px] font-bold text-white/40">
                          <span>{t('تهران', 'Tehran')}</span>
                          <TimeRange
                            start={state.start}
                            end={state.end}
                            timeZone="Asia/Tehran"
                            isEn={isEn}
                          />
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      dir="ltr"
                      aria-pressed={selected}
                      aria-label={t(
                        `نمایش سشن ${session.fa}`,
                        `Show ${session.en} session`
                      )}
                      onClick={() => toggleSession(session.id)}
                      className="relative h-6 w-11 shrink-0 rounded-full transition"
                      style={{
                        backgroundColor: selected
                          ? session.color
                          : 'rgba(255,255,255,0.12)'
                      }}
                    >
                      <span
                        className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                          selected ? 'translate-x-5' : 'translate-x-0'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          field: 'startMin' as const,
                          fa: 'شروع',
                          en: 'Start',
                          value: session.startMin
                        },
                        {
                          field: 'endMin' as const,
                          fa: 'پایان',
                          en: 'End',
                          value: session.endMin
                        }
                      ]
                    ).map((input) => (
                      <label key={input.field} className="block">
                        <span className="mb-1 block text-[11px] font-bold text-white/45">
                          {t(input.fa, input.en)}
                        </span>
                        <input
                          type="time"
                          dir="ltr"
                          value={timeInputValue(input.value)}
                          aria-label={t(
                            `ساعت ${input.fa} سشن ${session.fa} به وقت نیویورک`,
                            `${session.en} session ${input.en.toLowerCase()} time, New York`
                          )}
                          onChange={(event) =>
                            updateSessionTime(
                              session,
                              input.field,
                              event.target.value
                            )
                          }
                          className="w-full rounded-xl border border-white/[0.1] bg-[#0B0F16] px-2.5 py-2 text-center text-sm font-bold tabular-nums text-white [color-scheme:dark]"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="me-1 text-[11px] font-bold text-white/45">
                      {t('رنگ سشن', 'Session colour')}
                    </span>
                    {SESSION_COLOR_OPTIONS.map((option) => {
                      const active =
                        session.color.toLowerCase() ===
                        option.value.toLowerCase();
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={active}
                          aria-label={t(
                            `رنگ ${option.fa} برای سشن ${session.fa}`,
                            `${option.en} colour for the ${session.en} session`
                          )}
                          onClick={() =>
                            setCustomColors((prev) => ({
                              ...prev,
                              [session.id]: option.value
                            }))
                          }
                          className={`h-7 w-7 shrink-0 rounded-full border transition ${
                            active
                              ? 'border-white ring-2 ring-white/70 ring-offset-2 ring-offset-[#0E131C]'
                              : 'border-white/20 hover:border-white/50'
                          }`}
                          style={{ backgroundColor: option.value }}
                        />
                      );
                    })}
                    <label className="ms-1 flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-white/55">
                      <span
                        className="relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-dashed border-white/40"
                        style={{ backgroundColor: session.color }}
                        aria-hidden="true"
                      >
                        <span className="text-[13px] font-black leading-none text-white drop-shadow">
                          +
                        </span>
                      </span>
                      <span>{t('رنگ دلخواه', 'Custom')}</span>
                      <input
                        type="color"
                        value={session.color}
                        aria-label={t(
                          `رنگ دلخواه برای سشن ${session.fa}`,
                          `Custom colour for the ${session.en} session`
                        )}
                        onChange={(event) =>
                          setCustomColors((prev) => ({
                            ...prev,
                            [session.id]: event.target.value
                          }))
                        }
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="mt-2.5 text-[11px] font-bold leading-relaxed text-white/35">
            {t(
              'پایان ۰۰:۰۰ یعنی نیمه‌شب؛ اگر ساعت پایان قبل از شروع باشد، سشن تا روز بعد ادامه پیدا می‌کند.',
              'An end of 00:00 means midnight; if the end is before the start, the session runs into the next day.'
            )}
          </p>
        </div>
      )}

      {/* AM / PM face switch: the ring shows one 12-hour half at a
          time and follows the clock across noon/midnight by itself;
          the dot marks the half it currently is. */}
      <div className="mt-3 flex justify-center">
        <div
          dir="ltr"
          className="flex rounded-full border border-white/[0.08] bg-white/[0.03] p-1"
          role="group"
          aria-label={t('نیمه روز ساعت', 'Clock half of day')}
        >
          {(
            [
              { id: 'am' as const, label: 'AM', range: '00–11' },
              { id: 'pm' as const, label: 'PM', range: '12–23' }
            ]
          ).map((half) => (
            <button
              key={half.id}
              type="button"
              aria-pressed={halfView === half.id}
              aria-label={t(
                half.id === 'am'
                  ? 'نمایش ساعت‌های AM، از ۰۰ تا ۱۱'
                  : 'نمایش ساعت‌های PM، از ۱۲ تا ۲۳',
                half.id === 'am'
                  ? 'Show AM hours, 00 to 11'
                  : 'Show PM hours, 12 to 23'
              )}
              onClick={() => setHalfView(half.id)}
              className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-black tracking-wide transition ${
                halfView === half.id
                  ? 'bg-white/[0.14] text-white'
                  : 'text-white/45 hover:text-white/80'
              }`}
            >
              <span>{half.label}</span>
              <span
                className={`text-[10px] font-bold tabular-nums ${
                  halfView === half.id ? 'text-white/60' : 'text-white/30'
                }`}
              >
                {localizeDigits(half.range, isEn)}
              </span>
              {currentHalf === half.id && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-emerald-300"
                  aria-hidden="true"
                />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* 12-hour AM/PM ring with session arcs and the centre countdown. */}
      <div className="relative mx-auto mt-1 w-full max-w-[320px]">
        <svg
          viewBox="0 0 340 340"
          className="block w-full"
          role="img"
          aria-label={
            primary
              ? primary.open
                ? t(
                    `تا بسته شدن ${primary.session.fa} ${countdownText(primary.target, now, isEn)} مانده است`,
                    `${countdownText(primary.target, now, isEn)} until ${primary.session.en} closes`
                  )
                : t(
                    `تا شروع ${primary.session.fa} ${countdownText(primary.target, now, isEn)} مانده است`,
                    `${countdownText(primary.target, now, isEn)} until ${primary.session.en} opens`
                  )
              : t('ساعت سشن‌ها', 'Session clock')
          }
        >
          <circle
            cx={RING_CENTER}
            cy={RING_CENTER}
            r={RING_RADIUS}
            fill="none"
            stroke="rgba(255,255,255,0.07)"
            strokeWidth="6"
          />
          {/* The 12 hours of the viewed half written around the ring
              like an ordinary clock — 00 (AM) or 12 (PM) at the top,
              then 01…11 or 13…23 clockwise — with a small tick for
              each; the top/right/bottom/left hours a touch brighter. */}
          {Array.from({ length: 12 }, (_, hour) => {
            const major = hour % 3 === 0;
            const inner = polar(hour * 60, RING_RADIUS + 8);
            const outer = polar(hour * 60, RING_RADIUS + (major ? 14 : 12));
            const label = polar(hour * 60, RING_RADIUS + 25);
            return (
              <g key={hour}>
                <line
                  x1={inner.x}
                  y1={inner.y}
                  x2={outer.x}
                  y2={outer.y}
                  stroke={
                    major ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.2)'
                  }
                  strokeWidth={major ? 2.2 : 1.2}
                  strokeLinecap="round"
                />
                <text
                  x={label.x}
                  y={label.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={
                    major
                      ? 'rgba(255,255,255,0.85)'
                      : 'rgba(255,255,255,0.52)'
                  }
                  fontSize={major ? '13' : '11.5'}
                  fontWeight={major ? '800' : '650'}
                >
                  {localizeDigits(pad2(halfStart / 60 + hour), isEn)}
                </text>
              </g>
            );
          })}
          {ringArcs.map((arc) => (
            <path
              key={arc.key}
              d={arcPath(arc.start, arc.duration)}
              fill="none"
              stroke={arc.state.session.color}
              strokeWidth={arc.state.open ? 8 : 6.5}
              strokeLinecap="round"
              opacity={
                arc.state.open ? 0.95 : arc.state.finished ? 0.18 : 0.5
              }
            />
          ))}
          {/* The now-marker only belongs on the current half's face. */}
          {viewingCurrentHalf && (
            <>
              <line
                x1={markerInner.x}
                y1={markerInner.y}
                x2={markerOuter.x}
                y2={markerOuter.y}
                stroke="rgba(255,255,255,0.75)"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <circle
                cx={markerDot.x}
                cy={markerDot.y}
                r="3"
                fill="rgba(255,255,255,0.9)"
              />
            </>
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-10 text-center">
          <p dir="ltr" className="font-extrabold leading-none text-white">
            <span className="text-[40px] tabular-nums">
              {localizeDigits(
                `${pad2(primaryCountdown.hours)}:${pad2(primaryCountdown.minutes)}`,
                isEn
              )}
            </span>
            <span className="text-[20px] tabular-nums text-white/40">
              {localizeDigits(`:${pad2(primaryCountdown.seconds)}`, isEn)}
            </span>
          </p>
          {primary && (
            <p className="mt-2.5 flex items-center gap-1.5 text-[13px] font-bold text-white/55">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: primary.session.color }}
                aria-hidden="true"
              />
              {primary.open
                ? t(
                    `تا بسته شدن ${primary.session.fa}`,
                    `Until ${primary.session.en} closes`
                  )
                : t(
                    `تا شروع ${primary.session.fa}`,
                    `Until ${primary.session.en} opens`
                  )}
            </p>
          )}
        </div>
      </div>

      {/* Clock basis pills. */}
      <div className="mt-1 flex justify-center">
        <div className="flex rounded-full border border-white/[0.08] bg-white/[0.03] p-1">
          {basisPill('mine', t('ساعت من', 'My time'), 'Asia/Tehran')}
          {basisPill('newyork', t('نیویورک', 'New York'), 'America/New_York')}
        </div>
      </div>

      {/* Session list. */}
      <div
        className="mt-2 divide-y divide-white/[0.06]"
        aria-label={t('سشن‌های من', 'My sessions')}
      >
        {states.map((state) => {
          const progress = state.open
            ? Math.min(
                100,
                Math.max(
                  0,
                  ((now.getTime() - state.start.getTime()) /
                    (state.end.getTime() - state.start.getTime())) *
                    100
                )
              )
            : 0;
          return (
            <div
              key={state.session.id}
              className={`px-2 py-3 ${
                state.finished ? 'rounded-2xl bg-black/40' : ''
              }`}
            >
              <div
                className={
                  state.finished ? 'opacity-45 saturate-[0.55]' : ''
                }
              >
                {/* Name and countdown on one line. The badge and the
                    countdown never shrink, so the countdown always
                    reads whole inside the card; the name is the one
                    flexible piece (min-w-0 + truncate) and gives up
                    space first on the longest row (London Close +
                    Finished) instead of pushing the countdown past
                    the card edge. */}
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: state.session.color,
                      opacity: state.open ? 1 : 0.55
                    }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 truncate text-[15px] font-extrabold text-white/90">
                    {t(state.session.fa, state.session.en)}
                  </span>
                  {state.finished && (
                    <span className="shrink-0 whitespace-nowrap rounded-full border border-white/20 px-1.5 py-0.5 text-[10px] font-black text-white/70">
                      {t('تمام‌شده', 'Finished')}
                    </span>
                  )}
                  <span className="min-w-0 flex-1" />
                  <span className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap">
                    <span className="text-[11px] font-bold text-white/40">
                      {state.open
                        ? t('بسته می‌شود', 'Closes')
                        : t('شروع', 'Starts')}
                    </span>
                    <span
                      dir="ltr"
                      className="min-w-[54px] whitespace-nowrap text-end text-[15px] font-extrabold tabular-nums"
                      style={{
                        color: state.open
                          ? state.session.color
                          : 'rgba(255,255,255,0.85)'
                      }}
                    >
                      {countdownText(state.target, now, isEn)}
                    </span>
                  </span>
                </div>
                {/* The start–end box sits under the name in the same
                    fixed column and width for every session, whatever
                    the name's length. */}
                <div className="mt-2 flex items-center gap-2 ps-[20px]">
                  <TimeRange
                    start={state.start}
                    end={state.end}
                    timeZone={basisTimeZone}
                    isEn={isEn}
                    className="w-[118px] whitespace-nowrap rounded-lg border border-white/[0.09] bg-white/[0.05] px-2 py-1 text-[12px] font-bold text-white/70"
                  />
                </div>
                {state.open && (
                  <div
                    className="relative mt-2.5 h-[3px] overflow-hidden rounded-full bg-white/[0.06]"
                    role="img"
                    aria-label={t(
                      `پیشرفت سشن ${state.session.fa}`,
                      `${state.session.en} session progress`
                    )}
                  >
                    <div
                      className="absolute bottom-0 start-0 top-0 rounded-full opacity-80"
                      style={{
                        width: `${Math.max(2, progress)}%`,
                        backgroundColor: state.session.color
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      </div>
    </section>
  );
}

// ------------------------------------------------------------------
// Widget snapshot: the same «سشن‌های من» the زمان box shows (the user's
// selected sessions, custom New York hours and colours from
// localStorage), read in Tehran time for the 5×3 trade widget. The
// widget module (Widgets.tsx) renders this; nothing here is a second
// copy of the session rules.
export type TradeSessionSnapshot = {
  id: string;
  fa: string;
  en: string;
  color: string;
  start: Date; // shown window (active, next today, or today's finished)
  end: Date;
  open: boolean;
  finished: boolean;
  target: Date; // close when open, next start when closed
};

export type TradeSessionsSnapshot = {
  sessions: TradeSessionSnapshot[]; // Tehran start order, like the widget list
  primary: TradeSessionSnapshot | null; // active first, else next to start
  reopenAt: Date | null; // set while the weekend close is in effect
};

export function getTradeSessionsSnapshot(
  now: Date
): TradeSessionsSnapshot {
  const selectedIds = readSelectedSessions();
  const customTimes = readSessionTimes();
  const customColors = readSessionColors();
  const defs = MY_SESSIONS.filter((session) =>
    selectedIds.includes(session.id)
  ).map((session) => {
    const custom = customTimes[session.id];
    const color = customColors[session.id];
    return {
      ...session,
      ...(custom ?? {}),
      ...(color ? { color } : {})
    };
  });
  const sessions = defs
    .map((session) => {
      const state = sessionState(now, session, 'Asia/Tehran');
      return {
        id: session.id,
        fa: session.fa,
        en: session.en,
        color: session.color,
        start: state.start,
        end: state.end,
        open: state.open,
        finished: state.finished,
        target: state.target
      };
    })
    .sort(
      (a, b) =>
        minutesInZone(a.start, 'Asia/Tehran') -
        minutesInZone(b.start, 'Asia/Tehran')
    );
  const active = sessions
    .filter((session) => session.open)
    .sort((a, b) => a.end.getTime() - b.end.getTime());
  const primary =
    active[0] ??
    [...sessions].sort(
      (a, b) => a.target.getTime() - b.target.getTime()
    )[0] ??
    null;
  return { sessions, primary, reopenAt: marketReopenAt(now) };
}

export { formatClock as formatZoneClock, localizeDigits, minutesInZone };
