package cv.setlifest.app;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import org.json.JSONObject;

import java.util.Calendar;

/**
 * Receives the AlarmManager fire broadcast plus the ring
 * notification's Dismiss action. Not exported: only our
 * own PendingIntents (alarm, notification actions, AlarmActivity)
 * can reach it.
 */
public class AlarmReceiver extends BroadcastReceiver {

    static final String ACTION_FIRE = "cv.setlifest.app.ALARM_FIRE";
    static final String ACTION_DISMISS = "cv.setlifest.app.ALARM_DISMISS";
    static final String ACTION_STOP_SOUND = "cv.setlifest.app.ALARM_STOP_SOUND";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        JSONObject item;
        try {
            item = new JSONObject(intent.getStringExtra("item"));
        } catch (Exception e) {
            return;
        }
        String action = intent.getAction();
        if (ACTION_FIRE.equals(action)) {
            fire(context, item);
        } else if (ACTION_DISMISS.equals(action)) {
            stopRinging(context);
            AlarmScheduler.handleDismiss(context, item);
        } else if (ACTION_STOP_SOUND.equals(action)) {
            // Dismiss circle tapped: silence the ring, the activity
            // now shows the writing/challenge section. No snooze.
            stopRinging(context);
        }
    }

    private void fire(Context context, JSONObject item) {
        String kind = item.optString("kind");
        long now = System.currentTimeMillis();
        if ("wake".equals(kind)) {
            JSONObject ev = AlarmScheduler.event("wake-fired", item, now);
            try {
                Calendar cal = Calendar.getInstance();
                String firedKey =
                    cal.get(Calendar.YEAR) +
                    "-" +
                    (cal.get(Calendar.MONTH) + 1) +
                    "-" +
                    cal.get(Calendar.DAY_OF_MONTH) +
                    " " +
                    item.optString("time", "");
                ev.put("firedKey", firedKey);
            } catch (Exception ignored) {}
            AlarmScheduler.queueEvent(context, ev);
        } else if ("timer".equals(kind)) {
            AlarmScheduler.queueEvent(
                context,
                AlarmScheduler.event(
                    "timer-fired",
                    item,
                    item.optLong("triggerAt", now)
                )
            );
        } else if ("pomodoro".equals(kind)) {
            // Queue the phase-end event and arm the next phase now,
            // so an auto-start chain keeps ringing with the app closed.
            JSONObject next = AlarmScheduler.advancePomodoro(
                context,
                item,
                false
            );
            if (next != null) {
                AlarmScheduler.upsertItem(context, next);
            } else {
                AlarmScheduler.removeItem(context, item.optString("key"));
            }
        }

        // Ring: foreground service (sound + vibration loop) carrying
        // the full-screen notification. setAlarmClock grants the
        // background foreground-service start exemption.
        Intent service = new Intent(context, AlarmRingService.class);
        service.setAction(AlarmRingService.ACTION_START);
        service.putExtra("item", item.toString());
        boolean started = false;
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                context.startForegroundService(service);
            } else {
                context.startService(service);
            }
            started = true;
        } catch (Exception ignored) {
            // fall through to a plain full-screen notification
        }
        if (!started) {
            NotificationManager manager = (NotificationManager) context
                .getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.notify(
                    AlarmScheduler.RING_NOTIFICATION_ID,
                    AlarmScheduler.buildRingNotification(context, item)
                );
            }
        }
        // Best effort: bring the full-screen alarm page up directly.
        // When the screen is off/locked the full-screen intent does
        // this; when the phone is in use Android may refuse the
        // background launch and the heads-up notification (tap =
        // same page) is what shows, like other clock apps.
        try {
            Intent activity = new Intent(context, AlarmActivity.class);
            activity.putExtra("item", item.toString());
            activity.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK |
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            context.startActivity(activity);
        } catch (Exception ignored) {
            // full-screen intent / heads-up covers it
        }
    }

    static void stopRinging(Context context) {
        try {
            Intent service = new Intent(context, AlarmRingService.class);
            service.setAction(AlarmRingService.ACTION_STOP);
            context.startService(service);
        } catch (Exception ignored) {
            // service not running
        }
        NotificationManager manager = (NotificationManager) context
            .getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.cancel(AlarmScheduler.RING_NOTIFICATION_ID);
        }
    }
}
