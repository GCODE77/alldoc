package kr.docedit.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;

/**
 * 안드로이드 연결 프로그램(보기)과 공유(보내기)로 들어온 파일을 앱 캐시로 복사해 웹 화면에 알리고,
 * 웹 화면의 저장 요청을 기기의 다운로드 폴더(MediaStore)에 쓴다. 네트워크는 쓰지 않는다.
 */
@CapacitorPlugin(name = "DocBridge")
public class DocBridgePlugin extends Plugin {
    private static final long MAX_BYTES = 50L * 1024 * 1024; // 웹의 DEFAULT_MAX_BYTES 와 같다

    private JSObject pending;
    private final Object lock = new Object();

    // 저장 진행 상태(한 번에 1건)
    private Uri saveUri;
    private OutputStream saveOut;

    @Override
    public void load() {
        cleanIncoming();
        handleIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleIntent(intent);
    }

    private File incomingRoot() {
        return new File(getContext().getCacheDir(), "incoming");
    }

    private void cleanIncoming() {
        deleteTree(incomingRoot());
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private static String safeName(String raw) {
        String n = raw == null ? "" : raw;
        int i = Math.max(n.lastIndexOf('/'), n.lastIndexOf('\\'));
        if (i >= 0) n = n.substring(i + 1);
        n = n.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        if (n.length() > 100) n = n.substring(n.length() - 100);
        if (n.isEmpty() || n.equals(".") || n.equals("..")) n = "shared";
        return n;
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Uri uri;
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            //noinspection deprecation
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        } else {
            return;
        }
        // 한 번 처리한 인텐트는 다시 처리하지 않는다
        intent.setAction(null);
        if (uri == null) return;
        final Uri src = uri;
        new Thread(() -> copyIncoming(src), "docbridge-copy").start();
    }

    private void copyIncoming(Uri uri) {
        JSObject result = new JSObject();
        result.put("id", UUID.randomUUID().toString());
        // 내용 제공자(content) 주소만 받는다. file 주소는 앱 내부 파일을 가리킬 수 있어 거절한다.
        if (!"content".equals(uri.getScheme())) {
            result.put("error", "unsupported");
            publish(result);
            return;
        }
        ContentResolver cr = getContext().getContentResolver();
        String name = null;
        try (Cursor c = cr.query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Exception ignored) {
            // 이름을 못 얻으면 주소의 마지막 조각을 쓴다
        }
        if (name == null) name = uri.getLastPathSegment();
        name = safeName(name);
        File dir = new File(incomingRoot(), result.getString("id"));
        File out = new File(dir, name);
        long total = 0;
        boolean tooBig = false;
        try (InputStream in = cr.openInputStream(uri)) {
            if (in == null) throw new IllegalStateException("스트림 없음");
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            try (FileOutputStream fo = new FileOutputStream(out)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > MAX_BYTES) {
                        tooBig = true;
                        break;
                    }
                    fo.write(buf, 0, n);
                }
            }
        } catch (Exception e) {
            deleteTree(dir);
            result.put("error", "read");
            publish(result);
            return;
        }
        if (tooBig) {
            deleteTree(dir);
            result.put("error", "toobig");
            publish(result);
            return;
        }
        result.put("path", out.getAbsolutePath());
        result.put("name", name);
        result.put("size", total);
        publish(result);
    }

    private void publish(JSObject obj) {
        synchronized (lock) {
            pending = obj;
        }
        notifyListeners("incomingFile", obj, true);
    }

    /** 웹 화면이 시작할 때 아직 처리하지 않은 들어온 파일을 가져간다. */
    @PluginMethod
    public void getPendingFile(PluginCall call) {
        JSObject r;
        synchronized (lock) {
            r = pending;
            pending = null;
        }
        call.resolve(r == null ? new JSObject() : r);
    }

    /** 처리를 마친 들어온 파일의 캐시 복사본을 지운다. */
    @PluginMethod
    public void discardIncoming(PluginCall call) {
        String id = call.getString("id");
        if (id != null && id.matches("[0-9a-fA-F-]{36}")) deleteTree(new File(incomingRoot(), id));
        call.resolve();
    }

    /** 다운로드 폴더에 새 파일 쓰기를 시작한다. 같은 이름이 있으면 시스템이 이름 뒤에 번호를 붙인다. */
    @PluginMethod
    public void beginSave(PluginCall call) {
        abortSaveQuietly();
        String name = safeName(call.getString("name"));
        String mime = call.getString("mime", "application/octet-stream");
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            ContentResolver cr = getContext().getContentResolver();
            Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) throw new IllegalStateException("저장 위치를 만들지 못했습니다");
            saveUri = uri;
            saveOut = cr.openOutputStream(uri);
            if (saveOut == null) throw new IllegalStateException("저장 스트림을 열지 못했습니다");
            call.resolve();
        } catch (Exception e) {
            abortSaveQuietly();
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void appendChunk(PluginCall call) {
        if (saveOut == null) {
            call.reject("저장이 시작되지 않았습니다");
            return;
        }
        try {
            String data = call.getString("data", "");
            saveOut.write(Base64.decode(data, Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            abortSaveQuietly();
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void finishSave(PluginCall call) {
        if (saveOut == null || saveUri == null) {
            call.reject("저장이 시작되지 않았습니다");
            return;
        }
        try {
            saveOut.close();
            saveOut = null;
            ContentResolver cr = getContext().getContentResolver();
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(saveUri, v, null, null);
            String shown = null;
            try (Cursor c = cr.query(saveUri, new String[] {MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) shown = c.getString(0);
            }
            JSObject r = new JSObject();
            r.put("name", shown);
            r.put("uri", saveUri.toString());
            r.put("folder", Environment.DIRECTORY_DOWNLOADS);
            call.resolve(r);
        } catch (Exception e) {
            abortSaveQuietly();
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void abortSave(PluginCall call) {
        abortSaveQuietly();
        call.resolve();
    }

    private void abortSaveQuietly() {
        try {
            if (saveOut != null) saveOut.close();
        } catch (Exception ignored) {
            // 무시
        }
        saveOut = null;
        if (saveUri != null) {
            try {
                getContext().getContentResolver().delete(saveUri, null, null);
            } catch (Exception ignored) {
                // 무시
            }
            saveUri = null;
        }
    }

    /** 새 버전 설치 파일 주소를 시스템 브라우저(다운로드)로 연다. 이 저장소의 릴리즈 내려받기 주소만 허용한다. */
    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url", "");
        // 42단계: 새 버전 받기 말고는 무료 AI 로그인과 채팅 사이트만 연다(aiwrite.js 의 CHAT_SITES 와 같게)
        boolean allowed = url != null && (url.startsWith("https://github.com/GCODE77/alldoc/releases/download/")
            || url.startsWith("https://openrouter.ai/auth?")
            || url.equals("https://chatgpt.com/") || url.equals("https://claude.ai/new")
            || url.equals("https://gemini.google.com/app") || url.equals("https://www.meta.ai/"));
        if (!allowed) {
            call.reject("허용하지 않는 주소입니다");
            return;
        }
        try {
            Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(view);
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /** 저장한 파일을 안드로이드 공유 시트로 보낸다. */
    @PluginMethod
    public void shareSaved(PluginCall call) {
        String uriStr = call.getString("uri");
        String mime = call.getString("mime", "application/octet-stream");
        if (uriStr == null) {
            call.reject("주소가 없습니다");
            return;
        }
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, Uri.parse(uriStr));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "공유");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }
}
