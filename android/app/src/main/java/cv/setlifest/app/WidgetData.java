package cv.setlifest.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.os.Bundle;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Shared storage for the home-screen widgets. The web app pushes a small
 * JSON snapshot (tasks of the week selected in Daily Tasks, trade
 * sessions, next economic-news events) through SetlifestNativePlugin;
 * the widget providers render from it, so they keep working while the
 * app is closed. Taps that change something (tick a task) are queued
 * as pending actions and applied by the web app the next time it
 * opens; the snapshot is also flipped optimistically so the widget
 * reacts instantly.
 */
public final class WidgetData {

    static final String PREFS = "setlifest_widgets";
    static final String KEY_DATA = "data";
    static final String KEY_PENDING = "pending_actions";
    static final String KEY_LAUNCH_SECTION = "launch_section";
    static final String KEY_GOOGLE_RETURN = "google_return_url";

    private WidgetData() {}

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static JSONObject read(Context context) {
        try {
            String raw = prefs(context).getString(KEY_DATA, null);
            if (raw != null) return new JSONObject(raw);
        } catch (JSONException ignored) {
            // fall through to the empty snapshot
        }
        return new JSONObject();
    }

    static void write(Context context, JSONObject data) {
        prefs(context).edit().putString(KEY_DATA, data.toString()).apply();
    }

    static boolean isEn(JSONObject data) {
        return data.optBoolean("isEn", false);
    }

    /** Queue an action for the web app to apply on next open. */
    static void queueAction(Context context, JSONObject action) {
        try {
            JSONArray pending = new JSONArray(
                prefs(context).getString(KEY_PENDING, "[]")
            );
            action.put("at", System.currentTimeMillis());
            pending.put(action);
            prefs(context)
                .edit()
                .putString(KEY_PENDING, pending.toString())
                .apply();
        } catch (JSONException ignored) {
            // a dropped widget tap is better than a crash
        }
    }

    static String pendingJson(Context context) {
        return prefs(context).getString(KEY_PENDING, "[]");
    }

    static void clearPending(Context context) {
        prefs(context).edit().remove(KEY_PENDING).apply();
    }

    /**
     * True for the broadcasts that mean "the APK or the device just
     * changed under the launcher": the stored RemoteViews may point
     * at stale resource ids, so every widget must push fresh views.
     */
    static boolean isRefreshBroadcast(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        return Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) ||
            Intent.ACTION_BOOT_COMPLETED.equals(action);
    }

    // Per-widget configuration (chosen in WidgetConfigActivity on
    // placement / reconfigure; the calendar widget also opens it
    // on tap):
    //   trade_type_<id>          "sessions" (زمان) or "news" (خبر)
    //   calendar_jalali_<id>     show the Jalali date (default on)
    //   calendar_gregorian_<id>  show the Gregorian date (default on)
    //   calendar_clock_<id>      show the centre clock (default on)
    // The Daily Tasks widget has no configuration: it follows the
    // week selected in the app (snapshot "selectedTaskPeriod").
    static String tradeTypeKey(int widgetId) {
        return "trade_type_" + widgetId;
    }

    static String calendarJalaliKey(int widgetId) {
        return "calendar_jalali_" + widgetId;
    }

    static String calendarGregorianKey(int widgetId) {
        return "calendar_gregorian_" + widgetId;
    }

    static String calendarClockKey(int widgetId) {
        return "calendar_clock_" + widgetId;
    }

    static boolean configFlag(
        Context context,
        String key,
        boolean fallback
    ) {
        return prefs(context).getBoolean(key, fallback);
    }

    static String configValue(
        Context context,
        String key,
        String fallback
    ) {
        return prefs(context).getString(key, fallback);
    }

    /** Tap target that opens one widget's edit/settings screen. */
    static PendingIntent openConfigIntent(
        Context context,
        String kind,
        int widgetId,
        int requestCode
    ) {
        Intent intent = new Intent(context, WidgetConfigActivity.class);
        intent.setAction("cv.setlifest.app.WIDGET_CONFIG");
        intent.putExtra("kind", kind);
        intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        intent.setData(
            android.net.Uri.parse("setlifest://config/" + kind + "/" + widgetId)
        );
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT |
            PendingIntent.FLAG_IMMUTABLE
        );
    }

    /** The widget's placed size in dp (portrait), with fallbacks. */
    static int[] widgetSize(
        AppWidgetManager manager,
        int widgetId,
        int fallbackW,
        int fallbackH
    ) {
        Bundle options = manager.getAppWidgetOptions(widgetId);
        int width = options.getInt(
            AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH,
            fallbackW
        );
        int height = options.getInt(
            AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT,
            fallbackH
        );
        if (width <= 0) width = fallbackW;
        if (height <= 0) height = fallbackH;
        return new int[] {width, height};
    }

    /**
     * Redraw the widgets every minute so countdowns and clocks stay
     * live (the system update period alone is 30 minutes). Each
     * refresh schedules the next one just after the minute boundary.
     *
     * This must be an EXACT alarm: the previous inexact
     * setAndAllowWhileIdle alarm was batched and throttled by the
     * system (Doze quota, MIUI battery management), so on Hosein's
     * Xiaomi the calendar widget lagged the phone clock by 12, then 33,
     * minutes. USE_EXACT_ALARM (manifest) makes
     * canScheduleExactAlarms() true on Android 12+ without a user
     * settings trip — this app has a clock widget, so exact minute
     * ticks are its core function. If exact alarms are ever denied,
     * fall back to the inexact allow-while-idle alarm rather than
     * not scheduling at all. RTC_WAKEUP so the tick fires even
     * with the screen off; the chain re-arms on every refresh, on
     * boot/package-replace/time-set/timezone-change/user-present
     * (WidgetRefreshReceiver), on widget update and on app open.
     */
    static void scheduleMinuteRefresh(Context context) {
        try {
            AlarmManager alarms = (AlarmManager) context.getSystemService(
                Context.ALARM_SERVICE
            );
            if (alarms == null) return;
            Intent intent = new Intent(
                context,
                WidgetRefreshReceiver.class
            ).setAction(WidgetRefreshReceiver.ACTION_REFRESH);
            PendingIntent pending = PendingIntent.getBroadcast(
                context,
                9001,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT |
                PendingIntent.FLAG_IMMUTABLE
            );
            long now = System.currentTimeMillis();
            long nextMinute = (now / 60000 + 1) * 60000 + 250;

            // Primary: an alarm-clock alarm. This is the most
            // reliable trigger Android offers — exempt from Doze
            // and app-standby buckets — and, crucially on Xiaomi/
            // MIUI, it is not held back by the autostart/battery
            // gating that silently swallowed the plain exact-alarm
            // broadcasts (the widget lagged 33 minutes behind the
            // phone clock even with USE_EXACT_ALARM granted). The
            // trade-off: Android shows it as the next alarm (small
            // alarm icon / "next alarm" in clock widgets). For a
            // clock widget that must never lag, that is worth it.
            // The show intent just opens the app.
            try {
                alarms.setAlarmClock(
                    new AlarmManager.AlarmClockInfo(
                        nextMinute,
                        openSectionIntent(context, "home", 9002)
                    ),
                    pending
                );
            } catch (Exception ignored) {
                // fall through to the exact alarm below
            }

            // Backup: the exact allow-while-idle alarm a few
            // seconds later, in case the alarm-clock path is ever
            // unavailable. Whichever fires first redraws and
            // re-arms both (same request codes replace, so the
            // chain never duplicates).
            boolean exact = android.os.Build.VERSION.SDK_INT < 31 ||
                alarms.canScheduleExactAlarms();
            if (exact) {
                try {
                    alarms.setExactAndAllowWhileIdle(
                        AlarmManager.RTC_WAKEUP,
                        nextMinute + 15000,
                        PendingIntent.getBroadcast(
                            context,
                            9003,
                            intent,
                            PendingIntent.FLAG_UPDATE_CURRENT |
                            PendingIntent.FLAG_IMMUTABLE
                        )
                    );
                    return;
                } catch (SecurityException denied) {
                    // fall through to the inexact alarm below
                }
            }
            alarms.setAndAllowWhileIdle(
                AlarmManager.RTC_WAKEUP,
                nextMinute + 15000,
                PendingIntent.getBroadcast(
                    context,
                    9003,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT |
                    PendingIntent.FLAG_IMMUTABLE
                )
            );
        } catch (Exception ignored) {
            // Widgets still update on the system period.
        }
    }

    /** Ask every placed Setlifest widget to redraw. */
    static void refreshAll(Context context) {
        prefs(context)
            .edit()
            .putLong("last_widget_refresh_at", System.currentTimeMillis())
            .apply();
        scheduleMinuteRefresh(context);
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        Class<?>[] providers = {
            ShortcutWidget.class,
            TradeWidget.class,
            TasksWidget.class,
            HabitsWidget.class,
            CalendarWidget.class,
        };
        for (Class<?> provider : providers) {
            int[] ids = manager.getAppWidgetIds(
                new ComponentName(context, provider)
            );
            if (ids.length == 0) continue;
            Intent update = new Intent(
                context,
                provider
            ).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            update.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
            context.sendBroadcast(update);
        }
    }

    /** Tap target that opens the app on one section (see MainActivity). */
    static PendingIntent openSectionIntent(
        Context context,
        String section,
        int requestCode
    ) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.putExtra("section", section);
        intent.setData(
            android.net.Uri.parse("setlifest://section/" + section)
        );
        intent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT |
            PendingIntent.FLAG_IMMUTABLE
        );
    }

    /** Persian digits for fa, Latin digits for en. */
    static String digits(String text, boolean isEn) {
        if (isEn) return text;
        StringBuilder out = new StringBuilder(text.length());
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c >= '0' && c <= '9') out.append((char) ('۰' + (c - '0')));
            else out.append(c);
        }
        return out.toString();
    }

    /** "۱:۲۳:۴۵" / "23:45" clock text from a second count. */
    static String clock(long totalSec, boolean isEn) {
        long sec = Math.max(0, totalSec);
        long h = sec / 3600;
        long m = (sec % 3600) / 60;
        long s = sec % 60;
        String text = h > 0
            ? String.format(java.util.Locale.US, "%d:%02d:%02d", h, m, s)
            : String.format(java.util.Locale.US, "%02d:%02d", m, s);
        return digits(text, isEn);
    }

    /** Human countdown: «۲ ساعت و ۱۵ دقیقه» / "2h 15m" / «۴۵ دقیقه». */
    static String countdown(long millis, boolean isEn) {
        long minutes = Math.max(0, Math.round(millis / 60000.0));
        long h = minutes / 60;
        long m = minutes % 60;
        if (isEn) {
            if (h > 0 && m > 0) return h + "h " + m + "m";
            if (h > 0) return h + "h";
            return m + "m";
        }
        String text;
        if (h > 0 && m > 0) text = h + " ساعت و " + m + " دقیقه";
        else if (h > 0) text = h + " ساعت";
        else text = m + " دقیقه";
        return digits(text, false);
    }
}
