package cv.setlifest.app;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Shown when the 1×1 shortcut widget is placed (or reconfigured):
 * pick which section the widget opens. Section ids match
 * navigateToSection in the web app.
 */
public class ShortcutConfigActivity extends Activity {

    // {section id, Persian label, English label}
    private static final String[][] SECTIONS = {
        { "home", "خانه", "Home" },
        { "trade", "ترید", "Trade" },
        { "trade-journal", "ژورنال ترید", "Trade Journal" },
        { "trade-time", "زمان ترید", "Trade Time" },
        { "trade-news", "خبر ترید", "Trade News" },
        { "habits", "عادات", "Habits" },
        { "good-habits", "عادت‌های خوب", "Good Habits" },
        { "bad-habits", "عادت‌های بد", "Bad Habits" },
        { "roadmap", "نقشه راه", "Roadmap" },
        { "time", "زمان", "Time" },
        { "pomodoro", "پومودورو", "Pomodoro" },
        { "alarm", "آلارم بیداری", "Wake Alarm" },
        { "calendar", "تقویم", "Calendar" },
        { "calculator", "ماشین حساب", "Calculator" },
        { "tasks", "کارها", "Tasks" },
        { "goals", "هدف‌ها", "Goals" },
        { "library", "کتابخانه", "Library" },
        { "courses", "دوره‌ها", "Courses" },
        { "challenges", "چلنج", "Challenges" },
        { "books", "کتاب‌ها", "Books" },
        { "movies", "فیلم و سریال", "Movies & Series" },
        { "shopping", "لیست خرید", "Shopping List" },
        { "moments", "بهترین لحظات", "Best Moments" },
        { "trips", "سفرها", "Trips" },
        { "finance", "مدیریت مالی", "Finance" },
        { "settings", "تنظیمات", "Settings" },
    };

    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setResult(RESULT_CANCELED);
        Bundle extras = getIntent().getExtras();
        if (extras != null) {
            widgetId = extras.getInt(
                AppWidgetManager.EXTRA_APPWIDGET_ID,
                AppWidgetManager.INVALID_APPWIDGET_ID
            );
        }
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }

        boolean isEn = WidgetData.isEn(WidgetData.read(this));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#06080D"));
        int pad = dp(20);
        root.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText(
            isEn
                ? "Which section should this shortcut open?"
                : "این میانبر کدام بخش را باز کند؟"
        );
        title.setTextColor(Color.WHITE);
        title.setTextSize(17);
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, dp(8), 0, dp(16));
        root.addView(title);

        for (String[] section : SECTIONS) {
            Button button = new Button(this);
            button.setText(isEn ? section[2] : section[1]);
            button.setTextColor(Color.WHITE);
            button.setTextSize(15);
            button.setAllCaps(false);
            // The section's own bold blue icon beside its name, the
            // same one the placed widget will show.
            android.graphics.drawable.Drawable icon = getDrawable(
                ShortcutWidget.iconForSection(section[0])
            );
            if (icon != null) {
                int size = dp(26);
                icon.setBounds(0, 0, size, size);
                button.setCompoundDrawables(icon, null, null, null);
                button.setCompoundDrawablePadding(dp(10));
            }
            button.setBackgroundColor(Color.parseColor("#11151F"));
            LinearLayout.LayoutParams params =
                new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                );
            params.bottomMargin = dp(8);
            button.setLayoutParams(params);
            button.setOnClickListener(view ->
                choose(section[0], isEn ? section[2] : section[1])
            );
            root.addView(button);
        }

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#06080D"));
        scroll.addView(root);
        setContentView(scroll);
    }

    private void choose(String section, String label) {
        WidgetData.prefs(this)
            .edit()
            .putString(ShortcutWidget.sectionKey(widgetId), section)
            .putString(ShortcutWidget.labelKey(widgetId), label)
            .apply();
        ShortcutWidget.updateOne(
            this,
            AppWidgetManager.getInstance(this),
            widgetId
        );
        Intent result = new Intent();
        result.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        setResult(RESULT_OK, result);
        finish();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
