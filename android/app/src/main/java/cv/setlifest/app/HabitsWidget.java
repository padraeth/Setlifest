package cv.setlifest.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * «عادت‌های خوب» (good habits) widget, scrollable and grouped
 * (default 5 wide x 3 tall): a fixed header (Jalali week range,
 * Saturday leftmost to Friday rightmost) over a launcher-scrolled
 * list. Habits are grouped exactly like in-app (عادی/صبح/شب) with
 * a minimal group header (white divider line between
 * groups, name in the group's in-app colour) and each habit's
 * real in-app icon in its own colour. Only a few habits fit the first screen; swiping up
 * scrolls the rest in. Tapping a day circle ticks/unticks that
 * day in place (snapshot flips at once, change queued for the web
 * app); tapping a name/header opens عادت‌های خوب.
 */
public class HabitsWidget extends AppWidgetProvider {

    static final String ACTION_TOGGLE = "cv.setlifest.app.WIDGET_TOGGLE_HABIT";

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
        updateOne(context, manager, widgetId);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (WidgetData.isRefreshBroadcast(intent)) {
            WidgetData.refreshAll(context);
            return;
        }
        if (!ACTION_TOGGLE.equals(intent.getAction())) return;
        if (intent.getBooleanExtra("open", false)) {
            Intent open = new Intent(context, MainActivity.class);
            open.setAction(Intent.ACTION_VIEW);
            open.putExtra("section", "good-habits");
            open.setData(Uri.parse("setlifest://section/good-habits"));
            open.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_CLEAR_TOP |
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            );
            context.startActivity(open);
            return;
        }
        String habitId = intent.getStringExtra("habitId");
        String dateKey = intent.getStringExtra("dateKey");
        if (habitId == null || dateKey == null) return;
        try {
            JSONObject data = WidgetData.read(context);
            JSONObject habits = data.optJSONObject("habits");
            JSONArray items = habits == null
                ? null
                : habits.optJSONArray("items");
            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    if (!habitId.equals(item.optString("id"))) continue;
                    JSONObject logs = item.optJSONObject("logs");
                    if (logs == null) {
                        logs = new JSONObject();
                        item.put("logs", logs);
                    }
                    if (logs.optBoolean(dateKey)) {
                        logs.remove(dateKey);
                    } else {
                        logs.put(dateKey, true);
                    }
                }
            }
            WidgetData.write(context, data);
            JSONObject action = new JSONObject();
            action.put("type", "toggleHabitDay");
            action.put("habitId", habitId);
            action.put("dateKey", dateKey);
            WidgetData.queueAction(context, action);
        } catch (JSONException ignored) {
            // keep the widget alive on bad data
        }
        WidgetData.refreshAll(context);
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(
            new android.content.ComponentName(context, HabitsWidget.class)
        );
        manager.notifyAppWidgetViewDataChanged(ids, R.id.widget_habits_list);
    }

    static void updateOne(
        Context context,
        AppWidgetManager manager,
        int widgetId
    ) {
        JSONObject data = WidgetData.read(context);
        int[] size = WidgetData.widgetSize(manager, widgetId, 380, 210);

        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_habits
        );
        views.setImageViewBitmap(
            R.id.widget_habits_header,
            WidgetArt.habitsHeader(context, size[0])
        );
        PendingIntent open = WidgetData.openSectionIntent(
            context,
            "good-habits",
            3400 + widgetId
        );
        views.setOnClickPendingIntent(R.id.widget_habits_header, open);

        JSONObject habits = data.optJSONObject("habits");
        JSONArray items = habits == null
            ? null
            : habits.optJSONArray("items");
        boolean empty = items == null || items.length() == 0;
        views.setViewVisibility(
            R.id.widget_habits_empty,
            empty ? View.VISIBLE : View.GONE
        );
        views.setViewVisibility(
            R.id.widget_habits_list,
            empty ? View.GONE : View.VISIBLE
        );
        if (empty) {
            views.setOnClickPendingIntent(R.id.widget_habits_empty, open);
        }

        Intent service = new Intent(context, HabitsWidgetService.class);
        service.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        service.putExtra("widthDp", size[0]);
        service.setData(
            Uri.parse("setlifest://habits-list/" + widgetId + "/" + size[0])
        );
        views.setRemoteAdapter(R.id.widget_habits_list, service);
        views.setEmptyView(R.id.widget_habits_list, R.id.widget_habits_empty);

        Intent template = new Intent(context, HabitsWidget.class);
        template.setAction(ACTION_TOGGLE);
        template.setData(Uri.parse("setlifest://habit-toggle/" + widgetId));
        views.setPendingIntentTemplate(
            R.id.widget_habits_list,
            PendingIntent.getBroadcast(
                context,
                4100 + widgetId,
                template,
                PendingIntent.FLAG_UPDATE_CURRENT |
                PendingIntent.FLAG_MUTABLE
            )
        );
        manager.updateAppWidget(widgetId, views);
        manager.notifyAppWidgetViewDataChanged(
            widgetId,
            R.id.widget_habits_list
        );
    }
}
