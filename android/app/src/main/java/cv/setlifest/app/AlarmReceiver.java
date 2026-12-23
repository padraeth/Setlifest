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
        // Time was deleted in v1.7.1: a surviving legacy
        // PendingIntent clears its item and never rings.
        AlarmOverlay.hide();
        stopRinging(context);
        AlarmScheduler.removeItem(context, item.optString("key"));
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
