package cv.setlifest.app;

import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Row factory for the scrollable grouped good-habits widget.
 * Rows: per in-app group (عادی → صبح → شب, only groups that have
 * habits) a coloured group header row, then one row per habit.
 * Each row is a WidgetArt bitmap; the transparent tap cells over
 * it carry fill-in intents (day circle = tick that day, name =
 * open the app), merged into the provider's template intent.
 */
public class HabitsWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        int widthDp = intent.getIntExtra("widthDp", 250);
        return new HabitsFactory(getApplicationContext(), widthDp);
    }

    private static final class Row {
        String category; // group header when habit == null
        JSONObject habit;
        boolean firstGroup; // no white divider above the first group
    }

    private static final class HabitsFactory implements RemoteViewsFactory {
        private final Context context;
        private final int widthDp;
        private final List<Row> rows = new ArrayList<>();
        // Row bitmap cache (v1.3.5): a tap only redraws the one
        // row whose logs changed; every other visible row reuses
        // its bitmap, so ticking feels instant with no flicker.
        private final Map<String, Bitmap> bitmapCache = new HashMap<>();

        HabitsFactory(Context context, int widthDp) {
            this.context = context;
            this.widthDp = Math.max(200, widthDp);
        }

        @Override
        public void onCreate() {
            load();
        }

        @Override
        public void onDataSetChanged() {
            load();
        }

        @Override
        public void onDestroy() {
            rows.clear();
            bitmapCache.clear();
        }

        private Bitmap cached(String key, java.util.function.Supplier<Bitmap> draw) {
            Bitmap hit = bitmapCache.get(key);
            if (hit != null) return hit;
            if (bitmapCache.size() > 90) bitmapCache.clear();
            Bitmap made = draw.get();
            bitmapCache.put(key, made);
            return made;
        }

        private void load() {
            rows.clear();
            JSONObject data = WidgetData.read(context);
            JSONObject habits = data.optJSONObject("habits");
            JSONArray items = habits == null
                ? null
                : habits.optJSONArray("items");
            if (items == null) return;
            String[] order = { "normal", "morning", "night" };
            for (String category : order) {
                List<JSONObject> group = new ArrayList<>();
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    String cat = item.optString("category", "normal");
                    if (!"morning".equals(cat) && !"night".equals(cat)) {
                        cat = "normal";
                    }
                    if (category.equals(cat)) group.add(item);
                }
                if (group.isEmpty()) continue;
                Row header = new Row();
                header.category = category;
                header.firstGroup = rows.isEmpty();
                rows.add(header);
                for (JSONObject item : group) {
                    Row row = new Row();
                    row.category = category;
                    row.habit = item;
                    rows.add(row);
                }
            }
        }

        @Override
        public int getCount() {
            return rows.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews views = new RemoteViews(
                context.getPackageName(),
                R.layout.widget_habits_item
            );
            if (position < 0 || position >= rows.size()) return views;
            Row row = rows.get(position);
            int[] cellIds = {
                R.id.widget_habits_row_cell_1,
                R.id.widget_habits_row_cell_2,
                R.id.widget_habits_row_cell_3,
                R.id.widget_habits_row_cell_4,
                R.id.widget_habits_row_cell_5,
                R.id.widget_habits_row_cell_6,
                R.id.widget_habits_row_cell_7,
            };
            if (row.habit == null) {
                views.setImageViewBitmap(
                    R.id.widget_habits_row_image,
                    cached(
                        "group:" + row.category + ":" + row.firstGroup +
                            ":" + widthDp,
                        () -> WidgetArt.habitsGroupRow(
                            context,
                            row.category,
                            widthDp,
                            row.firstGroup
                        )
                    )
                );
                Intent open = new Intent();
                open.putExtra("open", true);
                views.setOnClickFillInIntent(
                    R.id.widget_habits_row_name,
                    open
                );
                for (int cellId : cellIds) {
                    views.setOnClickFillInIntent(cellId, open);
                }
                return views;
            }
            JSONObject logs = row.habit.optJSONObject("logs");
            views.setImageViewBitmap(
                R.id.widget_habits_row_image,
                cached(
                    "habit:" + row.habit.optString("id") + ":" +
                        row.category + ":" + widthDp + ":" +
                        WidgetArt.habitsDateKey(
                            WidgetArt.habitsWeekDates()[0]
                        ) + ":" + (logs == null ? "" : logs.toString()),
                    () -> WidgetArt.habitsRow(context, row.habit, widthDp)
                )
            );
            Intent open = new Intent();
            open.putExtra("open", true);
            views.setOnClickFillInIntent(R.id.widget_habits_row_name, open);
            String habitId = row.habit.optString("id");
            LocalDate[] days = WidgetArt.habitsWeekDates();
            for (int col = 0; col < 7; col++) {
                Intent toggle = new Intent();
                toggle.putExtra("habitId", habitId);
                toggle.putExtra(
                    "dateKey",
                    WidgetArt.habitsDateKey(days[col])
                );
                views.setOnClickFillInIntent(cellIds[col], toggle);
            }
            return views;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            if (position < 0 || position >= rows.size()) return position;
            Row row = rows.get(position);
            String key = row.habit == null
                ? "group:" + row.category
                : "habit:" + row.habit.optString("id");
            return key.hashCode();
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}
