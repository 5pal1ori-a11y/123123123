package com.aplusdeco.deposit;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final int PINK = 0xFFF9C3D8, PINK_BG = 0xFFFFF4F8, INK = 0xFF8A3D5F, SUB = 0xFFB07A93,
            MINT = 0xFFB5E6D0, MINT_INK = 0xFF2F7D60, BUTTER = 0xFFFFE59A, LAV = 0xFFD5C3FB, LINE = 0xFFF3DCE6;

    private EditText url, key;
    private TextView status, logs;
    private Switch enabled;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(PINK_BG);
        if (Build.VERSION.SDK_INT >= 23) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(PINK_BG);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(28), dp(20), dp(28));
        scroll.addView(root);

        TextView pill = label("A+ DECO", 12, INK, true);
        pill.setLetterSpacing(0.15f);
        pill.setPadding(dp(12), dp(5), dp(12), dp(5));
        pill.setBackground(round(Color.WHITE, 99, 0));
        LinearLayout.LayoutParams pl = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        root.addView(pill, pl);
        TextView title = label("입금 알림 연동", 26, INK, true);
        title.setPadding(0, dp(10), 0, 0);
        root.addView(title);
        root.addView(label("은행 입금 알림을 받아 자동으로 충전을 승인해요", 14, SUB, false));

        // 상태 카드
        LinearLayout sc = card(root, MINT);
        status = label("", 14, MINT_INK, true);
        sc.addView(status);

        // 연결 설정
        LinearLayout cc = card(root, Color.WHITE);
        cc.addView(label("서버 주소", 13, SUB, true));
        url = field("https://aplus-deco.xxxx.workers.dev", false);
        cc.addView(url);
        cc.addView(space(10));
        cc.addView(label("연동 키", 13, SUB, true));
        key = field("디스코드 /자판기설정 → APK 연동", true);
        cc.addView(key);
        cc.addView(space(12));
        enabled = new Switch(this);
        enabled.setText("알림 전달 켜기");
        enabled.setTextColor(INK);
        enabled.setTextSize(15);
        cc.addView(enabled);
        cc.addView(space(12));
        LinearLayout r1 = hrow(cc);
        r1.addView(button("저장", PINK, new View.OnClickListener() { public void onClick(View v) { save(); } }), weight());
        r1.addView(gap());
        r1.addView(button("연결 테스트", LAV, new View.OnClickListener() { public void onClick(View v) { test(); } }), weight());

        // 권한
        LinearLayout pc = card(root, Color.WHITE);
        pc.addView(label("필수 권한", 15, INK, true));
        pc.addView(label("알림 접근을 허용해야 입금 알림을 읽을 수 있어요. 배터리 최적화를 끄면 백그라운드에서 끊기지 않아요.", 13, SUB, false));
        pc.addView(space(10));
        LinearLayout r2 = hrow(pc);
        r2.addView(button("알림 접근 허용", BUTTER, new View.OnClickListener() {
            public void onClick(View v) { startActivity(new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")); }
        }), weight());
        r2.addView(gap());
        r2.addView(button("배터리 최적화 끄기", MINT, new View.OnClickListener() { public void onClick(View v) { battery(); } }), weight());

        // 기록
        LinearLayout lc = card(root, Color.WHITE);
        lc.addView(label("최근 기록", 15, INK, true));
        logs = label("", 12, SUB, false);
        logs.setTypeface(Typeface.MONOSPACE);
        logs.setLineSpacing(dp(3), 1f);
        logs.setPadding(0, dp(8), 0, 0);
        lc.addView(logs);

        setContentView(scroll);
        url.setText(Sender.prefs(this).getString("url", ""));
        key.setText(Sender.prefs(this).getString("key", ""));
        enabled.setChecked(Sender.prefs(this).getBoolean("enabled", true));
    }

    @Override
    protected void onResume() {
        super.onResume();
        Sender.flush(this);
        refresh();
    }

    private void refresh() {
        boolean access = hasAccess();
        int q = Sender.queueSize(this);
        String s = (access ? "● 알림 접근 허용됨" : "○ 알림 접근 권한이 필요해요")
                + "\n" + (Sender.base(this).isEmpty() || Sender.key(this).isEmpty() ? "○ 서버 정보를 입력하세요" : "● 서버 정보 저장됨")
                + (q > 0 ? "\n⏳ 전송 대기 " + q + "건" : "");
        status.setText(s);
        ((View) status.getParent()).setBackground(round(access ? MINT : BUTTER, 20, 0));
        status.setTextColor(access ? MINT_INK : 0xFF8A6A10);
        logs.setText(Sender.logs(this));
    }

    private void save() {
        Sender.prefs(this).edit()
                .putString("url", url.getText().toString().trim())
                .putString("key", key.getText().toString().trim())
                .putBoolean("enabled", enabled.isChecked())
                .apply();
        Toast.makeText(this, "저장했어요", Toast.LENGTH_SHORT).show();
        Sender.flush(this);
        refresh();
    }

    private void test() {
        save();
        Sender.ping(this, new Sender.Callback() {
            public void done(final int code, final String body) {
                runOnUiThread(new Runnable() {
                    public void run() {
                        String m = code == 200 ? "✅ 연결 성공" : code == 401 ? "⚠️ 연동 키가 올바르지 않아요" : "⚠️ 연결 실패 (" + code + ")";
                        Sender.log(MainActivity.this, m);
                        Toast.makeText(MainActivity.this, m, Toast.LENGTH_SHORT).show();
                        refresh();
                    }
                });
            }
        });
    }

    private void battery() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (Build.VERSION.SDK_INT >= 23 && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
                startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
            } else {
                Toast.makeText(this, "이미 꺼져 있어요", Toast.LENGTH_SHORT).show();
            }
        } catch (Exception e) {
            startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
        }
    }

    private boolean hasAccess() {
        String flat = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        return flat != null && flat.contains(new ComponentName(this, DepositListener.class).flattenToString());
    }

    /* ── UI 헬퍼 ── */
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private GradientDrawable round(int color, int radius, int stroke) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(radius));
        if (stroke != 0) g.setStroke(dp(1), stroke);
        return g;
    }

    private TextView label(String t, int sp, int color, boolean bold) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(sp);
        v.setTextColor(color);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        return v;
    }

    private LinearLayout card(LinearLayout parent, int color) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(18), dp(16), dp(18), dp(16));
        c.setBackground(round(color, 20, color == Color.WHITE ? LINE : 0));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(16);
        parent.addView(c, lp);
        return c;
    }

    private EditText field(String hint, boolean secret) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setSingleLine(true);
        e.setTextSize(14);
        e.setTextColor(INK);
        e.setHintTextColor(0xFFD3A9BC);
        e.setPadding(dp(14), dp(12), dp(14), dp(12));
        e.setBackground(round(PINK_BG, 14, LINE));
        e.setInputType(secret ? InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD : InputType.TYPE_TEXT_VARIATION_URI);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(6);
        e.setLayoutParams(lp);
        return e;
    }

    private Button button(String t, int color, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setTextColor(INK);
        b.setTextSize(14);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setStateListAnimator(null);
        b.setBackground(round(color, 14, 0));
        b.setOnClickListener(l);
        return b;
    }

    private LinearLayout hrow(LinearLayout parent) {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.setGravity(Gravity.CENTER_VERTICAL);
        parent.addView(r, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return r;
    }

    private LinearLayout.LayoutParams weight() { return new LinearLayout.LayoutParams(0, dp(46), 1f); }

    private View gap() { View v = new View(this); v.setLayoutParams(new LinearLayout.LayoutParams(dp(10), 1)); return v; }

    private View space(int h) { View v = new View(this); v.setLayoutParams(new LinearLayout.LayoutParams(1, dp(h))); return v; }
}
