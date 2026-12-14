package cv.setlifest.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

import org.json.JSONObject;

/**
 * Trade widget — exactly ONE type per widget, chosen in its
 * edit/settings (WidgetConfigActivity, also the ✎ button):
 *  - «زمان» (sessions): «سشن‌های من» session rows with colours,
 *    Tehran time ranges, live countdowns and a progress bar per
 *    session that fills as its time passes. On the weekend it shows the
 *    market-closed state with the countdown to Monday's open —
 *    countdowns are never negative.
 *  - «خبر» (news): the تقویم اقتصادی card with the next important
 *    event, its countdown, forecast/previous and the following
 *    events, like ترید > خبر.
 * The design is drawn as a bitmap (WidgetArt); taps open the
 * matching trade section.
 */
public class TradeWidget extends AppWidgetProvider {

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
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (WidgetData.isRefreshBroadcast(intent)) {
            WidgetData.refreshAll(context);
        }
    }

    @Override
    public void onDeleted(Context context, int[] widgetIds) {
        android.content.SharedPreferences.Editor editor =
            WidgetData.prefs(context).edit();
        for (int id : widgetIds) {
            editor.remove(WidgetData.tradeTypeKey(id));
        }
        editor.apply();
    }

    static void updateOne(
        Context context,
        AppWidgetManager manager,
        int widgetId
    ) {
        JSONObject data = WidgetData.read(context);
        String type = WidgetData.configValue(
            context,
            WidgetData.tradeTypeKey(widgetId),
            "sessions"
        );
        boolean news = "news".equals(type);
        int[] size = WidgetData.widgetSize(manager, widgetId, 360, 300);

        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_trade
        );
        views.setImageViewBitmap(
            R.id.widget_trade_image,
            news
                ? WidgetArt.tradeNews(context, data, size[0], size[1])
                : WidgetArt.tradeTime(context, data, size[0], size[1])
        );
        views.setOnClickPendingIntent(
            R.id.widget_trade_root,
            WidgetData.openSectionIntent(
                context,
                news ? "trade-news" : "trade-time",
                2000 + widgetId
            )
        );
        views.setOnClickPendingIntent(
            R.id.widget_trade_edit,
            WidgetData.openConfigIntent(
                context,
                "trade",
                widgetId,
                2100 + widgetId
            )
        );
        manager.updateAppWidget(widgetId, views);
    }
}
