// 선택장식: 킹콩 API(api.kingkongs.xyz)에서 장식을 검색해 (공급가 + 마진)으로 판매하고 선물 링크를 DM으로 전달
import { recordOrderCost } from './profit.js';
import {
  text, sep, section, thumb, gallery, container, row, btn, select, input, modal, update, msg, fail, won, ts, now, esc, head, rows, img,
  ordering, busyView,
} from './ui.js';
import { getConfig, setConfig, getUser, ensureUser, sendLog, adminLog, kvGet } from './store.js';
import { rest, send, sendDM, avatarUrl } from './discord.js';
import { onSpentChanged } from './perks.js';

const BASE = 'https://api.kingkongs.xyz/api/v1';
export const KK_NAME = '선택장식';
const CAT = { deco: '장식', nameplate: '이름표', profile: '프로필 효과', frame: '프레임', bundle: '번들', other: '기타' };
export const kkCat = (c) => CAT[c] || '기타';
export const markup = (cfg) => (Number.isInteger(cfg.kk?.markup) ? cfg.kk.markup : 500);
// 정가별 판매가 (운영자가 정한 시장가) — 표에 없는 정가 · 원가가 표 가격 이상이면 공급가 + 마진 (손해 방지)
// 장식 · 이름표 · 프로필 효과 · 프레임: 일반 / 리셀러 · 번들: 정가별 따로
export const PRICE_TABLE = { 7000: 2400, 9500: 3000, 10800: 3500, 12000: 4000, 12500: 4400, 13000: 4700, 13500: 5400, 15000: 6000 };
export const RESELLER_TABLE = { 7000: 2100, 9500: 2600, 10800: 3100, 12000: 3600, 12500: 4000, 13000: 4300, 13500: 5000, 15000: 5500 };
export const BUNDLE_TABLE = { 12500: 5000, 13500: 5600, 14500: 6300, 15000: 7000, 15500: 7300, 16000: 7800, 17000: 8400, 17500: 8700, 19000: 9500, 25000: 11500, 28500: 13200, 34900: 15800 };
export const priceTable = (cfg, cat, reseller) => (cat === 'bundle' ? cfg.kk?.bundleTable || BUNDLE_TABLE : reseller ? cfg.kk?.resellerTable || RESELLER_TABLE : cfg.kk?.table || PRICE_TABLE);
export function sellPrice(cfg, cost, regular, cat, reseller = false) {
  const t = priceTable(cfg, cat, reseller)[regular];
  return t && t > cost ? t : cost + markup(cfg);
}
// 리셀러 이용권이 살아 있는 사람 (선택장식 리셀러 판매가)
export async function isReseller(env, gid, uid) {
  if (!uid) return false;
  const r = await env.DB.prepare(`SELECT r.status, p.expires_at FROM resellers r LEFT JOIN reseller_pass p ON p.reseller_id = r.id
    WHERE r.guild_id = ? AND r.user_id = ?`).bind(gid, uid).first().catch(() => null);
  return !!r && r.status === 'active' && (!r.expires_at || r.expires_at > now());
}
export const kkPid = (cfg) => cfg.kk?.productId || null;
const SKU = /^\d{17,20}$/;

/* ───────────── API ───────────── */
export class KKError extends Error {
  constructor(status, data) {
    super(data?.err || `킹콩 API 오류 (${status})`);
    this.status = status; this.data = data || {};
  }
}

export async function kk(env, method, path, body, headers = {}) {
  if (!env.KK_API_KEY) throw new KKError(0, { err: '선택장식 API 키가 설정되지 않았어요' });
  const res = await fetch(BASE + path, {
    method,
    headers: { 'X-API-Key': env.KK_API_KEY, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new KKError(res.status, data);
  return data;
}

export async function kkSearch(env, q, limit = 25) {
  const p = new URLSearchParams({ limit: String(limit), sort: 'shop' });
  if (q) p.set('q', q.slice(0, 200));
  const r = await kk(env, 'GET', `/catalog?${p}`);
  return (r.items || []).filter((i) => i.price != null && SKU.test(i.sku));
}
export async function kkItem(env, sku) {
  if (!SKU.test(String(sku))) throw new KKError(400, { err: '상품 번호가 올바르지 않아요' });
  return (await kk(env, 'GET', `/catalog/${sku}`)).item;
}
export const kkBalance = (env) => kk(env, 'GET', '/balance');

/* ───────────── 웹 장식 상점: 전체 카탈로그 (10분 캐시) ───────────── */
export const DECO_CATS = ['deco', 'nameplate', 'profile', 'frame', 'bundle'];
// 미리보기: 장식 = 움직이는 이미지, 이름표 = 영상, 프로필 효과 = 정지 배경 + 효과 레이어
function previewOf(i) {
  const pv = i.preview || {};
  if (pv.decoration) return { kind: 'deco', anim: pv.decoration.animated || i.image, still: pv.decoration.still || i.image };
  if (pv.nameplate) return { kind: 'nameplate', video: pv.nameplate.video || null, still: pv.nameplate.image || i.image };
  if (pv.profile) return { kind: 'profile', still: pv.profile.still || i.image, layers: (pv.profile.effects || []).map((e) => e.image).filter(Boolean).slice(0, 4) };
  return { kind: i.category || 'other', still: i.image };
}
async function fetchCatalog(env) {
  const out = [];
  for (const cat of DECO_CATS) {
    for (let offset = 0; offset < 3000; offset += 500) {
      const r = await kk(env, 'GET', `/catalog?category=${cat}&sort=shop&limit=500&offset=${offset}`);
      for (const i of r.items || []) {
        if (i.price == null || !SKU.test(i.sku)) continue;
        out.push({ sku: i.sku, name: i.name, cat: i.category || cat, img: i.image || '', price: i.price, regular: i.regular_price || null, order: i.display_order ?? 0, pv: previewOf(i) });
      }
      if ((r.items || []).length < 500) break;
    }
  }
  return out;
}
export async function decoCatalog(env) {
  const hit = await env.DB.prepare("SELECT v, exp FROM kv WHERE k = 'kkcat:all'").first();
  if (hit && hit.exp > now()) return JSON.parse(hit.v);
  try {
    const list = await fetchCatalog(env);
    await env.DB.prepare("INSERT OR REPLACE INTO kv (k, v, exp) VALUES ('kkcat:all', ?, ?)").bind(JSON.stringify(list), now() + 600).run();
    return list;
  } catch (err) {
    if (hit) return JSON.parse(hit.v); // 공급처 오류면 지난 목록이라도
    throw err;
  }
}
// 검색 · 정렬 · 페이지 (판매가 = 공급가 + 마진)
export async function decoPage(env, cfg, { cat, q, sort, offset, limit, reseller = false }) {
  let list = await decoCatalog(env);
  const counts = Object.fromEntries(DECO_CATS.map((c) => [c, 0]));
  for (const i of list) counts[i.cat] = (counts[i.cat] || 0) + 1;
  if (cat && cat !== 'all') list = list.filter((i) => i.cat === cat);
  const kw = String(q || '').trim().toLowerCase();
  if (kw) list = list.filter((i) => i.name.toLowerCase().includes(kw) || i.sku === kw);
  const S = { price_asc: (a, b) => a.price - b.price, price_desc: (a, b) => b.price - a.price, name: (a, b) => a.name.localeCompare(b.name), shop: (a, b) => a.order - b.order };
  list = [...list].sort(S[sort] || S.shop);
  const total = list.length;
  const items = list.slice(offset, offset + limit).map((i) => { const p = sellPrice(cfg, i.price, i.regular, i.cat, reseller); return { ...i, price: p, regular: i.regular && i.regular > p ? i.regular : null }; });
  return { items, total, offset, limit, counts: { all: Object.values(counts).reduce((a, b) => a + b, 0), ...counts } };
}

// 예산 안에서 랜덤 장식 1개 (초대 보상 등)
export async function kkRandomDeco(env, maxCost) {
  const r = await kk(env, 'GET', '/catalog?category=deco&sort=price_asc&limit=500');
  const list = (r.items || []).filter((i) => i.price != null && i.price <= maxCost && SKU.test(i.sku));
  if (!list.length) return null;
  return list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length];
}

/* ───────────── 상품 자동 등록 (Discord 카테고리에 '선택장식') ───────────── */
export async function ensureKKProduct(env, gid) {
  if (!gid || !env.KK_API_KEY) return null;
  const cfg = await getConfig(env, gid);
  const cur = kkPid(cfg);
  if (cur && await env.DB.prepare('SELECT id FROM products WHERE id = ? AND guild_id = ?').bind(cur, gid).first()) return cur;
  const { results: cats } = await env.DB.prepare('SELECT id, name FROM categories WHERE guild_id = ? ORDER BY id').bind(gid).all();
  let cat = cats.find((c) => /discord|디스코드/i.test(c.name));
  if (!cat) {
    cat = await env.DB.prepare('INSERT INTO categories (guild_id, name, emoji, description, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .bind(gid, 'Discord', null, 'Discord 장식 · 이름표 · 프로필 효과', now()).first();
  }
  const p = await env.DB.prepare('INSERT INTO products (guild_id, category_id, name, price, description, image, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(gid, cat.id, KK_NAME, 0, '원하는 Discord 장식 · 이름표 · 프로필 효과를 검색해서 바로 구매해요. 결제 즉시 선물 링크를 DM으로 보내드려요.', null, now()).first();
  await setConfig(env, gid, (cf) => { cf.kk = { ...(cf.kk || {}), productId: p.id }; });
  return p.id;
}

/* ───────────── 결제 · 주문 ───────────── */
const pendKey = (oid) => `kkp:${oid}`;
const savePending = (env, oid, rec) =>
  env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, NULL) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(pendKey(oid), JSON.stringify(rec)).run();

function friendly(err) {
  if (!(err instanceof KKError)) return '공급처와 연결하지 못했어요. 잠시 후 다시 시도해주세요';
  if (err.status === 402) return '지금은 이 장식을 준비할 수 없어요. 관리자에게 문의해주세요';
  if (err.status === 409) return '가격이 방금 바뀌었어요. 다시 확인해주세요';
  if (err.status === 404) return '판매가 끝난 상품이에요';
  if (err.status === 0) return err.message;
  return err.data?.err || '주문을 처리하지 못했어요';
}

// 가격 확인 (공급가 + 마진)
export async function kkQuote(env, cfg, sku, reseller = false) {
  const item = await kkItem(env, sku);
  if (!item || !item.purchasable || item.price == null) throw new KKError(404, { err: '지금은 구매할 수 없는 상품이에요' });
  const q = await kk(env, 'POST', '/quote', { links: String(sku) });
  if (q.errors?.length || !(q.total > 0)) throw new KKError(400, { err: q.errors?.[0]?.err || q.errors?.[0] || '가격을 확인할 수 없어요' });
  return { item, cost: q.total, price: sellPrice(cfg, q.total, item.regular_price, item.category, reseller), reseller };
}

// 결제: 잔액 차감 → 주문 생성 → 킹콩 주문 (실패 시 즉시 환불)
export async function kkPurchase(env, gid, user, sku, shown, source, itoken) {
  const { withPayLock } = await import('./store.js');
  return withPayLock(env, gid, user.id, () => kkPurchaseNow(env, gid, user, sku, shown, source, itoken));
}
export async function kkPurchaseNow(env, gid, user, sku, shown, source, itoken) {
  const cfg = await getConfig(env, gid);
  const pid = kkPid(cfg);
  if (!pid) return { error: '선택장식이 준비되지 않았어요' };
  if ((cfg.hiddenProducts || []).includes(pid)) return { error: '판매가 중지된 제품이에요' };
  let q;
  try { q = await kkQuote(env, cfg, sku, await isReseller(env, gid, user.id)); } catch (err) { return { error: friendly(err) }; }
  if (shown && q.price !== shown) return { changed: true, price: q.price, item: q.item };

  await ensureUser(env, gid, user.id).run();
  const before = await getUser(env, gid, user.id);
  const paid = await env.DB.prepare('UPDATE users SET balance = balance - ?, total_spent = total_spent + ? WHERE guild_id = ? AND user_id = ? AND balance >= ?')
    .bind(q.price, q.price, gid, user.id, q.price).run();
  if (paid.meta.changes !== 1) return { error: `잔액이 ${won(q.price - before.balance)} 부족해요`, lack: q.price - before.balance };
  const name = `${KK_NAME} · ${q.item.name}`.slice(0, 100);
  const order = await env.DB.prepare('INSERT INTO orders (guild_id, user_id, product_id, product_name, qty, total, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(gid, user.id, pid, name, 1, q.price, now()).first();
  const undo = () => env.DB.batch([
    env.DB.prepare('UPDATE users SET balance = balance + ?, total_spent = total_spent - ? WHERE guild_id = ? AND user_id = ?').bind(q.price, q.price, gid, user.id),
    env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(order.id),
  ]);

  const rec = {
    gid, oid: order.id, uid: user.id, uname: user.global_name || user.username || '', avatar: user.avatar || null,
    sku: String(sku), name: q.item.name, cat: q.item.category, image: q.item.image || '',
    cost: q.cost, price: q.price, idem: `aplus-${gid}-${order.id}`, kid: null, source, at: now(), itoken: itoken || null,
    spentBefore: before.total_spent, spentAfter: before.total_spent + q.price,
  };
  try {
    const r = await kk(env, 'POST', '/order', { links: rec.sku, expected_total: q.cost }, { 'Idempotency-Key': rec.idem });
    rec.kid = r.order_id || r.id;
  } catch (err) {
    // 명확히 거절된 주문만 즉시 환불 · 응답이 끊긴 경우는 같은 요청 번호로 크론에서 재확인
    if (err instanceof KKError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
      await undo();
      if (err.status === 402) {
        adminLog(env, cfg, null, '선택장식 공급처 잔액 부족', `${esc(q.item.name)} · 공급가 ${won(q.cost)}\n-# 킹콩 API 잔액을 충전해주세요`).catch(() => {});
      }
      return { error: friendly(err) };
    }
  }
  await savePending(env, order.id, rec);
  const guild = await rest(env, 'GET', `/guilds/${gid}`).catch(() => null);
  const upTier = await onSpentChanged(env, cfg, gid, user.id, rec.spentBefore, rec.spentAfter, guild?.name).catch(() => null);
  const u = await getUser(env, gid, user.id);
  return { rec, balance: u.balance, upTier };
}

// 무료 지급 (잔액 차감 없음): 킹콩 주문 → 지급되면 DM · 로그 (kind: 'gift')
export async function kkGift(env, gid, user, { item, title, idem, logChannel, rewardId }) {
  const cfg = await getConfig(env, gid);
  const q = await kk(env, 'POST', '/quote', { links: item.sku });
  if (q.errors?.length || !(q.total > 0)) throw new KKError(400, { err: '가격을 확인할 수 없어요' });
  const order = await env.DB.prepare('INSERT INTO orders (guild_id, user_id, product_id, product_name, qty, total, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(gid, user.id, kkPid(cfg), `${title} · ${item.name}`.slice(0, 100), 1, 0, now()).first();
  const rec = {
    kind: 'gift', gid, oid: order.id, uid: user.id, uname: user.global_name || user.username || '', avatar: user.avatar || null,
    sku: item.sku, name: item.name, cat: item.category, image: item.image || '', cost: q.total, price: 0, idem, kid: null,
    title, logChannel: logChannel || null, rewardId: rewardId || null, at: now(),
  };
  try {
    const r = await kk(env, 'POST', '/order', { links: rec.sku, expected_total: q.total }, { 'Idempotency-Key': idem });
    rec.kid = r.order_id || r.id;
  } catch (err) {
    if (err instanceof KKError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
      await env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(order.id).run();
      throw err;
    }
  }
  await savePending(env, order.id, rec);
  return rec;
}

// 주문 상태 확인 → 완료 시 선물 링크 저장 · DM · 구매 로그, 실패 시 환불
export async function kkSettle(env, rec) {
  if (!rec.kid) { // 주문 응답을 못 받은 경우: 같은 요청 번호로 재요청 (중복 결제 없음)
    try {
      const r = await kk(env, 'POST', '/order', { links: rec.sku, expected_total: rec.cost }, { 'Idempotency-Key': rec.idem });
      rec.kid = r.order_id || r.id;
      await savePending(env, rec.oid, rec);
    } catch (err) {
      if (err instanceof KKError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) return finish(env, rec, null, friendly(err));
      return { status: 'pending' };
    }
  }
  let o;
  try { o = await kk(env, 'GET', `/order/${encodeURIComponent(rec.kid)}`); } catch { return { status: 'pending' }; }
  const codes = (o.codes || []).filter(Boolean);
  if (codes.length && ['delivered', 'partial'].includes(o.status)) return finish(env, rec, codes);
  if (o.status === 'failed' || (o.status === 'partial' && !codes.length)) return finish(env, rec, null, '공급처에서 지급에 실패했어요');
  return { status: 'pending' };
}

async function finish(env, rec, codes, why) {
  // 한 번만 처리 (크론 · 즉시 확인이 겹쳐도 안전)
  const claim = await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(pendKey(rec.oid)).run();
  if (claim.meta.changes !== 1) return { status: 'done-elsewhere' };
  const cfg = await getConfig(env, rec.gid);
  const user = { id: rec.uid, avatar: rec.avatar, global_name: rec.uname };
  if (rec.kind === 'gift') return finishGift(env, cfg, rec, codes, why);
  try {
    if (codes) {
      await env.DB.batch(codes.map((c) => env.DB.prepare('INSERT INTO stock (product_id, content, order_id) VALUES (?, ?, ?)').bind(kkPid(cfg) || 0, c, rec.oid)));
      await recordOrderCost(env, rec.gid, rec.oid, rec.cost || 0).catch((err) => console.log('cost', err.message));
      const u = await getUser(env, rec.gid, rec.uid);
      let dmOk = true;
      try { await sendDM(env, rec.uid, msg(deliveryView(env, rec, codes, u.balance))); } catch (err) { dmOk = false; console.log('kk dm', rec.uid, err.status, err.message); }
      // 구매한 메시지(본인에게만 보임)에도 바로 보여주기 — DM이 막혀 있어도 받을 수 있게 (토큰 유효 15분)
      if (rec.itoken && now() - rec.at < 14 * 60) {
        await rest(env, 'PATCH', `/webhooks/${env.DISCORD_APPLICATION_ID}/${rec.itoken}/messages/@original`, msg(container('mint',
          rec.image ? section(head('check', '구매 완료', esc(rec.name)), thumb(rec.image)) : text(head('check', '구매 완료', esc(rec.name))),
          sep(),
          text('**선물 링크**\n```\n' + codes.join('\n') + '\n```'),
          text(`-# ${dmOk ? 'DM으로도 보냈어요' : 'DM이 막혀 있어 여기서 보여드려요'} · 주문 #${rec.oid} · 자판기 → 정보 → 구매 내역에서 다시 볼 수 있어요`),
        )), { auth: false }).catch((err) => console.log('kk edit original', err.message));
      }
      const { purchaseLog } = await import('./logimg.js');
      await purchaseLog(env, cfg, { user, product: `${KK_NAME} · ${rec.name}`, qty: 1, total: rec.price, source: rec.source || '디스코드', oid: rec.oid, tail: dmOk ? '' : ' · DM 실패' }, container('mint',
        section(`${head('cart', '구매 완료')}\n<@${rec.uid}>`, thumb(avatarUrl(user))),
        sep(),
        rec.image ? section(rows([['제품', `${KK_NAME} · ${esc(rec.name)}`], ['종류', kkCat(rec.cat)], ['금액', won(rec.price)]]), thumb(rec.image))
          : text(rows([['제품', `${KK_NAME} · ${esc(rec.name)}`], ['종류', kkCat(rec.cat)], ['금액', won(rec.price)]])),
        sep(),
        text(`-# 구매 로그 · ${rec.source || '디스코드'} · 주문 #${rec.oid} · ${ts(now())}${dmOk ? '' : ' · DM 실패'}`),
      ));
      return { status: 'delivered', codes, dmOk };
    }
    // 실패: 결제 금액 환불
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET balance = balance + ?, total_spent = MAX(0, total_spent - ?) WHERE guild_id = ? AND user_id = ?').bind(rec.price, rec.price, rec.gid, rec.uid),
      env.DB.prepare('INSERT OR IGNORE INTO refunds (order_id, guild_id, amount, restocked, created_by, created_at) VALUES (?, ?, ?, 0, ?, ?)').bind(rec.oid, rec.gid, rec.price, 'system', now()),
    ]);
    await sendDM(env, rec.uid, msg(container('red',
      text(head('cross', '선택장식 지급 실패', '결제 금액을 잔액으로 돌려드렸어요')),
      sep(),
      text(rows([['제품', esc(rec.name)], ['환불', won(rec.price)]])),
      text(`-# 주문 #${rec.oid} · ${esc(why || '')}`),
    ))).catch(() => {});
    await adminLog(env, cfg, null, '선택장식 지급 실패 · 자동 환불', `<@${rec.uid}> ${esc(rec.name)} · ${won(rec.price)}\n-# 주문 #${rec.oid} · ${esc(why || '')}`).catch(() => {});
    return { status: 'failed', error: why };
  } catch (err) {
    await savePending(env, rec.oid, rec); // 처리 중 오류 → 다음 크론에서 다시
    throw err;
  }
}

async function finishGift(env, cfg, rec, codes, why) {
  const user = { id: rec.uid, avatar: rec.avatar, global_name: rec.uname };
  try {
    if (codes) {
      await env.DB.batch([
        ...codes.map((c) => env.DB.prepare('INSERT INTO stock (product_id, content, order_id) VALUES (?, ?, ?)').bind(kkPid(cfg) || 0, c, rec.oid)),
        ...(rec.rewardId ? [env.DB.prepare("UPDATE invite_rewards SET status = 'delivered', order_id = ?, item = ? WHERE id = ?").bind(rec.oid, rec.name, rec.rewardId)] : []),
      ]);
      await recordOrderCost(env, rec.gid, rec.oid, rec.cost || 0).catch((err) => console.log('cost', err.message));
      let dmOk = true;
      try {
        await sendDM(env, rec.uid, msg(container('mint',
          gallery(img(env, 'done')),
          rec.image ? section(`${head('gift', rec.title, kkCat(rec.cat))}\n**${esc(rec.name)}**`, thumb(rec.image)) : text(`${head('gift', rec.title, kkCat(rec.cat))}\n**${esc(rec.name)}**`),
          sep(),
          text('**선물 링크**\n```\n' + codes.join('\n') + '\n```'),
          text('-# 링크를 열고 **수락**하면 내 프로필에 바로 적용돼요'),
          sep(),
          text(`-# 주문 #${rec.oid} · ${ts(now())}`),
        )));
      } catch { dmOk = false; }
      if (rec.logChannel) {
        await send(env, rec.logChannel, msg(container('mint',
          section(`${head('gift', `${rec.title} 지급`)}\n<@${rec.uid}>`, thumb(rec.image || avatarUrl(user))),
          sep(),
          text(rows([['장식', esc(rec.name)], ['종류', kkCat(rec.cat)]])),
          text(`-# 주문 #${rec.oid} · ${ts(now())}${dmOk ? '' : ' · DM 실패 (구매 내역에서 확인 가능)'}`),
        ), { parse: [] })).catch(() => {});
      }
      return { status: 'delivered', codes, dmOk };
    }
    await env.DB.batch([
      env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(rec.oid),
      ...(rec.rewardId ? [env.DB.prepare('DELETE FROM invite_rewards WHERE id = ?').bind(rec.rewardId)] : []),
    ]);
    await adminLog(env, cfg, null, `${rec.title} 지급 실패`, `<@${rec.uid}> ${esc(rec.name)}\n-# ${esc(why || '')} · 다시 지급을 시도해요`).catch(() => {});
    return { status: 'failed', error: why };
  } catch (err) {
    await savePending(env, rec.oid, rec);
    throw err;
  }
}

function deliveryView(env, rec, codes, balance) {
  const title = head('gift', '구매 완료', `${KK_NAME} · ${kkCat(rec.cat)}`);
  return container('mint',
    gallery(img(env, 'done')),
    rec.image ? section(`${title}\n**${esc(rec.name)}**`, thumb(rec.image)) : text(`${title}\n**${esc(rec.name)}**`),
    sep(),
    text('**선물 링크**\n```\n' + codes.join('\n').replace(/```/g, "'''") + '\n```'),
    text('-# 링크를 열고 **수락**하면 내 프로필에 바로 적용돼요'),
    sep(),
    text(`-# 주문 #${rec.oid} · ${won(rec.price)} · 잔액 ${won(balance)} · ${ts(now())}`),
    row(btn(`rv:w:${rec.gid}:${rec.oid}`, '후기 작성', 'star')),
  );
}

// 결제 직후 잠깐 기다리며 확인 (대부분 수 초 안에 지급)
export async function kkWait(env, rec, ms = 20000) {
  const total = env.KK_WAIT_MS != null ? Number(env.KK_WAIT_MS) : ms;
  const gap = Math.min(2000, Math.max(5, total / 3));
  const end = Date.now() + total;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, gap));
    const r = await kkSettle(env, rec).catch(() => ({ status: 'pending' }));
    if (r.status !== 'pending') return r;
  }
  return { status: 'pending' };
}

// 크론: 대기 중인 주문 확인
export async function cronKK(env) {
  const { results } = await env.DB.prepare("SELECT v FROM kv WHERE k LIKE 'kkp:%' LIMIT 20").all();
  for (const { v } of results) {
    const rec = JSON.parse(v);
    await kkSettle(env, rec).catch((err) => console.log('kk settle', rec.oid, err.message));
  }
}
export const kkPendingOf = async (env, oid) => JSON.parse((await kvGet(env, pendKey(oid))) || 'null');

/* ───────────── 디스코드 화면 ───────────── */
const itemLine = (cfg, i, rs) => `> **${esc(i.name)}** ${won(sellPrice(cfg, i.price, i.regular_price, i.category, rs))} · ${kkCat(i.category)}`;

export async function kkHome(c, catId, note) {
  return c.defer(async () => {
    const cfg = await getConfig(c.env, c.gid);
    let items = [];
    let errMsg = null;
    try { items = (await kkSearch(c.env, '', 10)); } catch (err) { errMsg = friendly(err); }
    return resultsView(c, cfg, null, items, errMsg, catId, note);
  });
}

async function resultsView(c, cfg, q, items, errMsg, catId, note) {
  const u = await getUser(c.env, c.gid, c.uid);
  const rs = await isReseller(c.env, c.gid, c.uid);
  return msg(container('mint',
    text(head('gift', KK_NAME, q ? `"${esc(q)}" 검색 결과 ${items.length}개` : '원하는 장식을 검색하거나 아래에서 골라주세요')),
    sep(),
    text(rows([['내 잔액', won(u.balance)]])),
    note ? text(`-# ${note}`) : null,
    errMsg ? text(`-# ${esc(errMsg)}`) : items.length
      ? text((q ? '' : '**지금 상점**\n') + items.slice(0, 10).map((i) => itemLine(cfg, i, rs)).join('\n'))
      : text('-# 검색 결과가 없어요. 영문 이름으로도 검색해보세요'),
    items.length ? row(select(`kk:pick:${catId || 0}`, '장식 선택', items.slice(0, 25).map((i) => ({
      label: i.name.slice(0, 100), value: i.sku, emoji: 'gift', description: `${won(sellPrice(cfg, i.price, i.regular_price, i.category, rs))} · ${kkCat(i.category)}`,
    })))) : null,
    sep(),
    row(btn(`kk:s:${catId || 0}`, '장식 검색', 'list'), btn(catId ? `buy:cat:${catId}` : 'buy:home', '뒤로', 'back')),
  ));
}

function searchModal(catId) {
  return modal(`kk:sm:${catId || 0}`, '장식 검색',
    input('q', '장식 이름', { max: 100, placeholder: '예) Snow, 고양이, Valorant', description: '이름 일부만 입력해도 돼요' }));
}

async function itemView(c, catId, sku, note) {
  return c.defer(async () => {
    const cfg = await getConfig(c.env, c.gid);
    let item;
    try { item = await kkItem(c.env, sku); } catch (err) { return msg(fail(friendly(err))); }
    if (!item?.purchasable || item.price == null) return msg(fail('지금은 구매할 수 없는 상품이에요'));
    const price = sellPrice(cfg, item.price, item.regular_price, item.category, await isReseller(c.env, c.gid, c.uid));
    const u = await getUser(c.env, c.gid, c.uid);
    const lack = price > u.balance;
    const title = `${head('gift', esc(item.name), `${KK_NAME} · ${kkCat(item.category)}`)}`;
    return msg(container('mint',
      item.image ? section(title, thumb(item.image)) : text(title),
      item.description ? text(esc(item.description).slice(0, 600)) : null,
      sep(),
      text(rows([['가격', won(price)], ['내 잔액', won(u.balance)], ['결제 후 잔액', lack ? `${won(price - u.balance)} 부족` : won(u.balance - price)]])),
      text(`-# 결제하면 선물 링크를 DM으로 보내드려요${note ? ` · ${note}` : ''}`),
      sep(),
      row(
        lack ? btn('vm:charge', '충전하기', 'coin') : btn(`kk:pay:${catId}:${item.sku}:${price}`, '결제하기', 'check', { style: 3 }),
        btn(`kk:s:${catId}`, '다시 검색', 'list'),
        btn(`kk:home:${catId}`, '뒤로', 'back'),
      ),
    ));
  });
}

function pay(c, catId, sku, shown) {
  return c.defer(async () => {
    const res = await kkPurchase(c.env, c.gid, c.user, sku, shown, '디스코드', c.i.token);
    if (res.busy) return msg(busyView()); // 먼저 누른 주문이 처리 중 → 그 주문이 끝나면 결과로 덮어써져요
    if (res.changed) {
      return msg(container('butter',
        text(head('bell', '가격이 바뀌었어요', esc(res.item.name))),
        text(rows([['현재 가격', won(res.price)]])),
        row(btn(`kk:pay:${catId}:${sku}:${res.price}`, '이 가격으로 결제', 'check', { style: 3 }), btn(`kk:home:${catId}`, '취소', 'back')),
      ));
    }
    if (res.error) {
      return msg(container('red',
        text(head('cross', '구매 실패', esc(res.error))),
        row(res.lack ? btn('vm:charge', '충전하기', 'coin') : null, btn(`kk:home:${catId}`, '돌아가기', 'back')),
      ));
    }
    const r = await kkWait(c.env, res.rec);
    const rec = res.rec;
    const base = [['제품', esc(rec.name)], ['결제 금액', won(rec.price)], ['남은 잔액', won(res.balance)]];
    const tier = res.upTier ? text(`-# ${esc(res.upTier.name)} 등급이 됐어요 · 앞으로 ${res.upTier.discount}% 할인`) : null;
    if (r.status === 'delivered') {
      return msg(container('mint',
        rec.image ? section(head('check', '구매 완료', r.dmOk ? 'DM으로 선물 링크를 보냈어요' : 'DM이 막혀 있어 여기서 보여드려요'), thumb(rec.image))
          : text(head('check', '구매 완료', r.dmOk ? 'DM으로 선물 링크를 보냈어요' : 'DM이 막혀 있어 여기서 보여드려요')),
        sep(),
        text(rows(base)),
        r.dmOk ? null : text('```\n' + r.codes.join('\n') + '\n```'),
        tier,
      ));
    }
    if (r.status === 'failed') {
      return msg(container('red', text(head('cross', '지급 실패', '결제 금액을 잔액으로 돌려드렸어요')), text(rows([['제품', esc(rec.name)], ['환불', won(rec.price)]]))));
    }
    return msg(container('mint',
      text(head('clock', '결제 완료 · 준비 중', '선물 링크가 준비되면 DM으로 바로 보내드려요')),
      sep(),
      text(rows(base)),
      text(`-# 주문 #${rec.oid} · 보통 몇 분 안에 도착해요. 지급에 실패하면 자동으로 환불돼요`),
      tier,
    ));
  }, { pending: ordering() });
}

// 라우터 (kk:*)
export async function handleKK(c) {
  const [, act, a1, a2, a3] = c.args;
  const catId = parseInt(a1, 10) || 0;
  if (act === 'home') return kkHome(c, catId);
  if (act === 's') return searchModal(catId);
  if (act === 'sm') {
    const q = String(c.fields.q || '').trim();
    return c.defer(async () => {
      const cfg = await getConfig(c.env, c.gid);
      try { return resultsView(c, cfg, q, await kkSearch(c.env, q), null, catId); } catch (err) { return resultsView(c, cfg, q, [], friendly(err), catId); }
    });
  }
  if (act === 'pick') return itemView(c, catId, c.values?.[0]);
  if (act === 'pay') return pay(c, catId, a2, parseInt(a3, 10) || 0);
  return null;
}

/* ───────────── 관리자: 선택장식 설정 ───────────── */
export async function kkAdmin(c, asModal) {
  const cfg = await getConfig(c.env, c.gid);
  if (asModal) {
    return modal('vs:kkm', '선택장식 설정', input('markup', '마진 (공급가에 더할 금액, 원)', { value: markup(cfg), max: 7 }));
  }
  let bal = null;
  try { bal = (await kkBalance(c.env)).balance; } catch { /* 키 없음 · 연결 오류 */ }
  const pending = (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM kv WHERE k LIKE 'kkp:%'").first())?.n || 0;
  return update(container('sky',
    text(head('gift', '선택장식', '킹콩 API 연동 · 검색 구매')),
    sep(),
    text(rows([
      ['연동', c.env.KK_API_KEY ? '연결됨' : '**API 키 없음**'],
      ['공급처 잔액', bal == null ? '확인 불가' : won(bal)],
      ['판매가', `정가별 고정가 (정가 7,000원 → ${won(priceTable(cfg)[7000] || 0)} 등) · 표에 없으면 공급가 + ${won(markup(cfg))}`],
      ['지급 대기', `${pending}건`],
      ['제품', kkPid(cfg) ? `#${kkPid(cfg)}` : '미등록'],
    ])),
    bal === 0 ? text('-# 공급처 잔액이 0원이라 지금은 주문이 거절되고 자동 환불돼요') : null,
    sep(),
    row(btn('vs:kkset', '마진 변경', 'edit'), btn('vs:home', '뒤로', 'back')),
  ));
}
export async function kkAdminSave(c) {
  const n = parseInt(String(c.fields.markup || '').replace(/[,\s원]/g, ''), 10);
  if (!(n >= 0 && n <= 1000000)) return update(fail('마진은 0원 이상 숫자로 입력해주세요'));
  const cfg = await setConfig(c.env, c.gid, (cf) => { cf.kk = { ...(cf.kk || {}), markup: n }; });
  await adminLog(c.env, cfg, c.uid, '선택장식 마진 변경', `공급가 + ${won(n)}`);
  return kkAdmin(c);
}
