// 부스트 로그 배경 만들기 (고정 부분만) + 글자 자리 좌표 뽑기 → assets/bg_*.jpg, assets/slots.json
// ⚠ 부스트 로그 배경(bg_done/partial/failed)은 이제 make-boost.mjs 가 만들어요 — 이 파일은 slots.json · font.otf 용으로만
// node img-worker/make-bg.mjs
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, '..', 'package.json'))('playwright');
const F = (n) => 'data:font/otf;base64,' + readFileSync(join(here, '..', 'scripts/fonts', n)).toString('base64');
const AP = 'data:image/png;base64,' + readFileSync(join(here, 'assets/aplus_white.png')).toString('base64');
// 글꼴: FONT=SUIT node make-bg.mjs (scripts/fonts/<FONT>-Medium.otf · -SemiBold.otf)
const FONT = process.env.FONT || 'SUIT';
const FAMILY = { WantedSans: 'Wanted Sans', SUIT: 'SUIT', Pretendard: 'Pretendard' };
// 아주 두껍게: 작은 글자(500) = Bold · 큰 글자(600) = Heavy
const W = { 500: process.env.FONT_LIGHT || 'Bold', 600: process.env.FONT_HEAVY || 'Heavy' };
const fonts = `@font-face{font-family:P;src:url(${F(`${FONT}-${W[500]}.otf`)});font-weight:500}@font-face{font-family:P;src:url(${F(`${FONT}-${W[600]}.otf`)});font-weight:600}`;
const DISCORD = '<path fill="#fff" d="M19.6 5.6A16 16 0 0 0 15.6 4.3l-.5 1a15 15 0 0 0-6.2 0l-.5-1a16 16 0 0 0-4 1.3C1.8 9.4 1.1 13.1 1.4 16.8a16 16 0 0 0 4.9 2.5l1-1.6a10 10 0 0 1-1.6-.8l.4-.3a11.4 11.4 0 0 0 9.8 0l.4.3-1.6.8 1 1.6a16 16 0 0 0 4.9-2.5c.4-4.3-.7-8-2.9-11.2zM8.5 14.6c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2zm7 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2z"/>';
const OK = '<circle cx="12" cy="12" r="11" fill="#2fd27a"/><path d="M7 12.4l3.3 3.2L17 9" stroke="#06120b" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
const NO = '<circle cx="12" cy="12" r="11" fill="#ff5b6e"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="#1a0508" stroke-width="2.4" stroke-linecap="round"/>';
const CAL = '<rect x="2.5" y="4" width="19" height="17.5" rx="4" fill="#4f9dff"/><path d="M7.5 2v4M16.5 2v4" stroke="#4f9dff" stroke-width="2.4" stroke-linecap="round"/><path d="M2.5 9.5h19" stroke="#06102b" stroke-width="1.6"/><g fill="#06102b"><circle cx="8" cy="14" r="1.3"/><circle cx="12" cy="14" r="1.3"/><circle cx="16" cy="14" r="1.3"/><circle cx="8" cy="18" r="1.3"/></g>';
const ic = (p) => `<svg width="22" height="22" viewBox="0 0 24 24">${p}</svg>`;
// 상태별: 완료 · 일부 완료 · 실패 (빛 색 · 상태 표시 · 아래 문구)
const STATES = {
  done: { c: '#3d7bff', c2: '#7fb2ff', pill: '부스트 완료', dot: '#3d9bff', cap: '부스트를 성공적으로 넣었습니다' },
  partial: { c: '#ff9a2e', c2: '#ffc27a', pill: '일부 완료', dot: '#ffa53d', cap: '부스트를 일부만 넣었습니다 · 나머지는 환불돼요' },
  failed: { c: '#ff3d5a', c2: '#ff8a9a', pill: '부스트 실패', dot: '#ff4d66', cap: '부스트를 넣지 못했습니다 · 전액 환불돼요' },
};
const CART = '<path fill="#fff" d="M2.5 3.5h2.4l2.3 11.2a2 2 0 0 0 2 1.6h8.3a2 2 0 0 0 1.9-1.5l1.6-6.8H6.3" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill-opacity="0"/><circle cx="9.5" cy="20" r="1.7" fill="#fff"/><circle cx="17.5" cy="20" r="1.7" fill="#fff"/>';
const COIN = '<circle cx="12" cy="12" r="11" fill="#ffc54d"/><text x="12" y="16.3" text-anchor="middle" font-size="12" font-weight="700" fill="#3a2600" font-family="P">₩</text>';
const BOX = '<path d="M12 1.8 21.5 7v10L12 22.2 2.5 17V7z" fill="#4f9dff"/><path d="M2.5 7 12 12.2 21.5 7M12 12.2v10" stroke="#06102b" stroke-width="1.5" fill="none"/>';
const PIN = '<circle cx="12" cy="12" r="11" fill="#a78bfa"/><path d="M7 12h10M13 8l4 4-4 4" stroke="#140a2b" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
const BOOST_PARTS = { tile: DISCORD, tileBg: '#5865f2', label: 'SERVER', top: 'server', stats: [[OK, '들어간 부스트', 'ok'], [NO, '못 넣은 부스트', 'fail'], [CAL, '구독 기간', 'months']], big: [['구매자', 'user'], ['걸린 시간', 'time']] };
const BUY_PARTS = { tile: CART, tileBg: 'linear-gradient(160deg,#34d399,#0ea371)', label: 'PRODUCT', top: 'product', stats: [[BOX, '수량', 'qty'], [COIN, '결제 금액', 'total'], [PIN, '구매 경로', 'source']], big: [['구매자', 'user'], ['주문 번호', 'order']] };
const html = (st, P = BOOST_PARTS) => `<!doctype html><html><head><meta charset="utf-8"><style>${fonts}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:675px;overflow:hidden;position:relative;font-family:P;color:#fff;background:#000;-webkit-font-smoothing:antialiased}
.glow{position:absolute;left:-10%;right:-10%;top:420px;height:420px;background:radial-gradient(50% 50% at 50% 40%,${st.c}cc,${st.c}44 45%,transparent 72%);filter:blur(30px)}
.glow2{position:absolute;left:20%;right:20%;top:470px;height:160px;background:radial-gradient(50% 50% at 50% 50%,${st.c2}88,transparent 70%);filter:blur(24px)}
.logo{position:absolute;top:70px;left:0;right:0;display:flex;justify-content:center;align-items:center;gap:18px}
.logo img{height:52px}.logo b{font-size:46px;font-weight:600;letter-spacing:-.02em}
.card{position:absolute;left:140px;top:184px;width:920px;height:336px;border-radius:34px;
 background:linear-gradient(180deg,#141519f2 0%,#101114f2 55%,${st.c}33 100%);
 border:1.5px solid #ffffff1f;box-shadow:0 0 0 1px #00000080,0 18px 60px -8px ${st.c}aa,inset 0 -2px 0 ${st.c2}cc,inset 0 1px 0 #ffffff14;padding:30px 30px}
.top{display:flex;align-items:center;height:72px}
.dc{width:72px;height:72px;border-radius:20px;background:${P.tileBg};display:grid;place-items:center;margin-left:8px}
.who{margin-left:24px}.who small{display:block;font-size:17px;font-weight:500;letter-spacing:.04em;color:#9a9ca5}.who .v{width:520px;height:36px;margin-top:4px}
.pill{margin-left:auto;height:48px;padding:0 22px;border-radius:24px;background:#ffffff10;border:1px solid #ffffff14;display:flex;align-items:center;gap:12px;font-size:18px;font-weight:500;color:#e4e6ee}
.pill i{width:10px;height:10px;border-radius:50%;background:${st.dot};box-shadow:0 0 12px ${st.dot}}
.stats{display:flex;gap:14px;margin-top:20px}
.st{flex:1;height:74px;border-radius:16px;background:#ffffff08;border:1px solid #ffffff17;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}
.st span{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:500;color:#c9cbd3}.st .v{width:220px;height:28px}
.big{display:flex;gap:16px;margin-top:16px}
.bg{flex:1;height:92px;border-radius:20px;background:linear-gradient(180deg,#ffffff0a,#ffffff12);border:1px solid #ffffff1c;padding:16px 24px}
.bg span{font-size:16px;font-weight:500;color:#c9cbd3}.bg .v{width:370px;height:36px;margin-top:4px}
.cap.hero{position:absolute;left:0;right:0;width:1200px;text-align:center;top:548px;font-size:40px;font-weight:600;letter-spacing:-.03em;color:#fff;text-shadow:0 4px 30px ${st.c}}
.cap{position:absolute;top:566px;left:0;right:0;text-align:center;font-size:21px;font-weight:500;color:#e8ebf5;letter-spacing:-.01em}
</style></head><body><div class="glow"></div><div class="glow2"></div>
<div class="logo"><img src="${AP}"><b>A+ DECO</b></div>
<div class="card">
 <div class="top"><div class="dc"><svg width="42" height="42" viewBox="0 0 24 24">${P.tile}</svg></div>
  <div class="who"><small>${P.label}</small><div class="v" data-slot="${P.top}" data-a="l" data-z="30"></div></div>
  <div class="pill"><i></i>${st.pill}</div></div>
 <div class="stats">${P.stats.map(([icon, l, id]) => `<div class="st"><span>${ic(icon)}${l}</span><div class="v" data-slot="${id}" data-a="m" data-z="22"></div></div>`).join('')}</div>
 <div class="big">${P.big.map(([l, id]) => `<div class="bg"><span>${l}</span><div class="v" data-slot="${id}" data-a="l" data-z="30"></div></div>`).join('')}</div>
</div>
<div class="cap${st.big ? ' hero' : ''}">${st.cap}</div>
</body></html>`;

const BUY = { c: '#10b981', c2: '#6ee7b7', pill: '구매 완료', dot: '#34d399', cap: '주문이 완료되었어요', big: true };
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 675 } });
const grab = () => p.evaluate(() => [...document.querySelectorAll('[data-slot]')].map((el) => { const r = el.getBoundingClientRect(); return { id: el.dataset.slot, a: el.dataset.a, z: +el.dataset.z, x: r.left, y: r.top, w: r.width, h: r.height }; }));
let slots;
for (const [k, st] of Object.entries(STATES)) {
  await p.setContent(html(st));
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: join(here, `assets/bg_${k}.jpg`), type: 'jpeg', quality: 90 });
  slots ||= await grab();
}
await p.setContent(html(BUY, BUY_PARTS));
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: join(here, 'assets/bg_buy.jpg'), type: 'jpeg', quality: 90 });
const buySlots = await grab();
await b.close();
writeFileSync(join(here, 'assets/slots.json'), JSON.stringify({ family: FAMILY[FONT] || FONT, slots, buy: buySlots }, null, 1));
copyFileSync(join(here, '..', 'scripts/fonts', `${FONT}-${W[600]}.otf`), join(here, 'assets/font.otf'));
console.log('ok');
