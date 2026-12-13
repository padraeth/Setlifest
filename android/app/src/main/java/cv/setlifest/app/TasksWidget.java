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
 * «کارهای روزانه» widget: an aurora (شفق) background with only the
 * words «کارهای روزانه» centred — nothing else. Tapping it opens
 * its settings (WidgetConfigActivity) to choose which week and
 * which month the daily tasks belong to; after choosing, that
 * period's tasks show automatically on the aurora, tickable in
 * place (a tick flips the snapshot at once and queues the change
 * for the web app). Tapping the title re-opens the settings.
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
    public void onDeleted(Context context, int[] widgetIds) {
        android.content.SharedPreferences.Editor editor =
            WidgetData.prefs(context).edit();
        for (int id : widgetIds) {
            editor.remove(WidgetData.tasksPeriodKey(id));
        }
        editor.apply();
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
            // Flip the snapshot (every period copy of the task) so the
            // widget reacts instantly…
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
            // …and queue the real change for the web app.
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
        // total may exceed the stored items (capped); keep the ratio
        // honest by only adjusting done within the stored list.
        period.put("done", done);
    }

    static void updateOne(
        Context context,
        AppWidgetManager manager,
        int widgetId
    ) {
        JSONObject data = WidgetData.read(context);
        String periodKey = WidgetData.configValue(
            context,
            WidgetData.tasksPeriodKey(widgetId),
            null
        );
        JSONObject period = null;
        if (periodKey != null) {
            JSONObject periods = data.optJSONObject("taskPeriods");
            if (periods != null) {
                period = periods.optJSONObject(periodKey);
            }
            if (period == null) {
                // Chosen, but the app has not pushed that period yet:
                // show the configured state with its label, not the
                // resting title-only state.
                period = new JSONObject();
                try {
                    period.put("label", periodLabel(context, periodKey));
                    period.put("done", 0);
                    period.put("total", 0);
                    period.put("items", new JSONArray());
                } catch (JSONException ignored) {
                    // empty period still renders
                }
            }
        }
        int[] size = WidgetData.widgetSize(manager, widgetId, 170, 170);

        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_tasks
        );
        views.setImageViewBitmap(
            R.id.widget_tasks_image,
            WidgetArt.tasks(context, data, period, size[0], size[1])
        );

        PendingIntent config = WidgetData.openConfigIntent(
            context,
            "tasks",
            widgetId,
            3000 + widgetId
        );
        // Resting state: the whole widget opens the settings.
        // Configured: the title strip re-opens them, rows tick tasks.
        views.setOnClickPendingIntent(R.id.widget_tasks_root, config);
        views.setOnClickPendingIntent(R.id.widget_tasks_header, config);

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
                    3100 + widgetId * 10 + i,
                    toggle,
                    PendingIntent.FLAG_UPDATE_CURRENT |
                    PendingIntent.FLAG_IMMUTABLE
                )
            );
        }
        manager.updateAppWidget(widgetId, views);
    }

    /** «آذر · هفته سوم» from a period key, before data arrives. */
    private static String periodLabel(Context context, String periodKey) {
        boolean isEn = WidgetData.isEn(WidgetData.read(context));
        String[] monthsFa = {
            "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
            "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"
        };
        String[] monthsEn = {
            "Farvardin", "Ordibehesht", "Khordad", "Tir", "Mordad",
            "Shahrivar", "Mehr", "Aban", "Azar", "Dey", "Bahman", "Esfand"
        };
        String[] weeksFa = {
            "هفته اول", "هفته دوم", "هفته سوم", "هفته چهارم"
        };
        String[] weeksEn = {"Week 1", "Week 2", "Week 3", "Week 4"};
        try {
            if (periodKey.startsWith("w")) {
                String[] parts = periodKey.substring(1).split("-");
                int month = Integer.parseInt(parts[0]);
                int week = Integer.parseInt(parts[1]);
                return (isEn ? monthsEn[month - 1] : monthsFa[month - 1]) +
                    " · " +
                    (isEn ? weeksEn[week - 1] : weeksFa[week - 1]);
            }
            if (periodKey.startsWith("m")) {
                int month = Integer.parseInt(periodKey.substring(1));
                return isEn ? monthsEn[month - 1] : monthsFa[month - 1];
            }
        } catch (Exception ignored) {
            // fall through to the plain title
        }
        return isEn ? "Daily Tasks" : "کارهای روزانه";
    }
}
