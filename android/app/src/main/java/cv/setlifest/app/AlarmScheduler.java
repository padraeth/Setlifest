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
import java.util.Calendar;

/**
 * Native alarm scheduling for the wake-up alarms, the normal timer
 * and the pomodoro (v1.5.7). The web app pushes the whole desired
 * schedule through the plugin (syncAlarms); everything is kept in
 * SharedPreferences so the boot receiver can re-arm it after a
 * reboot / app update / clock change without the app ever opening.
 *
 * Each scheduled item is one JSON object:
 *   key       "wake:<alarmId>" | "timer" | "pomodoro"
 *   kind      "wake" | "timer" | "pomodoro"
 *   triggerAt epoch millis of the next ring
 *   label/time/days/challenge/difficulty/snoozeMin   (wake only)
 *   phase/round/completed/settings                  (pomodoro only)
 *   sound/vibrate/lang
 *
 * Fired / dismissed / snoozed outcomes are queued as events in
 * prefs; the web app drains them on open and folds them back into
 * its timer state (one-time alarm off, snooze time, pomodoro phase
 * advance), so native and in-app state never drift apart.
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
        long triggerAt = item.optLong("triggerAt", 0);
        if (triggerAt <= System.currentTimeMillis()) return;
        AlarmManager alarms = (AlarmManager) context.getSystemService(
            Context.ALARM_SERVICE
        );
        if (alarms == null) return;
        PendingIntent pending = fireIntent(
            context,
            item,
            PendingIntent.FLAG_UPDATE_CURRENT
        );
        // setAlarmClock is the alarm-clock path: exact, wakes the
        // device, exempt from Doze/battery batching, and shows the
        // system next-alarm indicator like other clock apps.
        try {
            Intent show = new Intent(context, MainActivity.class);
            PendingIntent showPending = PendingIntent.getActivity(
                context,
                requestCode(item.optString("key")) + 1,
                show,
                PendingIntent.FLAG_UPDATE_CURRENT |
                    PendingIntent.FLAG_IMMUTABLE
            );
            alarms.setAlarmClock(
                new AlarmManager.AlarmClockInfo(triggerAt, showPending),
                pending
            );
            return;
        } catch (Exception ignored) {
            // fall through to exact / inexact below
        }
        try {
            if (
                Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()
            ) {
                alarms.setExactAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    triggerAt,
                    pending
                );
                return;
            }
        } catch (Exception ignored) {
            // fall through
        }
        try {
            alarms.setAndAllowWhileIdle(
                AlarmManager.RTC_WAKEUP,
                triggerAt,
                pending
            );
        } catch (Exception ignored) {
            // nothing more we can do; the in-app ring still covers
            // the app-open case
        }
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
     * The web app pushes the full desired schedule; anything stored
     * before that is not in the new set is cancelled (timer paused /
     * reset, alarm deleted or disabled). Returns per-kind counts so
     * the web app knows native ringing is armed and can stay quiet.
     */
    static synchronized JSONObject sync(Context context, JSONObject payload)
        throws Exception {
        JSONArray desired = new JSONArray();
        String lang = payload.optString("lang", "fa");
        JSONArray wake = payload.optJSONArray("alarms");
        if (wake != null) {
            for (int i = 0; i < wake.length(); i++) {
                JSONObject a = wake.optJSONObject(i);
                if (a == null) continue;
                long triggerAt = a.optLong("triggerAt", 0);
                if (triggerAt <= System.currentTimeMillis()) continue;
                JSONObject item = new JSONObject(a.toString());
                item.put("key", "wake:" + a.optString("id"));
                item.put("kind", "wake");
                item.put("lang", lang);
                desired.put(item);
            }
        }
        JSONObject timer = payload.optJSONObject("timer");
        if (
            timer != null &&
            timer.optLong("triggerAt", 0) > System.currentTimeMillis()
        ) {
            JSONObject item = new JSONObject(timer.toString());
            item.put("key", "timer");
            item.put("kind", "timer");
            item.put("lang", lang);
            desired.put(item);
        }
        JSONObject pomo = payload.optJSONObject("pomodoro");
        if (
            pomo != null &&
            pomo.optLong("triggerAt", 0) > System.currentTimeMillis()
        ) {
            JSONObject item = new JSONObject(pomo.toString());
            item.put("key", "pomodoro");
            item.put("kind", "pomodoro");
            item.put("lang", lang);
            desired.put(item);
        }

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
        int wakeCount = 0;
        boolean timerArmed = false;
        boolean pomoArmed = false;
        for (int i = 0; i < desired.length(); i++) {
            JSONObject item = desired.optJSONObject(i);
            scheduleItem(context, item);
            String kind = item.optString("kind");
            if ("wake".equals(kind)) wakeCount++;
            else if ("timer".equals(kind)) timerArmed = true;
            else if ("pomodoro".equals(kind)) pomoArmed = true;
        }
        JSONObject result = new JSONObject();
        result.put("wake", wakeCount);
        result.put("timer", timerArmed);
        result.put("pomodoro", pomoArmed);
        return result;
    }

    /**
     * Re-arm everything after boot / update / clock change. A wake
     * alarm whose moment passed while the phone was off cannot ring
     * retroactively (nothing can ring a powered-off phone); a
     * repeating one is moved to its next day, a one-time one is
     * dropped and reported. Timer/pomodoro ends that passed are
     * dropped (the web app lands them on their finished state; a
     * pomodoro chain with auto-start is advanced to the live phase).
     */
    static synchronized void rescheduleAll(Context context) {
        JSONArray items = loadItems(context);
        JSONArray next = new JSONArray();
        long now = System.currentTimeMillis();
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            String kind = item.optString("kind");
            long triggerAt = item.optLong("triggerAt", 0);
            if (triggerAt > now) {
                next.put(item);
                scheduleItem(context, item);
            } else if ("wake".equals(kind)) {
                JSONArray days = item.optJSONArray("days");
                if (days != null && days.length() > 0) {
                    long nextAt = nextWakeAt(
                        item.optString("time", "07:00"),
                        days,
                        now
                    );
                    if (nextAt > now) {
                        try {
                            item.put("triggerAt", nextAt);
                            item.remove("snooze");
                        } catch (Exception ignored) {}
                        next.put(item);
                        scheduleItem(context, item);
                    }
                } else {
                    queueEvent(
                        context,
                        event("wake-missed", item, triggerAt)
                    );
                }
            } else if ("pomodoro".equals(kind)) {
                JSONObject advanced = advancePomodoro(context, item, true);
                if (advanced != null) {
                    next.put(advanced);
                    scheduleItem(context, advanced);
                }
            } else if ("timer".equals(kind)) {
                queueEvent(context, event("timer-fired", item, triggerAt));
            }
        }
        saveItems(context, next);
    }

    static JSONObject event(String type, JSONObject item, long at) {
        JSONObject event = new JSONObject();
        try {
            event.put("type", type);
            event.put("kind", item.optString("kind"));
            event.put("alarmId", item.optString("id"));
            event.put("at", at);
        } catch (Exception ignored) {}
        return event;
    }

    /** Next ring for a wake alarm ("HH:mm" + JS getDay() numbers). */
    static long nextWakeAt(String time, JSONArray days, long from) {
        int hh = 7;
        int mm = 0;
        try {
            String[] parts = time.split(":");
            hh = Integer.parseInt(parts[0]);
            mm = Integer.parseInt(parts[1]);
        } catch (Exception ignored) {}
        for (int add = 0; add <= 8; add++) {
            Calendar cal = Calendar.getInstance();
            cal.setTimeInMillis(from);
            cal.add(Calendar.DAY_OF_YEAR, add);
            cal.set(Calendar.HOUR_OF_DAY, hh);
            cal.set(Calendar.MINUTE, mm);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            if (cal.getTimeInMillis() <= from) continue;
            if (days != null && days.length() > 0) {
                // Calendar: Sunday=1..Saturday=7; JS getDay(): Sunday=0.
                int jsDay = cal.get(Calendar.DAY_OF_WEEK) - 1;
                boolean match = false;
                for (int i = 0; i < days.length(); i++) {
                    if (days.optInt(i, -1) == jsDay) match = true;
                }
                if (!match) continue;
            }
            return cal.getTimeInMillis();
        }
        return 0;
    }

    // ---------- pomodoro chain (mirrors pomoNextPhase in App.tsx) ----------

    private static int phaseSeconds(JSONObject settings, String phase) {
        int min;
        if ("break".equals(phase)) min = settings.optInt("breakMin", 5);
        else if ("longBreak".equals(phase)) {
            min = settings.optInt("longBreakMin", 15);
        } else min = settings.optInt("focusMin", 25);
        return Math.max(1, min) * 60;
    }

    /**
     * A pomodoro phase ended. Queue the event for the web app and,
     * when auto-start is on, return the next phase's item (chaining
     * through as many elapsed phases as needed when catchUp is set,
     * e.g. the phone was off). Null when the chain stops.
     */
    static JSONObject advancePomodoro(
        Context context,
        JSONObject item,
        boolean catchUp
    ) {
        JSONObject settings = item.optJSONObject("settings");
        if (settings == null) settings = new JSONObject();
        String phase = item.optString("phase", "focus");
        int round = item.optInt("round", 1);
        int completed = item.optInt("completed", 0);
        int rounds = Math.max(1, settings.optInt("rounds", 4));
        long endedAt = item.optLong("triggerAt", System.currentTimeMillis());
        boolean autoStart = settings.optBoolean("autoStart", true);

        JSONObject current = item;
        while (true) {
            JSONObject ev = event("pomodoro-fired", current, endedAt);
            try {
                ev.put("phase", phase);
            } catch (Exception ignored) {}
            queueEvent(context, ev);
            if (!autoStart) return null;

            String nextPhase;
            int nextRound = round;
            int nextCompleted = completed;
            if ("focus".equals(phase)) {
                nextPhase = round >= rounds ? "longBreak" : "break";
                nextCompleted = completed + 1;
            } else if ("longBreak".equals(phase)) {
                nextPhase = "focus";
                nextRound = 1;
            } else {
                nextPhase = "focus";
                nextRound = Math.min(rounds, round + 1);
            }
            long nextEnd = endedAt + phaseSeconds(settings, nextPhase) * 1000L;
            try {
                JSONObject next = new JSONObject(current.toString());
                next.put("phase", nextPhase);
                next.put("round", nextRound);
                next.put("completed", nextCompleted);
                next.put("triggerAt", nextEnd);
                if (!catchUp || nextEnd > System.currentTimeMillis()) {
                    return next;
                }
                current = next;
                phase = nextPhase;
                round = nextRound;
                completed = nextCompleted;
                endedAt = nextEnd;
            } catch (Exception e) {
                return null;
            }
        }
    }

    // ---------- dismiss (activity, notification, receiver) ----------

    static void handleDismiss(Context context, JSONObject item) {
        String kind = item.optString("kind");
        if ("wake".equals(kind)) {
            JSONArray days = item.optJSONArray("days");
            boolean repeating = days != null && days.length() > 0;
            JSONObject ev = event(
                "wake-dismissed",
                item,
                System.currentTimeMillis()
            );
            try {
                ev.put("oneTime", !repeating);
            } catch (Exception ignored) {}
            queueEvent(context, ev);
            if (repeating) {
                // Arm the next day right away, even if the app is
                // never opened again; the web app's next sync computes
                // the same moment and simply replaces it.
                long nextAt = nextWakeAt(
                    item.optString("time", "07:00"),
                    days,
                    System.currentTimeMillis()
                );
                if (nextAt > 0) {
                    try {
                        JSONObject next = new JSONObject(item.toString());
                        next.put("triggerAt", nextAt);
                        next.remove("snooze");
                        upsertItem(context, next);
                        return;
                    } catch (Exception ignored) {}
                }
            }
            removeItem(context, item.optString("key"));
        } else {
            // Timer / pomodoro: the fired event was queued when the
            // ring started; dismissing just clears the item.
            removeItem(context, item.optString("key"));
        }
    }


    // ---------- ring notification (full-screen intent) ----------

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = (NotificationManager) context
            .getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Setlifest alarm",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Wake-up alarm, timer and pomodoro rings");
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
        return fa ? "آلارم بیداری" : "Wake-up alarm";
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
