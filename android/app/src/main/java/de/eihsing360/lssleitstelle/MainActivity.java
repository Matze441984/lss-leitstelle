package de.eihsing360.lssleitstelle;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowInsets;
import android.window.OnBackInvokedDispatcher;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.widget.FrameLayout;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * LSS Leitstelle: Leitstellenspiel.de im Vollbild mit eingebautem Userscript (Handy-Ansicht).
 * Das Skript wird bei jedem Start frisch von GitHub geladen (mit Cache und eingebauter Kopie als Rückfall),
 * damit Skript-Updates ohne neue APK ankommen.
 */
public class MainActivity extends Activity {

    private static final String START_URL = "https://www.leitstellenspiel.de/#handy";
    private static final String SCRIPT_URL =
            "https://raw.githubusercontent.com/Matze441984/lss-leitstelle/main/lss-leitstelle.user.js";
    private static final String CACHE_FILE = "lss-leitstelle.user.js";
    private static final String ASSET_FILE = "lss-leitstelle.user.js";

    private WebView web;
    private volatile String script;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.parseColor("#0d141c"));
        getWindow().setNavigationBarColor(Color.parseColor("#0d141c"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0b1117"));
        // WebView ignoriert eigenes Padding – darum in einen Rahmen packen, der Statusleiste und Gestenleiste freihält
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0d141c"));
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        // Ab Android 15 zeichnen Apps randlos – Statusleiste und Gestenleiste freihalten
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int top, bottom, left, right;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                top = i.top; bottom = i.bottom; left = i.left; right = i.right;
            } else {
                top = insets.getSystemWindowInsetTop(); bottom = insets.getSystemWindowInsetBottom();
                left = insets.getSystemWindowInsetLeft(); right = insets.getSystemWindowInsetRight();
            }
            v.setPadding(left, top, right, bottom);
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setLoadWithOverviewMode(false);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setUserAgentString(s.getUserAgentString() + " LSSLeitstelleApp/" + versionName());

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (isGameUrl(u)) return false;
                if (!request.isForMainFrame() || !("https".equals(u.getScheme()) || "http".equals(u.getScheme()))) return true;
                // Fremde Links (Forum, Wiki, Facebook …) im normalen Browser öffnen
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                inject(url);
                CookieManager.getInstance().flush();
            }
        });

        script = readCache();
        if (!validScript(script)) script = readAsset();

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
            refreshScriptInBackground(null);
        } else {
            // Kurz auf die neueste Version warten (max. 4 s), dann laden
            final boolean[] started = {false};
            Runnable start = () -> { if (!started[0]) { started[0] = true; web.loadUrl(START_URL); } };
            main.postDelayed(start, 4000);
            refreshScriptInBackground(start);
        }
    }

    private static boolean isGameUrl(Uri u) {
        String host = u.getHost();
        return "https".equalsIgnoreCase(u.getScheme()) && host != null
                && (host.equals("leitstellenspiel.de") || host.endsWith(".leitstellenspiel.de"));
    }

    private static boolean validScript(String text) {
        return text != null && text.startsWith("// ==UserScript==") && text.contains("// ==/UserScript==")
                && text.contains("@version") && text.trim().endsWith("})();");
    }

    /** Nur in die Hauptseite einsetzen. Das Skript bedient die Einsatzfenster selbst. */
    private void inject(String url) {
        if (url == null || script == null) return;
        Uri u = Uri.parse(url);
        String path = u.getPath() == null ? "/" : u.getPath();
        if (!isGameUrl(u) || !(path.isEmpty() || path.equals("/"))) return;
        String wrapped = "(function(){if(window.__lstApp)return;window.__lstApp=1;\n" + script + "\n})();";
        web.evaluateJavascript(wrapped, null);
    }

    private void refreshScriptInBackground(Runnable then) {
        io.execute(() -> {
            String fresh = download(SCRIPT_URL);
            if (validScript(fresh)) {
                script = fresh;
                writeCache(fresh);
            }
            if (then != null) main.post(then);
        });
    }

    private String download(String address) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(address + "?t=" + System.currentTimeMillis()).openConnection();
            c.setConnectTimeout(3500);
            c.setReadTimeout(3500);
            c.setUseCaches(false);
            if (c.getResponseCode() != 200) return null;
            try (InputStream in = c.getInputStream()) { return readAll(in); }
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private String readCache() {
        File f = new File(getFilesDir(), CACHE_FILE);
        try (InputStream in = new android.util.AtomicFile(f).openRead()) { return readAll(in); } catch (Exception e) { return null; }
    }

    private void writeCache(String text) {
        android.util.AtomicFile cache = new android.util.AtomicFile(new File(getFilesDir(), CACHE_FILE));
        FileOutputStream out = null;
        try {
            out = cache.startWrite();
            out.write(text.getBytes(StandardCharsets.UTF_8));
            cache.finishWrite(out);
        } catch (java.io.IOException e) {
            cache.failWrite(out);
            android.util.Log.w("LSS", "Skript konnte nicht gespeichert werden", e);
        }
    }

    private String readAsset() {
        try (InputStream in = getAssets().open(ASSET_FILE)) { return readAll(in); } catch (Exception e) { return null; }
    }

    private static String readAll(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        return bo.toString(StandardCharsets.UTF_8.name());
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { handleBack(); }

    private String versionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "1"; }
    }

    private void handleBack() {
        // Erst ein offenes Einsatzfenster schließen, dann im Verlauf zurück, sonst App in den Hintergrund
        web.evaluateJavascript(
                "(function(){var b=document.getElementById('lightbox_box');" +
                "if(b&&getComputedStyle(b).display!=='none'){" +
                "if(typeof lightboxClose==='function'){lightboxClose();}else{var x=document.getElementById('lightbox_close');if(x)x.click();}" +
                "return '1';}return '0';})()",
                value -> {
                    if ("\"1\"".equals(value)) return;
                    if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
                });
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    private long pausedAt = 0;

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        // Länger als 2 Minuten im Hintergrund: Spiel hat Live-Meldungen verpasst → neu laden (Skript frisch holen)
        if (pausedAt > 0 && System.currentTimeMillis() - pausedAt > 120000) {
            refreshScriptInBackground(() -> web.reload());
        }
        pausedAt = 0;
    }

    @Override
    protected void onPause() {
        pausedAt = System.currentTimeMillis();
        CookieManager.getInstance().flush();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        io.shutdownNow();
        if (web != null) {
            web.setVisibility(View.GONE);
            web.destroy();
        }
        super.onDestroy();
    }
}
