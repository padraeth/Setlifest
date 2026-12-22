package cv.setlifest.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.widget.RemoteViews;

import androidx.core.content.ContextCompat;

/**
 * 1×1 shortcut widget: the chosen section's own icon (bold blue,
 * the same Lucide icon the app uses for that section — calendar
 * shows the calendar, …) with the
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
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        // After an app update (or a reboot) the launcher still holds
        // RemoteViews built against the previous APK, whose resource
        // ids may no longer match — that is what leaves "Can't load
        // widget" on the home screen. Push fresh views for every
        // placed widget so they heal themselves without being
        // removed and re-added.
        if (WidgetData.isRefreshBroadcast(intent)) {
            WidgetData.refreshAll(context);
        }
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
        if (!isKnownSection(section)) {
            // A shortcut placed for a section that no longer
            // exists opens home instead of a dead section.
            section = "home";
            label = "Setlifest";
        }
        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_shortcut
        );
        // Render the section's vector icon to a Bitmap here, in our
        // own process, and hand the launcher a bitmap. Passing the
        // vector resource itself (setImageViewResource / android:src)
        // makes RemoteViews inflation fail in many launchers, which
        // is exactly the "Can't load widget" placeholder.
        Bitmap icon = renderIcon(context, iconForSection(section));
        if (icon != null) {
            views.setImageViewBitmap(R.id.widget_shortcut_icon, icon);
        } else {
            views.setImageViewResource(
                R.id.widget_shortcut_icon,
                R.mipmap.ic_launcher
            );
        }
        views.setTextViewText(R.id.widget_shortcut_label, label);
        views.setOnClickPendingIntent(
            R.id.widget_shortcut_root,
            WidgetData.openSectionIntent(context, section, 1000 + widgetId)
        );
        manager.updateAppWidget(widgetId, views);
    }

    /** Draw a vector drawable into a bitmap for RemoteViews. */
    private static Bitmap renderIcon(Context context, int drawableRes) {
        try {
            Drawable drawable = ContextCompat.getDrawable(
                context,
                drawableRes
            );
            if (drawable == null) return null;
            int size = 192;
            Bitmap bitmap = Bitmap.createBitmap(
                size,
                size,
                Bitmap.Config.ARGB_8888
            );
            Canvas canvas = new Canvas(bitmap);
            drawable.setBounds(0, 0, size, size);
            drawable.draw(canvas);
            return bitmap;
        } catch (Exception ignored) {
            return null;
        }
    }

    /** Sections a shortcut may still open. */
    private static boolean isKnownSection(String section) {
        if (section == null) return false;
        switch (section) {
            case "home":
            case "habits":
            case "good-habits":
            case "bad-habits":
            case "roadmap":
            case "time":
            case "pomodoro":
            case "calendar":
            case "tasks":
            case "goals":
            case "library":
            case "courses":
            case "challenges":
            case "books":
            case "movies":
            case "shopping":
            case "moments":
            case "trips":
            case "finance":
            case "settings":
                return true;
            default:
                return false;
        }
    }

    /** Bold blue section icon (res/drawable/widget_section_*.xml). */
    static int iconForSection(String section) {
        if (section == null) return R.drawable.widget_section_home;
        switch (section) {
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
            case "calendar":
                return R.drawable.widget_section_calendar;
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
