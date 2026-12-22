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
 * in-app designs (the ترید > زمان session rows with progress bars,
 * the تقویم اقتصادی news card, and the aurora «Daily Tasks»
 * widget). RemoteViews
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
            this(context, widthDp, heightDp, false);
        }

        Board(Context context, int widthDp, int heightDp, boolean exact) {
            this.context = context;
            density = context.getResources().getDisplayMetrics().density;
            w = exact ? Math.max(60, widthDp) : Math.max(120, widthDp);
            h = exact ? Math.max(20, heightDp) : Math.max(80, heightDp);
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
            // A fresh Paint every call: callers keep the returned
            // paint and draw with it later (e.g. the calendar clock
            // paint is captured before the date paints are made), so
            // returning one shared paint let later text() calls
            // overwrite its size/colour — that is why the calendar
            // clock rendered at label size on device.
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            p.setColor(color);
            p.setTextSize(size);
            p.setTypeface(typeface(context, bold));
            return p;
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

        /**
         * Baseline that optically centres text on centreY using the
         * font's real ascent/descent. Vazirmatn's metrics are tall
         * (ascent ~1.03em, descent ~0.54em), so a guessed baseline
         * pushed the habits header glyphs against the top edge and
         * they read as stretched/cut (v1.6.0).
         */
        float baselineFor(float centreY, Paint p) {
            Paint.FontMetrics fm = p.getFontMetrics();
            return centreY - (fm.ascent + fm.descent) / 2f;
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
     * neutral=true -> plain dark-charcoal card (good-habits widget,
     *                 matching its reference design).
     */
    private static void background(
        Board board,
        boolean aurora,
        boolean violet,
        boolean neutral
    ) {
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
                Color.parseColor(
                    violet ? "#1B0F38" : neutral ? "#2A2A2E" : "#0A1220"
                ),
                Color.parseColor(
                    violet ? "#0A0618" : neutral ? "#1C1C1F" : "#070B14"
                ),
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
        } else if (neutral) {
            // Plain charcoal, like the reference: only a whisper of
            // light at the top so the card does not look flat.
            glow(board, w * 0.5f, -h * 0.35f, w * 0.85f, "#FFFFFF", 14);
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
        // Built-in default sessions (New York anchored windows),
        // used when the snapshot carries none — the widget is
        // standalone and needs no in-app trade section.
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
        background(board, false, true, false);
        float w = board.w;
        float h = board.h;
        Instant now = Instant.now();
        List<Session> sessions = sessions(data);
        for (Session s : sessions) resolve(s, now);
        Instant reopen = marketReopenAt(now);

        // Header: chip + «سشن‌های من» on the right, a Tehran clock
        // pill on the left.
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
        board.roundRect(16, 15, 16 + clockW, 15 + 28, 14, pillBg);
        pillBg.setStyle(Paint.Style.STROKE);
        pillBg.setStrokeWidth(1f);
        pillBg.setColor(alpha(Color.WHITE, 40));
        board.roundRect(16, 15, 16 + clockW, 15 + 28, 14, pillBg);
        pillBg.setStyle(Paint.Style.FILL);
        board.centre(tehranClock, 16 + clockW / 2, 15 + 19, clockPaint);

        float contentTop = compact ? 52 : 56;
        if (showBanner) {
            // One slim closed banner; the session rows below keep
            // their full spacing either way.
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

        // Session rows across the full width (no clock dial): each
        // row is its own card — name and coloured dot on the first
        // line, the live countdown and the Tehran time range on the
        // second, and a progress bar along the bottom that fills
        // (right to left, like the Persian text) as the session's
        // time passes: empty before it starts, filling while it is
        // open, full once finished. Row height is derived from the
        // real body height, so rows can never overlap or truncate.
        float listRight = w - 16;
        float listLeft = 16;
        int count = Math.max(1, sessions.size());
        float gap = compact ? 6 : 8;
        float rowH = Math.min(78, (bodyH - gap * (count - 1)) / count);
        float totalH = rowH * count + gap * (count - 1);
        float y = bodyTop + (bodyH - totalH) / 2;
        boolean twoLine = rowH >= 48;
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

            float nameBaseline = twoLine
                ? y + 18
                : y + (rowH - 7) / 2 + 4.5f;
            Paint dot = board.paint;
            dot.reset();
            dot.setAntiAlias(true);
            dot.setColor(alpha(vivid, dim ? 120 : 255));
            board.canvas.drawCircle(
                listRight - 19, nameBaseline - 5.5f, 5.5f, dot
            );

            Paint name = board.text(
                twoLine ? 15.5f : (rowH < 30 ? 13 : 14.5f),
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

            // Tehran range with the New York hours in parentheses
            // beside it, e.g. «۱۰:۳۰–۱۳:۳۰ (۰۲:۰۰–۰۵:۰۰)». Both come
            // from the same window instants (the session is anchored
            // in New York time), so DST is already accounted for.
            // The LTR isolate keeps the two ranges in order under
            // the bidi algorithm.
            String tehranRange = WidgetData.digits(
                s.start.atZone(TEHRAN).format(HH_MM) + "–" +
                    s.end.atZone(TEHRAN).format(HH_MM),
                false
            );
            String range = "\u2066" + tehranRange + " (" +
                WidgetData.digits(
                    s.start.atZone(NEW_YORK).format(HH_MM) + "–" +
                        s.end.atZone(NEW_YORK).format(HH_MM),
                    false
                ) + ")\u2069";
            String clock = clockHm(
                s.target.toEpochMilli() - now.toEpochMilli(), false
            );
            boolean finishedLabel = s.finished && reopen == null;
            if (twoLine) {
                float secondBaseline = y + rowH - 15;
                // Countdown right, under the name.
                String countLabel = finishedLabel
                    ? "تمام‌شده"
                    : (s.open && reopen == null ? "پایان " : "شروع ") + clock;
                Paint countPaint = board.text(
                    12,
                    finishedLabel
                        ? alpha(Color.WHITE, 135)
                        : alpha(vivid, dim ? 165 : 255),
                    true
                );
                board.right(countLabel, listRight - 14, secondBaseline, countPaint);
                // Tehran range (New York in parentheses) left, quiet.
                // It is longer now, so step the size down before ever
                // truncating a number; on a very narrow widget the
                // parentheses drop and the Tehran range stays whole.
                float countW = board.measure(countLabel, countPaint);
                float rangeAvail =
                    listRight - 14 - countW - listLeft - 18;
                Paint rangePaint = board.text(
                    12, alpha(Color.WHITE, dim ? 110 : 175), false
                );
                String shownRange = range;
                if (board.measure(shownRange, rangePaint) > rangeAvail) {
                    rangePaint = board.text(
                        11, alpha(Color.WHITE, dim ? 110 : 175), false
                    );
                }
                if (board.measure(shownRange, rangePaint) > rangeAvail) {
                    shownRange = "\u2066" + tehranRange + "\u2069";
                    rangePaint = board.text(
                        12, alpha(Color.WHITE, dim ? 110 : 175), false
                    );
                }
                board.left(
                    board.fit(shownRange, rangeAvail, rangePaint),
                    listLeft + 10,
                    secondBaseline,
                    rangePaint
                );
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

            // Progress bar along the card's bottom: fills as the
            // session's time passes — empty before the start,
            // filling while open, full when finished. It fills
            // right to left, following the Persian reading order.
            float doneFrac;
            if (s.finished) {
                doneFrac = 1f;
            } else if (s.open && reopen == null) {
                float span = Math.max(
                    1, s.end.toEpochMilli() - s.start.toEpochMilli()
                );
                doneFrac = Math.max(0, Math.min(1,
                    (now.toEpochMilli() - s.start.toEpochMilli()) / span
                ));
            } else {
                doneFrac = 0f;
            }
            float barLeft = listLeft + 14;
            float barRight = listRight - 14;
            float barH = twoLine ? 5 : 3;
            float barTop = y + rowH - (twoLine ? 10 : 7);
            Paint track = board.paint;
            track.reset();
            track.setAntiAlias(true);
            track.setColor(alpha(Color.WHITE, dim ? 18 : 30));
            board.roundRect(
                barLeft, barTop, barRight, barTop + barH, barH / 2, track
            );
            if (doneFrac > 0) {
                float fillW = Math.max(
                    barH, (barRight - barLeft) * doneFrac
                );
                track.setColor(alpha(vivid, dim ? 150 : 235));
                board.roundRect(
                    barRight - fillW, barTop,
                    barRight, barTop + barH, barH / 2, track
                );
            }
            y += rowH + gap;
        }
        return board.bitmap;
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
                if (i > 0) out.append("·");
                out.append(currencies.optString(i));
            }
            if (currencies.length() > shownCount) out.append(" …");
        }
        if (hasImpacts) {
            if (out.length() > 0) out.append(" — ");
            for (int i = 0; i < impacts.length(); i++) {
                if (i > 0) out.append("·");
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

    /** Currencies part of the filter label only (narrow widgets). */
    private static String newsFilterCurrenciesLabel(JSONObject data) {
        JSONObject filters = data.optJSONObject("newsFilters");
        JSONArray currencies = filters == null
            ? null
            : filters.optJSONArray("currencies");
        if (currencies == null || currencies.length() == 0) return "";
        StringBuilder out = new StringBuilder();
        int shownCount = Math.min(3, currencies.length());
        for (int i = 0; i < shownCount; i++) {
            if (i > 0) out.append("·");
            out.append(currencies.optString(i));
        }
        if (currencies.length() > shownCount) out.append(" …");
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
        background(board, false, true, false);
        float w = board.w;
        float h = board.h;
        long nowMs = System.currentTimeMillis();

        // The snapshot carries the upcoming events (already
        // filtered by currency/impact); the widget shows them
        // as they are.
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
        String titleText = "تقویم اقتصادی";
        board.right(titleText, w - 16 - 44, 13 + 25, title);
        // Filter pill on the left, never overlapping the title:
        // its width is whatever space
        // the title leaves, and it is dropped when that is too
        // narrow to read.
        float titleW = board.measure(titleText, title);
        float pillMaxW = w - 16 - (44 + titleW) - 28;
        if (pillMaxW >= 64) {
            Paint pillText = board.text(10.5f, alpha(Color.WHITE, 220), true);
            String pillLabel = newsFilterLabel(data, isEn);
            if (board.measure(pillLabel, pillText) > pillMaxW - 24) {
                // Too narrow for the full label: currencies only,
                // then truncate as a last resort — never overlap
                // the title.
                String compact = newsFilterCurrenciesLabel(data);
                if (!compact.isEmpty()) pillLabel = compact;
            }
            String pill = board.fit(pillLabel, pillMaxW - 24, pillText);
            float pillW = board.measure(pill, pillText) + 24;
            Paint pillBg = board.paint;
            pillBg.reset();
            pillBg.setAntiAlias(true);
            pillBg.setColor(alpha(Color.parseColor("#8B5CF6"), 46));
            board.roundRect(16, 15, 16 + pillW, 15 + 28, 14, pillBg);
            pillBg.setStyle(Paint.Style.STROKE);
            pillBg.setStrokeWidth(1f);
            pillBg.setColor(alpha(Color.parseColor("#A78BFA"), 110));
            board.roundRect(16, 15, 16 + pillW, 15 + 28, 14, pillBg);
            pillBg.setStyle(Paint.Style.FILL);
            board.centre(pill, 16 + pillW / 2, 15 + 19.5f, pillText);
        }

        if (shown.isEmpty()) {
            Paint empty = board.text(14.5f, alpha(Color.WHITE, 215), true);
            board.centre(
                board.fit(
                    "خبر پیش‌رویی نیست.",
                    w - 48,
                    empty
                ),
                w / 2,
                h / 2 - 2,
                empty
            );
            Paint emptySub = board.text(11.5f, alpha(Color.WHITE, 140), true);
            board.centre(
                "دادهٔ خبر هنوز دریافت نشده است.",
                w / 2,
                h / 2 + 20,
                emptySub
            );
            return board.bitmap;
        }

        // Next event: title
        // and currency chip on the right with the impact bar at the
        // edge, day/time/forecast/previous under it, and the live
        // countdown in its own column on the left.
        JSONObject next = shown.get(0);
        long nextAt = next.optLong("at");
        int nextColor = impactColor(next.optString("impact"));
        float heroTop = 56;
        float heroH = 62;
        float textRight = w - 24;
        float countdownColW = Math.min(112, w * 0.32f);
        float countdownCx = 16 + countdownColW / 2;
        Paint countdown = board.text(
            w < 320 ? 17 : 20, brighten(nextColor), true
        );
        String countdownText = clockHms(nextAt - nowMs, isEn);
        float countdownW = board.measure(countdownText, countdown);
        // The title may extend to just right of the countdown
        // digits; the meta line stops at the column edge.
        float titleLeftLimit = countdownCx + countdownW / 2 + 8;
        float textLeftLimit = 16 + countdownColW + 4;

        Paint heroBar = board.paint;
        heroBar.reset();
        heroBar.setAntiAlias(true);
        heroBar.setColor(nextColor);
        board.roundRect(
            w - 13, heroTop + 4, w - 8, heroTop + heroH - 8, 2.5f, heroBar
        );

        String currency = next.optString("currency");
        Paint badgeText = board.text(11.5f, brighten(nextColor), true);
        float badgeW = board.measure(currency, badgeText) + 18;
        float badgeLeft = textRight - badgeW;
        float titleBaseline = heroTop + 21;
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
        Paint eventTitle = board.text(17, Color.WHITE, true);
        board.right(
            board.fit(
                next.optString("title"),
                badgeLeft - 8 - titleLeftLimit,
                eventTitle
            ),
            badgeLeft - 8,
            titleBaseline,
            eventTitle
        );

        // Meta line, right-aligned like the app: day, Tehran time,
        // forecast, previous. Segments are drawn right to left one
        // by one so the mixed Persian/Latin text can never scramble,
        // and values are wrapped in LTR isolates so "4.6%" keeps
        // its percent sign after the number, as in the app.
        Paint meta = board.text(12, alpha(Color.WHITE, 205), true);
        List<String> segments = new ArrayList<>();
        segments.add(
            dayLabel(
                Instant.ofEpochMilli(nextAt).atZone(TEHRAN).toLocalDate(),
                isEn
            ) + " " + WidgetData.digits(
                Instant.ofEpochMilli(nextAt).atZone(TEHRAN).format(HH_MM),
                isEn
            )
        );
        String forecast = next.optString("forecast");
        String previous = next.optString("previous");
        if (!forecast.isEmpty()) {
            segments.add("پیش‌بینی \u2066" + forecast + "\u2069");
        }
        if (!previous.isEmpty()) {
            segments.add("قبلی \u2066" + previous + "\u2069");
        }
        float metaBaseline = heroTop + 45;
        float metaX = textRight;
        String separator = " · ";
        float sepW = board.measure(separator, meta);
        for (int i = 0; i < segments.size(); i++) {
            String segment = segments.get(i);
            float segW = board.measure(segment, meta);
            if (metaX - segW < textLeftLimit) break;
            board.right(segment, metaX, metaBaseline, meta);
            metaX -= segW;
            if (i < segments.size() - 1) {
                if (metaX - sepW < textLeftLimit) break;
                board.right(separator, metaX, metaBaseline, meta);
                metaX -= sepW;
            }
        }

        // Countdown column on the left (never negative — past
        // events are filtered out and the value is clamped).
        board.centre(
            countdownText,
            countdownCx,
            heroTop + 27,
            countdown
        );
        Paint countdownLabel = board.text(
            10.5f, alpha(Color.WHITE, 165), true
        );
        board.centre(
            "تا خبر بعدی", countdownCx, heroTop + 45, countdownLabel
        );

        // Following events grouped by day, exactly like the app:
        // a divider line, the day label («فردا»,
        // «چهارشنبه ۲۵ آذر»), then that day's rows — time and
        // currency chip on the right, title beside them, the
        // forecast value on the left, impact bar at the edge.
        float y = heroTop + heroH + 8;
        LocalDate lastDay = null;
        for (int i = 1; i < shown.size(); i++) {
            JSONObject event = shown.get(i);
            LocalDate day = Instant.ofEpochMilli(event.optLong("at"))
                .atZone(TEHRAN).toLocalDate();
            boolean newDay = !day.equals(lastDay);
            float needed = 30 + (newDay ? 28 : 0);
            if (y + needed > h - 8) break;
            if (newDay) {
                Paint divider = board.paint;
                divider.reset();
                divider.setAntiAlias(true);
                divider.setColor(alpha(Color.WHITE, 34));
                board.canvas.drawRect(16, y + 1, w - 16, y + 2, divider);
                Paint groupPaint = board.text(
                    12.5f, Color.parseColor("#C4B5FD"), true
                );
                board.right(
                    dayLabel(day, isEn), w - 16, y + 20, groupPaint
                );
                y += 28;
                lastDay = day;
            }
            int rowColor = impactColor(event.optString("impact"));
            float rowBaseline = y + 20;

            Paint rowBar = board.paint;
            rowBar.reset();
            rowBar.setAntiAlias(true);
            rowBar.setColor(rowColor);
            board.roundRect(
                w - 13, y + 5, w - 9.5f, y + 25, 1.75f, rowBar
            );

            Paint rowTime = board.text(12.5f, Color.WHITE, true);
            String rowClock = WidgetData.digits(
                Instant.ofEpochMilli(event.optLong("at"))
                    .atZone(TEHRAN)
                    .format(HH_MM),
                isEn
            );
            board.right(rowClock, w - 20, rowBaseline, rowTime);
            float rowTimeW = board.measure(rowClock, rowTime);

            String rowCurrency = event.optString("currency");
            Paint rowBadgeText = board.text(
                10.5f, brighten(rowColor), true
            );
            float rowBadgeW = board.measure(rowCurrency, rowBadgeText) + 15;
            float rowBadgeRight = w - 28 - rowTimeW;
            Paint rowBadgeBg = board.paint;
            rowBadgeBg.reset();
            rowBadgeBg.setAntiAlias(true);
            rowBadgeBg.setColor(alpha(rowColor, 50));
            board.roundRect(
                rowBadgeRight - rowBadgeW, rowBaseline - 16,
                rowBadgeRight, rowBaseline + 5, 7, rowBadgeBg
            );
            board.centre(
                rowCurrency,
                rowBadgeRight - rowBadgeW / 2,
                rowBaseline - 1.5f,
                rowBadgeText
            );

            // Forecast (else previous) value on the left, as in
            // the app rows.
            String value = event.optString("forecast");
            if (value.isEmpty()) value = event.optString("previous");
            float valueRightLimit = 16;
            if (!value.isEmpty()) {
                Paint valuePaint = board.text(
                    12.5f, alpha(Color.WHITE, 185), true
                );
                String valueText = "\u2066" + value + "\u2069";
                board.left(valueText, 16, rowBaseline, valuePaint);
                valueRightLimit = 16 +
                    board.measure(valueText, valuePaint) + 10;
            }

            Paint rowTitle = board.text(14, alpha(Color.WHITE, 245), true);
            board.right(
                board.fit(
                    event.optString("title"),
                    rowBadgeRight - rowBadgeW - 8 - valueRightLimit,
                    rowTitle
                ),
                rowBadgeRight - rowBadgeW - 8,
                rowBaseline,
                rowTitle
            );
            y += 30;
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
        background(board, true, false, false);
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

    // ------------------------------------------------------------ habits

    /**
     * Geometry the tap overlay in widget_habits.xml lines up with:
     * a fixed header strip, then the rows split the remaining height
     * equally (however many habits there are — the rows simply get
     * shorter, no habit is ever dropped). Horizontally the name
     * block takes 5/12 of the inner width and each of the 7 day
     * columns 1/12, Saturday leftmost → Friday rightmost, exactly
     * like the reference design.
     */
    static final int HABITS_HEADER_DP = 50;
    static final int HABITS_PAD_X_DP = 16;
    static final int HABITS_PAD_BOTTOM_DP = 12;
    /** Rows that carry per-circle tap targets in the layout. */
    static final int HABITS_MAX_TAP_ROWS = 20;

    private static final String[] HABIT_DAY_LETTERS = {
        "ش", "ی", "د", "س", "چ", "پ", "ج"
    };

    /** Current week's dates, Saturday first (device-local, like the app). */
    static LocalDate[] habitsWeekDates() {
        LocalDate today = LocalDate.now();
        // DayOfWeek: Mon=1 .. Sat=6, Sun=7.
        int sinceSaturday = (today.getDayOfWeek().getValue() % 7 + 1) % 7;
        LocalDate saturday = today.minusDays(sinceSaturday);
        LocalDate[] days = new LocalDate[7];
        for (int i = 0; i < 7; i++) days[i] = saturday.plusDays(i);
        return days;
    }

    static String habitsDateKey(LocalDate day) {
        return String.format(
            java.util.Locale.US,
            "%04d-%02d-%02d",
            day.getYear(),
            day.getMonthValue(),
            day.getDayOfMonth()
        );
    }

    /** «۲۱ تا ۲۷ آذر» / «۲۸ آذر تا ۴ دی» for the Saturday→Friday week. */
    private static String habitsWeekLabel(LocalDate[] days) {
        int[] first = toJalaali(
            days[0].getYear(),
            days[0].getMonthValue(),
            days[0].getDayOfMonth()
        );
        int[] last = toJalaali(
            days[6].getYear(),
            days[6].getMonthValue(),
            days[6].getDayOfMonth()
        );
        String label = first[1] == last[1]
            ? first[2] + " تا " + last[2] + " " + JALALI_MONTHS_FA[first[1] - 1]
            : first[2] + " " + JALALI_MONTHS_FA[first[1] - 1] +
                " تا " + last[2] + " " + JALALI_MONTHS_FA[last[1] - 1];
        return WidgetData.digits(label, false);
    }

    /**
     * Good-habits widget, drawn exactly like the reference: dark
     * charcoal card, Jalali week range top-left, Persian weekday
     * letters over the columns, one row per good habit (emoji in a
     * tinted chip + full name), 7 day circles Saturday→Friday left
     * to right. A done day is a filled circle in the habit colour
     * with a white check; consecutive done days are joined by a
     * line; a not-done day is a dim tinted circle. Always Persian.
     * Every good habit in the snapshot is drawn — rows shrink as
     * habits are added, nothing is capped.
     */
    static Bitmap habits(
        Context context,
        JSONObject data,
        int widthDp,
        int heightDp
    ) {
        Board board = new Board(context, widthDp, heightDp);
        background(board, false, false, true);
        float w = board.w;
        float h = board.h;
        float padX = HABITS_PAD_X_DP;
        float innerW = w - padX * 2;
        float nameW = innerW * 5f / 12f;
        float cellW = innerW / 12f;
        float daysLeft = padX + nameW;

        LocalDate[] days = habitsWeekDates();
        LocalDate today = LocalDate.now();
        int todayCol = -1;
        for (int i = 0; i < 7; i++) {
            if (days[i].equals(today)) todayCol = i;
        }

        JSONObject habits = data.optJSONObject("habits");
        JSONArray items = habits == null
            ? null
            : habits.optJSONArray("items");
        int count = items == null ? 0 : items.length();

        // Header: Jalali week range on the left, weekday letters
        // centred over their columns (today's letter in white).
        Paint range = board.text(16.5f, alpha(Color.WHITE, 215), false);
        board.left(
            board.fit(habitsWeekLabel(days), nameW + cellW, range),
            padX,
            31,
            range
        );
        for (int col = 0; col < 7; col++) {
            boolean isToday = col == todayCol;
            Paint letter = board.text(
                13,
                isToday ? Color.WHITE : alpha(Color.WHITE, 140),
                isToday
            );
            board.centre(
                HABIT_DAY_LETTERS[col],
                daysLeft + cellW * (col + 0.5f),
                31,
                letter
            );
        }

        float rowsTop = HABITS_HEADER_DP;
        float rowsH = Math.max(0, h - rowsTop - HABITS_PAD_BOTTOM_DP);

        if (count == 0) {
            Paint empty = board.text(14, alpha(Color.WHITE, 170), true);
            board.centre(
                "عادت خوبی ثبت نشده",
                w / 2,
                rowsTop + rowsH / 2 + 5,
                empty
            );
            return board.bitmap;
        }

        float rowH = rowsH / count;

        // Subtle band behind today's column.
        if (todayCol >= 0) {
            Paint band = board.paint;
            band.reset();
            band.setAntiAlias(true);
            band.setColor(alpha(Color.WHITE, 13));
            float bandLeft = daysLeft + cellW * todayCol + 1.5f;
            board.roundRect(
                bandLeft,
                rowsTop - 8,
                bandLeft + cellW - 3,
                h - HABITS_PAD_BOTTOM_DP + 4,
                10,
                band
            );
        }

        for (int row = 0; row < count; row++) {
            JSONObject item = items.optJSONObject(row);
            if (item == null) continue;
            float cy = rowsTop + rowH * (row + 0.5f);
            int color;
            try {
                color = Color.parseColor(item.optString("color", "#38BDF8"));
            } catch (IllegalArgumentException e) {
                color = Color.parseColor("#38BDF8");
            }
            JSONObject logs = item.optJSONObject("logs");
            boolean[] done = new boolean[7];
            for (int col = 0; col < 7; col++) {
                done[col] = logs != null &&
                    logs.optBoolean(habitsDateKey(days[col]));
            }

            // Emoji chip, tinted with the habit colour. It shrinks
            // with the row (and never eats the name block), so even
            // a very tall habit list stays inside its rows.
            float chip = Math.min(
                Math.max(rowH * 0.68f, 8),
                Math.min(36, nameW * 0.34f)
            );
            Paint chipPaint = board.paint;
            chipPaint.reset();
            chipPaint.setAntiAlias(true);
            chipPaint.setColor(alpha(color, 52));
            board.roundRect(
                padX,
                cy - chip / 2,
                padX + chip,
                cy + chip / 2,
                chip * 0.3f,
                chipPaint
            );
            String emoji = item.optString("emoji", "⭐");
            Paint emojiPaint = board.paint;
            emojiPaint.reset();
            emojiPaint.setAntiAlias(true);
            emojiPaint.setTypeface(Typeface.DEFAULT);
            emojiPaint.setTextSize(chip * 0.56f);
            board.centre(emoji, padX + chip / 2, cy + chip * 0.2f, emojiPaint);

            // Full habit name: shrink to fit, then wrap — never cut.
            float nameLeft = padX + chip + 10;
            float nameAvail = Math.max(24, daysLeft - nameLeft - 6);
            drawHabitName(
                board,
                item.optString("name"),
                nameLeft,
                cy,
                nameAvail,
                rowH
            );

            float radius = Math.max(
                1.8f,
                Math.min(Math.min(cellW, rowH) * 0.37f, 17f)
            );

            // Connector lines between consecutive done days first,
            // so the circles cover the line ends.
            Paint line = board.paint;
            line.reset();
            line.setAntiAlias(true);
            line.setStrokeCap(Paint.Cap.ROUND);
            line.setStrokeWidth(Math.max(2f, radius * 0.34f));
            line.setColor(alpha(color, 215));
            for (int col = 0; col < 6; col++) {
                if (done[col] && done[col + 1]) {
                    board.canvas.drawLine(
                        daysLeft + cellW * (col + 0.5f),
                        cy,
                        daysLeft + cellW * (col + 1.5f),
                        cy,
                        line
                    );
                }
            }

            for (int col = 0; col < 7; col++) {
                float cx = daysLeft + cellW * (col + 0.5f);
                Paint circle = board.paint;
                circle.reset();
                circle.setAntiAlias(true);
                if (done[col]) {
                    circle.setColor(color);
                    board.canvas.drawCircle(cx, cy, radius, circle);
                    circle.setStyle(Paint.Style.STROKE);
                    circle.setStrokeWidth(Math.max(1.6f, radius * 0.3f));
                    circle.setStrokeCap(Paint.Cap.ROUND);
                    circle.setStrokeJoin(Paint.Join.ROUND);
                    circle.setColor(Color.WHITE);
                    Path check = new Path();
                    check.moveTo(cx - radius * 0.42f, cy + radius * 0.02f);
                    check.lineTo(cx - radius * 0.12f, cy + radius * 0.34f);
                    check.lineTo(cx + radius * 0.45f, cy - radius * 0.36f);
                    board.canvas.drawPath(check, circle);
                    circle.setStyle(Paint.Style.FILL);
                } else {
                    boolean future = days[col].isAfter(today);
                    circle.setColor(alpha(color, future ? 34 : 54));
                    board.canvas.drawCircle(cx, cy, radius, circle);
                }
            }
        }
        return board.bitmap;
    }

    /**
     * Habit name in full: one line at the largest size that fits
     * the row and the name block; if it still does not fit at the
     * minimum size, wrap onto as many lines as the row height
     * allows (shrinking further before ever truncating).
     */
    // ------------------------------------------ habits list rows
    // Scrollable grouped habits widget (v1.3.2): the launcher
    // scrolls a RemoteViews ListView whose rows are these bitmaps —
    // a fixed header (week range + weekday letters), then per
    // in-app group (عادی/صبح/شب) a coloured group header row and
    // one row per habit on that group's tinted background, like
    // the in-app category colours. Row geometry matches the old
    // full-card widget: name block 5/12, day columns 1/12 each,
    // Saturday leftmost -> Friday rightmost, today highlighted.

    static final int HABITS_ROW_DP = 44;
    static final int HABITS_GROUP_DP = 32;

    static String habitsGroupLabel(String category) {
        if ("morning".equals(category)) return "عادات صبح";
        if ("night".equals(category)) return "عادات شب";
        return "عادات عادی";
    }

    static int habitsGroupColor(String category) {
        // In-app GOOD_CATEGORIES hex values.
        if ("morning".equals(category)) return Color.parseColor("#F59E0B");
        if ("night".equals(category)) return Color.parseColor("#8B5CF6");
        return Color.parseColor("#3B82F6");
    }

    /**
     * Header strip bitmap (v1.3.4 minimal): Jalali week range on
     * the left, weekday letters over their columns, today in
     * white with a small dot under it. Transparent — the card
     * background drawable shows through.
     */
    static Bitmap habitsHeader(Context context, int widthDp) {
        Board board = new Board(context, widthDp, HABITS_HEADER_DP, true);
        float padX = HABITS_PAD_X_DP;
        float innerW = board.w - padX * 2;
        float nameW = innerW * 5f / 12f;
        float cellW = innerW / 12f;
        float daysLeft = padX + nameW;
        LocalDate[] days = habitsWeekDates();
        LocalDate today = LocalDate.now();
        // Clean, readable header (v1.3.5): «۲۱ تا ۲۷ آذر» in bold
        // white on the left; weekday letters ش ی د س چ پ ج bold,
        // bright and centred exactly over their day circles,
        // today pure white with a blue dot beneath.
        // Text centred on y=23 by real font metrics, with clear
        // padding above the tallest glyph (آ) and below the
        // descenders; today dot sits under the letters at y=38.
        float textCentreY = 23f;
        Paint range = board.text(16f, Color.WHITE, true);
        board.left(
            board.fit(habitsWeekLabel(days), nameW + cellW, range),
            padX,
            board.baselineFor(textCentreY, range),
            range
        );
        for (int col = 0; col < 7; col++) {
            boolean isToday = days[col].equals(today);
            Paint letter = board.text(
                15f,
                isToday ? Color.WHITE : alpha(Color.WHITE, 185),
                true
            );
            float cx = daysLeft + cellW * (col + 0.5f);
            board.centre(
                HABIT_DAY_LETTERS[col],
                cx,
                board.baselineFor(textCentreY, letter),
                letter
            );
            if (isToday) {
                Paint dot = board.paint;
                dot.reset();
                dot.setAntiAlias(true);
                dot.setColor(Color.parseColor("#60A5FA"));
                board.canvas.drawCircle(cx, 38f, 2.6f, dot);
            }
        }
        return board.bitmap;
    }

    /**
     * Group header row (v1.3.4): minimal — a white divider line
     * separating the groups, the group name in its in-app colour
     * with a small colour dot. No tinted band (that read as
     * bookish); the card stays clean dark.
     */
    static Bitmap habitsGroupRow(
        Context context,
        String category,
        int widthDp,
        boolean first
    ) {
        Board board = new Board(context, widthDp, HABITS_GROUP_DP, true);
        int group = habitsGroupColor(category);
        if (!first) {
            Paint line = board.paint;
            line.reset();
            line.setAntiAlias(true);
            line.setColor(alpha(Color.WHITE, 200));
            line.setStrokeWidth(1.4f);
            line.setStrokeCap(Paint.Cap.ROUND);
            board.canvas.drawLine(
                HABITS_PAD_X_DP,
                1.2f,
                board.w - HABITS_PAD_X_DP,
                1.2f,
                line
            );
        }
        Paint label = board.text(13.5f, brighten(group), true);
        String text = habitsGroupLabel(category);
        float labelW = board.measure(text, label);
        float right = board.w - HABITS_PAD_X_DP;
        board.right(text, right, board.h / 2 + 7, label);
        Paint dot = board.paint;
        dot.reset();
        dot.setAntiAlias(true);
        dot.setColor(group);
        board.canvas.drawCircle(
            right - labelW - 10,
            board.h / 2 + 2.5f,
            3.4f,
            dot
        );
        return board.bitmap;
    }

    /**
     * One habit row (v1.3.5): the habit's REAL in-app
     * Lucide icon stroked in the GROUP colour inside a soft tinted
     * circle, full name, then the 7 day circles Saturday->Friday,
     * all in the group colour on true black; today whisper band.
     */
    static Bitmap habitsRow(
        Context context,
        JSONObject item,
        int widthDp
    ) {
        Board board = new Board(context, widthDp, HABITS_ROW_DP, true);
        float padX = HABITS_PAD_X_DP;
        float innerW = board.w - padX * 2;
        float nameW = innerW * 5f / 12f;
        float cellW = innerW / 12f;
        float daysLeft = padX + nameW;
        float cy = board.h / 2;
        LocalDate[] days = habitsWeekDates();
        LocalDate today = LocalDate.now();

        // Today column whisper band.
        for (int col = 0; col < 7; col++) {
            if (days[col].equals(today)) {
                Paint band = board.paint;
                band.reset();
                band.setAntiAlias(true);
                band.setColor(alpha(Color.WHITE, 14));
                board.roundRect(
                    daysLeft + cellW * col + 1.5f,
                    3,
                    daysLeft + cellW * (col + 1) - 1.5f,
                    board.h - 3,
                    10,
                    band
                );
            }
        }

        // GROUP colour only (v1.3.5, his words: «همه عادت های صبح
        // زرده، اینجا هم زرد کن»): icon, circles and connectors
        // all share the in-app group colour — عادی blue, صبح
        // yellow/amber, شب violet. Per-habit colours are ignored.
        String category = item.optString("category", "normal");
        if (!"morning".equals(category) && !"night".equals(category)) {
            category = "normal";
        }
        int color = habitsGroupColor(category);
        JSONObject logs = item.optJSONObject("logs");
        boolean[] done = new boolean[7];
        for (int col = 0; col < 7; col++) {
            done[col] = logs != null &&
                logs.optBoolean(habitsDateKey(days[col]));
        }

        // Real habit icon in a soft circle of the habit colour.
        float chipR = Math.min(15f, nameW * 0.17f);
        float chipCx = padX + chipR;
        Paint chipPaint = board.paint;
        chipPaint.reset();
        chipPaint.setAntiAlias(true);
        chipPaint.setColor(alpha(color, 40));
        board.canvas.drawCircle(chipCx, cy, chipR, chipPaint);
        drawHabitIcon(
            board,
            item.optString("icon", "Star"),
            chipCx,
            cy,
            chipR * 1.15f,
            brighten(color)
        );
        float nameLeft = padX + chipR * 2 + 9;
        drawHabitName(
            board,
            item.optString("name"),
            nameLeft,
            cy,
            Math.max(24, daysLeft - nameLeft - 6),
            board.h
        );

        float radius = Math.max(6f, Math.min(cellW * 0.36f, 13.5f));
        Paint line = board.paint;
        line.reset();
        line.setAntiAlias(true);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeWidth(Math.max(2f, radius * 0.32f));
        line.setColor(alpha(color, 200));
        for (int col = 0; col < 6; col++) {
            if (done[col] && done[col + 1]) {
                board.canvas.drawLine(
                    daysLeft + cellW * (col + 0.5f),
                    cy,
                    daysLeft + cellW * (col + 1.5f),
                    cy,
                    line
                );
            }
        }
        for (int col = 0; col < 7; col++) {
            float cx = daysLeft + cellW * (col + 0.5f);
            Paint circle = board.paint;
            circle.reset();
            circle.setAntiAlias(true);
            if (done[col]) {
                circle.setColor(color);
                board.canvas.drawCircle(cx, cy, radius, circle);
                circle.setStyle(Paint.Style.STROKE);
                circle.setStrokeWidth(Math.max(1.6f, radius * 0.3f));
                circle.setStrokeCap(Paint.Cap.ROUND);
                circle.setStrokeJoin(Paint.Join.ROUND);
                circle.setColor(Color.WHITE);
                Path check = new Path();
                check.moveTo(cx - radius * 0.42f, cy + radius * 0.02f);
                check.lineTo(cx - radius * 0.12f, cy + radius * 0.34f);
                check.lineTo(cx + radius * 0.45f, cy - radius * 0.36f);
                board.canvas.drawPath(check, circle);
                circle.setStyle(Paint.Style.FILL);
            } else {
                boolean future = days[col].isAfter(today);
                circle.setStyle(Paint.Style.STROKE);
                circle.setStrokeWidth(1.6f);
                circle.setColor(alpha(color, future ? 70 : 130));
                board.canvas.drawCircle(cx, cy, radius - 0.8f, circle);
                circle.setStyle(Paint.Style.FILL);
                circle.setColor(alpha(color, future ? 18 : 34));
                board.canvas.drawCircle(cx, cy, radius - 0.8f, circle);
            }
        }
        return board.bitmap;
    }

    /** Stroke the habit's Lucide icon (24 grid) centred at cx,cy. */
    private static void drawHabitIcon(
        Board board,
        String iconKey,
        float cx,
        float cy,
        float size,
        int color
    ) {
        Paint p = board.paint;
        p.reset();
        p.setAntiAlias(true);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(2f);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeJoin(Paint.Join.ROUND);
        p.setColor(color);
        float scale = size / 24f;
        board.canvas.save();
        board.canvas.translate(cx - size / 2, cy - size / 2);
        board.canvas.scale(scale, scale);
        for (String d : HabitIcons.paths(iconKey)) {
            try {
                Path path =
                    androidx.core.graphics.PathParser
                        .createPathFromPathData(d);
                if (path != null) board.canvas.drawPath(path, p);
            } catch (Exception ignored) {
                // a bad path never breaks the widget
            }
        }
        board.canvas.restore();
        p.setStyle(Paint.Style.FILL);
    }

    private static void drawHabitName(
        Board board,
        String name,
        float left,
        float cy,
        float availW,
        float rowH
    ) {
        if (name == null || name.isEmpty()) return;
        float size = Math.min(Math.max(rowH * 0.36f, 6f), 17f);
        Paint text = board.text(size, alpha(Color.WHITE, 235), false);
        while (size > 6f && board.measure(name, text) > availW) {
            size -= 0.5f;
            text = board.text(size, alpha(Color.WHITE, 235), false);
        }
        if (board.measure(name, text) <= availW) {
            board.left(name, left, cy + size * 0.36f, text);
            return;
        }
        // Wrap by words; if the lines would overflow the row,
        // shrink until they fit inside it.
        List<String> lines = wrapWords(board, name, availW, text);
        while (
            size > 5f && lines.size() * size * 1.22f > rowH - 1
        ) {
            size -= 0.5f;
            text = board.text(size, alpha(Color.WHITE, 235), false);
            lines = wrapWords(board, name, availW, text);
        }
        float lineH = size * 1.22f;
        float firstBaseline =
            cy - (lines.size() - 1) * lineH / 2 + size * 0.36f;
        for (int i = 0; i < lines.size(); i++) {
            board.left(lines.get(i), left, firstBaseline + i * lineH, text);
        }
    }

    private static List<String> wrapWords(
        Board board,
        String name,
        float availW,
        Paint text
    ) {
        List<String> lines = new ArrayList<>();
        String current = "";
        for (String word : name.trim().split("\\s+")) {
            String candidate = current.isEmpty() ? word : current + " " + word;
            if (current.isEmpty() || board.measure(candidate, text) <= availW) {
                current = candidate;
            } else {
                lines.add(current);
                current = word;
            }
        }
        if (!current.isEmpty()) lines.add(current);
        if (lines.isEmpty()) lines.add(name);
        return lines;
    }

    // ------------------------------------------------------------ calendar

    private static final String[] MONTHS_EN = {
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
    };

    /**
     * Aurora card for the calendar/clock widget: the deep-violet
     * trade scheme blending diagonally into teal, with violet,
     * fuchsia and teal glows (the approved preview design).
     */
    private static void calendarBackground(Board board) {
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
                w,
                h * 0.55f,
                new int[] {
                    Color.parseColor("#1B1035"),
                    Color.parseColor("#2A1454"),
                    Color.parseColor("#123A4D"),
                    Color.parseColor("#0D2B3A"),
                },
                new float[] {0f, 0.38f, 0.78f, 1f},
                Shader.TileMode.CLAMP
            )
        );
        board.canvas.drawRect(0, 0, w, h, p);
        p.setShader(null);

        glow(board, w * 0.88f, -h * 0.25f, w * 0.55f, "#A855F7", 84);
        glow(board, w * 0.06f, h * 1.18f, w * 0.5f, "#2DD4BF", 58);
        glow(board, w * 0.52f, h * 1.3f, w * 0.42f, "#EC4899", 38);
        ribbon(board, h * 0.34f, "#8B5CF6", 22);
        ribbon(board, h * 0.52f, "#2DD4BF", 16);

        // Hairline border.
        p.reset();
        p.setAntiAlias(true);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1f);
        p.setColor(alpha(Color.WHITE, 46));
        board.canvas.drawRoundRect(
            new RectF(0.5f, 0.5f, w - 0.5f, h - 0.5f),
            26,
            26,
            p
        );
        p.setStyle(Paint.Style.FILL);
    }

    /** Largest size ≤ start at which every text fits availW. */
    private static float fitSize(
        Board board,
        float start,
        float min,
        float availW,
        boolean bold,
        String... texts
    ) {
        float size = start;
        while (size > min) {
            Paint p = board.text(size, Color.WHITE, bold);
            boolean fits = true;
            for (String text : texts) {
                if (board.measure(text, p) > availW) {
                    fits = false;
                    break;
                }
            }
            if (fits) break;
            size -= 0.5f;
        }
        return Math.max(min, size);
    }

    /**
     * تقویم (calendar/clock) widget, 5×2 for the top of the home
     * screen: big clock in the centre, Jalali date on the right
     * (Persian weekday in soft fuchsia, «۲۵ آذر ۱۴۰۵»), Gregorian
     * date on the left (English weekday in soft cyan,
     * «16 Dec 2026») — no labels under any of them. The time is
     * the device's own local time (ZoneId.systemDefault), exactly
     * what the phone's status bar shows. The digits are a
     * TextClock in the layout (launcher-redrawn every minute,
     * never lagging); this bitmap carries the card + dates and
     * the shared refresh rolls the dates over at midnight. Every size is derived from the placed
     * width/height and shrunk until it measures inside its block —
     * nothing clips or overlaps at 5×2 or when resized.
     * The widget's settings can hide the Jalali date, the
     * Gregorian date and/or the clock (the TextClock itself is
     * hidden by CalendarWidget; here a hidden clock frees its
     * centre room for the date blocks).
     */
    static Bitmap calendar(Context context, int widthDp, int heightDp) {
        return calendar(context, widthDp, heightDp, true, true, true);
    }

    static Bitmap calendar(
        Context context,
        int widthDp,
        int heightDp,
        boolean showJalali,
        boolean showGregorian,
        boolean showClock
    ) {
        Board board = new Board(context, widthDp, heightDp);
        calendarBackground(board);
        float w = board.w;
        float h = board.h;
        float cy = h / 2;

        ZonedDateTime now = Instant.now().atZone(ZoneId.systemDefault());
        LocalDate today = now.toLocalDate();
        String clock = HH_MM.format(now);
        int[] jalali = toJalaali(
            today.getYear(),
            today.getMonthValue(),
            today.getDayOfMonth()
        );
        int jsWeekday = today.getDayOfWeek().getValue() % 7;
        String faWeekday = WEEKDAYS_FA[jsWeekday];
        String faDate = WidgetData.digits(
            jalali[2] + " " + JALALI_MONTHS_FA[jalali[1] - 1] + " " + jalali[0],
            false
        );
        String enName = today.getDayOfWeek().name();
        String enWeekday =
            enName.substring(0, 1) + enName.substring(1).toLowerCase();
        String enDate = today.getDayOfMonth() + " " +
            MONTHS_EN[today.getMonthValue() - 1] + " " + today.getYear();

        float padX = Math.max(10f, Math.min(28f, w * 0.05f));
        float gap = w < 300 ? 6f : 10f;

        // Centre clock: the dominant element, as large as the
        // height allows (~50% of it), never wider than 40% of the
        // card so both (shrunken) date blocks keep room.
        float clockSize = fitSize(
            board,
            Math.min(h * 0.5f, 72f),
            20f,
            w * 0.4f,
            true,
            clock
        );
        Paint clockPaint = board.text(clockSize, Color.WHITE, true);
        float clockW = showClock ? board.measure(clock, clockPaint) : 0;
        float sideAvail = w / 2 - clockW / 2 - padX - gap;

        float dateSize = fitSize(
            board,
            Math.max(
                11f,
                Math.min(showClock ? 17f : 22f, h * (showClock ? 0.135f : 0.18f))
            ),
            7.5f,
            sideAvail,
            true,
            faDate,
            enDate
        );
        float weekdaySize = fitSize(
            board,
            dateSize * 0.8f,
            7.5f,
            sideAvail,
            false,
            faWeekday,
            enWeekday
        );

        // Weekday + date block, vertically centred (no label line).
        float lineGap = dateSize * 0.55f;
        float blockH = weekdaySize * 0.75f + lineGap + dateSize * 0.75f;
        float weekdayBaseline = cy - blockH / 2 + weekdaySize * 0.75f;
        float dateBaseline = weekdayBaseline + lineGap + dateSize * 0.75f;

        // Left: Gregorian.
        if (showGregorian) board.left(
            enWeekday,
            padX,
            weekdayBaseline,
            board.text(
                weekdaySize,
                Color.parseColor("#A5F3FC"),
                false
            )
        );
        if (showGregorian) board.left(
            enDate,
            padX,
            dateBaseline,
            board.text(dateSize, Color.WHITE, true)
        );

        // Right: Jalali.
        if (showJalali) board.right(
            faWeekday,
            w - padX,
            weekdayBaseline,
            board.text(
                weekdaySize,
                Color.parseColor("#F0ABFC"),
                false
            )
        );
        if (showJalali) board.right(
            faDate,
            w - padX,
            dateBaseline,
            board.text(dateSize, Color.WHITE, true)
        );

        // Centre clock digits are NOT drawn into the bitmap any
        // more: they are a TextClock in the RemoteViews layout,
        // redrawn by the launcher itself every minute. A bitmap
        // clock is only as fresh as the last time Android/MIUI let
        // this app wake up — that is why it still lagged 4-5
        // minutes even with setAlarmClock (v1.2.6/1.2.7). The
        // clockSize/clockW computation above stays so both date
        // blocks keep exactly the room the TextClock occupies
        // (CalendarWidget sets its text size from
        // calendarClockSizeDp, the same formula).
        return board.bitmap;
    }

    /**
     * Text size (dp) for the calendar widget's TextClock: the same
     * sizing the bitmap clock used — as large as the height allows
     * (~50% of it, cap 72dp), shrunk until the widest "00:00" fits
     * 40% of the card width.
     */
    static float calendarClockSizeDp(
        Context context,
        int widthDp,
        int heightDp
    ) {
        float w = Math.max(120, widthDp);
        float h = Math.max(80, heightDp);
        float size = Math.min(h * 0.5f, 72f);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setTypeface(typeface(context, true));
        while (size > 20f) {
            paint.setTextSize(size);
            if (paint.measureText("00:00") <= w * 0.4f) break;
            size -= 0.5f;
        }
        return Math.max(20f, size);
    }
}
