package com.jiili.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * JS ↔ Android 桥。
 *
 * 边界：只读。扫描设备文件、读取单个文件的字节，不删除、不上传。
 * 所有方法都返回 JSON 字符串（或 base64），由网页侧解析；
 * 任何异常都转成 {"error": "..."}，不让 App 因为一次查询崩掉。
 */
public class JiiliBridge {

    public static final String NAME = "JiiliBridge";

    private static final int MAX_SCAN = 5000;
    private static final int MAX_TREE_DEPTH = 8;

    private final Activity activity;

    public JiiliBridge(Activity activity) {
        this.activity = activity;
    }

    // ------------------------------------------------------------ 权限

    @JavascriptInterface
    public boolean hasPermission() {
        return activity.checkSelfPermission(permissions()[0]) == PackageManager.PERMISSION_GRANTED;
    }

    @JavascriptInterface
    public void requestPermission() {
        activity.runOnUiThread(() -> activity.requestPermissions(permissions(), MainActivity.REQ_PERMISSION));
    }

    static String[] permissions() {
        if (Build.VERSION.SDK_INT >= 33) {
            return new String[]{
                    "android.permission.READ_MEDIA_IMAGES",
                    "android.permission.READ_MEDIA_VIDEO",
                    "android.permission.READ_MEDIA_AUDIO"
            };
        }
        return new String[]{"android.permission.READ_EXTERNAL_STORAGE"};
    }

    // ------------------------------------------------------------ 扫描

    /**
     * 扫 MediaStore 里的文件（图片/视频/音频/文档都在内）。
     * 返回 {"files":[{uri,name,path,sizeKB,modifiedAt,mime,type}], "truncated":bool}
     */
    @JavascriptInterface
    public String scanMedia() {
        JSONObject out = new JSONObject();
        JSONArray files = new JSONArray();

        if (!hasPermission()) {
            return error("permission", "需要授予媒体读取权限才能扫描");
        }

        Cursor cursor = null;
        try {
            Uri collection = MediaStore.Files.getContentUri("external");
            String[] projection = new String[]{
                    MediaStore.Files.FileColumns._ID,
                    MediaStore.Files.FileColumns.DISPLAY_NAME,
                    MediaStore.Files.FileColumns.SIZE,
                    MediaStore.Files.FileColumns.DATE_MODIFIED,
                    MediaStore.Files.FileColumns.MIME_TYPE,
                    MediaStore.Files.FileColumns.DATA
            };

            cursor = activity.getContentResolver().query(
                    collection, projection, null, null,
                    MediaStore.Files.FileColumns.DATE_MODIFIED + " DESC");

            if (cursor == null) return error("query", "系统没有返回文件列表");

            int idColumn = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns._ID);
            int nameColumn = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.DISPLAY_NAME);
            int sizeColumn = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.SIZE);
            int timeColumn = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.DATE_MODIFIED);
            int mimeColumn = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.MIME_TYPE);
            int dataColumn = cursor.getColumnIndex(MediaStore.Files.FileColumns.DATA);

            boolean truncated = false;
            while (cursor.moveToNext()) {
                if (files.length() >= MAX_SCAN) {
                    truncated = true;
                    break;
                }

                long id = cursor.getLong(idColumn);
                String name = cursor.getString(nameColumn);
                if (name == null || name.isEmpty()) continue;

                String path = dataColumn >= 0 ? cursor.getString(dataColumn) : null;
                JSONObject item = new JSONObject();
                item.put("uri", ContentUris.withAppendedId(collection, id).toString());
                item.put("name", name);
                item.put("path", path != null ? path : "");
                item.put("sizeKB", Math.max(0, Math.round(cursor.getLong(sizeColumn) / 1024.0)));
                item.put("modifiedAt", toTimestamp(cursor.getLong(timeColumn)));
                item.put("mime", safe(cursor.getString(mimeColumn)));
                files.put(item);
            }

            out.put("files", files);
            out.put("truncated", truncated);
            out.put("count", files.length());
            return out.toString();
        } catch (SecurityException denied) {
            return error("permission", "权限被拒绝：" + denied.getMessage());
        } catch (Exception problem) {
            return error("scan", String.valueOf(problem.getMessage()));
        } finally {
            if (cursor != null) cursor.close();
        }
    }

    // ------------------------------------------------------------ 目录（SAF）

    /** 交给系统目录选择器；结果通过 MainActivity 回调回网页 */
    @JavascriptInterface
    public void pickTree() {
        activity.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                activity.startActivityForResult(intent, MainActivity.REQ_TREE);
            } catch (Exception problem) {
                MainActivity.deliver(activity, "tree", error("picker", String.valueOf(problem.getMessage())));
            }
        });
    }

    /** 递归列出一个 SAF 目录（只读） */
    String listTree(Uri treeUri) {
        JSONObject out = new JSONObject();
        JSONArray files = new JSONArray();
        try {
            activity.getContentResolver().takePersistableUriPermission(
                    treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {
            // 有些设备不支持持久化授权，本次会话仍然可读
        }

        try {
            String rootId = DocumentsContract.getTreeDocumentId(treeUri);
            walk(treeUri, rootId, files, 0, buildPath(treeUri));
            out.put("files", files);
            out.put("count", files.length());
            return out.toString();
        } catch (Exception problem) {
            return error("tree", String.valueOf(problem.getMessage()));
        }
    }

    private void walk(Uri treeUri, String documentId, JSONArray sink, int depth, String parentPath) {
        if (depth > MAX_TREE_DEPTH || sink.length() >= MAX_SCAN) return;

        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, documentId);
        Cursor cursor = null;

        try {
            cursor = activity.getContentResolver().query(children, new String[]{
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_SIZE,
                    DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                    DocumentsContract.Document.COLUMN_MIME_TYPE
            }, null, null, null);

            if (cursor == null) return;

            int idColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID);
            int nameColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
            int sizeColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE);
            int timeColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
            int mimeColumn = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE);

            while (cursor.moveToNext()) {
                if (sink.length() >= MAX_SCAN) return;

                String childId = cursor.getString(idColumn);
                String name = cursor.getString(nameColumn);
                String mime = safe(cursor.getString(mimeColumn));
                if (name == null) continue;

                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    walk(treeUri, childId, sink, depth + 1, parentPath + "/" + name);
                    continue;
                }

                JSONObject item = new JSONObject();
                item.put("uri", DocumentsContract.buildDocumentUriUsingTree(treeUri, childId).toString());
                item.put("name", name);
                item.put("path", parentPath + "/" + name);
                item.put("sizeKB", Math.max(0, Math.round(cursor.getLong(sizeColumn) / 1024.0)));
                item.put("modifiedAt", toTimestamp(cursor.getLong(timeColumn) / 1000L));
                item.put("mime", mime);
                sink.put(item);
            }
        } catch (Exception ignored) {
            // 单个目录读失败不影响其他目录
        } finally {
            if (cursor != null) cursor.close();
        }
    }

    // ------------------------------------------------------------ 读内容

    /**
     * 读取单个文件的字节（base64）。只读，且限制大小，避免把手机内存吃满。
     * @return {"base64":"...","bytes":N} 或 {"error":"..."}
     */
    @JavascriptInterface
    public String readBase64(String uriString, int maxBytes) {
        InputStream stream = null;
        try {
            Uri uri = Uri.parse(uriString);
            ContentResolver resolver = activity.getContentResolver();
            stream = resolver.openInputStream(uri);
            if (stream == null) return error("read", "打不开这个文件");

            int limit = maxBytes > 0 ? maxBytes : 8 * 1024 * 1024;
            ByteArrayOutputStream buffer = new ByteArrayOutputStream(Math.min(limit, 64 * 1024));
            byte[] chunk = new byte[64 * 1024];
            int total = 0;
            int read;

            while ((read = stream.read(chunk)) > 0) {
                if (total + read > limit) {
                    buffer.write(chunk, 0, Math.max(0, limit - total));
                    total = limit;
                    break;
                }
                buffer.write(chunk, 0, read);
                total += read;
            }

            JSONObject out = new JSONObject();
            out.put("base64", Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP));
            out.put("bytes", total);
            return out.toString();
        } catch (Exception problem) {
            return error("read", String.valueOf(problem.getMessage()));
        } finally {
            if (stream != null) {
                try {
                    stream.close();
                } catch (Exception ignored) {
                }
            }
        }
    }

    // ------------------------------------------------------------ 工具

    private static String buildPath(Uri treeUri) {
        try {
            String id = DocumentsContract.getTreeDocumentId(treeUri);
            int colon = id.indexOf(':');
            return colon >= 0 ? id.substring(colon + 1) : id;
        } catch (Exception ignored) {
            return "";
        }
    }

    private static String toTimestamp(long epochSeconds) {
        try {
            java.text.SimpleDateFormat format = new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm", java.util.Locale.CHINA);
            return format.format(new java.util.Date(epochSeconds * 1000L));
        } catch (Exception ignored) {
            return "";
        }
    }

    private static String safe(String value) {
        return value == null ? "" : value;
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
