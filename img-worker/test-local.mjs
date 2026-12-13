// 로컬 확인: node test-local.mjs → /tmp 대신 스크래치에 out_*.png (Worker 와 같은 코드로 그려봐요)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const here = new URL('.', import.meta.url).pathname;
const out = process.argv[2] || here;
let src = readFileSync(join(here, 'src/index.js'), 'utf8');
const buf = (p) => `new Uint8Array(readFileSync(${JSON.stringify(join(here, p))})).buffer`;
src = src
  .replace("import { initWasm, Resvg } from '@resvg/resvg-wasm';", `import { initWasm, Resvg } from ${JSON.stringify(join(here, 'node_modules/@resvg/resvg-wasm/index.mjs'))};\nimport { readFileSync } from 'node:fs';`)
  .replace("import wasm from '@resvg/resvg-wasm/index_bg.wasm';", `const wasm = readFileSync(${JSON.stringify(join(here, 'node_modules/@resvg/resvg-wasm/index_bg.wasm'))});`)
  .replace("import FONT from '../assets/font.otf';", `const FONT = ${buf('assets/font.otf')};`)
  .replace("import BG_DONE from '../assets/bg_done.jpg';", `const BG_DONE = ${buf('assets/bg_done.jpg')};`)
  .replace("import BG_PARTIAL from '../assets/bg_partial.jpg';", `const BG_PARTIAL = ${buf('assets/bg_partial.jpg')};`)
  .replace("import BG_FAILED from '../assets/bg_failed.jpg';", `const BG_FAILED = ${buf('assets/bg_failed.jpg')};`)
  .replace("import BG_BUY from '../assets/bg_buy.jpg';", `const BG_BUY = ${buf('assets/bg_buy.jpg')};`)
  .replace("import { GIFEncoder, quantize, applyPalette } from 'gifenc';", `import { GIFEncoder, quantize, applyPalette } from ${JSON.stringify(join(here, 'node_modules/gifenc/dist/gifenc.esm.js'))};`)
  .replace("import WL_CENTER from '../assets/wl_center.jpg';", `const WL_CENTER = ${buf('assets/wl_center.jpg')};`)
  .replace("import WL_SIDE from '../assets/wl_side.jpg';", `const WL_SIDE = ${buf('assets/wl_side.jpg')};`)
  .replace("import WL_CARD from '../assets/wl_card.jpg';", `const WL_CARD = ${buf('assets/wl_card.jpg')};`)
  .replace("import WL from '../assets/wl_slots.json';", `const WL = ${readFileSync(join(here, 'assets/wl_slots.json'), 'utf8')};`)
  .replace("import RV_QUOTE from '../assets/rv_quote.jpg';", `const RV_QUOTE = ${buf('assets/rv_quote.jpg')};`)
  .replace("import SHOP_ORBIT from '../assets/shop_orbit.jpg';", `const SHOP_ORBIT = ${buf('assets/shop_orbit.jpg')};`)
  .replace("import SHOP_ICON from '../assets/shop_icon.png';", `const SHOP_ICON = ${buf('assets/shop_icon.png')};`)
  .replace("import VF_BG from '../assets/vf_bg.jpg';", `const VF_BG = ${buf('assets/vf_bg.jpg')};`)
  .replace("import AP_WHITE from '../assets/aplus_white.png';", `const AP_WHITE = ${buf('assets/aplus_white.png')};`)
  .replace("import SLOTS from '../assets/slots.json';", `const SLOTS = ${readFileSync(join(here, 'assets/slots.json'), 'utf8')};`);
const tmp = join(out, '_w.mjs');
writeFileSync(tmp, src);
const W = (await import(tmp)).default;
const cases = [
  ['done', { state: 'done', user: '슬레시', server: 'REWORX', months: '3개월', ok: '6개', fail: '0개', time: '약 6분' }],
  ['partial', { state: 'partial', user: '아주아주긴사용자이름입니다요', server: '딸기상점 🍓 공식 커뮤니티 서버 이름이 아주 길어요', months: '1개월', ok: '12개', fail: '2개', time: '1분 23초' }],
  ['failed', { state: 'failed', user: 'strawberry_user', server: 'Berry Shop', months: '1개월', ok: '0개', fail: '2개', time: '35초' }],
];
const B = (f) => Array.from({ length: 48 }, (_, i) => f(i));
cases.push(['status', { overall: '모두 정상이에요', ok: true, when: '12.13 08:55 기준 · 5분마다 확인', rows: [
  { name: '웹서버', ok: true, sub: '온라인  87ms', pct: '100%', bars: B((i) => (i < 9 ? -1 : 1)) },
  { name: '디스코드 봇', ok: true, sub: '온라인  14ms', pct: '99.7%', bars: B((i) => (i < 9 ? -1 : i === 30 ? 0 : 1)) },
  { name: '데이터베이스', ok: true, sub: '온라인  170ms', pct: '100%', bars: B((i) => (i < 9 ? -1 : 1)) },
  { name: '이미지 서버', ok: false, sub: '오프라인  8000ms', pct: '96.4%', bars: B((i) => (i < 9 ? -1 : i > 45 ? 0 : 1)) }] }, 'status']);
cases.push(['queue', { open: 5, active: 2, est: '약 15분', per: 5, waiting: [12, 7, 3] }, 'queue'], ['queue_empty', { open: 1, active: 1, est: '바로 상담 가능', per: 5, waiting: [] }, 'queue'], ['queue_many', { open: 14, active: 2, est: '약 60분', per: 5, waiting: [95, 60, 41, 30, 22, 18, 12, 9, 5, 3, 2, 1] }, 'queue']);
cases.push(['stock', { sum: [{ t: '판매 중 9', on: true }, { t: '품절 2' }], groups: [
  { name: 'DISCORD', items: [{ name: '선택장식', price: '1,900원~', badge: '골라서 구매', kind: 'info' }, { name: '랜덤장식', price: '7,000원', badge: '즉시 발급', kind: 'info' }, { name: '랜덤번들', price: '4,500원', badge: '12개', kind: 'on' }, { name: '니트로', price: '7,000원', badge: '16개', kind: 'on' }, { name: '상단배너 30일', price: '3,000원', badge: '즉시 발급', kind: 'info' }] },
  { name: '서버 부스트', items: [{ name: '서버 부스트 1개월', price: '500원', badge: '86개', kind: 'on' }, { name: '서버 부스트 3개월', price: '800원', badge: '품절', kind: 'out' }] },
  { name: '기타', items: [{ name: '아주아주 긴 상품 이름이 들어가면 어떻게 될까요', price: '12,000원', badge: '3개', kind: 'on' }, { name: '테스트 상품', price: '1,000원', badge: '품절', kind: 'out' }] }] }, 'stock']);
cases.push(['buy', { product: '랜덤번들', qty: '1개', total: '5,000원', source: '디스코드', user: '슬레시', order: '#128' }, 'purchase-log'],
  ['buy_long', { product: '선택장식 · 아주 긴 이름의 프로필 효과 상품 Sakura Dreams', qty: '3개', total: '15,800원', source: '웹 상점', user: 'strawberry_user', order: '#1024' }, 'purchase-log']);
// 환영: MOCK_DECO 폴더의 mock_deco*.png 를 장식 그림 대신 (여기선 디스코드 CDN 이 막혀 있어서)
const MD = process.env.MOCK_DECO;
if (MD) {
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => { const m = String(u).match(/^https:\/\/mock\/(.+)$/); return m ? new Response(readFileSync(join(MD, m[1]))) : real(u, o); };
  const bg = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => `https://mock/mock_deco${i}.png`);
  for (const style of ['center', 'side', 'card']) cases.push([`wl_${style}`, { style, name: '슬레시', count: 128, date: '2026.12.07', deco: 'https://mock/mock_deco0.png', bg }, 'welcome']);
  cases.push(['shop', { decos: [0, 1, 2, 3, 4, 5, 6, 7, 0, 1].map((i) => `https://mock/mock_deco${i}.png`) }, 'shop-banner']);
  { const t0 = Date.now(); const r = await W.fetch(new Request('https://img/shop-gif', { method: 'POST', body: JSON.stringify({ items: [0, 1, 2, 3, 4, 5, 6, 7, 0, 1].map((i) => ({ deco: `https://mock/mock_deco${i}.png` })), width: 800 }) }));
    const g = new Uint8Array(await r.arrayBuffer()); writeFileSync(join(out, 'out_shop.gif'), g); console.log('gif', g.length, 'bytes', Date.now() - t0, 'ms'); }
  cases.push(['verify', { decos: [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3].map((i) => `https://mock/mock_deco${i}.png`) }, 'verify-banner']);
  cases.push(['wl_long', { style: 'side', name: '아주아주아주긴닉네임을가진사람입니다', count: 12345, date: '2026.12.07', deco: 'https://mock/mock_deco1.png', bg }, 'welcome']);
}
cases.push(['rv', { stars: 5, text: '진짜 빨라요! 결제하자마자 DM으로 선물 링크 와서 바로 적용했어요. 다음에도 여기서 살게요', name: '슬레시', product: '랜덤번들', date: '2026.12.07' }, 'review'],
  ['rv_short', { stars: 4, text: '좋아요 👍', name: 'strawberry_user', product: '선택장식 · Sakura Dreams', date: '2026.12.07' }, 'review'],
  ['rv_long', { stars: 3, text: '처음에는 반신반의했는데 생각보다 훨씬 빨리 와서 놀랐어요.\n다만 원하는 장식이 품절이라 다른 걸 골랐는데 그것도 마음에 들어요. 가격도 다른 곳보다 싸고 문의 답변도 친절했어요. 친구들한테도 추천했고 다음 달에도 또 올 것 같아요. 다음엔 니트로도 사볼게요 감사합니다 정말 최고예요', name: '아주아주긴닉네임을가진사람입니다요', product: '니트로', date: '2026.12.07' }, 'review']);
for (const [k, d, route = 'boost-log'] of cases) {
  const r = await W.fetch(new Request(`https://img/${route}`, { method: 'POST', body: JSON.stringify(d) }));
  writeFileSync(join(out, `out_${k}.png`), new Uint8Array(await r.arrayBuffer()));
}
console.log('ok');
