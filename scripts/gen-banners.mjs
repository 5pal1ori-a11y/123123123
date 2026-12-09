// 배너 다시 만들기 — 'Discord DECO' 이미지 스타일 (로열 블루 + 크고 부드러운 유리 곡선 + 흰 아이콘 + 흰 굵은 글씨, 타일 없음)
// node scripts/gen-banners.mjs [이름...]   → public/img/*.jpg (1280x720)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(join(root, 'scripts/gen-assets.mjs'), 'utf8');
// 아이콘 모양은 gen-assets.mjs 의 G 를 그대로 사용
const G = Object.fromEntries([...src.matchAll(/^\s+([a-z]+):\s+`([^`]+)`,$/gm)].map((m) => [m[1], m[2]]));
G.ticket = G.ticket.replace(' stroke-dasharray="5 7"', ''); // 큰 크기에선 점선 대신 실선

const BANNERS = [
  ['notice', 'notice', 'Notice'], ['products', 'box', 'Products'], ['buy', 'cart', 'Purchase'], ['charge', 'coin', 'Charge'],
  ['info', 'user', 'My Page'], ['done', 'gift', 'Thank you'], ['review', 'star', 'Review'], ['ticket', 'chat', 'Support'],
  ['ticket_open', 'ticket', 'Ticket'], ['welcome', 'hello', 'Welcome'], ['verify', 'shield', 'Verify'], ['settings', 'gear', 'Settings'],
  ['log', 'log', 'Log'], ['queue', 'hourglass', 'Waiting'], ['suggest', 'mail', 'Feedback'], ['stock', 'box', 'Stock'],
  ['rank', 'crown', 'Ranking'], ['giveaway', 'gift', 'Giveaway'],
  ['invite', 'people', 'Invite'], ['randombox', 'gift', 'Random Box'], ['terms', 'log', 'Terms'],
];

const otf = (n) => 'data:font/otf;base64,' + readFileSync(join(root, 'scripts/fonts', n)).toString('base64');
const woff = (n) => 'data:font/woff2;base64,' + readFileSync(join(root, 'scripts/fonts', n)).toString('base64');
const sparkle = (x, y, s) => `<svg style="position:absolute;left:${x}px;top:${y}px;filter:drop-shadow(0 0 6px #fff) drop-shadow(0 0 16px #cfe9ff)" width="${s}" height="${s}" viewBox="0 0 128 128"><path d="M64 0 C66.5 50 78 61.5 128 64 C78 66.5 66.5 78 64 128 C61.5 78 50 66.5 0 64 C50 61.5 61.5 50 64 0Z" fill="#fff"/></svg>`;
const icon = (name) => `<svg width="150" height="150" viewBox="0 0 128 128" style="filter:drop-shadow(0 10px 24px #001a8a55)">
  <g transform="translate(64 64) scale(1.38) translate(-64 -64)" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">${G[name].replace(/class="f"/g, 'fill="#fff" stroke="none"')}</g></svg>`;

const html = (ic, title) => `<!doctype html><html><head><style>
  @font-face{font-family:N;src:url(${woff('nunito-latin-900-normal.woff2')});font-weight:900}
  *{margin:0;box-sizing:border-box}
  body{width:1280px;height:720px;overflow:hidden;position:relative;
    background:
      radial-gradient(40% 55% at 0% 0%, #e6f5ff 0%, #9fd3ff 30%, transparent 70%),
      radial-gradient(38% 50% at 0% 100%, #e3f2ff 0%, #8cc4ff 35%, transparent 72%),
      radial-gradient(30% 45% at 100% 85%, #a9d8ff 0%, transparent 70%),
      radial-gradient(60% 60% at 52% 52%, #0a2fd6 0%, #1238e6 40%, transparent 80%),
      linear-gradient(110deg, #5aa6ff 0%, #2a62f5 28%, #1236e4 50%, #1a4cf2 75%, #3a7cff 100%)}
  svg.bg{position:absolute;inset:0}
  .mid{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:44px;padding-bottom:6px}
  h1{font-family:N;font-weight:900;font-size:138px;letter-spacing:-.005em;color:#fff;line-height:1;margin-top:-10px;text-shadow:0 10px 34px #001a8a45}
</style></head><body>
<svg class="bg" viewBox="0 0 1280 720" preserveAspectRatio="none">
  <defs>
    <linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".30"/><stop offset=".55" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="b" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe4ff" stop-opacity=".55"/><stop offset=".6" stop-color="#6aa8ff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="c" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#f2f9ff" stop-opacity=".85"/><stop offset=".45" stop-color="#9ccaff" stop-opacity=".35"/><stop offset="1" stop-color="#5b8dff" stop-opacity="0"/></linearGradient>
    <filter id="s"><feGaussianBlur stdDeviation="1.2"/></filter>
    <filter id="soft"><feGaussianBlur stdDeviation="18"/></filter>
  </defs>
  <!-- 위쪽: 가운데에서 오른쪽 아래로 크게 휘는 유리 곡면 -->
  <path d="M520 -10 C640 150 700 210 860 250 C1000 285 1120 250 1290 120 L1290 -10 Z" fill="url(#a)"/>
  <path d="M520 -10 C640 150 700 210 860 250 C1000 285 1120 250 1290 120" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2" filter="url(#s)"/>
  <!-- 오른쪽 큰 원호 -->
  <path d="M820 300 C1000 160 1240 200 1290 300 L1290 760 L760 760 C700 560 720 400 820 300 Z" fill="url(#b)" opacity=".75"/>
  <path d="M760 760 C700 560 720 400 820 300 C1000 160 1240 200 1290 300" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2" filter="url(#s)"/>
  <!-- 왼쪽 아래 밝은 곡면 -->
  <path d="M-10 420 C160 380 360 430 520 600 C580 660 600 700 610 730 L-10 730 Z" fill="url(#c)"/>
  <path d="M-10 420 C160 380 360 430 520 600 C580 660 600 700 610 730" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="2" filter="url(#s)"/>
  <!-- 아래쪽 넓은 곡선 -->
  <path d="M520 730 C700 600 980 520 1290 500 L1290 730 Z" fill="url(#c)" opacity=".55"/>
  <path d="M520 730 C700 600 980 520 1290 500" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.6" filter="url(#s)"/>
  <!-- 왼쪽 위 얇은 원호 -->
  <path d="M-10 250 C180 120 420 70 700 80" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="1.6" filter="url(#s)"/>
  <ellipse cx="640" cy="370" rx="360" ry="170" fill="#0a2bd0" opacity=".35" filter="url(#soft)"/>
</svg>
${sparkle(150, 150, 74)}${sparkle(1080, 470, 70)}${sparkle(230, 560, 44)}
<div class="mid">${icon(ic)}<h1>${title}</h1></div>
</body></html>`;

// 'Discord DECO' 소개 이미지와 같은 모양 (디스코드 로고 + 글자) — 템플릿용
const CLYDE = `<svg width="190" height="147" viewBox="0 0 71 55" style="filter:drop-shadow(0 10px 24px #001a8a55)"><path fill="#fff" d="M60.1045 4.8978C55.5792 2.8214 50.7265 1.2916 45.6527 0.41542C45.5603 0.39851 45.468 0.440769 45.4204 0.525289C44.7963 1.6353 44.105 3.0834 43.6209 4.2216C38.1637 3.4046 32.7345 3.4046 27.3892 4.2216C26.905 3.0581 26.1886 1.6353 25.5617 0.525289C25.5141 0.443589 25.4218 0.40133 25.3294 0.41542C20.2584 1.2888 15.4057 2.8186 10.8776 4.8978C10.8384 4.9147 10.8048 4.9429 10.7825 4.9795C1.57795 18.7309 -0.943561 32.1443 0.293408 45.3914C0.299005 45.4562 0.335386 45.5182 0.385761 45.5576C6.45866 50.0174 12.3413 52.7249 18.1147 54.5195C18.2071 54.5477 18.305 54.5139 18.3638 54.4378C19.7295 52.5728 20.9469 50.6063 21.9907 48.5383C22.0523 48.4172 21.9935 48.2735 21.8676 48.2256C19.9366 47.4931 18.0979 46.6 16.3292 45.5858C16.1893 45.5041 16.1781 45.304 16.3068 45.2082C16.679 44.9293 17.0513 44.6391 17.4067 44.3461C17.471 44.2926 17.5606 44.2813 17.6362 44.3151C29.2558 49.6202 41.8354 49.6202 53.3179 44.3151C53.3935 44.2785 53.4831 44.2898 53.5502 44.3433C53.9057 44.6363 54.2779 44.9293 54.6529 45.2082C54.7816 45.304 54.7732 45.5041 54.6333 45.5858C52.8646 46.6197 51.0259 47.4931 49.0921 48.2228C48.9662 48.2707 48.9102 48.4172 48.9718 48.5383C50.038 50.6034 51.2554 52.5699 52.5959 54.435C52.6519 54.5139 52.7526 54.5477 52.845 54.5195C58.6464 52.7249 64.529 50.0174 70.6019 45.5576C70.6551 45.5182 70.6887 45.459 70.6943 45.3942C72.1747 30.0791 68.2147 16.7757 60.1968 4.9823C60.1772 4.9429 60.1437 4.9147 60.1045 4.8978ZM23.7259 37.3253C20.2276 37.3253 17.3451 34.1136 17.3451 30.1693C17.3451 26.225 20.1717 23.0133 23.7259 23.0133C27.308 23.0133 30.1626 26.2532 30.1066 30.1693C30.1066 34.1136 27.28 37.3253 23.7259 37.3253ZM47.3178 37.3253C43.8196 37.3253 40.9371 34.1136 40.9371 30.1693C40.9371 26.225 43.7636 23.0133 47.3178 23.0133C50.9 23.0133 53.7545 26.2532 53.6986 30.1693C53.6986 34.1136 50.9 37.3253 47.3178 37.3253Z"/></svg>`;
const INTROS = [['nitro_intro', 'Discord NITRO'], ['boost_intro', 'Discord BOOST']];
const introHtml = (title) => html('gift', title).replace(/<svg width="150"[\s\S]*?<\/svg>/, CLYDE).replace('font-size:138px', 'font-size:122px');

// 상품 정사각형 이미지 (글자 없이 아이콘만) — [파일, 아이콘]
const TILES = [['p_pick', 'palette'], ['p_random', 'gift'], ['p_bundle', 'box'], ['p_boost', 'rocket'], ['p_nitro', 'crown']];
const tileHtml = (ic) => html(ic, '').replace(/<svg class="bg"[\s\S]*?<\/svg>/, '<div style="position:absolute;width:620px;height:620px;left:-220px;bottom:-260px;border-radius:50%;background:radial-gradient(circle,#ffffff55,transparent 65%)"></div><div style="position:absolute;width:520px;height:520px;right:-200px;top:-220px;border-radius:50%;background:radial-gradient(circle,#9fd3ff66,transparent 65%)"></div>').replace('width:1280px;height:720px', 'width:720px;height:720px').replace('<h1></h1>', '').replace('width="150" height="150"', 'width="260" height="260"');
const only = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
for (const [file, ic, title] of BANNERS) {
  if (only.length && !only.includes(file)) continue;
  await page.setContent(html(ic, title));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(process.env.OUT || join(root, 'public/img'), `${file}.jpg`), type: 'jpeg', quality: 88 });
}
for (const [file, title] of INTROS) {
  if (only.length && !only.includes(file)) continue;
  await page.setContent(introHtml(title));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(process.env.OUT || join(root, 'public/img'), `${file}.jpg`), type: 'jpeg', quality: 88 });
}
const tp = await browser.newPage({ viewport: { width: 720, height: 720 }, deviceScaleFactor: 1 });
for (const [file, ic] of TILES) {
  if (only.length && !only.includes(file)) continue;
  await tp.setContent(tileHtml(ic));
  await tp.screenshot({ path: join(process.env.OUT || join(root, 'public/img'), `${file}.jpg`), type: 'jpeg', quality: 86 });
}
await browser.close();
console.log('배너 생성 완료');
