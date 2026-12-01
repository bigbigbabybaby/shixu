package cn.shiji.health;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String INDEX = "https://" + HOST + "/index.html";
    private WebView browser;
    private DeepSeekBridge bridge;
    private MealPhotoPicker photos;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(248, 247, 240));
        getWindow().setNavigationBarColor(Color.rgb(248, 247, 240));
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        browser = new WebView(this);
        browser.setBackgroundColor(Color.rgb(248, 247, 240));
        browser.getSettings().setJavaScriptEnabled(true);
        browser.getSettings().setDomStorageEnabled(true);
        browser.getSettings().setAllowFileAccess(false);
        browser.getSettings().setAllowContentAccess(false);
        browser.setWebChromeClient(new WebChromeClient());
        browser.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                if (INDEX.equals(url)) photos.pageReady();
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority())
                        && path != null && path.matches("/[a-z0-9_-]+\\.(html|js|css)")) {
                    String type = path.endsWith(".js") ? "application/javascript"
                        : path.endsWith(".css") ? "text/css" : "text/html";
                    try {
                        return new WebResourceResponse(type, "UTF-8", getAssets().open(path.substring(1)));
                    } catch (IOException ignored) { /* Return an explicit 404 to the local page. */ }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (request.isForMainFrame() && request.hasGesture() && "https".equals(uri.getScheme())
                        && !HOST.equals(uri.getHost())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (ActivityNotFoundException ignored) { }
                }
                return true;
            }
        });
        bridge = new DeepSeekBridge(this, browser);
        browser.addJavascriptInterface(bridge, "HealthAI");
        photos = new MealPhotoPicker(this, browser, state);
        browser.addJavascriptInterface(photos, "HealthPhoto");
        setContentView(browser);
        browser.loadUrl(INDEX);
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        photos.save(state);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == MealPhotoPicker.PICK) photos.result(resultCode, data);
    }

    @Override public void onBackPressed() {
        browser.evaluateJavascript("typeof backInJournal === 'function' && backInJournal()", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override protected void onDestroy() {
        bridge.close();
        photos.close();
        browser.removeJavascriptInterface("HealthPhoto");
        browser.removeJavascriptInterface("HealthAI");
        browser.destroy();
        super.onDestroy();
    }
}
