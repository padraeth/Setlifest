// Muse adapter for the Setlifest backend. All logic lives in
// ./core.ts (framework-free, shared with the standalone server in
// ./standalone.ts for GitHub / own-domain hosting); this file only
// declares the typed actions the client calls.
import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import {
  getForexCalendar,
  getUsdTomanRate,
  verifyPermanentPassword,
} from "./core";

const forexCalendarResponse = z.object({
  ok: z.boolean(),
  events: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      currency: z.string(),
      impact: z.enum(["High", "Medium", "Low", "Holiday"]),
      at: z.string().nullable(),
      date: z.string(),
      forecast: z.string(),
      previous: z.string(),
      url: z.string(),
    }),
  ),
  fetchedAt: z.string(),
  stale: z.boolean(),
  error: z.string().nullable(),
});

const usdRateResponse = z.object({
  ok: z.boolean(),
  rateToman: z.number().nullable(),
  rateRial: z.number().nullable(),
  asOf: z.string().nullable(),
  fetchedAt: z.string(),
  changePercent: z.number().nullable(),
  source: z.string(),
  sourceUrl: z.string(),
  error: z.string().nullable(),
});

export const Actions = {
  verifyPermanentPassword: defineAction({
    description:
      "Check the permanent recovery password entered in the forgot-password flow.",
    request: z.object({ password: z.string().max(200) }),
    response: z.object({ ok: z.boolean() }),
    handler: async (_ctx, args) => verifyPermanentPassword(args.password),
  }),

  getUsdTomanRate: defineAction({
    description:
      "Fetch the current Iranian free-market US dollar rate in Toman from TGJU, with the quote timestamp.",
    request: z.object({}),
    response: usdRateResponse,
    handler: async (): Promise<z.infer<typeof usdRateResponse>> =>
      getUsdTomanRate(),
  }),

  getForexCalendar: defineAction({
    description:
      "Fetch this week's Forex Factory economic calendar events (currency, impact, time, forecast, previous) for the trade news section, cached for 12 hours.",
    request: z.object({}),
    response: forexCalendarResponse,
    handler: async (): Promise<z.infer<typeof forexCalendarResponse>> =>
      getForexCalendar(),
  }),
} satisfies ActionsModule;
