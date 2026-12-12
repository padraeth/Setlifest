package cv.setlifest.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

/**
 * 1×1 shortcut widget: the chosen section's own icon (bold blue,
 * the same Lucide icon the app uses for that section — calculator
 * shows the calculator, calendar the calendar, …) with the
 * section's name; a tap opens that section directly. The section is
 * picked in ShortcutConfigActivity when the widget is placed (and
 * can be changed later by long-pressing the widget -> reconfigure).
 */
public class ShortcutWidget extends AppWidgetProvider {

    static String sectionKey(int widgetId) {
        return "shortcut_section_" + widgetId;
    }

    static String labelKey(int widgetId) {
        return "shortcut_label_" + widgetId;
    }

    @Override
    public void onUpdate(
        Context context,
        AppWidgetManager manager,
        int[] widgetIds
    ) {
        for (int id : widgetIds) updateOne(context, manager, id);
    }

    @Override
    public void onDeleted(Context context, int[] widgetIds) {
        android.content.SharedPreferences.Editor editor =
            WidgetData.prefs(context).edit();
        for (int id : widgetIds) {
            editor.remove(sectionKey(id)).remove(labelKey(id));
        }
        editor.apply();
    }

    static void updateOne(
        Context context,
        AppWidgetManager manager,
        int widgetId
    ) {
        String section = WidgetData.prefs(context)
            .getString(sectionKey(widgetId), "home");
        String label = WidgetData.prefs(context)
            .getString(labelKey(widgetId), "Setlifest");
        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_shortcut
        );
        views.setImageViewResource(
            R.id.widget_shortcut_icon,
            iconForSection(section)
        );
        views.setTextViewText(R.id.widget_shortcut_label, label);
        views.setOnClickPendingIntent(
            R.id.widget_shortcut_root,
            WidgetData.openSectionIntent(context, section, 1000 + widgetId)
        );
        manager.updateAppWidget(widgetId, views);
    }

    /** Bold blue section icon (res/drawable/widget_section_*.xml). */
    static int iconForSection(String section) {
        if (section == null) return R.drawable.widget_section_home;
        switch (section) {
            case "trade":
                return R.drawable.widget_section_trade;
            case "trade-journal":
                return R.drawable.widget_section_trade_journal;
            case "trade-time":
                return R.drawable.widget_section_trade_time;
            case "trade-news":
                return R.drawable.widget_section_trade_news;
            case "habits":
                return R.drawable.widget_section_habits;
            case "good-habits":
                return R.drawable.widget_section_good_habits;
            case "bad-habits":
                return R.drawable.widget_section_bad_habits;
            case "roadmap":
                return R.drawable.widget_section_roadmap;
            case "time":
                return R.drawable.widget_section_time;
            case "pomodoro":
                return R.drawable.widget_section_pomodoro;
            case "alarm":
                return R.drawable.widget_section_alarm;
            case "calendar":
                return R.drawable.widget_section_calendar;
            case "calculator":
                return R.drawable.widget_section_calculator;
            case "tasks":
                return R.drawable.widget_section_tasks;
            case "goals":
                return R.drawable.widget_section_goals;
            case "library":
                return R.drawable.widget_section_library;
            case "courses":
                return R.drawable.widget_section_courses;
            case "challenges":
                return R.drawable.widget_section_challenges;
            case "books":
                return R.drawable.widget_section_books;
            case "movies":
                return R.drawable.widget_section_movies;
            case "shopping":
                return R.drawable.widget_section_shopping;
            case "moments":
                return R.drawable.widget_section_moments;
            case "trips":
                return R.drawable.widget_section_trips;
            case "finance":
                return R.drawable.widget_section_finance;
            case "settings":
                return R.drawable.widget_section_settings;
            case "home":
            default:
                return R.drawable.widget_section_home;
        }
    }
}
