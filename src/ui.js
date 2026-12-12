// Components V2 빌더 + A+ DECO 파스텔 테마
export const V2 = 1 << 15;
export const EPHEMERAL = 1 << 6;

// 블루 브랜드 톤 (기존 이름은 유지하고 색만 블루 계열로)
export const COLOR = {
  pink: 0x3a63f5, lav: 0x5b7bff, sky: 0x4f9cff, peach: 0x6fb4ff, butter: 0x8cc8ff,
  mint: 0x3ccf9a, red: 0xf2647a, blue: 0x3a63f5,
};

// 커스텀 이모지 (deco_*) — /setup 에서 업로드되면 ID로 교체, 없으면 유니코드 대체
const FALLBACK = {
  shop: '🏪', notice: '📢', box: '📦', cart: '🛒', coin: '💰', info: 'ℹ️', ticket: '🎫', check: '✅', cross: '❌',
  bank: '🏦', wallet: '👛', log: '📄', gear: '⚙️', star: '⭐', heart: '💗', user: '👤', shield: '🛡️', hello: '👋',
  folder: '📁', plus: '➕', minus: '➖', back: '◀️', send: '📨', lock: '🔒', bell: '🔔', clock: '⏰', trash: '🗑️',
  spark: '✨', chat: '💬', list: '📋', edit: '✏️', channel: '#️⃣', role: '🏷️', key: '🔑', receipt: '🧾', gift: '🎁',
  crown: '👑', people: '👥', rocket: '🚀', hourglass: '⏳', mail: '✉️', reply: '↩️', palette: '🎨',
  image: '🖼️', link: '🔗', embed: '🧩', text: '🔤', eye: '👁️',
};
// 이모지 디자인 버전이 바뀌면 접두어를 바꿔 새로 업로드해요
export const EMOJI_PREFIX = 'dc_';
export const EMOJI_NAMES = Object.keys(FALLBACK);

let EMO = {};
let emoLoaded = 0;
export async function loadEmojis(env, force = false) {
  if (!force && Date.now() - emoLoaded < 5 * 60_000) return;
  try {
    const { results } = await env.DB.prepare('SELECT name, id FROM app_emojis').all();
    EMO = Object.fromEntries(results.map((r) => [r.name, r.id]));
    emoLoaded = Date.now();
  } catch { /* 테이블 없음 → 대체 이모지 */ }
}
export const e = (n) => (EMO[n] ? `<:${EMOJI_PREFIX}${n}:${EMO[n]}>` : FALLBACK[n] || '');
export const eo = (n) => (EMO[n] ? { id: EMO[n], name: `${EMOJI_PREFIX}${n}` } : FALLBACK[n] ? { name: FALLBACK[n] } : undefined);

// 이미지 주소
let BASE = '';
export const setBase = (url) => { if (url) BASE = url.replace(/\/$/, ''); };
export const baseUrl = (env) => (env?.PUBLIC_URL && !env.PUBLIC_URL.includes('YOUR-SUBDOMAIN') ? env.PUBLIC_URL.replace(/\/$/, '') : BASE);
// 움직이는 배너 (static/img/*.gif · tools/banners/gif.mjs) · 나머지(환영 · 자판기 등)는 정지 JPG
const GIF = new Set(['boost_intro','buy','charge','deco_intro','done','giveaway','info','invite','log','nitro_intro','notice','products','queue','random_bundle','random_deco','randombox','rank','review','settings','stock','suggest','terms','ticket','ticket_open','verify']);
const GIF_V = 1;
export const img = (env, name) => (GIF.has(name) ? `${baseUrl(env)}/img/${name}.gif?v=${GIF_V}` : `${baseUrl(env)}/img/${name}.jpg?v=9`); // 이미지를 바꾸면 v를 올려야 디스코드 캐시가 갱신돼요

// 컴포넌트
const clean = (arr) => arr.flat(Infinity).filter(Boolean);
export const text = (content) => ({ type: 10, content: String(content).slice(0, 4000) });
export const sep = (large = false, divider = true) => ({ type: 14, divider, spacing: large ? 2 : 1 });
export const space = () => sep(false, false);
export const thumb = (url) => ({ type: 11, media: { url } });
export const gallery = (...urls) => ({ type: 12, items: clean(urls).map((url) => ({ media: { url } })) });
export const section = (content, accessory) => ({ type: 9, components: [text(content)], accessory });
export const fileBlock = (name) => ({ type: 13, file: { url: `attachment://${name}` } });
export const container = (color, ...c) => ({ type: 17, accent_color: COLOR[color] ?? color, components: clean(c) });
export const row = (...c) => ({ type: 1, components: clean(c) });

export const btn = (custom_id, label, emoji, { style = 2, disabled = false } = {}) => {
  const b = { type: 2, style, custom_id, disabled };
  if (label) b.label = label;
  const em = emoji ? eo(emoji) : undefined;
  if (em) b.emoji = em;
  return b;
};
export const linkBtn = (url, label, emoji) => {
  const b = { type: 2, style: 5, url, label };
  const em = emoji ? eo(emoji) : undefined;
  if (em) b.emoji = em;
  return b;
};

export const select = (custom_id, placeholder, options, { min = 1, max = 1, disabled = false } = {}) => ({
  type: 3, custom_id, placeholder, min_values: min, max_values: Math.min(max, options.length || 1), disabled,
  options: options.slice(0, 25).map((o) => {
    const opt = { label: String(o.label).slice(0, 100), value: String(o.value) };
    if (o.description) opt.description = String(o.description).slice(0, 100);
    if (o.emoji) opt.emoji = typeof o.emoji === 'string' ? eo(o.emoji) || parseEmoji(o.emoji) : o.emoji;
    if (o.default) opt.default = true;
    return opt;
  }),
});
export const channelSelect = (custom_id, placeholder, current, types = [0, 5]) => ({
  type: 8, custom_id, placeholder, channel_types: types, min_values: 0, max_values: 1,
  default_values: current ? [{ id: current, type: 'channel' }] : [],
});
export const roleSelect = (custom_id, placeholder, current) => ({
  type: 6, custom_id, placeholder, min_values: 0, max_values: 1,
  default_values: current ? [{ id: current, type: 'role' }] : [],
});

// 사용자가 입력한 이모지 문자열(<:a:id> 또는 유니코드) → 이모지 객체
export function parseEmoji(str) {
  if (!str) return undefined;
  const m = String(str).match(/<?(a)?:?(\w{2,32}):(\d{17,20})>?/);
  if (m) return { id: m[3], name: m[2], animated: !!m[1] };
  return { name: String(str).trim().slice(0, 8) };
}

// 모달 (Label 컴포넌트 사용)
export const input = (custom_id, label, { style = 1, placeholder, value, required = true, min, max, description } = {}) => {
  const c = { type: 4, custom_id, style, required };
  if (placeholder) c.placeholder = placeholder;
  if (value !== undefined && value !== null && value !== '') c.value = String(value).slice(0, max || 4000);
  if (min !== undefined) c.min_length = min;
  if (max !== undefined) c.max_length = max;
  const l = { type: 18, label, component: c };
  if (description) l.description = description;
  return l;
};
export const modalSelect = (custom_id, label, options, description) => {
  const l = { type: 18, label, component: { ...select(custom_id, label, options), required: true } };
  if (description) l.description = description;
  return l;
};
export const modalUser = (custom_id, label, description) => {
  const l = { type: 18, label, component: { type: 5, custom_id, min_values: 1, max_values: 1, required: true } };
  if (description) l.description = description;
  return l;
};
export const modalRole = (custom_id, label, required = false) => ({
  type: 18, label, component: { type: 6, custom_id, min_values: required ? 1 : 0, max_values: 1, required },
});
export const modal = (custom_id, title, ...components) => ({
  type: 9, data: { custom_id, title: title.slice(0, 45), components: clean(components) },
});

// 응답
export const reply = (components, { ephemeral = true, mentions } = {}) => ({
  type: 4,
  data: { flags: V2 | (ephemeral ? EPHEMERAL : 0), components: clean([components]), allowed_mentions: mentions || { parse: [] } },
});
export const update = (components) => ({ type: 7, data: { flags: V2, components: clean([components]), allowed_mentions: { parse: [] } } });
export const msg = (components, mentions) => ({ flags: V2, components: clean([components]), allowed_mentions: mentions || { parse: [] } });

// 제목줄 / 정보 묶음 (인용 막대로 묶어 깔끔하게)
export const head = (emoji, title, sub, level = 3) => `${'#'.repeat(level)} ${e(emoji)} ${title}${sub ? `\n-# ${sub}` : ''}`;
export const rows = (pairs) => pairs.filter(Boolean).map(([k, v]) => `> ${k}\u2003**${v}**`).join('\n');

// 짧은 알림 박스
export const notice = (color, emoji, title, desc) =>
  container(color, text(`### ${e(emoji)} ${title}${desc ? `\n-# ${desc}` : ''}`));
export const fail = (desc, title = '처리할 수 없어요') => notice('red', 'cross', title, desc);
export const ok = (desc, title = '완료') => notice('mint', 'check', title, desc);

// 포맷
export const won = (n) => `${Math.trunc(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}원`;
export const ts = (sec, style = 'f') => `<t:${Math.floor(sec)}:${style}>`;
export const now = () => Math.floor(Date.now() / 1000);
export const esc = (s) => String(s ?? '').replace(/([*_`~|>\\\[\]])/g, '\\$1').replace(/^([#-])/gm, '\\$1');
export const code = (s) => '`' + String(s ?? '').replace(/`/g, "'") + '`';
export const kst = (sec) => {
  const d = new Date((sec + 9 * 3600) * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};

// 결제 버튼을 누른 직후 화면: 버튼을 잠가서 연타로 주문이 여러 번 생기지 않게
export const ordering = (title = '주문 생성 중이에요') => container('sky',
  text(`### ⏳ ${title}\n-# 잠시만 기다려주세요 · 창을 닫아도 주문은 계속 처리돼요`),
  row(btn('noop', '주문 중…', 'clock', { disabled: true })),
);
// 같은 사람의 앞 주문이 처리 중일 때 (연타 · 3초 안에 다시 결제)
export const busyView = () => container('sky',
  text('### ⏳ 앞 주문을 처리하고 있어요\n-# 끝나면 결과가 여기에 떠요 · 바뀌지 않으면 몇 초 뒤 다시 눌러주세요'),
  row(btn('buy:home', '상품 목록', 'back')),
);
