package cv.setlifest.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.pm.PackageManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.Base64;

/**
 * The bridge between the web app and the Android shell:
 *  - widget snapshot pushes + pending widget actions (see WidgetData),
 *  - opening a URL in the system browser (Google sign-in cannot run
 *    inside the app WebView — Google blocks embedded webviews — so the
 *    app opens the sign-in page in the real browser and Google returns
 *    through the cv.setlifest.app://oauth2redirect deep link),
 *  - the section a widget tap asked for.
 */
@CapacitorPlugin(name = "SetlifestNative")
public class SetlifestNativePlugin extends Plugin {

    private static SetlifestNativePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    static void emitOpenSection(String section) {
        if (instance == null || section == null) return;
        JSObject data = new JSObject();
        data.put("section", section);
        instance.notifyListeners("openSection", data);
    }

    static void emitGoogleAuthReturn(String url) {
        if (instance == null || url == null) return;
        JSObject data = new JSObject();
        data.put("url", url);
        instance.notifyListeners("googleAuthReturn", data);
    }

    /** The web app's widget snapshot (JSON string) -> redraw widgets. */
    @PluginMethod
    public void setWidgetData(PluginCall call) {
        String raw = call.getString("data");
        if (raw == null) {
            call.reject("data is required");
            return;
        }
        try {
            WidgetData.write(getContext(), new JSONObject(raw));
        } catch (JSONException e) {
            call.reject("data must be JSON");
            return;
        }
        WidgetData.refreshAll(getContext());
        call.resolve();
    }

    /** Actions queued by widget taps while the app was closed. */
    @PluginMethod
    public void getPendingActions(PluginCall call) {
        JSObject result = new JSObject();
        result.put("actions", WidgetData.pendingJson(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void clearPendingActions(PluginCall call) {
        WidgetData.clearPending(getContext());
        call.resolve();
    }

    /** Open a URL in the system browser (Google sign-in). */
    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("url must be http(s)");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    /** Google sign-in return URL kept from a cold start, if any. */
    @PluginMethod
    public void getGoogleAuthReturn(PluginCall call) {
        String url = WidgetData.prefs(getContext())
            .getString(WidgetData.KEY_GOOGLE_RETURN, null);
        WidgetData.prefs(getContext())
            .edit()
            .remove(WidgetData.KEY_GOOGLE_RETURN)
            .apply();
        JSObject result = new JSObject();
        result.put("url", url == null ? "" : url);
        call.resolve(result);
    }

    /**
     * Widget-clock health for Settings > ساعت ویجت: whether exact
     * alarms are allowed, whether battery optimization is off for
     * the app (MIUI freezes widget ticks otherwise), the device
     * maker, and when the widgets last redrew.
     */
    @PluginMethod
    public void widgetClockStatus(PluginCall call) {
        Context context = getContext();
        AlarmManager alarms = (AlarmManager) context.getSystemService(
            Context.ALARM_SERVICE
        );
        PowerManager power = (PowerManager) context.getSystemService(
            Context.POWER_SERVICE
        );
        JSObject result = new JSObject();
        result.put(
            "exactAlarm",
            Build.VERSION.SDK_INT < 31 ||
            (alarms != null && alarms.canScheduleExactAlarms())
        );
        result.put(
            "overlay",
            Build.VERSION.SDK_INT < 23 ||
            Settings.canDrawOverlays(context)
        );
        result.put(
            "batteryUnrestricted",
            power != null &&
            power.isIgnoringBatteryOptimizations(context.getPackageName())
        );
        result.put("manufacturer", Build.MANUFACTURER == null ? "" : Build.MANUFACTURER);
        result.put(
            "lastRefreshAt",
            WidgetData.prefs(context).getLong("last_widget_refresh_at", 0)
        );
        // Opening this page also re-arms the minute chain.
        WidgetData.refreshAll(context);
        call.resolve(result);
    }

    /**
     * Open the system screen that fixes one widget-clock blocker:
     * kind = exact | battery | autostart | app. Autostart is the
     * Xiaomi/MIUI permission that gates background broadcasts;
     * falls back to the app-details page when the MIUI screen is
     * not present.
     */
    @PluginMethod
    public void openWidgetClockSettings(PluginCall call) {
        Context context = getContext();
        String kind = call.getString("kind", "app");
        String pkg = context.getPackageName();
        Intent intent = null;
        try {
            if ("exact".equals(kind) && Build.VERSION.SDK_INT >= 31) {
                intent = new Intent(
                    Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    Uri.parse("package:" + pkg)
                );
            } else if ("battery".equals(kind)) {
                intent = new Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + pkg)
                );
            } else if ("notifications".equals(kind)) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
            } else if (
                "fullscreen".equals(kind) && Build.VERSION.SDK_INT >= 34
            ) {
                intent = new Intent(
                    Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                    Uri.parse("package:" + pkg)
                );
            } else if ("overlay".equals(kind)) {
                // MIUI "Display pop-up windows while running in the
                // background" + overlay: without it Xiaomi swallows
                // the alarm page launch over another app.
                intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + pkg)
                );
            } else if ("autostart".equals(kind)) {
                intent = new Intent();
                intent.setComponent(
                    new ComponentName(
                        "com.miui.securitycenter",
                        "com.miui.permcenter.autostart.AutoStartManagementActivity"
                    )
                );
            }
            if (intent == null) throw new Exception("no intent");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + pkg)
                );
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
            } catch (Exception ignored) {
                call.reject("could not open settings");
                return;
            }
        }
        call.resolve();
    }


    // ---------- native alarms (wake / timer / pomodoro) ----------

    /**
     * The web app pushes the full desired alarm schedule (JSON
     * string): enabled wake alarms with their next ring time, a
     * running timer / pomodoro end. Native replaces its whole set,
     * so pause/reset/delete/disable all arrive as "not in the set".
     * Resolves with per-kind armed counts; the web app stays quiet
     * in-app for kinds native has armed (the full-screen page rings
     * instead), and rings itself when native could not arm.
     */
    @PluginMethod
    public void syncAlarms(PluginCall call) {
        String raw = call.getString("data");
        if (raw == null) {
            call.reject("data is required");
            return;
        }
        try {
            JSONObject result = AlarmScheduler.sync(
                getContext(),
                new JSONObject(raw)
            );
            JSObject out = new JSObject();
            out.put("wake", result.optInt("wake", 0));
            out.put("timer", result.optBoolean("timer", false));
            out.put("pomodoro", result.optBoolean("pomodoro", false));
            call.resolve(out);
        } catch (Exception e) {
            call.reject("alarm sync failed: " + e.getMessage());
        }
    }

    /** Fired/dismissed/snoozed outcomes since the app last asked. */
    @PluginMethod
    public void getAlarmEvents(PluginCall call) {
        JSObject result = new JSObject();
        result.put("events", AlarmScheduler.takeEvents(getContext()));
        call.resolve(result);
    }

    /**
     * Alarm health for Settings: exact alarms, notification
     * permission, full-screen intent permission (Android 14+ can
     * revoke it), battery exemption.
     */
    @PluginMethod
    public void alarmStatus(PluginCall call) {
        Context context = getContext();
        AlarmManager alarms = (AlarmManager) context.getSystemService(
            Context.ALARM_SERVICE
        );
        NotificationManager notifications =
            (NotificationManager) context.getSystemService(
                Context.NOTIFICATION_SERVICE
            );
        PowerManager power = (PowerManager) context.getSystemService(
            Context.POWER_SERVICE
        );
        JSObject result = new JSObject();
        result.put(
            "exactAlarm",
            Build.VERSION.SDK_INT < 31 ||
            (alarms != null && alarms.canScheduleExactAlarms())
        );
        result.put(
            "notifications",
            Build.VERSION.SDK_INT < 33 ||
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        );
        result.put(
            "fullScreen",
            Build.VERSION.SDK_INT < 34 ||
            (notifications != null &&
                notifications.canUseFullScreenIntent())
        );
        result.put(
            "overlay",
            Build.VERSION.SDK_INT < 23 ||
            Settings.canDrawOverlays(context)
        );
        result.put(
            "batteryUnrestricted",
            power != null &&
            power.isIgnoringBatteryOptimizations(context.getPackageName())
        );
        call.resolve(result);
    }

    /**
     * Export the user's picked ring file for one section
     * (normal/pomodoro/wake) into app storage so the native ring
     * can play it with the app closed. Base64 in the call; the web
     * app only sends files up to ~10 MB.
     */
    @PluginMethod
    public void saveAlarmSound(PluginCall call) {
        String kind = call.getString("kind", "");
        String base64 = call.getString("base64");
        String ext = call.getString("ext", "mp3");
        if (
            !("normal".equals(kind) ||
                "pomodoro".equals(kind) ||
                "wake".equals(kind)) ||
            base64 == null
        ) {
            call.reject("kind and base64 are required");
            return;
        }
        try {
            byte[] bytes = Base64.getDecoder().decode(base64);
            File dir = getContext().getFilesDir();
            File[] old = dir.listFiles();
            if (old != null) {
                for (File file : old) {
                    if (file.getName().startsWith("alarm-" + kind + ".")) {
                        //noinspection ResultOfMethodCallIgnored
                        file.delete();
                    }
                }
            }
            String safeExt = ext.replaceAll("[^a-zA-Z0-9]", "");
            if (safeExt.isEmpty() || safeExt.length() > 5) safeExt = "mp3";
            File out = new File(dir, "alarm-" + kind + "." + safeExt);
            try (FileOutputStream stream = new FileOutputStream(out)) {
                stream.write(bytes);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("could not save alarm sound");
        }
    }

    @PluginMethod
    public void removeAlarmSound(PluginCall call) {
        String kind = call.getString("kind", "");
        File dir = getContext().getFilesDir();
        File[] old = dir.listFiles();
        if (old != null) {
            for (File file : old) {
                if (file.getName().startsWith("alarm-" + kind + ".")) {
                    //noinspection ResultOfMethodCallIgnored
                    file.delete();
                }
            }
        }
        call.resolve();
    }

    /** User-chosen alarm-screen background photo (JPEG base64). */
    @PluginMethod
    public void saveAlarmBackground(PluginCall call) {
        String base64 = call.getString("base64");
        if (base64 == null) {
            call.reject("base64 is required");
            return;
        }
        try {
            byte[] bytes = Base64.getDecoder().decode(base64);
            File out = new File(getContext().getFilesDir(), "alarm-background.jpg");
            try (FileOutputStream stream = new FileOutputStream(out)) {
                stream.write(bytes);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("could not save alarm background");
        }
    }

    @PluginMethod
    public void removeAlarmBackground(PluginCall call) {
        File out = new File(getContext().getFilesDir(), "alarm-background.jpg");
        //noinspection ResultOfMethodCallIgnored
        out.delete();
        call.resolve();
    }

    /** Section requested by a widget tap before the app was ready. */
    @PluginMethod
    public void getLaunchSection(PluginCall call) {
        String section = WidgetData.prefs(getContext())
            .getString(WidgetData.KEY_LAUNCH_SECTION, null);
        WidgetData.prefs(getContext())
            .edit()
            .remove(WidgetData.KEY_LAUNCH_SECTION)
            .apply();
        JSObject result = new JSObject();
        result.put("section", section == null ? "" : section);
        call.resolve(result);
    }
}
