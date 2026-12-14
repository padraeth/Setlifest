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
 * in-app designs (the ترید > زمان session clock, the تقویم اقتصادی
 * news card, and the aurora «Daily Tasks» widget). RemoteViews
 * cannot lay these out with plain views, so each widget is one
 * ImageView bitmap plus a few transparent tap targets on top.
 *
 * All text is rendered with the bundled Vazirmatn typeface (the app
 * font, assets/fonts/) — the system default font renders Persian
 * poorly. The trade widgets use a deep-violet scheme (distinctly
 * not light blue) and are ALWAYS Persian, whatever language the app
 * itself is set to.
 *
 * All geometry is in dp, scaled by the display density; the bitmap is
 * created at the widget's real size, so nothing stretches.
 */
final class WidgetArt {

    private WidgetArt() {}

    private static Typeface vazirBold;
    private static Typeface vazirMedium;
    private static Typeface vazirRegular;

    /** Bundled Vazirmatn (assets/fonts), loaded once. */
    static Typeface typeface(Context context, boolean bold) {
        try {
            if (bold) {
                if (vazirBold == null) {
                    vazirBold = Typeface.createFromAsset(
                        context.getAssets(),
                        "fonts/Vazirmatn-Bold.ttf"
                    );
                }
                return vazirBold;
            }
            if (vazirMedium == null) {
                vazirMedium = Typeface.createFromAsset(
                    context.getAssets(),
                    "fonts/Vazirmatn-Medium.ttf"
                );
            }
            return vazirMedium;
        } catch (Exception e) {
            return bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT;
        }
    }

    static Typeface typefaceRegular(Context context) {
        try {
            if (vazirRegular == null) {
                vazirRegular = Typeface.createFromAsset(
                    context.getAssets(),
                    "fonts/Vazirmatn-Regular.ttf"
                );
            }
            return vazirRegular;
        } catch (Exception e) {
            return Typeface.DEFAULT;
        }
    }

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
        final Context context;
        final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        Board(Context context, int widthDp, int heightDp) {
            this.context = context;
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
            paint.setTypeface(typeface(context, bold));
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

    /** A session colour lifted toward white so it reads vividly on
     *  the dark widget (the stored colours are deliberately muted). */
    private static int brighten(int color) {
        float mix = 0.24f;
        return Color.rgb(
            Math.round(Color.red(color) + (255 - Color.red(color)) * mix),
            Math.round(Color.green(color) + (255 - Color.green(color)) * mix),
            Math.round(Color.blue(color) + (255 - Color.blue(color)) * mix)
        );
    }

    /**
     * Card background, clipped to the widget corners.
     * aurora=true  -> northern-lights wash (Daily Tasks widget).
     * violet=true  -> deep-violet trade scheme: dark plum base with
     *                 violet/fuchsia glows and a whisper of emerald.
     *                 Deliberately NOT the old light blue.
     */
    private static void background(Board board, boolean aurora, boolean violet) {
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
                w * 0.35f,
                h,
                Color.parseColor(violet ? "#1B0F38" : "#0A1220"),
                Color.parseColor(violet ? "#0A0618" : "#070B14"),
                Shader.TileMode.CLAMP
            )
        );
        board.canvas.drawRect(0, 0, w, h, p);
        p.setShader(null);

        if (violet) {
            glow(board, w * 0.92f, -h * 0.14f, w * 0.72f, "#8B5CF6", 96);
            glow(board, w * 0.05f, -h * 0.04f, w * 0.58f, "#D946EF", 44);
            glow(board, w * 0.55f, h * 1.2f, w * 0.82f, "#6D28D9", 78);
            glow(board, w * 0.98f, h * 0.95f, w * 0.5f, "#10B981", 30);
            ribbon(board, h * 0.30f, "#8B5CF6", 30);
            ribbon(board, h * 0.44f, "#D946EF", 16);
            ribbon(board, h * 0.20f, "#A78BFA", 22);
        } else {
            // Northern-lights glows: teal/green up top, blue/violet below.
            glow(board, w * 0.88f, -h * 0.12f, w * 0.75f, "#2DD4BF", 92);
            glow(board, w * 0.08f, -h * 0.05f, w * 0.65f, "#4ADE80", 62);
            glow(board, w * 0.5f, h * 1.18f, w * 0.85f, "#7C3AED", 82);
            glow(board, w * 0.97f, h * 0.92f, w * 0.55f, "#3B82F6", 72);
            ribbon(board, h * 0.30f, "#2DD4BF", 34);
            ribbon(board, h * 0.44f, "#4ADE80", 22);
            ribbon(board, h * 0.20f, "#60A5FA", 26);
        }

        // Hairline border.
        p.reset();
        p.setAntiAlias(true);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1f);
        p.setColor(Color.argb(violet ? 52 : 38, 255, 255, 255));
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

    /** Small rounded icon chip in the trade violet. */
    private static void chip(Board board, float right, float top, boolean globe) {
        float size = 34;
        float left = right - size;
        Paint p = board.paint;
        p.reset();
        p.setAntiAlias(true);
        p.setColor(alpha(Color.parseColor("#8B5CF6"), 52));
        board.roundRect(left, top, right, top + size, 11, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1f);
        p.setColor(alpha(Color.parseColor("#A78BFA"), 110));
        board.roundRect(left, top, right, top + size, 11, p);
        p.setStyle(Paint.Style.FILL);

        float cx = left + size / 2;
        float cy = top + size / 2;
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1.8f);
        p.setColor(Color.parseColor("#C4B5FD"));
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

    /** Row countdown "۰۹:۱۸" (HH:MM, no seconds — fits the card). */
    private static String clockHm(long millis, boolean isEn) {
        long total = Math.max(0, millis / 1000);
        long h = total / 3600;
        long m = (total % 3600) / 60;
        return WidgetData.digits(
            String.format(java.util.Locale.US, "%02d:%02d", h, m),
            isEn
        );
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
        // Trade widgets are ALWAYS Persian, even when the app
        // language is English — never read the language setting here.
        boolean isEn = false;
        Board board = new Board(context, widthDp, heightDp);
        background(board, false, true);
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

        // Header: chip + «سشن‌های من» on the right, a Tehran clock
        // pill on the left (clear of the ✎ edit button in the corner).
        // On a short widget (an already-placed 5×3) the header and
        // the market-closed banner compress so the session rows keep
        // a readable height instead of colliding.
        boolean compact = h < 300;
        boolean showBanner = reopen != null && !compact;
        chip(board, w - 16, 13, true);
        Paint title = board.text(19, Color.WHITE, true);
        board.right(
            isEn ? "My Sessions" : "سشن‌های من",
            w - 16 - 44,
            13 + 25,
            title
        );
        String tehranClock = reopen != null && compact
            ? (isEn ? "Market closed" : "بازار بسته است")
            : WidgetData.digits(now.atZone(TEHRAN).format(HH_MM), isEn);
        Paint clockPaint = board.text(12.5f, alpha(Color.WHITE, 215), true);
        float clockW = board.measure(tehranClock, clockPaint) + 22;
        Paint pillBg = board.paint;
        pillBg.reset();
        pillBg.setAntiAlias(true);
        pillBg.setColor(alpha(Color.WHITE, 20));
        board.roundRect(52, 15, 52 + clockW, 15 + 28, 14, pillBg);
        pillBg.setStyle(Paint.Style.STROKE);
        pillBg.setStrokeWidth(1f);
        pillBg.setColor(alpha(Color.WHITE, 40));
        board.roundRect(52, 15, 52 + clockW, 15 + 28, 14, pillBg);
        pillBg.setStyle(Paint.Style.FILL);
        board.centre(tehranClock, 52 + clockW / 2, 15 + 19, clockPaint);

        float contentTop = compact ? 52 : 56;
        if (showBanner) {
            // One slim closed banner; the dial and the session rows
            // below keep their full spacing either way.
            Paint bannerBg = board.paint;
            bannerBg.reset();
            bannerBg.setAntiAlias(true);
            bannerBg.setColor(alpha(Color.WHITE, 18));
            board.roundRect(16, contentTop, w - 16, contentTop + 34, 17, bannerBg);
            bannerBg.setStyle(Paint.Style.STROKE);
            bannerBg.setStrokeWidth(1f);
            bannerBg.setColor(alpha(Color.parseColor("#A78BFA"), 90));
            board.roundRect(16, contentTop, w - 16, contentTop + 34, 17, bannerBg);
            bannerBg.setStyle(Paint.Style.FILL);
            Paint closed = board.text(13, Color.WHITE, true);
            String reopenClock = WidgetData.digits(
                reopen.atZone(TEHRAN).format(HH_MM),
                isEn
            );
            board.centre(
                board.fit(
                    isEn
                        ? "Market closed · opens Monday " + reopenClock +
                            " Tehran"
                        : "بازار بسته است · دوشنبه " + reopenClock +
                            " به وقت تهران باز می‌شود",
                    w - 56,
                    closed
                ),
                w / 2,
                contentTop + 22,
                closed
            );
            contentTop += 44;
        }

        float bodyTop = contentTop;
        float bodyBottom = h - 14;
        float bodyH = Math.max(60, bodyBottom - bodyTop);

        // Session clock dial on the left, as large as the body allows.
        float dialR = Math.min(w * 0.19f, bodyH / 2 - 2);
        dialR = Math.max(40, dialR);
        float dialCx = 16 + dialR;
        float dialCy = bodyTop + bodyH / 2;
        drawSessionDial(board, sessions, now, reopen, primary, isEn,
            dialCx, dialCy, dialR);

        // Session rows on the right, each in its own card: name and
        // coloured dot on the first line; on the second line the
        // live countdown (right, session colour) and the Tehran
        // time range (left, quiet). Row height is derived from the
        // real body height; very short widgets collapse to one line
        // (name + clock), so rows can never overlap or truncate.
        float listRight = w - 16;
        float listLeft = dialCx + dialR + 12;
        int count = Math.max(1, sessions.size());
        float gap = compact ? 6 : 8;
        float rowH = Math.min(64, (bodyH - gap * (count - 1)) / count);
        float totalH = rowH * count + gap * (count - 1);
        float y = bodyTop + (bodyH - totalH) / 2;
        boolean twoLine = rowH >= 38;
        for (Session s : sessions) {
            boolean dim = reopen != null || s.finished;
            int vivid = brighten(s.color);

            Paint card = board.paint;
            card.reset();
            card.setAntiAlias(true);
            card.setColor(alpha(Color.WHITE, dim ? 9 : 16));
            board.roundRect(listLeft, y, listRight, y + rowH, 15, card);
            card.setStyle(Paint.Style.STROKE);
            card.setStrokeWidth(1f);
            card.setColor(alpha(vivid, s.open && reopen == null ? 120 : 36));
            board.roundRect(listLeft, y, listRight, y + rowH, 15, card);
            card.setStyle(Paint.Style.FILL);
            // Session colour spine on the card's right edge.
            card.setColor(alpha(vivid, dim ? 110 : 235));
            board.roundRect(
                listRight - 7, y + 8, listRight - 3.5f, y + rowH - 8,
                1.75f, card
            );

            float nameBaseline = twoLine ? y + 20 : y + rowH / 2 + 5.5f;
            Paint dot = board.paint;
            dot.reset();
            dot.setAntiAlias(true);
            dot.setColor(alpha(vivid, dim ? 120 : 255));
            board.canvas.drawCircle(
                listRight - 19, nameBaseline - 5.5f, 5.5f, dot
            );

            Paint name = board.text(
                twoLine ? 15.5f : (rowH < 28 ? 13.5f : 14.5f),
                alpha(Color.WHITE, dim ? 145 : 255),
                true
            );
            String label = s.fa;
            board.right(label, listRight - 30, nameBaseline, name);

            if (s.open && reopen == null) {
                float nameW = board.measure(label, name);
                float badgeRight = listRight - 40 - nameW;
                Paint badgeText = board.text(
                    9.5f, Color.parseColor("#6EE7B7"), true
                );
                String badge = "باز است";
                float badgeW = board.measure(badge, badgeText) + 16;
                if (badgeRight - badgeW > listLeft + 8) {
                    Paint badgeBg = board.paint;
                    badgeBg.reset();
                    badgeBg.setAntiAlias(true);
                    badgeBg.setColor(alpha(Color.parseColor("#34D399"), 46));
                    board.roundRect(
                        badgeRight - badgeW, nameBaseline - 15,
                        badgeRight, nameBaseline + 3, 9, badgeBg
                    );
                    board.centre(
                        badge, badgeRight - badgeW / 2,
                        nameBaseline - 2.5f, badgeText
                    );
                }
            }

            String range = WidgetData.digits(
                s.start.atZone(TEHRAN).format(HH_MM) + "–" +
                    s.end.atZone(TEHRAN).format(HH_MM),
                false
            );
            String clock = clockHm(
                s.target.toEpochMilli() - now.toEpochMilli(), false
            );
            boolean finishedLabel = s.finished && reopen == null;
            if (twoLine) {
                float secondBaseline = y + rowH - 10;
                // Countdown right, under the name.
                String countLabel = finishedLabel
                    ? "تمام‌شده"
                    : (s.open && reopen == null ? "پایان " : "شروع ") + clock;
                Paint countPaint = board.text(
                    11.5f,
                    finishedLabel
                        ? alpha(Color.WHITE, 135)
                        : alpha(vivid, dim ? 165 : 255),
                    true
                );
                board.right(countLabel, listRight - 14, secondBaseline, countPaint);
                // Tehran range left, quiet.
                Paint rangePaint = board.text(
                    11.5f, alpha(Color.WHITE, dim ? 110 : 175), false
                );
                float countW = board.measure(countLabel, countPaint);
                board.left(
                    board.fit(
                        range,
                        listRight - 14 - countW - listLeft - 18,
                        rangePaint
                    ),
                    listLeft + 10,
                    secondBaseline,
                    rangePaint
                );
                // Open-session progress along the card's bottom edge.
                if (s.open && reopen == null && rowH >= 56) {
                    float span = Math.max(
                        1, s.end.toEpochMilli() - s.start.toEpochMilli()
                    );
                    float doneFrac = Math.max(0, Math.min(1,
                        (now.toEpochMilli() - s.start.toEpochMilli()) / span
                    ));
                    Paint track = board.paint;
                    track.reset();
                    track.setAntiAlias(true);
                    track.setColor(alpha(Color.WHITE, 26));
                    board.roundRect(
                        listLeft + 12, y + rowH - 5,
                        listRight - 12, y + rowH - 2.5f, 1.25f, track
                    );
                    track.setColor(alpha(vivid, 230));
                    board.roundRect(
                        listLeft + 12, y + rowH - 5,
                        listLeft + 12 +
                            (listRight - listLeft - 24) * doneFrac,
                        y + rowH - 2.5f, 1.25f, track
                    );
                }
            } else {
                // One line (short widget): name right, clock left.
                String countLabel = finishedLabel ? "تمام‌شده" : clock;
                Paint countPaint = board.text(
                    12,
                    finishedLabel
                        ? alpha(Color.WHITE, 135)
                        : alpha(vivid, dim ? 165 : 255),
                    true
                );
                board.left(countLabel, listLeft + 10, nameBaseline, countPaint);
            }
            y += rowH + gap;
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
        float ringR = radius - 16;
        RectF oval = new RectF(
            cx - ringR, cy - ringR, cx + ringR, cy + ringR
        );

        // Quiet centre disc so the countdown sits on its own ground.
        p.reset();
        p.setAntiAlias(true);
        p.setColor(alpha(Color.parseColor("#070B12"), 205));
        board.canvas.drawCircle(cx, cy, ringR - 12, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1f);
        p.setColor(alpha(Color.WHITE, 22));
        board.canvas.drawCircle(cx, cy, ringR - 12, p);
        p.setStyle(Paint.Style.FILL);

        // Track.
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(7f);
        p.setColor(alpha(Color.WHITE, 26));
        board.canvas.drawCircle(cx, cy, ringR, p);

        // 24 hour ticks just inside the ring.
        p.setStrokeWidth(1.5f);
        p.setColor(alpha(Color.WHITE, 96));
        for (int hour = 0; hour < 24; hour++) {
            double angle = (hour / 24.0) * Math.PI * 2 - Math.PI / 2;
            float inner = ringR - (hour % 6 == 0 ? 13 : 9);
            board.canvas.drawLine(
                cx + inner * (float) Math.cos(angle),
                cy + inner * (float) Math.sin(angle),
                cx + (ringR - 5) * (float) Math.cos(angle),
                cy + (ringR - 5) * (float) Math.sin(angle),
                p
            );
        }

        // Hour numbers outside the ring, like the in-app clock face.
        Paint hourPaint = board.text(10.5f, alpha(Color.WHITE, 165), true);
        String[] hours = {"00", "06", "12", "18"};
        for (int i = 0; i < 4; i++) {
            double angle = (i / 4.0) * Math.PI * 2 - Math.PI / 2;
            board.centre(
                WidgetData.digits(hours[i], isEn),
                cx + (radius - 7) * (float) Math.cos(angle),
                cy + (radius - 7) * (float) Math.sin(angle) + 3.5f,
                hourPaint
            );
        }

        // One coloured arc per session (Tehran hours): a soft glow
        // under a vivid main arc.
        for (Session s : sessions) {
            float startMin = tehranMinutes(s.start);
            float durationMin = Math.min(
                1439,
                Math.max(10, (s.end.toEpochMilli() - s.start.toEpochMilli()) / 60000f)
            );
            float startAngle = (startMin / 1440f) * 360f - 90f;
            float sweep = Math.max(2f, (durationMin / 1440f) * 360f - 2f);
            int vivid = brighten(s.color);
            boolean dim = reopen != null || s.finished;
            p.setStrokeWidth(13f);
            p.setColor(alpha(vivid, dim ? 16 : 52));
            board.canvas.drawArc(oval, startAngle, sweep, false, p);
            p.setStrokeWidth(7.5f);
            p.setColor(alpha(vivid, dim ? 74 : s.open ? 255 : 218));
            board.canvas.drawArc(oval, startAngle, sweep, false, p);
        }

        // Hand for now.
        double handAngle =
            (tehranMinutes(now) / 1440.0) * Math.PI * 2 - Math.PI / 2;
        float handLen = ringR - 15;
        p.setStrokeWidth(2.4f);
        p.setColor(Color.WHITE);
        board.canvas.drawLine(
            cx,
            cy,
            cx + handLen * (float) Math.cos(handAngle),
            cy + handLen * (float) Math.sin(handAngle),
            p
        );
        p.setStyle(Paint.Style.FILL);
        p.setColor(Color.parseColor("#A78BFA"));
        board.canvas.drawCircle(
            cx + handLen * (float) Math.cos(handAngle),
            cy + handLen * (float) Math.sin(handAngle),
            4f,
            p
        );
        p.setColor(Color.WHITE);
        board.canvas.drawCircle(cx, cy, 3f, p);

        // Centre countdown — big white HH:MM with smaller seconds,
        // exactly like the in-app ring; always to a future instant.
        String clock;
        String label;
        int labelDot;
        if (reopen != null) {
            clock = clockHms(
                reopen.toEpochMilli() - now.toEpochMilli(),
                isEn
            );
            label = isEn ? "until market opens" : "تا باز شدن بازار";
            labelDot = Color.parseColor("#A78BFA");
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
            labelDot = brighten(primary.color);
        } else {
            clock = "";
            label = isEn ? "No sessions selected" : "سشنی انتخاب نشده";
            labelDot = Color.parseColor("#A78BFA");
        }
        float clockBaseline = cy + ringR * 0.10f;
        if (!clock.isEmpty()) {
            int split = clock.lastIndexOf(':');
            String main = split > 0 ? clock.substring(0, split) : clock;
            String secs = split > 0 ? clock.substring(split) : "";
            float mainSize = Math.max(19, Math.min(34, ringR * 0.36f));
            Paint mainPaint = board.text(mainSize, Color.WHITE, true);
            Paint secsPaint = board.text(
                mainSize * 0.55f, alpha(Color.WHITE, 140), true
            );
            float totalW = board.measure(main, mainPaint) +
                board.measure(secs, secsPaint);
            board.left(main, cx - totalW / 2, clockBaseline, mainPaint);
            board.left(
                secs,
                cx - totalW / 2 + board.measure(main, mainPaint),
                clockBaseline,
                secsPaint
            );
        }
        Paint labelPaint = board.text(
            Math.max(10, Math.min(13, ringR * 0.135f)),
            alpha(Color.WHITE, 190),
            true
        );
        String fittedLabel = board.fit(label, ringR * 1.62f, labelPaint);
        float labelW = board.measure(fittedLabel, labelPaint);
        float labelBaseline = clockBaseline +
            Math.max(16, ringR * 0.22f);
        Paint labelDotPaint = board.paint;
        labelDotPaint.reset();
        labelDotPaint.setAntiAlias(true);
        labelDotPaint.setColor(labelDot);
        board.canvas.drawCircle(
            cx + labelW / 2 + 8, labelBaseline - 4, 3.6f, labelDotPaint
        );
        board.centre(fittedLabel, cx - 4, labelBaseline, labelPaint);
    }

    // ------------------------------------------------------------ trade news

    private static int impactColor(String impact) {
        switch (impact) {
            case "High":
                return Color.parseColor("#F87171");
            case "Medium":
                return Color.parseColor("#FB923C");
            case "Low":
                return Color.parseColor("#FACC15");
            case "Holiday":
                return Color.parseColor("#C084FC");
            default:
                return Color.parseColor("#9CA3AF");
        }
    }

    /** The in-app خبر filters, as pushed in the snapshot: the pill
     *  names them so the widget visibly follows the app settings. */
    private static String newsFilterLabel(JSONObject data, boolean isEn) {
        JSONObject filters = data.optJSONObject("newsFilters");
        JSONArray currencies = filters == null
            ? null
            : filters.optJSONArray("currencies");
        JSONArray impacts = filters == null
            ? null
            : filters.optJSONArray("impacts");
        boolean hasCurrencies = currencies != null && currencies.length() > 0;
        boolean hasImpacts = impacts != null && impacts.length() > 0;
        if (!hasCurrencies && !hasImpacts) {
            return isEn ? "All events" : "همه خبرها";
        }
        StringBuilder out = new StringBuilder();
        if (hasCurrencies) {
            int shownCount = Math.min(3, currencies.length());
            for (int i = 0; i < shownCount; i++) {
                if (i > 0) out.append(" · ");
                out.append(currencies.optString(i));
            }
            if (currencies.length() > shownCount) out.append(" …");
        }
        if (hasImpacts) {
            if (out.length() > 0) out.append(" — ");
            for (int i = 0; i < impacts.length(); i++) {
                if (i > 0) out.append(" · ");
                String impact = impacts.optString(i);
                if (isEn) {
                    out.append(impact);
                } else if ("High".equals(impact)) {
                    out.append("مهم");
                } else if ("Medium".equals(impact)) {
                    out.append("متوسط");
                } else if ("Low".equals(impact)) {
                    out.append("کم");
                } else {
                    out.append("تعطیل");
                }
            }
        }
        return out.toString();
    }

    static Bitmap tradeNews(
        Context context,
        JSONObject data,
        int widthDp,
        int heightDp
    ) {
        // Trade widgets are ALWAYS Persian, even when the app
        // language is English — never read the language setting here.
        boolean isEn = false;
        Board board = new Board(context, widthDp, heightDp);
        background(board, false, true);
        float w = board.w;
        float h = board.h;
        long nowMs = System.currentTimeMillis();

        // The snapshot already carries only the events matching the
        // filters set inside the app's خبر section (currency and
        // impact); the widget shows them as they are.
        List<JSONObject> shown = new ArrayList<>();
        JSONArray news = data.optJSONArray("news");
        if (news != null) {
            for (int i = 0; i < news.length(); i++) {
                JSONObject event = news.optJSONObject(i);
                if (event == null) continue;
                if (event.optLong("at", 0) > nowMs) shown.add(event);
            }
        }
        shown.sort(
            (a, b) -> Long.compare(a.optLong("at"), b.optLong("at"))
        );

        chip(board, w - 16, 13, false);
        Paint title = board.text(19, Color.WHITE, true);
        board.right(
            isEn ? "Economic Calendar" : "تقویم اقتصادی",
            w - 16 - 44,
            13 + 25,
            title
        );
        // Filter pill on the left, clear of the ✎ edit button.
        Paint pillText = board.text(11, alpha(Color.WHITE, 220), true);
        String pill = board.fit(
            newsFilterLabel(data, isEn), w * 0.42f, pillText
        );
        float pillW = board.measure(pill, pillText) + 24;
        Paint pillBg = board.paint;
        pillBg.reset();
        pillBg.setAntiAlias(true);
        pillBg.setColor(alpha(Color.parseColor("#8B5CF6"), 46));
        board.roundRect(52, 15, 52 + pillW, 15 + 28, 14, pillBg);
        pillBg.setStyle(Paint.Style.STROKE);
        pillBg.setStrokeWidth(1f);
        pillBg.setColor(alpha(Color.parseColor("#A78BFA"), 110));
        board.roundRect(52, 15, 52 + pillW, 15 + 28, 14, pillBg);
        pillBg.setStyle(Paint.Style.FILL);
        board.centre(pill, 52 + pillW / 2, 15 + 19.5f, pillText);

        if (shown.isEmpty()) {
            Paint empty = board.text(14.5f, alpha(Color.WHITE, 215), true);
            board.centre(
                board.fit(
                    isEn
                        ? "No upcoming event matches the app filters."
                        : "خبر پیش‌رویی با فیلترهای برنامه نیست.",
                    w - 48,
                    empty
                ),
                w / 2,
                h / 2 - 2,
                empty
            );
            Paint emptySub = board.text(11.5f, alpha(Color.WHITE, 140), true);
            board.centre(
                isEn
                    ? "Filters come from the News section in the app."
                    : "فیلترها از بخش خبر داخل برنامه گرفته می‌شود.",
                w / 2,
                h / 2 + 20,
                emptySub
            );
            return board.bitmap;
        }

        // Next event, highlighted in its own card.
        JSONObject next = shown.get(0);
        long nextAt = next.optLong("at");
        int nextColor = impactColor(next.optString("impact"));
        float cardTop = 58;
        float cardH = h >= 260 ? 104 : 96;
        float cardLeft = 16;
        float cardRight = w - 16;
        Paint card = board.paint;
        card.reset();
        card.setAntiAlias(true);
        card.setColor(alpha(Color.WHITE, 20));
        board.roundRect(
            cardLeft, cardTop, cardRight, cardTop + cardH, 20, card
        );
        card.setStyle(Paint.Style.STROKE);
        card.setStrokeWidth(1.2f);
        card.setColor(alpha(nextColor, 120));
        board.roundRect(
            cardLeft, cardTop, cardRight, cardTop + cardH, 20, card
        );
        card.setStyle(Paint.Style.FILL);
        // Impact bar on the right edge of the card.
        card.setColor(nextColor);
        board.roundRect(
            cardRight - 13, cardTop + 14,
            cardRight - 8, cardTop + cardH - 14, 2.5f, card
        );

        // Title across the top of the card (full width, so it never
        // truncates), currency badge at its right end.
        float textLeft = cardLeft + 16;
        float textRight = cardRight - 24;
        String currency = next.optString("currency");
        Paint badgeText = board.text(11.5f, brighten(nextColor), true);
        float badgeW = board.measure(currency, badgeText) + 18;
        float badgeLeft = textRight - badgeW;
        Paint eventTitle = board.text(20, Color.WHITE, true);
        String fitted = board.fit(
            next.optString("title"),
            badgeLeft - textLeft - 10,
            eventTitle
        );
        float titleBaseline = cardTop + 33;
        board.left(fitted, textLeft, titleBaseline, eventTitle);
        Paint badgeBg = board.paint;
        badgeBg.reset();
        badgeBg.setAntiAlias(true);
        badgeBg.setColor(alpha(nextColor, 54));
        board.roundRect(
            badgeLeft, titleBaseline - 18,
            badgeLeft + badgeW, titleBaseline + 5, 8, badgeBg
        );
        board.centre(
            currency, badgeLeft + badgeW / 2, titleBaseline - 2, badgeText
        );

        // Time + forecast/previous under the title.
        Paint meta = board.text(13.5f, alpha(Color.WHITE, 210), true);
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
            board.fit(metaText.toString(), textRight - textLeft, meta),
            textLeft,
            titleBaseline + 27,
            meta
        );

        // Bottom row of the card: the live countdown (never
        // negative — past events are filtered out and the value is
        // clamped) with its label, and the day on the right.
        float bottomBaseline = cardTop + cardH - 16;
        Paint countdown = board.text(23, brighten(nextColor), true);
        String countdownText = clockHms(nextAt - nowMs, isEn);
        board.left(countdownText, textLeft, bottomBaseline, countdown);
        Paint countdownLabel = board.text(
            11, alpha(Color.WHITE, 170), true
        );
        board.left(
            isEn ? "until next event" : "تا خبر بعدی",
            textLeft + board.measure(countdownText, countdown) + 10,
            bottomBaseline - 1,
            countdownLabel
        );
        Paint dayPaint = board.text(
            12.5f, Color.parseColor("#C4B5FD"), true
        );
        board.right(
            dayLabel(
                Instant.ofEpochMilli(nextAt).atZone(TEHRAN).toLocalDate(),
                isEn
            ),
            textRight,
            bottomBaseline - 1,
            dayPaint
        );

        // Following events as bold rows, grouped under day labels,
        // filling whatever height the widget actually has.
        float y = cardTop + cardH + 12;
        LocalDate lastDay = Instant.ofEpochMilli(nextAt)
            .atZone(TEHRAN).toLocalDate();
        for (int i = 1; i < shown.size(); i++) {
            JSONObject event = shown.get(i);
            LocalDate day = Instant.ofEpochMilli(event.optLong("at"))
                .atZone(TEHRAN).toLocalDate();
            float needed = 46 + (day.equals(lastDay) ? 0 : 24);
            if (y + needed > h - 12) break;
            if (!day.equals(lastDay)) {
                Paint groupPaint = board.text(
                    12.5f, Color.parseColor("#C4B5FD"), true
                );
                board.right(dayLabel(day, isEn), w - 18, y + 14, groupPaint);
                y += 24;
                lastDay = day;
            }
            int rowColor = impactColor(event.optString("impact"));
            Paint rowBg = board.paint;
            rowBg.reset();
            rowBg.setAntiAlias(true);
            rowBg.setColor(alpha(Color.WHITE, 13));
            board.roundRect(16, y, w - 16, y + 40, 14, rowBg);
            rowBg.setStyle(Paint.Style.STROKE);
            rowBg.setStrokeWidth(1f);
            rowBg.setColor(alpha(Color.WHITE, 26));
            board.roundRect(16, y, w - 16, y + 40, 14, rowBg);
            rowBg.setStyle(Paint.Style.FILL);
            rowBg.setColor(rowColor);
            board.roundRect(w - 25, y + 9, w - 21, y + 31, 2, rowBg);

            float rowBaseline = y + 26;
            Paint rowTime = board.text(13.5f, Color.WHITE, true);
            String rowClock = WidgetData.digits(
                Instant.ofEpochMilli(event.optLong("at"))
                    .atZone(TEHRAN)
                    .format(HH_MM),
                isEn
            );
            board.right(rowClock, w - 34, rowBaseline, rowTime);
            float rowTimeW = board.measure(rowClock, rowTime);

            String rowCurrency = event.optString("currency");
            Paint rowBadgeText = board.text(
                11, brighten(rowColor), true
            );
            float rowBadgeW = board.measure(rowCurrency, rowBadgeText) + 16;
            float rowBadgeRight = w - 42 - rowTimeW;
            Paint rowBadgeBg = board.paint;
            rowBadgeBg.reset();
            rowBadgeBg.setAntiAlias(true);
            rowBadgeBg.setColor(alpha(rowColor, 50));
            board.roundRect(
                rowBadgeRight - rowBadgeW, rowBaseline - 17,
                rowBadgeRight, rowBaseline + 5, 7, rowBadgeBg
            );
            board.centre(
                rowCurrency,
                rowBadgeRight - rowBadgeW / 2,
                rowBaseline - 1.5f,
                rowBadgeText
            );

            Paint rowTitle = board.text(15, alpha(Color.WHITE, 242), true);
            board.left(
                board.fit(
                    event.optString("title"),
                    rowBadgeRight - rowBadgeW - 42,
                    rowTitle
                ),
                30,
                rowBaseline,
                rowTitle
            );
            y += 46;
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

    // ------------------------------------------------------------ tasks

    /** Header height + row height the overlay tap rows line up with. */
    static final int TASKS_HEADER_DP = 52;
    static final int TASKS_ROW_DP = 36;
    static final int TASKS_MAX_ROWS = 7;

    static int tasksRowCount(int heightDp, int total) {
        int fit = (heightDp - TASKS_HEADER_DP - 30) / TASKS_ROW_DP;
        return Math.max(0, Math.min(TASKS_MAX_ROWS, Math.min(total, fit)));
    }

    /**
     * Aurora background. Empty: only the two centred lines
     * "Daily" / "Tasks" — medium size, both lines fully inside the
     * widget, nothing else. With tasks: the selected week's tasks
     * under a "Daily Tasks" header, with progress at the bottom.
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
        background(board, true, false);
        float w = board.w;
        float h = board.h;

        int total = period == null ? 0 : period.optInt("total");
        if (period == null || total == 0) {
            // Resting state: exactly two centred lines, "Daily" over
            // "Tasks", medium size. The font size is derived from
            // BOTH the width and the height with generous padding,
            // so neither line can ever be cut in half.
            float size = Math.min(
                Math.min(w * 0.26f, h * 0.24f),
                34f
            );
            size = Math.max(16f, size);
            Paint title = board.text(size, Color.WHITE, true);
            // Shrink until BOTH lines fit with padding to spare
            // ("Tasks" is the wider of the two).
            while (
                size > 12 &&
                Math.max(
                    board.measure("Daily", title),
                    board.measure("Tasks", title)
                ) > w - 40
            ) {
                size -= 1.5f;
                title = board.text(size, Color.WHITE, true);
            }
            title.setShadowLayer(14, 0, 2, alpha(Color.BLACK, 180));
            float lineH = size * 1.28f;
            float firstBaseline = h / 2 - lineH / 2 + size * 0.36f;
            board.centre("Daily", w / 2, firstBaseline, title);
            board.centre("Tasks", w / 2, firstBaseline + lineH, title);
            title.clearShadowLayer();
            return board.bitmap;
        }

        // Header: "Daily Tasks" centred, the selected week's label
        // quietly under it (the widget follows the app's selection).
        Paint title = board.text(19, Color.WHITE, true);
        title.setShadowLayer(10, 0, 2, alpha(Color.BLACK, 160));
        board.centre("Daily Tasks", w / 2, 27, title);
        title.clearShadowLayer();
        String periodLabel = period.optString("label");
        if (!periodLabel.isEmpty()) {
            Paint label = board.text(11.5f, alpha(Color.WHITE, 185), true);
            board.centre(
                board.fit(periodLabel, w - 36, label),
                w / 2,
                46,
                label
            );
        }

        JSONArray items = period.optJSONArray("items");
        int done = period.optInt("done");
        int rows = items == null
            ? 0
            : tasksRowCount(heightDp, items.length());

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
