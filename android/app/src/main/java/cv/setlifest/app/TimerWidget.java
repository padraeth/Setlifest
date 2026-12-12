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
 * 4×2 pomodoro + normal-timer widget: live remaining time of both
 * (computed from the end timestamps the web app pushed), with a
 * play/pause button each. Pressing play/pause flips the widget at
 * once, queues the command for the web app and opens زمان on that
 * mode, where the real timer takes over.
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
        for (int id : widgetIds) {
            manager.updateAppWidget(id, buildViews(context));
        }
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
            if (timerData != null) {
                JSONObject side = timerData.optJSONObject(
                    pomo ? "pomo" : "normal"
                );
                if (side != null) flip(side);
                WidgetData.write(context, data);
            }
            JSONObject queued = new JSONObject();
            queued.put("type", pomo ? "togglePomodoro" : "toggleTimer");
            WidgetData.queueAction(context, queued);
        } catch (JSONException ignored) {
            // keep the widget alive on bad data
        }
        WidgetData.refreshAll(context);
        // Open زمان on that mode so the real timer applies the command.
        Intent open = new Intent(context, MainActivity.class);
        open.setAction(Intent.ACTION_VIEW);
        open.putExtra("section", pomo ? "pomodoro" : "time");
        open.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        context.startActivity(open);
    }

    /** Optimistic play/pause flip of one timer side in the snapshot. */
    private void flip(JSONObject side) throws JSONException {
        long now = System.currentTimeMillis();
        if (side.optBoolean("running")) {
            long endAt = side.optLong("endAt", now);
            side.put(
                "remainingSec",
                Math.max(0, Math.round((endAt - now) / 1000.0))
            );
            side.put("running", false);
            side.put("endAt", 0);
        } else {
            long remaining = side.optLong("remainingSec", 0);
            if (remaining <= 0) {
                remaining = side.optLong("durationSec", 0);
            }
            side.put("remainingSec", remaining);
            side.put("running", remaining > 0);
            side.put("endAt", remaining > 0 ? now + remaining * 1000 : 0);
        }
    }

    private long remainingSec(JSONObject side) {
        if (side == null) return 0;
        if (side.optBoolean("running")) {
            long endAt = side.optLong("endAt", 0);
            return Math.max(
                0,
                Math.round((endAt - System.currentTimeMillis()) / 1000.0)
            );
        }
        return Math.max(0, side.optLong("remainingSec", 0));
    }

    private RemoteViews buildViews(Context context) {
        JSONObject data = WidgetData.read(context);
        boolean isEn = WidgetData.isEn(data);
        JSONObject timer = data.optJSONObject("timer");
        JSONObject pomo = timer == null ? null : timer.optJSONObject("pomo");
        JSONObject normal = timer == null
            ? null
            : timer.optJSONObject("normal");

        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_timer
        );

        String phase = pomo == null ? "" : pomo.optString("phaseLabel");
        int round = pomo == null ? 1 : pomo.optInt("round", 1);
        int rounds = pomo == null ? 4 : pomo.optInt("rounds", 4);
        views.setTextViewText(
            R.id.widget_timer_pomo_label,
            (isEn ? "Pomodoro" : "پومودورو") +
                (phase.isEmpty() ? "" : " · " + phase) +
                " · " +
                WidgetData.digits(round + "/" + rounds, isEn)
        );
        views.setTextViewText(
            R.id.widget_timer_pomo_clock,
            WidgetData.clock(remainingSec(pomo), isEn)
        );
        views.setTextViewText(
            R.id.widget_timer_pomo_btn,
            pomo != null && pomo.optBoolean("running") ? "❚❚" : "▶"
        );

        views.setTextViewText(
            R.id.widget_timer_normal_label,
            isEn ? "Timer" : "تایمر"
        );
        views.setTextViewText(
            R.id.widget_timer_normal_clock,
            WidgetData.clock(remainingSec(normal), isEn)
        );
        views.setTextViewText(
            R.id.widget_timer_normal_btn,
            normal != null && normal.optBoolean("running") ? "❚❚" : "▶"
        );

        views.setOnClickPendingIntent(
            R.id.widget_timer_pomo_side,
            WidgetData.openSectionIntent(context, "pomodoro", 4001)
        );
        views.setOnClickPendingIntent(
            R.id.widget_timer_normal_side,
            WidgetData.openSectionIntent(context, "time", 4002)
        );
        views.setOnClickPendingIntent(
            R.id.widget_timer_pomo_btn,
            toggleIntent(context, ACTION_TOGGLE_POMO, 4003)
        );
        views.setOnClickPendingIntent(
            R.id.widget_timer_normal_btn,
            toggleIntent(context, ACTION_TOGGLE_TIMER, 4004)
        );
        return views;
    }

    private PendingIntent toggleIntent(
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
