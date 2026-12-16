package cv.setlifest.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Minute tick for the home-screen widgets: redraws every placed
 * widget (live countdowns/clocks) and schedules the next tick.
 * Also catches the system events after which a widget clock would
 * otherwise be stale — boot, app update, clock set by hand,
 * timezone change, date change, and the user unlocking the phone
 * (the moment a lagging clock is actually seen). See
 * WidgetData.scheduleMinuteRefresh.
 */
public class WidgetRefreshReceiver extends BroadcastReceiver {

    static final String ACTION_REFRESH = "cv.setlifest.app.WIDGET_REFRESH";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (
            ACTION_REFRESH.equals(action) ||
            Intent.ACTION_BOOT_COMPLETED.equals(action) ||
            Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) ||
            Intent.ACTION_TIME_CHANGED.equals(action) ||
            Intent.ACTION_TIMEZONE_CHANGED.equals(action) ||
            Intent.ACTION_DATE_CHANGED.equals(action) ||
            Intent.ACTION_USER_PRESENT.equals(action)
        ) {
            WidgetData.refreshAll(context);
        }
    }
}
