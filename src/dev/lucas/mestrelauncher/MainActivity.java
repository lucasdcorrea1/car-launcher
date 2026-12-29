package dev.lucas.mestrelauncher;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

public class MainActivity extends Activity {
    static final String TAG = "MestreLauncher";
    private static final String HOME_PAGE = "file:///android_asset/www/index.html";

    private FrameLayout root;
    private WebView web;
    Volume volume;
    NowPlaying nowPlaying;
    Updater updater;

    private final BroadcastReceiver packageChanges = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            callPage("onAppsChanged");
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(5, 6, 15));
        setContentView(root);
        volume = new Volume(this);
        nowPlaying = new NowPlaying(this);
        updater = new Updater(this);
        createWebView();
        hideSystemBars();

        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_PACKAGE_ADDED);
        filter.addAction(Intent.ACTION_PACKAGE_REMOVED);
        filter.addAction(Intent.ACTION_PACKAGE_CHANGED);
        filter.addDataScheme("package");
        registerReceiver(packageChanges, filter);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void createWebView() {
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(5, 6, 15));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setHapticFeedbackEnabled(false);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setTextZoom(100);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setBlockNetworkLoads(true);
        web.addJavascriptInterface(new AppBridge(this), "Native");
        web.setWebChromeClient(new WebChromeClient() {
            // The default one is a big grey play button over every video that is still loading.
            @Override
            public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            // The one called before Android 7.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return true;
            }

            // Returning false here would kill the whole launcher process with the renderer.
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                Log.w(TAG, "WebView renderer gone, rebuilding (crashed=" + detail.didCrash() + ")");
                root.removeAllViews();
                view.destroy();
                createWebView();
                return true;
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(HOME_PAGE);
    }

    void callPage(String function, String... args) {
        StringBuilder call = new StringBuilder("window." + function + " && window." + function + "(");
        for (int i = 0; i < args.length; i++) {
            call.append(i == 0 ? "" : ",").append(JSONObject.quote(args[i]));
        }
        call.append(")");
        runOnUiThread(() -> {
            if (web != null) {
                web.evaluateJavascript(call.toString(), null);
            }
        });
    }

    // Deprecated since Android 11 but still honoured there, and the same call works on every version.
    private void hideSystemBars() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        callPage("onHomePressed");
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        hideSystemBars();
        callPage("onShown");
    }

    @Override
    protected void onPause() {
        callPage("onHidden");
        web.onPause();
        super.onPause();
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] answers) {
        if (request == NowPlaying.PERMISSION_REQUEST) {
            nowPlaying.resend();
        }
    }

    // A home screen has nowhere to go back to; BACK only closes what is open over it.
    @Override
    public void onBackPressed() {
        callPage("onBack");
    }

    @Override
    protected void onDestroy() {
        unregisterReceiver(packageChanges);
        volume.close();
        nowPlaying.close();
        updater.close();
        root.removeAllViews();
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
