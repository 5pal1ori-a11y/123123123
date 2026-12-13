// A+ DECO 이미지 Worker — 로그 · 배너 이미지를 그려서 PNG로 돌려줘요
// 본 봇(aplus-deco)에서 서비스 바인딩으로만 불러요 (workers.dev 주소는 꺼져 있어요)
// POST /boost-log { state: done|partial|failed, server, ok, fail, months, user, time } → image/png
// POST /purchase-log { product, qty, total, source, user, order } → image/png
// POST /shop-banner { decos: [장식 그림 주소…] } → image/png (자판기 배너 · 궤도 위에 실제 장식)
// POST /shop-gif { items: [{ deco, avatar }…], frames, width } → image/gif (자판기 배너 · 장식이 궤도를 따라 돌아요)
// POST /verify-banner { decos: [장식 그림 주소…] } → image/png (인증 화면 · 흩어진 실제 장식)
// POST /stock { sum: [{ t, on }], groups: [{ name, items: [{ name, price, badge, kind: on|info|out }] }] } → image/png (재고 현황 · 흑백 카드)
// POST /status { overall, ok, when, rows: [{ name, ok, sub, pct, bars: [1|0|-1 × 48] }] } → image/png (서버 상태)
// POST /queue { open, active, est, per, waiting: [분…] } → image/png (대기 현황)
// POST /review { stars, text, name, product, date, avatar } → image/png (따옴표형)
// POST /welcome { style: center|side|card, name, count, date, avatar, deco, bg: [장식 그림 주소…] } → image/png (실제 디스코드 장식 그림을 받아서 그려요)
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import wasm from '@resvg/resvg-wasm/index_bg.wasm';
import FONT from '../assets/font.otf';
import SLOTS from '../assets/slots.json';
import WL_CENTER from '../assets/wl_center.jpg';
import WL_SIDE from '../assets/wl_side.jpg';
import WL_CARD from '../assets/wl_card.jpg';
import WL from '../assets/wl_slots.json';
import SHOP_ORBIT from '../assets/shop_orbit.jpg';
import SHOP_ICON from '../assets/shop_icon.png';
import VF_BG from '../assets/vf_bg.jpg';
import AP_WHITE from '../assets/aplus_white.png';

let ready = null;
const b64cache = {};
const toB64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 글꼴에 없는 글자(이모지 등)는 빼요
const clean = (s) => String(s ?? '').normalize('NFC').replace(/[^\p{Script=Hangul}\p{Script=Latin}\p{N}\s.,·:;!?'"()\[\]{}\-_+~@#$%&*/\\=<>^|]/gu, '').replace(/\s+/g, ' ').trim();
// 대략 너비 (글자 크기 기준): 한글 1 · 영문/숫자 0.6 · 공백 0.3
const widthOf = (s, size) => [...s].reduce((a, ch) => a + (/\p{Script=Hangul}/u.test(ch) ? 0.98 : /\s/.test(ch) ? 0.3 : /[A-Z0-9]/.test(ch) ? 0.66 : 0.56), 0) * size * 1.08;
// 칸에 맞추기: 먼저 글자를 줄이고(최소 min), 그래도 넘치면 뒤를 … 으로
function fit(s, size, max, min = size) {
  let t = clean(s) || '-';
  for (let z = size; z >= min; z -= 1) if (widthOf(t, z) <= max) return { t, z };
  while (t.length > 1 && widthOf(`${t}…`, min) > max) t = t.slice(0, -1);
  return { t: `${t}…`, z: min };
}

// 로고 (A+ 마크 + 글자) · dark=true 면 흰 바탕용 검정 마크
function brand(x, y, dark = false) {
  b64cache.ap ||= toB64(AP_WHITE);
  const c = dark ? '#0a0a0a' : '#ffffff';
  return `${dark ? '<filter id="inv"><feColorMatrix type="matrix" values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 1 0"/></filter>' : ''}<image href="data:image/png;base64,${b64cache.ap}" x="${x}" y="${y}" width="56" height="30" preserveAspectRatio="xMinYMid meet"${dark ? ' filter="url(#inv)"' : ''}/><text x="${x + 62}" y="${y + 25}" font-size="26" fill="${c}" letter-spacing="-0.3">A+ DECO</text>`;
}
const FAM = () => SLOTS.family || 'Pretendard';

// 부스트 로그 (티켓형 · 흰 바탕): 왼쪽 서버 이름 · 구매자 · 기간 · 걸린 시간 / 오른쪽 검정 칸 개수 · 상태
function boostSvg(d) {
  const st = ['done', 'partial', 'failed'].includes(d.state) ? d.state : 'done';
  const n = (v) => Math.max(0, parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10) || 0);
  const ok = n(d.ok), all = ok + n(d.fail);
  const [sc, sl] = { done: ['#34d399', '모두 완료'], partial: ['#fb923c', '일부 완료'], failed: ['#f87171', '실패'] }[st];
  const X = 80, Y = 117, W = 1040, H = 440, S = 820, R = 28, BGC = '#f4f4f1';
  const sv = fit(d.server, 96, 600, 44);
  const col = (lab, v, x, max) => { const f = fit(v, 32, max, 22); return `<text x="${x}" y="${Y + 290}" font-size="20" fill="#999999">${lab}</text><text x="${x}" y="${Y + 332}" font-size="${f.z}" fill="#0a0a0a" letter-spacing="-0.6">${esc(f.t)}</text>`; };
  const big = String(ok), bw = widthOf(big, 120) * 0.8, sw = widthOf(`/${all}`, 44) * 0.8, cx = (S + X + W) / 2, bx = cx - (bw + sw) / 2;
  const lw = widthOf(sl, 24) * 0.9, lx = cx - (lw + 22) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
<defs><filter id="sh" x="-10%" y="-20%" width="120%" height="150%"><feGaussianBlur stdDeviation="22"/></filter><clipPath id="tk"><rect x="${X}" y="${Y}" width="${W}" height="${H}" rx="${R}"/></clipPath></defs>
<rect width="1200" height="675" fill="${BGC}"/>
<rect x="${X + 30}" y="${Y + 40}" width="${W - 60}" height="${H - 10}" rx="${R}" fill="#000000" fill-opacity=".16" filter="url(#sh)"/>
<g clip-path="url(#tk)"><rect x="${X}" y="${Y}" width="${W}" height="${H}" fill="#ffffff"/><rect x="${S}" y="${Y}" width="${X + W - S}" height="${H}" fill="#0a0a0a"/></g>
<circle cx="${S}" cy="${Y}" r="22" fill="${BGC}"/><circle cx="${S}" cy="${Y + H}" r="22" fill="${BGC}"/>
<g font-family="${FAM()}" font-weight="900">
${brand(132, Y + 44, true)}
<text x="132" y="${Y + 130}" font-size="20" fill="#999999" letter-spacing="4.4">SERVER BOOST PASS</text>
<clipPath id="lt"><rect x="${X}" y="${Y}" width="${S - X - 30}" height="${H}"/></clipPath><text clip-path="url(#lt)" x="128" y="${Y + 232 - Math.round((96 - sv.z) * 0.35)}" font-size="${sv.z}" fill="#0a0a0a" letter-spacing="-4">${esc(sv.t)}</text>
${col('구매자', d.user, 132, 220)}${col('기간', d.months, 372, 130)}${col('걸린 시간', d.time, 522, 250)}
<text x="${cx}" y="${Y + 145}" font-size="20" fill="#777777" letter-spacing="4" text-anchor="middle">BOOSTS</text>
<text x="${bx}" y="${Y + 262}" font-size="120" fill="#ffffff" letter-spacing="-6">${esc(big)}<tspan font-size="44" fill="#666666" letter-spacing="-1">/${all}</tspan></text>
<circle cx="${lx + 9}" cy="${Y + 302}" r="9" fill="${sc}"/><text x="${lx + 26}" y="${Y + 311}" font-size="24" fill="${sc}">${sl}</text>
</g></svg>`;
}

// 구매 로그 (도트 다크 · 패널과 같은 모양): ORDER 번호 · 상품 · 금액 · 구매자 / 수량 / 경로
function buySvg(d) {
  let dots = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 14; c++) { const o = Math.max(0, (c - 2) / 12) * (1 - r / 5) * 0.45; if (o > 0.02) dots += `<circle cx="${740 + c * 40}" cy="${52 + r * 40}" r="${2.5 + o * 4}" fill="#ffffff" fill-opacity="${o.toFixed(2)}"/>`; }
  const p = fit(d.product, 120, 1040, 56);
  const py = 320 - Math.round((120 - p.z) * 0.45);
  const pr = fit(d.total, 64, 1040, 40);
  const col = (lab, v, x) => { const f = fit(v, 34, 320, 22); return `<text x="${x}" y="568" font-size="20" fill="#6b6b6b" letter-spacing="1">${lab}</text><text x="${x}" y="610" font-size="${f.z}" fill="#ffffff" letter-spacing="-0.6">${esc(f.t)}</text>`; };
  const sl = '구매 완료', lw = widthOf(sl, 24) * 0.9;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
<rect width="1200" height="675" fill="#090909"/>${dots}
<g font-family="${FAM()}" font-weight="900">
${brand(80, 62)}
<circle cx="${1120 - lw - 18}" cy="78" r="12" fill="#34d399" fill-opacity=".2"/><circle cx="${1120 - lw - 18}" cy="78" r="6" fill="#34d399"/>
<text x="1120" y="87" font-size="24" fill="#ffffff" text-anchor="end">${sl}</text>
<text x="80" y="192" font-size="22" fill="#7a7a7a" letter-spacing="5">ORDER ${esc(fit(d.order, 22, 400, 16).t)}</text>
<text x="76" y="${py}" font-size="${p.z}" fill="#ffffff" letter-spacing="-5">${esc(p.t)}</text>
<text x="80" y="412" font-size="${pr.z}" fill="#d4d4d4" letter-spacing="-2">${esc(pr.t)}</text>
<rect x="80" y="522" width="1040" height="1.5" fill="#1e1e1e"/>
${col('구매자', d.user, 80)}${col('수량', d.qty, 427)}${col('경로', d.source, 774)}
</g></svg>`;
}

// 상단배너 가격 (도트 다크 · 패널과 같은 모양): 30일 · 영구 두 칸 · 큰 금액
function bannerPriceSvg(d) {
  let dots = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 14; c++) { const o = Math.max(0, (c - 2) / 12) * (1 - r / 5) * 0.45; if (o > 0.02) dots += `<circle cx="${740 + c * 40}" cy="${52 + r * 40}" r="${2.5 + o * 4}" fill="#ffffff" fill-opacity="${o.toFixed(2)}"/>`; }
  const col = (x, lab, v, sub, glow) => {
    const on = !!clean(v), f = fit(on ? v : '판매 안 함', on ? 76 : 44, 440, 36);
    return `<text x="${x}" y="470" font-size="26" fill="#7a7a7a" letter-spacing="1">${lab}</text>
${on && glow ? `<g filter="url(#gl)" opacity=".35"><text x="${x - 3}" y="${on ? 560 : 548}" font-size="${f.z}" fill="#ffffff" letter-spacing="-3">${esc(f.t)}</text></g>` : ''}<text x="${x - 3}" y="${on ? 560 : 548}" font-size="${f.z}" fill="${on ? '#ffffff' : '#4a4a4a'}" letter-spacing="-3">${esc(f.t)}</text>
<text x="${x}" y="610" font-size="22" fill="#5c5c5c">${sub}</text>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
<defs><filter id="gl" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="14"/></filter></defs>
<rect width="1200" height="675" fill="#090909"/>${dots}
<g font-family="${FAM()}" font-weight="900">
${brand(80, 62)}
<text x="80" y="192" font-size="22" fill="#7a7a7a" letter-spacing="5">TOP BANNER</text>
<text x="76" y="300" font-size="104" fill="#ffffff" letter-spacing="-5">상단배너</text>
<text x="80" y="352" font-size="26" fill="#6b6b6b">서버 맨 위에 내 홍보 채널을 만들어요</text>
<rect x="80" y="412" width="1040" height="1.5" fill="#1e1e1e"/><rect x="600" y="440" width="1.5" height="180" fill="#1e1e1e"/>
${col(80, '30일', d.p30, '만료 7 · 3 · 1일 전에 알려드려요', false)}${col(640, '영구', d.perm, '기간 제한 없이 계속 유지돼요', true)}
</g></svg>`;
}

// 재고 현황 (흑백 · 도트 · 상자 없이 목록형): 카테고리별 2열 · 점(재고 있음 = 빛나는 흰 점 · 즉시 발급 등 = 빈 원 · 품절 = 흐린 점 + 취소선)
function stockSvg(d) {
  b64cache.ap ||= toB64(AP_WHITE);
  const W = 1200, X = 90, GAP = 70, CW = (W - X * 2 - GAP) / 2, RH = 92;
  const groups = (Array.isArray(d.groups) ? d.groups : []).slice(0, 12).map((g) => ({ name: g.name, items: (g.items || []).slice(0, 30) })).filter((g) => g.items.length);
  let y = 318, body = '';
  for (const g of groups) {
    const n = fit(g.name, 22, 600, 16);
    const nw = Math.min(600, widthOf(n.t, n.z) * 0.95 + 26);
    body += `<text x="${X}" y="${y}" font-size="${n.z}" fill="#7a7a7a" letter-spacing="3">${esc(n.t)}</text><rect x="${X + nw}" y="${y - 8}" width="${W - X * 2 - nw}" height="1.5" fill="#1e1e1e"/>`;
    y += 22;
    g.items.forEach((it, i) => {
      const cx = X + (i % 2) * (CW + GAP), top = y + Math.floor(i / 2) * RH, mid = top + RH / 2;
      const out = it.kind === 'out', info = it.kind === 'info';
      const bt = fit(it.badge || (out ? '품절' : '-'), out || info ? 24 : 34, 180, 18);
      const bw = widthOf(bt.t, bt.z) * 0.92;
      const nm = fit(it.name, 30, CW - 44 - bw - 30, 20);
      const dot = out ? `<circle cx="${cx + 8}" cy="${mid - 15}" r="5" fill="#333333"/>`
        : info ? `<circle cx="${cx + 8}" cy="${mid - 15}" r="6" fill="none" stroke="#ffffff" stroke-opacity=".7" stroke-width="2.4"/>`
          : `<circle cx="${cx + 8}" cy="${mid - 15}" r="13" fill="#ffffff" fill-opacity=".1"/><circle cx="${cx + 8}" cy="${mid - 15}" r="6.5" fill="#ffffff"/>`;
      body += dot + `<text x="${cx + 34}" y="${mid - 15 + nm.z * 0.36}" font-size="${nm.z}" fill="${out ? '#4d4d4d' : '#ffffff'}" letter-spacing="-0.8">${esc(nm.t)}</text>`;
      if (out) body += `<rect x="${cx + 32}" y="${mid - 16}" width="${widthOf(nm.t, nm.z) * 0.84 + 4}" height="2" fill="#4d4d4d"/>`;
      if (it.price) { const pr = fit(it.price, 22, CW - 44 - bw - 30, 16); body += `<text x="${cx + 34}" y="${mid + 30}" font-size="${pr.z}" fill="${out ? '#3d3d3d' : '#7d7d7d'}">${esc(pr.t)}</text>`; }
      body += `<text x="${cx + CW}" y="${mid + bt.z * 0.36 - 2}" font-size="${bt.z}" text-anchor="end" fill="${out ? '#4d4d4d' : info ? '#bdbdbd' : '#ffffff'}"${out || info ? '' : ' letter-spacing="-1"'}>${esc(bt.t)}</text>`;
      if (Math.floor(i / 2) < Math.ceil(g.items.length / 2) - 1) body += `<rect x="${cx}" y="${top + RH - 1}" width="${CW}" height="1" fill="#161616"/>`;
    });
    y += Math.ceil(g.items.length / 2) * RH + 56;
  }
  if (!groups.length) { body += `<text x="${W / 2}" y="${y + 40}" font-size="30" fill="#6b6b6b" text-anchor="middle">등록된 상품이 없어요</text>`; y += 100; }
  const H = y + 30;
  let dots = '';
  for (let r = 0; r < 3; r++) for (let c = 0; c < 14; c++) { const o = Math.max(0, (c - 2) / 12) * (1 - r / 5) * 0.45; if (o > 0.02) dots += `<circle cx="${620 + c * 40}" cy="${50 + r * 40}" r="${2.5 + o * 4}" fill="#ffffff" fill-opacity="${o.toFixed(2)}"/>`; }
  // 요약: 큰 숫자 두 개 (판매 중 · 품절)
  const sum = (Array.isArray(d.sum) ? d.sum : []).slice(0, 2);
  let sx = W - X, sums = '';
  for (const s2 of [...sum].reverse()) {
    const m = String(s2.t || '').match(/^(.*?)\s*(\d[\d,]*)$/) || [null, s2.t, ''];
    const lw = widthOf(m[1], 22) * 0.95, nw = widthOf(m[2], 56) * 0.9, w = Math.max(lw, nw);
    sums += `<text x="${sx}" y="212" font-size="56" text-anchor="end" fill="${s2.on ? '#ffffff' : '#5c5c5c'}" letter-spacing="-2">${esc(m[2])}</text><text x="${sx}" y="148" font-size="22" text-anchor="end" fill="#7a7a7a" letter-spacing="2">${esc(m[1])}</text>`;
    sx -= w + 56;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#090909"/>${dots}
<image href="data:image/png;base64,${b64cache.ap}" x="${X}" y="62" width="64" height="34" preserveAspectRatio="xMinYMid meet"/>
<g font-family="${SLOTS.family || 'Pretendard'}" font-weight="900">
<text x="${X + 76}" y="89" font-size="28" fill="#ffffff" letter-spacing="-0.3">A+ DECO</text>
<text x="${X}" y="148" font-size="22" fill="#7a7a7a" letter-spacing="5">STOCK</text>
<text x="${X - 2}" y="214" font-size="72" fill="#ffffff" letter-spacing="-3">재고 현황</text>${sums}
${body}</g></svg>`;
}

// 서버 상태 (흑백 · 도트): 서비스마다 점 · 이름 · 응답 시간 · 24시간 막대(30분 × 48칸) · 정상 비율
function statusSvg(d) {
  b64cache.ap ||= toB64(AP_WHITE);
  const W = 1200, X = 90, RH = 104, BX = 470, BW = 470;
  const rows = (Array.isArray(d.rows) ? d.rows : []).slice(0, 8);
  let y = 300, body = '';
  rows.forEach((r, i) => {
    const mid = y + RH / 2;
    const nm = fit(r.name, 32, BX - X - 60, 20);
    body += r.ok ? `<circle cx="${X + 8}" cy="${mid - 12}" r="14" fill="#34d399" fill-opacity=".16"/><circle cx="${X + 8}" cy="${mid - 12}" r="7" fill="#34d399"/>`
      : `<circle cx="${X + 8}" cy="${mid - 12}" r="14" fill="#f87171" fill-opacity=".16"/><circle cx="${X + 8}" cy="${mid - 12}" r="7" fill="#f87171"/>`;
    body += `<text x="${X + 36}" y="${mid - 12 + nm.z * 0.36}" font-size="${nm.z}" fill="#ffffff" letter-spacing="-0.8">${esc(nm.t)}</text>`;
    body += `<text x="${X + 36}" y="${mid + 26}" font-size="21" fill="${r.ok ? '#7d7d7d' : '#f87171'}">${esc(clean(r.sub || ''))}</text>`;
    const bars = Array.isArray(r.bars) ? r.bars.slice(-48) : [];
    const n = 48, gap = 3, bw = (BW - gap * (n - 1)) / n;
    for (let k = 0; k < n; k++) {
      const v = bars[k - (n - bars.length)] ?? -1;
      body += `<rect x="${(BX + k * (bw + gap)).toFixed(1)}" y="${mid - 26}" width="${bw.toFixed(1)}" height="42" rx="2.5" fill="${v === 1 ? '#e8e8e8' : v === 0 ? '#f87171' : '#1f1f1f'}"/>`;
    }
    const pc = fit(r.pct || '-', 40, 150, 26);
    body += `<text x="${W - X}" y="${mid - 2}" font-size="${pc.z}" text-anchor="end" fill="#ffffff" letter-spacing="-1.5">${esc(pc.t)}</text><text x="${W - X}" y="${mid + 26}" font-size="18" text-anchor="end" fill="#6b6b6b">24시간</text>`;
    if (i < rows.length - 1) body += `<rect x="${X}" y="${y + RH - 1}" width="${W - X * 2}" height="1" fill="#171717"/>`;
    y += RH;
  });
  body += `<text x="${BX}" y="${y + 28}" font-size="18" fill="#5c5c5c">24시간 전</text><text x="${BX + BW}" y="${y + 28}" font-size="18" text-anchor="end" fill="#5c5c5c">지금</text>`;
  const H = y + 70;
  let dots = '';
  for (let r = 0; r < 3; r++) for (let c = 0; c < 14; c++) { const o = Math.max(0, (c - 2) / 12) * (1 - r / 4) * 0.45; if (o > 0.02) dots += `<circle cx="${620 + c * 40}" cy="${50 + r * 40}" r="${2.5 + o * 4}" fill="#ffffff" fill-opacity="${o.toFixed(2)}"/>`; }
  const ov = fit(d.overall || "", 30, 420, 20), ovw = widthOf(ov.t, ov.z) * 0.84;
  const col = d.ok ? '#34d399' : '#f87171';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#090909"/>${dots}
<image href="data:image/png;base64,${b64cache.ap}" x="${X}" y="62" width="64" height="34" preserveAspectRatio="xMinYMid meet"/>
<g font-family="${SLOTS.family || 'Pretendard'}" font-weight="900">
<text x="${X + 76}" y="89" font-size="28" fill="#ffffff" letter-spacing="-0.3">A+ DECO</text>
<text x="${X}" y="148" font-size="22" fill="#7a7a7a" letter-spacing="5">STATUS</text>
<text x="${X - 2}" y="214" font-size="72" fill="#ffffff" letter-spacing="-3">서버 상태</text>
<circle cx="${W - X - ovw - 22}" cy="${186}" r="16" fill="${col}" fill-opacity=".18"/><circle cx="${W - X - ovw - 22}" cy="186" r="8" fill="${col}"/>
<text x="${W - X}" y="${186 + ov.z * 0.36}" font-size="${ov.z}" text-anchor="end" fill="#ffffff" letter-spacing="-0.8">${esc(ov.t)}</text>
<text x="${W - X}" y="232" font-size="19" text-anchor="end" fill="#6b6b6b">${esc(clean(d.when || ''))}</text>
<rect x="${X}" y="262" width="${W - X * 2}" height="1.5" fill="#1e1e1e"/>
${body}</g></svg>`;
}

// 대기 현황 (흑백 · 도트): 큰 숫자 4개 + 대기 순서(동그라미 · 기다린 시간)
function queueSvg(d) {
  b64cache.ap ||= toB64(AP_WHITE);
  const W = 1200, X = 90;
  const wait = (Array.isArray(d.waiting) ? d.waiting : []).map((m) => Math.max(0, Number(m) || 0));
  const num = (v) => String(Math.max(0, Number(v) || 0));
  const stats = [['대기 중', num(wait.length), '명', true], ['상담 중', num(d.active), '건'], ['열린 문의', num(d.open), '건'], ['예상 대기', d.est || '-', '']];
  const SW = (W - X * 2) / 4;
  let body = '';
  stats.forEach(([lab, v, unit, hi], i) => {
    const x = X + i * SW;
    body += `<text x="${x}" y="318" font-size="22" fill="#7a7a7a" letter-spacing="2">${esc(lab)}</text>`;
    const big = fit(v, unit ? 76 : 44, SW - 30 - (unit ? 40 : 0), 28);
    const vw = widthOf(big.t, big.z) * 0.72;
    body += `<text x="${x - 2}" y="${unit ? 400 : 392}" font-size="${big.z}" fill="${hi ? '#ffffff' : '#d4d4d4'}" letter-spacing="-2.5">${esc(big.t)}</text>`;
    if (unit) body += `<text x="${x + vw + 8}" y="400" font-size="28" fill="#6b6b6b">${unit}</text>`;
    if (i) body += `<rect x="${x - 24}" y="292" width="1.5" height="118" fill="#1e1e1e"/>`;
  });
  body += `<rect x="${X}" y="452" width="${W - X * 2}" height="1.5" fill="#1e1e1e"/><text x="${X}" y="506" font-size="22" fill="#7a7a7a" letter-spacing="2">대기 순서</text>`;
  let y = 540;
  if (!wait.length) {
    body += `<circle cx="${X + 14}" cy="${y + 36}" r="14" fill="#34d399" fill-opacity=".18"/><circle cx="${X + 14}" cy="${y + 36}" r="7" fill="#34d399"/><text x="${X + 44}" y="${y + 47}" font-size="32" fill="#ffffff" letter-spacing="-0.8">지금은 기다리지 않고 바로 상담할 수 있어요</text>`;
    y += 90;
  } else {
    const shown = wait.slice(0, 10), C = (W - X * 2) / 10;
    shown.forEach((m, i) => {
      const cx = X + C * i + C / 2 - 8, cy = y + 46, first = i === 0;
      if (i < shown.length - 1) body += `<rect x="${cx + 36}" y="${cy - 1}" width="${C - 72}" height="2" fill="#262626"/>`;
      body += first ? `<circle cx="${cx}" cy="${cy}" r="44" fill="#ffffff" fill-opacity=".1"/><circle cx="${cx}" cy="${cy}" r="34" fill="#ffffff"/>`
        : `<circle cx="${cx}" cy="${cy}" r="33" fill="none" stroke="#5a5a5a" stroke-width="2.5"/>`;
      body += `<text x="${cx}" y="${cy + 11}" font-size="30" text-anchor="middle" fill="${first ? '#0a0a0a' : '#d4d4d4'}">${i + 1}</text>`;
      body += `<text x="${cx}" y="${cy + 80}" font-size="20" text-anchor="middle" fill="${first ? '#ffffff' : '#6b6b6b'}">${first ? '다음 차례' : `${m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간`}째`}</text>`;
    });
    if (wait.length > 10) body += `<text x="${W - X}" y="${y + 176}" font-size="20" text-anchor="end" fill="#6b6b6b">외 ${wait.length - 10}명 더 기다리는 중</text>`;
    y += wait.length > 10 ? 200 : 170;
  }
  const H = y + 40;
  let dots = '';
  for (let r = 0; r < 3; r++) for (let c = 0; c < 14; c++) { const o = Math.max(0, (c - 2) / 12) * (1 - r / 4) * 0.45; if (o > 0.02) dots += `<circle cx="${620 + c * 40}" cy="${50 + r * 40}" r="${2.5 + o * 4}" fill="#ffffff" fill-opacity="${o.toFixed(2)}"/>`; }
  const per = fit(`1명당 약 ${num(d.per)}분 기준`, 20, 400, 16);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#090909"/>${dots}
<image href="data:image/png;base64,${b64cache.ap}" x="${X}" y="62" width="64" height="34" preserveAspectRatio="xMinYMid meet"/>
<g font-family="${SLOTS.family || 'Pretendard'}" font-weight="900">
<text x="${X + 76}" y="89" font-size="28" fill="#ffffff" letter-spacing="-0.3">A+ DECO</text>
<text x="${X}" y="148" font-size="22" fill="#7a7a7a" letter-spacing="5">QUEUE</text>
<text x="${X - 2}" y="214" font-size="72" fill="#ffffff" letter-spacing="-3">대기 현황</text>
<text x="${W - X}" y="214" font-size="${per.z}" text-anchor="end" fill="#6b6b6b">${esc(per.t)}</text>
<rect x="${X}" y="250" width="${W - X * 2}" height="1.5" fill="#1e1e1e"/>
${body}</g></svg>`;
}

/* ───────────── 환영 이미지 ───────────── */
const WL_BG = { center: WL_CENTER, side: WL_SIDE, card: WL_CARD };
const imgCache = new Map(); // 장식 그림은 자주 같아서 기억해둬요 (최대 60개)
const mimeOf = (u) => (u[0] === 0x89 && u[1] === 0x50 ? 'image/png' : u[0] === 0xff && u[1] === 0xd8 ? 'image/jpeg' : u[0] === 0x47 && u[1] === 0x49 ? 'image/gif' : null);
async function fetchImg(url, cache = true) {
  if (!/^https:\/\//.test(String(url || ''))) return null;
  if (cache && imgCache.has(url)) return imgCache.get(url);
  try {
    const r = await fetch(url, { cf: { cacheTtl: 86400 }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const u = new Uint8Array(await r.arrayBuffer());
    const mime = mimeOf(u);
    if (!mime || u.length > 3e6) return null;
    const v = `data:${mime};base64,${toB64(u)}`;
    if (cache) { if (imgCache.size > 60) imgCache.delete(imgCache.keys().next().value); imgCache.set(url, v); }
    return v;
  } catch { return null; }
}
const AVC = [['#8ea1ff', '#5865f2'], ['#ffb3d1', '#ff7ab6'], ['#8ff0cf', '#20c997'], ['#ffd8a8', '#ffa94d'], ['#d0bfff', '#9775fa'], ['#a5d8ff', '#4dabf7']];
// 기본 프로필(색 원 + 사람 모양) 위에 장식 그림 (디스코드처럼 프로필의 1.2배)
function decorated(cx, cy, d, deco, avatar, i, extra = '') {
  const r = d / 2, D = d * 1.2;
  const [c1, c2] = AVC[i % AVC.length];
  const face = avatar
    ? `<clipPath id="ac${i}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath><image href="${avatar}" x="${cx - r}" y="${cy - r}" width="${d}" height="${d}" clip-path="url(#ac${i})" preserveAspectRatio="xMidYMid slice"/>`
    : `<linearGradient id="ag${i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#ag${i})"/><circle cx="${cx}" cy="${cy - r * .2}" r="${r * .31}" fill="#ffffffcc"/><path d="M${cx - r * .58} ${cy + r * .75} C${cx - r * .5} ${cy + r * .28} ${cx + r * .5} ${cy + r * .28} ${cx + r * .58} ${cy + r * .75} A${r} ${r} 0 0 1 ${cx - r * .58} ${cy + r * .75}Z" fill="#ffffffcc"/>`;
  return `<g${extra}>${face}${deco ? `<image href="${deco}" x="${cx - D / 2}" y="${cy - D / 2}" width="${D}" height="${D}"/>` : ''}</g>`;
}
// 이름 + 뒤 글자: 칸에 맞게 글자 크기를 줄이고, 그래도 길면 이름 뒤를 …
function fitName(name, suffix, size, max, min) {
  let t = clean(name) || '새 멤버';
  for (let z = size; z >= min; z -= 2) if (widthOf(t + suffix, z) <= max) return { t, z };
  while (t.length > 1 && widthOf(`${t}…${suffix}`, min) > max) t = t.slice(0, -1);
  return { t: `${t}…`, z: min };
}
const pill = (x, y, h, z, label, bg = '#ffffff14', line = '#ffffff24') => {
  const w = widthOf(label, z) * 0.92 + h * 0.9;
  return { w, svg: `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${bg}" stroke="${line}"/><text x="${x + w / 2}" y="${y + h / 2 + z * 0.36}" font-size="${z}" text-anchor="middle" font-weight="500" fill="#ffffff">${esc(label)}</text>` };
};
async function welcomeSvg(d) {
  const style = WL.styles[d.style] ? d.style : 'center';
  const L = WL.styles[style];
  const key = `wl_${style}`;
  b64cache[key] ||= toB64(WL_BG[style]);
  const bgUrls = (Array.isArray(d.bg) ? d.bg : []).slice(0, WL.scatter.length);
  const [bgImgs, deco, avatar] = await Promise.all([Promise.all(bgUrls.map((u) => fetchImg(u))), fetchImg(d.deco), fetchImg(d.avatar, false)]);
  const scat = WL.scatter.map(([x, y, s, deg, op, blur], i) => {
    if (L.skip?.includes(i)) return ''; // 글자와 겹치는 자리는 비워요
    const g = bgImgs[i % Math.max(1, bgImgs.length)] || null;
    return decorated(x, y, s * 0.96, g, null, i + 1, ` opacity="${op}" filter="url(#b${blur * 10})" transform="rotate(${deg} ${x} ${y})"`);
  }).join('');
  const S = Object.fromEntries(L.slots.map((s) => [s.id, s]));
  const count = Number(d.count) > 0 ? `${Number(d.count).toLocaleString('ko-KR')}번째 멤버` : '새로운 멤버';
  const date = clean(d.date || '');
  let txt = '';
  const T = S.title;
  if (style === 'center') {
    const f = fitName(d.name, '님 환영해요!', T.z, T.w, 34);
    const tw = widthOf(`${f.t}님 환영해요!`, f.z), x0 = T.x + T.w / 2 - tw / 2, nw = widthOf(f.t, f.z);
    const y = T.y + T.h / 2 + f.z * 0.36;
    txt += `<linearGradient id="ng" gradientUnits="userSpaceOnUse" x1="${x0}" y1="0" x2="${x0 + nw}" y2="0"><stop offset="0" stop-color="#9fd0ff"/><stop offset=".5" stop-color="#d7a8ff"/><stop offset="1" stop-color="#ff9ecb"/></linearGradient>`;
    txt += `<text x="${T.x + T.w / 2}" y="${y}" font-size="${f.z}" text-anchor="middle" fill="#8b5cf6" opacity=".7" filter="url(#b120)" letter-spacing="-1.5">${esc(f.t)}님 환영해요!</text>`;
    txt += `<text x="${T.x + T.w / 2}" y="${y}" font-size="${f.z}" text-anchor="middle" letter-spacing="-1.5"><tspan fill="url(#ng)">${esc(f.t)}</tspan><tspan fill="#ffffff">님 환영해요!</tspan></text>`;
    const P = S.pill, pl = pill(0, P.y, P.h, P.z, `${count}${date ? ` · ${date} 입장` : ''}`);
    txt += `<g transform="translate(${P.x + P.w / 2 - pl.w / 2} 0)">${pl.svg}</g>`;
  } else if (style === 'side') {
    const f = fitName(d.name, '님', T.z, T.w, 48);
    txt += `<text x="${T.x}" y="${T.y + T.h / 2 + f.z * 0.36}" font-size="${f.z}" letter-spacing="-3.5"><tspan fill="#7cc0ff">${esc(f.t)}</tspan><tspan fill="#ffffff">님</tspan></text>`;
    const G = S.tags, a = pill(G.x, G.y, G.h, G.z, count);
    txt += a.svg + (date ? pill(G.x + a.w + 10, G.y, G.h, G.z, `${date} 입장`).svg : '');
  } else {
    const f = fitName(d.name, '님', T.z, T.w, 36);
    txt += `<text x="${T.x}" y="${T.y + T.h / 2 + f.z * 0.36}" font-size="${f.z}" fill="#ffffff" letter-spacing="-2">${esc(f.t)}님</text>`;
    const U = S.sub;
    txt += `<text x="${U.x}" y="${U.y + U.h / 2 + U.z * 0.36}" font-size="${U.z}" font-weight="500" fill="#c9cbd3">${esc(`${count}${date ? ` · ${date} 입장` : ''}`)}</text>`;
  }
  const A = L.avatar;
  const blurs = [15, 25, 120].map((v) => `<filter id="b${v}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${v / 10}"/></filter>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675"><defs>${blurs}</defs>
<image href="data:image/jpeg;base64,${b64cache[key]}" x="0" y="0" width="1200" height="675"/>
${scat}${decorated(A.cx, A.cy, A.d, deco, avatar, 0)}
<g font-family="${SLOTS.family || 'Pretendard'}" font-weight="600">${txt}</g></svg>`;
}

/* ───────────── 후기 이미지 ───────────── */
const STAR = 'M12 2.2l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.1l-5.9 3.2 1.3-6.6L2.5 9.1l6.6-.8z';
// 글을 줄로 나누기 (띄어쓰기 기준 · 너무 긴 낱말은 글자 단위)
function wrap(t, z, max) {
  const lines = []; let cur = '';
  for (const w of t.split(' ')) {
    const tryLine = cur ? `${cur} ${w}` : w;
    if (widthOf(tryLine, z) <= max) { cur = tryLine; continue; }
    if (cur) lines.push(cur);
    cur = '';
    for (const ch of w) { if (widthOf(cur + ch, z) > max) { lines.push(cur); cur = ''; } cur += ch; }
  }
  if (cur) lines.push(cur);
  return lines;
}
function fitBlock(raw, max, steps = [[40, 3], [36, 3], [32, 4], [28, 4]]) {
  const t = clean(String(raw || '').replace(/\n+/g, ' ')) || '좋아요';
  for (const [z, n] of steps) { const l = wrap(t, z, max); if (l.length <= n) return { z, lines: l }; }
  const [z, n] = steps[steps.length - 1];
  const l = wrap(t, z, max).slice(0, n);
  let last = l[n - 1];
  while (last.length > 1 && widthOf(`${last}…`, z) > max) last = last.slice(0, -1);
  l[n - 1] = `${last}…`;
  return { z, lines: l };
}
// 후기 (화이트 에디토리얼 · 잡지 인용문): 로고 · 별점 · 굵은 줄 · 큰 따옴표 · 후기 글 · — 이름 상품 · 날짜
async function reviewSvg(d) {
  const n = Math.max(1, Math.min(5, Math.round(Number(d.stars) || 5)));
  const stars = [0, 1, 2, 3, 4].map((i) => `<g transform="translate(${1120 - (5 - i) * 36 + 1} 52) scale(1.42)"><path d="${STAR}" fill="${i < n ? '#0a0a0a' : 'none'}" stroke="#0a0a0a" stroke-width="1.4" stroke-linejoin="round"/></g>`).join('');
  const B = fitBlock(d.text, 900, [[48, 3], [42, 4], [36, 5], [32, 6], [28, 6]]), lh = B.z * 1.42;
  const body = B.lines.map((l, i) => `<text x="200" y="${200 + B.z * 0.95 + i * lh}" font-size="${B.z}" fill="#0a0a0a" letter-spacing="-1.4">${esc(l)}</text>`).join('');
  // 큰 따옴표 (“ 모양 두 개)
  const q = (x) => `<path transform="translate(${x} 182)" d="M26 0C12 8 2 22 2 42a20 20 0 1 0 22-20c1-8 6-15 13-20z" fill="#0a0a0a"/>`;
  const nm = fit(d.name, 28, 330, 20), nw = widthOf(nm.t, nm.z) * 0.9;
  const meta = fit([d.product, d.date].map((v) => clean(v)).filter(Boolean).join(' · '), 22, 1120 - 234 - nw - 18, 16);
  const nx = 234 + nw + 18;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
<rect width="1200" height="675" fill="#f4f4f1"/>
<g font-family="${FAM()}" font-weight="900">
${brand(80, 62, true)}${stars}
<rect x="80" y="150" width="1040" height="2" fill="#0a0a0a"/>
${q(80)}${q(126)}
${body}
<rect x="200" y="609" width="22" height="3" fill="#0a0a0a"/><text x="234" y="620" font-size="${nm.z}" fill="#0a0a0a">${esc(nm.t)}</text>
<text x="${nx}" y="620" font-size="${meta.z}" fill="#888888">${esc(meta.t)}</text>
</g></svg>`;
}

/* ───────────── 자판기 배너 (입체 궤도형 · 실제 장식) ───────────── */
// 비스듬한 궤도 위 자리: x, y, 프로필 지름, 깊이(-1 뒤 ~ +1 앞) · 뒤쪽은 작고 흐리게, 앞쪽은 크고 선명하게
const ORBIT = [[544, 212, 78, -0.99], [828, 301, 82, -0.87], [462, 242, 84, -0.82], [989, 198, 88, -0.67], [181, 370, 96, -0.42], [300, 312, 109, 0], [1118, 351, 119, 0.31], [236, 478, 116, 0.5], [850, 503, 138, 0.93], [480, 562, 138, 0.93]];
const DC = [['#7983f5', '#4752c4'], ['#ff7aa8', '#e0457b'], ['#4fd38a', '#2d9d5c'], ['#ffc14d', '#e8941a'], ['#9b8cff', '#6a5ae0'], ['#5ec8ff', '#2b8fd6']];
const DLOGO = 'M19.6 5.6A16 16 0 0 0 15.6 4.3l-.5 1a15 15 0 0 0-6.2 0l-.5-1a16 16 0 0 0-4 1.3C1.8 9.4 1.1 13.1 1.4 16.8a16 16 0 0 0 4.9 2.5l1-1.6a10 10 0 0 1-1.6-.8l.4-.3a11.4 11.4 0 0 0 9.8 0l.4.3-1.6.8 1 1.6a16 16 0 0 0 4.9-2.5c.4-4.3-.7-8-2.9-11.2zM8.5 14.6c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2zm7 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2z';
// 디스코드 기본 프로필(색 원 + 로고) 위에 장식 그림 (프로필의 1.2배)
function shopItem(x, y, d, deco, i, depth) {
  const r = d / 2, D = d * 1.2, [c1, c2] = DC[i % DC.length], k = d * 0.55 / 24;
  const blur = depth < -0.6 ? ' filter="url(#bb)"' : depth < -0.3 ? ' filter="url(#bs)"' : '';
  const op = depth < -0.6 ? 0.72 : depth < 0 ? 0.9 : 1;
  return `<g opacity="${op}"${blur}>
${depth > 0 ? `<ellipse cx="${x}" cy="${y + r * 1.05}" rx="${r * 0.9}" ry="${r * 0.18}" fill="#00104f" opacity=".35" filter="url(#bs)"/>` : ''}
<linearGradient id="sg${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
<circle cx="${x}" cy="${y}" r="${r}" fill="url(#sg${i})"/>
<ellipse cx="${x}" cy="${y - r * 0.45}" rx="${r * 0.62}" ry="${r * 0.32}" fill="#ffffff" opacity=".16"/>
<g transform="translate(${x - 12 * k} ${y - 12 * k}) scale(${k})"><path d="${DLOGO}" fill="#ffffff"/></g>
${deco ? `<image href="${deco}" x="${x - D / 2}" y="${y - D / 2}" width="${D}" height="${D}"/>` : ''}</g>`;
}
async function shopSvg(d) {
  b64cache.shop ||= toB64(SHOP_ORBIT);
  b64cache.shopIcon ||= toB64(SHOP_ICON);
  const urls = (Array.isArray(d.decos) ? d.decos : []);
  const imgs = (await Promise.all(urls.slice(0, 16).map((u) => fetchImg(u)))).filter(Boolean); // 못 받은 그림은 건너뛰고 다음 장식으로
  const layer = (front) => ORBIT.map(([x, y, s, depth], i) => ((depth > 0) === front ? shopItem(x, y, s, imgs[i] || null, i, depth) : '')).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs>
<filter id="bs" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.2"/></filter>
<filter id="bb" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.6"/></filter></defs>
<image href="data:image/jpeg;base64,${b64cache.shop}" x="0" y="0" width="1280" height="720"/>
${layer(false)}<image href="data:image/png;base64,${b64cache.shopIcon}" x="0" y="0" width="1280" height="720"/>${layer(true)}</svg>`;
}

/* ───────────── 자판기 배너 GIF (궤도를 따라 도는 장식) ───────────── */
// 궤도 두 개: 바깥(7자리) · 안쪽(3자리, 반대 방향) · 한 바퀴 = frames 장 → 처음과 끝이 이어져요
const ORBITS = [{ cx: 640, cy: 372, rx: 500, ry: 175, rot: -9, base: [150, 205, 262, 318, 18, 68, 112], dir: 1 }, { cx: 640, cy: 372, rx: 345, ry: 118, rot: 10, base: [235, 300, 180], dir: -1 }];
function orbitAt(o, deg) {
  const t = deg * Math.PI / 180, r = o.rot * Math.PI / 180;
  const x = o.rx * Math.cos(t), y = o.ry * Math.sin(t);
  return { x: o.cx + x * Math.cos(r) - y * Math.sin(r), y: o.cy + x * Math.sin(r) + y * Math.cos(r), depth: Math.sin(t) };
}
// 한 장면에서 움직이는 장식만 (뒤쪽 · 앞쪽 따로 · 투명 배경)
function shopLayers(items, phase) {
  const pts = [];
  let k = 0;
  for (const o of ORBITS) for (const b of o.base) { const p = orbitAt(o, b + o.dir * phase * 360); pts.push({ ...p, i: k, it: items[k % Math.max(1, items.length)] || {} }); k++; }
  pts.sort((a, b) => a.depth - b.depth);
  const one = (p) => {
    const d = 78 + 62 * (p.depth + 1) / 2;
    if (p.it.avatar) {
      const D = d * 1.2;
      return `<g opacity="${p.depth < -0.6 ? 0.72 : p.depth < 0 ? 0.9 : 1}">${p.depth > 0 ? `<ellipse cx="${p.x}" cy="${p.y + d * 0.53}" rx="${d * 0.45}" ry="${d * 0.09}" fill="#00104f" opacity=".3"/>` : ''}<clipPath id="fa${p.i}"><circle cx="${p.x}" cy="${p.y}" r="${d / 2}"/></clipPath><image href="${p.it.avatar}" x="${p.x - d / 2}" y="${p.y - d / 2}" width="${d}" height="${d}" clip-path="url(#fa${p.i})" preserveAspectRatio="xMidYMid slice"/>${p.it.deco ? `<image href="${p.it.deco}" x="${p.x - D / 2}" y="${p.y - D / 2}" width="${D}" height="${D}"/>` : ''}</g>`;
    }
    return shopItem(p.x, p.y, d, p.it.deco || null, p.i, Math.max(p.depth, -0.59)); // 움직이는 그림에서는 흐림 대신 투명도만
  };
  const wrap = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">${body}</svg>`;
  return { back: wrap(pts.filter((p) => p.depth <= 0).map(one).join('')), front: wrap(pts.filter((p) => p.depth > 0).map(one).join('')) };
}
// 투명 그림을 아래 그림 위에 겹치기 (RGBA)
function over(dst, src) {
  for (let i = 0; i < dst.length; i += 4) {
    const a = src[i + 3];
    if (!a) continue;
    if (a === 255) { dst[i] = src[i]; dst[i + 1] = src[i + 1]; dst[i + 2] = src[i + 2]; continue; }
    const t = a / 255, u = 1 - t;
    dst[i] = src[i] * t + dst[i] * u; dst[i + 1] = src[i + 1] * t + dst[i + 1] * u; dst[i + 2] = src[i + 2] * t + dst[i + 2] * u;
  }
}
const shopBase = {};
async function shopGif(d) {
  const list = (Array.isArray(d.items) ? d.items : []).slice(0, 10);
  const items = await Promise.all(list.map(async (x) => ({ deco: await fetchImg(x.deco), avatar: x.avatar ? await fetchImg(x.avatar, false) : null })));
  const ok = items.filter((x) => x.deco);
  // 한 바퀴 = frames 장 · fps 로 속도 (기본 160장 · 초당 20장 = 한 바퀴 8초 · 부드럽게)
  const N = Math.max(8, Math.min(200, Number(d.frames) || 160)), W = Math.max(320, Math.min(1280, Number(d.width) || 800)), fps = Math.max(4, Math.min(25, Number(d.fps) || 20));
  const opt = { fitTo: { mode: 'width', value: W } };
  // 배경 · 가운데 아이콘은 한 번만 그려두고, 장면마다 움직이는 장식만 그려서 겹쳐요
  if (!shopBase[W]) {
    const bgR = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><image href="data:image/jpeg;base64,${b64cache.shop ||= toB64(SHOP_ORBIT)}" width="1280" height="720"/></svg>`, opt).render();
    const icR = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><image href="data:image/png;base64,${b64cache.shopIcon ||= toB64(SHOP_ICON)}" width="1280" height="720"/></svg>`, opt).render();
    shopBase[W] = { bg: bgR.pixels, icon: icR.pixels, w: bgR.width, h: bgR.height };
    bgR.free(); icR.free();
  }
  const B = shopBase[W];
  const gif = GIFEncoder();
  let palette = null, prev = null;
  for (let f = 0; f < N; f++) {
    const L = shopLayers(ok, f / N);
    const px = new Uint8ClampedArray(B.bg);
    // 다 쓴 그림은 바로 메모리에서 지워요 (안 지우면 장면 수만큼 쌓여서 한도를 넘어요)
    const draw = (svgText) => { const rv = new Resvg(svgText, opt); const im = rv.render(); const p = im.pixels; im.free(); rv.free(); return p; };
    over(px, draw(L.back));
    over(px, B.icon);
    over(px, draw(L.front));
    if (!palette) { palette = quantize(px, 255); while (palette.length < 255) palette.push([0, 0, 0]); palette.push([0, 0, 0]); } // 255번은 '안 바뀜(투명)' 자리
    const idx = applyPalette(px, palette);
    // 앞 장면과 같은 점은 투명으로 → 파일이 훨씬 작아져요 (배경은 그대로라)
    let outIdx = idx;
    if (prev) { outIdx = new Uint8Array(idx.length); for (let i = 0; i < idx.length; i++) outIdx[i] = idx[i] === prev[i] ? 255 : idx[i]; }
    gif.writeFrame(outIdx, B.w, B.h, { palette: f === 0 ? palette : undefined, delay: Math.round(1000 / fps), repeat: 0, transparent: !!prev, transparentIndex: 255, dispose: 1 });
    prev = idx;
  }
  gif.finish();
  return gif.bytes();
}

/* ───────────── 인증 화면 이미지 (흩어진 실제 장식) ───────────── */
// 글자 · 방패를 피한 자리: x, y, 지름, 깊이(-1 흐리게 ~ 1 선명)
const VF_SPOTS = [[1110, 95, 104, 0.4], [1140, 575, 118, 0.6], [690, 610, 92, 0.2], [430, 630, 74, -0.7], [930, 600, 84, -0.5], [1170, 330, 78, -0.4], [700, 80, 80, -0.6], [470, 70, 64, -0.9], [80, 590, 86, -0.3], [250, 620, 64, -0.8], [90, 70, 70, -0.6], [700, 330, 58, -0.95]];
async function verifySvg(d) {
  b64cache.vf ||= toB64(VF_BG);
  const imgs = (await Promise.all((Array.isArray(d.decos) ? d.decos : []).slice(0, 16).map((u) => fetchImg(u)))).filter(Boolean);
  const items = VF_SPOTS.map(([x, y, s, depth], i) => (imgs[i] ? shopItem(x, y, s, imgs[i], i, depth) : '')).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675"><defs>
<filter id="bs" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.2"/></filter>
<filter id="bb" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.6"/></filter></defs>
<image href="data:image/jpeg;base64,${b64cache.vf}" x="0" y="0" width="1200" height="675"/>${items}</svg>`;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/shop-gif') {
      ready ||= initWasm(wasm);
      await ready;
      const d = await request.json().catch(() => ({}));
      return new Response(await shopGif(d), { headers: { 'content-type': 'image/gif', 'cache-control': 'no-store' } });
    }
    const kind = { '/queue': 'queue', '/status': 'status', '/stock': 'stock', '/boost-log': 'boost', '/purchase-log': 'buy', '/welcome': 'welcome', '/review': 'review', '/shop-banner': 'shop', '/verify-banner': 'verify', '/banner-price': 'bprice' }[url.pathname];
    if (request.method !== 'POST' || !kind) return new Response('not found', { status: 404 });
    ready ||= initWasm(wasm);
    await ready;
    const d = await request.json().catch(() => ({}));
    const r = new Resvg(kind === 'welcome' ? await welcomeSvg(d) : kind === 'review' ? await reviewSvg(d) : kind === 'shop' ? await shopSvg(d) : kind === 'verify' ? await verifySvg(d) : kind === 'stock' ? stockSvg(d) : kind === 'status' ? statusSvg(d) : kind === 'queue' ? queueSvg(d) : kind === 'bprice' ? bannerPriceSvg(d) : kind === 'buy' ? buySvg(d) : boostSvg(d), { font: { fontBuffers: [new Uint8Array(FONT)], defaultFontFamily: SLOTS.family || 'Pretendard', loadSystemFonts: false }, fitTo: { mode: 'original' } });
    const im = r.render();
    const png = im.asPng();
    im.free(); r.free(); // 메모리에서 바로 지워요
    return new Response(png, { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
  },
};
