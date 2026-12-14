// 웹 상점 + 관리자 대시보드 (디스코드 로그인)
import { rest, sendDM, avatarUrl } from './discord.js';
import { msg, container, text, sep, rows, head, won, ts, now, esc, section, thumb } from './ui.js';
import { getConfig, setConfig, getUser, ensureUser, kvGet, kvSet, kvDel, adminLog, randomKey, sendLog, withPayLock } from './store.js';
import { categories, products, product, purchase, completePurchase, restockLog } from './vending.js';
import { createCharge, cancelCharge, approveCharge, rejectCharge } from './charge.js';
import { refreshPanels } from './live.js';
import { saveReview, ratings, listReviews, allReviews, maskName, reviewSummary } from './reviews.js';
import { webReseller, adminResellers, adminResellerAction, resellerCfg } from './reseller.js';
import { askAI, aiCfg } from './ai.js';
import { aiSearch, similar, stylist, koNames, indexCoverage, stylistLimit } from './decoai.js';
import { assistant, runProposal, writeCopy, makeBanner, publish, textChannels } from './aiadmin.js';
import { kkSearch, kkQuote, kkPurchase, kkWait, kkCat, markup, sellPrice, isReseller, kkPid, kkPendingOf, decoPage, DECO_CATS, decoCatalog, KK_NAME } from './kk.js';
import { boostPurchase, boostWait, boostPendingOf, maxBoosts, countOptions, unitOf, MONTHS } from './boost.js';
import {
  quote, normCode, tierOf, nextTier, tiersOf, isBlacklisted, depositorOf, markRestock,
} from './perks.js';
import APP from './web/app.html';
import LANDING from './web/landing.html';

const COOKIE = 'deco_sess';
const SESSION_TTL = 7 * 86400;
const MEMBER_RECHECK = 5 * 60;
const MANAGE = 0x20n, ADMIN = 0x8n;

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});
const err = (message, status = 400) => json({ error: message }, status);
const guildId = (env) => env.WEB_GUILD_ID;

function cookie(request, name) {
  const m = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}
const setCookie = (name, value, maxAge) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

async function clientSecret(env) {
  return env.DISCORD_CLIENT_SECRET || kvGet(env, 'oauth_client_secret');
}

/* ───────────── 멤버 / 관리자 확인 ───────────── */
async function memberInfo(env, gid, uid) {
  const member = await rest(env, 'GET', `/guilds/${gid}/members/${uid}`).catch(() => null);
  if (!member) return { member: false, admin: false };
  const guild = await rest(env, 'GET', `/guilds/${gid}`).catch(() => null);
  if (!guild) return { member: true, admin: false };
  if (guild.owner_id === uid) return { member: true, admin: true };
  const roles = new Set([gid, ...member.roles]);
  let perms = 0n;
  for (const r of guild.roles || []) if (roles.has(r.id)) perms |= BigInt(r.permissions);
  return { member: true, admin: (perms & ADMIN) === ADMIN || (perms & MANAGE) === MANAGE };
}

async function upsertProfile(env, u) {
  await env.DB.prepare(`INSERT INTO profiles (user_id, name, avatar, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET name = excluded.name, avatar = excluded.avatar, updated_at = excluded.updated_at`)
    .bind(u.id, u.global_name || u.username, u.avatar || null, now()).run();
}

/* ───────────── 세션 ───────────── */
async function session(request, env) {
  const sid = cookie(request, COOKIE);
  if (!sid) return null;
  const raw = await kvGet(env, `sess:${sid}`);
  if (!raw) return null;
  const s = JSON.parse(raw);
  if (now() - (s.checkedAt || 0) > MEMBER_RECHECK) {
    const info = await memberInfo(env, guildId(env), s.user.id);
    if (!info.member) { await kvDel(env, `sess:${sid}`); return null; }
    s.admin = info.admin;
    s.checkedAt = now();
    await kvSet(env, `sess:${sid}`, JSON.stringify(s), SESSION_TTL);
  }
  return { ...s, sid };
}

/* ───────────── 로그인 ───────────── */
async function login(request, env) {
  const url = new URL(request.url);
  if (!(await clientSecret(env))) return new Response('웹 로그인이 아직 설정되지 않았어요 (Client Secret 필요)', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const state = randomKey(24);
  await kvSet(env, `oauth_state:${state}`, '1', 600);
  const q = new URLSearchParams({
    client_id: env.DISCORD_APPLICATION_ID, response_type: 'code', scope: 'identify',
    redirect_uri: `${url.origin}/auth/callback`, state, prompt: 'none',
  });
  const headers = new Headers({ location: `https://discord.com/oauth2/authorize?${q}` });
  headers.append('set-cookie', setCookie('deco_state', state, 600));
  const next = url.searchParams.get('next'); // 로그인 뒤 돌아갈 곳 (이 사이트 안의 주소만)
  if (safeNext(next)) headers.append('set-cookie', setCookie('deco_next', encodeURIComponent(next), 600));
  return new Response(null, { status: 302, headers });
}

const page = (title, body) => new Response(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>A+ DECO</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Pretendard,-apple-system,system-ui,sans-serif;background:linear-gradient(120deg,#5aa8ff,#1d4ff0 55%,#3a7bff);padding:20px}
.c{max-width:400px;background:rgba(255,255,255,.88);border-radius:24px;padding:28px;text-align:center;box-shadow:0 24px 60px rgba(10,40,160,.35)}h1{font-size:20px;color:#0f1c4d}p{color:#4a5680;line-height:1.6}
a{display:inline-block;margin-top:8px;padding:12px 20px;border-radius:14px;background:linear-gradient(135deg,#4f8dff,#2448e8);color:#fff;text-decoration:none;font-weight:700}</style></head>
<body><div class="c"><h1>${title}</h1><p>${body}</p><a href="/">처음으로</a></div></body></html>`, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });

const safeNext = (n) => typeof n === 'string' && /^\/[^/\\]/.test(n) && n.length < 200;

async function callback(request, env) {
  const url = new URL(request.url);
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (url.searchParams.get('error') === 'consent_required') return Response.redirect(`${url.origin}/auth/login?consent=1`, 302);
  if (!code || !state || state !== cookie(request, 'deco_state') || !(await kvGet(env, `oauth_state:${state}`))) {
    return page('로그인 실패', '로그인 요청이 만료됐어요. 다시 시도해주세요.');
  }
  await kvDel(env, `oauth_state:${state}`);
  const tok = await fetch('https://discord.com/api/v10/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.DISCORD_APPLICATION_ID, client_secret: await clientSecret(env),
      grant_type: 'authorization_code', code, redirect_uri: `${url.origin}/auth/callback`,
    }),
  }).then((r) => r.json()).catch(() => null);
  if (!tok?.access_token) return page('로그인 실패', '디스코드 인증에 실패했어요. 다시 시도해주세요.');
  const user = await fetch('https://discord.com/api/v10/users/@me', { headers: { authorization: `Bearer ${tok.access_token}` } }).then((r) => r.json());
  const info = await memberInfo(env, guildId(env), user.id);
  if (!info.member) return page('서버 멤버만 이용할 수 있어요', 'A+ DECO 디스코드 서버에 먼저 들어와 주세요.');
  await upsertProfile(env, user);
  const sid = randomKey(40);
  const s = { user: { id: user.id, username: user.username, global_name: user.global_name, avatar: user.avatar }, admin: info.admin, checkedAt: now() };
  await kvSet(env, `sess:${sid}`, JSON.stringify(s), SESSION_TTL);
  let next = cookie(request, 'deco_next');
  try { next = next ? decodeURIComponent(next) : null; } catch { next = null; }
  const headers = new Headers({ location: safeNext(next) ? next : '/' });
  headers.append('set-cookie', setCookie(COOKIE, sid, SESSION_TTL));
  if (next) headers.append('set-cookie', setCookie('deco_next', '', 0));
  headers.append('set-cookie', setCookie('deco_state', '', 0));
  return new Response(null, { status: 302, headers });
}

async function logout(request, env) {
  const sid = cookie(request, COOKIE);
  if (sid) await kvDel(env, `sess:${sid}`);
  return new Response(null, { status: 302, headers: { location: '/', 'set-cookie': setCookie(COOKIE, '', 0) } });
}

/* ───────────── 유저 API ───────────── */
const userView = (u) => ({ id: u.id, name: u.global_name || u.username, avatar: avatarUrl(u, 128) });

async function me(env, s) {
  const gid = guildId(env);
  const [cfg, u, guild, bl, dep, cnt, pend] = await Promise.all([
    getConfig(env, gid), getUser(env, gid, s.user.id), rest(env, 'GET', `/guilds/${gid}`).catch(() => null),
    isBlacklisted(env, gid, s.user.id), depositorOf(env, gid, s.user.id),
    env.DB.prepare('SELECT COUNT(*) AS n FROM orders WHERE guild_id = ? AND user_id = ?').bind(gid, s.user.id).first(),
    env.DB.prepare("SELECT * FROM charges WHERE guild_id = ? AND user_id = ? AND status = 'pending' AND expires_at > ? ORDER BY id DESC LIMIT 1").bind(gid, s.user.id, now()).first(),
  ]);
  const tier = tierOf(cfg, u.total_spent), nx = nextTier(cfg, u.total_spent);
  return {
    user: userView(s.user), admin: !!s.admin,
    guild: guild ? { name: guild.name, icon: guild.icon ? `https://cdn.discordapp.com/icons/${gid}/${guild.icon}.png?size=128` : null } : null,
    balance: u.balance, totalCharged: u.total_charged, totalSpent: u.total_spent, orders: cnt.n,
    tier: tier && { name: tier.name, discount: tier.discount, min: tier.min },
    nextTier: nx && { name: nx.name, discount: nx.discount, min: nx.min },
    tiers: tiersOf(cfg).map((t) => ({ name: t.name, min: t.min, discount: t.discount })),
    aiOn: aiCfg(cfg).on, accountReady: !!cfg.account.number, account: cfg.account.number && pend ? cfg.account : null, // 계좌는 충전 신청 후에만
    minCharge: cfg.minCharge, maxCharge: cfg.maxCharge, chargeExpire: cfg.chargeExpire,
    notice: cfg.notice || '', depositor: dep, pending: pend, blocked: bl ? (bl.reason || '이용이 제한된 계정이에요') : null,
  };
}

async function shop(env, uid) {
  const gid = guildId(env);
  const [cats, all, cfg, rt] = await Promise.all([categories(env, gid), products(env, gid), getConfig(env, gid), ratings(env, gid)]);
  const hidden = new Set(cfg.hiddenProducts || []);
  const { BOOST_ON } = await import('./boost.js');
  const { mboostOn, mboostCfg } = await import('./mboost.js');
  const boostOk = BOOST_ON || mboostOn(cfg); // 부스트: 토큰 방식 또는 자동 · 대리 지급 (판매 켜진 경우만)
  const prods = all.filter((p) => !hidden.has(p.id) && (boostOk || !p.boost));
  const catIds = new Set(prods.map((p) => p.category_id));
  // 선택장식 '…원부터' (이 사람 기준 가격 · 카탈로그는 10분 캐시)
  let kkFrom = null;
  if (prods.some((p) => p.kk)) {
    try {
      const { decoCatalog, sellPrice, isReseller } = await import('./kk.js');
      const rs = await isReseller(env, gid, uid);
      const list = await decoCatalog(env);
      if (list.length) kkFrom = Math.min(...list.map((i) => sellPrice(cfg, i.price, i.regular, i.cat, rs)));
    } catch { kkFrom = null; }
  }
  // 부스트 카드 '…원부터' (1개 가격 · 판매 중인 기간 중 가장 싼 것)
  let boostFrom = null;
  if (!BOOST_ON && prods.some((p) => p.boost)) {
    const mc = mboostCfg(cfg);
    const ps = [1, 3].filter((m) => mc.open[m]).map((m) => mc.prices[m]);
    boostFrom = ps.length ? Math.min(...ps) : null;
  }
  return {
    kkFrom, boostFrom,
    categories: cats.filter((c) => catIds.has(c.id) || !all.some((p) => p.category_id === c.id)).map((c) => ({ id: c.id, name: c.name, emoji: c.emoji, description: c.description })),
    products: prods.map((p) => ({ id: p.id, category_id: p.category_id, name: p.name, price: p.price, description: p.description, image: p.image, rating: rt.get(p.id) || null, stock: p.auto ? p.realStock : p.stock, ...(p.fixed ? { fixed: true } : {}), ...(p.auto ? { auto: true, maxQty: p.stock } : {}), ...(p.kk ? { kk: true } : {}), ...(p.banner ? { banner: true } : {}), ...(p.boost ? { boost: true } : {}) })),
  };
}

async function userApi(request, env, ctx, path, s) {
  const gid = guildId(env);
  const uid = s.user.id;
  const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
  const url = new URL(request.url);
  const blocked = async () => {
    const bl = await isBlacklisted(env, gid, uid);
    return bl ? err(bl.reason ? `이용이 제한된 계정이에요 · ${bl.reason}` : '이용이 제한된 계정이에요', 403) : null;
  };

  if (path === 'me') return json(await me(env, s));
  if (path === 'shop') return json(await shop(env, uid));

  if (path === 'quote') {
    const p = await product(env, gid, parseInt(body.pid, 10));
    const qty = parseInt(body.qty, 10);
    if (!p) return err('제품을 찾을 수 없어요', 404);
    if (!(qty >= 1)) return err('수량을 확인해주세요');
    const q = await quote(env, await getConfig(env, gid), gid, uid, p.price, qty, body.code ? normCode(body.code) : null, p.fixed);
    return json({
      sub: q.sub, tierDisc: q.tierDisc, tierName: q.tier?.name || null, couponDisc: q.couponDisc,
      coupon: q.coupon ? { code: q.coupon.code, type: q.coupon.type, value: q.coupon.value } : null,
      couponErr: q.couponErr, total: q.total, balance: q.balance, stock: p.stock,
    });
  }

  if (path === 'buy') {
    const b = await blocked(); if (b) return b;
    const pid = parseInt(body.pid, 10), qty = parseInt(body.qty, 10);
    if (!(qty >= 1 && qty <= 1000)) return err('수량을 확인해주세요');
    const res = await purchase(env, gid, uid, pid, qty, body.code ? normCode(body.code) : null);
    if (res.error) return err(res.error);
    await upsertProfile(env, s.user).catch(() => {});
    const done = await completePurchase(env, ctx, gid, s.user, res, '웹');
    return json({
      order: { id: res.order.id, qty: res.order.qty, total: res.order.total, product: res.product.name },
      items: res.items, autoPending: res.autoPending || 0, autoRefund: res.autoRefund || 0, balance: res.balance, dmOk: done.dmOk, banner: res.banner ? { days: res.banner.days } : null,
      upTier: done.upTier ? { name: done.upTier.name, discount: done.upTier.discount } : null,
    });
  }

  // 선택장식: 킹콩 카탈로그 검색 → 가격(공급가 + 마진) → 결제
  if (path === 'kk/search') {
    const cfg = await getConfig(env, gid);
    try {
      const items = await kkSearch(env, String(body.q || '').trim(), 24);
      const rs = await isReseller(env, gid, uid);
      return json(items.map((i) => ({ sku: i.sku, name: i.name, category: kkCat(i.category), image: i.image || '', price: sellPrice(cfg, i.price, i.regular_price, i.category, rs) })));
    } catch (e) { return err(e.data?.err || '장식 목록을 불러오지 못했어요', 502); }
  }
  // 웹 장식 상점: 킹콩 전체 목록 진열
  if (path === 'deco/catalog') {
    const cfg = await getConfig(env, gid);
    const p = url.searchParams;
    const cat = DECO_CATS.includes(p.get('cat')) ? p.get('cat') : 'all';
    const qq = (p.get('q') || '').slice(0, 80).trim();
    const offset = Math.max(0, parseInt(p.get('offset'), 10) || 0), limit = Math.min(60, Math.max(1, parseInt(p.get('limit'), 10) || 40));
    const reseller = await isReseller(env, gid, uid);
    try {
      const base = await decoPage(env, cfg, { cat, q: '', sort: p.get('sort') || 'shop', offset: qq ? 0 : offset, limit: qq ? 1 : limit, reseller });
      // 검색어가 있으면 AI 의미 검색 (색인이 충분할 때) · 아니면 이름 검색
      if (qq && env.AI && aiCfg(cfg).on && (await indexCoverage(env)) >= Math.min(50, Math.ceil(base.counts.all * 0.5))) {
        try {
          const r = await aiSearch(env, cfg, qq, { cat, limit, offset, reseller });
          return json({ ...r, counts: base.counts, ai: true });
        } catch (e) { console.log('ai search', e.message); }
      }
      const r = qq ? await decoPage(env, cfg, { cat, q: qq, sort: p.get('sort') || 'shop', offset, limit, reseller }) : base;
      const ko = await koNames(env);
      return json({ ...r, items: r.items.map((i) => ({ ...i, ko: ko.get(i.sku) || null })) });
    } catch (e) { return err('장식 목록을 불러오지 못했어요. 잠시 후 다시 시도해주세요', 502); }
  }
  if (path === 'deco/similar') {
    try { return json(await similar(env, await getConfig(env, gid), String(url.searchParams.get('sku') || ''), 8, await isReseller(env, gid, uid))); } catch { return json([]); }
  }
  if (path === 'deco/stylist' && request.method === 'POST') {
    const cfg = await getConfig(env, gid);
    if (!env.AI || !aiCfg(cfg).on) return err('지금은 AI 스타일리스트를 쓸 수 없어요');
    if (!(await stylistLimit(env, uid))) return err('1시간에 5번까지 추천받을 수 있어요', 429); // 디스코드와 합쳐서 5번
    const av = avatarUrl(s.user, 256).replace(/\.gif(\?|$)/, '.png$1');
    try { return json(await stylist(env, gid, av)); } catch (e) { console.log('stylist', e.message); return err('추천을 만들지 못했어요. 잠시 후 다시 시도해주세요', 502); }
  }
  if (path === 'kk/item') {
    const cfg = await getConfig(env, gid);
    try {
      const q = await kkQuote(env, cfg, String(body.sku || ''), await isReseller(env, gid, uid));
      const u = await getUser(env, gid, uid);
      const pv = q.item.preview || {};
      const preview = pv.decoration ? { kind: 'deco', anim: pv.decoration.animated || q.item.image } : pv.nameplate ? { kind: 'nameplate', video: pv.nameplate.video || null, still: pv.nameplate.image || q.item.image }
        : pv.profile ? { kind: 'profile', still: pv.profile.still || q.item.image, layers: (pv.profile.effects || []).map((e) => e.image).filter(Boolean).slice(0, 4) } : null;
      return json({ sku: q.item.sku, name: q.item.name, category: kkCat(q.item.category), cat: q.item.category, image: q.item.image || '', description: q.item.description || '', price: q.price, regular: q.item.regular_price || null, balance: u.balance, preview });
    } catch (e) { return err(e.status === 404 ? '지금은 구매할 수 없는 상품이에요' : (e.data?.err || '가격을 확인하지 못했어요'), 502); }
  }
  if (path === 'kk/buy') {
    const b = await blocked(); if (b) return b;
    const res = await kkPurchase(env, gid, s.user, String(body.sku || ''), parseInt(body.price, 10) || 0, '웹');
    if (res.changed) return json({ changed: true, price: res.price });
    if (res.error) return err(res.error);
    await upsertProfile(env, s.user).catch(() => {});
    const r = await kkWait(env, res.rec, 15000);
    const u = await getUser(env, gid, uid);
    return json({
      order: { id: res.rec.oid, qty: 1, total: res.rec.price, product: `${res.rec.name}` },
      status: r.status === 'done-elsewhere' ? 'delivered' : r.status, items: r.codes || [], balance: u.balance, dmOk: r.dmOk !== false,
      upTier: res.upTier ? { name: res.upTier.name, discount: res.upTier.discount } : null,
    });
  }
  // 장바구니: 장식(sku) · 일반 상품(pid · 수량)을 차례로 결제 (항목마다 따로 처리 · 실패한 것만 환불) → 장식 지급은 한꺼번에 기다림
  if (path === 'kk/cart' || path === 'cart') {
    const b = await blocked(); if (b) return b;
    const list = Array.isArray(body.items) ? body.items : [];
    const seen = new Set();
    const items = [];
    for (const x of list) {
      if (x?.boost) {
        const it = { boost: true, months: parseInt(x.months, 10), boosts: parseInt(x.boosts, 10), invite: String(x.invite || '').slice(0, 200), price: parseInt(x.price, 10) || 0, agree: x.agree === true };
        const k = `b${it.months}:${it.boosts}:${it.invite}`;
        if (it.months > 0 && it.boosts > 0 && it.invite && !seen.has(k)) { seen.add(k); items.push(it); }
      } else if (x?.pid != null) {
        const it = { pid: parseInt(x.pid, 10), qty: parseInt(x.qty, 10) || 1, price: parseInt(x.price, 10) || 0 };
        if (it.pid > 0 && it.qty >= 1 && it.qty <= 1000 && !seen.has(`p${it.pid}`)) { seen.add(`p${it.pid}`); items.push(it); }
      } else {
        const it = { sku: String(x?.sku || ''), price: parseInt(x?.price, 10) || 0 };
        if (/^\d{15,22}$/.test(it.sku) && !seen.has(it.sku)) { seen.add(it.sku); items.push(it); }
      }
    }
    if (!items.length) return err('장바구니가 비어 있어요');
    if (items.length > 10) return err('한 번에 10개까지 구매할 수 있어요');
    const out = [];
    const ups = [];
    const paid = []; // 결제된 일반 상품 (지급 · 로그는 잠금을 푼 뒤)
    const { purchaseNow } = await import('./vending.js');
    const { kkPurchaseNow } = await import('./kk.js');
    const { BOOST_ON } = await import('./boost.js');
    const { mboostOrder } = await import('./mboost.js');
    // 결제 잠금은 장바구니 전체에 한 번만 (항목마다 잡으면 끝난 뒤 3초 잠금에 다음 항목이 막혀요)
    const locked = await withPayLock(env, gid, uid, async () => {
    for (const it of items) {
      if (it.boost) {
        const tag = { boost: true, months: it.months, boosts: it.boosts, invite: it.invite };
        if (BOOST_ON) {
          const cfg = await getConfig(env, gid);
          const unit = unitOf(cfg, it.months);
          if (unit != null && it.price && unit * it.boosts !== it.price) { out.push({ ...tag, status: 'changed', price: unit * it.boosts }); continue; }
          const res = await boostPurchase(env, gid, s.user, it.months, it.boosts, it.invite, '웹');
          if (res.error) { out.push({ ...tag, status: 'error', error: res.error }); continue; }
          if (res.upTier) ups.push(res.upTier);
          out.push({ ...tag, status: 'pending', brec: res.rec });
          continue;
        }
        const res = await mboostOrder(env, gid, uid, it.months, it.boosts, it.invite, { nolock: true, price: it.price || null, source: '웹', agreed: it.agree });
        if (res.changed) { out.push({ ...tag, status: 'changed', price: res.price }); continue; }
        if (res.error) { out.push({ ...tag, status: 'error', error: res.error }); continue; }
        out.push({ ...tag, status: 'pending', order: { id: res.orderId, total: res.total, product: `서버 부스트 ${it.months}개월 · ${it.boosts}개` }, server: res.server, auto: res.auto });
        continue;
      }
      if (it.pid) {
        const p = await product(env, gid, it.pid);
        if (!p) { out.push({ pid: it.pid, status: 'error', error: '판매하지 않는 상품이에요' }); continue; }
        if (it.price && p.price !== it.price) { out.push({ pid: it.pid, status: 'changed', price: p.price }); continue; }
        const res = await purchaseNow(env, gid, uid, it.pid, it.qty, null);
        if (res.error) { out.push({ pid: it.pid, status: 'error', error: res.error }); continue; }
        const x = { pid: it.pid, status: 'delivered', order: { id: res.order.id, qty: res.order.qty, total: res.order.total, product: res.product.name }, items: res.items || [], autoPending: res.autoPending || 0, autoRefund: res.autoRefund || 0, banner: res.banner ? { days: res.banner.days } : null };
        out.push(x); paid.push([x, res]);
        continue;
      }
      const res = await kkPurchaseNow(env, gid, s.user, it.sku, it.price, '웹');
      if (res.changed) out.push({ sku: it.sku, status: 'changed', price: res.price });
      else if (res.error) out.push({ sku: it.sku, status: 'error', error: res.error, lack: res.lack || 0 });
      else { out.push({ sku: it.sku, status: 'pending', rec: res.rec }); if (res.upTier) ups.push(res.upTier); }
    }
    return { ok: true };
    });
    if (locked.busy) return err(locked.error, 409);
    if (out.some((x) => x.status !== 'changed' && x.status !== 'error')) await upsertProfile(env, s.user).catch(() => {});
    for (const [x, res] of paid) {
      const done = await completePurchase(env, ctx, gid, s.user, res, '웹');
      if (done.upTier) ups.push(done.upTier);
      x.dmOk = done.dmOk;
    }
    const done = await Promise.all(out.map((x) => (x.rec ? kkWait(env, x.rec, 15000).catch(() => ({ status: 'pending' }))
      : x.brec ? boostWait(env, x.brec, 15000).catch(() => ({ status: 'pending' })) : null)));
    const u = await getUser(env, gid, uid);
    const up = ups.at(-1);
    return json({
      balance: u.balance,
      upTier: up ? { name: up.name, discount: up.discount } : null,
      results: out.map((x, i) => {
        if (x.brec) {
          const r = done[i];
          return { boost: true, months: x.months, boosts: x.boosts, invite: x.invite, status: r.status === 'done-elsewhere' ? 'completed' : r.status, order: { id: x.brec.oid, total: x.brec.price, product: `서버 부스트 ${x.months}개월 · ${x.boosts}개` } };
        }
        if (!x.rec) return x;
        const r = done[i];
        return { sku: x.sku, status: r.status === 'done-elsewhere' ? 'delivered' : r.status, order: { id: x.rec.oid, total: x.rec.price, product: x.rec.name }, items: r.codes || [], dmOk: r.dmOk !== false };
      }),
    });
  }
  if (path === 'kk/status') {
    const oid = parseInt(body.id, 10);
    const o = await env.DB.prepare('SELECT o.id, (SELECT 1 FROM refunds r WHERE r.order_id = o.id) AS refunded FROM orders o WHERE o.id = ? AND o.guild_id = ? AND o.user_id = ?').bind(oid, gid, uid).first();
    if (!o) return err('주문을 찾을 수 없어요', 404);
    const pend = await kkPendingOf(env, oid);
    const { results } = await env.DB.prepare('SELECT content FROM stock WHERE order_id = ? ORDER BY id').bind(oid).all();
    const u = await getUser(env, gid, uid);
    return json({ status: o.refunded ? 'failed' : results.length ? 'delivered' : pend ? 'pending' : 'failed', items: results.map((r) => r.content), balance: u.balance });
  }

  // 서버 부스트
  if (path === 'boost/packages') {
    const { BOOST_ON } = await import('./boost.js');
    if (!BOOST_ON) {
      const { mboostPackages, BOOST_TERMS, BOOST_TERMS_NOTE } = await import('./mboost.js');
      const pk = await mboostPackages(env, gid);
      if (!pk.on) return err('지금은 서버 부스트를 판매하지 않아요');
      return json({ durations: pk.durations, auto: pk.auto, terms: BOOST_TERMS, termsNote: BOOST_TERMS_NOTE });
    }
    const cfg = await getConfig(env, gid);
    const durations = [];
    for (const m of MONTHS) {
      const max = await maxBoosts(env, cfg, gid, m);
      durations.push({ months: m, unit: unitOf(cfg, m), counts: countOptions(cfg, max) });
    }
    return json({ durations });
  }
  if (path === 'boost/buy') {
    const b2 = await blocked(); if (b2) return b2;
    const { BOOST_ON } = await import('./boost.js');
    if (!BOOST_ON) { // 자동 · 대리 지급 부스트
      const { mboostOrder } = await import('./mboost.js');
      const m = parseInt(body.months, 10), n = parseInt(body.boosts, 10);
      const res = await mboostOrder(env, gid, uid, m, n, String(body.invite || ''), { source: '웹', agreed: body.agree === true });
      if (res.error) return err(res.error, res.busy ? 409 : 400);
      await upsertProfile(env, s.user).catch(() => {});
      return json({ order: { id: res.orderId, qty: n, total: res.total, product: `${m}개월 · ${n}개` }, status: 'pending', auto: res.auto, server: res.server, balance: res.balance, upTier: null });
    }
    const res = await boostPurchase(env, gid, s.user, parseInt(body.months, 10), parseInt(body.boosts, 10), String(body.invite || ''), '웹');
    if (res.error) return err(res.error);
    await upsertProfile(env, s.user).catch(() => {});
    const r = await boostWait(env, res.rec, 15000);
    const u = await getUser(env, gid, uid);
    return json({
      order: { id: res.rec.oid, qty: 1, total: res.rec.price, product: `${res.rec.months}개월 · ${res.rec.boosts}개` },
      status: r.status === 'done-elsewhere' ? 'completed' : r.status, balance: u.balance,
      upTier: res.upTier ? { name: res.upTier.name, discount: res.upTier.discount } : null,
    });
  }
  if (path === 'boost/status') {
    const oid = parseInt(body.id, 10);
    const o = await env.DB.prepare('SELECT o.id, (SELECT 1 FROM refunds r WHERE r.order_id = o.id) AS refunded FROM orders o WHERE o.id = ? AND o.guild_id = ? AND o.user_id = ?').bind(oid, gid, uid).first();
    if (!o) return err('주문을 찾을 수 없어요', 404);
    const { mboostStatusOf } = await import('./mboost.js');
    const ms = await mboostStatusOf(env, oid);
    if (ms) return json({ status: o.refunded ? 'failed' : ms, balance: (await getUser(env, gid, uid)).balance });
    const pend = await boostPendingOf(env, oid);
    const u = await getUser(env, gid, uid);
    return json({ status: o.refunded ? 'failed' : pend ? 'pending' : 'completed', balance: u.balance });
  }

  if (path === 'reseller' || path === 'reseller/apply' || path === 'reseller/key' || path === 'reseller/buy') {
    if (path !== 'reseller') { const b2 = await blocked(); if (b2) return b2; }
    if (path !== 'reseller' && request.method !== 'POST') return err('없는 요청이에요', 404);
    await upsertProfile(env, s.user).catch(() => {});
    const r = await webReseller(env, gid, s.user, path, body);
    return r.error ? err(r.error) : json(r.data);
  }

  if (path === 'ai' && request.method === 'POST') {
    const hist = Array.isArray(body.history) ? body.history.slice(-6).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string') : [];
    const r = await askAI(env, gid, s.user, hist, body.q);
    return r.error ? err(r.error, 429) : json({ answer: r.answer });
  }

  // 구매 후기 페이지: 선택장식 후기는 장식 사진 · 종류 · 상세 열기 (sku) 붙이기
  if (path === 'reviews/all') {
    const p = url.searchParams;
    const r = await allReviews(env, gid, { sort: p.get('sort') || 'new', offset: Math.max(0, parseInt(p.get('offset'), 10) || 0), limit: Math.min(40, Math.max(1, parseInt(p.get('limit'), 10) || 20)) });
    const pre = `${KK_NAME} · `;
    let cat = null;
    if (r.reviews.some((x) => String(x.product).startsWith(pre))) cat = await decoCatalog(env).catch(() => null);
    const byName = cat ? new Map(cat.map((i) => [i.name, i])) : null;
    r.reviews = r.reviews.map((x) => {
      const d = byName && String(x.product).startsWith(pre) ? byName.get(String(x.product).slice(pre.length)) : null;
      return d ? { ...x, product: d.name, productImage: d.img || x.productImage, kind: kkCat(d.cat), deco: { sku: d.sku, cat: d.cat } } : x;
    });
    return json(r);
  }
  if (path === 'reviews') {
    const pid = parseInt(url.searchParams.get('pid'), 10) || null;
    const rt = pid ? (await ratings(env, gid)).get(pid) || null : null;
    return json({ rating: rt, reviews: await listReviews(env, gid, pid, 20), summary: pid ? await reviewSummary(env, gid, pid) : null });
  }

  if (path === 'orders') {
    const { results } = await env.DB.prepare(`SELECT o.*, (SELECT 1 FROM refunds r WHERE r.order_id = o.id) AS refunded
      FROM orders o WHERE o.guild_id = ? AND o.user_id = ? ORDER BY o.id DESC LIMIT 30`).bind(gid, uid).all();
    const ids = results.map((o) => o.id);
    const items = ids.length ? (await env.DB.prepare(`SELECT order_id, content FROM stock WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).bind(...ids).all()).results : [];
    return json(results.map((o) => ({
      id: o.id, product: o.product_name, qty: o.qty, total: o.total, createdAt: o.created_at, refunded: !!o.refunded, reviewed: !!o.reviewed,
      items: o.refunded ? [] : items.filter((i) => i.order_id === o.id).map((i) => i.content),
    })));
  }

  if (path === 'coupons') {
    const { results } = await env.DB.prepare(`SELECT cu.code, cu.order_id, cu.created_at, c.type, c.value, o.product_name
      FROM coupon_uses cu LEFT JOIN coupons c ON c.guild_id = cu.guild_id AND c.code = cu.code LEFT JOIN orders o ON o.id = cu.order_id
      WHERE cu.guild_id = ? AND cu.user_id = ? ORDER BY cu.created_at DESC LIMIT 30`).bind(gid, uid).all();
    return json(results);
  }

  if (path === 'review') {
    const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ? AND guild_id = ? AND user_id = ?').bind(parseInt(body.id, 10), gid, uid).first();
    if (!o) return err('주문을 찾을 수 없어요', 404);
    const content = String(body.content || '').trim();
    const stars = Math.min(5, Math.max(1, parseInt(body.stars, 10) || 5));
    if (content.length < 2 || content.length > 500) return err('후기는 2~500자로 작성해주세요');
    const r = await env.DB.prepare('UPDATE orders SET reviewed = 1 WHERE id = ? AND reviewed = 0').bind(o.id).run();
    if (r.meta.changes !== 1) return err('이미 후기를 작성했어요');
    await saveReview(env, gid, o, uid, stars, content);
    const { reviewLog } = await import('./logimg.js');
    await reviewLog(env, await getConfig(env, gid), { user: s.user, stars, content, product: o.product_name, source: '웹' }, container('pink',
      section(`${head('star', '구매 후기')}\n${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`, thumb(avatarUrl(s.user))),
      sep(),
      text(`> ${esc(content).replace(/\n/g, '\n> ')}`),
      text(`-# 후기 로그 · 웹 · ${esc(o.product_name)} · <@${uid}> · ${ts(now(), 'D')}`),
    ));
    return json({ ok: true });
  }

  if (path === 'charges') {
    const { results } = await env.DB.prepare('SELECT id, depositor, amount, status, method, created_at, expires_at, done_at FROM charges WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 20').bind(gid, uid).all();
    return json(results);
  }

  if (path === 'charge' && request.method === 'POST') {
    const b = await blocked(); if (b) return b;
    const r = await createCharge(env, gid, uid, body.name, body.amount);
    await upsertProfile(env, s.user).catch(() => {});
    if (r.error) return err(r.error);
    if (r.approved) return json({ status: 'approved', charge: r.approved, balance: r.balance });
    return json({ status: 'pending', charge: r.pending || r.charge, existing: !!r.pending, account: (await getConfig(env, gid)).account });
  }
  if (path === 'charge' && request.method === 'GET') {
    const ch = await env.DB.prepare('SELECT * FROM charges WHERE id = ? AND user_id = ?').bind(parseInt(url.searchParams.get('id'), 10), uid).first();
    if (!ch) return err('신청을 찾을 수 없어요', 404);
    const st = ch.status === 'pending' && ch.expires_at <= now() ? 'expired' : ch.status;
    return json({ status: st, charge: ch, balance: (await getUser(env, gid, uid)).balance });
  }
  if (path === 'charge/cancel') {
    return json({ ok: await cancelCharge(env, parseInt(body.id, 10), uid) });
  }
  return err('없는 요청이에요', 404);
}

/* ───────────── 관리자 API ───────────── */
const KST = 9 * 3600;
const dayStart = (daysAgo = 0) => Math.floor((now() + KST) / 86400 - daysAgo) * 86400 - KST;

async function overview(env, gid, days = 14) {
  const kid = kkPid(await getConfig(env, gid)) || 0;
  const sum = (table, col, since, extra = '') => env.DB.prepare(`SELECT COALESCE(SUM(${col}), 0) AS s, COUNT(*) AS n FROM ${table} WHERE guild_id = ? AND created_at >= ? ${extra}`).bind(gid, since).first();
  const notRefunded = 'AND id NOT IN (SELECT order_id FROM refunds)';
  const kd = new Date((now() + KST) * 1000);
  const monthStart = Date.UTC(kd.getUTCFullYear(), kd.getUTCMonth(), 1) / 1000 - KST;
  const [today, week, month, chToday, chMonth, series, pending, lowStock, recent, top, users, allOrders, pendingCount, mtd, lowCount, activity] = await Promise.all([
    sum('orders', 'total', dayStart(0), notRefunded), sum('orders', 'total', dayStart(6), notRefunded), sum('orders', 'total', dayStart(29), notRefunded),
    sum('charges', 'amount', dayStart(0), "AND status = 'approved'"), sum('charges', 'amount', dayStart(29), "AND status = 'approved'"),
    env.DB.prepare(`SELECT CAST((created_at + ${KST}) / 86400 AS INTEGER) AS d, SUM(total) AS s, COUNT(*) AS n FROM orders
      WHERE guild_id = ? AND created_at >= ? ${notRefunded} GROUP BY d ORDER BY d`).bind(gid, dayStart(days - 1)).all(),
    env.DB.prepare(`SELECT c.*, p.name AS uname FROM charges c LEFT JOIN profiles p ON p.user_id = c.user_id
      WHERE c.guild_id = ? AND c.status IN ('pending', 'expired') ORDER BY c.id DESC LIMIT 20`).bind(gid).all(),
    env.DB.prepare(`SELECT p.id, p.name, (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL) AS stock
      FROM products p WHERE p.guild_id = ? AND p.id != ? ORDER BY stock LIMIT 8`).bind(gid, kid).all(),
    env.DB.prepare(`SELECT o.*, pr.name AS uname, (SELECT 1 FROM refunds r WHERE r.order_id = o.id) AS refunded,
        (SELECT COUNT(*) FROM stock s WHERE s.order_id = o.id) AS delivered
      FROM orders o LEFT JOIN profiles pr ON pr.user_id = o.user_id WHERE o.guild_id = ? ORDER BY o.id DESC LIMIT 12`).bind(gid).all(),
    env.DB.prepare(`SELECT product_name AS name, SUM(qty) AS qty, SUM(total) AS total FROM orders WHERE guild_id = ? AND created_at >= ? ${notRefunded}
      GROUP BY product_name ORDER BY total DESC LIMIT 5`).bind(gid, dayStart(29)).all(),
    env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(balance), 0) AS bal FROM users WHERE guild_id = ?').bind(gid).first(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM orders WHERE guild_id = ? ${notRefunded}`).bind(gid).first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM charges WHERE guild_id = ? AND status = 'pending' AND expires_at > ?").bind(gid, now()).first(),
    sum('orders', 'total', monthStart, notRefunded),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM products p WHERE p.guild_id = ? AND p.id != ?
      AND (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL) <= 3`).bind(gid, kid).first(),
    env.DB.prepare(`SELECT * FROM (
        SELECT 'charge' AS kind, c.id AS ref, c.user_id, c.amount AS amt, c.status AS info, c.method AS extra, c.done_by AS actor, c.done_at AS at, p.name AS uname
          FROM charges c LEFT JOIN profiles p ON p.user_id = c.user_id WHERE c.guild_id = ? AND c.done_at IS NOT NULL AND c.status IN ('approved', 'rejected')
        UNION ALL SELECT 'refund', r.order_id, o.user_id, r.amount, r.restocked, o.product_name, r.created_by, r.created_at, p.name
          FROM refunds r LEFT JOIN orders o ON o.id = r.order_id LEFT JOIN profiles p ON p.user_id = o.user_id WHERE r.guild_id = ?
        UNION ALL SELECT 'coupon', 0, NULL, value, code, type, NULL, created_at, NULL FROM coupons WHERE guild_id = ?
      ) ORDER BY at DESC LIMIT 10`).bind(gid, gid, gid).all(),
  ]);
  const series2 = [];
  const d0 = Math.floor((now() + KST) / 86400);
  for (let i = days - 1; i >= 0; i--) {
    const row = series.results.find((r) => r.d === d0 - i);
    series2.push({ day: (d0 - i) * 86400 - KST, total: row?.s || 0, count: row?.n || 0 });
  }
  return {
    sales: { today, week, month }, charges: { today: chToday, month: chMonth }, series: series2,
    pending: pending.results, lowStock: lowStock.results.filter((p) => p.stock <= 3), recent: recent.results, top: top.results,
    users: users.n, totalBalance: users.bal, totalOrders: allOrders.n, pendingCount: pendingCount.n,
    monthToDate: mtd, lowStockCount: lowCount.n, activity: activity.results,
  };
}

async function adminApi(request, env, ctx, path, s) {
  const gid = guildId(env);
  const actor = s.user.id;
  const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
  const url = new URL(request.url);
  const cfg = () => getConfig(env, gid);
  const log = async (title, detail) => adminLog(env, await cfg(), actor, `${title} (웹)`, detail);
  const n = (v) => parseInt(String(v ?? '').replace(/[,\s원%]/g, ''), 10);

  switch (path) {
    case 'customers.xlsx': { // 손님 명단 엑셀 (누적 충전 · 구매 기록 · 현재 잔액) — /데이터백업 버튼과 같은 파일
      const { customerXlsx } = await import('./databackup.js');
      const r = await customerXlsx(env, gid);
      await log('손님 명단 엑셀 내려받기', `충전 ${r.users}명 · 주문 ${r.orders}건`).catch(() => {});
      const d = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', '_').replace(':', '');
      return new Response(r.data, { headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="customers_${d}.xlsx"; filename*=UTF-8''${encodeURIComponent(`손님명단_${d}.xlsx`)}`,
        'cache-control': 'no-store',
      } });
    }
    case 'overview': return json(await overview(env, gid, url.searchParams.get('days') === '30' ? 30 : 7));

    case 'resellers': return json(await adminResellers(env, gid));
    case 'reseller/action': {
      const r = await adminResellerAction(env, gid, actor, body);
      return r.error ? err(r.error) : json(r);
    }
    case 'reseller/config': {
      const open = !!body.open, def = n(body.defaultDiscount), buyable = body.buyable !== false, passPrice = n(body.passPrice), passDays = n(body.passDays);
      const markup = body.markup != null ? n(body.markup) : resellerCfg(await cfg()).markup;
      if (!(markup >= 0 && markup <= 100000)) return err('원가 마진을 확인해주세요');
      if (!(def >= 0 && def <= 90)) return err('기본 할인율은 0~90%로 입력해주세요');
      if (!(passPrice >= 0) || !(passDays >= 0 && passDays <= 3650)) return err('이용권 가격과 기간(일, 0은 영구)을 확인해주세요');
      await setConfig(env, gid, (cf) => { cf.reseller = { ...resellerCfg(cf), open, defaultDiscount: def, buyable, passPrice, passDays, markup }; });
      ctx.waitUntil(refreshPanels(env, gid, 'reseller').catch(() => {}));
      await log('리셀러 설정 변경', `신청 ${open ? '받음' : '안 받음'} · 기본 할인 ${def}% · 이용권 ${buyable ? `${won(passPrice)} · ${passDays ? `${passDays}일` : '영구'}` : '판매 안 함'}`);
      return json({ ok: true });
    }
    case 'ai/ask': {
      if (!env.AI) return err('AI를 쓸 수 없어요');
      const hist = Array.isArray(body.history) ? body.history.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-4) : [];
      try { return json(await assistant(env, gid, actor, body.q, hist)); } catch (e) { return err(`답을 만들지 못했어요 (${e.message})`, 502); }
    }
    case 'ai/run': {
      const r = await runProposal(env, gid, actor, String(body.id || ''));
      return r.error ? err(r.error) : json(r);
    }
    case 'ai/write': {
      if (!env.AI) return err('AI를 쓸 수 없어요');
      try { return json(await writeCopy(env, gid, String(body.kind || 'notice'), String(body.brief || ''), String(body.tone || ''))); } catch (e) { return err('글을 만들지 못했어요', 502); }
    }
    case 'ai/image': {
      if (!env.AI) return err('AI를 쓸 수 없어요');
      try { return json(await makeBanner(env, String(body.prompt || ''))); } catch (e) { return err('이미지를 만들지 못했어요', 502); }
    }
    case 'ai/publish': {
      const r = await publish(env, gid, actor, body);
      if (!r.error && (body.target === 'notice')) ctx.waitUntil(refreshPanels(env, gid, 'stock').catch(() => {}));
      return r.error ? err(r.error) : json(r);
    }
    case 'channels': return json(await textChannels(env, gid));
    case 'reviews': {
      const { results } = await env.DB.prepare(`SELECT r.*, p.name AS uname FROM reviews r LEFT JOIN profiles p ON p.user_id = r.user_id
        WHERE r.guild_id = ? ORDER BY r.id DESC LIMIT 100`).bind(gid).all();
      const flags = new Map((await env.DB.prepare("SELECT k, v FROM kv WHERE k LIKE 'rvflag:%'").all()).results.map((x) => [Number(x.k.slice(7)), x.v]));
      return json(results.map((r) => ({ id: r.id, stars: r.stars, content: r.content, product: r.product_name, user_id: r.user_id, uname: r.uname, masked: maskName(r.uname), hidden: !!r.hidden, flag: flags.get(r.order_id) || null, created_at: r.created_at, order_id: r.order_id })));
    }
    case 'review/hide': {
      const id = parseInt(body.id, 10), hidden = body.hidden ? 1 : 0;
      const r = await env.DB.prepare('UPDATE reviews SET hidden = ? WHERE id = ? AND guild_id = ?').bind(hidden, id, gid).run();
      if (r.meta.changes !== 1) return err('후기를 찾을 수 없어요', 404);
      await adminLog(env, await getConfig(env, gid), s.user.id, hidden ? '후기 숨김' : '후기 다시 표시', `#${id}`);
      return json({ ok: true });
    }
    case 'notice':
      if (request.method === 'POST') {
        const notice = String(body.notice || '').slice(0, 2000);
        await setConfig(env, gid, (cf) => { cf.notice = notice; });
        await log('공지 변경', notice ? esc(notice.slice(0, 200)) : '공지 삭제');
        return json({ ok: true });
      }
      return json({ notice: (await cfg()).notice || '' });

    case 'settings': {
      if (request.method === 'POST') {
        const min = n(body.minCharge), max = n(body.maxCharge), exp = n(body.chargeExpire);
        if (!(min >= 1) || !(max >= min) || !(exp >= 5 && exp <= 1440)) return err('금액은 1원 이상(최대 ≥ 최소), 만료는 5~1440분으로 입력해주세요');
        const holder = String(body.holder || '').trim().slice(0, 30), number = String(body.number || '').trim().slice(0, 40), bank = String(body.bank || '').trim().slice(0, 20);
        await setConfig(env, gid, (cf) => { cf.minCharge = min; cf.maxCharge = max; cf.chargeExpire = exp; cf.account = { holder, number, bank }; });
        await log('설정 변경', `계좌 ${esc(bank)} ${esc(number)} ${esc(holder)} · 최소 ${won(min)} · 최대 ${won(max)} · 만료 ${exp}분`);
        return json({ ok: true });
      }
      const c = await cfg();
      return json({ account: c.account, minCharge: c.minCharge, maxCharge: c.maxCharge, chargeExpire: c.chargeExpire });
    }

    case 'catalog': {
      const [cats, prods, conf] = await Promise.all([categories(env, gid), products(env, gid), cfg()]);
      const hidden = new Set(conf.hiddenProducts || []);
      return json({ categories: cats, products: prods.map((p) => ({ ...p, hidden: hidden.has(p.id) })) });
    }
    case 'product/visibility': {
      const p = await env.DB.prepare('SELECT id, name FROM products WHERE id = ? AND guild_id = ?').bind(n(body.id), gid).first();
      if (!p) return err('제품을 찾을 수 없어요', 404);
      await setConfig(env, gid, (cf) => {
        const set = new Set(cf.hiddenProducts || []);
        if (body.hidden) set.add(p.id); else set.delete(p.id);
        cf.hiddenProducts = [...set];
      });
      await log(body.hidden ? '판매 중지' : '판매 재개', esc(p.name));
      ctx.waitUntil(refreshPanels(env, gid, 'stock').catch(() => {}));
      return json({ ok: true });
    }
    case 'category': {
      const name = String(body.name || '').trim();
      if (!name) return err('이름을 입력해주세요');
      await env.DB.prepare('INSERT INTO categories (guild_id, name, emoji, description, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(gid, name.slice(0, 40), body.emoji?.trim() || null, body.description?.trim() || null, now()).run();
      await log('카테고리 추가', esc(name));
      return json({ ok: true });
    }
    case 'category/delete': {
      const id = n(body.id);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM stock WHERE order_id IS NULL AND product_id IN (SELECT id FROM products WHERE category_id = ? AND guild_id = ?)').bind(id, gid),
        env.DB.prepare('DELETE FROM products WHERE category_id = ? AND guild_id = ?').bind(id, gid),
        env.DB.prepare('DELETE FROM categories WHERE id = ? AND guild_id = ?').bind(id, gid),
      ]);
      await log('카테고리 삭제', `#${id}`);
      ctx.waitUntil(refreshPanels(env, gid, 'stock').catch(() => {}));
      return json({ ok: true });
    }
    case 'product': {
      const name = String(body.name || '').trim(), price = n(body.price), cat = n(body.category_id);
      if (!name || !(price >= 0)) return err('제품명과 가격을 확인해주세요');
      const image = /^https?:\/\//.test(body.image || '') ? body.image.trim() : null;
      if (body.id) {
        await env.DB.prepare('UPDATE products SET name = ?, price = ?, description = ?, image = ?, category_id = ? WHERE id = ? AND guild_id = ?')
          .bind(name.slice(0, 60), price, body.description?.trim() || null, image, cat, n(body.id), gid).run();
        await log('제품 수정', `${esc(name)} · ${won(price)}`);
      } else {
        const c = await env.DB.prepare('SELECT id FROM categories WHERE id = ? AND guild_id = ?').bind(cat, gid).first();
        if (!c) return err('카테고리를 선택해주세요');
        await env.DB.prepare('INSERT INTO products (guild_id, category_id, name, price, description, image, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(gid, cat, name.slice(0, 60), price, body.description?.trim() || null, image, now()).run();
        await log('제품 추가', `${esc(name)} · ${won(price)}`);
      }
      ctx.waitUntil(refreshPanels(env, gid, 'stock').catch(() => {}));
      return json({ ok: true });
    }
    case 'product/delete': {
      const p = await env.DB.prepare('SELECT name FROM products WHERE id = ? AND guild_id = ?').bind(n(body.id), gid).first();
      if (!p) return err('제품을 찾을 수 없어요', 404);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM stock WHERE product_id = ? AND order_id IS NULL').bind(n(body.id)),
        env.DB.prepare('DELETE FROM products WHERE id = ?').bind(n(body.id)),
      ]);
      await log('제품 삭제', esc(p.name));
      ctx.waitUntil(refreshPanels(env, gid, 'stock').catch(() => {}));
      return json({ ok: true });
    }
    case 'stock': {
      const pid = n(request.method === 'GET' ? url.searchParams.get('pid') : body.pid);
      const p = await env.DB.prepare('SELECT id, name FROM products WHERE id = ? AND guild_id = ?').bind(pid, gid).first();
      if (!p) return err('제품을 찾을 수 없어요', 404);
      if (request.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT id, content FROM stock WHERE product_id = ? AND order_id IS NULL ORDER BY id LIMIT 500').bind(pid).all();
        return json(results);
      }
      const lines = String(body.items || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 2000);
      if (!lines.length) return err('재고를 한 줄에 하나씩 입력해주세요');
      for (let i = 0; i < lines.length; i += 50) {
        await env.DB.batch(lines.slice(i, i + 50).map((l) => env.DB.prepare('INSERT INTO stock (product_id, content) VALUES (?, ?)').bind(pid, l)));
      }
      const conf = await cfg();
      await adminLog(env, conf, actor, '재고 추가 (웹)', `${esc(p.name)} +${lines.length}개`);
      await restockLog(env, conf, gid, pid, lines.length);
      await markRestock(env, gid, pid);
      ctx.waitUntil(refreshPanels(env, gid, 'stock').catch(() => {}));
      return json({ ok: true, added: lines.length });
    }
    case 'stock/delete': {
      const ids = (body.ids || []).map(n).filter((x) => x > 0).slice(0, 500);
      const pid = n(body.pid);
      const own = await env.DB.prepare('SELECT id FROM products WHERE id = ? AND guild_id = ?').bind(pid, gid).first();
      if (!own || !ids.length) return err('삭제할 재고를 골라주세요');
      await env.DB.batch(ids.map((id) => env.DB.prepare('DELETE FROM stock WHERE id = ? AND product_id = ? AND order_id IS NULL').bind(id, pid)));
      await log('재고 삭제', `#${pid} ${ids.length}개`);
      ctx.waitUntil(refreshPanels(env, gid, 'stock').catch(() => {}));
      return json({ ok: true });
    }

    case 'orders': {
      const q = String(url.searchParams.get('q') || '').trim();
      let sql = `SELECT o.*, pr.name AS uname, (SELECT 1 FROM refunds r WHERE r.order_id = o.id) AS refunded,
        (SELECT COUNT(*) FROM stock s WHERE s.order_id = o.id) AS delivered
        FROM orders o LEFT JOIN profiles pr ON pr.user_id = o.user_id WHERE o.guild_id = ?`;
      const args = [gid];
      if (/^\d{15,20}$/.test(q)) { sql += ' AND o.user_id = ?'; args.push(q); }
      else if (/^#?\d+$/.test(q)) { sql += ' AND o.id = ?'; args.push(n(q.replace('#', ''))); }
      else if (q) { sql += ' AND (o.product_name LIKE ? OR pr.name LIKE ?)'; args.push(`%${q}%`, `%${q}%`); }
      const { results } = await env.DB.prepare(`${sql} ORDER BY o.id DESC LIMIT 50`).bind(...args).all();
      return json(results);
    }
    case 'order': {
      const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ? AND guild_id = ?').bind(n(url.searchParams.get('id')), gid).first();
      if (!o) return err('주문을 찾을 수 없어요', 404);
      const { results } = await env.DB.prepare('SELECT content FROM stock WHERE order_id = ? ORDER BY id').bind(o.id).all();
      return json({ ...o, items: results.map((r) => r.content) });
    }
    case 'refund': {
      const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ? AND guild_id = ?').bind(n(body.id), gid).first();
      if (!o) return err('주문을 찾을 수 없어요', 404);
      const ins = await env.DB.prepare('INSERT OR IGNORE INTO refunds (order_id, guild_id, amount, restocked, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(o.id, gid, o.total, body.restock ? 1 : 0, actor, now()).run();
      if (ins.meta.changes !== 1) return err('이미 환불된 주문이에요');
      const stmts = [env.DB.prepare('UPDATE users SET balance = balance + ?, total_spent = MAX(0, total_spent - ?) WHERE guild_id = ? AND user_id = ?').bind(o.total, o.total, gid, o.user_id)];
      if (body.restock) stmts.push(env.DB.prepare('UPDATE stock SET order_id = NULL WHERE order_id = ?').bind(o.id));
      await env.DB.batch(stmts);
      await log('주문 환불', `#${o.id} <@${o.user_id}> ${esc(o.product_name)} × ${o.qty} · ${won(o.total)}${body.restock ? ' · 재고 복구' : ''}`);
      await sendDM(env, o.user_id, msg(container('blue',
        text(head('wallet', '환불이 완료됐어요', `주문 #${o.id}`)), sep(),
        text(rows([['제품', `${esc(o.product_name)} × ${o.qty}`], ['환불 금액', won(o.total)]])),
      ))).catch(() => {});
      if (body.restock) ctx.waitUntil(refreshPanels(env, gid, 'stock').catch(() => {}));
      return json({ ok: true });
    }

    case 'charges': {
      const st = url.searchParams.get('status') || 'pending';
      const where = st === 'all' ? '' : st === 'pending' ? "AND c.status IN ('pending', 'expired')" : 'AND c.status = ?';
      const args = st === 'all' || st === 'pending' ? [gid] : [gid, st];
      const { results } = await env.DB.prepare(`SELECT c.*, p.name AS uname FROM charges c LEFT JOIN profiles p ON p.user_id = c.user_id
        WHERE c.guild_id = ? ${where} ORDER BY c.id DESC LIMIT 60`).bind(...args).all();
      return json(results);
    }
    case 'charge/approve': {
      const r = await approveCharge(env, n(body.id), 'manual', actor);
      if (!r) return err('이미 처리된 신청이에요');
      await log('충전 수동 승인', `#${r.charge.id} <@${r.charge.user_id}> ${won(r.charge.amount)}`);
      return json({ ok: true });
    }
    case 'charge/reject': {
      const ch = await rejectCharge(env, n(body.id), actor);
      if (!ch) return err('이미 처리된 신청이에요');
      await log('충전 거절', `#${ch.id} <@${ch.user_id}> ${won(ch.amount)}`);
      return json({ ok: true });
    }

    case 'user': {
      const id = String(url.searchParams.get('id') || '').match(/\d{15,20}/)?.[0];
      if (!id) return err('유저 ID를 입력해주세요');
      const [u, prof, bl, dep, cnt, member] = await Promise.all([
        getUser(env, gid, id), env.DB.prepare('SELECT * FROM profiles WHERE user_id = ?').bind(id).first(),
        isBlacklisted(env, gid, id), depositorOf(env, gid, id),
        env.DB.prepare('SELECT COUNT(*) AS n FROM orders WHERE guild_id = ? AND user_id = ?').bind(gid, id).first(),
        rest(env, 'GET', `/guilds/${gid}/members/${id}`).catch(() => null),
      ]);
      const du = member?.user;
      const conf = await cfg();
      return json({
        id, name: du ? (du.global_name || du.username) : prof?.name || null, avatar: du ? avatarUrl(du, 128) : null, inServer: !!member,
        balance: u.balance, totalCharged: u.total_charged, totalSpent: u.total_spent, orders: cnt.n,
        tier: tierOf(conf, u.total_spent)?.name || null, blacklist: bl ? (bl.reason || '사유 없음') : null, depositor: dep,
      });
    }
    case 'user/balance': {
      const id = String(body.id || '').match(/\d{15,20}/)?.[0];
      const amt = n(body.amount);
      if (!id || !Number.isFinite(amt) || !amt) return err('유저와 금액을 확인해주세요');
      await ensureUser(env, gid, id).run();
      const { adjustBalance } = await import('./audit.js');
      await adjustBalance(env, gid, id, amt, actor, body.reason);
      const u = await getUser(env, gid, id);
      await log('잔액 변경', `<@${id}> ${amt > 0 ? '+' : ''}${won(amt)} → ${won(u.balance)}${body.reason ? `\n-# ${esc(body.reason)}` : ''}`);
      return json({ ok: true, balance: u.balance });
    }
    case 'user/blacklist': {
      const id = String(body.id || '').match(/\d{15,20}/)?.[0];
      if (!id) return err('유저를 확인해주세요');
      if (body.on) {
        await env.DB.prepare('INSERT INTO blacklist (guild_id, user_id, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET reason = excluded.reason')
          .bind(gid, id, body.reason?.trim() || null, actor, now()).run();
        await log('블랙리스트 추가', `<@${id}>${body.reason ? ` · ${esc(body.reason)}` : ''}`);
      } else {
        await env.DB.prepare('DELETE FROM blacklist WHERE guild_id = ? AND user_id = ?').bind(gid, id).run();
        await log('블랙리스트 해제', `<@${id}>`);
      }
      return json({ ok: true });
    }
    case 'user/depositor': {
      const id = String(body.id || '').match(/\d{15,20}/)?.[0];
      if (!id) return err('유저를 확인해주세요');
      const name = String(body.name || '').trim();
      if (name) {
        await env.DB.prepare('INSERT INTO depositors (guild_id, user_id, name, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET name = excluded.name').bind(gid, id, name, now()).run();
      } else {
        await env.DB.prepare('DELETE FROM depositors WHERE guild_id = ? AND user_id = ?').bind(gid, id).run();
      }
      await log('입금자명 변경', `<@${id}> → ${name ? esc(name) : '초기화'}`);
      return json({ ok: true });
    }

    case 'coupons': {
      const { results } = await env.DB.prepare('SELECT * FROM coupons WHERE guild_id = ? ORDER BY created_at DESC LIMIT 100').bind(gid).all();
      return json(results);
    }
    case 'coupon': {
      const code = normCode(body.code) || randomKey(8).toUpperCase();
      if (!/^[A-Z0-9_-]{3,20}$/.test(code)) return err('코드는 영문·숫자 3~20자예요');
      const pct = body.type === 'percent';
      const value = n(body.value);
      if (!(value > 0) || (pct && value > 100)) return err('할인 값을 확인해주세요');
      const r = await env.DB.prepare(`INSERT OR IGNORE INTO coupons (guild_id, code, type, value, max_uses, per_user, used, expires_at, min_total, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`).bind(gid, code, pct ? 'percent' : 'amount', value, Math.max(0, n(body.max_uses) || 0),
        Number.isFinite(n(body.per_user)) ? Math.max(0, n(body.per_user)) : 1, n(body.days) > 0 ? now() + n(body.days) * 86400 : null,
        Math.max(0, n(body.min_total) || 0), now()).run();
      if (r.meta.changes !== 1) return err('이미 있는 코드예요');
      await log('쿠폰 생성', `**${code}** · ${pct ? `${value}%` : won(value)}`);
      return json({ ok: true, code });
    }
    case 'coupon/delete': {
      await env.DB.prepare('DELETE FROM coupons WHERE guild_id = ? AND code = ?').bind(gid, normCode(body.code)).run();
      await log('쿠폰 삭제', normCode(body.code));
      return json({ ok: true });
    }
  }
  return err('없는 요청이에요', 404);
}

/* ───────────── 소개 사이트 (로그인 전) ───────────── */
// 공개 데이터: 장식 종류별 개수 · 시작가 · 인기 장식 · 상품 · 등급 · 최근 후기 (이름은 가려서) · 누적 숫자 · 5분 캐시
export async function siteLanding(env) {
  const gid = guildId(env);
  const hit = await kvGet(env, 'site:landing');
  if (hit) return JSON.parse(hit);
  const cfg = await getConfig(env, gid);
  const hidden = new Set(cfg.hiddenProducts || []);
  const { shopStats } = await import('./partner.js');
  const { tiersOf } = await import('./perks.js');
  const [all, rv, st] = await Promise.all([products(env, gid), allReviews(env, gid, { sort: 'new', limit: 16 }), shopStats(env, gid)]);
  const prods = all.filter((p) => !hidden.has(p.id));
  const deco = { counts: null, from: {}, picks: [] };
  if (prods.some((p) => p.kk)) {
    try {
      const { sellPrice, DECO_CATS } = await import('./kk.js');
      const list = (await decoCatalog(env)).map((i) => ({ ...i, sell: sellPrice(cfg, i.price, i.regular, i.cat) }));
      deco.counts = Object.fromEntries(DECO_CATS.map((c) => [c, list.filter((i) => i.cat === c).length]));
      deco.counts.all = list.length;
      for (const i of list) if (deco.from[i.cat] == null || i.sell < deco.from[i.cat]) deco.from[i.cat] = i.sell;
      const pick = (c, n) => list.filter((i) => i.cat === c && i.img).sort((a, b) => a.order - b.order).slice(0, n);
      deco.picks = [...pick('deco', 8), ...pick('nameplate', 2), ...pick('profile', 2)].map((i) => ({ sku: i.sku, name: i.name, cat: i.cat, img: i.img, price: i.sell, regular: i.regular && i.regular > i.sell ? i.regular : null }));
    } catch { /* 공급처 오류면 장식 부분만 빼고 */ }
  }
  const { mboostCfg } = await import('./mboost.js');
  const mc = mboostCfg(cfg);
  const out = {
    deco,
    products: prods.filter((p) => !p.kk).map((p) => ({ name: p.name, price: p.boost ? Math.min(...[1, 3].filter((m) => mc.open[m]).map((m) => mc.prices[m]), Infinity) : p.price, boost: !!p.boost, nitro: !!p.nitro, image: p.image || null, cat: p.cat_name }))
      .map((p) => (p.price === Infinity ? { ...p, price: null } : p)),
    tiers: tiersOf(cfg).map((t) => ({ name: t.name, min: t.min, discount: t.discount })),
    summary: rv.summary,
    reviews: rv.reviews.filter((r) => r.content).slice(0, 12).map((r) => ({ name: r.name, stars: r.stars, text: String(r.content).slice(0, 200), product: String(r.product || '').replace(`${KK_NAME} · `, ''), at: r.createdAt })),
    stats: { buyers: st.buyers, orders: st.orders, reviews: st.reviews },
  };
  await kvSet(env, 'site:landing', JSON.stringify(out), 300);
  return out;
}

/* ───────────── 라우터 ───────────── */
export async function handleWeb(request, env, ctx) {
  const url = new URL(request.url);
  const p = url.pathname;
  if (!guildId(env)) return null;
  const html = (body) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' } });
  if (p === '/about') return html(LANDING);
  if (p === '/api/site/landing') return json(await siteLanding(env).catch((e) => { console.log('landing', e.message); return { error: true }; }));
  if (p === '/' && !(await session(request, env))) return html(LANDING); // 로그인 전: 소개 사이트
  if (p === '/' || p === '/admin') {
    return new Response(APP, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' } });
  }
  if (p === '/auth/login') return login(request, env);
  if (p === '/auth/callback') return callback(request, env);
  if (p === '/auth/logout') return logout(request, env);

  const api = p.match(/^\/api\/(web|admin)\/(.+)$/);
  if (!api) return null;
  if (request.method === 'POST') { // 다른 사이트에서 보낸 요청 차단
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return err('forbidden', 403);
    if (!(request.headers.get('content-type') || '').includes('application/json')) return err('bad request', 400);
  }
  const s = await session(request, env);
  // 엑셀 주소를 로그인 없이 열면 (다른 앱에서 연 브라우저 등) 디스코드 로그인 → 끝나면 바로 내려받기
  if (!s && request.method === 'GET' && p === '/api/admin/customers.xlsx') return new Response(null, { status: 302, headers: { location: `/auth/login?next=${encodeURIComponent(p)}` } });
  if (!s) return err('로그인이 필요해요', 401);
  try {
    if (api[1] === 'admin') {
      if (!s.admin) return err('관리자만 사용할 수 있어요', 403);
      return await adminApi(request, env, ctx, api[2], s);
    }
    return await userApi(request, env, ctx, api[2], s);
  } catch (e) {
    console.log('web api', e.stack || e.message);
    return err('잠시 후 다시 시도해주세요', 500);
  }
}
