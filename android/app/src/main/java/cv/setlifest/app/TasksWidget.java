package cv.setlifest.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 2×2 tasks widget: the selected week's daily tasks (today first),
 * tickable in place. A tick flips the widget snapshot at once and
 * queues the change for the web app, which applies it to the real
 * data the next time it opens.
 */
public class TasksWidget extends AppWidgetProvider {

    static final String ACTION_TOGGLE = "cv.setlifest.app.WIDGET_TOGGLE_TASK";
    private static final int MAX_ROWS = 7;

    private static final int[] ROW_IDS = {
        R.id.widget_tasks_row_1,
        R.id.widget_tasks_row_2,
        R.id.widget_tasks_row_3,
        R.id.widget_tasks_row_4,
        R.id.widget_tasks_row_5,
        R.id.widget_tasks_row_6,
        R.id.widget_tasks_row_7,
    };
    private static final int[] BOX_IDS = {
        R.id.widget_tasks_box_1,
        R.id.widget_tasks_box_2,
        R.id.widget_tasks_box_3,
        R.id.widget_tasks_box_4,
        R.id.widget_tasks_box_5,
        R.id.widget_tasks_box_6,
        R.id.widget_tasks_box_7,
    };
    private static final int[] TEXT_IDS = {
        R.id.widget_tasks_text_1,
        R.id.widget_tasks_text_2,
        R.id.widget_tasks_text_3,
        R.id.widget_tasks_text_4,
        R.id.widget_tasks_text_5,
        R.id.widget_tasks_text_6,
        R.id.widget_tasks_text_7,
    };

    @Override
    public void onUpdate(
        Context context,
        AppWidgetManager manager,
        int[] widgetIds
    ) {
        for (int id : widgetIds) {
            manager.updateAppWidget(id, buildViews(context));
        }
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
            // Flip the snapshot so the widget reacts instantly…
            JSONObject data = WidgetData.read(context);
            JSONObject tasks = data.optJSONObject("tasks");
            JSONArray items = tasks == null
                ? null
                : tasks.optJSONArray("items");
            if (items != null) {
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
                if (tasks != null) tasks.put("done", done);
                WidgetData.write(context, data);
            }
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

    private RemoteViews buildViews(Context context) {
        JSONObject data = WidgetData.read(context);
        boolean isEn = WidgetData.isEn(data);
        JSONObject tasks = data.optJSONObject("tasks");
        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_tasks
        );
        views.setTextViewText(
            R.id.widget_tasks_title,
            isEn ? "Daily Tasks" : "کارهای روزانه"
        );
        String weekLabel = tasks == null
            ? ""
            : tasks.optString("weekLabel");
        views.setTextViewText(R.id.widget_tasks_week, weekLabel);
        views.setOnClickPendingIntent(
            R.id.widget_tasks_header,
            WidgetData.openSectionIntent(context, "tasks", 3000)
        );

        JSONArray items = tasks == null ? null : tasks.optJSONArray("items");
        int count = items == null ? 0 : Math.min(items.length(), MAX_ROWS);
        for (int i = 0; i < MAX_ROWS; i++) {
            if (i >= count) {
                views.setViewVisibility(ROW_IDS[i], View.GONE);
                continue;
            }
            JSONObject item = items.optJSONObject(i);
            if (item == null) {
                views.setViewVisibility(ROW_IDS[i], View.GONE);
                continue;
            }
            boolean done = item.optBoolean("done");
            views.setViewVisibility(ROW_IDS[i], View.VISIBLE);
            views.setTextViewText(BOX_IDS[i], done ? "✓" : "");
            views.setTextViewText(TEXT_IDS[i], item.optString("title"));
            views.setTextColor(
                TEXT_IDS[i],
                done
                    ? Color.parseColor("#6B7280")
                    : Color.parseColor("#FFFFFF")
            );
            Intent toggle = new Intent(context, TasksWidget.class);
            toggle.setAction(ACTION_TOGGLE);
            toggle.putExtra("goalId", item.optString("goalId"));
            String subId = item.optString("subId");
            if (!subId.isEmpty()) toggle.putExtra("subId", subId);
            // Distinct data URI so each row keeps its own PendingIntent.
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
                    3100 + i,
                    toggle,
                    PendingIntent.FLAG_UPDATE_CURRENT |
                    PendingIntent.FLAG_IMMUTABLE
                )
            );
        }

        int total = tasks == null ? 0 : tasks.optInt("total");
        int done = tasks == null ? 0 : tasks.optInt("done");
        views.setTextViewText(
            R.id.widget_tasks_empty,
            total == 0
                ? (isEn
                    ? "No tasks for this week yet."
                    : "برای این هفته هنوز کاری ثبت نشده است.")
                : ""
        );
        views.setViewVisibility(
            R.id.widget_tasks_empty,
            total == 0 ? View.VISIBLE : View.GONE
        );
        views.setTextViewText(
            R.id.widget_tasks_progress,
            total == 0
                ? ""
                : WidgetData.digits(done + "/" + total, isEn) +
                    (isEn ? " done" : " انجام شده")
        );
        return views;
    }
}
