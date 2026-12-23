package cv.setlifest.app;

import android.app.ActivityOptions;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

/**
 * Legacy ring cancellation only (v1.7.1): the Time section
 * (normal timer + pomodoro) was deleted from the app, so nothing
 * is ever scheduled here anymore. This class remains so a ring an
 * older version scheduled natively is cancelled — on app open
 * (the web app pushes an empty schedule through syncAlarms), on
 * boot / app update / clock change (AlarmBootReceiver), and if a
 * surviving PendingIntent fires anyway (AlarmReceiver).
 *
 * Each scheduled item is one JSON object:
 *   key       "timer" | "pomodoro"
 *   kind      "timer" | "pomodoro"
 *   triggerAt epoch millis of the ring
 *   phase/round/completed/settings                  (pomodoro only)
 *   sound/vibrate/lang
 *
 * Fired outcomes are queued as events in prefs; the web app
 * drains them on open and folds them back into its timer state
 * (pomodoro phase advance), so native and in-app state never
 * drift apart. Items of any other kind left over from an older
 * version are cancelled and dropped, never rung.
 */
final class AlarmScheduler {

    static final String PREFS = "setlifest_alarms";
    private static final String KEY_ITEMS = "items";
    private static final String KEY_EVENTS = "events";
    static final String CHANNEL_ID = "setlifest_alarm";
    static final int RING_NOTIFICATION_ID = 7701;

    private AlarmScheduler() {}

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---------- stored items ----------

    static synchronized JSONArray loadItems(Context context) {
        try {
            String raw = prefs(context).getString(KEY_ITEMS, "[]");
            return new JSONArray(raw == null ? "[]" : raw);
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private static synchronized void saveItems(Context context, JSONArray items) {
        prefs(context).edit().putString(KEY_ITEMS, items.toString()).apply();
    }

    static synchronized JSONObject findItem(Context context, String key) {
        JSONArray items = loadItems(context);
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item != null && key.equals(item.optString("key"))) return item;
        }
        return null;
    }

    /** Replace (or add) one item in the store and (re)schedule it. */
    static synchronized void upsertItem(Context context, JSONObject item) {
        String key = item.optString("key");
        JSONArray items = loadItems(context);
        JSONArray next = new JSONArray();
        for (int i = 0; i < items.length(); i++) {
            JSONObject old = items.optJSONObject(i);
            if (old != null && !key.equals(old.optString("key"))) {
                next.put(old);
            }
        }
        next.put(item);
        saveItems(context, next);
        scheduleItem(context, item);
    }

    static synchronized void removeItem(Context context, String key) {
        JSONArray items = loadItems(context);
        JSONArray next = new JSONArray();
        for (int i = 0; i < items.length(); i++) {
            JSONObject old = items.optJSONObject(i);
            if (old != null && !key.equals(old.optString("key"))) {
                next.put(old);
            }
        }
        saveItems(context, next);
        cancelItem(context, key);
    }

    // ---------- events for the web app ----------

    static synchronized void queueEvent(Context context, JSONObject event) {
        try {
            JSONArray events = new JSONArray(
                prefs(context).getString(KEY_EVENTS, "[]")
            );
            events.put(event);
            // Keep the queue bounded; the app drains it on open.
            while (events.length() > 100) events.remove(0);
            prefs(context).edit().putString(KEY_EVENTS, events.toString()).apply();
        } catch (Exception ignored) {
            // an event is a reconciliation hint, never worth crashing for
        }
    }

    static synchronized String takeEvents(Context context) {
        String raw = prefs(context).getString(KEY_EVENTS, "[]");
        prefs(context).edit().remove(KEY_EVENTS).apply();
        return raw == null ? "[]" : raw;
    }

    // ---------- scheduling ----------

    private static int requestCode(String key) {
        return 0x5e710000 | (key.hashCode() & 0x0000ffff);
    }

    private static PendingIntent fireIntent(
        Context context,
        JSONObject item,
        int flags
    ) {
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(AlarmReceiver.ACTION_FIRE);
        intent.putExtra("item", item.toString());
        return PendingIntent.getBroadcast(
            context,
            requestCode(item.optString("key")),
            intent,
            flags | PendingIntent.FLAG_IMMUTABLE
        );
    }

    static void scheduleItem(Context context, JSONObject item) {
        // Deleted section: never schedule, only cancel any legacy
        // registration for this key.
        cancelItem(context, item.optString("key"));
    }

    static void cancelItem(Context context, String key) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(
            Context.ALARM_SERVICE
        );
        if (alarms == null) return;
        try {
            JSONObject stub = new JSONObject();
            stub.put("key", key);
            PendingIntent pending = fireIntent(
                context,
                stub,
                PendingIntent.FLAG_NO_CREATE
            );
            if (pending != null) {
                alarms.cancel(pending);
                pending.cancel();
            }
        } catch (Exception ignored) {
            // already gone
        }
    }

    /**
     * The web app pushes an empty schedule on open; every stored
     * legacy item is cancelled and dropped. Returns per-kind armed
     * flags, always false now.
     */
    static synchronized JSONObject sync(Context context, JSONObject payload)
        throws Exception {
        cleanupLegacyRingFiles(context);
        // The desired set is always empty now (Time deleted): every
        // stored legacy item below is cancelled and dropped.
        JSONArray desired = new JSONArray();
        JSONArray old = loadItems(context);
        for (int i = 0; i < old.length(); i++) {
            JSONObject oldItem = old.optJSONObject(i);
            if (oldItem == null) continue;
            String key = oldItem.optString("key");
            boolean kept = false;
            for (int j = 0; j < desired.length(); j++) {
                if (key.equals(desired.optJSONObject(j).optString("key"))) {
                    kept = true;
                    break;
                }
            }
            if (!kept) cancelItem(context, key);
        }
        saveItems(context, desired);
        boolean timerArmed = false;
        boolean pomoArmed = false;
        for (int i = 0; i < desired.length(); i++) {
            JSONObject item = desired.optJSONObject(i);
            scheduleItem(context, item);
            String kind = item.optString("kind");
            if ("timer".equals(kind)) timerArmed = true;
            else if ("pomodoro".equals(kind)) pomoArmed = true;
        }
        JSONObject result = new JSONObject();
        result.put("timer", timerArmed);
        result.put("pomodoro", pomoArmed);
        return result;
    }

    /**
     * After boot / update / clock change, cancel and drop every
     * legacy item so an upgrade can never ring a removed alarm.
     */
    static synchronized void rescheduleAll(Context context) {
        // Boot / update / clock change: cancel and drop every
        // legacy timer/pomodoro item; nothing re-arms anymore.
        cleanupLegacyRingFiles(context);
        JSONArray items = loadItems(context);
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item != null) cancelItem(context, item.optString("key"));
        }
        saveItems(context, new JSONArray());
        prefs(context).edit().remove(KEY_EVENTS).apply();
    }

    static JSONObject event(String type, JSONObject item, long at) {
        JSONObject event = new JSONObject();
        try {
            event.put("type", type);
            event.put("kind", item.optString("kind"));
            event.put("at", at);
        } catch (Exception ignored) {}
        return event;
    }

    // ---------- dismiss (activity, notification, receiver) ----------

    static void handleDismiss(Context context, JSONObject item) {
        // Legacy item: dismissing just clears it.
        removeItem(context, item.optString("key"));
    }

    // ---------- ring notification (full-screen intent) ----------

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = (NotificationManager) context
            .getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        NotificationChannel existing =
            manager.getNotificationChannel(CHANNEL_ID);
        if (existing != null) {
            existing.setDescription("Legacy alarm rings");
            manager.createNotificationChannel(existing);
            return;
        }
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Setlifest alarm",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Timer and pomodoro rings");
        // The ring service plays the sound and vibrates itself.
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    static String titleFor(JSONObject item) {
        boolean fa = !"en".equals(item.optString("lang", "fa"));
        String kind = item.optString("kind");
        if ("timer".equals(kind)) return fa ? "تایمر تمام شد" : "Timer finished";
        if ("pomodoro".equals(kind)) {
            String phase = item.optString("phase", "focus");
            if ("focus".equals(phase)) {
                return fa ? "تمرکز تمام شد" : "Focus finished";
            }
            return fa ? "استراحت تمام شد" : "Break finished";
        }
        String label = item.optString("label", "");
        if (!label.isEmpty()) return label;
        return "Setlifest";
    }


    /**
     * Force the full-screen ring page up NOW, even when the phone is
     * unlocked and another app (e.g. Telegram) is in front.
     *
     * A plain startActivity() from the alarm receiver is silently
     * dropped by Android 10+ background-activity-launch (BAL)
     * restrictions, and a full-screen-intent notification is
     * downgraded to a heads-up banner while the phone is in use —
     * that is exactly the "only a notification" failure. The
     * supported path: send an activity PendingIntent with the
     * Android 14 BAL opt-in set on BOTH the creator and the sender
     * options. The exact-alarm (setAlarmClock) broadcast carries
     * the system BAL privilege into the receiver, and the opt-in
     * lets that privilege launch the activity. Direct startActivity
     * with the same opt-in is kept as a second attempt; the ring
     * service retries from its foreground state as a third.
     */
    static void launchAlarmActivity(Context context, JSONObject item) {
        Intent activity = new Intent(context, AlarmActivity.class);
        activity.putExtra("item", item.toString());
        activity.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_CLEAR_TOP |
                Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        // Attempt 1: PendingIntent send with BAL opt-in (creator+sender).
        try {
            Bundle creatorOptions = null;
            if (Build.VERSION.SDK_INT >= 34) {
                ActivityOptions options = ActivityOptions.makeBasic();
                options.setPendingIntentCreatorBackgroundActivityStartMode(
                    ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                );
                creatorOptions = options.toBundle();
            }
            PendingIntent pending = PendingIntent.getActivity(
                context,
                requestCode(item.optString("key")) + 2,
                activity,
                PendingIntent.FLAG_UPDATE_CURRENT |
                    PendingIntent.FLAG_IMMUTABLE,
                creatorOptions
            );
            Bundle senderOptions = null;
            if (Build.VERSION.SDK_INT >= 34) {
                ActivityOptions options = ActivityOptions.makeBasic();
                options.setPendingIntentBackgroundActivityLaunchAllowed(true);
                senderOptions = options.toBundle();
            }
            pending.send(context, 0, null, null, null, null, senderOptions);
        } catch (Exception ignored) {
            // fall through to direct launch
        }
        // Attempt 2: direct launch carrying the BAL opt-in bundle.
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                ActivityOptions options = ActivityOptions.makeBasic();
                options.setPendingIntentBackgroundActivityLaunchAllowed(true);
                context.startActivity(activity, options.toBundle());
            } else {
                context.startActivity(activity);
            }
        } catch (Exception ignored) {
            // full-screen intent notification remains as fallback
        }
    }

    static Notification buildRingNotification(
        Context context,
        JSONObject item
    ) {
        ensureChannel(context);
        boolean fa = !"en".equals(item.optString("lang", "fa"));
        Intent fullScreen = new Intent(context, AlarmActivity.class);
        fullScreen.putExtra("item", item.toString());
        fullScreen.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        Bundle creatorOptions = null;
        if (Build.VERSION.SDK_INT >= 34) {
            ActivityOptions options = ActivityOptions.makeBasic();
            options.setPendingIntentCreatorBackgroundActivityStartMode(
                ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
            );
            creatorOptions = options.toBundle();
        }
        PendingIntent fullScreenPending = PendingIntent.getActivity(
            context,
            requestCode(item.optString("key")) + 2,
            fullScreen,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE,
            creatorOptions
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(context, CHANNEL_ID)
            : new Notification.Builder(context);
        Intent deleteIntent = new Intent(context, AlarmReceiver.class);
        deleteIntent.setAction(AlarmReceiver.ACTION_DISMISS);
        deleteIntent.putExtra("item", item.toString());
        builder
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setDeleteIntent(
                PendingIntent.getBroadcast(
                    context,
                    requestCode(item.optString("key")) + 4,
                    deleteIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT |
                        PendingIntent.FLAG_IMMUTABLE
                )
            )
            .setContentTitle(titleFor(item))
            .setContentText(item.optString("time", ""))
            .setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(false)
            .setAutoCancel(false)
            .setContentIntent(fullScreenPending)
            .setFullScreenIntent(fullScreenPending, true);

        Intent dismiss = new Intent(context, AlarmReceiver.class);
        dismiss.setAction(AlarmReceiver.ACTION_DISMISS);
        dismiss.putExtra("item", item.toString());
        builder.addAction(
            android.R.drawable.ic_menu_close_clear_cancel,
            fa ? "خاموش کردن" : "Dismiss",
            PendingIntent.getBroadcast(
                context,
                requestCode(item.optString("key")) + 3,
                dismiss,
                PendingIntent.FLAG_UPDATE_CURRENT |
                    PendingIntent.FLAG_IMMUTABLE
            )
        );
        return builder.build();
    }

    /**
     * Delete ring files exported by older versions for kinds that
     * no longer exist (anything that is not the timer's "normal"
     * or the pomodoro sound, including the old ring-page photo).
     */
    private static void cleanupLegacyRingFiles(Context context) {
        try {
            File[] files = context.getFilesDir().listFiles();
            if (files == null) return;
            for (File file : files) {
                String name = file.getName();
                if (
                    name.startsWith("alarm-") &&
                    !name.startsWith("alarm-normal.") &&
                    !name.startsWith("alarm-pomodoro.")
                ) {
                    //noinspection ResultOfMethodCallIgnored
                    file.delete();
                }
            }
        } catch (Exception ignored) {
            // leftover files are inert; never block scheduling
        }
    }

    /** The user's picked ring file for a section, if exported. */
    static File soundFile(Context context, String kind) {
        File dir = context.getFilesDir();
        File[] files = dir.listFiles();
        if (files == null) return null;
        String prefix = "alarm-" + kind + ".";
        for (File file : files) {
            if (file.getName().startsWith(prefix) && file.length() > 0) {
                return file;
            }
        }
        return null;
    }
}
