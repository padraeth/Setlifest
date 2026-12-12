package cv.setlifest.app;

import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * The bridge between the web app and the Android shell:
 *  - widget snapshot pushes + pending widget actions (see WidgetData),
 *  - opening a URL in the system browser (Google sign-in cannot run
 *    inside the app WebView — Google blocks embedded webviews — so the
 *    app opens the sign-in page in the real browser and Google returns
 *    through the cv.setlifest.app://oauth2redirect deep link),
 *  - the section a widget tap asked for.
 */
@CapacitorPlugin(name = "SetlifestNative")
public class SetlifestNativePlugin extends Plugin {

    private static SetlifestNativePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    static void emitOpenSection(String section) {
        if (instance == null || section == null) return;
        JSObject data = new JSObject();
        data.put("section", section);
        instance.notifyListeners("openSection", data);
    }

    static void emitGoogleAuthReturn(String url) {
        if (instance == null || url == null) return;
        JSObject data = new JSObject();
        data.put("url", url);
        instance.notifyListeners("googleAuthReturn", data);
    }

    /** The web app's widget snapshot (JSON string) -> redraw widgets. */
    @PluginMethod
    public void setWidgetData(PluginCall call) {
        String raw = call.getString("data");
        if (raw == null) {
            call.reject("data is required");
            return;
        }
        try {
            WidgetData.write(getContext(), new JSONObject(raw));
        } catch (JSONException e) {
            call.reject("data must be JSON");
            return;
        }
        WidgetData.refreshAll(getContext());
        call.resolve();
    }

    /** Actions queued by widget taps while the app was closed. */
    @PluginMethod
    public void getPendingActions(PluginCall call) {
        JSObject result = new JSObject();
        result.put("actions", WidgetData.pendingJson(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void clearPendingActions(PluginCall call) {
        WidgetData.clearPending(getContext());
        call.resolve();
    }

    /** Open a URL in the system browser (Google sign-in). */
    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("url must be http(s)");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    /** Google sign-in return URL kept from a cold start, if any. */
    @PluginMethod
    public void getGoogleAuthReturn(PluginCall call) {
        String url = WidgetData.prefs(getContext())
            .getString(WidgetData.KEY_GOOGLE_RETURN, null);
        WidgetData.prefs(getContext())
            .edit()
            .remove(WidgetData.KEY_GOOGLE_RETURN)
            .apply();
        JSObject result = new JSObject();
        result.put("url", url == null ? "" : url);
        call.resolve(result);
    }

    /** Section requested by a widget tap before the app was ready. */
    @PluginMethod
    public void getLaunchSection(PluginCall call) {
        String section = WidgetData.prefs(getContext())
            .getString(WidgetData.KEY_LAUNCH_SECTION, null);
        WidgetData.prefs(getContext())
            .edit()
            .remove(WidgetData.KEY_LAUNCH_SECTION)
            .apply();
        JSObject result = new JSObject();
        result.put("section", section == null ? "" : section);
        call.resolve(result);
    }
}
