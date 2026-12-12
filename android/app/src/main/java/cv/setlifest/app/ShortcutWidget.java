package cv.setlifest.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

/**
 * 1×1 shortcut widget: the app icon with the chosen section's name;
 * a tap opens that section directly. The section is picked in
 * ShortcutConfigActivity when the widget is placed (and can be
 * changed later by long-pressing the widget -> reconfigure).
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
        views.setTextViewText(R.id.widget_shortcut_label, label);
        views.setOnClickPendingIntent(
            R.id.widget_shortcut_root,
            WidgetData.openSectionIntent(context, section, 1000 + widgetId)
        );
        manager.updateAppWidget(widgetId, views);
    }
}
