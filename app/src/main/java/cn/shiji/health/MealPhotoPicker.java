package cn.shiji.health;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import org.json.JSONArray;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MealPhotoPicker {
    static final int PICK = 4812;
    private static final int FLAGS = Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private final Activity activity;
    private final WebView web;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private String request, date;
    private Uri output;
    private boolean pageReady, restored, waitingForResult;
    private String deferredEvent;

    MealPhotoPicker(Activity activity, WebView web, Bundle state) {
        this.activity = activity;
        this.web = web;
        if (state != null) {
            request = state.getString("photoRequest");
            date = state.getString("photoDate");
            String uri = state.getString("photoOutput");
            output = uri == null ? null : Uri.parse(uri);
            restored = request != null;
            waitingForResult = restored;
        }
    }

    @JavascriptInterface public void pick(String mode, String id, String chosenDate) {
        if (id == null || !id.matches("[a-zA-Z0-9_-]{1,100}") || chosenDate == null
                || !chosenDate.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) return;
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) return;
            if (request != null) {
                deliver(id, chosenDate, "", "请先完成正在进行的选图。", false);
                return;
            }
            request = id;
            date = chosenDate;
            try {
                Intent intent;
                if ("camera".equals(mode)) {
                    output = CaptureProvider.create(activity);
                    intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                    intent.putExtra(MediaStore.EXTRA_OUTPUT, output);
                    intent.setClipData(ClipData.newRawUri("本餐照片", output));
                    intent.addFlags(FLAGS);
                } else if ("gallery".equals(mode)) {
                    intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
                } else {
                    throw new IllegalArgumentException();
                }
                activity.startActivityForResult(intent, PICK);
                waitingForResult = true;
            } catch (RuntimeException | IOException e) {
                if (output != null) CaptureProvider.discard(activity, output);
                finish("", "无法打开相机或相册，请检查设备是否提供对应应用。");
            }
        });
    }

    void save(Bundle state) {
        if (!waitingForResult) return;
        state.putString("photoRequest", request);
        state.putString("photoDate", date);
        if (output != null) state.putString("photoOutput", output.toString());
    }

    void pageReady() {
        pageReady = true;
        if (deferredEvent != null) {
            web.evaluateJavascript(deferredEvent, null);
            deferredEvent = null;
        }
    }

    void result(int code, Intent data) {
        if (request == null) return;
        waitingForResult = false;
        final Uri capture = output;
        if (capture != null) activity.revokeUriPermission(capture, FLAGS);
        if (code != Activity.RESULT_OK) {
            CaptureProvider.discard(activity, capture);
            finish("", "");
            return;
        }
        Uri selected = capture != null ? capture : data == null ? null : data.getData();
        if (selected == null || !"content".equals(selected.getScheme())) {
            CaptureProvider.discard(activity, capture);
            finish("", "图片未保存，请重新拍照或从相册选择。");
            return;
        }
        worker.execute(() -> {
            String encoded = "", error = "";
            try {
                encoded = encodeImage(activity, selected);
            } catch (IOException | RuntimeException | OutOfMemoryError e) {
                error = "无法读取图片，请重新拍照或选择一张 JPEG、PNG 图片。";
            } finally {
                CaptureProvider.discard(activity, capture);
            }
            final String image = encoded, feedback = error;
            activity.runOnUiThread(() -> finish(image, feedback));
        });
    }

    private void finish(String image, String error) {
        if (!activity.isFinishing() && !activity.isDestroyed()) deliver(request, date, image, error, restored);
        waitingForResult = false;
        request = null;
        date = null;
        output = null;
        restored = false;
    }

    private void deliver(String id, String date, String image, String error, boolean restore) {
        String args = new JSONArray().put(id).put(date).put(image).put(error).put(restore).toString();
        String event = "window.PhotoPage && PhotoPage.receive.apply(null," + args + ")";
        if (pageReady) web.evaluateJavascript(event, null);
        else deferredEvent = event;
    }

    static String encodeImage(Context context, Uri selected) throws IOException {
        ContentResolver resolver = context.getContentResolver();
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        try (InputStream input = resolver.openInputStream(selected)) {
            BitmapFactory.decodeStream(input, null, opts);
        }
        if (opts.outWidth <= 0 || opts.outHeight <= 0) throw new IOException("Unsupported image");
        int longest = Math.max(opts.outWidth, opts.outHeight);
        opts.inJustDecodeBounds = false;
        opts.inSampleSize = 1;
        while (longest / opts.inSampleSize > 2560) opts.inSampleSize *= 2;
        Bitmap bitmap;
        try (InputStream input = resolver.openInputStream(selected)) {
            bitmap = BitmapFactory.decodeStream(input, null, opts);
        }
        if (bitmap == null) throw new IOException("Undecodable image");
        try {
            int orientation = ExifInterface.ORIENTATION_NORMAL;
            try (InputStream input = resolver.openInputStream(selected)) {
                if (input != null) orientation = new ExifInterface(input).getAttributeInt(
                        ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            } catch (IOException ignored) { /* PNG and some provider formats have no EXIF. */ }
            Matrix matrix = new Matrix();
            switch (orientation) {
                case 2: matrix.setScale(-1, 1); break;
                case 3: matrix.setRotate(180); break;
                case 4: matrix.setScale(1, -1); break;
                case 5: matrix.setRotate(90); matrix.postScale(-1, 1); break;
                case 6: matrix.setRotate(90); break;
                case 7: matrix.setRotate(90); matrix.postScale(1, -1); break;
                case 8: matrix.setRotate(270); break;
                default: break;
            }
            float scale = Math.min(1f, 1280f / Math.max(bitmap.getWidth(), bitmap.getHeight()));
            matrix.postScale(scale, scale);
            Bitmap corrected = Bitmap.createBitmap(bitmap, 0, 0, bitmap.getWidth(), bitmap.getHeight(), matrix, true);
            if (corrected != bitmap) { bitmap.recycle(); bitmap = corrected; }
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            for (int quality : new int[]{82, 66, 48}) {
                bytes.reset();
                if (!bitmap.compress(Bitmap.CompressFormat.JPEG, quality, bytes)) throw new IOException("JPEG encoding failed");
                if (bytes.size() <= 650_000) return "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
            }
            throw new IOException("Image too large");
        } finally { bitmap.recycle(); }
    }

    void close() { worker.shutdown(); }
}
