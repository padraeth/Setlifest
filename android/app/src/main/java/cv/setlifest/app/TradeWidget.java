package cv.setlifest.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;

/**
 * 5×3 trade widget: the four forex sessions (Sydney, Tokyo, London,
 * New York) with open/closed state and the countdown to the next
 * open/close, computed natively from each market's own timezone so it
 * stays right with DST and while the app is closed; below, the next
 * important economic-news events the web app pushed (Forex Factory).
 * Times are shown in Tehran time, like the ترید > زمان box.
 */
public class TradeWidget extends AppWidgetProvider {

    private static final class Session {
        final String fa;
        final String en;
        final ZoneId zone;
        final LocalTime open;
        final LocalTime close;

        Session(String fa, String en, String zone, int openH, int closeH) {
            this.fa = fa;
            this.en = en;
            this.zone = ZoneId.of(zone);
            this.open = LocalTime.of(openH, 0);
            this.close = LocalTime.of(closeH, 0);
        }
    }

    private static final Session[] SESSIONS = {
        new Session("سیدنی", "Sydney", "Australia/Sydney", 7, 16),
        new Session("توکیو", "Tokyo", "Asia/Tokyo", 9, 18),
        new Session("لندن", "London", "Europe/London", 8, 17),
        new Session("نیویورک", "New York", "America/New_York", 8, 17),
    };

    private static final int[] ROW_IDS = {
        R.id.widget_trade_session_1,
        R.id.widget_trade_session_2,
        R.id.widget_trade_session_3,
        R.id.widget_trade_session_4,
    };
    private static final int[] NEWS_IDS = {
        R.id.widget_trade_news_1,
        R.id.widget_trade_news_2,
        R.id.widget_trade_news_3,
    };

    private static final ZoneId TEHRAN = ZoneId.of("Asia/Tehran");
    private static final DateTimeFormatter HH_MM =
        DateTimeFormatter.ofPattern("HH:mm");

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (WidgetData.isRefreshBroadcast(intent)) {
            WidgetData.refreshAll(context);
        }
    }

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

    private RemoteViews buildViews(Context context) {
        JSONObject data = WidgetData.read(context);
        boolean isEn = WidgetData.isEn(data);
        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_trade
        );
        views.setTextViewText(
            R.id.widget_trade_title,
            isEn ? "Trade Sessions" : "سشن‌های ترید"
        );
        views.setTextViewText(
            R.id.widget_trade_news_title,
            isEn ? "Next important news" : "خبر مهم بعدی"
        );
        views.setOnClickPendingIntent(
            R.id.widget_trade_root,
            WidgetData.openSectionIntent(context, "trade", 2000)
        );

        Instant now = Instant.now();
        for (int i = 0; i < SESSIONS.length; i++) {
            views.setTextViewText(
                ROW_IDS[i],
                sessionLine(SESSIONS[i], now, isEn)
            );
            views.setTextColor(
                ROW_IDS[i],
                isOpen(SESSIONS[i], now)
                    ? Color.parseColor("#4ADE80")
                    : Color.parseColor("#9CA3AF")
            );
        }

        JSONArray news = data.optJSONArray("news");
        int shown = 0;
        if (news != null) {
            for (int i = 0; i < news.length() && shown < NEWS_IDS.length; i++) {
                JSONObject event = news.optJSONObject(i);
                if (event == null) continue;
                long at = event.optLong("at", 0);
                if (at <= now.toEpochMilli()) continue;
                String time = Instant.ofEpochMilli(at)
                    .atZone(TEHRAN)
                    .format(HH_MM);
                String impact = "High".equals(event.optString("impact"))
                    ? "● "
                    : "○ ";
                String line = impact +
                    WidgetData.digits(time, isEn) +
                    "  " +
                    event.optString("currency") +
                    "  " +
                    event.optString("title") +
                    "  (" +
                    WidgetData.countdown(at - now.toEpochMilli(), isEn) +
                    ")";
                views.setTextViewText(NEWS_IDS[shown], line);
                views.setViewVisibility(
                    NEWS_IDS[shown],
                    android.view.View.VISIBLE
                );
                shown++;
            }
        }
        for (int i = shown; i < NEWS_IDS.length; i++) {
            views.setViewVisibility(NEWS_IDS[i], android.view.View.GONE);
        }
        if (shown == 0) {
            views.setTextViewText(
                NEWS_IDS[0],
                isEn
                    ? "Open the app once to load the calendar."
                    : "برای آمدن تقویم، یک بار برنامه را باز کنید."
            );
            views.setViewVisibility(NEWS_IDS[0], android.view.View.VISIBLE);
        }
        return views;
    }

    private boolean isOpen(Session session, Instant now) {
        ZonedDateTime local = now.atZone(session.zone);
        DayOfWeek day = local.getDayOfWeek();
        if (day == DayOfWeek.SATURDAY || day == DayOfWeek.SUNDAY) {
            return false;
        }
        LocalTime time = local.toLocalTime();
        return !time.isBefore(session.open) && time.isBefore(session.close);
    }

    /** Next instant the session opens (weekdays only). */
    private Instant nextOpen(Session session, Instant now) {
        LocalDate date = now.atZone(session.zone).toLocalDate();
        for (int add = 0; add < 8; add++) {
            LocalDate day = date.plusDays(add);
            DayOfWeek dow = day.getDayOfWeek();
            if (dow == DayOfWeek.SATURDAY || dow == DayOfWeek.SUNDAY) {
                continue;
            }
            Instant candidate = day
                .atTime(session.open)
                .atZone(session.zone)
                .toInstant();
            if (candidate.isAfter(now)) return candidate;
        }
        return now;
    }

    private String sessionLine(Session session, Instant now, boolean isEn) {
        String name = isEn ? session.en : session.fa;
        ZonedDateTime local = now.atZone(session.zone);
        Instant openToday = local
            .toLocalDate()
            .atTime(session.open)
            .atZone(session.zone)
            .toInstant();
        Instant closeToday = local
            .toLocalDate()
            .atTime(session.close)
            .atZone(session.zone)
            .toInstant();
        String range = WidgetData.digits(
            openToday.atZone(TEHRAN).format(HH_MM) +
                "–" +
                closeToday.atZone(TEHRAN).format(HH_MM),
            isEn
        );
        if (isOpen(session, now)) {
            String left = WidgetData.countdown(
                closeToday.toEpochMilli() - now.toEpochMilli(),
                isEn
            );
            return "● " + name + "  " + range + "  ·  " +
                (isEn ? "closes in " : "تا بسته شدن ") + left;
        }
        Instant opens = nextOpen(session, now);
        String wait = WidgetData.countdown(
            opens.toEpochMilli() - now.toEpochMilli(),
            isEn
        );
        return "○ " + name + "  " + range + "  ·  " +
            (isEn ? "opens in " : "تا باز شدن ") + wait;
    }
}
