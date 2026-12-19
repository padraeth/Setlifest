package cv.setlifest.app;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Random;

/**
 * The full-screen ringing page, like other alarm apps: wakes the
 * screen, shows over the lock screen, big clock + label, a big
 * «خاموش کردن» (Dismiss) button and Snooze for wake alarms. When
 * the alarm has a wake challenge (math / phrase / memory, mirroring
 * the in-app overlay), Dismiss only works after solving it; Snooze
 * always works. Back does nothing — the alarm must be dealt with.
 */
public class AlarmActivity extends Activity {

    private JSONObject item;
    private boolean fa = true;
    private String challenge = "none";
    private String expectedAnswer = "";
    private EditText input;
    private TextView errorText;
    private final Handler handler = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            item = new JSONObject(getIntent().getStringExtra("item"));
        } catch (Exception e) {
            finish();
            return;
        }
        fa = !"en".equals(item.optString("lang", "fa"));
        challenge = item.optString("challenge", "none");
        if (!"wake".equals(item.optString("kind"))) challenge = "none";

        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        getWindow().addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON |
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |
                WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
        );
        if (Build.VERSION.SDK_INT >= 26) {
            KeyguardManager keyguard = (KeyguardManager) getSystemService(
                Context.KEYGUARD_SERVICE
            );
            if (keyguard != null) {
                keyguard.requestDismissKeyguard(this, null);
            }
        }
        setContentView(buildUi());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        try {
            item = new JSONObject(intent.getStringExtra("item"));
            fa = !"en".equals(item.optString("lang", "fa"));
            challenge = item.optString("challenge", "none");
            if (!"wake".equals(item.optString("kind"))) challenge = "none";
            setContentView(buildUi());
        } catch (Exception ignored) {
            // keep the current page
        }
    }

    @Override
    public void onBackPressed() {
        // The alarm page stays until dismissed or snoozed.
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private TextView text(String value, float sizeSp, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(sizeSp);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(Typeface.DEFAULT_BOLD);
        return view;
    }

    private View buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#06080D"));
        root.setPadding(dp(28), dp(40), dp(28), dp(40));

        String clock = item.optString("time", "");
        if (clock.isEmpty()) {
            clock = new SimpleDateFormat("HH:mm", Locale.US).format(new Date());
        }
        TextView clockView = text(clock, 72, Color.WHITE, true);
        root.addView(clockView);

        TextView title = text(
            AlarmScheduler.titleFor(item),
            24,
            Color.parseColor("#93C5FD"),
            true
        );
        title.setPadding(0, dp(8), 0, dp(28));
        root.addView(title);

        if (!"none".equals(challenge)) {
            root.addView(buildChallenge());
        }

        errorText = text("", 15, Color.parseColor("#F87171"), true);
        errorText.setPadding(0, dp(10), 0, dp(6));
        root.addView(errorText);

        Button dismiss = new Button(this);
        dismiss.setText(fa ? "خاموش کردن" : "Dismiss");
        dismiss.setTextSize(22);
        dismiss.setTextColor(Color.WHITE);
        dismiss.setTypeface(Typeface.DEFAULT_BOLD);
        dismiss.setBackgroundColor(Color.parseColor("#1D4ED8"));
        LinearLayout.LayoutParams dismissParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(72)
        );
        dismissParams.topMargin = dp(18);
        dismiss.setLayoutParams(dismissParams);
        dismiss.setOnClickListener(v -> onDismiss());
        root.addView(dismiss);

        if ("wake".equals(item.optString("kind"))) {
            int snoozeMin = Math.max(
                1,
                Math.min(30, item.optInt("snoozeMin", 5))
            );
            Button snooze = new Button(this);
            snooze.setText(
                fa
                    ? "چرت " + snoozeMin + " دقیقه"
                    : "Snooze " + snoozeMin + " min"
            );
            snooze.setTextSize(18);
            snooze.setTextColor(Color.WHITE);
            snooze.setBackgroundColor(Color.parseColor("#1F2937"));
            LinearLayout.LayoutParams snoozeParams =
                new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(60)
                );
            snoozeParams.topMargin = dp(14);
            snooze.setLayoutParams(snoozeParams);
            snooze.setOnClickListener(v -> {
                sendAction(AlarmReceiver.ACTION_SNOOZE);
                finish();
            });
            root.addView(snooze);
        }
        return root;
    }

    private View buildChallenge() {
        LinearLayout box = new LinearLayout(this);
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
        EditText edit = new EditText(this);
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
        finish();
    }

    private void sendAction(String action) {
        Intent intent = new Intent(this, AlarmReceiver.class);
        intent.setAction(action);
        intent.putExtra("item", item.toString());
        sendBroadcast(intent);
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
