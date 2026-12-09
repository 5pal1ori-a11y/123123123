// 랜덤장식 자동 입고: /입고패널 → 수량 입력 → 킹콩 API에서 정가 7,000원 · 공급가 2,600원 장식을 랜덤으로 구매
// → 받은 선물 링크를 '랜덤장식' 제품 재고로 등록
import { text, container, row, btn, input, modal, reply, msg, fail, won, ts, now, esc, head, rows } from './ui.js';
import { getConfig, setConfig, adminLog } from './store.js';
import { sendDM } from './discord.js';
import { kk, KKError } from './kk.js';
import { restockLog } from './vending.js';
import { markRestock } from './perks.js';
import { refreshPanels } from './live.js';
import { recordOrderCost, recordStockCosts } from './profit.js';

// cost = 개당 최대 공급가 · auto = 공급가에 맞춰 판매가 · 최대 공급가 자동 조정 · margin = 판매가 마진 · alertAt = 공급처 잔액 알림 기준
const RDEF = { productId: null, regular: 7000, cost: 2600, auto: false, margin: 900, alertAt: 10000 };
export const restockCfg = (cfg) => ({ ...RDEF, ...(cfg.restock || {}) });
const pendKey = (id) => `rsk:${id}`;

// 랜덤번들: 주문이 들어오면 킹콩 번들 중 공급가 cost 이하 · 지금 제일 싼 번들을 랜덤으로 사서 바로 전달
export const BUNDLE_NAME = '랜덤번들';
const BDEF = { productId: null, cost: 3900, price: 4500 };
export const bundleCfg = (cfg) => ({ ...BDEF, ...(cfg.bundle || {}) });
const kindOf = (cfg, pid) => (pid && pid === bundleCfg(cfg).productId ? 'bundle' : pid && pid === nitroCfg(cfg).productId ? 'nitro' : 'deco');
const LABEL = { deco: '랜덤장식', bundle: '랜덤번들', nitro: '니트로' };

// 니트로: 킹콩 니트로 API (/nitro/catalog · /nitro/order) — 결제하면 바로 사서 선물 링크 전달 · 고정가 (할인 없음)
// maxCost: 킹콩 원가가 이보다 비싸지면 팔지 않아요 (손해 방지)
export const NITRO_NAME = '니트로';
const NDEF = { productId: null, price: 7000, maxCost: 6900, kind: 'nitro' };
export const nitroCfg = (cfg) => ({ ...NDEF, ...(cfg.nitro || {}) });
// 킹콩 니트로 가격 · 재고 (1분 캐시)
export async function nitroInfo(env, fresh = false) {
  const hit = !fresh && await env.DB.prepare("SELECT v, exp FROM kv WHERE k = 'nitro:cat'").first();
  if (hit && hit.exp > now()) return JSON.parse(hit.v);
  const r = await kk(env, 'GET', '/nitro/catalog');
  const it = (r.items || []).find((i) => i.kind === 'nitro');
  const v = it ? { price: it.price, stock: Math.max(0, it.stock || 0), max: r.max_per_order || 30 } : { price: null, stock: 0, max: 0 };
  await env.DB.prepare("INSERT OR REPLACE INTO kv (k, v, exp) VALUES ('nitro:cat', ?, ?)").bind(JSON.stringify(v), now() + 60).run();
  return v;
}
// 응답 어디에 있든 선물 링크만 골라내기
const giftLinks = (o) => [...new Set((JSON.stringify(o).match(/https?:\/\/(?:discord\.gift|(?:www\.)?discord\.com\/gifts)\/[A-Za-z0-9]+/g) || []))];

export async function ensureNitroProduct(env, gid) {
  if (!gid || !env.KK_API_KEY) return null;
  const cfg = await getConfig(env, gid);
  const cur = nitroCfg(cfg).productId;
  if (cur && await env.DB.prepare('SELECT id FROM products WHERE id = ? AND guild_id = ?').bind(cur, gid).first()) return cur;
  let p = await env.DB.prepare('SELECT id FROM products WHERE guild_id = ? AND name = ? ORDER BY id LIMIT 1').bind(gid, NITRO_NAME).first();
  if (!p) {
    const { results: cats } = await env.DB.prepare('SELECT id, name FROM categories WHERE guild_id = ? ORDER BY id').bind(gid).all();
    let cat = cats.find((c) => /니트로|nitro/i.test(c.name)) || cats.find((c) => /discord|디스코드/i.test(c.name));
    if (!cat) cat = await env.DB.prepare('INSERT INTO categories (guild_id, name, emoji, description, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id').bind(gid, 'Discord', null, 'Discord 장식 · 니트로', now()).first();
    p = await env.DB.prepare('INSERT INTO products (guild_id, category_id, name, price, description, image, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(gid, cat.id, NITRO_NAME, nitroCfg(cfg).price, 'Discord 니트로 1개월 선물 링크. 결제하면 바로 새 링크를 만들어 보내드려요.', null, now()).first();
  }
  await setConfig(env, gid, (cf) => { cf.nitro = { ...nitroCfg(cf), productId: p.id }; });
  return p.id;
}
async function bundleCandidates(env, bc) {
  const r = await kk(env, 'GET', '/catalog?category=bundle&sort=shop&limit=500');
  const list = (r.items || []).filter((i) => i.category === 'bundle' && i.price != null && i.price <= bc.cost && /^\d{17,20}$/.test(i.sku));
  if (!list.length) return [];
  const min = Math.min(...list.map((i) => i.price));
  return list.filter((i) => i.price === min);
}

// Discord 카테고리에 '랜덤번들' 제품 자동 등록 (처음 한 번 · 판매가 4,500원)
export async function ensureBundleProduct(env, gid) {
  if (!gid || !env.KK_API_KEY) return null;
  const cfg = await getConfig(env, gid);
  const cur = bundleCfg(cfg).productId;
  if (cur && await env.DB.prepare('SELECT id FROM products WHERE id = ? AND guild_id = ?').bind(cur, gid).first()) return cur;
  let p = await env.DB.prepare('SELECT id FROM products WHERE guild_id = ? AND name = ? ORDER BY id LIMIT 1').bind(gid, BUNDLE_NAME).first();
  if (!p) {
    const { results: cats } = await env.DB.prepare('SELECT id, name FROM categories WHERE guild_id = ? ORDER BY id').bind(gid).all();
    let cat = cats.find((c) => /discord|디스코드/i.test(c.name));
    if (!cat) {
      cat = await env.DB.prepare('INSERT INTO categories (guild_id, name, emoji, description, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
        .bind(gid, 'Discord', null, 'Discord 장식 · 이름표 · 프로필 효과', now()).first();
    }
    p = await env.DB.prepare('INSERT INTO products (guild_id, category_id, name, price, description, image, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(gid, cat.id, BUNDLE_NAME, bundleCfg(cfg).price, 'Discord 번들(장식 + 프로필 효과 등) 중 하나를 랜덤으로 드려요. 결제 즉시 선물 링크를 보내드려요.', null, now()).first();
  }
  await setConfig(env, gid, (cf) => { cf.bundle = { ...bundleCfg(cf), productId: p.id }; });
  return p.id;
}

// 입고할 제품: 설정된 제품 → 없으면 이름에 '랜덤장식'이 들어간 제품
export async function targetProduct(env, gid, cfg) {
  const rc = restockCfg(cfg);
  let p = rc.productId && await env.DB.prepare('SELECT id, name, price FROM products WHERE id = ? AND guild_id = ?').bind(rc.productId, gid).first();
  if (!p) p = await env.DB.prepare("SELECT id, name, price FROM products WHERE guild_id = ? AND name LIKE '%랜덤장식%' ORDER BY id LIMIT 1").bind(gid).first();
  if (p && p.id !== rc.productId) await setConfig(env, gid, (cf) => { cf.restock = { ...restockCfg(cf), productId: p.id }; });
  return p || null;
}
const stockOf = async (env, pid) => (await env.DB.prepare('SELECT COUNT(*) AS n FROM stock WHERE product_id = ? AND order_id IS NULL').bind(pid).first()).n;
const pendingCount = async (env, gid) => {
  const { results } = await env.DB.prepare("SELECT v FROM kv WHERE k LIKE 'rsk:%'").all();
  return results.map((r) => JSON.parse(r.v)).filter((x) => x.gid === gid).reduce((a, x) => a + x.qty, 0);
};

// 조건에 맞는 장식 (정가 7,000원 · 내 가격 2,600원 · 구매 가능)
async function regularDecos(env, rc) {
  const r = await kk(env, 'GET', '/catalog?category=deco&sort=shop&limit=500');
  return (r.items || []).filter((i) => (!i.category || i.category === 'deco') && i.regular_price === rc.regular && i.price != null && /^\d{17,20}$/.test(i.sku));
}
export async function candidates(env, rc) {
  const list = await regularDecos(env, rc);
  if (rc.auto && list.length) { // 가격 맞춤: 지금 가장 싼 공급가 장식으로
    const min = Math.min(...list.map((i) => i.price));
    return list.filter((i) => i.price === min);
  }
  return list.filter((i) => i.price <= rc.cost);
}
// 지금 정가 장식의 최저 공급가 (패널 표시용)
const nowPrice = async (env, rc) => {
  const l = await regularDecos(env, rc).catch(() => []);
  return l.length ? Math.min(...l.map((i) => i.price)) : null;
};

// 수량만큼 랜덤으로 고르기 (최대 20종류 · 겹치면 수량으로 묶기)
export function pickRandom(list, qty) {
  const pool = [...list];
  for (let i = pool.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const kinds = pool.slice(0, Math.min(20, pool.length));
  const count = new Map();
  for (let n = 0; n < qty; n++) {
    const it = kinds[crypto.getRandomValues(new Uint32Array(1))[0] % kinds.length];
    count.set(it.sku, (count.get(it.sku) || 0) + 1);
  }
  return [...count].map(([sku, quantity]) => ({ sku, quantity, name: kinds.find((k) => k.sku === sku).name }));
}

function friendly(err) {
  if (!(err instanceof KKError)) return '공급처와 연결하지 못했어요';
  if (err.status === 402) return `공급처 잔액이 부족해요${err.data?.needed ? ` (${won(err.data.needed)} 더 필요)` : ''}`;
  if (err.status === 0) return err.message;
  return err.data?.err || `공급처 오류 (${err.status})`;
}

// 입고 주문
export async function startRestock(env, gid, uid, qty, order) {
  const cfg = await getConfig(env, gid);
  const rc = restockCfg(cfg);
  const kind = order?.kind || 'deco';
  if (kind === 'nitro') return startNitro(env, gid, uid, qty, order, cfg);
  const p = kind === 'bundle' ? { id: order.pid } : await targetProduct(env, gid, cfg);
  if (!p) return { error: "자판기에 '랜덤장식' 제품이 없어요. 상품설정에서 먼저 만들어주세요" };
  let list;
  try { list = kind === 'bundle' ? await bundleCandidates(env, bundleCfg(cfg)) : await candidates(env, rc); } catch (err) { return { error: friendly(err) }; }
  if (!list.length && kind === 'bundle') return { error: `지금 공급가 ${won(bundleCfg(cfg).cost)} 이하 번들이 없어요` };
  if (!list.length) {
    const cur = await nowPrice(env, rc);
    return { error: cur ? `정가 ${won(rc.regular)} 장식의 지금 공급가가 ${won(cur)}라서 최대 공급가 ${won(rc.cost)} 조건에 맞는 장식이 없어요. 패널에서 최대 공급가를 바꿔주세요` : `지금 정가 ${won(rc.regular)} 장식이 없어요` };
  }
  const items = pickRandom(list, qty).map(({ sku, quantity }) => ({ sku, quantity }));
  let q;
  try { q = await kk(env, 'POST', '/quote', { items }); } catch (err) { return { error: friendly(err) }; }
  if (q.errors?.length || !(q.total > 0)) return { error: '가격을 확인하지 못했어요. 잠시 후 다시 시도해주세요' };
  // order: 고객 주문에 바로 붙일 때 (재고 부족 → 자동 구매)
  const rid = order ? `${gid}-order-${order.id}` : `${gid}-${now()}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;
  const rec = { rid, gid, uid, kind, pid: order?.pid || p.id, qty, items, total: q.total, idem: order ? `auto-${gid}-${order.id}` : `restock-${rid}`, kid: null, at: now(),
    ...(order ? { orderId: order.id, unit: order.unit } : {}) };
  try {
    const r = await kk(env, 'POST', '/order', { items, expected_total: q.total }, { 'Idempotency-Key': rec.idem });
    rec.kid = r.order_id || r.id;
  } catch (err) {
    if (err instanceof KKError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) return { error: friendly(err) };
    // 응답이 끊김 → 같은 요청 번호로 크론에서 재확인
  }
  await env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind(pendKey(rid), JSON.stringify(rec)).run();
  if (!order) await adminLog(env, cfg, uid, '랜덤장식 입고 주문', `${qty}개 · 공급가 ${won(q.total)}`).catch(() => {});
  return { rec, product: p };
}

// 주문 확인 → 끝나면 선물 링크를 재고로 등록
async function startNitro(env, gid, uid, qty, order, cfg) {
  const nc = nitroCfg(cfg);
  let info;
  try { info = await nitroInfo(env, true); } catch (err) { return { error: friendly(err) }; }
  if (!info.price) return { error: '지금은 니트로를 준비할 수 없어요' };
  if (info.price > nc.maxCost) return { error: `니트로 공급가가 ${won(info.price)}로 올라서 지금은 팔 수 없어요` };
  if (qty > info.stock) return { error: info.stock ? `니트로가 ${info.stock}개 남았어요` : '니트로 재고가 없어요' };
  if (qty > info.max) return { error: `니트로는 한 번에 ${info.max}개까지 살 수 있어요` };
  const total = info.price * qty;
  const rid = `${gid}-order-${order.id}`;
  const rec = { rid, gid, uid, kind: 'nitro', pid: order.pid, qty, total, idem: `auto-${gid}-${order.id}`, kid: null, at: now(), orderId: order.id, unit: order.unit };
  try {
    const r = await kk(env, 'POST', '/nitro/order', { kind: nc.kind, quantity: qty, expected_total: total }, { 'Idempotency-Key': rec.idem });
    rec.kid = r.order_id || r.id || r.order?.id || null;
    const early = giftLinks(r);
    if (early.length >= qty) rec.early = early; // 바로 링크가 오면 기다리지 않고 전달
  } catch (err) {
    if (err instanceof KKError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) return { error: friendly(err) };
  }
  await env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind(pendKey(rid), JSON.stringify(rec)).run();
  await env.DB.prepare("DELETE FROM kv WHERE k = 'nitro:cat'").run(); // 재고가 바뀌었으니 다음에 새로 읽기
  return { rec };
}

async function settleNitro(env, rec) {
  if (rec.early?.length) return finish(env, rec, rec.early.slice(0, rec.qty), null);
  if (!rec.kid) {
    try {
      const r = await kk(env, 'POST', '/nitro/order', { kind: 'nitro', quantity: rec.qty, expected_total: rec.total }, { 'Idempotency-Key': rec.idem });
      rec.kid = r.order_id || r.id || r.order?.id || null;
      await env.DB.prepare('UPDATE kv SET v = ? WHERE k = ?').bind(JSON.stringify(rec), pendKey(rec.rid)).run();
      if (!rec.kid) return { status: 'pending' };
    } catch (err) {
      if (err instanceof KKError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) return finish(env, rec, [], friendly(err));
      return { status: 'pending' };
    }
  }
  let o;
  try { o = await kk(env, 'GET', `/nitro/order/${encodeURIComponent(rec.kid)}`); } catch { return { status: 'pending' }; }
  const order = o.order || o;
  const links = giftLinks(order);
  const st = String(order.status || '');
  if (links.length >= rec.qty) return finish(env, rec, links.slice(0, rec.qty), null);
  if (['delivered', 'completed', 'partial', 'failed', 'refunded', 'canceled'].includes(st)) return finish(env, rec, links, st === 'failed' || st === 'refunded' || st === 'canceled' ? '공급처에서 니트로를 준비하지 못했어요 (자동 환불)' : null);
  return { status: 'pending' };
}

export async function settleRestock(env, rec) {
  if (rec.kind === 'nitro') return settleNitro(env, rec);
  if (!rec.kid) {
    try {
      const r = await kk(env, 'POST', '/order', { items: rec.items, expected_total: rec.total }, { 'Idempotency-Key': rec.idem });
      rec.kid = r.order_id || r.id;
      await env.DB.prepare('UPDATE kv SET v = ? WHERE k = ?').bind(JSON.stringify(rec), pendKey(rec.rid)).run();
    } catch (err) {
      if (err instanceof KKError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) return finish(env, rec, [], friendly(err));
      return { status: 'pending' };
    }
  }
  let o;
  try { o = await kk(env, 'GET', `/order/${encodeURIComponent(rec.kid)}`); } catch { return { status: 'pending' }; }
  if (!['delivered', 'partial', 'failed'].includes(o.status)) return { status: 'pending' };
  return finish(env, rec, (o.codes || []).filter(Boolean), o.status === 'failed' ? '공급처에서 지급에 실패했어요 (자동 환불)' : null);
}

async function finish(env, rec, codes, why) {
  const claim = await env.DB.prepare('DELETE FROM kv WHERE k = ? RETURNING v').bind(pendKey(rec.rid)).first();
  if (!claim) return { status: 'done-elsewhere' };
  rec = { ...rec, ...JSON.parse(claim.v) }; // 최신 상태 (늦게 도착 표시 등)
  const cfg = await getConfig(env, rec.gid);
  if (rec.orderId) return finishOrder(env, cfg, rec, codes, why);
  if (codes.length) {
    for (let i = 0; i < codes.length; i += 50) {
      await env.DB.batch(codes.slice(i, i + 50).map((c) => env.DB.prepare('INSERT INTO stock (product_id, content) VALUES (?, ?)').bind(rec.pid, c)));
    }
    await recordStockCosts(env, rec.pid, codes, rec.total / rec.qty).catch((err) => console.log('stock cost', err.message));
    await restockLog(env, cfg, rec.gid, rec.pid, codes.length).catch(() => {});
    await markRestock(env, rec.gid, rec.pid).catch(() => {});
  }
  const miss = rec.qty - codes.length;
  await adminLog(env, cfg, rec.uid, '랜덤장식 입고 완료', `+${codes.length}개 입고${miss > 0 ? ` · ${miss}개 실패 (공급처 자동 환불)` : ''}${why ? `\n-# ${esc(why)}` : ''}`).catch(() => {});
  await Promise.all([refreshPanels(env, rec.gid, 'restock'), refreshPanels(env, rec.gid, 'stock')].map((x) => x.catch(() => {})));
  return { status: codes.length ? 'delivered' : 'failed', added: codes.length, miss };
}

// 고객 주문용: 받은 링크를 주문에 바로 연결 · 못 받은 개수는 환불 · 늦게 왔으면 DM
async function finishOrder(env, cfg, rec, codes, why) {
  if (codes.length) {
    for (let i = 0; i < codes.length; i += 50) {
      await env.DB.batch(codes.slice(i, i + 50).map((c) => env.DB.prepare('INSERT INTO stock (product_id, content, order_id) VALUES (?, ?, ?)').bind(rec.pid, c, rec.orderId)));
    }
  }
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(rec.orderId).first();
  const miss = rec.qty - codes.length;
  const have = miss > 0 ? (await env.DB.prepare('SELECT COUNT(*) AS n FROM stock WHERE order_id = ?').bind(rec.orderId).first()).n : 1;
  const refund = miss > 0 ? (have === 0 ? o.total : miss * rec.unit) : 0; // 하나도 못 받으면 결제 금액 전액
  // 부분 환불은 order_costs에, 전액 환불은 refunds에 (잔액 점검이 두 번 세지 않게)
  await recordOrderCost(env, rec.gid, rec.orderId, (rec.total * codes.length) / rec.qty, have === 0 ? 0 : refund).catch((err) => console.log('cost', err.message));
  if (refund > 0) {
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET balance = balance + ?, total_spent = MAX(0, total_spent - ?) WHERE guild_id = ? AND user_id = ?').bind(refund, refund, rec.gid, o.user_id),
      ...(have === 0 ? [env.DB.prepare('INSERT OR IGNORE INTO refunds (order_id, guild_id, amount, restocked, created_by, created_at) VALUES (?, ?, ?, 0, ?, ?)').bind(rec.orderId, rec.gid, o.total, 'system', now())] : []),
    ]);
  }
  await adminLog(env, cfg, null, rec.kind === 'bundle' ? '랜덤번들 자동 구매' : rec.kind === 'nitro' ? '니트로 자동 구매' : '랜덤장식 자동 구매 (재고 부족)', `<@${o.user_id}> 주문 #${rec.orderId} · ${codes.length}/${rec.qty}개 · 공급가 ${won(rec.total)}${refund ? ` · ${won(refund)} 환불` : ''}${why ? `\n-# ${esc(why)}` : ''}`).catch(() => {});
  if (rec.late) { // 구매 화면이 먼저 끝났으면 DM으로 이어서 전달
    await sendDM(env, o.user_id, msg(container(codes.length ? 'mint' : 'red',
      text(head(codes.length ? 'gift' : 'cross', codes.length ? '남은 상품이 도착했어요' : '상품을 준비하지 못했어요', `${esc(o.product_name)} · 주문 #${o.id}`)),
      codes.length ? text('```\n' + codes.join('\n') + '\n```') : null,
      refund ? text(`-# ${miss}개는 준비하지 못해 ${won(refund)}을 잔액으로 돌려드렸어요`) : null,
    ))).catch(() => {});
  }
  return { status: codes.length ? 'delivered' : 'failed', added: codes.length, miss, refund };
}

// 고객 주문 재고가 모자랄 때: 모자란 만큼 바로 구매
export async function autoFulfill(env, gid, uid, orderId, need, unit, pid) {
  return startRestock(env, gid, uid, need, { id: orderId, unit, pid, kind: kindOf(await getConfig(env, gid), pid) });
}
// 구매 화면이 기다림을 끝낼 때: 아직 처리 중이면 '늦게 도착' 표시 (도착하면 DM)
export async function markLate(env, rec) {
  const r = await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(pendKey(rec.rid)).first();
  if (!r) return false;
  const cur = JSON.parse(r.v);
  await env.DB.prepare('UPDATE kv SET v = ? WHERE k = ?').bind(JSON.stringify({ ...cur, late: true }), pendKey(rec.rid)).run();
  return true;
}

export async function waitRestock(env, rec, ms = 20000) {
  const total = env.KK_WAIT_MS != null ? Number(env.KK_WAIT_MS) : ms;
  const gap = Math.min(2000, Math.max(5, total / 3));
  const end = Date.now() + total;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, gap));
    const r = await settleRestock(env, rec).catch(() => ({ status: 'pending' }));
    if (r.status !== 'pending') return r;
  }
  return { status: 'pending' };
}

export async function cronRestock(env) {
  const { results } = await env.DB.prepare("SELECT v FROM kv WHERE k LIKE 'rsk:%' LIMIT 10").all();
  for (const { v } of results) await settleRestock(env, JSON.parse(v)).catch((err) => console.log('restock', err.message));
}

/* ───────────── 공급가 연동 · 잔액 알림 ───────────── */
// 지금 랜덤장식 원가 (10분 캐시) — 리셀러 가격 계산용
export async function supplyCost(env, gid) {
  const k = `sup:price:${gid}`;
  const hit = await env.DB.prepare('SELECT v, exp FROM kv WHERE k = ?').bind(k).first();
  if (hit && (!hit.exp || hit.exp > now())) return Number(hit.v);
  const rc = restockCfg(await getConfig(env, gid));
  const cur = env.KK_API_KEY ? await nowPrice(env, rc) : null;
  const v = cur ?? rc.cost;
  await env.DB.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, ?)').bind(k, String(v), now() + 600).run();
  return v;
}

// 판매가 = 지금 공급가 + 마진, 최대 공급가 = 지금 공급가
export async function syncPrice(env, gid, actor) {
  const cfg = await getConfig(env, gid);
  const rc = restockCfg(cfg);
  const p = await targetProduct(env, gid, cfg);
  const cur = await nowPrice(env, rc);
  if (!p || cur == null) return { skipped: true };
  const price = cur + rc.margin;
  const changed = p.price !== price || rc.cost !== cur;
  if (changed) {
    await env.DB.prepare('UPDATE products SET price = ? WHERE id = ?').bind(price, p.id).run();
    await setConfig(env, gid, (cf) => { cf.restock = { ...restockCfg(cf), cost: cur }; });
    await adminLog(env, cfg, actor || null, '랜덤장식 가격 자동 조정', `공급가 ${won(rc.cost)} → ${won(cur)} · 판매가 ${won(p.price)} → ${won(price)}`).catch(() => {});
    await Promise.all([refreshPanels(env, gid, 'restock'), refreshPanels(env, gid, 'stock')].map((x) => x.catch(() => {})));
  }
  return { changed, cost: cur, price, from: p.price };
}

// 10분마다: 공급처 잔액이 기준보다 적으면 한 번 알리고, 회복되면 다시 알림 · 가격 맞춤
export async function cronSupply(env, date) {
  const gid = env.WEB_GUILD_ID;
  if (!gid || !env.KK_API_KEY || date.getUTCMinutes() % 10 !== 0) return;
  const cfg = await getConfig(env, gid);
  const rc = restockCfg(cfg);
  const bal = await kk(env, 'GET', '/balance').then((r) => r.balance).catch(() => null);
  if (bal != null) {
    const low = bal < rc.alertAt, flagged = !!(await env.DB.prepare("SELECT 1 FROM kv WHERE k = ?").bind(`sup:low:${gid}`).first());
    if (low && !flagged) {
      await env.DB.prepare("INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, '1', NULL)").bind(`sup:low:${gid}`).run();
      await adminLog(env, cfg, null, '⚠️ 공급처 잔액 부족', `킹콩 잔액 **${won(bal)}** · 기준 ${won(rc.alertAt)} 미만\n-# 선택장식 · 랜덤장식 자동 구매 · 부스트 · 초대 보상이 멈출 수 있어요. 잔액을 충전해주세요`).catch(() => {});
    } else if (!low && flagged) {
      await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(`sup:low:${gid}`).run();
      await adminLog(env, cfg, null, '공급처 잔액 회복', `킹콩 잔액 ${won(bal)}`).catch(() => {});
    }
  }
  await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(`sup:price:${gid}`).run(); // 원가 캐시 새로고침
  await supplyCost(env, gid).catch(() => {});
  if (rc.auto) await syncPrice(env, gid).catch((err) => console.log('sync price', err.message));
}

/* ───────────── 패널 (/입고패널) ───────────── */
export async function restockPanel(env, gid) {
  const cfg = await getConfig(env, gid);
  const rc = restockCfg(cfg);
  const p = await targetProduct(env, gid, cfg);
  const bal = await kk(env, 'GET', '/balance').then((r) => r.balance).catch(() => null);
  const cur = await nowPrice(env, rc);
  const pend = await pendingCount(env, gid);
  return container('blue',
    text(head('box', '랜덤장식 입고', null, 2)),
    text(rows([
      ['현재 재고', p ? `${await stockOf(env, p.id)}개` : '**제품 없음**'],
      ['판매가', p ? won(p.price) : '—'],
      ['지금 공급가', cur == null ? '확인 불가' : `${won(cur)}${!rc.auto && cur > rc.cost ? ' · **최대 공급가보다 비싸요**' : ''}`],
      ['가격 맞춤', rc.auto ? `켜짐 · 판매가 = 공급가 + ${won(rc.margin)}` : `꺼짐 · 최대 공급가 ${won(rc.cost)}`],
      ['공급처 잔액', bal == null ? '확인 불가' : `${won(bal)}${bal < rc.alertAt ? ' · **부족**' : ''}`],
      pend ? ['입고 중', `${pend}개`] : null,
    ])),
    row(
      btn('rs:open', '랜덤장식 입고하기', 'plus', { style: 1, disabled: !p }),
      btn('rs:auto', rc.auto ? '가격 맞춤 끄기' : '가격 맞춤 켜기', rc.auto ? 'cross' : 'check', { style: rc.auto ? 2 : 3 }),
      btn('rs:cost', '설정', 'edit'),
    ),
    text(`-# 마지막 갱신 ${ts(now(), 'R')}`),
  );
}

export async function handleRestock(c) {
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  const [, act] = c.args;
  const { env, gid } = c;
  if (act === 'cost') {
    const rc = restockCfg(await getConfig(env, gid));
    return modal('rs:costm', '랜덤장식 설정',
      input('cost', '개당 최대 공급가 (원)', { value: rc.cost, max: 6, description: '가격 맞춤이 꺼져 있을 때 이 금액 이하만 구매해요' }),
      input('margin', '판매가 마진 (원)', { value: rc.margin, max: 6, description: '가격 맞춤이 켜지면 판매가 = 공급가 + 마진' }),
      input('alert', '공급처 잔액 알림 기준 (원)', { value: rc.alertAt, max: 9, description: '잔액이 이 금액보다 적어지면 관리자 로그로 알려요' }));
  }
  if (act === 'costm') {
    const n = (v) => parseInt(String(v || '').replace(/[,\s원]/g, ''), 10);
    const cost = n(c.fields.cost), margin = n(c.fields.margin), alertAt = n(c.fields.alert);
    if (!(cost >= 100 && cost <= 100000) || !(margin >= 0 && margin <= 100000) || !(alertAt >= 0)) return reply(fail('금액을 숫자로 입력해주세요 (최대 공급가는 100원 이상)'));
    const cfg = await setConfig(env, gid, (cf) => { cf.restock = { ...restockCfg(cf), cost, margin, alertAt }; });
    await adminLog(env, cfg, c.uid, '랜덤장식 설정 변경', `최대 공급가 ${won(cost)} · 마진 ${won(margin)} · 잔액 알림 ${won(alertAt)} 미만`);
    if (restockCfg(cfg).auto) await syncPrice(env, gid, c.uid).catch(() => {});
    c.ctx.waitUntil(refreshPanels(env, gid, 'restock').catch(() => {}));
    return reply(container('mint', text(head('check', '설정을 저장했어요')), text(rows([['최대 공급가', won(cost)], ['마진', won(margin)], ['잔액 알림', `${won(alertAt)} 미만`]]))));
  }
  if (act === 'auto') {
    const cfg = await setConfig(env, gid, (cf) => { const r = restockCfg(cf); cf.restock = { ...r, auto: !r.auto }; });
    const on = restockCfg(cfg).auto;
    await adminLog(env, cfg, c.uid, `랜덤장식 가격 맞춤 ${on ? '켬' : '끔'}`, on ? `판매가 = 공급가 + ${won(restockCfg(cfg).margin)}` : '');
    const r = on ? await syncPrice(env, gid, c.uid).catch((err) => ({ error: err.message })) : null;
    c.ctx.waitUntil(refreshPanels(env, gid, 'restock').catch(() => {}));
    return reply(container('mint', text(head('check', `가격 맞춤을 ${on ? '켰어요' : '껐어요'}`)),
      r?.changed ? text(rows([['공급가', won(r.cost)], ['판매가', `${won(r.from)} → ${won(r.price)}`]])) : r?.cost ? text(rows([['공급가', won(r.cost)], ['판매가', won(r.price)]])) : null,
      on ? text('-# 공급가가 바뀌면 10분 안에 판매가와 최대 공급가가 자동으로 따라가요') : null));
  }
  if (act === 'open') {
    return modal('rs:m', '랜덤장식 입고', input('qty', '수량', { max: 3, placeholder: '예) 10', description: `개당 최대 ${won(restockCfg(await getConfig(env, gid)).cost)} · 최대 100개` }));
  }
  if (act === 'm') {
    const qty = parseInt(String(c.fields.qty || '').replace(/[,\s개]/g, ''), 10);
    if (!(qty >= 1 && qty <= 100)) return reply(fail('수량은 1~100개로 입력해주세요'));
    return c.defer(async () => {
      const res = await startRestock(env, gid, c.uid, qty);
      if (res.error) return msg(fail(res.error, '입고 실패'));
      await refreshPanels(env, gid, 'restock').catch(() => {});
      const r = await waitRestock(env, res.rec, 15000);
      if (r.status === 'pending') {
        return msg(container('mint', text(head('clock', '입고 중이에요', `랜덤장식 ${qty}개`)),
          text(rows([['공급가', won(res.rec.total)]])), text('-# 선물 링크가 오면 자동으로 재고에 들어가요 · 입고 로그를 확인해주세요')));
      }
      return msg(container(r.added ? 'mint' : 'red', text(head(r.added ? 'check' : 'cross', r.added ? '입고 완료' : '입고 실패', `랜덤장식 +${r.added || 0}개`)),
        text(rows([['요청', `${qty}개`], ['입고', `${r.added || 0}개`], r.miss > 0 ? ['실패', `${r.miss}개 (공급처 자동 환불)`] : null]))));
    }, { ephemeralNew: true });
  }
  return null;
}

// 한 번만 실행하는 가격 변경 (운영자 요청) — 랜덤장식 2,200원 · 랜덤번들 5,000원
// 랜덤장식은 '가격 맞춤'(공급가 + 마진 자동)이 켜져 있으면 다시 바뀌므로 끄고 고정해요
export async function applyPriceChangeOnce(env, gid) {
  const key = 'mig:price:20261206';
  if (!gid || await env.DB.prepare('SELECT 1 AS x FROM kv WHERE k = ?').bind(key).first()) return null;
  const cfg = await getConfig(env, gid);
  const p = await targetProduct(env, gid, cfg);
  const bid = bundleCfg(cfg).productId;
  const out = [];
  if (p) {
    await env.DB.prepare('UPDATE products SET price = 2200 WHERE id = ?').bind(p.id).run();
    await setConfig(env, gid, (cf) => { cf.restock = { ...restockCfg(cf), auto: false }; });
    out.push(`랜덤장식 ${won(p.price)} → 2,200원 (가격 맞춤 끔)`);
  }
  if (bid) {
    const b = await env.DB.prepare('SELECT price FROM products WHERE id = ?').bind(bid).first();
    if (b) { await env.DB.prepare('UPDATE products SET price = 5000 WHERE id = ?').bind(bid).run(); out.push(`랜덤번들 ${won(b.price)} → 5,000원`); }
    await setConfig(env, gid, (cf) => { cf.bundle = { ...bundleCfg(cf), price: 5000 }; });
  }
  await env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind(key, JSON.stringify(out)).run();
  if (out.length) await adminLog(env, cfg, null, '판매가 변경', out.join('\n')).catch(() => {});
  await Promise.all(['stock', 'tpl_rdeco', 'tpl_rbundle'].map((t) => refreshPanels(env, gid, t).catch(() => {})));
  return out;
}
