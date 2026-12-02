package org.spokenbeast.trainer;

import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import java.io.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

final class Speech {
    private final MainActivity app;
    private final WebView web;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile boolean closed;
    private Model model;
    private String loaded;
    private Model navigation;

    Speech(MainActivity app, WebView web) { this.app = app; this.web = web; }

    private Model load(String lang) throws IOException {
        if (lang.equals("zh") && navigation!=null) return navigation;
        if (lang.equals(loaded)) return model;
        String folder = "en".equals(lang) ? "vosk-model-small-en-us-0.15" : lang.equals("zh") ? "vosk-model-small-cn-0.22" : "vosk-model-small-ja-0.22";
        File base = app.getFilesDir(), dir = new File(base, folder), marker = new File(dir,".ready");
        if (!marker.isFile()) {
            try (ZipInputStream in = new ZipInputStream(app.getAssets().open(lang+".zip"))) {
                byte[] buf = new byte[32768];
                ZipEntry entry;
                while ((entry = in.getNextEntry()) != null) {
                    File dest = new File(base, entry.getName());
                    if (!dest.getCanonicalPath().startsWith(dir.getCanonicalPath()+"/")) continue;
                    if (entry.isDirectory()) { dest.mkdirs(); continue; }
                    dest.getParentFile().mkdirs();
                    try (OutputStream out = new BufferedOutputStream(new FileOutputStream(dest))) {
                        int n; while ((n=in.read(buf)) != -1) out.write(buf,0,n);
                    }
                }
            }
            if (!new File(dir,"am/final.mdl").isFile()) throw new IOException("model");
            marker.createNewFile();
        }
        if (lang.equals("zh")) { navigation = new Model(dir.getAbsolutePath()); return navigation; }
        if (model != null) model.close();
        model = null; loaded = null;
        model = new Model(dir.getAbsolutePath()); loaded = lang; return model;
    }

    @JavascriptInterface public void request(int id, String lang, String grammar, String audio) {
        if (closed || !(lang.equals("en") || lang.equals("ja") || lang.equals("zh")) || grammar.length()>10000 || audio.length()>450000) return;
        worker.execute(() -> {
            JSONObject response = new JSONObject();
            try {
                Model current = load(lang);
                if (!audio.isEmpty()) {
                    byte[] pcm = Base64.decode(audio, Base64.NO_WRAP);
                    try (Recognizer rec = new Recognizer(current,16000f,grammar)) {
                        rec.setWords(true); rec.acceptWaveForm(pcm,pcm.length);
                        response = new JSONObject(rec.getFinalResult());
                    }
                }
            } catch (Exception | LinkageError error) {
                android.util.Log.e("SpokenBeast","Offline recognizer",error);
                try { response.put("error","离线识别引擎启动失败，请重新进入课程。"); } catch (Exception ignored) {}
            }
            String js = "window.speechReply("+id+","+JSONObject.quote(response.toString())+")";
            app.runOnUiThread(() -> { if (!closed) web.evaluateJavascript(js,null); });
        });
    }
    void close() { closed = true; worker.execute(() -> { if (model != null) model.close(); if (navigation!=null) navigation.close(); }); worker.shutdown(); }
}
