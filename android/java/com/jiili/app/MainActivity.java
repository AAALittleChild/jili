package com.jiili.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * 最小 WebView 壳 + 原生能力桥。
 *
 * 页面不用 file:// 加载：Chrome 会以 CORS 为由拦掉 ES 模块（本项目全是原生模块）。
 * 这里用 https://appassets.local/ 这个假域名，由 shouldInterceptRequest 从 assets 读文件返回，
 * 等价于官方 WebViewAssetLoader，但不引入任何依赖。
 */
public class MainActivity extends Activity {

    static final int REQ_PERMISSION = 1001;
    static final int REQ_TREE = 1002;
    static final int REQ_FILES = 1003;

    private static final String ORIGIN = "https://appassets.local/";
    private static final String START = "www/index.html";

    private static MainActivity current;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private JiiliBridge bridge;
    private OcrBridge ocr;

    static void deliver(Activity activity, String event, String json) {
        if (current == null || current.web == null) return;
        String script = "window.__jiiliNative && window.__jiiliNative." + event + "(" + quote(json) + ")";
        current.web.evaluateJavascript(script, null);
    }

    /** 把 JSON 安全地塞进 JS 字符串字面量 */
    private static String quote(String text) {
        StringBuilder out = new StringBuilder("'");
        for (char c : (text == null ? "" : text).toCharArray()) {
            switch (c) {
                case '\'': out.append("\\'"); break;
                case '\\': out.append("\\\\"); break;
                case '\n': out.append("\\n"); break;
                case '\r': out.append("\\r"); break;
                default: out.append(c);
            }
        }
        return out.append("'").toString();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        current = this;

        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        bridge = new JiiliBridge(this);
        web.addJavascriptInterface(bridge, JiiliBridge.NAME);

        ocr = new OcrBridge(this);
        web.addJavascriptInterface(ocr, "JiiliOcr");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String path = request.getUrl().getPath();
                if (path == null || path.equals("/")) path = "/" + START;
                String assetPath = "www" + path;
                try {
                    InputStream stream = getAssets().open(assetPath);
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Access-Control-Allow-Origin", "*");
                    headers.put("Cache-Control", "no-cache");
                    return new WebResourceResponse(mimeOf(assetPath), "utf-8", 200, "OK", headers, stream);
                } catch (IOException missing) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            new HashMap<String, String>(), null);
                }
            }
        });

        // 让网页里的 <input type="file"> 真的能弹出系统选择器
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;

                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(Intent.createChooser(intent, "选择文件"), REQ_FILES);
                    return true;
                } catch (Exception problem) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        setContentView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(ORIGIN + START);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_TREE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri treeUri = data.getData();
                String json = bridge.listTree(treeUri);
                deliver(this, "onTree", json);
            } else {
                deliver(this, "onTree", "{\"canceled\":true}");
            }
            return;
        }

        if (requestCode == REQ_FILES) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i += 1) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            if (fileCallback != null) {
                fileCallback.onReceiveValue(results);
                fileCallback = null;
            }
            return;
        }

        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        if (requestCode == REQ_PERMISSION) {
            boolean granted = results.length > 0;
            for (int result : results) {
                if (result != android.content.pm.PackageManager.PERMISSION_GRANTED) granted = false;
            }
            deliver(this, "onPermission", "{\"granted\":" + granted + "}");
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, results);
    }

    private static String mimeOf(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".webmanifest")) return "application/manifest+json";
        if (lower.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        if (current == this) current = null;
        if (ocr != null) ocr.close();
        super.onDestroy();
    }
}
