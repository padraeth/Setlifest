package cv.setlifest.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * «Daily Tasks» widget: an aurora (شفق) background. Empty state is
 * only the two centred lines "Daily" / "Tasks". The widget has NO
 * configuration of its own: it automatically follows the week
 * selected in the app's Daily Tasks section (the app pushes that
 * selection into the snapshot as "selectedTaskPeriod" whenever it
 * changes) and shows that week's tasks, tickable in place (a tick
 * flips the snapshot at once and queues the change for the web
 * app). Tapping the widget opens the app directly at that selected
 * week's Daily Tasks section.
 */
public class TasksWidget extends AppWidgetProvider {

    static final String ACTION_TOGGLE = "cv.setlifest.app.WIDGET_TOGGLE_TASK";

    private static final int[] ROW_IDS = {
        R.id.widget_tasks_row_1,
        R.id.widget_tasks_row_2,
        R.id.widget_tasks_row_3,
        R.id.widget_tasks_row_4,
        R.id.widget_tasks_row_5,
        R.id.widget_tasks_row_6,
        R.id.widget_tasks_row_7,
    };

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
            return;
        }
        if (!ACTION_TOGGLE.equals(intent.getAction())) return;
        String goalId = intent.getStringExtra("goalId");
        String subId = intent.getStringExtra("subId");
        if (goalId == null) return;
        try {
            JSONObject data = WidgetData.read(context);
            JSONObject periods = data.optJSONObject("taskPeriods");
            if (periods != null) {
                JSONArray keys = periods.names();
                if (keys != null) {
                    for (int k = 0; k < keys.length(); k++) {
                        JSONObject period = periods.optJSONObject(
                            keys.optString(k)
                        );
                        if (period != null) {
                            flipInPeriod(period, goalId, subId);
                        }
                    }
                }
            }
            JSONObject tasks = data.optJSONObject("tasks");
            if (tasks != null) flipInPeriod(tasks, goalId, subId);
            WidgetData.write(context, data);
            JSONObject action = new JSONObject();
            action.put("type", "toggleTask");
            action.put("goalId", goalId);
            if (subId != null) action.put("subId", subId);
            WidgetData.queueAction(context, action);
        } catch (JSONException ignored) {
            // keep the widget alive on bad data
        }
        WidgetData.refreshAll(context);
    }

    private void flipInPeriod(
        JSONObject period,
        String goalId,
        String subId
    ) throws JSONException {
        JSONArray items = period.optJSONArray("items");
        if (items == null) return;
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            boolean sameGoal = goalId.equals(item.optString("goalId"));
            boolean sameSub = (subId == null
                ? item.optString("subId").isEmpty()
                : subId.equals(item.optString("subId")));
            if (sameGoal && sameSub) {
                item.put("done", !item.optBoolean("done"));
            }
        }
        int done = 0;
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item != null && item.optBoolean("done")) done++;
        }
        period.put("done", done);
    }

    /**
     * The period the app currently has selected in Daily Tasks:
     * "w<month>-<week>" when a week is chosen, else "daily". The app
     * rewrites it on every selection change, so the widget follows
     * automatically — there is nothing to configure on the widget.
     */
    static JSONObject selectedPeriod(JSONObject data) {
        String key = data.optString("selectedTaskPeriod", "");
        JSONObject periods = data.optJSONObject("taskPeriods");
        if (!key.isEmpty() && periods != null) {
            JSONObject period = periods.optJSONObject(key);
            if (period != null) return period;
        }
        // Older snapshot (before selectedTaskPeriod existed): the
        // top-level "tasks" already mirrors the selected week.
        JSONObject tasks = data.optJSONObject("tasks");
        if (tasks != null) {
            try {
                JSONObject period = new JSONObject(tasks.toString());
                period.put("label", tasks.optString("weekLabel"));
                return period;
            } catch (JSONException ignored) {
                return tasks;
            }
        }
        return null;
    }

    static void updateOne(
        Context context,
        AppWidgetManager manager,
        int widgetId
    ) {
        JSONObject data = WidgetData.read(context);
        JSONObject period = selectedPeriod(data);
        int[] size = WidgetData.widgetSize(manager, widgetId, 170, 170);

        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_tasks
        );
        views.setImageViewBitmap(
            R.id.widget_tasks_image,
            WidgetArt.tasks(context, data, period, size[0], size[1])
        );

        // The whole widget (and its header strip) deep-links into the
        // app at the selected week's Daily Tasks section.
        PendingIntent open = WidgetData.openSectionIntent(
            context,
            "tasks",
            3200 + widgetId
        );
        views.setOnClickPendingIntent(R.id.widget_tasks_root, open);
        views.setOnClickPendingIntent(R.id.widget_tasks_header, open);

        JSONArray items = period == null
            ? null
            : period.optJSONArray("items");
        int rows = items == null
            ? 0
            : WidgetArt.tasksRowCount(size[1], items.length());
        for (int i = 0; i < ROW_IDS.length; i++) {
            if (i >= rows) {
                views.setViewVisibility(ROW_IDS[i], View.GONE);
                continue;
            }
            JSONObject item = items.optJSONObject(i);
            if (item == null) {
                views.setViewVisibility(ROW_IDS[i], View.GONE);
                continue;
            }
            views.setViewVisibility(ROW_IDS[i], View.VISIBLE);
            Intent toggle = new Intent(context, TasksWidget.class);
            toggle.setAction(ACTION_TOGGLE);
            toggle.putExtra("goalId", item.optString("goalId"));
            String subId = item.optString("subId");
            if (!subId.isEmpty()) toggle.putExtra("subId", subId);
            toggle.setData(
                android.net.Uri.parse(
                    "setlifest://task/" +
                        item.optString("goalId") +
                        "/" +
                        subId
                )
            );
            views.setOnClickPendingIntent(
                ROW_IDS[i],
                PendingIntent.getBroadcast(
                    context,
                    3300 + widgetId * 10 + i,
                    toggle,
                    PendingIntent.FLAG_UPDATE_CURRENT |
                    PendingIntent.FLAG_IMMUTABLE
                )
            );
        }
        manager.updateAppWidget(widgetId, views);
    }
}
