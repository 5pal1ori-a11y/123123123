// 구매 · 부스트 로그 배경 (다크 · 고정 부분만) → assets/bg_buy.jpg · bg_done/partial/failed.jpg
// 글자(상품·서버 이름 · 금액 · 아래 4칸)는 Worker 가 그려요 (darkSvg) · node img-worker/make-logs.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, '..', 'package.json'))('playwright');
const F = (n) => 'data:font/otf;base64,' + readFileSync(join(here, '..', 'scripts/fonts', n)).toString('base64');
const logo = 'data:image/png;base64,' + readFileSync(join(here, '..', 'public/img/logo.png')).toString('base64');
const html = (o) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:P;src:url(${F('SUIT-Bold.otf')});font-weight:700}@font-face{font-family:P;src:url(${F('SUIT-Heavy.otf')});font-weight:900}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:675px;overflow:hidden;position:relative;font-family:P;letter-spacing:-.025em;-webkit-font-smoothing:antialiased;color:#fff;
  background:radial-gradient(60% 60% at 50% 110%,${o.glow} 0%,transparent 70%),#05070a}
.top{position:absolute;left:80px;right:80px;top:64px;display:flex;justify-content:space-between;align-items:center}
.br{display:flex;align-items:center;gap:14px;font-size:32px;font-weight:900}.br img{width:52px;height:52px;border-radius:12px}
.pill{display:flex;align-items:center;gap:12px;font-size:28px;font-weight:900;color:${o.text};border:2px solid ${o.glow};background:${o.bg};border-radius:99px;padding:10px 26px}
.pill i{width:14px;height:14px;border-radius:50%;background:${o.dot};box-shadow:0 0 14px ${o.dot}}
.lab{position:absolute;left:80px;top:190px;font-size:30px;color:#6b7280;font-weight:700}
.bot{position:absolute;left:80px;right:80px;top:520px;display:flex;gap:16px}
.bot div{flex:1;border-top:2px solid #1f2937;padding-top:18px}.bot small{display:block;font-size:24px;color:#6b7280;font-weight:700}
</style></head><body><div class="top"><div class="br"><img src="${logo}">A+ DECO</div><div class="pill"><i></i>${o.pill}</div></div>
<div class="lab">${o.label}</div>
<div class="bot">${o.cols.map((c) => `<div><small>${c}</small></div>`).join('')}</div></body></html>`;
const BOOST = ['구매자', '구독 기간', '못 넣은 부스트', '걸린 시간'];
const BG = {
  buy: { glow: '#065f46', bg: '#052e22', text: '#6ee7b7', dot: '#34d399', pill: '구매 완료', label: 'PRODUCT', cols: ['구매자', '수량', '경로', '주문'] },
  done: { glow: '#1e3a8a', bg: '#0b1a3d', text: '#93c5fd', dot: '#60a5fa', pill: '부스트 완료', label: 'SERVER', cols: BOOST },
  partial: { glow: '#7c2d12', bg: '#2a1406', text: '#fdba74', dot: '#fb923c', pill: '일부 완료', label: 'SERVER', cols: BOOST },
  failed: { glow: '#7f1d1d', bg: '#2a0a0d', text: '#fca5a5', dot: '#f87171', pill: '부스트 실패', label: 'SERVER', cols: BOOST },
};
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1200, height: 675 } });
for (const [k, o] of Object.entries(BG)) {
  await pg.setContent(html(o));
  await pg.waitForTimeout(200);
  await pg.screenshot({ path: join(here, `assets/bg_${k}.jpg`), type: 'jpeg', quality: 92 });
}
await b.close();
console.log('assets/bg_buy · done · partial · failed.jpg');
