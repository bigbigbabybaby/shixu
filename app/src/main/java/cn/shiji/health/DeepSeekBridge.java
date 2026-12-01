package cn.shiji.health;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Handler;
import android.os.Looper;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.net.SocketTimeoutException;
import java.security.GeneralSecurityException;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** Only attach to a WebView restricted to trusted, packaged app content. */
public final class DeepSeekBridge {
    private final Activity activity;
    private final WebView web;
    private final LocalApiKey keys;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ConcurrentHashMap<String, DeepSeekClient> active = new ConcurrentHashMap<>();
    private static final long REQUEST_DEADLINE_MS = 70_000;
    private final ThreadPoolExecutor executor = new ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(4));
    private volatile boolean closed;
    private AlertDialog keyDialog;

    public DeepSeekBridge(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        keys = new LocalApiKey(activity);
    }

    @JavascriptInterface
    public boolean hasKey() {
        return !closed && keys.exists();
    }

    @JavascriptInterface
    public void configure() {
        activity.runOnUiThread(() -> {
            if (usable() && keyDialog == null) showKeyDialog();
        });
    }

    private void showKeyDialog() {
        EditText input = new EditText(activity);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(512)});
        input.setHint(hasKey() ? "输入新密钥以替换当前密钥" : "输入 DeepSeek API 密钥");
        input.setSaveEnabled(false);
        input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        FrameLayout frame = new FrameLayout(activity);
        int inset = (int) (activity.getResources().getDisplayMetrics().density * 24 + 0.5f);
        frame.setPadding(inset, inset / 2, inset, 0);
        frame.addView(input);
        AlertDialog.Builder builder = new AlertDialog.Builder(activity)
                .setTitle("DeepSeek API 密钥")
                .setMessage("密钥加密保存在这台手机上。AI 问答和食物估算使用你的 DeepSeek 账户余额。")
                .setView(frame)
                .setNegativeButton("取消", null)
                .setPositiveButton("保存", null);
        if (hasKey()) {
            builder.setNeutralButton("移除密钥", (dialog, which) -> {
                if (keys.clear()) keyChanged();
                else Toast.makeText(activity, "移除失败，请重试。", Toast.LENGTH_SHORT).show();
            });
        }
        AlertDialog dialog = builder.create();
        keyDialog = dialog;
        dialog.setOnDismissListener(d -> {
            input.getText().clear();
            keyDialog = null;
        });
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button -> {
            String key = input.getText().toString().trim();
            if (key.isEmpty() || !key.matches("[!-~]+")) {
                input.setError("请输入完整的 API 密钥，检查是否有空格或换行。");
                return;
            }
            try {
                keys.save(key);
                keyChanged();
                dialog.dismiss();
                Toast.makeText(activity, "密钥已保存", Toast.LENGTH_SHORT).show();
            } catch (GeneralSecurityException | IOException | RuntimeException e) {
                input.setError("无法加密保存密钥，请检查设备存储和系统设置。");
            }
        });
    }

    private void keyChanged() {
        if (usable()) web.evaluateJavascript(
                "if(typeof window.onHealthAIKeyChanged==='function') window.onHealthAIKeyChanged()", null);
    }

    @JavascriptInterface
    public void request(String id, String kind, String payloadJson) {
        if (closed || id == null || id.isEmpty()) return;
        int limit = "photo".equals(kind) ? DeepSeekClient.MAX_PHOTO_BASE64 + 8192 : 200_000;
        if (payloadJson == null || payloadJson.length() > limit) {
            fail(id, "photo".equals(kind) ? "照片过大，请重选或拍摄后再试。" : "请求内容过长或为空，请缩短后重试。");
            return;
        }
        DeepSeekClient client = new DeepSeekClient();
        if (active.putIfAbsent(id, client) != null) return;
        Runnable timeout = () -> {
            if (active.remove(id, client)) {
                client.cancel();
                fail(id, "这次请求已超时，请重试或使用手动记录。");
            }
        };
        main.postDelayed(timeout, REQUEST_DEADLINE_MS);
        try {
            executor.execute(() -> {
                try {
                    if (active.get(id) != client) return;
                    String key = getApiKey();
                    JSONObject result = client.send(key, kind, new JSONObject(payloadJson));
                    if (active.remove(id, client)) deliver(id, true, result);
                } catch (DeepSeekClient.Feedback e) {
                    failOnce(id, client, e.getMessage());
                } catch (SocketTimeoutException e) {
                    failOnce(id, client, "DeepSeek 响应超时，请稍后重试。");
                } catch (IOException e) {
                    failOnce(id, client, "无法连接 DeepSeek，请检查网络后重试。");
                } catch (JSONException | RuntimeException e) {
                    failOnce(id, client, "DeepSeek 返回的数据不完整，请重试或修改这次描述。");
                } finally {
                    main.removeCallbacks(timeout);
                }
            });
        } catch (RejectedExecutionException e) {
            main.removeCallbacks(timeout);
            failOnce(id, client, "仍有请求在处理，请稍后重试。");
        }
    }

    @JavascriptInterface
    public void cancel(String id) {
        if (id == null) return;
        DeepSeekClient client = active.remove(id);
        if (client != null) client.cancel();
    }

    private String getApiKey() throws DeepSeekClient.Feedback {
        String key;
        try {
            key = keys.read();
        } catch (GeneralSecurityException | IOException | RuntimeException e) {
            throw new DeepSeekClient.Feedback("这台设备无法读取已保存的密钥，请重新设置 DeepSeek API 密钥。");
        }
        if (key.isEmpty()) throw new DeepSeekClient.Feedback("请先设置自己的 DeepSeek API 密钥。");
        return key;
    }

    private void failOnce(String id, DeepSeekClient client, String message) {
        if (active.remove(id, client)) fail(id, message);
    }

    private void fail(String id, String message) {
        JSONObject error = new JSONObject();
        try { error.put("error", message); } catch (JSONException impossible) { return; }
        deliver(id, false, error);
    }

    private void deliver(String id, boolean ok, JSONObject payload) {
        // JSON serialization keeps response text and the request ID strictly in data positions.
        String args = new JSONArray().put(id).put(ok).put(payload).toString()
                .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        activity.runOnUiThread(() -> {
            if (usable()) web.evaluateJavascript("if(typeof window.onHealthAIResult==='function')"
                    + " window.onHealthAIResult.apply(window," + args + ")", null);
        });
    }

    private boolean usable() {
        return !closed && !activity.isFinishing() && !activity.isDestroyed();
    }

    public void close() {
        closed = true;
        if (keyDialog != null) keyDialog.dismiss();
        executor.shutdownNow();
        main.removeCallbacksAndMessages(null);
        for (DeepSeekClient client : active.values()) client.cancel();
        active.clear();
    }
}
