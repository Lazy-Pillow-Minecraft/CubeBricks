package com.cubebricks.mobile;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;
import org.brotli.dec.BrotliInputStream;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class EditorActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ENTRY = "https://" + HOST + "/assets/editor/index.html";
    private static final int OPEN_DOCUMENT = 601;
    private static final int SAVE_DOCUMENT = 602;
    private static final int CHOOSE_WORKSPACE = 603;
    private static final int MAX_OUTPUT = 128 * 1024 * 1024;

    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private WebView editor;
    private ValueCallback<Uri[]> fileSelection;
    private SaveRequest pendingSave;
    private ProjectWorkspace projectWorkspace;
    private String workspaceRequest;
    private volatile String orientation = "portrait";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        projectWorkspace = new ProjectWorkspace(this, MAX_OUTPUT);
        updateOrientation(getResources().getConfiguration());
        getWindow().setStatusBarColor(0xff211a28);
        getWindow().setNavigationBarColor(0xff211a28);
        editor = new WebView(this);
        editor.getSettings().setJavaScriptEnabled(true);
        editor.getSettings().setDomStorageEnabled(true);
        editor.getSettings().setUseWideViewPort(true);
        editor.getSettings().setSupportZoom(false);
        editor.getSettings().setAllowFileAccess(false);
        editor.getSettings().setAllowContentAccess(true);
        editor.getSettings().setTextZoom(100);
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        editor.addJavascriptInterface(new AndroidBridge(), "CubeBricksAndroid");

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        editor.setWebViewClient(new WebViewClientCompat() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                return !"https".equals(url.getScheme()) || !HOST.equals(url.getHost())
                        || path == null || !path.startsWith("/assets/editor/");
            }
        });
        editor.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileSelection != null) fileSelection.onReceiveValue(null);
                fileSelection = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                String[] types = params.getAcceptTypes();
                boolean images = types.length > 0;
                for (String type : types) images &= type.startsWith("image/");
                intent.setType(images ? "image/*" : "*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(intent, OPEN_DOCUMENT);
                } catch (RuntimeException error) {
                    fileSelection = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        setEditorContent();
        hideSystemBars();
        editor.loadUrl(ENTRY);
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private void setEditorContent() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attributes = getWindow().getAttributes();
            attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(attributes);
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            setContentView(editor);
            return;
        }
        getWindow().setDecorFitsSystemWindows(false);
        FrameLayout content = new FrameLayout(this);
        content.addView(editor, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        content.setOnApplyWindowInsetsListener((view, insets) -> {
            // Transient system bars overlay the editor. The keyboard still
            // resizes it so text fields and dialog actions remain reachable.
            Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
            view.setPadding(keyboard.left, keyboard.top, keyboard.right, keyboard.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(content);
    }

    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        updateOrientation(configuration);
        emit("cubebricks:orientation", "null");
    }

    private void updateOrientation(Configuration configuration) {
        orientation = configuration.orientation == Configuration.ORIENTATION_LANDSCAPE ? "landscape" : "portrait";
    }

    private void emit(String event, String json) {
        if (editor != null) editor.evaluateJavascript("window.dispatchEvent(new CustomEvent("
                + JSONObject.quote(event) + ",{detail:" + json + "}))", null);
    }

    @Override protected void onPause() {
        emit("cubebricks:background", "null");
        super.onPause();
    }

    @Override public void onBackPressed() {
        if (editor == null) return;
        editor.evaluateJavascript("window.dispatchEvent(new Event('cubebricks:android-back',{cancelable:true}))",
                result -> { if ("true".equals(result)) moveTaskToBack(true); });
    }

    @Override protected void onDestroy() {
        if (fileSelection != null) fileSelection.onReceiveValue(null);
        if (editor != null) editor.destroy();
        editor = null;
        writer.shutdown();
        super.onDestroy();
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == CHOOSE_WORKSPACE && workspaceRequest != null) {
            String id = workspaceRequest;
            workspaceRequest = null;
            Uri folder = result == RESULT_OK && data != null ? data.getData() : null;
            try {
                if (folder != null) projectWorkspace.grant(folder, data.getFlags());
                completeWorkspace(id, folder != null, null);
            } catch (Exception error) {
                completeWorkspace(id, null, error);
            }
            return;
        }
        if (code == OPEN_DOCUMENT && fileSelection != null) {
            Uri[] selected = null;
            if (result == RESULT_OK && data != null) {
                ClipData clips = data.getClipData();
                if (clips != null) {
                    selected = new Uri[clips.getItemCount()];
                    for (int i = 0; i < selected.length; i++) selected[i] = clips.getItemAt(i).getUri();
                } else if (data.getData() != null) selected = new Uri[]{data.getData()};
            }
            ValueCallback<Uri[]> callback = fileSelection;
            fileSelection = null;
            callback.onReceiveValue(selected);
        }
        if (code != SAVE_DOCUMENT || pendingSave == null) return;
        SaveRequest request = pendingSave;
        pendingSave = null;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri == null) {
            completeSave(request.id, false, null);
            return;
        }
        writer.submit(() -> {
            String failure = null;
            try (OutputStream output = getContentResolver().openOutputStream(uri, "wt")) {
                if (output == null) throw new IOException("無法開啟輸出檔案");
                output.write(Base64.decode(request.data, Base64.DEFAULT));
            } catch (Exception error) {
                failure = error.getMessage() == null ? "檔案寫入失敗" : error.getMessage();
            }
            String message = failure;
            runOnUiThread(() -> completeSave(request.id, message == null, message));
        });
    }

    private void completeSave(String id, boolean saved, String error) {
        emit("cubebricks:save-result", "{\"id\":" + JSONObject.quote(id) + ",\"saved\":" + saved
                + ",\"error\":" + (error == null ? "null" : JSONObject.quote(error)) + "}");
    }

    private void completeWorkspace(String id, Object value, Exception error) {
        String json = value == null ? "null" : value instanceof String ? JSONObject.quote((String) value) : value.toString();
        String message = error == null ? "null" : JSONObject.quote(error.getMessage() == null
                ? "項目資料夾操作失敗" : error.getMessage());
        emit("cubebricks:workspace-result", "{\"id\":" + JSONObject.quote(id) + ",\"value\":" + json
                + ",\"error\":" + message + "}");
    }

    private static final class SaveRequest {
        final String id;
        final String data;

        SaveRequest(String id, String data) {
            this.id = id;
            this.data = data;
        }
    }

    public final class AndroidBridge {
        @JavascriptInterface public String orientation() {
            return orientation;
        }

        @JavascriptInterface public boolean hasProjectFolder() {
            return projectWorkspace.folder() != null;
        }

        @JavascriptInterface public void chooseProjectFolder(String id) {
            runOnUiThread(() -> {
                if (workspaceRequest != null) {
                    completeWorkspace(id, false, null);
                    return;
                }
                workspaceRequest = id;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                intent.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
                try {
                    startActivityForResult(intent, CHOOSE_WORKSPACE);
                } catch (RuntimeException error) {
                    workspaceRequest = null;
                    completeWorkspace(id, null, error);
                }
            });
        }

        @JavascriptInterface public void projectWorkspace(String id, String action, String key, String name, String content) {
            writer.submit(() -> {
                try {
                    Object value;
                    switch (action) {
                        case "list": value = projectWorkspace.list(); break;
                        case "read": value = projectWorkspace.read(key); break;
                        case "write": value = projectWorkspace.write(key, name, content); break;
                        case "delete": value = projectWorkspace.delete(key); break;
                        default: throw new IllegalArgumentException("無效的項目操作");
                    }
                    runOnUiThread(() -> completeWorkspace(id, value, null));
                } catch (Exception error) {
                    runOnUiThread(() -> completeWorkspace(id, null, error));
                }
            });
        }

        @JavascriptInterface public String decompress(String data, int limit) {
            if (limit < 0 || limit > MAX_OUTPUT || data.length() > MAX_OUTPUT * 2) return null;
            try (BrotliInputStream input = new BrotliInputStream(new ByteArrayInputStream(Base64.decode(data, Base64.DEFAULT)));
                 ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                for (int count; (count = input.read(buffer)) != -1; ) {
                    if (bytes.size() > limit - count) return null;
                    bytes.write(buffer, 0, count);
                }
                return Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
            } catch (Exception error) {
                return null;
            }
        }

        @JavascriptInterface public void save(String id, String name, String mime, String data) {
            runOnUiThread(() -> {
                if (pendingSave != null || data.length() > MAX_OUTPUT * 4L / 3 + 4) {
                    completeSave(id, false, "已有檔案正在儲存，或檔案過大");
                    return;
                }
                pendingSave = new SaveRequest(id, data);
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                String filename = name.replaceAll("[/\\\\]", "_");
                String lower = filename.toLowerCase(Locale.ROOT);
                String fileType = lower.endsWith(".png") || lower.endsWith(".json") ? mime : "application/octet-stream";
                intent.setType(fileType).putExtra(Intent.EXTRA_TITLE, filename);
                try {
                    startActivityForResult(intent, SAVE_DOCUMENT);
                } catch (RuntimeException error) {
                    pendingSave = null;
                    completeSave(id, false, "無法開啟 Android 檔案選擇器");
                }
            });
        }
    }
}
