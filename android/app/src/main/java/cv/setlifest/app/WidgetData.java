package cv.setlifest.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Shared storage for the home-screen widgets. The web app pushes a small
 * JSON snapshot (tasks of the selected week, timer/pomodoro state, next
 * economic-news events) through SetlifestNativePlugin; the widget
 * providers render from it, so they keep working while the app is
 * closed. Taps that change something (tick a task, play/pause a timer)
 * are queued as pending actions and applied by the web app the next
 * time it opens; the snapshot is also flipped optimistically so the
 * widget reacts instantly.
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

    /** Ask every placed Setlifest widget to redraw. */
    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        Class<?>[] providers = {
            ShortcutWidget.class,
            TradeWidget.class,
            TasksWidget.class,
            TimerWidget.class,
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
            ? String.format("%d:%02d:%02d", h, m, s)
            : String.format("%02d:%02d", m, s);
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
