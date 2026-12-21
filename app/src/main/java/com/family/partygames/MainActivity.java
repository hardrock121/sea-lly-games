package com.family.partygames;

import android.app.Activity;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;

public class MainActivity extends Activity {
    static final int PORT = 8080;
    private static GameServer server; // one per process; survives activity restarts

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); // host page runs the game loop
        if (server == null) {
            final android.content.res.AssetManager am = getApplicationContext().getAssets();
            server = new GameServer(PORT, path -> am.open("www" + path), new File(getFilesDir(), "board.json"));
            try { server.start(); } catch (Exception e) { server = null; }
        }
        WebView web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient()); // enables confirm() dialogs
        setContentView(web);
        web.loadUrl("http://127.0.0.1:" + PORT + "/?host=1");
    }

    @Override
    public void onBackPressed() { moveTaskToBack(true); } // keep the party running instead of closing
}
