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

import java.time.LocalDate;

/**
 * «عادت‌های خوب» (good habits) widget, drawn exactly like the
 * reference design: dark charcoal card, Jalali week range,
 * Saturday leftmost → Friday rightmost, one row per good habit
 * with its emoji and full name, and 7 day circles (done = filled
 * in the habit colour with a white check, consecutive done days
 * joined by a line). There is no fixed habit count: every good
 * habit in the snapshot is drawn and the rows shrink to fit the
 * placed height. Tapping a day circle ticks/unticks that day in
 * place (the snapshot flips at once and the change is queued for
 * the web app, like the Daily Tasks widget); tapping anywhere
 * else opens the app at عادت‌های خوب. The layout carries tap
 * cells for the first 20 rows; beyond that the widget still
 * draws every habit and taps open the app.
 */
public class HabitsWidget extends AppWidgetProvider {

    static final String ACTION_TOGGLE = "cv.setlifest.app.WIDGET_TOGGLE_HABIT";

    private static final int[] ROW_IDS = {
        R.id.widget_habits_row_1,
        R.id.widget_habits_row_2,
        R.id.widget_habits_row_3,
        R.id.widget_habits_row_4,
        R.id.widget_habits_row_5,
        R.id.widget_habits_row_6,
        R.id.widget_habits_row_7,
        R.id.widget_habits_row_8,
        R.id.widget_habits_row_9,
        R.id.widget_habits_row_10,
        R.id.widget_habits_row_11,
        R.id.widget_habits_row_12,
        R.id.widget_habits_row_13,
        R.id.widget_habits_row_14,
        R.id.widget_habits_row_15,
        R.id.widget_habits_row_16,
        R.id.widget_habits_row_17,
        R.id.widget_habits_row_18,
        R.id.widget_habits_row_19,
        R.id.widget_habits_row_20,
    };

    private static final int[] NAME_IDS = {
        R.id.widget_habits_name_1,
        R.id.widget_habits_name_2,
        R.id.widget_habits_name_3,
        R.id.widget_habits_name_4,
        R.id.widget_habits_name_5,
        R.id.widget_habits_name_6,
        R.id.widget_habits_name_7,
        R.id.widget_habits_name_8,
        R.id.widget_habits_name_9,
        R.id.widget_habits_name_10,
        R.id.widget_habits_name_11,
        R.id.widget_habits_name_12,
        R.id.widget_habits_name_13,
        R.id.widget_habits_name_14,
        R.id.widget_habits_name_15,
        R.id.widget_habits_name_16,
        R.id.widget_habits_name_17,
        R.id.widget_habits_name_18,
        R.id.widget_habits_name_19,
        R.id.widget_habits_name_20,
    };

    private static final int[][] CELL_IDS = {
        { R.id.widget_habits_cell_1_1, R.id.widget_habits_cell_1_2, R.id.widget_habits_cell_1_3, R.id.widget_habits_cell_1_4, R.id.widget_habits_cell_1_5, R.id.widget_habits_cell_1_6, R.id.widget_habits_cell_1_7 },
        { R.id.widget_habits_cell_2_1, R.id.widget_habits_cell_2_2, R.id.widget_habits_cell_2_3, R.id.widget_habits_cell_2_4, R.id.widget_habits_cell_2_5, R.id.widget_habits_cell_2_6, R.id.widget_habits_cell_2_7 },
        { R.id.widget_habits_cell_3_1, R.id.widget_habits_cell_3_2, R.id.widget_habits_cell_3_3, R.id.widget_habits_cell_3_4, R.id.widget_habits_cell_3_5, R.id.widget_habits_cell_3_6, R.id.widget_habits_cell_3_7 },
        { R.id.widget_habits_cell_4_1, R.id.widget_habits_cell_4_2, R.id.widget_habits_cell_4_3, R.id.widget_habits_cell_4_4, R.id.widget_habits_cell_4_5, R.id.widget_habits_cell_4_6, R.id.widget_habits_cell_4_7 },
        { R.id.widget_habits_cell_5_1, R.id.widget_habits_cell_5_2, R.id.widget_habits_cell_5_3, R.id.widget_habits_cell_5_4, R.id.widget_habits_cell_5_5, R.id.widget_habits_cell_5_6, R.id.widget_habits_cell_5_7 },
        { R.id.widget_habits_cell_6_1, R.id.widget_habits_cell_6_2, R.id.widget_habits_cell_6_3, R.id.widget_habits_cell_6_4, R.id.widget_habits_cell_6_5, R.id.widget_habits_cell_6_6, R.id.widget_habits_cell_6_7 },
        { R.id.widget_habits_cell_7_1, R.id.widget_habits_cell_7_2, R.id.widget_habits_cell_7_3, R.id.widget_habits_cell_7_4, R.id.widget_habits_cell_7_5, R.id.widget_habits_cell_7_6, R.id.widget_habits_cell_7_7 },
        { R.id.widget_habits_cell_8_1, R.id.widget_habits_cell_8_2, R.id.widget_habits_cell_8_3, R.id.widget_habits_cell_8_4, R.id.widget_habits_cell_8_5, R.id.widget_habits_cell_8_6, R.id.widget_habits_cell_8_7 },
        { R.id.widget_habits_cell_9_1, R.id.widget_habits_cell_9_2, R.id.widget_habits_cell_9_3, R.id.widget_habits_cell_9_4, R.id.widget_habits_cell_9_5, R.id.widget_habits_cell_9_6, R.id.widget_habits_cell_9_7 },
        { R.id.widget_habits_cell_10_1, R.id.widget_habits_cell_10_2, R.id.widget_habits_cell_10_3, R.id.widget_habits_cell_10_4, R.id.widget_habits_cell_10_5, R.id.widget_habits_cell_10_6, R.id.widget_habits_cell_10_7 },
        { R.id.widget_habits_cell_11_1, R.id.widget_habits_cell_11_2, R.id.widget_habits_cell_11_3, R.id.widget_habits_cell_11_4, R.id.widget_habits_cell_11_5, R.id.widget_habits_cell_11_6, R.id.widget_habits_cell_11_7 },
        { R.id.widget_habits_cell_12_1, R.id.widget_habits_cell_12_2, R.id.widget_habits_cell_12_3, R.id.widget_habits_cell_12_4, R.id.widget_habits_cell_12_5, R.id.widget_habits_cell_12_6, R.id.widget_habits_cell_12_7 },
        { R.id.widget_habits_cell_13_1, R.id.widget_habits_cell_13_2, R.id.widget_habits_cell_13_3, R.id.widget_habits_cell_13_4, R.id.widget_habits_cell_13_5, R.id.widget_habits_cell_13_6, R.id.widget_habits_cell_13_7 },
        { R.id.widget_habits_cell_14_1, R.id.widget_habits_cell_14_2, R.id.widget_habits_cell_14_3, R.id.widget_habits_cell_14_4, R.id.widget_habits_cell_14_5, R.id.widget_habits_cell_14_6, R.id.widget_habits_cell_14_7 },
        { R.id.widget_habits_cell_15_1, R.id.widget_habits_cell_15_2, R.id.widget_habits_cell_15_3, R.id.widget_habits_cell_15_4, R.id.widget_habits_cell_15_5, R.id.widget_habits_cell_15_6, R.id.widget_habits_cell_15_7 },
        { R.id.widget_habits_cell_16_1, R.id.widget_habits_cell_16_2, R.id.widget_habits_cell_16_3, R.id.widget_habits_cell_16_4, R.id.widget_habits_cell_16_5, R.id.widget_habits_cell_16_6, R.id.widget_habits_cell_16_7 },
        { R.id.widget_habits_cell_17_1, R.id.widget_habits_cell_17_2, R.id.widget_habits_cell_17_3, R.id.widget_habits_cell_17_4, R.id.widget_habits_cell_17_5, R.id.widget_habits_cell_17_6, R.id.widget_habits_cell_17_7 },
        { R.id.widget_habits_cell_18_1, R.id.widget_habits_cell_18_2, R.id.widget_habits_cell_18_3, R.id.widget_habits_cell_18_4, R.id.widget_habits_cell_18_5, R.id.widget_habits_cell_18_6, R.id.widget_habits_cell_18_7 },
        { R.id.widget_habits_cell_19_1, R.id.widget_habits_cell_19_2, R.id.widget_habits_cell_19_3, R.id.widget_habits_cell_19_4, R.id.widget_habits_cell_19_5, R.id.widget_habits_cell_19_6, R.id.widget_habits_cell_19_7 },
        { R.id.widget_habits_cell_20_1, R.id.widget_habits_cell_20_2, R.id.widget_habits_cell_20_3, R.id.widget_habits_cell_20_4, R.id.widget_habits_cell_20_5, R.id.widget_habits_cell_20_6, R.id.widget_habits_cell_20_7 },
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
    }

    static void updateOne(
        Context context,
        AppWidgetManager manager,
        int widgetId
    ) {
        JSONObject data = WidgetData.read(context);
        int[] size = WidgetData.widgetSize(manager, widgetId, 360, 250);

        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_habits
        );
        views.setImageViewBitmap(
            R.id.widget_habits_image,
            WidgetArt.habits(context, data, size[0], size[1])
        );

        // Anywhere that is not a day circle opens عادت‌های خوب.
        PendingIntent open = WidgetData.openSectionIntent(
            context,
            "good-habits",
            3400 + widgetId
        );
        views.setOnClickPendingIntent(R.id.widget_habits_root, open);
        views.setOnClickPendingIntent(R.id.widget_habits_header, open);

        JSONObject habits = data.optJSONObject("habits");
        JSONArray items = habits == null
            ? null
            : habits.optJSONArray("items");
        int count = items == null ? 0 : items.length();
        LocalDate[] days = WidgetArt.habitsWeekDates();

        for (int row = 0; row < ROW_IDS.length; row++) {
            if (row >= count || count > ROW_IDS.length) {
                // Beyond the tap grid the bitmap still draws every
                // habit; taps fall through to opening the app.
                views.setViewVisibility(ROW_IDS[row], View.GONE);
                continue;
            }
            JSONObject item = items.optJSONObject(row);
            if (item == null) {
                views.setViewVisibility(ROW_IDS[row], View.GONE);
                continue;
            }
            views.setViewVisibility(ROW_IDS[row], View.VISIBLE);
            views.setOnClickPendingIntent(NAME_IDS[row], open);
            String habitId = item.optString("id");
            for (int col = 0; col < 7; col++) {
                String dateKey = WidgetArt.habitsDateKey(days[col]);
                Intent toggle = new Intent(context, HabitsWidget.class);
                toggle.setAction(ACTION_TOGGLE);
                toggle.putExtra("habitId", habitId);
                toggle.putExtra("dateKey", dateKey);
                toggle.setData(
                    android.net.Uri.parse(
                        "setlifest://habit/" + habitId + "/" + dateKey
                    )
                );
                views.setOnClickPendingIntent(
                    CELL_IDS[row][col],
                    PendingIntent.getBroadcast(
                        context,
                        4000 + widgetId * 160 + row * 7 + col,
                        toggle,
                        PendingIntent.FLAG_UPDATE_CURRENT |
                        PendingIntent.FLAG_IMMUTABLE
                    )
                );
            }
        }
        manager.updateAppWidget(widgetId, views);
    }
}
