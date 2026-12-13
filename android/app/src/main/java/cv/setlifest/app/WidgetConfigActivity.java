package cv.setlifest.app;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.GridLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Edit/settings screen for the trade, timer and tasks widgets.
 * Shown when the widget is placed (APPWIDGET_CONFIGURE) and again
 * from the widget's edit button / tap:
 *  - trade: choose exactly one type — «زمان» (sessions) or «خبر»
 *    (economic calendar); never both in one widget.
 *  - timer: choose «پومودورو» or «تایمر».
 *  - tasks: choose which week and which month the daily tasks
 *    belong to (or the whole month); after confirming, the widget
 *    automatically shows that period's tasks.
 */
public class WidgetConfigActivity extends Activity {

    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private String kind = "trade";
    private boolean isEn;

    // Tasks picker draft.
    private int draftMonth = 0;
    private int draftWeek = -1; // 1..4, or 0 = whole month
    private final java.util.List<Button> monthButtons =
        new java.util.ArrayList<>();
    private final java.util.List<Button> weekButtons =
        new java.util.ArrayList<>();
    private Button confirmButton;

    private static final String[] MONTHS_FA = {
        "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
        "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"
    };
    private static final String[] MONTHS_EN = {
        "Farvardin", "Ordibehesht", "Khordad", "Tir", "Mordad",
        "Shahrivar", "Mehr", "Aban", "Azar", "Dey", "Bahman", "Esfand"
    };
    private static final String[] WEEKS_FA = {
        "هفته اول", "هفته دوم", "هفته سوم", "هفته چهارم", "همه ماه"
    };
    private static final String[] WEEKS_EN = {
        "Week 1", "Week 2", "Week 3", "Week 4", "Whole month"
    };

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
            String extraKind = extras.getString("kind");
            if (extraKind != null) kind = extraKind;
        }
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }
        // Placed from the launcher picker: no kind extra, so derive it
        // from the widget provider being configured.
        if (extras == null || extras.getString("kind") == null) {
            try {
                String provider = AppWidgetManager.getInstance(this)
                    .getAppWidgetInfo(widgetId)
                    .provider
                    .getClassName();
                if (provider.endsWith("TimerWidget")) kind = "timer";
                else if (provider.endsWith("TasksWidget")) kind = "tasks";
                else kind = "trade";
            } catch (Exception ignored) {
                kind = "trade";
            }
        }

        isEn = WidgetData.isEn(WidgetData.read(this));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#06080D"));
        int pad = dp(20);
        root.setPadding(pad, pad, pad, pad);

        if ("timer".equals(kind)) buildTimer(root);
        else if ("tasks".equals(kind)) buildTasks(root);
        else buildTrade(root);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#06080D"));
        scroll.addView(root);
        setContentView(scroll);
    }

    private String t(String fa, String en) {
        return isEn ? en : fa;
    }

    private TextView title(String text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextColor(Color.WHITE);
        view.setTextSize(18);
        view.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        view.setGravity(Gravity.CENTER);
        view.setPadding(0, dp(10), 0, dp(6));
        return view;
    }

    private TextView subtitle(String text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextColor(Color.parseColor("#9CA3AF"));
        view.setTextSize(13);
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
    private Button choiceCard(String name, String description) {
        Button button = new Button(this);
        button.setText(name + "\n" + description);
        button.setTextColor(Color.WHITE);
        button.setTextSize(16);
        button.setAllCaps(false);
        button.setGravity(Gravity.CENTER);
        button.setBackground(rounded("#11151F", "#26324D", 22));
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
        root.addView(title(t("ویجت ترید", "Trade Widget")));
        root.addView(subtitle(t(
            "این ویجت کدام باشد؟ هر ویجت فقط یکی است.",
            "Which one should this widget be? Each widget is exactly one."
        )));
        Button time = choiceCard(
            t("زمان", "Time"),
            t("سشن‌های من، ساعت سشن‌ها و شمارش معکوس",
                "My sessions, the session clock and countdown")
        );
        time.setOnClickListener(view -> chooseTrade("sessions"));
        root.addView(time);
        Button news = choiceCard(
            t("خبر", "News"),
            t("تقویم اقتصادی و خبر مهم بعدی",
                "Economic calendar and the next important event")
        );
        news.setOnClickListener(view -> chooseTrade("news"));
        root.addView(news);
    }

    private void buildTimer(LinearLayout root) {
        root.addView(title(t("ویجت زمان", "Time Widget")));
        root.addView(subtitle(t(
            "این ویجت کدام باشد؟ هر ویجت فقط یکی است.",
            "Which one should this widget be? Each widget is exactly one."
        )));
        Button pomodoro = choiceCard(
            t("پومودورو", "Pomodoro"),
            t("دایره پومودورو، دورها و شروع/توقف",
                "Pomodoro circle, rounds and play/pause")
        );
        pomodoro.setOnClickListener(view -> chooseTimer("pomodoro"));
        root.addView(pomodoro);
        Button timer = choiceCard(
            t("تایمر", "Timer"),
            t("تایمر عادی و شروع/توقف",
                "Normal timer and play/pause")
        );
        timer.setOnClickListener(view -> chooseTimer("timer"));
        root.addView(timer);
    }

    private void buildTasks(LinearLayout root) {
        root.addView(title(t("کارهای روزانه", "Daily Tasks")));
        root.addView(subtitle(t(
            "کارهای روزانه برای کدام هفته و کدام ماه باشد؟",
            "Which week and month are these daily tasks for?"
        )));

        TextView monthLabel = new TextView(this);
        monthLabel.setText(t("ماه", "Month"));
        monthLabel.setTextColor(Color.parseColor("#60A5FA"));
        monthLabel.setTextSize(13);
        monthLabel.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        monthLabel.setPadding(0, 0, 0, dp(8));
        root.addView(monthLabel);

        GridLayout months = new GridLayout(this);
        months.setColumnCount(3);
        String[] monthNames = isEn ? MONTHS_EN : MONTHS_FA;
        for (int i = 0; i < monthNames.length; i++) {
            final int month = i + 1;
            Button button = pickerButton(monthNames[i]);
            button.setOnClickListener(view -> {
                draftMonth = month;
                refreshPicker();
            });
            monthButtons.add(button);
            GridLayout.LayoutParams params = new GridLayout.LayoutParams();
            params.width = 0;
            params.columnSpec = GridLayout.spec(i % 3, 1f);
            params.setMargins(dp(4), dp(4), dp(4), dp(4));
            button.setLayoutParams(params);
            months.addView(button);
        }
        root.addView(months);

        TextView weekLabel = new TextView(this);
        weekLabel.setText(t("هفته", "Week"));
        weekLabel.setTextColor(Color.parseColor("#60A5FA"));
        weekLabel.setTextSize(13);
        weekLabel.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        weekLabel.setPadding(0, dp(16), 0, dp(8));
        root.addView(weekLabel);

        GridLayout weeks = new GridLayout(this);
        weeks.setColumnCount(3);
        String[] weekNames = isEn ? WEEKS_EN : WEEKS_FA;
        for (int i = 0; i < weekNames.length; i++) {
            final int week = i < 4 ? i + 1 : 0;
            Button button = pickerButton(weekNames[i]);
            button.setOnClickListener(view -> {
                draftWeek = week;
                refreshPicker();
            });
            weekButtons.add(button);
            GridLayout.LayoutParams params = new GridLayout.LayoutParams();
            params.width = 0;
            params.columnSpec = GridLayout.spec(i % 3, 1f);
            params.setMargins(dp(4), dp(4), dp(4), dp(4));
            button.setLayoutParams(params);
            weeks.addView(button);
        }
        root.addView(weeks);

        confirmButton = new Button(this);
        confirmButton.setText(t("تایید", "Confirm"));
        confirmButton.setTextColor(Color.WHITE);
        confirmButton.setTextSize(16);
        confirmButton.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        confirmButton.setAllCaps(false);
        confirmButton.setBackground(rounded("#1D4ED8", "#3B82F6", 18));
        confirmButton.setPadding(0, dp(14), 0, dp(14));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.topMargin = dp(20);
        confirmButton.setLayoutParams(params);
        confirmButton.setOnClickListener(view -> chooseTasks());
        root.addView(confirmButton);

        // Preselect the current period when re-editing.
        String current = WidgetData.configValue(
            this,
            WidgetData.tasksPeriodKey(widgetId),
            null
        );
        if (current != null) {
            try {
                if (current.startsWith("w")) {
                    String[] parts = current.substring(1).split("-");
                    draftMonth = Integer.parseInt(parts[0]);
                    draftWeek = Integer.parseInt(parts[1]);
                } else if (current.startsWith("m")) {
                    draftMonth = Integer.parseInt(current.substring(1));
                    draftWeek = 0;
                }
            } catch (Exception ignored) {
                draftMonth = 0;
                draftWeek = -1;
            }
        }
        refreshPicker();
    }

    private Button pickerButton(String text) {
        Button button = new Button(this);
        button.setText(text);
        button.setTextColor(Color.WHITE);
        button.setTextSize(13.5f);
        button.setAllCaps(false);
        button.setBackground(rounded("#11151F", "#26324D", 14));
        button.setPadding(dp(4), dp(12), dp(4), dp(12));
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        return button;
    }

    private void refreshPicker() {
        for (int i = 0; i < monthButtons.size(); i++) {
            boolean selected = draftMonth == i + 1;
            monthButtons.get(i).setBackground(
                selected
                    ? rounded("#1D4ED8", "#3B82F6", 14)
                    : rounded("#11151F", "#26324D", 14)
            );
        }
        for (int i = 0; i < weekButtons.size(); i++) {
            int week = i < 4 ? i + 1 : 0;
            boolean selected = draftWeek == week;
            weekButtons.get(i).setBackground(
                selected
                    ? rounded("#1D4ED8", "#3B82F6", 14)
                    : rounded("#11151F", "#26324D", 14)
            );
        }
        if (confirmButton != null) {
            boolean ready = draftMonth > 0 && draftWeek >= 0;
            confirmButton.setEnabled(ready);
            confirmButton.setAlpha(ready ? 1f : 0.4f);
        }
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
        finishOk();
    }

    private void chooseTimer(String type) {
        WidgetData.prefs(this)
            .edit()
            .putString(WidgetData.timerTypeKey(widgetId), type)
            .apply();
        TimerWidget.updateOne(
            this,
            AppWidgetManager.getInstance(this),
            widgetId
        );
        finishOk();
    }

    private void chooseTasks() {
        if (draftMonth <= 0 || draftWeek < 0) return;
        String period = draftWeek == 0
            ? "m" + draftMonth
            : "w" + draftMonth + "-" + draftWeek;
        WidgetData.prefs(this)
            .edit()
            .putString(WidgetData.tasksPeriodKey(widgetId), period)
            .apply();
        TasksWidget.updateOne(
            this,
            AppWidgetManager.getInstance(this),
            widgetId
        );
        finishOk();
    }

    private void finishOk() {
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
