// Fetch the static-hosting data snapshots.
//
// On GitHub Pages (and inside the Android app) there is no Setlifest
// server, so the client reads the dollar rate straight from TGJU and
// the economic calendar straight from Forex Factory. The Forex
// Factory feed sends no CORS headers, though, so a browser cannot
// always read it directly — for that case the deploy also ships a
// same-origin snapshot of both answers:
//
//   client/public/data/usd-rate.json        (TGJU, via server/src/core.ts)
//   client/public/data/forex-calendar.json  (Forex Factory, same)
//
// The GitHub Pages workflow runs this before every build and on a
// schedule (every 4 hours), so the shipped snapshot stays fresh; the
// client prefers the live source and only falls back to the snapshot.
// A failed fetch keeps the previous snapshot instead of breaking the
// deploy. Run it by hand with:  bun run fetch-data
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { getForexCalendar, getUsdTomanRate } from "../server/src/core";

const DATA_DIR = new URL("../client/public/data/", import.meta.url);

async function writeSnapshot(
  fileName: string,
  result: { ok: boolean },
  fallback: unknown,
): Promise<void> {
  const target = new URL(fileName, DATA_DIR);
  if (result.ok) {
    await writeFile(target, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    console.log(`fetch-data: wrote client/public/data/${fileName}`);
    return;
  }
  try {
    await readFile(target, "utf8");
    console.warn(
      `fetch-data: source unavailable, keeping previous ${fileName}`,
    );
  } catch {
    await writeFile(target, `${JSON.stringify(fallback, null, 2)}\n`, "utf8");
    console.warn(
      `fetch-data: source unavailable and no previous ${fileName}; wrote empty snapshot`,
    );
  }
}

await mkdir(DATA_DIR, { recursive: true });

const now = new Date().toISOString();
const [usdRate, forexCalendar] = await Promise.all([
  getUsdTomanRate(),
  getForexCalendar(),
]);

await writeSnapshot("usd-rate.json", usdRate, {
  ok: false,
  rateToman: null,
  rateRial: null,
  asOf: null,
  fetchedAt: now,
  changePercent: null,
  source: "TGJU",
  sourceUrl: "https://www.tgju.org/profile/price_dollar_rl",
  error: "rate_unavailable",
});

await writeSnapshot("forex-calendar.json", forexCalendar, {
  ok: false,
  events: [],
  fetchedAt: now,
  stale: true,
  error: "calendar_unavailable",
});
