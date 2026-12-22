package cv.setlifest.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.util.TypedValue;
import android.widget.RemoteViews;

/**
 * «تقویم» (calendar/clock) widget, 5×2 for the top of the home
 * screen: big clock in the centre, Jalali date on the right,
 * Gregorian date on the left, on the violet→teal aurora card
 * (WidgetArt.calendar). It needs no snapshot data — time and
 * dates are computed natively in the device's own timezone.
 * The centre clock is a TextClock in the layout, redrawn by the
 * launcher itself every minute (never lagging); the shared
 * per-minute refresh rolls both dates over at midnight. Tapping
 * opens this widget's own settings (WidgetConfigActivity): show
 * or hide the Jalali date, the Gregorian date and the clock,
 * persisted per widget.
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
    public void onAppWidgetOptionsChanged(
        Context context,
        AppWidgetManager manager,
        int widgetId,
        Bundle newOptions
    ) {
        // Resized: re-render at once so the TextClock size and the
        // date blocks match the new placed size.
        updateOne(context, manager, widgetId);
    }

    @Override
    public void onEnabled(Context context) {
        // First placement: start the minute chain right away.
        WidgetData.scheduleMinuteRefresh(context);
    }

    @Override
    public void onDeleted(Context context, int[] widgetIds) {
        android.content.SharedPreferences.Editor editor =
            WidgetData.prefs(context).edit();
        for (int id : widgetIds) {
            editor
                .remove(WidgetData.calendarJalaliKey(id))
                .remove(WidgetData.calendarGregorianKey(id))
                .remove(WidgetData.calendarClockKey(id));
        }
        editor.apply();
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
        boolean showJalali = WidgetData.configFlag(
            context,
            WidgetData.calendarJalaliKey(widgetId),
            true
        );
        boolean showGregorian = WidgetData.configFlag(
            context,
            WidgetData.calendarGregorianKey(widgetId),
            true
        );
        boolean showClock = WidgetData.configFlag(
            context,
            WidgetData.calendarClockKey(widgetId),
            true
        );
        views.setImageViewBitmap(
            R.id.widget_calendar_image,
            WidgetArt.calendar(
                context,
                size[0],
                size[1],
                showJalali,
                showGregorian,
                showClock
            )
        );
        views.setViewVisibility(
            R.id.widget_calendar_clock,
            showClock
                ? android.view.View.VISIBLE
                : android.view.View.GONE
        );
        // The clock itself is the layout's TextClock: the launcher
        // redraws it every minute on its own, exactly like the
        // status-bar clock, with no need to wake this app (the
        // bitmap clock lagged 4-5 minutes on MIUI despite the
        // alarm-clock chain). We only size it to the placed widget
        // here; the alarm chain now just rolls the bitmap's dates
        // over at midnight and keeps the other widgets live.
        views.setTextViewTextSize(
            R.id.widget_calendar_clock,
            TypedValue.COMPLEX_UNIT_DIP,
            WidgetArt.calendarClockSizeDp(context, size[0], size[1])
        );
        // Tap = this widget's settings, not the app.
        views.setOnClickPendingIntent(
            R.id.widget_calendar_root,
            WidgetData.openConfigIntent(
                context,
                "calendar",
                widgetId,
                3600 + widgetId
            )
        );
        manager.updateAppWidget(widgetId, views);
    }
}
