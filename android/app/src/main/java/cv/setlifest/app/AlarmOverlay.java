package cv.setlifest.app;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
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
 * Full-screen timer/pomodoro ring page drawn as a
 * SYSTEM_ALERT_WINDOW overlay.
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
    private final JSONObject item;
    private final boolean fa;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private AlarmOverlay(Context context, JSONObject item) {
        this.context = context.getApplicationContext();
        this.item = item;
        this.windowManager = (WindowManager) this.context.getSystemService(
            Context.WINDOW_SERVICE
        );
        fa = !"en".equals(item.optString("lang", "fa"));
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
        windowManager.addView(rootView, params);
        // Auto-stop with the ring after 2 minutes: never leave
        // an overlay (or a ringing timer) stuck on screen.
        handler.postDelayed(AlarmOverlay::hide, 2 * 60_000L);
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

        View spacer = new View(context);
        root.addView(
            spacer,
            new LinearLayout.LayoutParams(1, 0, 1f)
        );

        // Big circular dismiss button, bottom.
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
        dismiss.setOnClickListener(v -> onDismiss());
        root.addView(dismiss);
        return frame;
    }

    private void onDismiss() {
        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.setAction(AlarmReceiver.ACTION_DISMISS);
        intent.putExtra("item", item.toString());
        context.sendBroadcast(intent);
        hide();
    }
}
