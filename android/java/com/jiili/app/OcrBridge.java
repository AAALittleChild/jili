package com.jiili.app;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.webkit.JavascriptInterface;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.util.concurrent.TimeUnit;

/**
 * 图片 OCR（ML Kit 中文识别，模型内置在 APK 里）。
 *
 * 用途：手机里最高危的往往是「拍下来的身份证/银行卡」，文件名毫无信息，
 * 只能看图里的字。识别全程在设备上完成，不上传。
 */
public class OcrBridge {

    private static final long TIMEOUT_SECONDS = 40;

    private final Activity activity;
    private TextRecognizer recognizer;

    public OcrBridge(Activity activity) {
        this.activity = activity;
    }

    private TextRecognizer recognizer() {
        if (recognizer == null) {
            recognizer = TextRecognition.getClient(new ChineseTextRecognizerOptions.Builder().build());
        }
        return recognizer;
    }

    /**
     * 识别一张图片里的文字。
     * @param uriString content:// 或 file:// URI
     * @return {"text":"...","lines":N} 或 {"error":"..."}
     */
    @JavascriptInterface
    public String recognize(String uriString) {
        Bitmap bitmap = null;
        try {
            InputStream stream = activity.getContentResolver().openInputStream(Uri.parse(uriString));
            if (stream == null) return error("decode", "打不开这张图片");

            // 先按 1/2 采样解码，避免超大照片把内存吃满
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inSampleSize = 2;
            bitmap = BitmapFactory.decodeStream(stream, null, options);
            stream.close();

            if (bitmap == null) return error("decode", "这张图片解不开（可能是 HEIC 或损坏）");

            InputImage image = InputImage.fromBitmap(bitmap, 0);
            Text result = Tasks.await(recognizer().process(image), TIMEOUT_SECONDS, TimeUnit.SECONDS);

            JSONObject out = new JSONObject();
            out.put("text", result.getText());

            JSONArray blocks = new JSONArray();
            for (Text.TextBlock block : result.getTextBlocks()) {
                blocks.put(block.getText());
            }
            out.put("blocks", blocks);
            out.put("lines", result.getTextBlocks().size());
            return out.toString();
        } catch (Exception problem) {
            return error("ocr", String.valueOf(problem.getMessage()));
        } finally {
            if (bitmap != null) bitmap.recycle();
        }
    }

    void close() {
        try {
            if (recognizer != null) recognizer.close();
        } catch (Exception ignored) {
        }
    }

    private static String error(String code, String message) {
        JSONObject out = new JSONObject();
        try {
            out.put("error", code);
            out.put("message", message == null ? "" : message);
        } catch (Exception ignored) {
        }
        return out.toString();
    }
}
