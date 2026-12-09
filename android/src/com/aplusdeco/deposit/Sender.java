package com.aplusdeco.deposit;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 입금 알림을 서버로 전송. 실패하면 큐에 보관했다가 다음에 다시 보냄. */
public final class Sender {
    static final String PREF = "deco";
    private static final ExecutorService EX = Executors.newSingleThreadExecutor();
    private static final Object LOCK = new Object();

    public interface Callback { void done(int code, String body); }

    static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREF, Context.MODE_PRIVATE);
    }

    static String base(Context c) {
        String u = prefs(c).getString("url", "").trim();
        while (u.endsWith("/")) u = u.substring(0, u.length() - 1);
        return u;
    }

    static String key(Context c) { return prefs(c).getString("key", "").trim(); }

    static void enqueue(Context c, JSONObject item) {
        synchronized (LOCK) {
            JSONArray q = readArray(c, "queue");
            q.put(item);
            while (q.length() > 200) q.remove(0);
            prefs(c).edit().putString("queue", q.toString()).apply();
        }
        flush(c);
    }

    static int queueSize(Context c) {
        synchronized (LOCK) { return readArray(c, "queue").length(); }
    }

    static void flush(final Context ctx) {
        final Context c = ctx.getApplicationContext();
        EX.execute(new Runnable() {
            @Override public void run() {
                if (base(c).isEmpty() || key(c).isEmpty()) return;
                while (true) {
                    JSONObject item;
                    synchronized (LOCK) {
                        JSONArray q = readArray(c, "queue");
                        if (q.length() == 0) return;
                        item = q.optJSONObject(0);
                    }
                    if (item == null) { pop(c); continue; }
                    String[] res = http(c, "POST", "/api/deposit", item.toString());
                    int code = Integer.parseInt(res[0]);
                    if (code == 200) {
                        pop(c);
                        String summary = item.optString("title") + " " + item.optString("text");
                        boolean matched = res[1].contains("\"matched\":true");
                        boolean dup = res[1].contains("\"duplicate\":true");
                        log(c, (matched ? "✅ 자동충전 " : dup ? "↺ 중복 " : "📨 전송 ") + cut(summary, 60));
                    } else if (code == 401 || code == 400) {
                        pop(c);
                        log(c, "⚠️ 거부됨(" + code + ") 연동 키를 확인하세요");
                    } else {
                        log(c, "⏳ 전송 실패(" + code + ") 나중에 다시 시도");
                        return;
                    }
                }
            }
        });
    }

    static void ping(final Context ctx, final Callback cb) {
        final Context c = ctx.getApplicationContext();
        EX.execute(new Runnable() {
            @Override public void run() {
                String[] r = http(c, "GET", "/api/ping", null);
                cb.done(Integer.parseInt(r[0]), r[1]);
            }
        });
    }

    private static void pop(Context c) {
        synchronized (LOCK) {
            JSONArray q = readArray(c, "queue");
            if (q.length() > 0) q.remove(0);
            prefs(c).edit().putString("queue", q.toString()).apply();
        }
    }

    private static String[] http(Context c, String method, String path, String body) {
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(base(c) + path).openConnection();
            con.setRequestMethod(method);
            con.setConnectTimeout(10000);
            con.setReadTimeout(15000);
            con.setRequestProperty("X-Api-Key", key(c));
            con.setRequestProperty("User-Agent", "APlusDecoDeposit/1.0");
            if (body != null) {
                con.setDoOutput(true);
                con.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                OutputStream os = con.getOutputStream();
                os.write(body.getBytes(StandardCharsets.UTF_8));
                os.close();
            }
            int code = con.getResponseCode();
            InputStream in = code >= 400 ? con.getErrorStream() : con.getInputStream();
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            if (in != null) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                in.close();
            }
            return new String[]{String.valueOf(code), bo.toString("UTF-8")};
        } catch (Exception e) {
            return new String[]{"0", String.valueOf(e.getMessage())};
        } finally {
            if (con != null) con.disconnect();
        }
    }

    static void log(Context c, String line) {
        synchronized (LOCK) {
            JSONArray l = readArray(c, "log");
            String t = new SimpleDateFormat("MM/dd HH:mm", Locale.KOREA).format(new Date());
            l.put(t + "  " + line);
            while (l.length() > 40) l.remove(0);
            prefs(c).edit().putString("log", l.toString()).apply();
        }
    }

    static String logs(Context c) {
        JSONArray l;
        synchronized (LOCK) { l = readArray(c, "log"); }
        StringBuilder sb = new StringBuilder();
        for (int i = l.length() - 1; i >= 0; i--) sb.append(l.optString(i)).append('\n');
        return sb.length() == 0 ? "아직 기록이 없어요" : sb.toString().trim();
    }

    private static JSONArray readArray(Context c, String k) {
        try { return new JSONArray(prefs(c).getString(k, "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    static String cut(String s, int n) {
        s = s.replace('\n', ' ').trim();
        return s.length() > n ? s.substring(0, n) + "…" : s;
    }
}
