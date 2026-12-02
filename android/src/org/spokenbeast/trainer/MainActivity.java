package org.spokenbeast.trainer;

import android.app.Activity;
import android.os.Bundle;
import android.net.Uri;
import android.webkit.*;
import android.view.View;
import android.view.WindowManager;
import java.io.*;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView web;
    private RobotMicrophone mic;
    private Speech speech;
    private boolean foreground;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        mic = new RobotMicrophone(this);
        speech = new Speech(this, web);
        boolean test = getIntent().getBooleanExtra("testSlot", false);
        WebView.setWebContentsDebuggingEnabled(test);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(speech, "OfflineSpeech");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView w, String url, android.graphics.Bitmap icon) {
                mic.deactivate();
                if (foreground) mic.activate();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
                Uri u = r.getUrl();
                String p = u.getPath();
                if ("GET".equals(r.getMethod()) && "https".equals(u.getScheme()) && HOST.equals(u.getAuthority())
                        && p != null && p.matches("/[A-Za-z0-9_./-]*") && !p.contains("..")) {
                    if (p.startsWith("/robot-mic/")) return mic.handle(p, r.getRequestHeaders());
                    if (p.equals("/")) p = "/index.html";
                    String type = p.endsWith(".mjs") ? "application/javascript" : p.endsWith(".json") ? "application/json" :
                        p.endsWith(".html") ? "text/html" : p.endsWith(".css") ? "text/css" : p.endsWith(".webp") ? "image/webp" :
                        p.endsWith(".wav") ? "audio/wav" : "application/octet-stream";
                    try { return new WebResourceResponse(type, null, getAssets().open("web"+p)); }
                    catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Not found",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        setContentView(web);
        web.loadUrl("https://"+HOST+"/"+(test ? "?testSlot=1" : ""));
    }

    void askMicrophonePermission() { requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, 1); }
    @Override public void onRequestPermissionsResult(int n, String[] p, int[] result) {
        super.onRequestPermissionsResult(n,p,result); if (n==1) mic.permissionResult();
    }
    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) immersive();
    }
    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN |
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY |
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            android.view.WindowInsetsController ctl=getWindow().getInsetsController();
            if (ctl!=null) {
                ctl.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                ctl.hide(android.view.WindowInsets.Type.systemBars());
            }
        }
    }
    @Override protected void onResume() { super.onResume(); foreground=true; immersive(); mic.activate(); web.onResume(); web.postDelayed(this::immersive,400); }
    @Override protected void onPause() {
        foreground=false;
        if (!mic.showingPermissionDialog()) {
            mic.deactivate(); web.evaluateJavascript("window.dispatchEvent(new Event('chestpause'))",null);
        }
        web.onPause(); super.onPause();
    }
    @Override protected void onStop() { mic.deactivate(); super.onStop(); }
    @Override protected void onDestroy() {
        mic.deactivate(); speech.close(); web.removeJavascriptInterface("OfflineSpeech"); web.destroy(); super.onDestroy();
    }
}
