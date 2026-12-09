// 테스트 스냅샷을 디스코드 다크 테마 비슷하게 그려서 PNG로 저장 (확인용)
// SNAP=/tmp/snap.json node test/harness.mjs && node test/preview.mjs /tmp/snap.json out-dir
import { createRequire } from 'node:module';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [snapPath, outDir] = process.argv.slice(2);
const shots = JSON.parse(readFileSync(snapPath, 'utf8'));
mkdirSync(outDir, { recursive: true });

const dataUri = (p) => (existsSync(p) ? `data:image/png;base64,${readFileSync(p).toString('base64')}` : '');
const imgFor = (url) => {
  const m = url.match(/\/(img|emoji)\/([\w]+)\.(png|jpg)/);
  if (m) return dataUri(join(root, "public", m[1], `${m[2]}.${m[3]}`));
  return dataUri(join(root, 'android/res/mipmap-xxxhdpi/ic_launcher.png'));
};
const emo = (name, size = 20) => `<img src="${dataUri(join(root, 'public/emoji', `${name}.png`))}" style="width:${size}px;height:${size}px;vertical-align:-4px">`;
const escH = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = escH(s)
    .replace(/&lt;:(?:deco|dc)_(\w+):\d+&gt;/g, (_, n) => emo(n))
    .replace(/&lt;@&amp;(\w+)&gt;/g, '<span class="m">@역할</span>')
    .replace(/&lt;@!?(\d+)&gt;/g, '<span class="m">@유저</span>')
    .replace(/&lt;#(\w+)&gt;/g, '<span class="m"># 채널</span>')
    .replace(/&lt;t:\d+:R&gt;/g, '<span class="tm">30분 후</span>')
    .replace(/&lt;t:\d+:\w&gt;/g, '<span class="tm">2026년 12월 5일 오후 3:00</span>')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\\([*_`~|>\\#\[\]-])/g, '$1');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${escH(codes[i])}</code>`);
}
function md(src) {
  const out = [];
  const blocks = src.split(/```/);
  blocks.forEach((b, bi) => {
    if (bi % 2) { out.push(`<pre>${escH(b.replace(/^\n|\n$/g, ''))}</pre>`); return; }
    for (const line of b.split('\n')) {
      if (line === '' && out.length) { out.push('<div style="height:4px"></div>'); continue; }
      let m;
      if ((m = line.match(/^(#{1,3}) (.*)/))) out.push(`<div class="h${m[1].length}">${inline(m[2]).replace(/width:20px;height:20px/g, `width:${[0, 28, 24, 20][m[1].length]}px;height:${[0, 28, 24, 20][m[1].length]}px`)}</div>`);
      else if ((m = line.match(/^-# (.*)/))) out.push(`<div class="sub">${inline(m[1]).replace(/width:20px;height:20px/g, 'width:14px;height:14px')}</div>`);
      else if ((m = line.match(/^> ?(.*)/))) out.push(`<div class="q">${inline(m[1])}</div>`);
      else out.push(`<div>${inline(line)}</div>`);
    }
  });
  return out.join('');
}
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
function emojiHtml(e) {
  if (!e) return '';
  if (e.id) return emo(e.name.replace(/^(deco|dc)_/, ''), 18);
  return `<span>${e.name}</span>`;
}
function comp(c) {
  switch (c.type) {
    case 17: return `<div class="ct" style="border-left-color:${hex(c.accent_color)}">${c.components.map(comp).join('')}</div>`;
    case 10: return `<div class="tx">${md(c.content)}</div>`;
    case 14: return c.divider ? `<hr style="margin:${c.spacing === 2 ? 16 : 8}px 0">` : `<div style="height:${c.spacing === 2 ? 16 : 8}px"></div>`;
    case 12: return `<div class="gal">${c.items.map((i) => `<img src="${imgFor(i.media.url)}">`).join('')}</div>`;
    case 9: return `<div class="sec"><div style="flex:1">${c.components.map(comp).join('')}</div>${c.accessory.type === 11 ? `<img class="th" src="${imgFor(c.accessory.media.url)}">` : comp(c.accessory)}</div>`;
    case 13: return `<div class="file">📄 <span>${c.file.url.replace('attachment://', '')}</span><small>12.4 KB</small></div>`;
    case 1: return `<div class="row">${c.components.map(comp).join('')}</div>`;
    case 2: return `<span class="btn ${c.disabled ? 'dis' : ''}">${emojiHtml(c.emoji)}${c.label ? `<span>${escH(c.label)}</span>` : ''}${c.style === 5 ? '<span style="opacity:.6">↗</span>' : ''}</span>`;
    case 3: case 6: case 8: return `<div class="sel"><span>${escH(c.placeholder || '선택')}</span><span>⌄</span></div>`;
    default: return '';
  }
}
const css = `
body{margin:0;background:#313338;font-family:'Pretendard','Noto Sans KR',system-ui,sans-serif;color:#dbdee1;padding:24px;display:flex;gap:28px;align-items:flex-start}
@font-face{font-family:Pretendard;src:url(${'data:font/otf;base64,' + readFileSync(join(root, 'scripts/fonts/Pretendard-Medium.otf')).toString('base64')});font-weight:400 500}
@font-face{font-family:Pretendard;src:url(${'data:font/otf;base64,' + readFileSync(join(root, 'scripts/fonts/Pretendard-Bold.otf')).toString('base64')});font-weight:600 800}
.col{width:540px;display:flex;flex-direction:column;gap:22px}
.msg{display:flex;gap:14px}.av{width:40px;height:40px;border-radius:50%;flex:none}
.name{font-weight:600;color:#f9c3d8;font-size:15px}.app{background:#5865f2;color:#fff;font-size:10px;padding:1px 5px;border-radius:4px;margin-left:6px;vertical-align:2px}
.time{color:#949ba4;font-size:12px;margin-left:6px}.lab{color:#949ba4;font-size:11px;margin-bottom:2px}
.ct{background:#393a41;border:1px solid #43444b;border-left:4px solid;border-radius:8px;padding:16px;margin-top:6px;width:460px;box-sizing:border-box}
.tx{font-size:15px;line-height:1.45;margin:2px 0}.h1{font-size:28px;font-weight:800}.h2{font-size:22px;font-weight:800;margin:2px 0}.h3{font-size:18px;font-weight:700;margin:2px 0}
.sub{font-size:12.5px;color:#949ba4}.q{border-left:4px solid #4e5058;padding-left:10px;color:#dbdee1}
code{background:#2b2d31;border-radius:4px;padding:1px 5px;font-size:13.5px;font-family:Consolas,monospace}
pre{background:#2b2d31;border:1px solid #1e1f22;border-radius:4px;padding:8px 10px;margin:6px 0;font-size:13px;color:#dbdee1}
hr{border:0;border-top:1px solid #4e5058}
.gal img{width:100%;border-radius:8px;display:block;margin:6px 0}
.sec{display:flex;gap:12px;align-items:flex-start}.th{width:84px;height:84px;border-radius:8px;object-fit:cover}
.row{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.btn{display:inline-flex;align-items:center;gap:6px;background:#4e5058;color:#fff;font-size:14px;font-weight:500;border-radius:8px;padding:0 14px;height:34px}
.btn.dis{opacity:.5}.sel{flex:1;display:flex;justify-content:space-between;background:#1e1f22;border:1px solid #1e1f22;border-radius:8px;padding:9px 12px;color:#949ba4;font-size:14px}
.m{background:#5865f23d;color:#c9cdfb;border-radius:3px;padding:0 2px;font-weight:500}.tm{background:#ffffff14;border-radius:3px;padding:0 2px}
.file{display:flex;gap:10px;align-items:center;background:#2b2d31;border:1px solid #1e1f22;border-radius:8px;padding:12px;margin:6px 0}.file span{color:#00a8fc;flex:1}.file small{color:#949ba4}
`;
const avatar = dataUri(join(root, 'android/res/mipmap-xxxhdpi/ic_launcher.png'));
const card = (label, p) => `<div><div class="lab">${escH(label)}</div><div class="msg"><img class="av" src="${avatar}"><div><span class="name">A+ DECO</span><span class="app">앱</span><span class="time">오늘 오후 3:00</span>${p.components.map(comp).join('')}</div></div></div>`;

const pickIdx = (label, nth = 0) => shots.filter((s) => s.label === label)[nth];
const pages = [
  ['vending', [[['자판기 패널', 'POST /channels/ch1/messages', 0], ['충전', 'vm:charge'], ['입금 대기', 'chg:m', 1]],
    [['구매 · 제품 상세', 'buy:prod'], ['구매 완료 DM', 'POST /channels/dm_900000000000000002/messages', 1], ['내 정보', 'vm:info']]]],
  ['admin', [[['/자판기설정', '/자판기설정'], ['상품설정', 'vs:products'], ['APK 연동', 'vs:apk']],
    [['충전 로그', 'POST /channels/log_charge/messages', 0], ['후기 로그', 'POST /channels/log_review/messages'], ['구매 로그', 'POST /channels/log_purchase/messages'], ['제품 목록', 'vm:products']]]],
  ['perks', [[['구매 확인 (쿠폰 적용)', 'buy:cpnm:1:1', 2], ['추첨 패널', 'gw:join:1', 0], ['품절 제품 (재입고 알림)', 'buy:sub:2', 0]],
    [['/자판기설정', '/자판기설정'], ['쿠폰 관리', 'pk:cpaddm', 2], ['등급 설정', 'pk:taddm', 1], ['블랙리스트', 'pk:bladdm', 0]]]],
  ['live', [[['/재고상태', 'POST /channels/stock_ch/messages'], ['입고 로그', 'POST /channels/restock_ch/messages']],
    [['/구매랭킹', 'POST /channels/rank_ch/messages'], ['관리자 로그', 'POST /channels/log_admin/messages', 3], ['구매 로그', 'POST /channels/log_purchase/messages']]]],
  ['new', [[['/대기현황', '/대기현황'], ['내 문의 확인', 'q:mine', 1], ['티켓 생성 완료', 'PATCH /webhooks/app1/tok/messages/@original', 5]],
    [['익명 건의함 패널', 'POST /channels/ch1/messages', 3], ['관리자 채널 건의', 'POST /channels/suggest_ch/messages'], ['답장 DM', 'POST /channels/dm_900000000000000002/messages', 3], ['임배드 편집', 'emb:designm', 1], ['보낸 임배드', 'POST /channels/announce/messages']]]],
  ['community', [[['문의 패널', 'POST /channels/ch1/messages', 1], ['티켓 채널', 'POST /channels/ticket_ch/messages'], ['티켓 종료 로그', 'POST /channels/ticketlog/messages']],
    [['입장 환영', 'POST /channels/welcome_ch/messages'], ['인증 패널', 'POST /channels/ch1/messages', 2], ['/티켓설정', '/티켓설정']]]],
];
const browser = await chromium.launch();
for (const [name, cols] of pages) {
  const html = `<html><head><style>${css}</style></head><body>${cols.map((col) => `<div class="col">${col.map(([lab, key, nth]) => {
    const s = pickIdx(key, nth || 0);
    return s ? card(lab, s.payload) : `<div class="lab">(없음: ${lab})</div>`;
  }).join('')}</div>`).join('')}</body></html>`;
  const page = await browser.newPage({ viewport: { width: 1180, height: 800 }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(outDir, `${name}.png`), fullPage: true });
}
await browser.close();
console.log('preview ok');
