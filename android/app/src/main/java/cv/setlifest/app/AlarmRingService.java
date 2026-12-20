package cv.setlifest.app;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;

import org.json.JSONObject;

import java.io.File;

/**
 * Keeps the alarm ringing with the app closed / screen off: loops
 * the ring sound (the user's picked file when exported, else the
 * system alarm tone) on the alarm audio stream and vibrates, until
 * Dismiss/Snooze or a safety timeout (wake 30 min, timer/pomodoro
 * 2 min — the in-app ring stops at 30s, native gets longer because
 * nobody may be looking at the phone).
 */
public class AlarmRingService extends Service {

    static final String ACTION_START = "cv.setlifest.app.ALARM_RING_START";
    static final String ACTION_STOP = "cv.setlifest.app.ALARM_RING_STOP";

    private MediaPlayer player;
    private Vibrator vibrator;
    private PowerManager.WakeLock wakeLock;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> stopSelf();

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        JSONObject item;
        try {
            item = new JSONObject(intent.getStringExtra("item"));
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        stopRinging();
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(
                    AlarmScheduler.RING_NOTIFICATION_ID,
                    AlarmScheduler.buildRingNotification(this, item),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(
                    AlarmScheduler.RING_NOTIFICATION_ID,
                    AlarmScheduler.buildRingNotification(this, item)
                );
            }
        } catch (Exception e) {
            // Without foreground status the system will kill us soon;
            // still try to ring for as long as we live.
        }

        PowerManager power = (PowerManager) getSystemService(
            Context.POWER_SERVICE
        );
        if (power != null) {
            wakeLock = power.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "setlifest:alarm"
            );
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire(31 * 60_000L);
        }

        if (item.optBoolean("sound", true)) {
            startSound(item.optString("kind", "wake"));
        }
        if (item.optBoolean("vibrate", true)) {
            startVibration();
        }
        // Retry the full-screen launch from foreground-service
        // state: if the receiver's launch was swallowed (MIUI
        // background pop-up block, BAL race), this brings the page
        // up over whatever app is in front. singleTop+CLEAR_TOP
        // makes repeats harmless when it is already showing.
        final JSONObject ringItem = item;
        handler.postDelayed(
            () -> AlarmScheduler.launchAlarmActivity(this, ringItem),
            400
        );
        handler.postDelayed(
            () -> AlarmScheduler.launchAlarmActivity(this, ringItem),
            1500
        );
        long limit = "wake".equals(item.optString("kind"))
            ? 30 * 60_000L
            : 2 * 60_000L;
        handler.postDelayed(timeout, limit);
        return START_NOT_STICKY;
    }

    private void startSound(String kind) {
        Uri uri = null;
        File custom = AlarmScheduler.soundFile(this, kind);
        try {
            player = new MediaPlayer();
            player.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            if (custom != null) {
                player.setDataSource(custom.getAbsolutePath());
            } else {
                uri = RingtoneManager.getDefaultUri(
                    RingtoneManager.TYPE_ALARM
                );
                if (uri == null) {
                    uri = RingtoneManager.getDefaultUri(
                        RingtoneManager.TYPE_NOTIFICATION
                    );
                }
                if (uri == null) return;
                player.setDataSource(this, uri);
            }
            player.setLooping(true);
            player.prepare();
            player.start();
        } catch (Exception e) {
            // Custom file undecodable: retry once with the system tone.
            releasePlayer();
            if (custom == null) return;
            try {
                Uri fallback = RingtoneManager.getDefaultUri(
                    RingtoneManager.TYPE_ALARM
                );
                if (fallback == null) return;
                player = new MediaPlayer();
                player.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(
                            AudioAttributes.CONTENT_TYPE_SONIFICATION
                        )
                        .build()
                );
                player.setDataSource(this, fallback);
                player.setLooping(true);
                player.prepare();
                player.start();
            } catch (Exception ignored) {
                releasePlayer();
            }
        }
    }

    private void startVibration() {
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator == null || !vibrator.hasVibrator()) return;
        long[] pattern = { 0, 500, 250, 500, 250, 800, 600 };
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                vibrator.vibrate(
                    VibrationEffect.createWaveform(pattern, 0)
                );
            } else {
                vibrator.vibrate(pattern, 0);
            }
        } catch (Exception ignored) {
            // vibration is best-effort
        }
    }

    private void releasePlayer() {
        if (player != null) {
            try {
                player.stop();
            } catch (Exception ignored) {}
            try {
                player.release();
            } catch (Exception ignored) {}
            player = null;
        }
    }

    private void stopRinging() {
        handler.removeCallbacksAndMessages(null);
        releasePlayer();
        if (vibrator != null) {
            try {
                vibrator.cancel();
            } catch (Exception ignored) {}
            vibrator = null;
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {}
        }
        wakeLock = null;
    }

    @Override
    public void onDestroy() {
        stopRinging();
        super.onDestroy();
    }
}
