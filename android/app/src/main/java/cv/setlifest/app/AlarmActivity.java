package cv.setlifest.app;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * The full-screen timer/pomodoro ring page: wakes the screen,
 * shows over the lock screen, big clock + title, and a big
 * circular «خاموش کردن» (Dismiss) button at the bottom. Tapping
 * it stops the sound and finishes. Back does nothing. The page
 * also closes itself at the ring's hard 2-minute auto-stop.
 */
public class AlarmActivity extends Activity {

    private JSONObject item;
    private boolean fa = true;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable autoClose = this::finish;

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
        // Activity made it up: it owns the page now (lock screen
        // included), so the overlay fallback steps aside.
        AlarmOverlay.hide();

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
        armAutoClose();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        try {
            item = new JSONObject(intent.getStringExtra("item"));
            fa = !"en".equals(item.optString("lang", "fa"));
            setContentView(buildUi());
            armAutoClose();
        } catch (Exception ignored) {
            // keep the current page
        }
    }

    /** Close with the ring's hard 2-minute auto-stop. */
    private void armAutoClose() {
        handler.removeCallbacks(autoClose);
        handler.postDelayed(autoClose, 2 * 60_000L);
    }

    @Override
    public void onBackPressed() {
        // The ring page stays until dismissed.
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
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.parseColor("#06080D"));

        LinearLayout root = new LinearLayout(this);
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

        View spacer = new View(this);
        root.addView(
            spacer,
            new LinearLayout.LayoutParams(1, 0, 1f)
        );

        // Big circular dismiss button, bottom.
        Button dismiss = new Button(this);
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
        dismiss.setOnClickListener(v -> onDismiss());
        root.addView(dismiss);
        return frame;
    }

    private void onDismiss() {
        Intent intent = new Intent(this, AlarmReceiver.class);
        intent.setAction(AlarmReceiver.ACTION_DISMISS);
        intent.putExtra("item", item.toString());
        sendBroadcast(intent);
        finish();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
