package cv.setlifest.app;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import org.json.JSONObject;

/**
 * Receives the AlarmManager fire broadcast plus the ring
 * notification's Dismiss action. Not exported: only our
 * own PendingIntents (alarm, notification actions, AlarmActivity)
 * can reach it.
 */
public class AlarmReceiver extends BroadcastReceiver {

    static final String ACTION_FIRE = "cv.setlifest.app.ALARM_FIRE";
    static final String ACTION_DISMISS = "cv.setlifest.app.ALARM_DISMISS";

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
            // Dismiss (ring page, overlay or notification action /
            // swipe): stop the sound and clear the item.
            AlarmOverlay.hide();
            stopRinging(context);
            AlarmScheduler.handleDismiss(context, item);
        }
    }

    private void fire(Context context, JSONObject item) {
        String kind = item.optString("kind");
        long now = System.currentTimeMillis();
        if ("timer".equals(kind)) {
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
        } else {
            // Legacy item from an older version whose PendingIntent
            // survived the upgrade: clear it, never ring it.
            AlarmScheduler.removeItem(context, item.optString("key"));
            return;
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
        // Force the full-screen page up directly (BAL opt-in
        // PendingIntent), even unlocked over another app. Do this
        // FIRST, while the exact-alarm broadcast's BAL privilege is
        // fresh; the ring service retries from foreground state.
        AlarmScheduler.launchAlarmActivity(context, item);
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
