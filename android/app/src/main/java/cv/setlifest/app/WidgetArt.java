package cv.setlifest.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

/**
 * Draws the rich home-screen widgets as bitmaps, exactly like their
 * in-app designs (the ترید > زمان session clock with its colours and
 * background, the تقویم اقتصادی news card, the pomodoro progress
 * circle, and the aurora «کارهای روزانه» tasks widget). RemoteViews
 * cannot lay these out with plain views, so each widget is one
 * ImageView bitmap plus a few transparent tap targets on top.
 *
 * All geometry is in dp, scaled by the display density; the bitmap is
 * created at the widget's real size, so nothing stretches.
 */
final class WidgetArt {

    private WidgetArt() {}

    private static final ZoneId TEHRAN = ZoneId.of("Asia/Tehran");
    private static final ZoneId NEW_YORK = ZoneId.of("America/New_York");
    private static final DateTimeFormatter HH_MM =
        DateTimeFormatter.ofPattern("HH:mm");

    // ------------------------------------------------------------ canvas

    private static final class Board {
        final Canvas canvas;
        final float w;
        final float h;
        final float density;
        final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        Board(Context context, int widthDp, int heightDp) {
            density = context.getResources().getDisplayMetrics().density;
            w = Math.max(120, widthDp);
            h = Math.max(80, heightDp);
            float scale = Math.min(density, 1400f / Math.max(w, h));
            Bitmap bitmap = Bitmap.createBitmap(
                Math.round(w * scale),
                Math.round(h * scale),
                Bitmap.Config.ARGB_8888
            );
            canvas = new Canvas(bitmap);
            canvas.scale(scale, scale);
            this.bitmap = bitmap;
        }

        final Bitmap bitmap;

        Paint text(float size, int color, boolean bold) {
            paint.reset();
            paint.setAntiAlias(true);
            paint.setColor(color);
            paint.setTextSize(size);
            paint.setTypeface(
                bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT
            );
            return paint;
        }

        void right(String text, float xRight, float baseline, Paint p) {
            p.setTextAlign(Paint.Align.RIGHT);
            canvas.drawText(text, xRight, baseline, p);
        }

        void left(String text, float x, float baseline, Paint p) {
            p.setTextAlign(Paint.Align.LEFT);
            canvas.drawText(text, x, baseline, p);
        }

        void centre(String text, float cx, float baseline, Paint p) {
            p.setTextAlign(Paint.Align.CENTER);
            canvas.drawText(text, cx, baseline, p);
        }

        float measure(String text, Paint p) {
            return p.measureText(text);
        }

        /** Truncate with an ellipsis so text never leaves its box. */
        String fit(String text, float maxWidth, Paint p) {
            if (text == null) return "";
            if (p.measureText(text) <= maxWidth) return text;
            int count = p.breakText(text, true, maxWidth, null);
            if (count <= 1) return "…";
            return text.substring(0, count - 1).trim() + "…";
        }

        void roundRect(
            float l,
            float t,
            float r,
            float b,
            float radius,
            Paint p
        ) {
            canvas.drawRoundRect(new RectF(l, t, r, b), radius, radius, p);
        }
    }

    private static int alpha(int color, int a) {
        return Color.argb(
            a,
            Color.red(color),
            Color.green(color),
            Color.blue(color)
        );
    }

    /** Dark blue card background with a faint aurora glow, clipped. */
    private static void background(Board board, boolean aurora) {
        float w = board.w;
        float h = board.h;
        Path clip = new Path();
        clip.addRoundRect(
            new RectF(0, 0, w, h),
            26,
            26,
            Path.Direction.CW
        );
        board.canvas.clipPath(clip);

        Paint p = board.paint;
        p.reset();
        p.setAntiAlias(true);
        p.setShader(
            new LinearGradient(
                0,
                0,
                0,
                h,
                Color.parseColor(aurora ? "#0A1220" : "#0D1526"),
                Color.parseColor("#070B14"),
                Shader.TileMode.CLAMP
            )
        );
        board.canvas.drawRect(0, 0, w, h, p);
        p.setShader(null);

        // Northern-lights glows: teal/green up top, blue/violet below.
        glow(board, w * 0.88f, -h * 0.12f, w * 0.75f, "#2DD4BF",
            aurora ? 92 : 46);
        glow(board, w * 0.08f, -h * 0.05f, w * 0.65f, "#4ADE80",
            aurora ? 62 : 26);
        glow(board, w * 0.5f, h * 1.18f, w * 0.85f, "#7C3AED",
            aurora ? 82 : 34);
        glow(board, w * 0.97f, h * 0.92f, w * 0.55f, "#3B82F6",
            aurora ? 72 : 36);

        if (aurora) {
            // Two soft aurora ribbons across the top.
            ribbon(board, h * 0.30f, "#2DD4BF", 34);
            ribbon(board, h * 0.44f, "#4ADE80", 22);
            ribbon(board, h * 0.20f, "#60A5FA", 26);
        }

        // Hairline border.
        p.reset();
        p.setAntiAlias(true);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1f);
        p.setColor(Color.argb(38, 255, 255, 255));
        board.canvas.drawRoundRect(
            new RectF(0.5f, 0.5f, w - 0.5f, h - 0.5f),
            26,
            26,
            p
        );
        p.setStyle(Paint.Style.FILL);
    }

    private static void glow(
        Board board,
        float cx,
        float cy,
        float radius,
        String hex,
        int peakAlpha
    ) {
        int color = Color.parseColor(hex);
        Paint p = board.paint;
        p.reset();
        p.setAntiAlias(true);
        p.setShader(
            new RadialGradient(
                cx,
                cy,
                Math.max(10, radius),
                alpha(color, peakAlpha),
                alpha(color, 0),
                Shader.TileMode.CLAMP
            )
        );
        board.canvas.drawCircle(cx, cy, Math.max(10, radius), p);
        p.setShader(null);
    }

    private static void ribbon(
        Board board,
        float baseY,
        String hex,
        int peakAlpha
    ) {
        float w = board.w;
        float h = board.h;
        Path path = new Path();
        path.moveTo(-w * 0.1f, baseY);
        path.cubicTo(
            w * 0.25f, baseY - h * 0.22f,
            w * 0.55f, baseY + h * 0.16f,
            w * 1.1f, baseY - h * 0.18f
        );
        path.lineTo(w * 1.1f, baseY - h * 0.42f);
        path.cubicTo(
            w * 0.55f, baseY - h * 0.08f,
            w * 0.25f, baseY - h * 0.46f,
            -w * 0.1f, baseY - h * 0.24f
        );
        path.close();
        Paint p = board.paint;
        p.reset();
        p.setAntiAlias(true);
        int color = Color.parseColor(hex);
        p.setShader(
            new LinearGradient(
                0,
                baseY - h * 0.45f,
                0,
                baseY + h * 0.1f,
                alpha(color, 0),
                alpha(color, peakAlpha),
                Shader.TileMode.CLAMP
            )
        );
        board.canvas.drawPath(path, p);
        p.setShader(null);
    }

    /** Small rounded icon chip (teal, like the in-app section chips). */
    private static void chip(Board board, float right, float top, boolean globe) {
        float size = 34;
        float left = right - size;
        Paint p = board.paint;
        p.reset();
        p.setAntiAlias(true);
        p.setColor(alpha(Color.parseColor("#2DD4BF"), 36));
        board.roundRect(left, top, right, top + size, 11, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1f);
        p.setColor(alpha(Color.parseColor("#5EEAD4"), 84));
        board.roundRect(left, top, right, top + size, 11, p);
        p.setStyle(Paint.Style.FILL);

        float cx = left + size / 2;
        float cy = top + size / 2;
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1.8f);
        p.setColor(Color.parseColor("#2DD4BF"));
        if (globe) {
            board.canvas.drawCircle(cx, cy, 8.5f, p);
            board.canvas.drawLine(cx - 8.5f, cy, cx + 8.5f, cy, p);
            board.canvas.drawOval(
                new RectF(cx - 4, cy - 8.5f, cx + 4, cy + 8.5f),
                p
            );
        } else {
            // Calendar.
            board.roundRect(cx - 8.5f, cy - 7.5f, cx + 8.5f, cy + 8.5f, 3, p);
            board.canvas.drawLine(cx - 8.5f, cy - 2.5f, cx + 8.5f, cy - 2.5f, p);
            board.canvas.drawLine(cx - 4.5f, cy - 10.5f, cx - 4.5f, cy - 5.5f, p);
            board.canvas.drawLine(cx + 4.5f, cy - 10.5f, cx + 4.5f, cy - 5.5f, p);
        }
        p.setStyle(Paint.Style.FILL);
    }

    // ------------------------------------------------------------ trade time

    private static final class Session {
        String id;
        String fa;
        String en;
        int color;
        int startMin;
        int endMin;
        int[] weekdays;

        Instant start;
        Instant end;
        Instant target;
        boolean open;
        boolean finished;
    }

    private static List<Session> sessions(JSONObject data) {
        List<Session> out = new ArrayList<>();
        JSONArray stored = data.optJSONArray("tradeSessions");
        if (stored != null && stored.length() > 0) {
            for (int i = 0; i < stored.length(); i++) {
                JSONObject item = stored.optJSONObject(i);
                if (item == null) continue;
                Session s = new Session();
                s.id = item.optString("id");
                s.fa = item.optString("fa", s.id);
                s.en = item.optString("en", s.id);
                s.startMin = item.optInt("startMin", 0);
                s.endMin = item.optInt("endMin", 0);
                try {
                    s.color = Color.parseColor(item.optString("color", "#5FA8A0"));
                } catch (IllegalArgumentException e) {
                    s.color = Color.parseColor("#5FA8A0");
                }
                JSONArray days = item.optJSONArray("weekdays");
                if (days != null) {
                    s.weekdays = new int[days.length()];
                    for (int d = 0; d < days.length(); d++) {
                        s.weekdays[d] = days.optInt(d);
                    }
                } else {
                    s.weekdays = new int[] {1, 2, 3, 4, 5};
                }
                out.add(s);
            }
            if (!out.isEmpty()) return out;
        }
        // Defaults = ترید > زمان sessions (New York anchored windows).
        out.add(session("asia", "آسیا", "Asia", "#5FA8A0", 20 * 60, 24 * 60,
            new int[] {0, 1, 2, 3, 4}));
        out.add(session("london", "لندن", "London", "#7BAE7F", 2 * 60, 5 * 60,
            new int[] {1, 2, 3, 4, 5}));
        out.add(session("newyork", "نیویورک", "New York", "#D97B7B", 7 * 60,
            10 * 60, new int[] {1, 2, 3, 4, 5}));
        out.add(session("london-close", "کلوز لندن", "London Close", "#C2A36B",
            10 * 60, 12 * 60, new int[] {1, 2, 3, 4, 5}));
        return out;
    }

    private static Session session(
        String id,
        String fa,
        String en,
        String color,
        int startMin,
        int endMin,
        int[] weekdays
    ) {
        Session s = new Session();
        s.id = id;
        s.fa = fa;
        s.en = en;
        s.color = Color.parseColor(color);
        s.startMin = startMin;
        s.endMin = endMin;
        s.weekdays = weekdays;
        return s;
    }

    private static boolean contains(int[] values, int value) {
        for (int v : values) if (v == value) return true;
        return false;
    }

    private static Instant zoned(LocalDate date, int minutes, ZoneId zone) {
        return date.atStartOfDay(zone).plusMinutes(minutes).toInstant();
    }

    /**
     * Same occurrence logic as the in-app زمان box: the active window,
     * else today's finished window (darkened), else the next start.
     * The countdown target is always in the future, so it can never
     * show a negative value (the weekend bug).
     */
    private static void resolve(Session s, Instant now) {
        int endMin = s.endMin <= s.startMin ? s.endMin + 1440 : s.endMin;
        LocalDate anchor = now.atZone(NEW_YORK).toLocalDate();
        Instant activeStart = null;
        Instant activeEnd = null;
        Instant nextStart = null;
        Instant nextEnd = null;
        Instant prevStart = null;
        Instant prevEnd = null;
        for (int offset = -3; offset <= 8; offset++) {
            LocalDate date = anchor.plusDays(offset);
            int jsWeekday = date.getDayOfWeek().getValue() % 7;
            if (!contains(s.weekdays, jsWeekday)) continue;
            Instant start = zoned(date, s.startMin, NEW_YORK);
            Instant end = zoned(date, endMin, NEW_YORK);
            if (!start.isAfter(now) && now.isBefore(end)) {
                activeStart = start;
                activeEnd = end;
            } else if (start.isAfter(now)) {
                if (nextStart == null || start.isBefore(nextStart)) {
                    nextStart = start;
                    nextEnd = end;
                }
            } else if (prevEnd == null || end.isAfter(prevEnd)) {
                prevStart = start;
                prevEnd = end;
            }
        }
        s.open = activeStart != null;
        LocalDate todayTehran = now.atZone(TEHRAN).toLocalDate();
        s.finished = !s.open && prevEnd != null && nextStart != null &&
            prevEnd.atZone(TEHRAN).toLocalDate().equals(todayTehran) &&
            !nextStart.atZone(TEHRAN).toLocalDate().equals(todayTehran);
        if (s.open) {
            s.start = activeStart;
            s.end = activeEnd;
            s.target = activeEnd;
        } else if (s.finished) {
            s.start = prevStart;
            s.end = prevEnd;
            s.target = nextStart;
        } else if (nextStart != null) {
            s.start = nextStart;
            s.end = nextEnd;
            s.target = nextStart;
        } else {
            s.start = now;
            s.end = now;
            s.target = now;
        }
    }

    /**
     * Weekend close, same rule as the app: from Saturday 00:00 Tehran
     * (Friday 24:00) until Sunday 17:00 New York the market is closed
     * and reopens early Monday Tehran time. Returns the reopening
     * instant while closed, else null.
     */
    private static Instant marketReopenAt(Instant now) {
        ZonedDateTime ny = now.atZone(NEW_YORK);
        int jsWeekday = ny.getDayOfWeek().getValue() % 7;
        int offsetToSunday = (7 - jsWeekday) % 7;
        Instant reopen = zoned(
            ny.toLocalDate().plusDays(offsetToSunday),
            17 * 60,
            NEW_YORK
        );
        if (!reopen.isAfter(now)) {
            reopen = zoned(
                ny.toLocalDate().plusDays(offsetToSunday + 7),
                17 * 60,
                NEW_YORK
            );
        }
        LocalDate reopenTehran = reopen.atZone(TEHRAN).toLocalDate();
        Instant closeStart = zoned(reopenTehran.minusDays(2), 0, TEHRAN);
        return !now.isBefore(closeStart) && now.isBefore(reopen)
            ? reopen
            : null;
    }

    private static String clockHms(long millis, boolean isEn) {
        long total = Math.max(0, millis / 1000);
        long h = total / 3600;
        long m = (total % 3600) / 60;
        long sec = total % 60;
        return WidgetData.digits(
            String.format(java.util.Locale.US, "%02d:%02d:%02d", h, m, sec),
            isEn
        );
    }

    private static float tehranMinutes(Instant instant) {
        ZonedDateTime t = instant.atZone(TEHRAN);
        return t.getHour() * 60 + t.getMinute() + t.getSecond() / 60f;
    }

    static Bitmap tradeTime(
        Context context,
        JSONObject data,
        int widthDp,
        int heightDp
    ) {
        boolean isEn = WidgetData.isEn(data);
        Board board = new Board(context, widthDp, heightDp);
        background(board, false);
        float w = board.w;
        float h = board.h;
        Instant now = Instant.now();
        List<Session> sessions = sessions(data);
        for (Session s : sessions) resolve(s, now);
        Instant reopen = marketReopenAt(now);

        Session primary = null;
        for (Session s : sessions) {
            if (s.open &&
                (primary == null || s.end.isBefore(primary.end))) {
                primary = s;
            }
        }
        if (primary == null) {
            for (Session s : sessions) {
                if (primary == null || s.target.isBefore(primary.target)) {
                    primary = s;
                }
            }
        }

        // Header: chip + «سشن‌های من» on the right, Tehran clock left
        // (the edit button sits in the top-left corner, so the clock
        // is drawn just right of it).
        chip(board, w - 16, 13, true);
        Paint title = board.text(18, Color.WHITE, true);
        board.right(
            isEn ? "My Sessions" : "سشن‌های من",
            w - 16 - 42,
            13 + 24,
            title
        );
        Paint clockPaint = board.text(11.5f, alpha(Color.WHITE, 140), true);
        board.left(
            WidgetData.digits(
                now.atZone(TEHRAN).format(HH_MM),
                isEn
            ),
            52,
            13 + 22,
            clockPaint
        );

        float contentTop = 56;
        if (reopen != null) {
            Paint closed = board.text(13.5f, Color.WHITE, true);
            board.centre(
                isEn ? "Market is closed" : "بازار بسته است",
                w / 2,
                contentTop + 12,
                closed
            );
            Paint sub = board.text(10.5f, alpha(Color.WHITE, 150), true);
            String reopenClock = WidgetData.digits(
                reopen.atZone(TEHRAN).format(HH_MM),
                isEn
            );
            board.centre(
                isEn
                    ? "Opens Monday · " + reopenClock + " Tehran"
                    : "بازار روز دوشنبه باز می‌شود · " + reopenClock +
                        " به وقت تهران",
                w / 2,
                contentTop + 29,
                sub
            );
            contentTop += 38;
        }

        // Session clock dial on the left.
        float dialR = Math.min(84, Math.max(44, (h - contentTop - 14) / 2));
        float dialCx = 16 + dialR + 6;
        float dialCy = contentTop + (h - contentTop) / 2;
        drawSessionDial(board, sessions, now, reopen, primary, isEn,
            dialCx, dialCy, dialR);

        // Session list on the right.
        float listRight = w - 18;
        float listLeft = dialCx + dialR + 18;
        int count = Math.max(1, sessions.size());
        float rowH = Math.min(46, (h - contentTop - 8) / count);
        float y = contentTop + ((h - contentTop) - rowH * count) / 2;
        for (Session s : sessions) {
            boolean dim = reopen != null || s.finished;
            int nameColor = alpha(Color.WHITE, dim ? 110 : 255);
            Paint dot = board.paint;
            dot.reset();
            dot.setAntiAlias(true);
            dot.setColor(alpha(s.color, dim ? 110 : 255));
            board.canvas.drawCircle(listRight - 5, y + 13, 5, dot);

            Paint name = board.text(16.5f, nameColor, true);
            String label = isEn ? s.en : s.fa;
            board.right(label, listRight - 18, y + 19, name);

            if (s.open && reopen == null) {
                float nameW = board.measure(label, name);
                float badgeRight = listRight - 24 - nameW;
                Paint badgeText = board.text(9, Color.parseColor("#6EE7B7"), true);
                String badge = isEn ? "Open" : "باز است";
                float badgeW = board.measure(badge, badgeText) + 14;
                Paint badgeBg = board.paint;
                badgeBg.reset();
                badgeBg.setAntiAlias(true);
                badgeBg.setColor(alpha(Color.parseColor("#34D399"), 36));
                board.roundRect(
                    badgeRight - badgeW, y + 3, badgeRight, y + 20, 9, badgeBg
                );
                board.centre(badge, badgeRight - badgeW / 2, y + 15.5f, badgeText);
            }

            Paint startPaint = board.text(
                12,
                alpha(Color.WHITE, dim ? 84 : 140),
                true
            );
            String startClock = WidgetData.digits(
                s.start.atZone(TEHRAN).format(HH_MM),
                isEn
            );
            String startText = isEn
                ? "Opens " + startClock
                : "شروع " + startClock;
            board.right(
                board.fit(startText, listRight - listLeft, startPaint),
                listRight - 18,
                y + 38,
                startPaint
            );
            y += rowH;
        }
        return board.bitmap;
    }

    private static void drawSessionDial(
        Board board,
        List<Session> sessions,
        Instant now,
        Instant reopen,
        Session primary,
        boolean isEn,
        float cx,
        float cy,
        float radius
    ) {
        Paint p = board.paint;
        RectF oval = new RectF(cx - radius, cy - radius, cx + radius, cy + radius);

        p.reset();
        p.setAntiAlias(true);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(Math.max(6, radius * 0.11f));
        p.setColor(alpha(Color.WHITE, 18));
        board.canvas.drawCircle(cx, cy, radius, p);

        // 24 hour ticks.
        p.setStrokeWidth(1.4f);
        p.setColor(alpha(Color.WHITE, 72));
        for (int hour = 0; hour < 24; hour++) {
            double angle = (hour / 24.0) * Math.PI * 2 - Math.PI / 2;
            float inner = radius - (hour % 6 == 0 ? 13 : 9);
            board.canvas.drawLine(
                cx + inner * (float) Math.cos(angle),
                cy + inner * (float) Math.sin(angle),
                cx + (radius - 5) * (float) Math.cos(angle),
                cy + (radius - 5) * (float) Math.sin(angle),
                p
            );
        }

        // One coloured arc per session (Tehran hours).
        p.setStrokeWidth(Math.max(6, radius * 0.11f));
        p.setStrokeCap(Paint.Cap.ROUND);
        for (Session s : sessions) {
            float startMin = tehranMinutes(s.start);
            float durationMin = Math.min(
                1439,
                Math.max(10, (s.end.toEpochMilli() - s.start.toEpochMilli()) / 60000f)
            );
            float startAngle = (startMin / 1440f) * 360f - 90f;
            float sweep = Math.max(2f, (durationMin / 1440f) * 360f - 2f);
            int a = reopen != null || s.finished ? 58 : s.open ? 255 : 196;
            p.setColor(alpha(s.color, a));
            board.canvas.drawArc(oval, startAngle, sweep, false, p);
        }
        p.setStrokeCap(Paint.Cap.BUTT);

        // Hand for now.
        double handAngle =
            (tehranMinutes(now) / 1440.0) * Math.PI * 2 - Math.PI / 2;
        float handLen = radius - 15;
        p.setStrokeWidth(2.2f);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setColor(Color.WHITE);
        board.canvas.drawLine(
            cx,
            cy,
            cx + handLen * (float) Math.cos(handAngle),
            cy + handLen * (float) Math.sin(handAngle),
            p
        );
        p.setStyle(Paint.Style.FILL);
        p.setColor(Color.parseColor("#2DD4BF"));
        board.canvas.drawCircle(
            cx + handLen * (float) Math.cos(handAngle),
            cy + handLen * (float) Math.sin(handAngle),
            3.6f,
            p
        );

        // Centre countdown — always to a future instant, never negative.
        String clock;
        String label;
        if (reopen != null) {
            clock = clockHms(
                reopen.toEpochMilli() - now.toEpochMilli(),
                isEn
            );
            label = isEn ? "until market opens" : "تا باز شدن بازار";
        } else if (primary != null) {
            clock = clockHms(
                primary.target.toEpochMilli() - now.toEpochMilli(),
                isEn
            );
            label = primary.open
                ? (isEn
                    ? "until " + primary.en + " closes"
                    : "تا پایان " + primary.fa)
                : (isEn
                    ? "until " + primary.en + " opens"
                    : "تا شروع " + primary.fa);
        } else {
            clock = "";
            label = isEn ? "No sessions selected" : "سشنی انتخاب نشده";
        }
        if (!clock.isEmpty()) {
            Paint clockPaint = board.text(
                Math.max(13, radius * 0.21f),
                Color.parseColor("#2DD4BF"),
                true
            );
            board.centre(clock, cx, cy + radius * 0.08f, clockPaint);
        }
        Paint labelPaint = board.text(
            Math.max(8.5f, radius * 0.115f),
            alpha(Color.WHITE, 150),
            true
        );
        board.centre(
            board.fit(label, radius * 1.7f, labelPaint),
            cx,
            cy + radius * 0.08f + Math.max(13, radius * 0.21f),
            labelPaint
        );
    }

    // ------------------------------------------------------------ trade news

    private static int impactColor(String impact) {
        switch (impact) {
            case "High":
                return Color.parseColor("#F87171");
            case "Medium":
                return Color.parseColor("#FB923C");
            case "Holiday":
                return Color.parseColor("#C084FC");
            default:
                return Color.parseColor("#9CA3AF");
        }
    }

    static Bitmap tradeNews(
        Context context,
        JSONObject data,
        int widthDp,
        int heightDp
    ) {
        boolean isEn = WidgetData.isEn(data);
        Board board = new Board(context, widthDp, heightDp);
        background(board, false);
        float w = board.w;
        float h = board.h;
        long nowMs = System.currentTimeMillis();

        List<JSONObject> upcoming = new ArrayList<>();
        JSONArray news = data.optJSONArray("news");
        if (news != null) {
            for (int i = 0; i < news.length(); i++) {
                JSONObject event = news.optJSONObject(i);
                if (event == null) continue;
                if (event.optLong("at", 0) > nowMs) upcoming.add(event);
            }
        }
        upcoming.sort(
            (a, b) -> Long.compare(a.optLong("at"), b.optLong("at"))
        );
        boolean hasHigh = false;
        for (JSONObject e : upcoming) {
            if ("High".equals(e.optString("impact"))) hasHigh = true;
        }
        List<JSONObject> shown = new ArrayList<>();
        for (JSONObject e : upcoming) {
            if (!hasHigh || "High".equals(e.optString("impact"))) {
                shown.add(e);
            }
        }

        chip(board, w - 16, 13, false);
        Paint title = board.text(18, Color.WHITE, true);
        board.right(
            isEn ? "Economic Calendar" : "تقویم اقتصادی",
            w - 16 - 42,
            13 + 24,
            title
        );
        if (!shown.isEmpty()) {
            Paint pillText = board.text(10, alpha(Color.WHITE, 165), true);
            String pill = hasHigh
                ? (isEn ? "High impact only" : "فقط خبرهای مهم")
                : (isEn ? "All events" : "همه خبرها");
            float pillW = board.measure(pill, pillText) + 20;
            Paint pillBg = board.paint;
            pillBg.reset();
            pillBg.setAntiAlias(true);
            pillBg.setColor(alpha(Color.WHITE, 18));
            board.roundRect(52, 16, 52 + pillW, 16 + 24, 12, pillBg);
            pillBg.setStyle(Paint.Style.STROKE);
            pillBg.setStrokeWidth(1f);
            pillBg.setColor(alpha(Color.WHITE, 34));
            board.roundRect(52, 16, 52 + pillW, 16 + 24, 12, pillBg);
            pillBg.setStyle(Paint.Style.FILL);
            board.centre(pill, 52 + pillW / 2, 16 + 16.5f, pillText);
        }

        if (shown.isEmpty()) {
            Paint empty = board.text(12.5f, alpha(Color.WHITE, 130), true);
            board.centre(
                isEn
                    ? "No upcoming event in this week's calendar."
                    : "خبر پیش‌رویی در تقویم این هفته نیست.",
                w / 2,
                h / 2 + 14,
                empty
            );
            return board.bitmap;
        }

        JSONObject next = shown.get(0);
        long nextAt = next.optLong("at");
        float contentTop = 60;

        // Countdown on the left (never negative: past events are
        // filtered out and the value is clamped at zero).
        Paint countdown = board.text(
            19,
            Color.parseColor("#F87171"),
            true
        );
        board.left(clockHms(nextAt - nowMs, isEn), 18, contentTop + 20, countdown);
        Paint countdownLabel = board.text(10, alpha(Color.WHITE, 130), true);
        board.left(
            isEn ? "until next event" : "تا خبر بعدی",
            18,
            contentTop + 38,
            countdownLabel
        );

        // Impact bar on the right edge.
        Paint bar = board.paint;
        bar.reset();
        bar.setAntiAlias(true);
        bar.setColor(impactColor(next.optString("impact")));
        board.roundRect(w - 14, contentTop, w - 10, contentTop + 52, 2, bar);

        // Title + currency badge + meta.
        float titleLeft = 132;
        float titleRight = w - 24;
        Paint eventTitle = board.text(18.5f, Color.WHITE, true);
        String eventName = next.optString("title");
        String currency = next.optString("currency");
        Paint badgeText = board.text(
            11,
            impactColor(next.optString("impact")),
            true
        );
        float badgeW = board.measure(currency, badgeText) + 16;
        String fitted = board.fit(
            eventName,
            titleRight - titleLeft - badgeW - 10,
            eventTitle
        );
        board.left(fitted, titleLeft, contentTop + 20, eventTitle);
        float badgeLeft = titleLeft + board.measure(fitted, eventTitle) + 8;
        Paint badgeBg = board.paint;
        badgeBg.reset();
        badgeBg.setAntiAlias(true);
        badgeBg.setColor(alpha(impactColor(next.optString("impact")), 42));
        board.roundRect(badgeLeft, contentTop + 3, badgeLeft + badgeW,
            contentTop + 24, 7, badgeBg);
        board.centre(currency, badgeLeft + badgeW / 2, contentTop + 18, badgeText);

        Paint meta = board.text(12, alpha(Color.WHITE, 155), true);
        StringBuilder metaText = new StringBuilder();
        metaText.append(WidgetData.digits(
            Instant.ofEpochMilli(nextAt).atZone(TEHRAN).format(HH_MM),
            isEn
        ));
        String forecast = next.optString("forecast");
        String previous = next.optString("previous");
        if (!forecast.isEmpty()) {
            metaText.append(" · ")
                .append(isEn ? "Forecast " : "پیش‌بینی ")
                .append(forecast);
        }
        if (!previous.isEmpty()) {
            metaText.append(" · ")
                .append(isEn ? "Previous " : "قبلی ")
                .append(previous);
        }
        board.left(
            board.fit(metaText.toString(), titleRight - titleLeft, meta),
            titleLeft,
            contentTop + 42,
            meta
        );

        // Following events of the next event's day, under a day label.
        List<JSONObject> following = new ArrayList<>();
        if (shown.size() > 1) {
            LocalDate followingDay = Instant.ofEpochMilli(
                shown.get(1).optLong("at")
            ).atZone(TEHRAN).toLocalDate();
            for (int i = 1; i < shown.size() && following.size() < 2; i++) {
                LocalDate day = Instant.ofEpochMilli(
                    shown.get(i).optLong("at")
                ).atZone(TEHRAN).toLocalDate();
                if (day.equals(followingDay)) following.add(shown.get(i));
            }
            if (!following.isEmpty()) {
                float y = contentTop + 62;
                if (y + 58 < h) {
                    Paint divider = board.paint;
                    divider.reset();
                    divider.setAntiAlias(true);
                    divider.setColor(alpha(Color.WHITE, 24));
                    board.canvas.drawRect(18, y, w - 18, y + 1, divider);
                    Paint dayPaint = board.text(
                        12.5f,
                        Color.parseColor("#2DD4BF"),
                        true
                    );
                    board.right(
                        dayLabel(followingDay, isEn),
                        w - 18,
                        y + 20,
                        dayPaint
                    );
                    float rowY = y + 42;
                    for (JSONObject event : following) {
                        Paint rowTitle = board.text(
                            13.5f,
                            alpha(Color.WHITE, 222),
                            true
                        );
                        String rowCurrency = event.optString("currency");
                        Paint rowBadgeText = board.text(
                            10.5f,
                            impactColor(event.optString("impact")),
                            true
                        );
                        float rowBadgeW =
                            board.measure(rowCurrency, rowBadgeText) + 14;
                        Paint rowTime = board.text(
                            12,
                            alpha(Color.WHITE, 140),
                            true
                        );
                        String rowClock = WidgetData.digits(
                            Instant.ofEpochMilli(event.optLong("at"))
                                .atZone(TEHRAN)
                                .format(HH_MM),
                            isEn
                        );
                        float rowTimeW = board.measure(rowClock, rowTime);
                        board.right(rowClock, w - 18, rowY, rowTime);
                        float rowBadgeRight = w - 26 - rowTimeW;
                        Paint rowBadgeBg = board.paint;
                        rowBadgeBg.reset();
                        rowBadgeBg.setAntiAlias(true);
                        rowBadgeBg.setColor(
                            alpha(impactColor(event.optString("impact")), 42)
                        );
                        board.roundRect(
                            rowBadgeRight - rowBadgeW,
                            rowY - 15,
                            rowBadgeRight,
                            rowY + 5,
                            6,
                            rowBadgeBg
                        );
                        board.centre(
                            rowCurrency,
                            rowBadgeRight - rowBadgeW / 2,
                            rowY - 1,
                            rowBadgeText
                        );
                        board.left(
                            board.fit(
                                event.optString("title"),
                                rowBadgeRight - rowBadgeW - 26,
                                rowTitle
                            ),
                            18,
                            rowY,
                            rowTitle
                        );
                        rowY += 26;
                    }
                }
            }
        }
        return board.bitmap;
    }

    private static final String[] JALALI_MONTHS_FA = {
        "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
        "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"
    };
    private static final String[] WEEKDAYS_FA = {
        "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"
    };

    private static String dayLabel(LocalDate day, boolean isEn) {
        LocalDate today = Instant.now().atZone(TEHRAN).toLocalDate();
        if (day.equals(today)) return isEn ? "Today" : "امروز";
        if (day.equals(today.plusDays(1))) return isEn ? "Tomorrow" : "فردا";
        int[] jalali = toJalaali(
            day.getYear(),
            day.getMonthValue(),
            day.getDayOfMonth()
        );
        int jsWeekday = day.getDayOfWeek().getValue() % 7;
        String weekday = isEn
            ? day.getDayOfWeek().name().substring(0, 1) +
                day.getDayOfWeek().name().substring(1).toLowerCase()
            : WEEKDAYS_FA[jsWeekday];
        String month = JALALI_MONTHS_FA[jalali[1] - 1];
        return WidgetData.digits(
            weekday + " " + jalali[2] + " " + month,
            isEn
        );
    }

    // Jalaali calendar conversion (the standard breaks algorithm).
    private static final int[] JALALI_BREAKS = {
        -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635,
        2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178
    };

    private static int jmod(int a, int b) {
        return a - (a / b) * b;
    }

    /** {leap, gregorianYear, marchDay} for a Jalali year. */
    private static int[] jalCal(int jy) {
        int gy = jy + 621;
        int leapJ = -14;
        int jp = JALALI_BREAKS[0];
        int jump = 0;
        for (int i = 1; i < JALALI_BREAKS.length; i++) {
            int jm = JALALI_BREAKS[i];
            jump = jm - jp;
            if (jy < jm) break;
            leapJ += (jump / 33) * 8 + jmod(jump, 33) / 4;
            jp = jm;
        }
        int n = jy - jp;
        leapJ += (n / 33) * 8 + (jmod(n, 33) + 3) / 4;
        if (jmod(jump, 33) == 4 && jump - n == 4) leapJ += 1;
        int leapG = gy / 4 - ((gy / 100 + 1) * 3) / 4 - 150;
        int march = 20 + leapJ - leapG;
        if (jump - n < 6) {
            n = n - jump + ((jump + 4) / 33) * 33;
        }
        int leap = jmod(jmod(n + 1, 33) - 1, 4);
        if (leap == -1) leap = 4;
        return new int[] {leap, gy, march};
    }

    private static int g2d(int gy, int gm, int gd) {
        int d = ((gy + (gm - 8) / 6 + 100100) * 1461) / 4 +
            (153 * jmod(gm + 9, 12) + 2) / 5 + gd - 34840408;
        return d - (((gy + 100100 + (gm - 8) / 6) / 100) * 3) / 4 + 752;
    }

    private static int d2gYear(int jdn) {
        int j = 4 * jdn + 139361631;
        j += (((4 * jdn + 183187720) / 146097) * 3) / 4 * 4 - 3908;
        int i = (jmod(j, 1461) / 4) * 5 + 308;
        int gm = jmod(i / 153, 12) + 1;
        return j / 1461 - 100100 + (8 - gm) / 6;
    }

    private static int[] toJalaali(int gy, int gm, int gd) {
        int jdn = g2d(gy, gm, gd);
        int jy = d2gYear(jdn) - 621;
        int[] cal = jalCal(jy);
        int jdn1f = g2d(cal[1], 3, cal[2]);
        int k = jdn - jdn1f;
        if (k >= 0) {
            if (k <= 185) {
                return new int[] {jy, 1 + k / 31, jmod(k, 31) + 1};
            }
            k -= 186;
        } else {
            jy -= 1;
            k += 179;
            if (cal[0] == 1) k += 1;
        }
        return new int[] {jy, 7 + k / 30, jmod(k, 30) + 1};
    }

    // ------------------------------------------------------------ timer

    static long remainingSec(JSONObject side) {
        if (side == null) return 0;
        if (side.optBoolean("running")) {
            long endAt = side.optLong("endAt", 0);
            return Math.max(
                0,
                Math.round((endAt - System.currentTimeMillis()) / 1000.0)
            );
        }
        return Math.max(0, side.optLong("remainingSec", 0));
    }

    static Bitmap timer(
        Context context,
        JSONObject data,
        boolean pomodoro,
        int widthDp,
        int heightDp
    ) {
        boolean isEn = WidgetData.isEn(data);
        Board board = new Board(context, widthDp, heightDp);
        background(board, false);
        float w = board.w;
        float h = board.h;
        JSONObject timer = data.optJSONObject("timer");
        JSONObject side = timer == null
            ? null
            : timer.optJSONObject(pomodoro ? "pomo" : "normal");
        long remaining = remainingSec(side);
        long duration = side == null ? 0 : side.optLong("durationSec", 0);
        boolean running = side != null && side.optBoolean("running");
        boolean finished = side != null && side.optBoolean("finished");
        float fraction = duration > 0
            ? Math.max(0, Math.min(1, (float) remaining / duration))
            : 0;

        String phase = side == null ? "" : side.optString("phase");
        int accent;
        if (finished) {
            accent = Color.parseColor("#22C55E");
        } else if (pomodoro && "break".equals(phase)) {
            accent = Color.parseColor("#2DD4BF");
        } else if (pomodoro && "longBreak".equals(phase)) {
            accent = Color.parseColor("#22C55E");
        } else if (!pomodoro && running && remaining <= 10 && remaining > 0) {
            accent = Color.parseColor("#EF4444");
        } else if (!pomodoro && running && remaining <= 30 && remaining > 0) {
            accent = Color.parseColor("#F59E0B");
        } else {
            accent = Color.parseColor("#3B82F6");
        }

        // Progress circle on the left, words on the right; the real
        // play/pause button overlays the bottom-right corner.
        float radius = Math.min(86, Math.max(40, (h - 30) / 2));
        float cx = 18 + radius;
        float cy = h / 2;
        drawRing(board, cx, cy, radius, fraction, accent);

        Paint clockPaint = board.text(
            Math.max(19, radius * 0.34f),
            finished ? Color.parseColor("#6EE7B7") : Color.WHITE,
            true
        );
        board.centre(
            WidgetData.clock(remaining, isEn),
            cx,
            cy + radius * 0.13f,
            clockPaint
        );

        float textRight = w - 20;
        float textLeft = cx + radius + 18;
        float textCy = h / 2;
        Paint title = board.text(21, Color.WHITE, true);
        board.right(
            pomodoro
                ? (isEn ? "Pomodoro" : "پومودورو")
                : (isEn ? "Timer" : "تایمر"),
            textRight,
            textCy - 26,
            title
        );

        String subtitle;
        if (pomodoro) {
            String phaseLabel = side == null
                ? ""
                : side.optString("phaseLabel");
            int round = side == null ? 1 : side.optInt("round", 1);
            int rounds = side == null ? 4 : side.optInt("rounds", 4);
            subtitle = (phaseLabel.isEmpty()
                ? (isEn ? "Focus" : "تمرکز")
                : phaseLabel) +
                " · " +
                (isEn ? "Round " : "دور ") +
                WidgetData.digits(round + "/" + rounds, isEn);
        } else {
            subtitle = finished
                ? (isEn ? "Finished" : "تمام شد")
                : running
                    ? (isEn ? "Running" : "در حال اجرا")
                    : remaining > 0 && duration > 0 && remaining < duration
                        ? (isEn ? "Paused" : "متوقف")
                        : (isEn ? "Ready" : "آماده");
        }
        if (pomodoro && finished) {
            subtitle = isEn ? "Finished" : "تمام شد";
        } else if (pomodoro && !running && remaining > 0 &&
            duration > 0 && remaining < duration) {
            subtitle += isEn ? " · Paused" : " · متوقف";
        }
        Paint subPaint = board.text(13, alpha(Color.WHITE, 160), true);
        board.right(
            board.fit(subtitle, textRight - textLeft, subPaint),
            textRight,
            textCy + 2,
            subPaint
        );

        // Round dots for pomodoro.
        if (pomodoro) {
            int round = side == null ? 1 : side.optInt("round", 1);
            int rounds = Math.max(1, side == null ? 4 : side.optInt("rounds", 4));
            float dotR = 4;
            float gap = 15;
            float totalW = rounds * gap - (gap - dotR * 2);
            float startX = textRight - totalW + dotR;
            for (int i = 0; i < rounds; i++) {
                Paint dot = board.paint;
                dot.reset();
                dot.setAntiAlias(true);
                dot.setColor(
                    i < round - 1
                        ? accent
                        : i == round - 1
                            ? Color.WHITE
                            : alpha(Color.WHITE, 56)
                );
                board.canvas.drawCircle(
                    startX + i * gap,
                    textCy + 24,
                    dotR,
                    dot
                );
            }
        }
        return board.bitmap;
    }

    /** The in-app timer ring: thin arc, quiet ticks, head dot. */
    private static void drawRing(
        Board board,
        float cx,
        float cy,
        float radius,
        float fraction,
        int accent
    ) {
        Paint p = board.paint;
        p.reset();
        p.setAntiAlias(true);
        p.setColor(Color.parseColor("#0A0D13"));
        board.canvas.drawCircle(cx, cy, radius - 7, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1f);
        p.setColor(alpha(Color.WHITE, 16));
        board.canvas.drawCircle(cx, cy, radius - 7, p);

        p.setStrokeWidth(1.4f);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setColor(alpha(Color.WHITE, 44));
        for (int i = 0; i < 12; i++) {
            double angle = (i * 30 - 90) * Math.PI / 180;
            board.canvas.drawLine(
                cx + (radius - 17) * (float) Math.cos(angle),
                cy + (radius - 17) * (float) Math.sin(angle),
                cx + (radius - 12) * (float) Math.cos(angle),
                cy + (radius - 12) * (float) Math.sin(angle),
                p
            );
        }

        p.setStrokeWidth(Math.max(5, radius * 0.07f));
        p.setColor(alpha(Color.WHITE, 18));
        board.canvas.drawCircle(cx, cy, radius, p);
        if (fraction > 0) {
            p.setColor(accent);
            board.canvas.drawArc(
                new RectF(cx - radius, cy - radius, cx + radius, cy + radius),
                -90,
                fraction * 360f,
                false,
                p
            );
        }
        p.setStyle(Paint.Style.FILL);
        if (fraction > 0.001 && fraction < 0.999) {
            double headAngle = (-90 + (1 - fraction) * 360) * Math.PI / 180;
            float hx = cx + radius * (float) Math.cos(headAngle);
            float hy = cy + radius * (float) Math.sin(headAngle);
            p.setColor(Color.WHITE);
            board.canvas.drawCircle(hx, hy, 4.2f, p);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(2.4f);
            p.setColor(accent);
            board.canvas.drawCircle(hx, hy, 4.2f, p);
            p.setStyle(Paint.Style.FILL);
        }
    }

    // ------------------------------------------------------------ tasks

    /** Header height + row height the overlay tap rows line up with. */
    static final int TASKS_HEADER_DP = 64;
    static final int TASKS_ROW_DP = 36;
    static final int TASKS_MAX_ROWS = 7;

    static int tasksRowCount(int heightDp, int total) {
        int fit = (heightDp - TASKS_HEADER_DP - 30) / TASKS_ROW_DP;
        return Math.max(0, Math.min(TASKS_MAX_ROWS, Math.min(total, fit)));
    }

    /**
     * Aurora background. Unconfigured: only «کارهای روزانه» centred,
     * nothing else. Configured: that period's tasks under the title,
     * with progress at the bottom.
     */
    static Bitmap tasks(
        Context context,
        JSONObject data,
        JSONObject period,
        int widthDp,
        int heightDp
    ) {
        boolean isEn = WidgetData.isEn(data);
        Board board = new Board(context, widthDp, heightDp);
        background(board, true);
        float w = board.w;
        float h = board.h;

        if (period == null) {
            Paint title = board.text(25, Color.WHITE, true);
            // Soft shadow so the words sit on the aurora.
            title.setShadowLayer(12, 0, 2, alpha(Color.BLACK, 170));
            board.centre(
                isEn ? "Daily Tasks" : "کارهای روزانه",
                w / 2,
                h / 2 + 9,
                title
            );
            title.clearShadowLayer();
            return board.bitmap;
        }

        Paint title = board.text(19, Color.WHITE, true);
        title.setShadowLayer(10, 0, 2, alpha(Color.BLACK, 160));
        board.centre(
            isEn ? "Daily Tasks" : "کارهای روزانه",
            w / 2,
            30,
            title
        );
        title.clearShadowLayer();
        Paint label = board.text(12, alpha(Color.parseColor("#99F6E4"), 230), true);
        board.centre(
            board.fit(period.optString("label"), w - 32, label),
            w / 2,
            50,
            label
        );

        JSONArray items = period.optJSONArray("items");
        int total = period.optInt("total");
        int done = period.optInt("done");
        int rows = items == null
            ? 0
            : tasksRowCount(heightDp, items.length());

        if (total == 0) {
            Paint empty = board.text(12.5f, alpha(Color.WHITE, 175), true);
            board.centre(
                isEn
                    ? "No tasks for this period yet."
                    : "برای این دوره هنوز کاری ثبت نشده است.",
                w / 2,
                h / 2 + 18,
                empty
            );
        }

        for (int i = 0; i < rows; i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            boolean itemDone = item.optBoolean("done");
            float rowTop = TASKS_HEADER_DP + i * TASKS_ROW_DP;
            float cy = rowTop + TASKS_ROW_DP / 2f;

            // Checkbox on the right.
            float boxRight = w - 16;
            float boxSize = 20;
            Paint box = board.paint;
            box.reset();
            box.setAntiAlias(true);
            if (itemDone) {
                box.setColor(Color.parseColor("#1D4ED8"));
                board.roundRect(
                    boxRight - boxSize, cy - boxSize / 2,
                    boxRight, cy + boxSize / 2, 6, box
                );
                box.setStyle(Paint.Style.STROKE);
                box.setStrokeWidth(2.4f);
                box.setStrokeCap(Paint.Cap.ROUND);
                box.setColor(Color.WHITE);
                Path check = new Path();
                check.moveTo(boxRight - boxSize + 5, cy);
                check.lineTo(boxRight - boxSize / 2 - 1, cy + 4.5f);
                check.lineTo(boxRight - 4.5f, cy - 5);
                board.canvas.drawPath(check, box);
                box.setStyle(Paint.Style.FILL);
            } else {
                box.setColor(alpha(Color.BLACK, 72));
                board.roundRect(
                    boxRight - boxSize, cy - boxSize / 2,
                    boxRight, cy + boxSize / 2, 6, box
                );
                box.setStyle(Paint.Style.STROKE);
                box.setStrokeWidth(1.4f);
                box.setColor(alpha(Color.WHITE, 150));
                board.roundRect(
                    boxRight - boxSize, cy - boxSize / 2,
                    boxRight, cy + boxSize / 2, 6, box
                );
                box.setStyle(Paint.Style.FILL);
            }

            Paint text = board.text(
                14,
                itemDone ? alpha(Color.WHITE, 120) : Color.WHITE,
                true
            );
            String fitted = board.fit(
                item.optString("title"),
                w - 16 - boxSize - 12 - 14,
                text
            );
            board.right(fitted, boxRight - boxSize - 10, cy + 5, text);
            if (itemDone) {
                float textW = board.measure(fitted, text);
                Paint strike = board.paint;
                strike.reset();
                strike.setAntiAlias(true);
                strike.setStrokeWidth(1.6f);
                strike.setColor(alpha(Color.WHITE, 130));
                board.canvas.drawLine(
                    boxRight - boxSize - 10 - textW,
                    cy,
                    boxRight - boxSize - 10,
                    cy,
                    strike
                );
            }
        }

        if (total > 0) {
            float barY = h - 22;
            Paint progressText = board.text(11, alpha(Color.WHITE, 200), true);
            String progress = WidgetData.digits(done + "/" + total, isEn) +
                (isEn ? " done" : " انجام شده");
            board.right(progress, w - 16, barY - 6, progressText);
            Paint track = board.paint;
            track.reset();
            track.setAntiAlias(true);
            track.setColor(alpha(Color.WHITE, 40));
            board.roundRect(16, barY, w - 16, barY + 6, 3, track);
            if (done > 0) {
                track.setColor(Color.parseColor("#2DD4BF"));
                float fillW = (w - 32) * Math.min(1, (float) done / total);
                board.roundRect(16, barY, 16 + fillW, barY + 6, 3, track);
            }
        }
        return board.bitmap;
    }
}
