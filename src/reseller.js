// 리셀러 API: 승인된 리셀러가 API 키로 상품을 리셀러 가격에 구매 (잔액은 기존 A+ DECO 잔액 사용)
// GET /api/v1/balance · GET /api/v1/products · POST /api/v1/order · GET /api/v1/order/{id} · GET /api/v1/orders · /api/docs
import { now, esc } from './ui.js';
import { getConfig, getUser, ensureUser, adminLog, randomKey, sendLog } from './store.js';
import { products, onSale, purchase, completePurchase } from './vending.js';
import { sendDM, send } from './discord.js';
import { restockCfg, supplyCost, targetProduct } from './restock.js';
import { msg, container, text, head, rows, sep, row, btn, linkBtn, reply, update, won, e } from './ui.js';

// passPrice · passDays: 잔액으로 사는 리셀러 이용권 (passDays 0 = 영구)
// markup: 원가를 아는 상품(랜덤장식)은 리셀러 가격 = 원가 + markup, 나머지는 할인율
export const RDEF = { open: true, defaultDiscount: 10, buyable: true, passPrice: 15000, passDays: 30, markup: 100 };
export const resellerCfg = (cfg) => ({ ...RDEF, ...(cfg.reseller || {}) });
const RATE = 60; // 분당 요청 수

export async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const resellerPrice = (r, price) => Math.max(0, Math.round((price * (100 - (r.discount || 0))) / 100));
// 상품별 원가 (지금은 랜덤장식 = 킹콩 공급가)
export async function costMap(env, gid) {
  const cfg = await getConfig(env, gid);
  const m = new Map();
  const pid = restockCfg(cfg).productId || (await targetProduct(env, gid, cfg))?.id; // 랜덤장식 (설정 없으면 이름으로)
  if (pid) m.set(pid, await supplyCost(env, gid).catch(() => restockCfg(cfg).cost));
  return { costs: m, markup: resellerCfg(cfg).markup };
}
// 리셀러 가격: 원가를 알면 원가 + markup (판매가보다 비싸지 않게), 아니면 할인율
export function priceFor(r, p, cm) {
  if (p.fixed) return p.price; // 랜덤번들: 리셀러도 정가
  const cost = cm.costs.get(p.id);
  if (cost != null) return Math.min(p.price, cost + cm.markup);
  return resellerPrice(r, p.price);
}

export async function resellerOf(env, gid, uid) {
  return env.DB.prepare('SELECT * FROM resellers WHERE guild_id = ? AND user_id = ?').bind(gid, uid).first();
}

// 새 API 키 (한 번만 보여주고 해시만 저장)
export async function issueKey(env, r) {
  const key = `apd_live_${randomKey(40)}`;
  await env.DB.prepare('UPDATE resellers SET key_hash = ?, key_prefix = ?, key_at = ? WHERE id = ?').bind(await sha256(key), key.slice(0, 14), now(), r.id).run();
  return key;
}

/* ───────────── 공개 API ───────────── */
const J = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});
const E = (status, error, code, extra = {}) => J({ error, code, ...extra }, status);

// 특수 상품(선택장식 · 상단배너 · 부스트)은 API로 팔지 않아요
const apiable = (p) => !p.kk && !p.banner && !p.boost;
const itemOf = (r, p, cm) => ({
  id: p.id, name: p.name, category: p.cat_name, price: priceFor(r, p, cm), regular_price: p.price,
  pricing: p.fixed ? 'fixed' : cm.costs.has(p.id) ? 'cost_plus' : 'discount',
  stock: p.auto ? p.realStock : p.stock, purchasable: p.auto ? true : p.stock > 0, max_quantity: Math.min(100, p.stock),
  ...(p.auto ? { auto_restock: true } : {}),
});

async function orderView(env, oid) {
  const o = await env.DB.prepare(`SELECT o.*, ro.idem, (SELECT amount FROM refunds f WHERE f.order_id = o.id) AS refunded
    FROM orders o JOIN reseller_orders ro ON ro.order_id = o.id WHERE o.id = ?`).bind(oid).first();
  if (!o) return null;
  const { results } = await env.DB.prepare('SELECT content FROM stock WHERE order_id = ? ORDER BY id').bind(oid).all();
  const items = results.map((x) => x.content);
  const pending = !!(await env.DB.prepare('SELECT 1 FROM kv WHERE k = ?').bind(`rsk:${o.guild_id}-order-${oid}`).first());
  const status = o.refunded && !items.length ? 'failed' : pending ? 'processing' : items.length >= o.qty ? 'delivered' : 'partial';
  return {
    order_id: o.id, status, product_id: o.product_id, product: o.product_name, quantity: o.qty, total: o.total,
    delivered: items.length, items, refunded: o.refunded || (status === 'partial' ? (o.qty - items.length) * Math.floor(o.total / o.qty) : 0),
    created_at: o.created_at, idempotency_key: o.idem,
  };
}

async function auth(request, env) {
  const h = request.headers.get('x-api-key') || (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!h || !h.startsWith('apd_live_')) return { err: E(401, 'API 키가 없거나 올바르지 않아요', 'unauthorized') };
  const r = await env.DB.prepare('SELECT * FROM resellers WHERE key_hash = ?').bind(await sha256(h.trim())).first();
  if (!r) return { err: E(401, 'API 키가 없거나 올바르지 않아요', 'unauthorized') };
  if (r.status !== 'active') return { err: E(403, r.status === 'expired' ? '리셀러 이용권이 만료됐어요' : '이용이 중지된 리셀러예요', r.status === 'expired' ? 'expired' : 'suspended') };
  const pass = await passOf(env, r.id);
  if (pass?.expires_at && pass.expires_at <= now()) {
    await env.DB.prepare("UPDATE resellers SET status = 'expired' WHERE id = ? AND status = 'active'").bind(r.id).run();
    return { err: E(403, '리셀러 이용권이 만료됐어요', 'expired') };
  }
  // 분당 요청 제한
  const bucket = `rapi:rl:${r.id}:${Math.floor(Date.now() / 60000)}`;
  await env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1').bind(bucket, now() + 120).run();
  const used = Number((await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(bucket).first())?.v || 0);
  if (used > RATE) return { err: E(429, '요청이 너무 많아요. 잠시 후 다시 시도해주세요', 'rate_limited', { retry_after: 60 - (Math.floor(Date.now() / 1000) % 60) }) };
  await env.DB.prepare('UPDATE resellers SET last_used_at = ? WHERE id = ?').bind(now(), r.id).run();
  return { r };
}

export async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1\/?/, '');
  const { r, err } = await auth(request, env);
  if (err) return err;
  const gid = r.guild_id;
  try {
    if (request.method === 'GET' && path === 'balance') {
      const u = await getUser(env, gid, r.user_id);
      return J({ balance: u.balance, currency: 'KRW' });
    }
    if (request.method === 'GET' && path === 'products') {
      const list = (await onSale(env, gid, await products(env, gid))).filter(apiable);
      const cm = await costMap(env, gid);
      return J({ items: list.map((p) => itemOf(r, p, cm)), discount: r.discount, markup: cm.markup, currency: 'KRW' });
    }
    if (request.method === 'GET' && path.startsWith('order/')) {
      const oid = parseInt(path.split('/')[1], 10);
      const own = await env.DB.prepare('SELECT 1 FROM reseller_orders WHERE order_id = ? AND reseller_id = ?').bind(oid, r.id).first();
      if (!own) return E(404, '주문을 찾을 수 없어요', 'not_found');
      return J(await orderView(env, oid));
    }
    if (request.method === 'GET' && path === 'orders') {
      const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || 25));
      const offset = Math.max(0, parseInt(url.searchParams.get('offset'), 10) || 0);
      const { results } = await env.DB.prepare('SELECT order_id FROM reseller_orders WHERE reseller_id = ? ORDER BY order_id DESC LIMIT ? OFFSET ?').bind(r.id, limit, offset).all();
      const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM reseller_orders WHERE reseller_id = ?').bind(r.id).first()).n;
      const orders = [];
      for (const x of results) orders.push(await orderView(env, x.order_id));
      return J({ orders, total, limit, offset });
    }
    if (request.method === 'POST' && path === 'order') return await createOrder(request, env, ctx, r);
    return E(404, '없는 API예요', 'not_found');
  } catch (e) {
    console.log('reseller api', e.stack || e.message);
    return E(500, '잠시 후 다시 시도해주세요', 'server_error');
  }
}

async function createOrder(request, env, ctx, r) {
  const gid = r.guild_id;
  const idem = (request.headers.get('idempotency-key') || '').trim();
  if (!idem || idem.length > 100) return E(400, 'Idempotency-Key 헤더가 필요해요 (1~100자)', 'idempotency_key_required');
  const body = await request.json().catch(() => null);
  if (!body) return E(400, '요청 본문(JSON)을 확인해주세요', 'bad_request');
  const pid = parseInt(body.product_id, 10), qty = parseInt(body.quantity ?? 1, 10);
  if (!(pid > 0)) return E(400, 'product_id를 확인해주세요', 'bad_request');
  if (!(qty >= 1 && qty <= 100)) return E(400, 'quantity는 1~100이에요', 'bad_request');
  const sig = `${pid}:${qty}`;
  const ik = `rapi:idem:${r.id}:${idem}`;
  // 같은 요청 번호는 같은 주문 (중복 결제 방지)
  const claim = await env.DB.prepare('INSERT OR IGNORE INTO kv (k, v, exp) VALUES (?, ?, ?)').bind(ik, JSON.stringify({ sig, pending: true }), now() + 30 * 86400).run();
  if (claim.meta.changes !== 1) {
    const prev = JSON.parse((await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(ik).first())?.v || '{}');
    if (prev.sig !== sig) return E(409, '같은 Idempotency-Key로 다른 주문을 보냈어요', 'idempotency_conflict');
    if (prev.pending) return E(409, '같은 주문을 처리하고 있어요. 잠시 후 다시 조회해주세요', 'in_progress');
    return J({ ...(await orderView(env, prev.order_id)), replayed: true });
  }
  const release = () => env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(ik).run();
  const p = (await onSale(env, gid, await products(env, gid))).find((x) => x.id === pid);
  if (!p || !apiable(p)) { await release(); return E(404, '판매하지 않는 상품이에요', 'not_found'); }
  const unit = priceFor(r, p, await costMap(env, gid)), total = unit * qty;
  if (body.expected_total != null && Number(body.expected_total) !== total) { await release(); return E(409, '가격이 바뀌었어요', 'price_changed', { total }); }
  if (!p.auto && p.stock < qty) { await release(); return E(409, `재고가 ${p.stock}개 남았어요`, 'out_of_stock', { stock: p.stock }); }
  const u = await getUser(env, gid, r.user_id);
  if (u.balance < total) { await release(); return E(402, '잔액이 부족해요', 'insufficient_balance', { needed: total - u.balance, balance: u.balance }); }
  const res = await purchase(env, gid, r.user_id, pid, qty, null, { unitPrice: unit, reseller: true });
  if (res.error) {
    await release();
    const code = /잔액/.test(res.error) ? 'insufficient_balance' : /재고/.test(res.error) ? 'out_of_stock' : 'order_failed';
    return E(code === 'insufficient_balance' ? 402 : 409, res.error, code);
  }
  await env.DB.prepare('INSERT INTO reseller_orders (order_id, reseller_id, idem, created_at) VALUES (?, ?, ?, ?)').bind(res.order.id, r.id, idem, now()).run();
  await env.DB.prepare('UPDATE kv SET v = ? WHERE k = ?').bind(JSON.stringify({ sig, order_id: res.order.id }), ik).run();
  const prof = await env.DB.prepare('SELECT name, avatar FROM profiles WHERE user_id = ?').bind(r.user_id).first();
  await completePurchase(env, ctx, gid, { id: r.user_id, username: prof?.name || '', avatar: null }, res, `API · 리셀러 #${r.id}`, { dm: false }).catch((e) => console.log('api complete', e.message));
  return J(await orderView(env, res.order.id), 201);
}

/* ───────────── 리셀러 이용권 (잔액으로 구매) ───────────── */
export const passOf = (env, rid) => env.DB.prepare('SELECT * FROM reseller_pass WHERE reseller_id = ?').bind(rid).first();
export const passLabel = (rc) => (rc.passDays ? `${rc.passDays}일` : '영구');

// 결제 → 리셀러 활성 (이미 이용권이 있으면 기간 연장)
export async function buyPass(env, gid, user, source = '디스코드') {
  const cfg = await getConfig(env, gid);
  const rc = resellerCfg(cfg);
  if (!rc.buyable) return { error: '지금은 리셀러 이용권을 팔지 않아요' };
  let r = await resellerOf(env, gid, user.id);
  if (r?.status === 'suspended') return { error: '이용이 중지된 리셀러예요. 관리자에게 문의해주세요' };
  const cur = r ? await passOf(env, r.id) : null;
  if (r?.status === 'active' && !cur) return { error: '이미 기간 제한 없는 리셀러예요' };
  if (r?.status === 'active' && cur && !cur.expires_at) return { error: '이미 영구 리셀러예요' };
  const price = rc.passPrice;
  await ensureUser(env, gid, user.id).run();
  const paid = await env.DB.prepare('UPDATE users SET balance = balance - ?, total_spent = total_spent + ? WHERE guild_id = ? AND user_id = ? AND balance >= ?')
    .bind(price, price, gid, user.id, price).run();
  if (paid.meta.changes !== 1) {
    const u = await getUser(env, gid, user.id);
    return { error: `잔액이 ${won(price - u.balance)} 부족해요`, lack: price - u.balance };
  }
  const order = await env.DB.prepare('INSERT INTO orders (guild_id, user_id, product_id, product_name, qty, total, created_at) VALUES (?, ?, NULL, ?, 1, ?, ?) RETURNING id')
    .bind(gid, user.id, `리셀러 이용권 ${passLabel(rc)}`, price, now()).first();
  if (!r) {
    await env.DB.prepare("INSERT INTO resellers (guild_id, user_id, status, discount, note, created_at, approved_at) VALUES (?, ?, 'active', ?, ?, ?, ?)")
      .bind(gid, user.id, rc.defaultDiscount, `이용권 구매 (${source})`, now(), now()).run();
    r = await resellerOf(env, gid, user.id);
  } else if (r.status !== 'active') {
    await env.DB.prepare("UPDATE resellers SET status = 'active', approved_at = ? WHERE id = ?").bind(now(), r.id).run();
  }
  const base = cur?.expires_at && cur.expires_at > now() ? cur.expires_at : now();
  const exp = rc.passDays ? base + rc.passDays * 86400 : null;
  await env.DB.prepare('INSERT INTO reseller_pass (reseller_id, expires_at, notified, order_id) VALUES (?, ?, 0, ?) ON CONFLICT(reseller_id) DO UPDATE SET expires_at = excluded.expires_at, notified = 0, order_id = excluded.order_id')
    .bind(r.id, exp, order.id).run();
  const u = await getUser(env, gid, user.id);
  await adminLog(env, cfg, null, '리셀러 이용권 구매', `<@${user.id}> · ${won(price)} · ${exp ? `${new Date((exp + 9 * 3600) * 1000).toISOString().slice(0, 10)}까지` : '영구'} · ${source}`).catch(() => {});
  return { reseller: await resellerOf(env, gid, user.id), expiresAt: exp, extended: !!cur?.expires_at && cur.expires_at > now(), balance: u.balance, order, price };
}

// 크론: 만료 3일 전 알림 · 만료 처리
export async function cronResellers(env) {
  const { results } = await env.DB.prepare(`SELECT r.*, p.expires_at, p.notified FROM resellers r JOIN reseller_pass p ON p.reseller_id = r.id
    WHERE r.status = 'active' AND p.expires_at IS NOT NULL AND p.expires_at <= ? LIMIT 50`).bind(now() + 3 * 86400).all();
  for (const r of results) {
    if (r.expires_at <= now()) {
      await env.DB.prepare("UPDATE resellers SET status = 'expired' WHERE id = ? AND status = 'active'").bind(r.id).run();
      await sendDM(env, r.user_id, msg(container('red', text(head('clock', '리셀러 이용권이 만료됐어요', 'API 키를 쓸 수 없어요')),
        text('-# `/리셀러`에서 이용권을 다시 구매하면 같은 키로 바로 다시 쓸 수 있어요')))).catch(() => {});
      await adminLog(env, await getConfig(env, r.guild_id), null, '리셀러 이용권 만료', `<@${r.user_id}>`).catch(() => {});
    } else if (!r.notified) {
      await env.DB.prepare('UPDATE reseller_pass SET notified = 1 WHERE reseller_id = ?').bind(r.id).run();
      await sendDM(env, r.user_id, msg(container('butter', text(head('bell', '리셀러 이용권이 곧 만료돼요', `<t:${r.expires_at}:R>`)),
        text('-# `/리셀러` → 이용권 구매로 기간을 연장할 수 있어요')))).catch(() => {});
    }
  }
}

/* ───────────── 디스코드: /리셀러 ───────────── */
// 리셀러 가격표 (원가 + markup 상품 먼저, 최대 6개)
async function priceLines(env, gid, r) {
  const rc = resellerCfg(await getConfig(env, gid));
  const cm = await costMap(env, gid);
  const list = (await onSale(env, gid, await products(env, gid))).filter((p) => apiable(p));
  const rr = r || { discount: rc.defaultDiscount };
  const sorted = [...list.filter((p) => cm.costs.has(p.id)), ...list.filter((p) => !cm.costs.has(p.id))].slice(0, 6);
  return sorted.map((p) => {
    const rp = priceFor(rr, p, cm);
    return `> **${esc(p.name)}** ${won(rp)}${rp < p.price ? ` ~~${won(p.price)}~~` : ''}${cm.costs.has(p.id) ? ' · 원가 + ' + won(cm.markup) : ''}`;
  });
}

// 모두가 보는 패널 (/리셀러 · 10분마다 가격 갱신)
export async function resellerPanel(env, gid) {
  const rc = resellerCfg(await getConfig(env, gid));
  const lines = await priceLines(env, gid, null);
  return container('blue',
    text(head('key', '리셀러', `월 ${won(rc.passPrice)} · API로 자동 구매`, 2)),
    sep(),
    text(`**리셀러 가격**\n${lines.join('\n') || '-# 판매 중인 상품이 없어요'}`),
    text(`-# 원가를 아는 상품은 원가 + ${won(rc.markup)}, 나머지는 ${rc.defaultDiscount}% 할인 · 가격은 10분마다 갱신`),
    row(btn('rk:open', rc.buyable ? `리셀러 시작하기 · ${won(rc.passPrice)}` : '리셀러 안내', 'key', { style: 1 }), linkBtn(`${(env.PUBLIC_URL || '').replace(/\/$/, '')}/api/docs`, 'API 문서', 'notice')),
  );
}
async function homeView(c, note, key) {
  const { env, gid } = c;
  const cfg = await getConfig(env, gid);
  const rc = resellerCfg(cfg);
  const r = await resellerOf(env, gid, c.uid);
  const pass = r ? await passOf(env, r.id) : null;
  const u = await getUser(env, gid, c.uid);
  const base = (env.PUBLIC_URL || '').replace(/\/$/, '');
  const active = r?.status === 'active';
  const state = !r ? '없음' : active ? (pass?.expires_at ? `이용 중 · <t:${pass.expires_at}:D>까지` : '이용 중 · 기간 제한 없음')
    : { pending: '신청 검토 중', suspended: '이용 중지', expired: '만료', rejected: '없음' }[r.status] || r.status;
  const canBuy = rc.buyable && r?.status !== 'suspended' && !(active && (!pass || !pass.expires_at));
  return container('blue',
    text(head('key', '리셀러', 'A+ DECO 상품을 리셀러 가격으로 API에서 자동 구매해요', 2)),
    sep(),
    text([
      `> ${e('check')} 랜덤장식은 **원가 + ${won(rc.markup)}**, 그 외 상품은 **${active ? r.discount : rc.defaultDiscount}% 할인**`,
      `> ${e('gift')} 선택장식은 **리셀러 판매가** (정가 7,000원 → 2,100원 · 9,500원 → 2,600원 · 15,000원 → 5,500원 등 · 번들 제외)`,
      `> ${e('key')} API 키로 잔액 조회 · 상품 목록 · 주문 · 주문 조회`,
      `> ${e('gift')} 결제 즉시 상품(선물 링크 등)을 API 응답으로 받기`,
      `> ${e('coin')} 결제는 A+ DECO 잔액에서 차감`,
    ].join('\n')),
    text(`**리셀러 가격**\n${(await priceLines(env, gid, active ? r : null)).join('\n')}`),
    sep(),
    text(rows([
      ['내 상태', state],
      ['이용권', `${rc.passDays === 30 ? '월 ' : ''}${won(rc.passPrice)} · ${passLabel(rc)}`],
      ['내 잔액', won(u.balance)],
      active ? ['API 키', r.key_prefix ? `\`${r.key_prefix}…\`` : '없음'] : null,
    ])),
    key ? text(`**새 API 키** · 지금 한 번만 보여요\n\`\`\`\n${key}\n\`\`\`\n-# 안전한 곳에 보관하세요. 이 메시지를 닫으면 다시 볼 수 없어요`) : null,
    note ? text(`-# ${note}`) : null,
    row(
      canBuy ? btn('rk:buy', active ? '이용권 연장' : '이용권 구매', 'cart', { style: 1 }) : null,
      active ? btn(r.key_prefix ? 'rk:keyc' : 'rk:key', r.key_prefix ? 'API 키 재발급' : 'API 키 발급', 'key', { style: r.key_prefix ? 2 : 3 }) : null,
      linkBtn(`${base}/api/docs`, 'API 문서', 'notice'),
    ),
  );
}

export async function cmdReseller(c) {
  if (c.admin) return null; // 관리자는 index.js에서 공개 패널을 올려요
  return reply(await homeView(c));
}

export async function handleResellerDiscord(c) {
  const [, act] = c.args;
  const { env, gid } = c;
  if (act === 'open') return reply(await homeView(c)); // 공개 패널 → 본인에게만 보이는 창
  if (act === 'home') return update(await homeView(c));
  if (act === 'buy') {
    const rc = resellerCfg(await getConfig(env, gid));
    const u = await getUser(env, gid, c.uid);
    const r = await resellerOf(env, gid, c.uid);
    const pass = r ? await passOf(env, r.id) : null;
    const lack = rc.passPrice > u.balance;
    const ext = r?.status === 'active' && pass?.expires_at;
    return update(container('blue',
      text(head('cart', `리셀러 이용권 ${ext ? '연장' : '구매'}`, passLabel(rc))),
      sep(),
      text(rows([
        ['가격', won(rc.passPrice)], ['기간', ext ? `<t:${pass.expires_at}:D> → +${rc.passDays}일` : passLabel(rc)],
        ['리셀러 가격', `랜덤장식 원가 + ${won(rc.markup)} · 그 외 ${r?.status === 'active' ? r.discount : rc.defaultDiscount}% 할인`],
        ['내 잔액', won(u.balance)], ['결제 후 잔액', lack ? `${won(rc.passPrice - u.balance)} 부족` : won(u.balance - rc.passPrice)],
      ])),
      text('-# 구매하면 바로 리셀러가 되고 API 키를 발급할 수 있어요 · 디지털 이용권이라 사용 후 환불이 어려워요'),
      sep(),
      row(lack ? btn('vm:charge', '충전하기', 'coin') : btn('rk:pay', '결제하기', 'check', { style: 3 }), btn('rk:home', '뒤로', 'back')),
    ));
  }
  if (act === 'pay') {
    const res = await buyPass(env, gid, c.user, '디스코드');
    if (res.error) return update(await homeView(c, res.error));
    await sendLog(env, await getConfig(env, gid), 'purchase', container('mint',
      text(`${head('key', '리셀러 이용권 구매')}\n<@${c.uid}>`),
      text(rows([['상품', `리셀러 이용권 ${res.expiresAt ? '' : '영구'}`.trim()], ['금액', won(res.price)]])),
      text(`-# 구매 로그 · 디스코드 · 주문 #${res.order.id} · <t:${now()}:f>`),
    )).catch(() => {});
    return update(await homeView(c, res.extended ? '이용권을 연장했어요' : '리셀러가 됐어요! 아래에서 API 키를 발급하세요'));
  }
  if (act === 'keyc') {
    return update(container('red',
      text(head('key', 'API 키를 재발급할까요?', '지금 쓰고 있는 키는 바로 쓸 수 없게 돼요')),
      row(btn('rk:key', '재발급', 'key', { style: 4 }), btn('rk:home', '취소', 'back')),
    ));
  }
  if (act === 'key') {
    const r = await resellerOf(env, gid, c.uid);
    if (r?.status !== 'active') return update(await homeView(c, '이용 중인 리셀러만 키를 발급할 수 있어요'));
    const key = await issueKey(env, r);
    await adminLog(env, await getConfig(env, gid), c.uid, '리셀러 API 키 발급', `<@${c.uid}> · ${key.slice(0, 14)}… · 디스코드`).catch(() => {});
    return update(await homeView(c, null, key));
  }
  return null;
}

/* ───────────── 웹: 신청 · 키 ───────────── */
export async function webReseller(env, gid, user, path, body) {
  const cfg = await getConfig(env, gid);
  const rc = resellerCfg(cfg);
  let r = await resellerOf(env, gid, user.id);
  const view = async (x, key) => {
    const pass = x ? await passOf(env, x.id) : null;
    return {
      open: rc.open, status: x?.status || null, discount: x?.discount ?? rc.defaultDiscount, keyPrefix: x?.key_prefix || null,
      keyAt: x?.key_at || null, lastUsed: x?.last_used_at || null, note: x?.note || null, ...(key ? { key } : {}),
      buyable: rc.buyable, passPrice: rc.passPrice, passDays: rc.passDays, markup: rc.markup, expiresAt: pass?.expires_at ?? null, hasPass: !!pass,
    };
  };
  if (path === 'reseller') return { data: await view(r) };
  if (path === 'reseller/buy') {
    const res = await buyPass(env, gid, user, '웹');
    if (res.error) return { error: res.error };
    return { data: { ...(await view(res.reseller)), bought: true, extended: res.extended, balance: res.balance } };
  }
  if (path === 'reseller/apply') {
    if (!rc.open) return { error: '지금은 리셀러 신청을 받지 않아요' };
    if (r && ['pending', 'active'].includes(r.status)) return { error: r.status === 'active' ? '이미 리셀러예요' : '신청이 검토 중이에요' };
    if (r?.status === 'suspended') return { error: '이용이 중지된 리셀러예요. 관리자에게 문의해주세요' };
    if (r?.status === 'expired') return { error: '이용권이 만료됐어요. 이용권을 다시 구매해주세요' };
    const note = String(body.note || '').trim().slice(0, 300);
    if (note.length < 5) return { error: '판매 방식이나 채널을 5자 이상 적어주세요' };
    if (r) await env.DB.prepare("UPDATE resellers SET status = 'pending', note = ?, created_at = ? WHERE id = ?").bind(note, now(), r.id).run();
    else await env.DB.prepare("INSERT INTO resellers (guild_id, user_id, status, discount, note, created_at) VALUES (?, ?, 'pending', ?, ?, ?)").bind(gid, user.id, rc.defaultDiscount, note, now()).run();
    await adminLog(env, cfg, null, '리셀러 신청', `<@${user.id}>\n> ${esc(note).replace(/\n/g, '\n> ')}\n-# 웹 관리자 → 리셀러 관리에서 승인해주세요`).catch(() => {});
    return { data: await view(await resellerOf(env, gid, user.id)) };
  }
  if (path === 'reseller/key') {
    if (r?.status !== 'active') return { error: '승인된 리셀러만 키를 만들 수 있어요' };
    const key = await issueKey(env, r);
    await adminLog(env, cfg, user.id, '리셀러 API 키 발급', `<@${user.id}> · ${key.slice(0, 14)}…`).catch(() => {});
    r = await resellerOf(env, gid, user.id);
    return { data: await view(r, key) };
  }
  return null;
}

/* ───────────── 관리자 ───────────── */
export async function adminResellers(env, gid) {
  const { results } = await env.DB.prepare(`SELECT r.*, p.name AS uname, u.balance,
      (SELECT COUNT(*) FROM reseller_orders ro WHERE ro.reseller_id = r.id) AS orders,
      (SELECT COALESCE(SUM(o.total), 0) FROM reseller_orders ro JOIN orders o ON o.id = ro.order_id WHERE ro.reseller_id = r.id) AS sales
    , (SELECT expires_at FROM reseller_pass rp WHERE rp.reseller_id = r.id) AS pass_exp, (SELECT 1 FROM reseller_pass rp WHERE rp.reseller_id = r.id) AS has_pass
    FROM resellers r LEFT JOIN profiles p ON p.user_id = r.user_id LEFT JOIN users u ON u.guild_id = r.guild_id AND u.user_id = r.user_id
    WHERE r.guild_id = ? ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, r.id DESC`).bind(gid).all();
  const rc = resellerCfg(await getConfig(env, gid));
  return {
    config: rc,
    resellers: results.map((x) => ({
      id: x.id, user_id: x.user_id, uname: x.uname, status: x.status, discount: x.discount, note: x.note, keyPrefix: x.key_prefix,
      balance: x.balance || 0, passExp: x.pass_exp, hasPass: !!x.has_pass, orders: x.orders, sales: x.sales, created_at: x.created_at, approved_at: x.approved_at, last_used_at: x.last_used_at,
    })),
  };
}

export async function adminResellerAction(env, gid, actor, body) {
  const id = parseInt(body.id, 10);
  const r = await env.DB.prepare('SELECT * FROM resellers WHERE id = ? AND guild_id = ?').bind(id, gid).first();
  if (!r) return { error: '리셀러를 찾을 수 없어요' };
  const cfg = await getConfig(env, gid);
  const act = body.action;
  const disc = body.discount != null ? parseInt(body.discount, 10) : null;
  if (disc != null && !(disc >= 0 && disc <= 90)) return { error: '할인율은 0~90%로 입력해주세요' };
  const dm = (title, sub, lines) => sendDM(env, r.user_id, msg(container('blue', text(head('key', title, sub)), lines ? text(rows(lines)) : null))).catch(() => {});
  if (act === 'approve') {
    if (r.status !== 'pending') return { error: '검토 중인 신청이 아니에요' };
    const d = disc ?? r.discount;
    await env.DB.prepare("UPDATE resellers SET status = 'active', discount = ?, approved_at = ?, approved_by = ? WHERE id = ?").bind(d, now(), actor, id).run();
    await dm('리셀러가 승인됐어요', '웹 상점 → 내 정보 → 리셀러 API에서 키를 발급하세요', [['리셀러 할인', `${d}%`]]);
  } else if (act === 'reject') {
    if (r.status !== 'pending') return { error: '검토 중인 신청이 아니에요' };
    await env.DB.prepare("UPDATE resellers SET status = 'rejected' WHERE id = ?").bind(id).run();
    await dm('리셀러 신청이 거절됐어요', '자세한 내용은 문의 티켓으로 물어봐주세요');
  } else if (act === 'suspend') {
    await env.DB.prepare("UPDATE resellers SET status = 'suspended' WHERE id = ?").bind(id).run();
    await dm('리셀러 이용이 중지됐어요', 'API 키를 쓸 수 없어요. 관리자에게 문의해주세요');
  } else if (act === 'resume') {
    if (r.status !== 'suspended') return { error: '중지된 리셀러가 아니에요' };
    await env.DB.prepare("UPDATE resellers SET status = 'active' WHERE id = ?").bind(id).run();
  } else if (act === 'revoke') {
    await env.DB.prepare('UPDATE resellers SET key_hash = NULL, key_prefix = NULL WHERE id = ?').bind(id).run();
    await dm('리셀러 API 키가 폐기됐어요', '웹 상점에서 새 키를 발급할 수 있어요');
  } else if (act === 'discount') {
    if (disc == null) return { error: '할인율을 입력해주세요' };
    await env.DB.prepare('UPDATE resellers SET discount = ? WHERE id = ?').bind(disc, id).run();
  } else return { error: '알 수 없는 작업이에요' };
  const label = { approve: '승인', reject: '거절', suspend: '이용 중지', resume: '이용 재개', revoke: 'API 키 폐기', discount: `할인율 ${disc}%` }[act];
  await adminLog(env, cfg, actor, `리셀러 ${label} (웹)`, `<@${r.user_id}>`).catch(() => {});
  return { ok: true };
}

/* ───────────── 문서 (/api/docs) ───────────── */
export function docsPage(env) {
  const base = `${(env.PUBLIC_URL || '').replace(/\/$/, '')}/api/v1`;
  const h = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const ep = (m, p, desc, req, res) => `<section class="ep"><div class="ep-h"><span class="m m-${m.toLowerCase()}">${m}</span><code>${h(p)}</code></div><p>${desc}</p>${req ? `<div class="lbl">요청</div><pre>${h(req)}</pre>` : ''}<div class="lbl">응답</div><pre>${h(res)}</pre></section>`;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>A+ DECO 리셀러 API</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>*{box-sizing:border-box}body{margin:0;background:#F8FAFC;color:#111827;font:15px/1.7 "Inter","Pretendard Variable",Pretendard,system-ui,sans-serif;-webkit-font-smoothing:antialiased;word-break:keep-all}
header{position:sticky;top:0;background:rgba(255,255,255,.92);backdrop-filter:blur(12px);border-bottom:1px solid #E5E7EB;z-index:5}.bar{max-width:900px;margin:auto;padding:0 20px;height:58px;display:flex;align-items:center;gap:10px;font-weight:700}
.bar i{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,#3B82F6,#1D4ED8);display:grid;place-items:center;color:#fff;font-style:normal;font-size:12px}.bar a{margin-left:auto;font-size:14px;font-weight:500;color:#2563EB;text-decoration:none}
main{max-width:900px;margin:auto;padding:40px 20px 80px}h1{font-size:32px;letter-spacing:-.03em;margin:0 0 8px}.lead{color:#64748B;margin:0 0 24px}
.box{background:#fff;border:1px solid #E5E7EB;border-radius:14px;padding:20px 22px;margin-bottom:14px}.box h2{font-size:17px;margin:0 0 8px}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}pre{background:#0F172A;color:#E2E8F0;padding:14px 16px;border-radius:10px;overflow-x:auto;margin:6px 0 0}
.base{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.base code{background:#EFF4FF;color:#1D4ED8;padding:6px 10px;border-radius:8px}
.ep{background:#fff;border:1px solid #E5E7EB;border-radius:14px;padding:18px 20px;margin-bottom:12px}.ep-h{display:flex;gap:10px;align-items:center}.ep-h code{font-size:14px;font-weight:600}.ep p{margin:8px 0 0;color:#475569;font-size:14px}
.m{font:700 12px ui-monospace,monospace;padding:3px 8px;border-radius:6px}.m-get{background:#DCFCE7;color:#15803D}.m-post{background:#DBEAFE;color:#1D4ED8}.lbl{margin-top:12px;font-size:12px;font-weight:600;color:#64748B}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{border-bottom:1px solid #E5E7EB;padding:8px 6px;text-align:left}th{color:#64748B;font-weight:600}
@media(max-width:640px){h1{font-size:26px}}</style></head><body>
<header><div class="bar"><i>A+</i>A+ DECO 리셀러 API<a href="/#/me/reseller">API 키 발급 →</a></div></header>
<main><h1>리셀러 API</h1><p class="lead">승인된 리셀러가 A+ DECO 상품을 리셀러 가격으로 자동 구매하는 REST API예요. 결제는 A+ DECO 잔액에서 차감돼요.</p>
<div class="box"><h2>시작하기</h2><div class="base"><b>BASE URL</b><code>${h(base)}</code></div>
<p>모든 요청에 <code>X-API-Key: apd_live_...</code> 헤더를 넣어요. 키는 웹 상점 → 내 정보 → 리셀러 API에서 발급하며, 발급할 때 한 번만 보여요. 키는 서버에만 보관하세요.</p>
<p>금액은 원(KRW) 정수예요. 요청은 키마다 분당 ${RATE}회까지 가능해요.</p></div>
${ep('GET', '/balance', '내 잔액을 조회해요.', '', '{ "balance": 50000, "currency": "KRW" }')}
${ep('GET', '/products', 'API로 살 수 있는 상품과 리셀러 가격이에요. pricing이 cost_plus인 상품(랜덤장식)은 원가 + markup, discount인 상품은 판매가에서 할인율만큼 빼요. auto_restock 상품은 재고가 없어도 주문하면 바로 준비해요.', '', `{
  "items": [{ "id": 3, "name": "랜덤장식", "category": "디스코드",
              "price": 2800, "regular_price": 3600, "pricing": "cost_plus", "stock": 12,
              "purchasable": true, "max_quantity": 62, "auto_restock": true }],
  "discount": 10, "markup": 100, "currency": "KRW"
}`)}
${ep('POST', '/order', '잔액을 차감하고 주문해요. Idempotency-Key 헤더가 꼭 필요해요. 응답이 끊기면 같은 키 · 같은 내용으로 다시 보내면 중복 결제 없이 같은 주문이 돌아와요. expected_total을 넣으면 가격이 바뀌었을 때 결제하지 않고 409를 돌려줘요.', `curl -X POST ${base}/order \\
  -H "X-API-Key: apd_live_YOUR_KEY" \\
  -H "Idempotency-Key: my-order-0001" \\
  -H "Content-Type: application/json" \\
  -d '{"product_id":3,"quantity":2,"expected_total":5600}'`, `{
  "order_id": 128, "status": "delivered", "product_id": 3, "product": "랜덤장식",
  "quantity": 2, "total": 5600, "delivered": 2,
  "items": ["https://discord.gift/...", "https://discord.gift/..."], "refunded": 0
}`)}
${ep('GET', '/order/{order_id}', '내 주문의 상태와 상품을 조회해요. processing이면 10초 간격으로 다시 조회하세요.', '', '{ "order_id": 128, "status": "processing", "delivered": 1, "items": ["..."] }')}
${ep('GET', '/orders?limit=25&offset=0', '내 API 주문을 최신순으로 조회해요. limit은 1~100이에요.', '', '{ "orders": [ ... ], "total": 42, "limit": 25, "offset": 0 }')}
<div class="box"><h2>주문 상태</h2><table><tr><th>status</th><th>뜻</th></tr><tr><td>delivered</td><td>전부 전달 완료 · items에 상품</td></tr><tr><td>processing</td><td>재고를 준비하는 중 · 다시 조회</td></tr><tr><td>partial</td><td>일부만 전달 · 못 받은 만큼 잔액 환불 (refunded)</td></tr><tr><td>failed</td><td>전달 실패 · 전액 환불</td></tr></table></div>
<div class="box"><h2>오류</h2><p>오류 응답은 <code>{ "error": "메시지", "code": "..." }</code> 형식이에요.</p><table><tr><th>HTTP</th><th>code</th></tr>
<tr><td>400</td><td>bad_request · idempotency_key_required</td></tr><tr><td>401</td><td>unauthorized (키 없음 · 틀림)</td></tr><tr><td>402</td><td>insufficient_balance (needed: 부족한 금액)</td></tr>
<tr><td>403</td><td>suspended (이용 중지)</td></tr><tr><td>404</td><td>not_found</td></tr><tr><td>409</td><td>price_changed · out_of_stock · idempotency_conflict · in_progress</td></tr><tr><td>429</td><td>rate_limited (retry_after 초)</td></tr></table></div>
</main></body></html>`;
}
