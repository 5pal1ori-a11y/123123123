import {
  e, img, text, sep, gallery, section, thumb, container, row, btn, linkBtn, select, channelSelect, roleSelect,
  input, modal, modalSelect, reply, update, msg, fail, ok, won, ts, now, esc, code, baseUrl, fileBlock, head, rows,
  ordering, busyView,
} from './ui.js';
import { getConfig, setConfig, getUser, ensureUser, sendLog, adminLog, randomKey, kvGet, kvSet } from './store.js';
import { rest, sendDM, avatarUrl, displayName, editOriginal } from './discord.js';
import { chargeHome } from './charge.js';
import { kkHome, kkPid, kkAdmin, kkAdminSave } from './kk.js';
import { bannerDays, issueBanner, bannerIssuedView } from './banner.js';
import { boostPid, boostHome, BOOST_ON, BOOST_NAME } from './boost.js';
import { mboostOn, mboostHome } from './mboost.js';
const boostShown = async (env, gid) => BOOST_ON || mboostOn(await getConfig(env, gid)); // 부스트 (토큰 방식 또는 대리 지급)
import { restockCfg, bundleCfg, nitroCfg, nitroInfo, autoFulfill, waitRestock, markLate } from './restock.js';
import { saveReview } from './reviews.js';
import { refreshPanels } from './live.js';
import { purchaseLog } from './logimg.js';
import {
  quote, quoteRows, normCode, claimCoupon, releaseCoupon, recordCouponUse, onSpentChanged, tierOf, nextTier,
  isSubscribed, toggleSub, markRestock,
} from './perks.js';

/* ───────────── 데이터 ───────────── */
export const categories = async (env, gid) => {
  const show = await boostShown(env, gid);
  return (await env.DB.prepare('SELECT * FROM categories WHERE guild_id = ? ORDER BY id').bind(gid).all()).results
    .filter((c) => show || c.name !== BOOST_NAME); // 부스트 판매 중지 중엔 숨김
};

const AUTO_MAX = 50;
// 선택장식(검색 구매) 제품은 재고 대신 '검색 구매'로 표시
async function markKK(env, gid, list) {
  const cfg = await getConfig(env, gid);
  const pid = kkPid(cfg);
  for (const p of list) {
    if (!p) continue;
    if (p.id === pid) { p.kk = true; p.stock = 9999; }
    const bd = bannerDays(cfg, p.id);
    if (bd !== null) { p.banner = true; p.bannerDays = bd; p.stock = 9999; }
    if (p.id === boostPid(cfg)) { p.boost = true; p.stock = 9999; }
    // 랜덤장식: 재고가 모자라면 구매할 때 자동으로 사서 보내요 (한 번에 최대 50개 추가)
    if (p.id === bundleCfg(cfg).productId) p.fixed = true; // 랜덤번들: 항상 정가 (등급 · 쿠폰 · 리셀러 할인 없음)
    if (env.KK_API_KEY && p.id === nitroCfg(cfg).productId) { // 니트로: 킹콩 재고만큼 · 고정가
      const ni = await nitroInfo(env).catch(() => ({ stock: 0, max: 0, price: null }));
      const ok = ni.price && ni.price <= nitroCfg(cfg).maxCost;
      const n = ok ? Math.min(ni.stock, ni.max) : 0;
      p.fixed = true; p.nitro = true; p.nitroStock = ok ? ni.stock : 0; // 재고 현황 패널에 킹콩 니트로 재고 개수
      if (n > 0) { p.auto = true; p.realStock = p.stock; p.stock = p.realStock + n; } // 0개면 품절로 보여요
      continue;
    }
    if (env.KK_API_KEY && (p.id === restockCfg(cfg).productId || p.id === bundleCfg(cfg).productId || (!restockCfg(cfg).productId && /랜덤장식/.test(p.name || '')))) {
      p.auto = true; p.realStock = p.stock; p.stock = p.realStock + AUTO_MAX;
    }
  }
  return list;
}

export const products = async (env, gid, catId) => markKK(env, gid,
  (await env.DB.prepare(`SELECT p.*, c.name AS cat_name,
      (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL) AS stock
    FROM products p JOIN categories c ON c.id = p.category_id
    WHERE p.guild_id = ? ${catId ? 'AND p.category_id = ?' : ''} ORDER BY c.id, p.id`)
    .bind(...(catId ? [gid, catId] : [gid])).all()).results).then(async (l) => ((await boostShown(env, gid)) ? l : l.filter((p) => !p.boost && p.cat_name !== BOOST_NAME)));

// 판매 중지 상품 제외 (구매자에게 보이는 목록용)
export async function onSale(env, gid, list) {
  const hidden = new Set((await getConfig(env, gid)).hiddenProducts || []);
  return list.filter((p) => !hidden.has(p.id));
}

export const product = async (env, gid, pid) => (await markKK(env, gid, [await env.DB.prepare(`SELECT p.*, c.name AS cat_name,
      (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL) AS stock
    FROM products p JOIN categories c ON c.id = p.category_id WHERE p.guild_id = ? AND p.id = ?`).bind(gid, pid).first()]).then(async (l) => { const show = await boostShown(env, gid); return l.map((p) => (p && p.boost && !show ? null : p)); }))[0];

const catEmoji = (c) => c.emoji || e('folder');
const stockTag = (n, p) => (p?.kk ? '검색 구매' : p?.banner ? '즉시 발급' : p?.boost ? '서버 부스트'
  : p?.auto ? (p.realStock > 0 ? `재고 ${p.realStock}` : '주문 즉시 발급') : n > 0 ? `재고 ${n}` : '품절');
const priceTag = (p) => (p.kk || p.boost ? '개수마다 다름' : won(p.price));

/* ───────────── 메인 패널 (/자판기) ───────────── */
export function vendingPanel(env) {
  return container('pink',
    gallery(img(env, 'shop')),
    text(`## A+ DECO\nA+ DECO에서 쉽고 빠르게 제품을 구매해보세요.`),
    sep(),
    row(
      btn('vm:notice', '공지', 'notice'),
      btn('vm:products', '제품', 'box'),
      btn('vm:buy', '구매', 'cart'),
      btn('vm:charge', '충전', 'coin'),
      btn('vm:info', '정보', 'user'),
    ),
  );
}

export async function cmdVending(c) {
  await c.api('POST', `/channels/${c.i.channel_id}/messages`, msg(vendingPanel(c.env)));
  return reply(ok('이 채널에 패널을 올렸어요', '자판기가 생성됐어요'));
}

/* ───────────── 공지 / 제품 / 정보 ───────────── */
async function noticeView(c) {
  const cfg = await getConfig(c.env, c.gid);
  return reply(container('peach',
    gallery(img(c.env, 'notice')),
    text(head('notice', '공지')),
    sep(),
    text(cfg.notice?.trim() || '-# 등록된 공지가 없어요'),
  ));
}

async function productsView(c) {
  const [cats, all] = await Promise.all([categories(c.env, c.gid), products(c.env, c.gid)]);
  const prods = await onSale(c.env, c.gid, all);
  const blocks = [];
  for (const cat of cats) {
    const list = prods.filter((p) => p.category_id === cat.id);
    blocks.push(sep());
    blocks.push(text(`### ${catEmoji(cat)} ${esc(cat.name)}${cat.description ? `\n-# ${esc(cat.description)}` : ''}\n` +
      (list.length ? list.map((p) => `> **${esc(p.name)}**\u2003${priceTag(p)} (${stockTag(p.stock, p)})`).join('\n') : '-# 제품을 준비하고 있어요')));
  }
  return reply(container('lav',
    gallery(img(c.env, 'products')),
    text(head('box', '제품 목록', `카테고리 ${cats.length}개에 제품 ${prods.length}개가 있어요`)),
    blocks.length ? blocks.slice(0, 20) : [sep(), text('-# 등록된 제품이 없어요')],
    sep(),
    row(btn('vm:buy', '구매하기', 'cart')),
  ));
}

function tierText(cfg, spent) {
  if (!(cfg.tiers || []).length) return null;
  const t = tierOf(cfg, spent), nx = nextTier(cfg, spent);
  return text(rows([
    ['등급', t ? `${esc(t.name)} · ${t.discount}% 할인` : '없음'],
    nx ? ['다음 등급', `${esc(nx.name)}까지 ${won(nx.min - spent)}`] : null,
  ]));
}

async function infoView(c) {
  const u = await getUser(c.env, c.gid, c.uid);
  const { results: orders } = await c.env.DB.prepare(
    'SELECT * FROM orders WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 5').bind(c.gid, c.uid).all();
  const cnt = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM orders WHERE guild_id = ? AND user_id = ?').bind(c.gid, c.uid).first();
  return reply(container('sky',
    gallery(img(c.env, 'info')),
    section(head('user', '내 정보', esc(displayName(c.user, c.member))), thumb(avatarUrl(c.user))),
    sep(),
    text(rows([['잔액', won(u.balance)], ['누적 충전', won(u.total_charged)], ['누적 구매', `${won(u.total_spent)} (${cnt?.n || 0}건)`]])),
    tierText(await getConfig(c.env, c.gid), u.total_spent),
    sep(),
    text('**최근 구매**\n' + (orders.length
      ? orders.map((o) => `> ${esc(displayName(c.user, c.member))}님 ${esc(o.product_name)} ${o.qty}개 구매 감사합니다!\n-# 구매시각: ${ts(o.created_at, 'R')}`).join('\n')
      : '-# 아직 구매하신 내역이 없어요')),
    row(btn('vm:charge', '충전', 'coin'), btn('vm:buy', '구매', 'cart'), btn('vm:hist', '구매 내역', 'receipt')),
  ));
}

// 구매 내역: 받은 상품(선물 링크 등)을 언제든 다시 보기 — 본인 주문만
async function historyView(c, oid) {
  const { results } = await c.env.DB.prepare(`SELECT o.id, o.product_name, o.qty, o.total, o.created_at,
      (SELECT COUNT(*) FROM stock s WHERE s.order_id = o.id) AS n, (SELECT 1 FROM refunds r WHERE r.order_id = o.id) AS refunded
    FROM orders o WHERE o.guild_id = ? AND o.user_id = ? ORDER BY o.id DESC LIMIT 25`).bind(c.gid, c.uid).all();
  const withItems = results.filter((o) => o.n > 0);
  const pick = oid ? results.find((o) => o.id === oid) : null;
  let body = null;
  if (pick) {
    const { results: items } = await c.env.DB.prepare('SELECT content FROM stock WHERE order_id = ? ORDER BY id').bind(pick.id).all();
    const all = items.map((x) => x.content);
    let shown = [], len = 0;
    for (const x of all) { if (len + x.length > 3200) break; shown.push(x); len += x.length + 1; }
    body = [
      text(`**${esc(pick.product_name)}** ${pick.qty}개\n-# ${won(pick.total)}에 구매했어요 (${ts(pick.created_at)})`),
      !all.length ? text('-# 아직 받으신 상품이 없어요. 준비되면 DM과 이곳에 보여드려요') : text('```\n' + shown.join('\n').replace(/```/g, "'''") + '\n```'),
      shown.length < all.length ? text(`-# ${all.length - shown.length}개는 너무 길어 줄였어요. 전부 보시려면 웹 상점 구매 내역에서 확인하실 수 있어요`) : null,
    ];
  }
  const view = container('sky',
    text(head('receipt', '구매 내역', '받으신 상품을 다시 보실 수 있어요. 본인에게만 보여요')),
    sep(),
    body || text(results.length ? results.slice(0, 8).map((o) => `> ${esc(o.product_name)} ${o.qty}개 — ${won(o.total)} (${o.refunded ? '환불됨' : o.n ? `${o.n}개 받으셨어요` : '준비 중이에요'})\n-# 구매시각: ${ts(o.created_at, 'R')}`).join('\n') : '-# 아직 구매하신 내역이 없어요'),
    withItems.length ? row(select('vm:histo', '주문을 골라 상품 보기', withItems.slice(0, 25).map((o) => ({
      label: `${o.product_name}`.slice(0, 100), value: o.id, emoji: 'gift', description: `${won(o.total)}에 구매 · ${o.n}개 받으셨어요`,
    })))) : null,
    row(btn('vm:info', '내 정보', 'back')),
  );
  return update(view);
}

/* ───────────── 구매 흐름 ───────────── */
async function buyHome(c, asUpdate) {
  const [cats, all, u] = await Promise.all([categories(c.env, c.gid), products(c.env, c.gid), getUser(c.env, c.gid, c.uid)]);
  const prods = await onSale(c.env, c.gid, all);
  const usable = cats.filter((cat) => prods.some((p) => p.category_id === cat.id));
  const view = container('mint',
    gallery(img(c.env, 'buy')),
    text(head('cart', '구매', '카테고리를 골라주세요')),
    sep(),
    text(rows([['내 잔액', won(u.balance)]])),
    usable.length
      ? row(select('buy:cat', '카테고리 선택', usable.map((cat) => ({
        label: cat.name, value: cat.id, emoji: cat.emoji || 'folder',
        description: `제품 ${prods.filter((p) => p.category_id === cat.id).length}개`,
      }))))
      : text('-# 판매 중인 제품이 없어요'),
  );
  return asUpdate ? update(view) : reply(view);
}

async function buyCategory(c, catId) {
  const cat = await c.env.DB.prepare('SELECT * FROM categories WHERE id = ? AND guild_id = ?').bind(catId, c.gid).first();
  if (!cat) return update(fail('카테고리를 찾을 수 없어요'));
  const prods = await onSale(c.env, c.gid, await products(c.env, c.gid, catId));
  return update(container('mint',
    text(`### ${catEmoji(cat)} ${esc(cat.name)}\n-# 구매할 제품을 골라주세요`),
    sep(),
    text(prods.map((p) => `> **${esc(p.name)}**\u2003${priceTag(p)} (${stockTag(p.stock, p)})`).join('\n') || '-# 아직 제품이 없어요'),
    prods.length ? row(select('buy:prod', '제품 선택', prods.map((p) => ({
      label: p.name, value: p.id, emoji: p.kk ? 'gift' : 'box', description: p.kk ? '원하는 장식을 검색해서 살 수 있어요' : p.boost ? '내 서버에 부스트를 올려드려요' : `${won(p.price)} (${stockTag(p.stock, p)})`,
    })))) : null,
    row(btn('buy:home', '뒤로', 'back')),
  ));
}

async function buyProduct(c, pid, note) {
  const p = await product(c.env, c.gid, pid);
  if (!p) return update(fail('제품을 찾을 수 없어요'));
  if (p.kk) return kkHome(c, p.category_id, note);
  if (p.boost) return BOOST_ON ? boostHome(c) : mboostHome(c);
  const u = await getUser(c.env, c.gid, c.uid);
  const title = head('box', esc(p.name), esc(p.cat_name));
  const soldOut = p.stock < 1;
  const subbed = soldOut && await isSubscribed(c.env, c.gid, p.id, c.uid);
  return update(container('mint',
    p.image ? section(title, thumb(p.image)) : text(title),
    p.description ? text(esc(p.description)) : null,
    sep(),
    text(rows([['가격', won(p.price)], ['재고', p.banner ? '즉시 발급' : p.auto ? stockTag(p.stock, p) : p.stock > 0 ? `${p.stock}개` : '품절'], ['내 잔액', won(u.balance)]])),
    p.auto && p.realStock < 1 ? text('-# 재고가 없어도 결제하면 바로 준비해서 보내드려요') : null,
    p.banner ? text('-# 결제하면 DM으로 **상단배너 등록하기** 버튼을 보내드려요') : null,
    note ? text(`-# ${note}`) : null,
    sep(),
    soldOut
      ? row(btn(`buy:sub:${p.id}`, subbed ? '입고 알림 취소' : '입고 알림 받기', 'bell'), btn(`buy:cat:${p.category_id}`, '뒤로', 'back'))
      : row(
        btn(`buy:conf:${p.id}:1`, '1개 구매', 'cart'),
        btn(`buy:qty:${p.id}`, '수량 선택', 'edit', { disabled: p.stock < 2 || p.banner }),
        btn(`buy:cat:${p.category_id}`, '뒤로', 'back'),
      ),
  ));
}

async function buyConfirm(c, pid, qty, code) {
  const p = await product(c.env, c.gid, pid);
  if (!p) return update(fail('제품을 찾을 수 없어요'));
  if (p.kk) return kkHome(c, p.category_id);
  if (p.boost) return BOOST_ON ? boostHome(c) : mboostHome(c);
  if (!Number.isInteger(qty) || qty < 1) return update(fail('수량은 1 이상 숫자로 입력해주세요'));
  if (p.banner && qty !== 1) return update(fail('상단배너는 1개씩 구매할 수 있어요'));
  if (qty > p.stock) return update(fail(`재고가 ${p.stock}개 남았어요`, '재고 부족'));
  const cfg = await getConfig(c.env, c.gid);
  const q = await quote(c.env, cfg, c.gid, c.uid, p.price, qty, code, p.fixed);
  const useCode = q.coupon ? q.coupon.code : '';
  const lack = q.total > q.balance;
  return update(container('mint',
    text(head('receipt', '구매 확인', `${esc(p.name)} × ${qty}`)),
    sep(),
    text(rows([...quoteRows(q), ['결제 후 잔액', won(q.balance - q.total)]])),
    q.couponErr ? text(`-# 쿠폰: ${q.couponErr}`) : null,
    lack ? text(`-# 잔액이 ${won(q.total - q.balance)} 부족해요`) : null,
    sep(),
    row(
      lack ? btn('vm:charge', '충전하기', 'coin') : btn(`buy:pay:${p.id}:${qty}${useCode ? `:${useCode}` : ''}`, '결제하기', 'check'),
      btn(`buy:cpn:${p.id}:${qty}`, useCode ? '쿠폰 변경' : '쿠폰 적용', 'receipt'),
      btn(`buy:prod:${p.id}`, '취소', 'back'),
    ),
  ));
}

// 실제 결제 처리 (쿠폰 확보 → 잔액 차감 → 주문 생성 → 재고 확보)
export async function purchase(env, gid, uid, pid, qty, code, opts = {}) {
  const { withPayLock } = await import('./store.js');
  return withPayLock(env, gid, uid, () => purchaseNow(env, gid, uid, pid, qty, code, opts));
}
export async function purchaseNow(env, gid, uid, pid, qty, code, opts = {}) {
  const p = await product(env, gid, pid);
  if (!p) return { error: '제품을 찾을 수 없어요' };
  if (p.kk) return { error: '선택장식은 장식을 검색해서 구매해주세요' };
  if (p.boost) return { error: '서버 부스트는 자판기에서 개수를 골라 구매해주세요' };
  if (p.banner && qty !== 1) return { error: '상단배너는 1개씩 구매할 수 있어요' };
  if (p.stock < qty) return { error: p.auto ? `한 번에 최대 ${p.stock}개까지 살 수 있어요` : `재고가 ${p.stock}개 남았어요` };
  const cfg = await getConfig(env, gid);
  if ((cfg.hiddenProducts || []).includes(p.id)) return { error: '판매가 중지된 제품이에요' };
  const q = await quote(env, cfg, gid, uid, opts.unitPrice ?? p.price, qty, opts.reseller ? null : code, p.fixed);
  if (opts.reseller) Object.assign(q, { tier: null, tierDisc: 0, coupon: null, couponDisc: 0, couponErr: null, total: q.sub }); // 리셀러 가격 (등급 · 쿠폰 없음)
  if (code && q.couponErr) return { error: `쿠폰: ${q.couponErr}` };
  const cp = q.coupon?.code;
  if (cp && !(await claimCoupon(env, gid, cp))) return { error: '쿠폰이 방금 모두 사용됐어요' };
  const total = q.total;
  await ensureUser(env, gid, uid).run();
  const paid = await env.DB.prepare(
    'UPDATE users SET balance = balance - ?, total_spent = total_spent + ? WHERE guild_id = ? AND user_id = ? AND balance >= ?')
    .bind(total, total, gid, uid, total).run();
  if (paid.meta.changes !== 1) {
    if (cp) await releaseCoupon(env, gid, cp);
    return { error: '잔액이 부족해요' };
  }

  const order = await env.DB.prepare(
    'INSERT INTO orders (guild_id, user_id, product_id, product_name, qty, total, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(gid, uid, pid, p.name, qty, total, now()).first();
  if (p.banner) { // 상단배너: 재고 대신 등록권 발급
    if (cp) await recordCouponUse(env, gid, cp, uid, order.id);
    const bannerId = await issueBanner(env, gid, uid, order.id, p.bannerDays);
    const u = await getUser(env, gid, uid);
    return { order: { id: order.id, qty, total }, product: p, items: [], banner: { id: bannerId, days: p.bannerDays }, balance: u.balance, quote: q, cfg, spentBefore: q.spent, spentAfter: u.total_spent };
  }
  await env.DB.prepare(
    'UPDATE stock SET order_id = ? WHERE id IN (SELECT id FROM stock WHERE product_id = ? AND order_id IS NULL ORDER BY id LIMIT ?)')
    .bind(order.id, pid, qty).run();
  const { results: items } = await env.DB.prepare('SELECT content FROM stock WHERE order_id = ? ORDER BY id').bind(order.id).all();

  let autoRec = null;
  if (items.length < qty && p.auto) { // 랜덤장식: 모자란 만큼 바로 구매
    const unit = Math.floor(total / qty);
    const r = await autoFulfill(env, gid, uid, order.id, qty - items.length, unit, pid);
    if (!r.error) autoRec = r.rec;
    else if (!(await kvGet(env, `auto:warn:${gid}`))) { // 관리자에게 알림 (1시간에 한 번)
      await kvSet(env, `auto:warn:${gid}`, '1', 3600);
      await adminLog(env, await getConfig(env, gid), null, `${p.name} 자동 구매 실패`, `재고가 모자란 주문을 처리하지 못했어요\n-# ${esc(r.error)}`).catch(() => {});
    }
  }
  if (items.length < qty && !autoRec) { // 동시 구매로 재고가 모자라면 되돌림
    await env.DB.batch([
      env.DB.prepare('UPDATE stock SET order_id = NULL WHERE order_id = ?').bind(order.id),
      env.DB.prepare('UPDATE users SET balance = balance + ?, total_spent = total_spent - ? WHERE guild_id = ? AND user_id = ?').bind(total, total, gid, uid),
      env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(order.id),
    ]);
    if (cp) await releaseCoupon(env, gid, cp);
    return { error: p.auto ? '지금은 재고를 준비할 수 없어요. 잠시 후 다시 시도해주세요' : '방금 재고가 소진됐어요. 다시 시도해주세요' };
  }
  if (cp) await recordCouponUse(env, gid, cp, uid, order.id);
  let list = items.map((r) => r.content), autoPending = 0, autoRefund = 0;
  if (autoRec) {
    const w = await waitRestock(env, autoRec, 15000);
    if (w.status === 'pending' && (opts.reseller || await markLate(env, autoRec))) autoPending = autoRec.qty; // API 주문은 DM 대신 조회로
    if (w.refund) autoRefund = w.refund;
    list = (await env.DB.prepare('SELECT content FROM stock WHERE order_id = ? ORDER BY id').bind(order.id).all()).results.map((r) => r.content);
    if (!list.length && !autoPending) return { error: '지금은 재고를 준비할 수 없어 결제 금액을 돌려드렸어요' };
  }
  const u = await getUser(env, gid, uid);
  return { order: { id: order.id, qty, total }, product: p, items: list, autoPending, autoRefund, balance: u.balance, quote: q, cfg, spentBefore: q.spent, spentAfter: u.total_spent };
}

function deliveryView(env, res, guildName, gid) {
  const joined = res.items.join('\n');
  const asFile = joined.length > 3000;
  return {
    asFile,
    file: asFile ? [{ name: `order-${res.order.id}.txt`, data: joined }] : undefined,
    view: container('mint',
      gallery(img(env, 'done')),
      text(head('gift', '구매 완료', esc(guildName || 'A+ DECO'))),
      sep(),
      text(`**${esc(res.product.name)}** × ${res.order.qty}`),
      !res.items.length ? text('-# 상품을 준비하고 있어요') : asFile ? fileBlock(`order-${res.order.id}.txt`) : text('```\n' + joined.replace(/```/g, "'''") + '\n```'),
      res.autoPending ? text(`-# 나머지 ${res.autoPending}개는 준비되는 대로 DM으로 보내드려요`) : null,
      res.autoRefund ? text(`-# 일부를 준비하지 못해 ${won(res.autoRefund)}을 잔액으로 돌려드렸어요`) : null,
      sep(),
      text(`-# 주문번호 ${res.order.id}번, ${won(res.order.total)} 결제, 남은 잔액 ${won(res.balance)} (${ts(now())})`),
      row(btn(`rv:w:${gid}:${res.order.id}`, '후기 작성', 'star')),
    ),
  };
}

// 결제 후 처리 (디스코드·웹 공통): DM 전달 · 구매 로그 · 등급 · 재고 패널
// 구매 로그 모양 (자판기 · 부스트 공통)
export function purchaseLogView(user, product, total, source, orderId, extra = [], tail = '') {
  return container('mint',
    section(`${head('cart', '구매 완료')}\n<@${user.id}>`, thumb(avatarUrl(user))),
    sep(),
    text(rows([['제품', esc(product)], ['금액', won(total)], ...extra])),
    sep(),
    text(`-# 구매 로그 · ${source} · 주문 #${orderId} · ${ts(now())}${tail}`),
  );
}

export async function completePurchase(env, ctx, gid, user, res, source = '디스코드', opts = {}) {
  const guild = await rest(env, 'GET', `/guilds/${gid}`).catch(() => null);
  const d = res.banner ? { view: await bannerIssuedView(env, gid, res.banner.id) } : deliveryView(env, res, guild?.name, gid);
  const upTier = await onSpentChanged(env, res.cfg, gid, user.id, res.spentBefore, res.spentAfter, guild?.name).catch(() => null);
  let dmOk = opts.dm !== false;
  if (dmOk) try {
    await sendDM(env, user.id, msg(d.view), d.file);
  } catch { dmOk = false; }
  const tail = opts.dm === false || dmOk ? '' : ' · DM 실패';
  await purchaseLog(env, res.cfg, { user, product: res.product.name, qty: res.order.qty, total: res.order.total, source, oid: res.order.id,
    tail: `${res.quote.tierDisc ? ` · 등급 할인 -${won(res.quote.tierDisc)}` : ''}${res.quote.couponDisc ? ` · 쿠폰 ${res.quote.coupon.code}` : ''}${tail}` },
  purchaseLogView(user, `${res.product.name} × ${res.order.qty}`, res.order.total, source, res.order.id, [
    res.quote.tierDisc ? ['등급 할인', `-${won(res.quote.tierDisc)} (${esc(res.quote.tier.name)})`] : null,
    res.quote.couponDisc ? ['쿠폰', `-${won(res.quote.couponDisc)} (${res.quote.coupon.code})`] : null], tail));
  ctx.waitUntil(refreshPanels(env, gid, 'stock').catch(() => {}));
  return { dmOk, upTier, delivery: d };
}

function buyPay(c, pid, qty, code) {
  return c.defer(async () => {
    const res = await purchase(c.env, c.gid, c.uid, pid, qty, code);
    if (res.busy) return msg(busyView()); // 먼저 누른 주문이 처리 중
    if (res.error) return msg(fail(res.error, '구매 실패'));
    const { dmOk, upTier, delivery: d } = await completePurchase(c.env, c.ctx, c.gid, c.user, res);
    if (dmOk) {
      return msg(container('mint',
        gallery(img(c.env, 'done')),
        text(head('check', '구매 완료', res.banner ? 'DM으로 상단배너 등록 버튼을 보냈어요' : 'DM으로 제품을 보냈어요')),
        sep(),
        text(rows([['제품', `${esc(res.product.name)} × ${res.order.qty}`], ['결제 금액', won(res.order.total)], ['남은 잔액', won(res.balance)]])),
        upTier ? text(`-# 축하해요! ${esc(upTier.name)} 등급이 되셨어요. 앞으로 ${upTier.discount}% 할인받으세요`) : null,
      ));
    }
    // DM이 막혀 있으면 여기서 바로 전달
    return { ...msg(d.view), _files: d.file };
  }, { pending: ordering() });
}

/* ───────────── 후기 ───────────── */
async function reviewOpen(c, gid, oid) {
  const o = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ? AND guild_id = ? AND user_id = ?').bind(oid, gid, c.uid).first();
  if (!o) return reply(fail('주문을 찾을 수 없어요'));
  if (o.reviewed) return reply(fail('이미 후기를 작성했어요'));
  return modal(`rv:m:${gid}:${oid}`, '구매 후기',
    modalSelect('stars', '별점', [5, 4, 3, 2, 1].map((n) => ({ label: '★'.repeat(n) + '☆'.repeat(5 - n), value: n, default: n === 5 }))),
    input('content', '후기 내용', { style: 2, placeholder: '사용해보니 어땠나요?', max: 500, min: 2 }),
  );
}

async function reviewSubmit(c, gid, oid) {
  const o = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ? AND guild_id = ? AND user_id = ?').bind(oid, gid, c.uid).first();
  if (!o) return reply(fail('주문을 찾을 수 없어요'));
  const r = await c.env.DB.prepare('UPDATE orders SET reviewed = 1 WHERE id = ? AND reviewed = 0').bind(oid).run();
  if (r.meta.changes !== 1) return reply(fail('이미 후기를 작성했어요'));
  const stars = Math.min(5, Math.max(1, parseInt([].concat(c.fields.stars)[0], 10) || 5));
  await saveReview(c.env, gid, o, c.uid, stars, String(c.fields.content || '').trim().slice(0, 500));
  const cfg = await getConfig(c.env, gid);
  const { reviewLog } = await import('./logimg.js');
  await reviewLog(c.env, cfg, { user: c.user, stars, content: String(c.fields.content || ''), product: o.product_name }, container('pink',
    section(`${head('star', '구매 후기')}\n${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`, thumb(avatarUrl(c.user))),
    sep(),
    text(`> ${esc(c.fields.content).replace(/\n/g, '\n> ')}`),
    text(`-# 후기 로그 · ${esc(o.product_name)} · <@${c.uid}> · ${ts(now(), 'D')}`),
    gallery(img(c.env, 'review')),
  ));
  return reply(ok('소중한 후기 감사해요', '후기 등록 완료'));
}

/* ───────────── /자판기설정 ───────────── */
const SETTINGS_MENU = [
  ['vs:logs', '로그채널', 'log', '관리자, 구매, 후기, 충전, 입고 로그를 보낼 채널이에요'],
  ['vs:account', '계좌설정', 'bank', '입금받을 계좌'],
  ['vs:products', '상품설정', 'box', '카테고리와 제품, 재고를 관리해요'],
  ['vs:etc', '기타설정', 'gear', '충전 금액과 만료 시간, 공지를 정해요'],
  ['vs:apk', 'APK 연동', 'key', '자동충전 앱 연동 키'],
  ['vs:bal', '잔액 관리', 'wallet', '유저 잔액을 지급하거나 차감해요'],
  ['pk:coupons', '쿠폰', 'receipt', '할인 쿠폰을 만들거나 삭제해요'],
  ['pk:tiers', '등급', 'crown', '누적 구매 등급과 할인을 정해요'],
  ['pk:blacklist', '블랙리스트', 'lock', '이용 제한'],
  ['pk:deps', '입금자명', 'edit', '고정된 입금자명 변경'],
  ['vs:kk', '선택장식', 'gift', '킹콩 API 연동과 마진을 설정해요'],
  ['bns:home', '상단배너', 'rocket', '배너 카테고리와 접두사, 가격을 정해요'],
  ['bsts:home', '서버 부스트', 'rocket', '부스트 계정과 패키지, 가격을 정해요'],
  ['ais:home', 'AI 상담원', 'spark', '켜기와 끄기, 모델, 추가 안내를 설정해요'],
].map(([value, label, emoji, description]) => ({ value, label, emoji, description }));

async function settingsHome(c, asUpdate) {
  const cfg = await getConfig(c.env, c.gid);
  const [cats, prods] = await Promise.all([categories(c.env, c.gid), products(c.env, c.gid)]);
  const logCount = Object.values(cfg.logs).filter(Boolean).length;
  const view = container('sky',
    gallery(img(c.env, 'settings')),
    text(head('gear', '자판기 설정', 'A+ DECO 관리자 전용')),
    sep(),
    text(rows([
      ['로그채널', `${logCount}/${LOGS.length}`],
      ['계좌', cfg.account.number ? `${esc(cfg.account.bank)} ${esc(cfg.account.number)}` : '미설정'],
      ['상품', `카테고리 ${cats.length} · 제품 ${prods.length}`],
      ['충전', `최소 ${won(cfg.minCharge)} · 만료 ${cfg.chargeExpire}분`],
    ])),
    sep(),
    row(select('vs:menu', '설정할 항목을 골라주세요', SETTINGS_MENU)),
  );
  return asUpdate ? update(view) : reply(view);
}

// 입고 알림 (입고 로그 채널 + 알림 역할 멘션)
export async function restockLog(env, cfg, gid, pid, added) {
  const p = await product(env, gid, pid);
  if (!p || !cfg.logs.restock) return;
  const role = cfg.restockRole;
  const title = `${head('gift', '입고 알림', esc(p.cat_name))}`;
  await sendLog(env, cfg, 'restock', container('mint',
    role ? text(`<@&${role}>`) : null,
    p.image ? section(title, thumb(p.image)) : text(title),
    sep(),
    text(rows([['제품', `${esc(p.name)}`], ['입고', `+${added}개`], ['현재 재고', `${p.stock}개`], ['가격', won(p.price)]])),
    sep(),
    text(`-# 입고 로그 · ${ts(now())}`),
    row(btn('vm:buy', '지금 구매하기', 'cart')),
  ), undefined, role ? { roles: [role] } : undefined);
}

const LOGS = [['admin', '관리자 로그'], ['purchase', '구매 로그'], ['review', '후기 로그'], ['charge', '충전 로그'], ['restock', '입고 로그']];

async function logsView(c) {
  const cfg = await getConfig(c.env, c.gid);
  return update(container('sky',
    text(head('log', '로그채널', '비우면 해당 로그를 보내지 않아요')),
    sep(),
    text(LOGS.map(([k, n]) => `> ${n}\u2003${cfg.logs[k] ? `<#${cfg.logs[k]}>` : '**미설정**'}`).join('\n') +
      `\n> 입고 알림 역할\u2003${cfg.restockRole ? `<@&${cfg.restockRole}>` : '**없음**'}`),
    LOGS.map(([k, n]) => row(channelSelect(`vs:log:${k}`, `${n} 채널`, cfg.logs[k]))),
    row(roleSelect('vs:restockrole', '입고 알림 역할 (입고 로그에서 멘션)', cfg.restockRole)),
    row(btn('vs:home', '뒤로', 'back')),
  ));
}

async function productsAdmin(c) {
  const [cats, prods] = await Promise.all([categories(c.env, c.gid), products(c.env, c.gid)]);
  const lines = cats.map((cat) => {
    const list = prods.filter((p) => p.category_id === cat.id);
    return `${catEmoji(cat)} **${esc(cat.name)}**\n` +
      (list.length ? list.map((p) => `-# #${p.id} ${esc(p.name)} · ${priceTag(p)} · ${stockTag(p.stock, p)}`).join('\n') : '-# 제품 없음');
  });
  return update(container('sky',
    text(head('box', '상품설정', `카테고리 ${cats.length} · 제품 ${prods.length}`)),
    sep(),
    text(lines.join('\n\n') || '-# 카테고리를 먼저 추가해주세요'),
    sep(),
    row(btn('vs:catadd', '카테고리 추가', 'plus'), btn('vs:catdel', '카테고리 삭제', 'minus', { disabled: !cats.length })),
    row(btn('vs:prodadd', '제품 추가', 'plus', { disabled: !cats.length }), btn('vs:proddel', '제품 삭제', 'minus', { disabled: !prods.length }), btn('vs:stock', '재고 추가', 'list', { disabled: !prods.length })),
    row(btn('vs:home', '뒤로', 'back')),
  ));
}

async function pickView(c, title, desc, id, options) {
  return update(container('sky',
    text(`### ${title}\n-# ${desc}`),
    sep(),
    options.length ? row(select(id, '선택', options)) : text('-# 항목이 없어요'),
    row(btn('vs:products', '뒤로', 'back')),
  ));
}
const catOptions = (cats) => cats.map((cat) => ({ label: cat.name, value: cat.id, emoji: cat.emoji || 'folder' }));
const prodOptions = (prods, noKK) => prods.filter((p) => !(noKK && (p.kk || p.banner || p.boost))).map((p) => ({ label: p.name, value: p.id, emoji: 'box', description: `${p.cat_name} · ${priceTag(p)} · ${stockTag(p.stock, p)}` }));

function apkView(c, cfgKey) {
  const base = baseUrl(c.env);
  return update(container('butter',
    text(head('key', 'APK 자동충전 연동', '입금 알림을 받는 폰에 앱을 설치하고 아래 값을 입력하세요')),
    sep(),
    text(`**서버 주소**\n\`\`\`\n${base}\n\`\`\`\n**연동 키**\n\`\`\`\n${cfgKey}\n\`\`\``),
    text('-# 키가 노출되면 재발급하세요. 재발급하면 앱에도 새 키를 넣어야 해요'),
    sep(),
    row(linkBtn(`${base}/app/aplus-deco-deposit.apk`, 'APK 다운로드', 'rocket'), btn('vs:apkregen', '키 재발급', 'key'), btn('vs:home', '뒤로', 'back')),
  ));
}

async function getApiKey(env, gid, regen = false) {
  const cur = await env.DB.prepare('SELECT api_key FROM api_keys WHERE guild_id = ?').bind(gid).first();
  if (cur && !regen) return cur.api_key;
  const key = 'deco_' + randomKey(32);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM api_keys WHERE guild_id = ?').bind(gid),
    env.DB.prepare('INSERT INTO api_keys (api_key, guild_id) VALUES (?, ?)').bind(key, gid),
  ]);
  return key;
}

const int = (v) => {
  const n = parseInt(String(v ?? '').replace(/[,\s원]/g, ''), 10);
  return Number.isFinite(n) ? n : NaN;
};

async function settings(c, [, act, a1]) {
  const { env, gid } = c;
  switch (act) {
    case 'home': return settingsHome(c, true);
    case 'logs': return logsView(c);
    case 'log': {
      const val = c.values?.[0] || null;
      const cfg = await setConfig(env, gid, (cf) => { cf.logs[a1] = val; });
      await adminLog(env, cfg, c.uid, '로그채널 변경', `${LOGS.find(([k]) => k === a1)?.[1]} → ${val ? `<#${val}>` : '해제'}`);
      return logsView(c);
    }
    case 'restockrole': {
      const val = c.values?.[0] || null;
      const cfg = await setConfig(env, gid, (cf) => { cf.restockRole = val; });
      await adminLog(env, cfg, c.uid, '입고 알림 역할 변경', val ? `<@&${val}>` : '해제');
      return logsView(c);
    }
    case 'account': {
      const cfg = await getConfig(env, gid);
      return modal('vs:accountm', '계좌설정',
        input('holder', '예금주', { value: cfg.account.holder, max: 30 }),
        input('number', '계좌번호', { value: cfg.account.number, max: 40, placeholder: '숫자와 - 만 입력' }),
        input('bank', '은행명', { value: cfg.account.bank, max: 20, placeholder: '예) 카카오뱅크' }));
    }
    case 'accountm': {
      const f = c.fields;
      const cfg = await setConfig(env, gid, (cf) => { cf.account = { holder: f.holder.trim(), number: f.number.trim(), bank: f.bank.trim() }; });
      await adminLog(env, cfg, c.uid, '계좌 변경', `${esc(f.bank)} ${code(f.number)} ${esc(f.holder)}`);
      return settingsHome(c, true);
    }
    case 'products': return productsAdmin(c);
    case 'catadd':
      return modal('vs:catm', '카테고리 추가',
        input('name', '이름', { max: 40 }),
        input('emoji', '이모지', { required: false, max: 60, placeholder: '🍓 또는 <:이름:ID> (선택)' }),
        input('desc', '설명', { required: false, max: 80 }));
    case 'catm': {
      const f = c.fields;
      await env.DB.prepare('INSERT INTO categories (guild_id, name, emoji, description, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(gid, f.name.trim(), f.emoji?.trim() || null, f.desc?.trim() || null, now()).run();
      await adminLog(env, await getConfig(env, gid), c.uid, '카테고리 추가', esc(f.name));
      return productsAdmin(c);
    }
    case 'catdel':
      return pickView(c, `${e('minus')} 카테고리 삭제`, '안에 있는 제품과 재고도 함께 삭제돼요', 'vs:catdelsel', catOptions(await categories(env, gid)));
    case 'catdelsel': {
      const id = int(c.values[0]);
      const cat = await env.DB.prepare('SELECT name FROM categories WHERE id = ? AND guild_id = ?').bind(id, gid).first();
      if (cat) {
        await env.DB.batch([
          env.DB.prepare('DELETE FROM stock WHERE order_id IS NULL AND product_id IN (SELECT id FROM products WHERE category_id = ?)').bind(id),
          env.DB.prepare('DELETE FROM products WHERE category_id = ?').bind(id),
          env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id),
        ]);
        await adminLog(env, await getConfig(env, gid), c.uid, '카테고리 삭제', esc(cat.name));
      }
      return productsAdmin(c);
    }
    case 'prodadd':
      return pickView(c, `${e('plus')} 제품 추가`, '제품을 넣을 카테고리를 골라주세요', 'vs:prodcat', catOptions(await categories(env, gid)));
    case 'prodcat':
      return modal(`vs:prodm:${int(c.values[0])}`, '제품 추가',
        input('name', '제품명', { max: 60 }),
        input('price', '가격 (원)', { max: 10, placeholder: '예) 5000' }),
        input('desc', '설명', { style: 2, required: false, max: 300 }),
        input('image', '이미지 URL', { required: false, max: 300, placeholder: 'https://... (선택)' }));
    case 'prodm': {
      const f = c.fields;
      const price = int(f.price);
      if (!(price >= 0)) return update(fail('가격은 숫자로 입력해주세요'));
      const img2 = /^https?:\/\//.test(f.image?.trim() || '') ? f.image.trim() : null;
      const cat = await env.DB.prepare('SELECT id FROM categories WHERE id = ? AND guild_id = ?').bind(int(a1), gid).first();
      if (!cat) return update(fail('카테고리를 찾을 수 없어요'));
      await env.DB.prepare('INSERT INTO products (guild_id, category_id, name, price, description, image, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(gid, cat.id, f.name.trim(), price, f.desc?.trim() || null, img2, now()).run();
      await adminLog(env, await getConfig(env, gid), c.uid, '제품 추가', `${esc(f.name)} · ${won(price)}`);
      return productsAdmin(c);
    }
    case 'proddel':
      return pickView(c, `${e('minus')} 제품 삭제`, '남은 재고도 함께 삭제돼요', 'vs:proddelsel', prodOptions(await products(env, gid)));
    case 'proddelsel': {
      const id = int(c.values[0]);
      const p = await env.DB.prepare('SELECT name FROM products WHERE id = ? AND guild_id = ?').bind(id, gid).first();
      if (p) {
        await env.DB.batch([
          env.DB.prepare('DELETE FROM stock WHERE product_id = ? AND order_id IS NULL').bind(id),
          env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id),
        ]);
        await adminLog(env, await getConfig(env, gid), c.uid, '제품 삭제', esc(p.name));
      }
      return productsAdmin(c);
    }
    case 'stock':
      return pickView(c, `${e('list')} 재고 추가`, '재고를 넣을 제품을 골라주세요', 'vs:stocksel', prodOptions(await products(env, gid), true));
    case 'stocksel':
      return modal(`vs:stockm:${int(c.values[0])}`, '재고 추가',
        input('items', '재고 (한 줄에 1개)', { style: 2, max: 4000, placeholder: 'CODE-AAAA-1111\nCODE-BBBB-2222' }));
    case 'stockm': {
      const p = await env.DB.prepare('SELECT id, name FROM products WHERE id = ? AND guild_id = ?').bind(int(a1), gid).first();
      if (!p) return update(fail('제품을 찾을 수 없어요'));
      const lines = c.fields.items.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      for (let i = 0; i < lines.length; i += 50) {
        await env.DB.batch(lines.slice(i, i + 50).map((l) => env.DB.prepare('INSERT INTO stock (product_id, content) VALUES (?, ?)').bind(p.id, l)));
      }
      const cfg = await getConfig(env, gid);
      await adminLog(env, cfg, c.uid, '재고 추가', `${esc(p.name)} +${lines.length}개`);
      if (lines.length) await restockLog(env, cfg, gid, p.id, lines.length);
      if (lines.length) await markRestock(env, gid, p.id);
      c.ctx.waitUntil(refreshPanels(env, gid, 'stock').catch(() => {}));
      return productsAdmin(c);
    }
    case 'etc': {
      const cfg = await getConfig(env, gid);
      return modal('vs:etcm', '기타설정',
        input('min', '최소 충전 금액 (원)', { value: cfg.minCharge, max: 10 }),
        input('max', '최대 충전 금액 (원)', { value: cfg.maxCharge, max: 10 }),
        input('expire', '충전 신청 만료 (분)', { value: cfg.chargeExpire, max: 4 }),
        input('notice', '공지', { style: 2, required: false, value: cfg.notice, max: 2000 }));
    }
    case 'etcm': {
      const f = c.fields;
      const min = int(f.min), max = int(f.max), exp = int(f.expire);
      if (!(min >= 1) || !(max >= min) || !(exp >= 5 && exp <= 1440)) {
        return update(fail('금액은 1원 이상(최대 ≥ 최소), 만료는 5~1440분으로 입력해주세요'));
      }
      const cfg = await setConfig(env, gid, (cf) => { cf.minCharge = min; cf.maxCharge = max; cf.chargeExpire = exp; cf.notice = f.notice || ''; });
      await adminLog(env, cfg, c.uid, '기타설정 변경', `최소 ${won(min)} · 최대 ${won(max)} · 만료 ${exp}분`);
      return settingsHome(c, true);
    }
    case 'kk': return kkAdmin(c);
    case 'kkset': return kkAdmin(c, true);
    case 'kkm': return kkAdminSave(c);
    case 'apk': return apkView(c, await getApiKey(env, gid));
    case 'apkregen': {
      const key = await getApiKey(env, gid, true);
      await adminLog(env, await getConfig(env, gid), c.uid, 'APK 연동 키 재발급');
      return apkView(c, key);
    }
    case 'bal':
      return modal('vs:balm', '잔액 관리',
        input('user', '유저 ID', { max: 20, placeholder: '우클릭 → ID 복사' }),
        input('amount', '변경 금액 (원)', { max: 12, placeholder: '추가 5000 / 차감 -5000' }),
        input('reason', '사유', { required: false, max: 100 }));
    case 'balm': {
      const uid = (c.fields.user.match(/\d{17,20}/) || [])[0];
      const amt = int(c.fields.amount);
      if (!uid || !Number.isFinite(amt) || amt === 0) return update(fail('유저 ID와 금액을 확인해주세요'));
      await ensureUser(env, gid, uid).run();
      const { adjustBalance } = await import('./audit.js');
      await adjustBalance(env, gid, uid, amt, c.uid, c.fields.reason);
      const u = await getUser(env, gid, uid);
      await adminLog(env, await getConfig(env, gid), c.uid, '잔액 변경',
        `<@${uid}> ${amt > 0 ? '+' : ''}${won(amt)} → \`${won(u.balance)}\`${c.fields.reason ? `\n-# ${esc(c.fields.reason)}` : ''}`);
      return update(container('mint',
        text(`### ${e('check')} 잔액 변경 완료`),
        text(`<@${uid}> ${amt > 0 ? '+' : ''}${won(amt)}\n${e('wallet')} 현재 잔액 \`${won(u.balance)}\``),
        row(btn('vs:home', '설정으로', 'back'))));
    }
  }
  return update(fail('알 수 없는 메뉴예요'));
}

/* ───────────── 라우터 ───────────── */
export async function handleVending(c) {
  const parts = c.args;
  const [ns, act, a1, a2] = parts;
  if (ns === 'vm') {
    if (act === 'notice') return noticeView(c);
    if (act === 'products') return productsView(c);
    if (act === 'buy') return buyHome(c, false);
    if (act === 'charge') return chargeHome(c);
    if (act === 'info') {
      const d = await infoView(c);
      return c.i.message?.flags & 64 ? { type: 7, data: { ...d.data, flags: d.data.flags & ~64 } } : d; // 구매 내역에서 돌아올 때는 같은 창 갱신
    }
    if (act === 'hist') return historyView(c);
    if (act === 'histo') return historyView(c, int(c.values?.[0]));
  }
  if (ns === 'buy') {
    if (act === 'home') return buyHome(c, true);
    if (act === 'cat') return buyCategory(c, int(a1 ?? c.values?.[0]));
    if (act === 'prod') return buyProduct(c, int(a1 ?? c.values?.[0]));
    if (act === 'qty') return modal(`buy:qtym:${a1}`, '수량 선택', input('qty', '수량', { max: 4, placeholder: '예) 3' }));
    if (act === 'qtym') return buyConfirm(c, int(a1), int(c.fields.qty));
    if (act === 'conf') return buyConfirm(c, int(a1), int(a2));
    if (act === 'pay') return buyPay(c, int(a1), int(a2), c.args[4] || null);
    if (act === 'cpn') return modal(`buy:cpnm:${a1}:${a2}`, '쿠폰 적용', input('code', '쿠폰 코드', { max: 20, placeholder: '예) WELCOME10' }));
    if (act === 'cpnm') return buyConfirm(c, int(a1), int(a2), normCode(c.fields.code));
    if (act === 'sub') {
      const on = await toggleSub(c.env, c.gid, int(a1), c.uid);
      return buyProduct(c, int(a1), on ? '입고되면 DM으로 알려드릴게요' : '입고 알림을 취소했어요');
    }
  }
  if (ns === 'rv') {
    if (act === 'w') return reviewOpen(c, a1, int(a2));
    if (act === 'm') return reviewSubmit(c, a1, int(a2));
  }
  if (ns === 'vs') {
    if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
    return settings(c, parts);
  }
  return null;
}

export const cmdVendingSettings = (c) => settingsHome(c, false);
export { editOriginal };
