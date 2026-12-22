package cv.setlifest.app;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Configuration/settings screen for two widgets:
 *  - trade: choose exactly one type — «زمان» (sessions) or «خبر»
 *    (economic calendar); never both in one widget. Shown when
 *    the widget is placed (APPWIDGET_CONFIGURE) or reconfigured;
 *    tapping the placed trade widget does nothing. Always
 *    Persian, like the trade widgets themselves.
 *  - calendar: show/hide the Jalali date, the Gregorian date and
 *    the centre clock, persisted per widget and applied at once.
 *    Shown on placement/reconfigure and whenever the placed
 *    calendar widget is tapped.
 * (The Daily Tasks widget has no settings — it follows the week
 * selected in the app automatically.)
 */
public class WidgetConfigActivity extends Activity {

    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private String kind = "trade";
    private LinearLayout root;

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
        kind = resolveKind();

        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#0A0618"));
        int pad = dp(20);
        root.setPadding(pad, pad, pad, pad);
        if ("calendar".equals(kind)) {
            buildCalendar();
        } else {
            buildTrade(root);
        }

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#0A0618"));
        scroll.addView(root);
        setContentView(scroll);
    }

    private Typeface font(boolean bold) {
        return WidgetArt.typeface(this, bold);
    }

    private TextView title(String text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextColor(Color.WHITE);
        view.setTextSize(19);
        view.setTypeface(font(true));
        view.setGravity(Gravity.CENTER);
        view.setPadding(0, dp(10), 0, dp(6));
        return view;
    }

    private TextView subtitle(String text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextColor(Color.parseColor("#B8AED6"));
        view.setTextSize(13.5f);
        view.setTypeface(font(false));
        view.setGravity(Gravity.CENTER);
        view.setPadding(dp(8), 0, dp(8), dp(18));
        return view;
    }

    private GradientDrawable rounded(String fill, String stroke, int radius) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setShape(GradientDrawable.RECTANGLE);
        drawable.setCornerRadius(dp(radius));
        drawable.setColor(Color.parseColor(fill));
        if (stroke != null) {
            drawable.setStroke(dp(1), Color.parseColor(stroke));
        }
        return drawable;
    }

    /** One big choice card: bold name + a quiet description. */
    private Button choiceCard(String name, String description, boolean selected) {
        Button button = new Button(this);
        button.setText(name + "\n" + description);
        button.setTextColor(Color.WHITE);
        button.setTextSize(16);
        button.setTypeface(font(true));
        button.setAllCaps(false);
        button.setGravity(Gravity.CENTER);
        button.setBackground(
            selected
                ? rounded("#2A1B4D", "#8B5CF6", 22)
                : rounded("#150E2A", "#3B2A63", 22)
        );
        button.setPadding(dp(16), dp(20), dp(16), dp(20));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.bottomMargin = dp(12);
        button.setLayoutParams(params);
        return button;
    }

    private void buildTrade(LinearLayout root) {
        root.addView(title("ویجت ترید"));
        root.addView(subtitle("این ویجت کدام باشد؟ هر ویجت فقط یکی است."));
        String current = WidgetData.configValue(
            this,
            WidgetData.tradeTypeKey(widgetId),
            "sessions"
        );
        Button time = choiceCard(
            "زمان",
            "سشن‌های من، ساعت سشن‌ها و شمارش معکوس",
            !"news".equals(current)
        );
        time.setOnClickListener(view -> chooseTrade("sessions"));
        root.addView(time);
        Button news = choiceCard(
            "خبر",
            "تقویم اقتصادی و خبر مهم بعدی",
            "news".equals(current)
        );
        news.setOnClickListener(view -> chooseTrade("news"));
        root.addView(news);
    }

    /**
     * Which widget is being configured: the "kind" extra when the
     * calendar widget's tap opened us, otherwise (the system's
     * APPWIDGET_CONFIGURE intent carries no kind) the provider
     * class registered for this widget id.
     */
    private String resolveKind() {
        String extra = getIntent().getStringExtra("kind");
        if ("calendar".equals(extra) || "trade".equals(extra)) {
            return extra;
        }
        try {
            android.appwidget.AppWidgetProviderInfo info =
                AppWidgetManager.getInstance(this)
                    .getAppWidgetInfo(widgetId);
            if (
                info != null &&
                info.provider != null &&
                CalendarWidget.class.getName().equals(
                    info.provider.getClassName()
                )
            ) {
                return "calendar";
            }
        } catch (Exception ignored) {
            // fall through to the trade default
        }
        return "trade";
    }

    private void buildCalendar() {
        root.removeAllViews();
        boolean isEn = WidgetData.isEn(WidgetData.read(this));
        boolean jalali = WidgetData.configFlag(
            this,
            WidgetData.calendarJalaliKey(widgetId),
            true
        );
        boolean gregorian = WidgetData.configFlag(
            this,
            WidgetData.calendarGregorianKey(widgetId),
            true
        );
        boolean clock = WidgetData.configFlag(
            this,
            WidgetData.calendarClockKey(widgetId),
            true
        );
        root.addView(title(isEn ? "Calendar widget" : "ویجت تقویم"));
        root.addView(
            subtitle(
                isEn
                    ? "Tap to show or hide. At least one stays on."
                    : "برای نمایش یا پنهان کردن بزنید. دست‌کم یکی روشن می‌ماند."
            )
        );
        root.addView(
            calendarToggle(
                isEn ? "Jalali date" : "تاریخ شمسی",
                jalali,
                isEn,
                WidgetData.calendarJalaliKey(widgetId)
            )
        );
        root.addView(
            calendarToggle(
                isEn ? "Gregorian date" : "تاریخ میلادی",
                gregorian,
                isEn,
                WidgetData.calendarGregorianKey(widgetId)
            )
        );
        root.addView(
            calendarToggle(
                isEn ? "Clock" : "ساعت",
                clock,
                isEn,
                WidgetData.calendarClockKey(widgetId)
            )
        );
        Button done = choiceCard(
            isEn ? "Done" : "تمام",
            isEn ? "Back to the home screen" : "بازگشت به صفحهٔ اصلی",
            true
        );
        done.setOnClickListener(view -> finishCalendar());
        root.addView(done);
    }

    private Button calendarToggle(
        String name,
        boolean shown,
        boolean isEn,
        String key
    ) {
        Button button = choiceCard(
            name,
            shown
                ? (isEn ? "Shown" : "نمایش داده می‌شود")
                : (isEn ? "Hidden" : "پنهان است"),
            shown
        );
        button.setOnClickListener(view -> toggleCalendar(key, shown));
        return button;
    }

    private void toggleCalendar(String key, boolean shown) {
        boolean jalali = WidgetData.configFlag(
            this,
            WidgetData.calendarJalaliKey(widgetId),
            true
        );
        boolean gregorian = WidgetData.configFlag(
            this,
            WidgetData.calendarGregorianKey(widgetId),
            true
        );
        boolean clock = WidgetData.configFlag(
            this,
            WidgetData.calendarClockKey(widgetId),
            true
        );
        int visible = (jalali ? 1 : 0) +
            (gregorian ? 1 : 0) +
            (clock ? 1 : 0);
        // Never leave a completely blank widget.
        if (shown && visible <= 1) return;
        WidgetData.prefs(this).edit().putBoolean(key, !shown).apply();
        CalendarWidget.updateOne(
            this,
            AppWidgetManager.getInstance(this),
            widgetId
        );
        WidgetData.scheduleMinuteRefresh(this);
        buildCalendar();
    }

    private void finishCalendar() {
        CalendarWidget.updateOne(
            this,
            AppWidgetManager.getInstance(this),
            widgetId
        );
        WidgetData.scheduleMinuteRefresh(this);
        Intent result = new Intent();
        result.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        setResult(RESULT_OK, result);
        finish();
    }

    private void chooseTrade(String type) {
        WidgetData.prefs(this)
            .edit()
            .putString(WidgetData.tradeTypeKey(widgetId), type)
            .apply();
        TradeWidget.updateOne(
            this,
            AppWidgetManager.getInstance(this),
            widgetId
        );
        WidgetData.scheduleMinuteRefresh(this);
        Intent result = new Intent();
        result.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        setResult(RESULT_OK, result);
        finish();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
