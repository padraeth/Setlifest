package cv.setlifest.app;

import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;

import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SetlifestNativePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Push fresh RemoteViews to every placed widget: after an app
        // update the launcher may still hold views built against the
        // old APK ("Can't load widget"); opening the app once heals
        // them in place.
        // Widget refresh is deferred past the first frame so a
        // widget tap / cold start paints the app immediately.
        new android.os.Handler(android.os.Looper.getMainLooper())
            .postDelayed(() -> WidgetData.refreshAll(this), 900);
        applySystemBarInsets();
        handleIntent(getIntent());
    }

    /**
     * Flush the web app's data the moment the app leaves the
     * foreground, before Android can kill the process in the
     * background: the page writes its state to localStorage and
     * flushes the IndexedDB mirror (window.__setlifestFlush).
     */
    @Override
    protected void onPause() {
        super.onPause();
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge()
                    .getWebView()
                    .evaluateJavascript(
                        "window.__setlifestFlush && window.__setlifestFlush()",
                        null
                    );
            }
        } catch (Exception ignored) {
            // page not loaded yet: nothing to flush
        }
    }

    private long lastWidgetRefreshAt = 0;

    @Override
    public void onResume() {
        super.onResume();
        // Re-arm the widgets' minute chain when the app comes
        // forward, but throttled and deferred: redrawing every
        // widget on every resume made warm opens feel slow.
        long now = System.currentTimeMillis();
        if (now - lastWidgetRefreshAt < 60000) return;
        lastWidgetRefreshAt = now;
        new android.os.Handler(android.os.Looper.getMainLooper())
            .postDelayed(() -> WidgetData.refreshAll(this), 900);
    }

    /**
     * Phone Back: ask the web app to step back one screen (section,
     * sub-page, modal, AI chat). Only when the app is already on
     * its main home screen (handler returns false, or the page has
     * not loaded yet) does Back leave — and then it minimises to
     * the launcher instead of killing the app.
     */
    @Override
    public void onBackPressed() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge()
                    .getWebView()
                    .evaluateJavascript(
                        "!!(window.__setlifestBack && window.__setlifestBack())",
                        value -> {
                            if (!"true".equals(value)) {
                                moveTaskToBack(true);
                            }
                        }
                    );
                return;
            }
        } catch (Exception ignored) {
            // fall through to minimising
        }
        moveTaskToBack(true);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    /**
     * Edge-to-edge draws the WebView under the status and navigation
     * bars; pad the content by the real system-bar insets so the app
     * header sits below the clock/notifications and the bottom nav
     * above the gesture bar, on every phone. The padded strip keeps
     * the app's own background colour, so it reads as part of the app.
     */
    private void applySystemBarInsets() {
        View content = findViewById(android.R.id.content);
        if (content == null) return;
        content.setBackgroundColor(Color.parseColor("#06080D"));
        WindowInsetsControllerCompat controller =
            new WindowInsetsControllerCompat(getWindow(), content);
        // White status/navigation icons on the dark app background.
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(false);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
            Insets bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars()
            );
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return insets;
        });
        ViewCompat.requestApplyInsets(content);
    }

    /**
     * Widget taps arrive as a "section" extra; the Google sign-in
     * return arrives as the cv.setlifest.app://oauth2redirect deep
     * link (see client/public/oauth-callback.html). Both are stored /
     * forwarded to the web app, which may not be listening yet on a
     * cold start — the launch section is also kept in prefs for the
     * app to pick up when it mounts.
     */
    private void handleIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        String scheme = data != null ? data.getScheme() : null;
        // Google sign-in returns: the legacy cv.setlifest.app://
        // bounce, or the authorization-code return on the Android
        // OAuth client's reversed-client-ID scheme
        // (com.googleusercontent.apps.<id>:/oauth2redirect).
        if (
            data != null &&
            ("cv.setlifest.app".equals(scheme) ||
                (scheme != null &&
                    scheme.startsWith("com.googleusercontent.apps.")))
        ) {
            // Kept in prefs too: on a cold start the web app is not
            // listening yet, so it picks the return up when it mounts.
            WidgetData.prefs(this)
                .edit()
                .putString(WidgetData.KEY_GOOGLE_RETURN, data.toString())
                .apply();
            SetlifestNativePlugin.emitGoogleAuthReturn(data.toString());
            return;
        }
        String section = intent.getStringExtra("section");
        if (section != null && !section.isEmpty()) {
            WidgetData.prefs(this)
                .edit()
                .putString(WidgetData.KEY_LAUNCH_SECTION, section)
                .apply();
            SetlifestNativePlugin.emitOpenSection(section);
        }
    }
}
