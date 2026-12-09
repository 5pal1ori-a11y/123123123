// A+ DECO 파스텔 에셋 생성기 (개발용)
// node scripts/gen-assets.mjs  →  public/emoji/*.png, public/img/*.jpg
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const font = (w) => 'data:font/otf;base64,' + readFileSync(join(root, 'scripts/fonts', `Pretendard-${w}.otf`)).toString('base64');

// [밝은 톤, 진한 톤, 글자색]
const P = {
  pink:   ['#FFD3E4', '#F28AB3', '#A63D69'],
  lav:    ['#E4D9FF', '#9E83F2', '#5B3FB0'],
  mint:   ['#C9F3E2', '#4CC495', '#1F7A57'],
  sky:    ['#D3EBFF', '#5AA7F0', '#2B66A8'],
  peach:  ['#FFE0CC', '#F5976A', '#AE5427'],
  butter: ['#FFF0BF', '#F0BC3C', '#8E6708'],
};

// 글리프: viewBox 0 0 128 128, 잉크 색으로 stroke
const G = {
  shop:    `<path d="M34 54 L41 36 H87 L94 54"/><path d="M34 54 q7.5 9 15 0 q7.5 9 15 0 q7.5 9 15 0 q7.5 9 15 0"/><path d="M40 62 V92 H88 V62"/><path d="M57 92 V74 H71 V92"/>`,
  notice:  `<path d="M36 56 v16 h12 l28 16 V40 L48 56 Z"/><path d="M86 54 q6 10 0 20"/><path d="M93 46 q13 18 0 36"/><path d="M50 72 l4 18"/>`,
  box:     `<path d="M64 32 L94 47 V81 L64 96 L34 81 V47 Z"/><path d="M34 47 L64 62 L94 47"/><path d="M64 62 V96"/><path d="M49 39.5 L79 54.5"/>`,
  cart:    `<path d="M28 36 h11 l10 40 h38 l8 -28 H45"/><circle cx="54" cy="90" r="5" class="f"/><circle cx="82" cy="90" r="5" class="f"/>`,
  coin:    `<circle cx="64" cy="64" r="30"/><path d="M46 52 l8 26 l10 -22 l10 22 l8 -26"/><path d="M42 63 h44"/>`,
  info:    `<circle cx="64" cy="64" r="30"/><circle cx="64" cy="49" r="4.5" class="f"/><path d="M64 62 V82"/>`,
  ticket:  `<path d="M32 44 h64 v12 a8 8 0 0 0 0 16 v12 H32 V72 a8 8 0 0 0 0 -16 Z"/><path d="M76 48 V80" stroke-dasharray="5 7"/>`,
  check:   `<circle cx="64" cy="64" r="30"/><path d="M50 65 l10 10 l19 -21"/>`,
  cross:   `<circle cx="64" cy="64" r="30"/><path d="M53 53 l22 22 M75 53 l-22 22"/>`,
  bank:    `<path d="M32 50 L64 33 L96 50 Z"/><path d="M42 58 V82 M56 58 V82 M72 58 V82 M86 58 V82"/><path d="M32 90 H96"/>`,
  wallet:  `<rect x="32" y="42" width="64" height="48" rx="10"/><path d="M32 56 h64"/><path d="M74 74 h10"/>`,
  log:     `<path d="M42 32 h30 l14 14 v50 H42 Z"/><path d="M72 32 v14 h14"/><path d="M52 62 h24 M52 74 h24 M52 86 h14"/>`,
  gear:    `<circle cx="64" cy="64" r="25" stroke-width="13" stroke-dasharray="9.8 9.8"/><circle cx="64" cy="64" r="17"/><circle cx="64" cy="64" r="6" class="f"/>`,
  star:    `<path d="M64 32 L73.4 52.6 L96 55.3 L79.3 70.6 L83.8 93 L64 81.8 L44.2 93 L48.7 70.6 L32 55.3 L54.6 52.6 Z" class="f"/>`,
  heart:   `<path d="M64 92 C30 70 32 40 50 40 C59 40 64 48 64 48 C64 48 69 40 78 40 C96 40 98 70 64 92 Z" class="f"/>`,
  user:    `<circle cx="64" cy="50" r="13"/><path d="M38 94 c0 -17 11 -26 26 -26 s26 9 26 26"/>`,
  shield:  `<path d="M64 30 L92 41 V62 C92 79 80 91 64 98 C48 91 36 79 36 62 V41 Z"/><path d="M51 64 l9 9 l17 -18"/>`,
  hello:   `<path d="M34 40 h60 a6 6 0 0 1 6 6 v32 a6 6 0 0 1 -6 6 H58 L44 96 V84 h-10 a6 6 0 0 1 -6 -6 V46 a6 6 0 0 1 6 -6 Z"/><path d="M64 76 C50 67 51 54 58 54 C62 54 64 58 64 58 C64 58 66 54 70 54 C77 54 78 67 64 76 Z" class="f"/>`,
  folder:  `<path d="M32 44 a4 4 0 0 1 4 -4 h18 l8 9 h30 a4 4 0 0 1 4 4 v34 a4 4 0 0 1 -4 4 H36 a4 4 0 0 1 -4 -4 Z"/>`,
  plus:    `<circle cx="64" cy="64" r="30"/><path d="M64 50 V78 M50 64 H78"/>`,
  minus:   `<circle cx="64" cy="64" r="30"/><path d="M50 64 H78"/>`,
  back:    `<path d="M74 42 L52 64 L74 86"/>`,
  send:    `<path d="M32 62 L96 34 L82 96 L62 74 Z"/><path d="M62 74 L96 34"/><path d="M62 74 V90 L72 82"/>`,
  lock:    `<rect x="40" y="58" width="48" height="36" rx="8"/><path d="M50 58 V48 a14 14 0 0 1 28 0 V58"/><path d="M64 72 v8"/>`,
  bell:    `<path d="M42 82 h44 l-6 -9 V58 a16 16 0 0 0 -32 0 v15 Z"/><path d="M57 89 a7 7 0 0 0 14 0"/>`,
  clock:   `<circle cx="64" cy="64" r="30"/><path d="M64 46 V64 L77 72"/>`,
  trash:   `<path d="M40 46 h48"/><path d="M56 46 V38 h16 v8"/><path d="M45 46 l4 46 h30 l4 -46"/><path d="M58 58 v24 M70 58 v24"/>`,
  spark:   `<path d="M64 30 C67 54 74 61 98 64 C74 67 67 74 64 98 C61 74 54 67 30 64 C54 61 61 54 64 30 Z" class="f"/>`,
  chat:    `<path d="M32 46 a8 8 0 0 1 8 -8 h48 a8 8 0 0 1 8 8 v28 a8 8 0 0 1 -8 8 H58 L42 94 V82 h-2 a8 8 0 0 1 -8 -8 Z"/><circle cx="50" cy="60" r="4" class="f"/><circle cx="64" cy="60" r="4" class="f"/><circle cx="78" cy="60" r="4" class="f"/>`,
  list:    `<circle cx="40" cy="44" r="4" class="f"/><circle cx="40" cy="64" r="4" class="f"/><circle cx="40" cy="84" r="4" class="f"/><path d="M54 44 H92 M54 64 H92 M54 84 H80"/>`,
  edit:    `<path d="M42 86 l4 -16 L78 38 l12 12 L58 82 Z"/><path d="M72 44 l12 12"/>`,
  channel: `<path d="M56 36 L48 92 M82 36 L74 92 M38 54 H94 M34 74 H90"/>`,
  role:    `<path d="M34 38 h30 l32 32 l-26 26 l-32 -32 Z"/><circle cx="50" cy="54" r="5" class="f"/>`,
  key:     `<circle cx="48" cy="64" r="14"/><path d="M62 64 H96 M88 64 V76 M78 64 V74"/>`,
  receipt: `<path d="M40 30 h48 v66 l-8 -6 l-8 6 l-8 -6 l-8 6 l-8 -6 l-8 6 Z"/><path d="M52 50 h24 M52 64 h24 M52 78 h12"/>`,
  gift:    `<rect x="34" y="54" width="60" height="40" rx="6"/><path d="M30 46 h68 v8 H30 Z"/><path d="M64 46 V94"/><path d="M64 46 C56 30 40 34 48 46 M64 46 C72 30 88 34 80 46"/>`,
  crown:   `<path d="M34 84 L30 44 L50 60 L64 36 L78 60 L98 44 L94 84 Z"/><path d="M36 94 H92"/>`,
  people:  `<circle cx="52" cy="50" r="11"/><path d="M30 92 c0 -14 9 -22 22 -22 s22 8 22 22"/><circle cx="80" cy="54" r="9"/><path d="M80 72 c11 0 18 7 18 20"/>`,
  hourglass: `<path d="M44 32 H84 M44 96 H84"/><path d="M50 32 C50 52 64 56 64 64 C64 72 50 76 50 96 M78 32 C78 52 64 56 64 64 C64 72 78 76 78 96"/><path d="M55 90 L64 80 L73 90 Z" class="f"/>`,
  mail:    `<rect x="30" y="40" width="68" height="50" rx="10"/><path d="M33 45 L64 68 L95 45"/>`,
  reply:   `<path d="M56 40 L34 60 L56 80"/><path d="M36 60 H72 C88 60 96 72 96 90"/>`,
  palette: `<path d="M64 31 C43 31 31 46 31 63 C31 81 46 95 62 95 C71 95 71 86 66 81 C62 76 66 71 72 71 H80 C90 71 97 65 97 56 C97 41 82 31 64 31 Z"/><circle cx="49" cy="58" r="5" class="f"/><circle cx="61" cy="46" r="5" class="f"/><circle cx="78" cy="49" r="5" class="f"/>`,
  image:   `<rect x="30" y="36" width="68" height="56" rx="10"/><circle cx="51" cy="55" r="6" class="f"/><path d="M32 84 L55 65 L70 78 L80 70 L96 83"/>`,
  link:    `<path d="M57 71 L71 57"/><path d="M52 61 L44 69 a11 11 0 0 0 15 15 L67 76"/><path d="M76 67 L84 59 a11 11 0 0 0 -15 -15 L61 52"/>`,
  embed:   `<rect x="30" y="32" width="68" height="64" rx="10"/><path d="M44 50 H84 M44 64 H76 M44 78 H68"/>`,
  text:    `<path d="M40 40 H88 M64 40 V92"/>`,
  eye:     `<path d="M28 64 C39 45 51 39 64 39 C77 39 89 45 100 64 C89 83 77 89 64 89 C51 89 39 83 28 64 Z"/><circle cx="64" cy="64" r="11" class="f"/>`,
  rocket:  `<path d="M64 30 C82 42 86 62 78 84 H50 C42 62 46 42 64 30 Z"/><circle cx="64" cy="58" r="7"/><path d="M50 84 l-10 10 l2 -18 M78 84 l10 10 l-2 -18"/>`,
};

const EMOJI_COLOR = {
  shop: 'pink', notice: 'peach', box: 'lav', cart: 'mint', coin: 'butter', info: 'sky',
  ticket: 'lav', check: 'mint', cross: 'pink', bank: 'sky', wallet: 'peach', log: 'lav',
  gear: 'sky', star: 'butter', heart: 'pink', user: 'mint', shield: 'mint', hello: 'peach',
  folder: 'butter', plus: 'mint', minus: 'pink', back: 'sky', send: 'lav', lock: 'peach',
  bell: 'butter', clock: 'sky', trash: 'pink', spark: 'lav', chat: 'sky', list: 'lav',
  edit: 'peach', channel: 'sky', role: 'mint', key: 'butter', receipt: 'mint', gift: 'pink',
  crown: 'butter', people: 'lav', rocket: 'sky', hourglass: 'peach', mail: 'pink', reply: 'lav',
  palette: 'pink', image: 'sky', link: 'mint', embed: 'lav', text: 'peach', eye: 'sky',
};

// 이모지: 배경·테두리 없이 아이콘만 (파스텔 그라데이션 + 은은한 그림자)
const GLYPH = {
  blue: ['#8FD0FF', '#3A63F5'], green: ['#7BE3BB', '#22A777'], red: ['#FF9DAA', '#EC4F66'], gold: ['#FFDA6B', '#EDA21C'],
};
const GLYPH_COLOR = { check: 'green', plus: 'green', cross: 'red', minus: 'red', trash: 'red', star: 'gold', crown: 'gold' };
const glyphIcon = (name, size = 128, color = GLYPH_COLOR[name] || 'blue') => {
  const [a, b] = GLYPH[color];
  const id = `g${name}${size}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="c${id}" gradientUnits="userSpaceOnUse" x1="24" y1="20" x2="104" y2="108"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
    <filter id="s${id}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="${b}" flood-opacity=".35"/></filter>
  </defs>
  <g transform="translate(64 64) scale(1.38) translate(-64 -64)" filter="url(#s${id})" fill="none" stroke="url(#c${id})" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">${G[name].replace(/class="f"/g, `fill="url(#c${id})" stroke="none"`)}</g></svg>`;
};

// 배너용: 광택 타일 + 흰색 글리프
const svgIcon = (name, size = 128, color = EMOJI_COLOR[name]) => {
  const [a, b, ink] = P[color];
  const id = `${name}${size}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="bg${id}" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
    <radialGradient id="gl${id}" cx="0.28" cy="0.12" r="0.75"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".55" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="ed${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity=".15"/></linearGradient>
    <filter id="sh${id}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2.5" stdDeviation="2.5" flood-color="${ink}" flood-opacity=".38"/></filter>
  </defs>
  <rect x="5" y="5" width="118" height="118" rx="38" fill="url(#bg${id})"/>
  <rect x="5" y="5" width="118" height="118" rx="38" fill="url(#gl${id})"/>
  <rect x="6.5" y="6.5" width="115" height="115" rx="36.5" fill="none" stroke="url(#ed${id})" stroke-width="2.5"/>
  <g filter="url(#sh${id})" fill="none" stroke="#fff" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round">${G[name]}</g>
  <style>.f{fill:#fff;stroke:none}</style></svg>`;
};

// 배너: [파일명, 색, 아이콘, 타이틀, 한글 부제]
const BANNERS = [
  ['shop', 'pink', 'vending', 'Vending', '24시간 자동 판매'],
  ['notice', 'peach', 'notice', 'Notice', '공지사항'],
  ['products', 'lav', 'box', 'Products', '판매 중인 제품'],
  ['buy', 'mint', 'cart', 'Purchase', '제품 구매'],
  ['charge', 'butter', 'coin', 'Charge', '입금 확인 즉시 자동 충전'],
  ['info', 'sky', 'user', 'My Page', '내 정보'],
  ['done', 'mint', 'gift', 'Thank you', '구매가 완료됐어요'],
  ['review', 'pink', 'star', 'Review', '구매 후기'],
  ['ticket', 'lav', 'chat', 'Support', '문의하기'],
  ['ticket_open', 'sky', 'ticket', 'Ticket', '문의가 접수됐어요'],
  ['welcome', 'peach', 'hello', 'Welcome', '환영합니다'],
  ['verify', 'mint', 'shield', 'Verify', '서버 인증'],
  ['settings', 'sky', 'gear', 'Settings', '관리자 설정'],
  ['log', 'lav', 'log', 'Log', '기록'],
  ['queue', 'peach', 'hourglass', 'Waiting', '대기 현황'],
  ['suggest', 'pink', 'mail', 'Feedback', '익명 건의함'],
  ['stock', 'lav', 'box', 'Stock', '재고 현황'],
  ['rank', 'butter', 'crown', 'Ranking', '구매 랭킹'],
  ['giveaway', 'pink', 'gift', 'Giveaway', '추첨'],
];

// 배너: 참고 이미지 스타일 (16:9, 로열 블루 + 유리 곡면 + 흰 타일 아이콘 + 둥근 굵은 글씨)
const woff = (n) => 'data:font/woff2;base64,' + readFileSync(join(root, 'scripts/fonts', n)).toString('base64');
const sparkle = (x, y, s) => `<svg style="position:absolute;left:${x}px;top:${y}px;filter:drop-shadow(0 0 8px #fff) drop-shadow(0 0 18px #bfe2ff)" width="${s}" height="${s}" viewBox="0 0 128 128"><path d="M64 0 C67 52 76 61 128 64 C76 67 67 76 64 128 C61 76 52 67 0 64 C52 61 61 52 64 0Z" fill="#fff"/></svg>`;

const blueGlyph = (name) => `<svg width="104" height="104" viewBox="0 0 128 128"><defs><linearGradient id="bg1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f8dff"/><stop offset="1" stop-color="#1544e6"/></linearGradient></defs>
  <g transform="translate(64 64) scale(1.3) translate(-64 -64)" fill="none" stroke="url(#bg1)" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">${G[name].replace(/class="f"/g, 'fill="url(#bg1)" stroke="none"')}</g></svg>`;

// 자판기 아이콘 (타일 자체가 자판기 몸체)
const vendingTile = `<div class="tile" style="position:relative">
  <div style="position:absolute;left:16px;top:20px;width:74px;height:94px;border-radius:14px;background:linear-gradient(160deg,#4a86ff,#1a4cf0);display:grid;grid-template-columns:1fr 1fr;gap:7px;padding:10px">
    ${'<div style="border-radius:6px;background:linear-gradient(160deg,#eef5ff,#bcd5ff)"></div>'.repeat(4)}</div>
  <div style="position:absolute;right:16px;top:22px;width:20px;height:30px;border-radius:6px;background:#2a5ff5"></div>
  <div style="position:absolute;right:20px;top:62px;width:12px;height:12px;border-radius:50%;background:#2a5ff5"></div>
  <div style="position:absolute;right:20px;top:82px;width:12px;height:12px;border-radius:50%;background:#2a5ff5"></div>
  <div style="position:absolute;left:22px;bottom:-12px;width:26px;height:14px;border-radius:0 0 7px 7px;background:#dce9ff"></div>
  <div style="position:absolute;right:22px;bottom:-12px;width:26px;height:14px;border-radius:0 0 7px 7px;background:#dce9ff"></div>
</div>`;

const bannerHtml = (color, icon, title) => `<!doctype html><html><head><style>
  @font-face{font-family:N;src:url(${woff('nunito-latin-900-normal.woff2')});font-weight:900}
  *{margin:0;box-sizing:border-box}
  body{width:960px;height:540px;overflow:hidden;position:relative;
    background:
      radial-gradient(55% 70% at 0% 0%, #d4f0ff 0%, #7cc6ff 32%, transparent 62%),
      radial-gradient(45% 60% at 0% 100%, #b9e2ff 0%, #6aa8ff 40%, transparent 70%),
      radial-gradient(50% 60% at 100% 100%, #6db3ff 0%, transparent 65%),
      linear-gradient(115deg, #66b6ff 0%, #2667ff 30%, #0a36e2 52%, #0b3ef0 72%, #2f74ff 100%)}
  .g{position:absolute;border-radius:50%;background:linear-gradient(160deg,#ffffff2e,#ffffff08 60%);
     box-shadow:inset 0 0 50px #ffffff45, inset 0 0 6px #ffffff70;border:1.5px solid #ffffff55}
  .mid{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:34px}
  .tile{width:136px;height:136px;border-radius:32px;background:linear-gradient(180deg,#ffffff 0%,#f2f7ff 60%,#dce9ff 100%);
     box-shadow:0 16px 36px #001a8a55, 0 0 40px #ffffff40, inset 0 -8px 14px #5b8cff22;display:flex;align-items:center;justify-content:center}
  h1{font-family:N;font-weight:900;font-size:104px;letter-spacing:-.01em;color:#fff;line-height:1;margin-top:-8px;
     text-shadow:0 8px 28px #001a8a40}
  </style></head><body>
  <div class="g" style="width:820px;height:520px;left:-470px;top:-300px"></div>
  <div class="g" style="width:640px;height:560px;left:-250px;top:300px"></div>
  <div class="g" style="width:980px;height:760px;left:330px;top:-600px"></div>
  <div class="g" style="width:760px;height:640px;left:560px;top:140px"></div>
  <div class="g" style="width:1400px;height:560px;left:-60px;top:410px"></div>
  ${sparkle(118, 86, 52)}${sparkle(820, 330, 58)}
  <div class="mid">${icon === 'vending' ? vendingTile : `<div class="tile">${blueGlyph(icon)}</div>`}<h1>${title}</h1></div>
  </body></html>`;

mkdirSync(join(root, 'public/emoji'), { recursive: true });
mkdirSync(join(root, 'public/img'), { recursive: true });
const browser = await chromium.launch();

// 이모지 (128px, 2배 렌더 후 축소 효과를 위해 64css@2x)
const ep = await browser.newPage({ viewport: { width: 64, height: 64 }, deviceScaleFactor: 2 });
for (const name of Object.keys(G)) {
  await ep.setContent(`<html><body style="margin:0;background:transparent">${glyphIcon(name, 64)}</body></html>`);
  await ep.locator('svg').first().screenshot({ path: join(root, 'public/emoji', `${name}.png`), omitBackground: true });
}

// 배너 (1600x480 jpg)
const bp = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 4 / 3 });
for (const [file, color, icon, title, sub] of BANNERS) {
  // 이미 있는 배너(직접 만든 이미지 포함)는 덮어쓰지 않음. 다시 만들려면 FORCE=1
  if (!process.env.FORCE && existsSync(join(root, 'public/img', `${file}.jpg`))) continue;
  await bp.setContent(bannerHtml(color, icon, title));
  await bp.evaluate(() => document.fonts.ready);
  await bp.screenshot({ path: join(root, 'public/img', `${file}.jpg`), type: 'jpeg', quality: 86 });
}

// 이모지 미리보기 시트 (확인용)
const names = Object.keys(G);
const sheet = await browser.newPage({ viewport: { width: 1280, height: 40 + Math.ceil(names.length / 8) * 76 }, deviceScaleFactor: 1 });
await sheet.setContent(`<body style="margin:0;font-family:sans-serif;display:flex">
${['#313338', '#ffffff'].map((bg) => `<div style="flex:1;padding:20px;background:${bg};color:#949ba4;display:grid;grid-template-columns:repeat(8,1fr);gap:10px">
${names.map((n) => `<div style="text-align:center">${glyphIcon(n, 44)}<div style="font-size:10px">${n}</div></div>`).join('')}</div>`).join('')}</body>`);
await sheet.screenshot({ path: join(root, 'scripts', 'emoji-sheet.png') });

await browser.close();
console.log(`emoji ${names.length}개, 배너 ${BANNERS.length}개 생성 완료`);
await import('./gen-asset-map.mjs');
