// 부스트 로그 배경 (상태 블록형 · 고정 부분만) → assets/bg_done.jpg · bg_partial.jpg · bg_failed.jpg
// 글자(서버 이름 · 들어간/전체 개수 · 구매자 · 구독 기간 · 걸린 시간)는 Worker 가 그려요 (boostSvg) · node img-worker/make-boost.mjs
// (make-bg.mjs 는 예전 부스트 배경이라 다시 돌리지 마세요 — 이 파일이 bg_done/partial/failed 를 만들어요)
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, '..', 'package.json'))('playwright');
const F = (n) => 'data:font/otf;base64,' + readFileSync(join(here, '..', 'scripts/fonts', n)).toString('base64');
const logo = 'data:image/png;base64,' + readFileSync(join(here, '..', 'public/img/logo.png')).toString('base64');
const IC = {
  done: '<path d="M20 6L9 17l-5-5"/>',
  partial: '<path d="M12 4v10"/><path d="M12 19.5v.5"/>',
  failed: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const ST = {
  done: { a: '#22c55e', b: '#15803d', t: '부스트 완료' },
  partial: { a: '#fb923c', b: '#c2410c', t: '일부 완료' },
  failed: { a: '#f87171', b: '#b91c1c', t: '부스트 실패' },
};
// 좌표는 index.js 의 boostSvg 와 맞춰요 (가운데 y): 개수 420 · 서버 이름 262 · 줄 395/465/535
const html = (k, o) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:P;src:url(${F('SUIT-Bold.otf')});font-weight:700}@font-face{font-family:P;src:url(${F('SUIT-Heavy.otf')});font-weight:900}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:675px;overflow:hidden;position:relative;font-family:P;letter-spacing:-.025em;-webkit-font-smoothing:antialiased;background:#f6f7fb;color:#0f172a}
.l{position:absolute;left:0;top:0;width:420px;height:675px;background:linear-gradient(160deg,${o.a},${o.b})}
.c{position:absolute;left:115px;top:168px;width:190px;height:190px;border-radius:50%;background:rgba(255,255,255,.2);display:grid;place-items:center}
.c svg{width:110px;height:110px}
.s{position:absolute;left:0;width:420px;top:467px;text-align:center;font-size:28px;font-weight:700;color:rgba(255,255,255,.88)}
.br{position:absolute;left:490px;top:60px;display:flex;align-items:center;gap:14px;font-size:30px;font-weight:900}.br img{width:50px;height:50px;border-radius:12px}
.lab{position:absolute;left:490px;top:168px;font-size:28px;color:#94a3b8;font-weight:900;letter-spacing:.12em}
.row{position:absolute;left:490px;width:640px;font-size:32px;font-weight:700;color:#64748b;height:40px;line-height:40px}
.ln{position:absolute;left:490px;width:640px;height:2px;background:#e8ebf3}
</style></head><body><div class="l"></div>
<div class="c"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg></div>
<div class="s">${o.t}</div>
<div class="br"><img src="${logo}">A+ DECO</div><div class="lab">SERVER</div>
${[['구매자', 395], ['구독 기간', 465], ['걸린 시간', 535]].map(([t, y]) => `<div class="row" style="top:${y - 20}px">${t}</div><div class="ln" style="top:${y + 33}px"></div>`).join('')}
</body></html>`;
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1200, height: 675 } });
for (const [k, o] of Object.entries(ST)) {
  await pg.setContent(html(k, o));
  await pg.waitForTimeout(200);
  await pg.screenshot({ path: join(here, `assets/bg_${k}.jpg`), type: 'jpeg', quality: 92 });
}
await b.close();
console.log('assets/bg_done · partial · failed.jpg');
