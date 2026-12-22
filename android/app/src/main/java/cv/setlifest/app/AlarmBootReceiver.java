package cv.setlifest.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Re-arms the timer/pomodoro ring after a reboot, an app update,
 * or a manual clock/timezone change — AlarmManager registrations
 * do not survive any of those. Exported because the system
 * broadcasts below only reach exported receivers; the worst a
 * spoofed one can do is re-schedule what the user already set
 * (and drop legacy items from older versions).
 */
public class AlarmBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (
            Intent.ACTION_BOOT_COMPLETED.equals(action) ||
            Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) ||
            Intent.ACTION_TIME_CHANGED.equals(action) ||
            Intent.ACTION_TIMEZONE_CHANGED.equals(action)
        ) {
            AlarmScheduler.rescheduleAll(context);
        }
    }
}
