package cv.setlifest.app;

import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Random;

/**
 * Full-screen ring page drawn as a SYSTEM_ALERT_WINDOW overlay.
 *
 * Research (Fossify Clock, AOSP DeskClock, Brutus, bring-to-front
 * plugins): full-screen-intent notifications are downgraded to a
 * heads-up banner while the phone is unlocked, and MIUI/HyperOS
 * additionally gates background activity launches behind its own
 * pop-up toggle, so startActivity can be silently swallowed even
 * with every permission row green. The one mechanism that always
 * lands over another app (Telegram included) is the overlay
 * permission the user already granted: a TYPE_APPLICATION_OVERLAY
 * window drawn by the ring service. AlarmActivity is still
 * launched too (it owns the lock-screen case); when it comes up
 * it hides this overlay, so only one page is ever visible.
 */
public class AlarmOverlay {

    private static AlarmOverlay current;

    private final Context context;
    private final WindowManager windowManager;
    private View rootView;
    private JSONObject item;
    private boolean fa = true;
    private String challenge = "none";
    private String expectedAnswer = "";
    private boolean challengeShown = false;
    private EditText input;
    private TextView errorText;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private AlarmOverlay(Context context, JSONObject item) {
        this.context = context.getApplicationContext();
        this.item = item;
        this.windowManager = (WindowManager) this.context.getSystemService(
            Context.WINDOW_SERVICE
        );
        fa = !"en".equals(item.optString("lang", "fa"));
        challenge = item.optString("challenge", "none");
        if (!"wake".equals(item.optString("kind"))) challenge = "none";
    }

    static boolean canShow(Context context) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(context);
    }

    static void show(Context context, JSONObject item) {
        if (!canShow(context)) return;
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                if (current != null) current.removeView();
                current = new AlarmOverlay(context, item);
                current.attach();
            } catch (Exception ignored) {
                current = null;
            }
        });
    }

    static void hide() {
        new Handler(Looper.getMainLooper()).post(() -> {
            if (current != null) {
                current.removeView();
                current = null;
            }
        });
    }

    private void attach() {
        rootView = buildUi();
        int type = Build.VERSION.SDK_INT >= 26
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            type,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN |
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON |
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.START;
        params.softInputMode =
            WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        windowManager.addView(rootView, params);
        // Auto-stop with the ring after 2 minutes: never leave
        // an overlay (or a ringing alarm) stuck on screen.
        handler.postDelayed(AlarmOverlay::hide, 2 * 60_000L);
    }

    private void swapView(View next) {
        if (rootView == null) return;
        WindowManager.LayoutParams params =
            (WindowManager.LayoutParams) rootView.getLayoutParams();
        try {
            windowManager.removeView(rootView);
        } catch (Exception ignored) {}
        rootView = next;
        try {
            windowManager.addView(rootView, params);
        } catch (Exception ignored) {}
        // Challenge phase gets its own generous window.
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(AlarmOverlay::hide, 30 * 60_000L);
    }

    private void removeView() {
        handler.removeCallbacksAndMessages(null);
        if (rootView != null) {
            try {
                windowManager.removeView(rootView);
            } catch (Exception ignored) {}
            rootView = null;
        }
    }

    private int dp(int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }

    private TextView text(String value, float sizeSp, int color, boolean bold) {
        TextView view = new TextView(context);
        view.setText(value);
        view.setTextSize(sizeSp);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(Typeface.DEFAULT_BOLD);
        return view;
    }

    private View buildUi() {
        FrameLayout frame = new FrameLayout(context);
        frame.setBackgroundColor(Color.parseColor("#06080D"));

        // User-chosen background photo, full-screen, dimmed so the
        // clock and challenge stay readable.
        try {
            java.io.File bg = new java.io.File(
                context.getFilesDir(),
                "alarm-background.jpg"
            );
            if (bg.exists() && bg.length() > 0) {
                Bitmap bitmap = BitmapFactory.decodeFile(bg.getPath());
                if (bitmap != null) {
                    ImageView image = new ImageView(context);
                    image.setImageBitmap(bitmap);
                    image.setScaleType(ImageView.ScaleType.CENTER_CROP);
                    frame.addView(
                        image,
                        new FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.MATCH_PARENT,
                            FrameLayout.LayoutParams.MATCH_PARENT
                        )
                    );
                    View dim = new View(context);
                    dim.setBackgroundColor(Color.argb(140, 0, 0, 0));
                    frame.addView(
                        dim,
                        new FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.MATCH_PARENT,
                            FrameLayout.LayoutParams.MATCH_PARENT
                        )
                    );
                }
            }
        } catch (Exception ignored) {
            // plain dark background
        }

        LinearLayout root = new LinearLayout(context);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setPadding(dp(28), dp(48), dp(28), dp(36));
        frame.addView(
            root,
            new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        );

        String clock = item.optString("time", "");
        if (clock.isEmpty()) {
            clock = new SimpleDateFormat("HH:mm", Locale.US).format(new Date());
        }
        root.addView(text(clock, 72, Color.WHITE, true));

        TextView title = text(
            AlarmScheduler.titleFor(item),
            24,
            Color.parseColor("#93C5FD"),
            true
        );
        title.setPadding(0, dp(8), 0, dp(20));
        root.addView(title);

        // Challenge appears only after the dismiss circle is tapped
        // (which stops the sound first).
        if (challengeShown && !"none".equals(challenge)) {
            root.addView(buildChallenge());
            errorText = text("", 15, Color.parseColor("#F87171"), true);
            errorText.setPadding(0, dp(10), 0, dp(6));
            root.addView(errorText);
            Button done = new Button(context);
            done.setText(fa ? "ثبت و خاموش کردن" : "Submit & dismiss");
            done.setTextSize(18);
            done.setTextColor(Color.WHITE);
            done.setTypeface(Typeface.DEFAULT_BOLD);
            GradientDrawable doneBg = new GradientDrawable();
            doneBg.setColor(Color.parseColor("#1D4ED8"));
            doneBg.setCornerRadius(dp(28));
            done.setBackground(doneBg);
            LinearLayout.LayoutParams doneParams =
                new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(60)
                );
            doneParams.topMargin = dp(16);
            done.setLayoutParams(doneParams);
            done.setOnClickListener(v -> onDismiss());
            root.addView(done);
            return frame;
        }

        View spacer = new View(context);
        root.addView(
            spacer,
            new LinearLayout.LayoutParams(1, 0, 1f)
        );

        // Big beautiful circular / crescent dismiss button, bottom.
        Button dismiss = new Button(context);
        dismiss.setText(fa ? "خاموش\nکردن" : "Dismiss");
        dismiss.setTextSize(24);
        dismiss.setTextColor(Color.WHITE);
        dismiss.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable circle = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] {
                Color.parseColor("#3B82F6"),
                Color.parseColor("#1E3A8A")
            }
        );
        circle.setShape(GradientDrawable.OVAL);
        circle.setStroke(dp(3), Color.parseColor("#93C5FD"));
        dismiss.setBackground(circle);
        dismiss.setElevation(dp(12));
        LinearLayout.LayoutParams dismissParams = new LinearLayout.LayoutParams(
            dp(168),
            dp(168)
        );
        dismissParams.gravity = Gravity.CENTER_HORIZONTAL;
        dismissParams.bottomMargin = dp(28);
        dismiss.setLayoutParams(dismissParams);
        dismiss.setOnClickListener(v -> onDismissCircle());
        root.addView(dismiss);
        return frame;
    }

    private void onDismissCircle() {
        // Stop the sound first, then go to writing/challenge.
        sendAction(AlarmReceiver.ACTION_STOP_SOUND);
        if ("none".equals(challenge)) {
            sendAction(AlarmReceiver.ACTION_DISMISS);
            hide();
            return;
        }
        challengeShown = true;
        swapView(buildUi());
        if (input != null) input.requestFocus();
    }

    private View buildChallenge() {
        LinearLayout box = new LinearLayout(context);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        String difficulty = item.optString("difficulty", "medium");
        Random random = new Random();

        TextView prompt;
        if ("math".equals(challenge)) {
            int a;
            int b;
            String shown;
            if ("easy".equals(difficulty)) {
                a = 2 + random.nextInt(18);
                b = 2 + random.nextInt(18);
                if (random.nextBoolean()) {
                    shown = Math.max(a, b) + " − " + Math.min(a, b);
                    expectedAnswer = String.valueOf(Math.abs(a - b));
                } else {
                    shown = a + " + " + b;
                    expectedAnswer = String.valueOf(a + b);
                }
            } else if ("hard".equals(difficulty)) {
                a = 12 + random.nextInt(18);
                b = 3 + random.nextInt(7);
                shown = a + " × " + b;
                expectedAnswer = String.valueOf(a * b);
            } else {
                a = 23 + random.nextInt(67);
                b = 17 + random.nextInt(63);
                if (random.nextBoolean()) {
                    shown = Math.max(a, b) + " − " + Math.min(a, b);
                    expectedAnswer = String.valueOf(Math.abs(a - b));
                } else {
                    shown = a + " + " + b;
                    expectedAnswer = String.valueOf(a + b);
                }
            }
            prompt = text(
                (fa ? "حل کن: " : "Solve: ") + shown,
                26,
                Color.WHITE,
                true
            );
            box.addView(prompt);
            input = makeInput(true);
            box.addView(input);
        } else if ("phrase".equals(challenge)) {
            String[] phrases;
            if ("easy".equals(difficulty)) {
                phrases = fa
                    ? new String[] { "بیدار شدم", "بلند می شم", "صبح بخیر" }
                    : new String[] {
                        "I am awake",
                        "Time to get up",
                        "Good morning"
                    };
            } else if ("hard".equals(difficulty)) {
                phrases = fa
                    ? new String[] {
                        "بیدار شدم و از تخت بلند می شم تا امروز رو قدم به قدم بسازم",
                        "خواب تموم شد و قدم اول امروز رو همین حالا با انرژی برمی دارم"
                    }
                    : new String[] {
                        "I am awake, out of bed, and ready to build today step by step",
                        "Sleep is over and the first step of today starts right now"
                    };
            } else {
                phrases = fa
                    ? new String[] {
                        "بیدار شدم و آماده شروع روزم",
                        "خواب تموم شد وقت ساختنه",
                        "قدم اول رو همین حالا برمی دارم",
                        "امروز روز منه و بلند می شم"
                    }
                    : new String[] {
                        "I am awake and ready for today",
                        "Sleep is over, time to build",
                        "First step starts right now",
                        "Today is mine and I am up"
                    };
            }
            expectedAnswer = phrases[random.nextInt(phrases.length)];
            prompt = text(
                fa ? "این جمله رو تایپ کن:" : "Type this phrase:",
                17,
                Color.parseColor("#9CA3AF"),
                false
            );
            box.addView(prompt);
            TextView phraseView = text(expectedAnswer, 21, Color.WHITE, true);
            phraseView.setPadding(0, dp(8), 0, dp(4));
            box.addView(phraseView);
            input = makeInput(false);
            box.addView(input);
        } else if ("memory".equals(challenge)) {
            int digits = "easy".equals(difficulty)
                ? 4
                : "hard".equals(difficulty)
                    ? 8
                    : 6;
            int min = (int) Math.pow(10, digits - 1);
            expectedAnswer = String.valueOf(min + random.nextInt(9 * min));
            prompt = text(
                fa ? "این کد رو حفظ کن:" : "Memorise this code:",
                17,
                Color.parseColor("#9CA3AF"),
                false
            );
            box.addView(prompt);
            TextView codeView = text(expectedAnswer, 40, Color.WHITE, true);
            codeView.setPadding(0, dp(8), 0, dp(4));
            box.addView(codeView);
            input = makeInput(true);
            input.setVisibility(View.GONE);
            box.addView(input);
            handler.postDelayed(
                () -> {
                    codeView.setText("••••••");
                    prompt.setText(fa ? "کد چی بود؟" : "What was the code?");
                    input.setVisibility(View.VISIBLE);
                    input.requestFocus();
                },
                5000
            );
        }
        return box;
    }

    private EditText makeInput(boolean numeric) {
        EditText edit = new EditText(context);
        edit.setTextSize(22);
        edit.setTextColor(Color.WHITE);
        edit.setHintTextColor(Color.parseColor("#6B7280"));
        edit.setGravity(Gravity.CENTER);
        edit.setHint(fa ? "اینجا بنویس" : "Type here");
        edit.setBackgroundColor(Color.parseColor("#11151F"));
        edit.setPadding(dp(16), dp(14), dp(16), dp(14));
        if (numeric) {
            edit.setInputType(
                InputType.TYPE_CLASS_NUMBER |
                    InputType.TYPE_NUMBER_FLAG_SIGNED
            );
        }
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.topMargin = dp(14);
        edit.setLayoutParams(params);
        return edit;
    }

    private void onDismiss() {
        if (!"none".equals(challenge)) {
            String typed = input == null
                ? ""
                : input.getText().toString().trim();
            boolean ok;
            if ("phrase".equals(challenge)) {
                ok = typed.equals(expectedAnswer.trim());
            } else {
                ok = typed.equals(expectedAnswer);
            }
            if (!ok) {
                errorText.setText(
                    fa ? "اشتباه شد، دوباره تلاش کن" : "Wrong, try again"
                );
                return;
            }
        }
        sendAction(AlarmReceiver.ACTION_DISMISS);
        hide();
    }

    private void sendAction(String action) {
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(action);
        intent.putExtra("item", item.toString());
        context.sendBroadcast(intent);
    }

}
