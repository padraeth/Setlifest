package cv.setlifest.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/**
 * «تقویم» (calendar/clock) widget, 5×2 for the top of the home
 * screen: big clock in the centre, Jalali date on the right,
 * Gregorian date on the left, on the violet→teal aurora card
 * (WidgetArt.calendar). It needs no snapshot data — time and
 * dates are computed natively in the device's own timezone,
 * exactly matching the phone clock, and the shared per-minute
 * exact-alarm refresh keeps it current and rolls both dates over
 * at midnight. Tapping opens the app at the calendar section
 * (ابزار → تقویم).
 */
public class CalendarWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(
        Context context,
        AppWidgetManager manager,
        int[] widgetIds
    ) {
        WidgetData.scheduleMinuteRefresh(context);
        for (int id : widgetIds) updateOne(context, manager, id);
    }

    @Override
    public void onEnabled(Context context) {
        // First placement: start the minute chain right away.
        WidgetData.scheduleMinuteRefresh(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (WidgetData.isRefreshBroadcast(intent)) {
            WidgetData.refreshAll(context);
        }
    }

    static void updateOne(
        Context context,
        AppWidgetManager manager,
        int widgetId
    ) {
        int[] size = WidgetData.widgetSize(manager, widgetId, 400, 130);

        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_calendar
        );
        views.setImageViewBitmap(
            R.id.widget_calendar_image,
            WidgetArt.calendar(context, size[0], size[1])
        );
        views.setOnClickPendingIntent(
            R.id.widget_calendar_root,
            WidgetData.openSectionIntent(context, "calendar", 3600 + widgetId)
        );
        manager.updateAppWidget(widgetId, views);
    }
}
