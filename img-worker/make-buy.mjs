// 구매 로그 배경 (다크 · 고정 부분만) → assets/bg_buy.jpg · 글자(상품 · 금액 · 구매자 · 수량 · 경로 · 주문)는 Worker 가 그려요 (buySvg)
// node img-worker/make-buy.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, '..', 'package.json'))('playwright');
const F = (n) => 'data:font/otf;base64,' + readFileSync(join(here, '..', 'scripts/fonts', n)).toString('base64');
const logo = 'data:image/png;base64,' + readFileSync(join(here, '..', 'public/img/logo.png')).toString('base64');
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:P;src:url(${F('SUIT-Bold.otf')});font-weight:700}@font-face{font-family:P;src:url(${F('SUIT-Heavy.otf')});font-weight:900}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:675px;overflow:hidden;position:relative;font-family:P;letter-spacing:-.025em;-webkit-font-smoothing:antialiased;color:#fff;
  background:radial-gradient(60% 60% at 50% 110%,#065f46 0%,transparent 70%),#05070a}
.top{position:absolute;left:80px;right:80px;top:64px;display:flex;justify-content:space-between;align-items:center}
.br{display:flex;align-items:center;gap:14px;font-size:32px;font-weight:900}.br img{width:52px;height:52px;border-radius:12px}
.pill{display:flex;align-items:center;gap:12px;font-size:28px;font-weight:900;color:#6ee7b7;border:2px solid #065f46;background:#052e22;border-radius:99px;padding:10px 26px}
.pill i{width:14px;height:14px;border-radius:50%;background:#34d399;box-shadow:0 0 14px #34d399}
.lab{position:absolute;left:80px;top:190px;font-size:30px;color:#6b7280;font-weight:700}
.bot{position:absolute;left:80px;right:80px;top:520px;display:flex;gap:16px}
.bot div{flex:1;border-top:2px solid #1f2937;padding-top:18px}.bot small{display:block;font-size:24px;color:#6b7280;font-weight:700}
</style></head><body><div class="top"><div class="br"><img src="${logo}">A+ DECO</div><div class="pill"><i></i>구매 완료</div></div>
<div class="lab">PRODUCT</div>
<div class="bot"><div><small>구매자</small></div><div><small>수량</small></div><div><small>경로</small></div><div><small>주문</small></div></div></body></html>`;
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1200, height: 675 } });
await pg.setContent(html);
await pg.waitForTimeout(200);
await pg.screenshot({ path: join(here, 'assets/bg_buy.jpg'), type: 'jpeg', quality: 92 });
await b.close();
console.log('assets/bg_buy.jpg');
