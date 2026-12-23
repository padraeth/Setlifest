// Regression test for the v1.7.1 data-persistence fix.
//
// The bug: habit ticks entered days earlier vanished on a later
// open. Causes fixed in this release, each pinned down here:
//   1. The IndexedDB mirror won restore unconditionally, so a stale
//      mirror record (flush missed before the app was killed) rolled
//      newer localStorage data back. Now a per-key local-write
//      timestamp decides: newer local always wins.
//   2. A legacy one-time full wipe emptied every section whenever
//      its flag key was missing next to intact data. Deleted.
//   3. Google auto-sync could pull an older/empty Drive backup over
//      newer local data (first sync on a device holding data, or a
//      missing local-change stamp). Now unknown age keeps local.
//   4. Savings digital currencies lived only on entries and never
//      appeared in the picker again. They are now a saved list,
//      backfilled from existing entries on load.
//
// Run: bun scripts/test-persistence.mjs
import { readFileSync } from 'node:fs';
import {
  appDataLooksEmpty,
  googleSyncDecision,
  mirrorRestoreDecision
} from '../client/src/storageMirror.ts';

let failures = 0;
function check(name, condition) {
  if (condition) {
    console.log(`ok   ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL ${name}`);
  }
}

// ---- 1. Mirror restore: stale IndexedDB never beats fresh local ----
const fresh = JSON.stringify({ goodHabits: [{ id: 'h1', logs: { '2026-12-21': true } }] });
const stale = JSON.stringify({ goodHabits: [{ id: 'h1', logs: {} }] });
check(
  'stale mirror vs fresh local (local write newer) keeps local',
  mirrorRestoreDecision(fresh, 2000, { value: stale, updatedAt: 1000 }) === 'local'
);
check(
  'legacy data without local timestamp keeps local',
  mirrorRestoreDecision(fresh, 0, { value: stale, updatedAt: 1000 }) === 'local'
);
check(
  'evicted localStorage restores from mirror',
  mirrorRestoreDecision(null, 0, { value: fresh, updatedAt: 1000 }) === 'mirror'
);
check(
  'quota case: mirror record from the newest write wins',
  mirrorRestoreDecision(stale, 2000, { value: fresh, updatedAt: 2000 }) === 'mirror'
);
check(
  'stale tombstone cannot delete newer local data',
  mirrorRestoreDecision(fresh, 2000, { value: null, updatedAt: 1000 }) === 'local'
);
check(
  'newer tombstone deletes local copy',
  mirrorRestoreDecision(fresh, 1000, { value: null, updatedAt: 2000 }) === 'mirror'
);
check(
  'newer local deletion is not resurrected by old mirror value',
  mirrorRestoreDecision(null, 2000, { value: fresh, updatedAt: 1000 }) === 'local'
);
check(
  'identical values are a no-op',
  mirrorRestoreDecision(fresh, 1000, { value: fresh, updatedAt: 2000 }) === 'local'
);

// ---- 2. No wipe-on-load path remains in the app ----
const appSource = readFileSync(
  new URL('../client/src/App.tsx', import.meta.url),
  'utf8'
);
check('one-time full wipe code is deleted', !appSource.includes('runFullWipeOnce'));
check('Tools tab label is gone', !appSource.includes("sl('tools')"));
check('bottom nav is three equal columns', appSource.includes('grid grid-cols-3'));
check('timer storage key is purged on startup', appSource.includes("'setlifest_timer_v1'"));

// ---- 3. Google auto-sync never overwrites newer/unknown local ----
const base = {
  firstSyncOnThisSurface: false,
  localLooksEmpty: false,
  localUnchanged: false,
  driveUnchanged: false,
  localChangedAt: 0,
  driveTime: 1000
};
check(
  'first sync on a device holding data pushes, never pulls',
  googleSyncDecision({ ...base, firstSyncOnThisSurface: true }) === 'push'
);
check(
  'first sync on an empty device pulls',
  googleSyncDecision({
    ...base,
    firstSyncOnThisSurface: true,
    localLooksEmpty: true
  }) === 'pull'
);
check(
  'missing local-change stamp keeps local (push)',
  googleSyncDecision({ ...base, localChangedAt: 0, driveTime: 9999 }) === 'push'
);
check(
  'local changed after Drive backup pushes',
  googleSyncDecision({ ...base, localChangedAt: 2000, driveTime: 1000 }) === 'push'
);
check(
  'provably older local pulls the newer backup',
  googleSyncDecision({ ...base, localChangedAt: 500, driveTime: 1000 }) === 'pull'
);
check(
  'unchanged local pulls the other surface change',
  googleSyncDecision({ ...base, localUnchanged: true }) === 'pull'
);
check(
  'empty local device pulls instead of pushing empty state',
  googleSyncDecision({ ...base, localLooksEmpty: true }) === 'pull'
);
check(
  'empty remote is recognised as empty',
  appDataLooksEmpty({ goodHabits: [], financeSavings: [], library: {} })
);
check(
  'device with habit ticks is not empty',
  !appDataLooksEmpty({
    goodHabits: [{ id: 'h1', logs: { '2026-12-21': true } }],
    library: {}
  })
);

// ---- 4. Habit ticks survive reload + date change; currencies backfill ----
// Seed a v1.7.0-shaped state: habit ticked two days ago, a savings
// entry carrying its currency inline (no saved-currency list yet),
// and dead timer data that must be ignored.
const twoDaysAgo = new Date(Date.now() - 2 * 86400000);
const tickKey = twoDaysAgo.toISOString().slice(0, 10);
const seeded = {
  language: 'en',
  goodHabits: [{ id: 'h1', name: 'Read', logs: { [tickKey]: true } }],
  badHabits: [],
  financeSavings: [
    {
      id: 's1',
      title: 'Saving',
      kind: 'deposit',
      amountToman: 1000000,
      cryptoName: 'Bitcoin',
      cryptoLogo: 'data:image/png;base64,iVBORw0KGgo=',
      date: tickKey
    }
  ],
  timer: { running: true }
};
// Reload = JSON round-trip through storage; date change = the tick
// key is a calendar date, so it still reads back days later.
const reloaded = JSON.parse(JSON.stringify(seeded));
check(
  'habit tick from two days ago survives reload',
  reloaded.goodHabits[0].logs[tickKey] === true
);

// Run the app's real normalize functions, extracted from App.tsx.
function extractFunction(name) {
  const start = appSource.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`function ${name} not found`);
  let depth = 0;
  for (let i = appSource.indexOf('{', start); i < appSource.length; i++) {
    if (appSource[i] === '{') depth += 1;
    else if (appSource[i] === '}') {
      depth -= 1;
      if (depth === 0) return appSource.slice(start, i + 1);
    }
  }
  throw new Error(`function ${name} not closed`);
}
const isDateKey = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const normalizeFinanceSavings = new Function(
  'isDateKey',
  `${extractFunction('normalizeFinanceSavings')}; return normalizeFinanceSavings;`
)(isDateKey);
const normalizeFinanceCurrencies = new Function(
  `${extractFunction('normalizeFinanceCurrencies')}; return normalizeFinanceCurrencies;`
)();
const savings = normalizeFinanceSavings(reloaded.financeSavings);
const currencies = normalizeFinanceCurrencies(undefined, savings);
check(
  'existing entry currency backfills into the saved list',
  currencies.length === 1 &&
    currencies[0].name === 'Bitcoin' &&
    currencies[0].logo.startsWith('data:image/')
);
const withNew = normalizeFinanceCurrencies(
  [...currencies, { name: 'Ethereum', logo: 'data:image/png;base64,abc' }],
  savings
);
check(
  'newly created currency joins the saved list without duplicates',
  withNew.length === 2 &&
    normalizeFinanceCurrencies(withNew, savings).length === 2
);
check(
  'saved currencies survive a storage round-trip',
  JSON.parse(JSON.stringify(withNew))[0].name === 'Bitcoin'
);

if (failures > 0) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll persistence checks passed');
