package app.draftcoach;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Shows the Draft Coach web app and lets it read the screen after the player has agreed. */
public class MainActivity extends Activity {
    private static final int ASK_SCREEN = 1;
    private WebView web;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFF111416);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "DraftScreen");
        web.setWebViewClient(new WebViewClient() {
            // Only our own site may run in here, because pages in this view can read the captured screen.
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("https".equals(u.getScheme()) && BuildConfig.HOST.equals(u.getHost())) return false;
                if (r.isForMainFrame() && "https".equals(u.getScheme())) try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (RuntimeException ignored) { }
                return true;
            }
        });
        setContentView(web);
        if (state == null || web.restoreState(state) == null) web.loadUrl("https://" + BuildConfig.HOST + "/");
    }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == ASK_SCREEN && result == RESULT_OK && data != null)
            startForegroundService(new Intent(this, ScreenService.class).putExtra("code", result).putExtra("data", data));
    }

    /** Everything the web app can ask for. It can look, but there is nothing here that taps or types. */
    private class Bridge {
        @JavascriptInterface public void start() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 2);
                // Android shows its own question every time. On Android 14 and later the player can share only the game.
                startActivityForResult(getSystemService(MediaProjectionManager.class).createScreenCaptureIntent(), ASK_SCREEN);
            });
        }
        @JavascriptInterface public void stop() { stopService(new Intent(MainActivity.this, ScreenService.class)); }
        @JavascriptInterface public boolean running() { return ScreenService.running; }
        /** Newest picture as base64 JPEG, or an empty string when nothing new has been drawn. */
        @JavascriptInterface public String frame() { return ScreenService.takeFrame(); }
        /** Saves up to this many pictures, a few seconds apart, to Pictures/Draft Coach on the phone. */
        @JavascriptInterface public void saveSamples(int count) { ScreenService.samplesLeft = Math.max(0, Math.min(count, 60)); }
        @JavascriptInterface public int samplesLeft() { return ScreenService.samplesLeft; }
    }
}
