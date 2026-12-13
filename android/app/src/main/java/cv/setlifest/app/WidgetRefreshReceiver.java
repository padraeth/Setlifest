package cv.setlifest.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Minute tick for the home-screen widgets: redraws every placed
 * widget (live countdowns/clocks) and schedules the next tick.
 * See WidgetData.scheduleMinuteRefresh.
 */
public class WidgetRefreshReceiver extends BroadcastReceiver {

    static final String ACTION_REFRESH = "cv.setlifest.app.WIDGET_REFRESH";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent != null && ACTION_REFRESH.equals(intent.getAction())) {
            WidgetData.refreshAll(context);
        }
    }
}
