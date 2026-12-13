package cv.setlifest.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Time widget — exactly ONE type per widget, chosen in its
 * edit/settings (WidgetConfigActivity, also the ✎ button):
 *  - «پومودورو»: the pomodoro progress circle (same ring design as
 *    the in-app pomodoro), phase, round dots and play/pause.
 *  - «تایمر»: the normal timer with its circle and play/pause.
 * Pressing play/pause starts or pauses it right on the home
 * screen: the widget flips at once (countdown anchored to the tap)
 * and the exact resulting state is queued for the web app, which
 * applies it the next time it opens or returns to the foreground —
 * so widget and app always agree, even if the app stays closed
 * while the timer runs or finishes. Tapping the widget itself
 * (not the button) opens زمان on that mode.
 */
public class TimerWidget extends AppWidgetProvider {

    static final String ACTION_TOGGLE_POMO =
        "cv.setlifest.app.WIDGET_TOGGLE_POMODORO";
    static final String ACTION_TOGGLE_TIMER =
        "cv.setlifest.app.WIDGET_TOGGLE_TIMER";

    @Override
    public void onUpdate(
        Context context,
        AppWidgetManager manager,
        int[] widgetIds
    ) {
        WidgetData.scheduleMinuteRefresh(context);
        for (int id : widgetIds) updateOne(context, manager, id);
    }

    @Override
    public void onDeleted(Context context, int[] widgetIds) {
        android.content.SharedPreferences.Editor editor =
            WidgetData.prefs(context).edit();
        for (int id : widgetIds) {
            editor.remove(WidgetData.timerTypeKey(id));
        }
        editor.apply();
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (WidgetData.isRefreshBroadcast(intent)) {
            WidgetData.refreshAll(context);
            return;
        }
        String action = intent.getAction();
        boolean pomo = ACTION_TOGGLE_POMO.equals(action);
        boolean timer = ACTION_TOGGLE_TIMER.equals(action);
        if (!pomo && !timer) return;
        try {
            JSONObject data = WidgetData.read(context);
            JSONObject timerData = data.optJSONObject("timer");
            if (timerData == null) {
                timerData = new JSONObject();
                data.put("timer", timerData);
            }
            JSONObject side = timerData.optJSONObject(
                pomo ? "pomo" : "normal"
            );
            if (side == null) {
                // No snapshot yet (app never opened): a fresh
                // 25-minute side, so play still starts something real.
                side = new JSONObject();
                side.put("durationSec", 25 * 60);
                side.put("remainingSec", 25 * 60);
                side.put("running", false);
                side.put("finished", false);
                side.put("endAt", 0);
                if (pomo) {
                    side.put("phase", "focus");
                    side.put("round", 1);
                    side.put("rounds", 4);
                }
                timerData.put(pomo ? "pomo" : "normal", side);
            }
            flip(side);
            WidgetData.write(context, data);
            // Queue the exact resulting state (anchored to this tap),
            // not a bare toggle: whenever the app next opens it lands
            // on precisely what the widget shows.
            JSONObject queued = new JSONObject();
            queued.put("type", pomo ? "setPomodoro" : "setTimer");
            queued.put("running", side.optBoolean("running"));
            queued.put("endAt", side.optLong("endAt", 0));
            queued.put("remainingSec", side.optLong("remainingSec", 0));
            queued.put("durationSec", side.optLong("durationSec", 0));
            WidgetData.queueAction(context, queued);
        } catch (JSONException ignored) {
            // keep the widget alive on bad data
        }
        // Redraw in place — play starts it here on the home screen,
        // the app is NOT opened.
        WidgetData.refreshAll(context);
    }

    /** Optimistic play/pause flip of one timer side in the snapshot. */
    private void flip(JSONObject side) throws JSONException {
        long now = System.currentTimeMillis();
        boolean live = side.optBoolean("running") &&
            side.optLong("endAt", 0) > now;
        if (live) {
            long endAt = side.optLong("endAt", now);
            side.put(
                "remainingSec",
                Math.max(0, Math.round((endAt - now) / 1000.0))
            );
            side.put("running", false);
            side.put("endAt", 0);
        } else {
            long remaining = side.optBoolean("finished") ||
                    (side.optBoolean("running") &&
                        side.optLong("endAt", 0) <= now)
                ? 0
                : side.optLong("remainingSec", 0);
            if (remaining <= 0) {
                remaining = side.optLong("durationSec", 0);
            }
            side.put("remainingSec", remaining);
            side.put("running", remaining > 0);
            side.put("endAt", remaining > 0 ? now + remaining * 1000 : 0);
            side.put("finished", false);
        }
    }

    static void updateOne(
        Context context,
        AppWidgetManager manager,
        int widgetId
    ) {
        JSONObject data = WidgetData.read(context);
        String type = WidgetData.configValue(
            context,
            WidgetData.timerTypeKey(widgetId),
            "pomodoro"
        );
        boolean pomodoro = !"timer".equals(type);
        int[] size = WidgetData.widgetSize(manager, widgetId, 250, 150);

        JSONObject timer = data.optJSONObject("timer");
        JSONObject side = timer == null
            ? null
            : timer.optJSONObject(pomodoro ? "pomo" : "normal");
        boolean running = side != null && side.optBoolean("running") &&
            side.optLong("endAt", 0) > System.currentTimeMillis();

        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_timer
        );
        views.setImageViewBitmap(
            R.id.widget_timer_image,
            WidgetArt.timer(context, data, pomodoro, size[0], size[1])
        );
        views.setTextViewText(
            R.id.widget_timer_btn,
            running ? "❚❚" : "▶"
        );
        views.setOnClickPendingIntent(
            R.id.widget_timer_root,
            WidgetData.openSectionIntent(
                context,
                pomodoro ? "pomodoro" : "time",
                4000 + widgetId
            )
        );
        views.setOnClickPendingIntent(
            R.id.widget_timer_btn,
            toggleIntent(
                context,
                pomodoro ? ACTION_TOGGLE_POMO : ACTION_TOGGLE_TIMER,
                4100 + widgetId
            )
        );
        views.setOnClickPendingIntent(
            R.id.widget_timer_edit,
            WidgetData.openConfigIntent(
                context,
                "timer",
                widgetId,
                4200 + widgetId
            )
        );
        manager.updateAppWidget(widgetId, views);
    }

    private static PendingIntent toggleIntent(
        Context context,
        String action,
        int requestCode
    ) {
        Intent intent = new Intent(context, TimerWidget.class);
        intent.setAction(action);
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT |
            PendingIntent.FLAG_IMMUTABLE
        );
    }
}
