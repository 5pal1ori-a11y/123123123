package com.aplusdeco.deposit;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.regex.Pattern;

/** 은행 앱·문자 알림에서 입금 알림만 골라 서버로 전달 */
public class DepositListener extends NotificationListenerService {
    private static final Pattern KEYWORDS = Pattern.compile("입금|받았|보냈|송금|이체");
    private static final Pattern MONEY = Pattern.compile("[0-9]{1,3}(,[0-9]{3})+|[0-9]{4,}");

    @Override
    public void onListenerConnected() {
        Sender.log(this, "🔔 알림 감지 시작");
        Sender.flush(this);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (!Sender.prefs(this).getBoolean("enabled", true)) return;
            String pkg = sbn.getPackageName();
            if (pkg.equals(getPackageName())) return;
            Notification n = sbn.getNotification();
            if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            Bundle ex = n.extras;
            if (ex == null) return;
            String title = str(ex.getCharSequence(Notification.EXTRA_TITLE));
            String text = str(ex.getCharSequence(Notification.EXTRA_BIG_TEXT));
            if (text.isEmpty()) text = str(ex.getCharSequence(Notification.EXTRA_TEXT));
            String all = title + " " + text;
            if (!KEYWORDS.matcher(all).find() || !MONEY.matcher(all).find()) return;

            JSONObject o = new JSONObject();
            o.put("id", sha1(pkg + "|" + n.when + "|" + all));
            o.put("pkg", pkg);
            o.put("title", title);
            o.put("text", text);
            o.put("ts", System.currentTimeMillis());
            Sender.enqueue(this, o);
        } catch (Exception ignored) {
        }
    }

    private static String str(CharSequence s) { return s == null ? "" : s.toString().trim(); }

    private static String sha1(String s) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-1");
        byte[] d = md.digest(s.getBytes(StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        for (byte b : d) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
