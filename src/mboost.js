// 서버 부스트 — 결제하면 킹콩 '판매 재고 부스트' API로 자동 주문 (토큰 필요 없음)
// 자동 주문이 안 되면(잔액 부족 · 연결 오류 · 원가 초과) 관리자 대리 지급으로 넘어가요 · 기록은 부스트 로그로
import {
  text, sep, section, thumb, container, row, btn, select, channelSelect, input, modal, reply, update, msg, fail, ok, won, ts, now, esc, head, rows, ordering, busyView, gallery,
} from './ui.js';
import { getConfig, setConfig, getUser, ensureUser, sendLog, adminLog, withPayLock } from './store.js';
import { rest, send, sendDM, avatarUrl } from './discord.js';
import { boostPid, ensureBoostProduct } from './boost.js';
import { kk, KKError } from './kk.js';

// costs: 킹콩 사이트 부스트 1개 가격 (차액 계산기 원가)
// auto: 킹콩 재고로 자동 주문 (끄면 관리자 대리 지급)
const DEF = { on: false, auto: true, prices: { 1: 500, 3: 800 }, costs: { 1: 300, 3: 500 }, open: { 1: true, 3: true }, max: 14, log: null };
export const mboostCfg = (cfg) => ({ ...DEF, ...(cfg.mboost || {}), prices: { ...DEF.prices, ...(cfg.mboost?.prices || {}) }, costs: { ...DEF.costs, ...(cfg.mboost?.costs || {}) }, open: { ...DEF.open, ...(cfg.mboost?.open || {}) } });
export const mboostOn = (cfg) => mboostCfg(cfg).on;
const MONTHS = [1, 3];
const COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 20, 30];
const ST = { pending: '처리 대기', processing: '자동 처리 중', review: '확인 필요', done: '지급 완료', canceled: '취소 · 환불', kept: '실패 · 환불 불가' };
const autoOn = (env, mc) => !!(env.KK_API_KEY && mc.auto);
// 구매 로그: 원래 구매 로그 채널로 (자판기와 같은 모양)
async function boostBuyLog(env, cfg, months, user, count, total, oid, source = '디스코드') {
  const { purchaseLogView } = await import('./vending.js');
  const { purchaseLog } = await import('./logimg.js');
  return purchaseLog(env, cfg, { user, product: `서버 부스트 ${months}개월`, qty: count, total, source, oid }, purchaseLogView(user, `서버 부스트 ${months}개월 × ${count}`, total, source, oid));
}
// 구매 경로 (웹 주문만 기록 · 없으면 디스코드) → 로그 남길 때 꺼내 쓰고 지워요
const SRC = (oid) => `mbsrc:${oid}`;
async function takeSource(env, oid) {
  const r = await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(SRC(oid)).first().catch(() => null);
  if (r) await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(SRC(oid)).run().catch(() => {});
  return r?.v || '디스코드';
}
// 부스트 로그: 1개월 · 3개월 채널로 — 사용자 · 서버 · 들어간 개수 · 걸린 시간
const took = (sec) => { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60; return h ? `${h}시간 ${m}분` : m ? `${m}분 ${x}초` : `${x}초`; };
async function boostDetailLog(env, cfg, b, user, got, how) {
  const mc = mboostCfg(cfg);
  const ch = mc[`buyLog${b.months}`] || mc.buyLog;
  if (!ch) return;
  const full = got >= b.count, none = got <= 0;
  // 이미지 로그 (aplus-deco-img Worker) · 실패하면 아래 글자 로그로
  if (env.IMG) {
    try {
      const r = await env.IMG.fetch('https://img/boost-log', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        state: none ? 'failed' : full ? 'done' : 'partial', server: b.server_name || b.server_id, user: user.global_name || user.username || b.user_id,
        ok: `${got}개`, fail: `${Math.max(0, b.count - got)}개`, months: `${b.months}개월`, time: took(now() - b.created_at) }) });
      if (!r.ok) throw new Error(`img ${r.status}`);
      const data = new Uint8Array(await r.arrayBuffer());
      await send(env, ch, msg(container(none ? 'red' : full ? 'blue' : 'butter',
        gallery('attachment://boost.png'),
        text(`-# <@${b.user_id}> · 주문 #${b.order_id} · ${how} · ${ts(now())}`),
      ), { parse: [] }), [{ name: 'boost.png', data, type: 'image/png' }]);
      return;
    } catch (err) { console.log('boost img log', err.message); }
  }
  await send(env, ch, msg(container(none ? 'red' : full ? 'mint' : 'butter',
    section(`${head('spark', none ? '부스트 실패' : full ? '부스트 완료' : '부스트 일부 완료', `${b.months}개월 부스트`)}\n<@${b.user_id}>`, thumb(avatarUrl(user))),
    sep(),
    text(rows([
      ['사용자', `<@${b.user_id}> (${esc(user.global_name || user.username || b.user_id)})`],
      ['서버', esc(b.server_name || b.server_id)],
      ['들어간 부스트', `**${got}개** / 주문 ${b.count}개${!full && !none ? ` · ${b.count - got}개 환불` : none ? ' · 전액 환불' : ''}`],
      ['걸린 시간', took(now() - b.created_at)],
      ['처리', how],
    ])),
    text(`-# 부스트 로그 · 주문 #${b.order_id} · ${ts(now())}`),
  ), { parse: [] })).catch((err) => console.log('boost detail log', err.message));
}

// 킹콩 부스트 재고 (1분 캐시): { paused, 1: {price, stock}, 3: {...} }
export async function boostStock(env, fresh = false) {
  const hit = !fresh && await env.DB.prepare("SELECT v, exp FROM kv WHERE k = 'bstock:cat'").first();
  if (hit && hit.exp > now()) return JSON.parse(hit.v);
  const r = await kk(env, 'GET', '/boost/stock/catalog');
  const v = { paused: !!r.ordering_paused };
  for (const it of r.items || []) v[it.months] = { price: it.price, stock: Math.max(0, it.stock || 0) };
  await env.DB.prepare("INSERT OR REPLACE INTO kv (k, v, exp) VALUES ('bstock:cat', ?, ?)").bind(JSON.stringify(v), now() + 60).run();
  return v;
}
// 지금 살 수 있는 개수 (자동이면 킹콩 재고 · 원가가 판매가 이상이면 0)
export const boostAvailable = (...a) => available(...a);
async function available(env, mc, m) {
  if (!mc.open[m]) return 0;
  if (!autoOn(env, mc)) return mc.max;
  const st = await boostStock(env).catch(() => null);
  if (!st) return mc.max; // 킹콩에 연결 못 하면 대리 지급으로 받아요
  const it = st[m];
  if (st.paused || !it || it.price >= mc.prices[m]) return 0;
  return Math.min(mc.max, it.stock);
}

// 재고 현황용: 개월별 { open, stock(킹콩 재고 · 모르면 null), sellable }
export async function boostStockInfo(env, mc) {
  const st = autoOn(env, mc) ? await boostStock(env).catch(() => null) : null;
  return Object.fromEntries(MONTHS.map((m) => {
    const it = st?.[m];
    const ok = mc.open[m] && (!st || (!st.paused && it && it.price < mc.prices[m]));
    return [m, { open: !!mc.open[m], stock: st ? (ok ? it?.stock || 0 : 0) : null, price: mc.prices[m] }];
  }));
}

// 크론(1분마다): 킹콩 부스트 재고가 늘면 입고 로그 채널로 입고 알림 (10분에 한 번까지 · 그 사이 늘어난 건 모아서)
export async function cronBoostStock(env, gid) {
  if (!gid) return;
  const cfg = await getConfig(env, gid);
  const mc = mboostCfg(cfg);
  if (!mc.on || !autoOn(env, mc)) return;
  const info = await boostStockInfo(env, mc);
  if (MONTHS.some((m) => info[m].stock == null)) return; // 킹콩 연결 실패
  const cur = Object.fromEntries(MONTHS.map((m) => [m, info[m].stock]));
  const row0 = await env.DB.prepare("SELECT v FROM kv WHERE k = 'bstock:last'").first();
  const last = row0 ? JSON.parse(row0.v) : null;
  const save = (v) => env.DB.prepare("INSERT OR REPLACE INTO kv (k, v, exp) VALUES ('bstock:last', ?, ?)").bind(JSON.stringify(v), now() + 30 * 86400).run();
  if (!last) return save({ ...cur, at: 0 });
  const up = MONTHS.filter((m) => cur[m] > (last[m] || 0));
  if (!up.length) return save({ ...cur, at: last.at || 0 }); // 줄었으면 기준만 낮춰요
  if (now() - (last.at || 0) < 600) return; // 10분 안에 또 늘면 기준을 그대로 두고 다음에 모아서
  await save({ ...cur, at: now() });
  if (!cfg.logs?.restock) return;
  const role = cfg.restockRole;
  await sendLog(env, cfg, 'restock', container('mint',
    role ? text(`<@&${role}>`) : null,
    text(head('gift', '입고 알림', '서버 부스트')),
    sep(),
    text(up.map((m) => rows([['제품', `서버 부스트 ${m}개월`], ['입고', `+${cur[m] - (last[m] || 0)}개`], ['현재 재고', `${cur[m]}개`], ['가격', `${won(mc.prices[m])} · 부스트 1개`]])).join('\n\n')),
    sep(),
    text(`-# 입고 로그 · ${ts(now())}`),
    row(btn('vm:buy', '지금 구매하기', 'cart')),
  ), undefined, role ? { roles: [role] } : undefined);
}

// 구매 전 환불 불가 안내 (디스코드 · 웹 같은 문구) · 동의해야 주문돼요
export const BOOST_TERMS = [
  '19세 이상(연령 제한)으로 지정된 서버',
  '초대가 일시 정지된 서버',
  '가입 신청 · 참여 승인이 필요한 서버',
  '만료되거나 사용 횟수가 끝난 초대 링크',
  '그 밖에 부스트 계정이 서버에 들어갈 수 없는 경우',
];
export const BOOST_TERMS_NOTE = '위 이유로 부스트가 들어가지 못하면 환불되지 않아요.';
const AGREE = (oid) => `mbagree:${oid}`;
// 초대 링크로 미리 알 수 있는 건 결제 전에 막아요 (19금 서버 · 초대 정지)
const blockedServer = (g) => (g?.nsfw_level === 3 || g?.nsfw === true ? '19세 이상(연령 제한)으로 지정된 서버라 부스트를 넣을 수 없어요'
  : (g?.features || []).includes('INVITES_DISABLED') ? '초대가 일시 정지된 서버라 부스트를 넣을 수 없어요. 초대를 다시 켠 뒤 주문해주세요' : null);

const parseInvite = (s) => (String(s || '').trim().match(/(?:discord(?:app)?\.(?:gg|com\/invite)\/|^)([A-Za-z0-9-]{2,32})\/?$/) || [])[1] || null;

/* ───────────── 손님 ───────────── */
export async function mboostHome(c, note) {
  const mc = mboostCfg(await getConfig(c.env, c.gid));
  const av = Object.fromEntries(await Promise.all(MONTHS.map(async (m) => [m, await available(c.env, mc, m)])));
  const open = MONTHS.filter((m) => av[m] > 0);
  const v = container('blue',
    text(head('spark', '서버 부스트', '기간과 개수를 고르고 내 서버 초대 링크를 넣어주세요')),
    sep(),
    text(MONTHS.map((m) => `> **${m}개월** 부스트 1개 ${won(mc.prices[m])}${av[m] > 0 ? '' : ' · ~~지금은 품절~~'}`).join('\n')),
    text(autoOn(c.env, mc) ? '-# 결제하면 바로 자동으로 넣어드려요 (보통 몇 분) · 못 넣은 개수는 환불해요' : '-# 결제하면 담당자가 확인 후 직접 넣어드려요 (보통 몇 분 ~ 몇 시간) · 못 넣으면 전액 환불해요'),
    note ? text(`-# ${note}`) : null,
    open.length ? row(select('mb:dur', '기간 고르기', open.map((m) => ({ label: `${m}개월`, value: String(m), emoji: 'spark', description: `부스트 1개 ${won(mc.prices[m])}` })))) : text('-# 지금은 모든 기간이 품절이에요'),
    row(btn('mb:mine', '내 부스트 주문', 'receipt'), btn('buy:home', '뒤로', 'back')),
  );
  return c.i.message ? update(v) : reply(v);
}

async function countView(c, mc, m) {
  const av = await available(c.env, mc, m);
  if (av < 1) return mboostHome(c, `${m}개월은 지금 품절이에요`);
  return update(container('blue',
    text(head('spark', `서버 부스트 ${m}개월`, `부스트 1개 ${won(mc.prices[m])}`)),
    text('-# 서버 레벨: 2개 = 1레벨 · 7개 = 2레벨 · 14개 = 3레벨'),
    row(select(`mb:cnt:${m}`, '개수 고르기', COUNTS.filter((n) => n <= av).map((n) => ({ label: `${n}개`, value: String(n), description: won(mc.prices[m] * n) })))),
    row(btn('mb:home', '뒤로', 'back')),
  ));
}

async function confirmView(c, mc, m, n) {
  const u = await getUser(c.env, c.gid, c.uid);
  const total = mc.prices[m] * n;
  const lack = total > u.balance;
  return update(container('mint',
    text(head('receipt', '부스트 주문 확인', `${m}개월 · ${n}개`)),
    sep(),
    text(rows([['결제 금액', `${won(mc.prices[m])} × ${n}개 = ${won(total)}`], ['결제 후 잔액', won(u.balance - total)]])),
    sep(),
    text(`### ⚠️ 이런 서버는 부스트를 넣을 수 없어요\n${BOOST_TERMS.map((t) => `> ${t}`).join('\n')}\n**${BOOST_TERMS_NOTE}**`),
    lack ? text(`-# 잔액이 ${won(total - u.balance)} 부족해요`) : text('-# 아래 버튼을 누르면 위 내용에 동의한 것으로 보고, 다음 화면에서 초대 링크를 넣어 결제해요'),
    row(lack ? btn('vm:charge', '충전하기', 'coin') : btn(`mb:go:${m}:${n}`, '동의하고 초대 링크 넣기', 'check', { style: 3 }), btn(`mb:dur:${m}`, '뒤로', 'back')),
  ));
}

// 웹 · 장바구니: 기간별 1개 가격과 지금 고를 수 있는 개수
export async function mboostPackages(env, gid) {
  const mc = mboostCfg(await getConfig(env, gid));
  const durations = [];
  for (const m of MONTHS) {
    const av = mc.on ? await available(env, mc, m) : 0;
    durations.push({ months: m, unit: mc.prices[m], counts: COUNTS.filter((n) => n <= av && n <= mc.max) });
  }
  return { on: mc.on, auto: autoOn(env, mc), durations };
}
export const mboostPrice = (cfg, m) => (MONTHS.includes(m) ? mboostCfg(cfg).prices[m] : null);
// 웹 주문 (nolock: 장바구니가 결제 잠금을 이미 잡은 경우)
export const mboostOrder = (env, gid, uid, m, n, invite, opts = {}) => order({ env, gid, uid }, m, n, invite, opts);
// 웹 주문 상태: completed · failed · pending
export async function mboostStatusOf(env, oid) {
  const b = await env.DB.prepare('SELECT status FROM boost_manual WHERE order_id = ?').bind(oid).first();
  if (!b) return null;
  return b.status === 'done' ? 'completed' : b.status === 'canceled' ? 'failed' : b.status === 'kept' ? 'norefund' : 'pending';
}

async function order(c, m, n, inviteRaw, opts = {}) {
  const { env, gid } = c;
  const cfg = await getConfig(env, gid);
  const mc = mboostCfg(cfg);
  if (!mc.on || !mc.open[m] || !MONTHS.includes(m)) return { error: '지금은 이 기간을 주문할 수 없어요' };
  if (!COUNTS.includes(n) || n > mc.max) return { error: '개수를 다시 골라주세요' };
  const av = await available(env, mc, m);
  if (n > av) return { error: av ? `지금은 ${av}개까지 주문할 수 있어요` : `${m}개월은 지금 품절이에요` };
  const code = parseInvite(inviteRaw);
  if (!code) return { error: '초대 링크를 확인해주세요 (예: discord.gg/abcd)' };
  const inv = await rest(env, 'GET', `/invites/${code}?with_counts=true`).catch(() => null);
  if (!inv?.guild) return { error: '열리지 않는 초대 링크예요. 만료되지 않는 링크로 다시 넣어주세요' };
  const bad = blockedServer(inv.guild);
  if (bad) return { error: bad };
  if (!opts.agreed) return { error: `환불 불가 안내에 동의해야 주문할 수 있어요 · ${BOOST_TERMS_NOTE}`, agree: true };
  const total = mc.prices[m] * n;
  if (opts.price != null && opts.price !== total) return { changed: true, price: total };
  const run = async () => {
    await ensureUser(env, gid, c.uid).run();
    const paid = await env.DB.prepare('UPDATE users SET balance = balance - ?, total_spent = total_spent + ? WHERE guild_id = ? AND user_id = ? AND balance >= ?')
      .bind(total, total, gid, c.uid, total).run();
    if (paid.meta.changes !== 1) return { error: '잔액이 부족해요', lack: true };
    const pid = boostPid(cfg) || await ensureBoostProduct(env, gid);
    const o = await env.DB.prepare('INSERT INTO orders (guild_id, user_id, product_id, product_name, qty, total, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(gid, c.uid, pid, `서버 부스트 ${m}개월 ${n}개`, n, total, now()).first();
    await env.DB.prepare('INSERT INTO boost_manual (order_id, guild_id, user_id, months, count, invite, server_id, server_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(o.id, gid, c.uid, m, n, code, inv.guild.id, String(inv.guild.name || '').slice(0, 100), 'pending', now()).run();
    await env.DB.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind(AGREE(o.id), String(now())).run();
    if (opts.source && opts.source !== '디스코드') await env.DB.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind(SRC(o.id), String(opts.source)).run();
    let auto = null;
    if (autoOn(env, mc)) auto = await autoSubmit(env, cfg, o.id, m, n, code, total); // 실패하면 대리 지급으로
    await notifyAdmins(env, cfg, o.id, auto?.error);
    return { orderId: o.id, total, server: inv.guild.name, balance: (await getUser(env, gid, c.uid)).balance, auto: !!auto?.ok };
  };
  return opts.nolock ? run() : withPayLock(env, gid, c.uid, run);
}

function adminCard(b, user) {
  const color = b.status === 'done' ? 'mint' : b.status === 'canceled' || b.status === 'kept' ? 'red' : b.status === 'processing' ? 'sky' : 'butter';
  const manual = b.status === 'pending' || b.status === 'review';
  return container(color,
    section(`${head('spark', `부스트 주문 #${b.order_id} · ${ST[b.status]}`)}\n<@${b.user_id}>`, thumb(avatarUrl(user || { id: b.user_id }))),
    sep(),
    text(rows([['기간 · 개수', `${b.months}개월 · ${b.count}개`], ['서버', `${esc(b.server_name)} (${b.server_id})`], ['초대 링크', `https://discord.gg/${b.invite}`], ['결제', won(b.total || 0)]])),
    text(`-# 주문 ${ts(b.created_at)}${b.done_at ? ` · 처리 ${ts(b.done_at)} · <@${b.done_by}>` : ''}`),
    b.note ? text(`-# ${esc(b.note)}`) : null,
    b.agreed ? text(`-# 구매자가 환불 불가 안내(19금 · 초대 정지 · 가입 신청 서버 등)에 동의하고 주문했어요 · ${ts(b.agreed)}`) : null,
    b.status === 'processing' ? text('-# 킹콩 재고로 자동으로 넣는 중이에요 · 끝나면 이 카드가 바뀌어요') : null,
    manual ? text('-# 킹콩 사이트 → 부스트에서 위 초대 링크로 넣은 뒤 **지급 완료**를 눌러주세요') : null,
    manual ? row(btn(`mb:done:${b.order_id}`, '지급 완료', 'check', { style: 3 }), btn(`mb:cancel:${b.order_id}`, '취소 · 환불', 'cross', { style: 4 })) : null,
    b.status === 'kept' ? text('-# 킹콩이 환불하지 않아 구매자에게도 환불하지 않았어요 · 그래도 돌려주려면 아래 버튼') : null,
    b.status === 'kept' ? row(btn(`mb:cancel:${b.order_id}`, '그래도 환불', 'cross', { style: 4 })) : null,
  );
}
const loadOrder = async (env, oid) => {
  const b = await env.DB.prepare('SELECT b.*, o.total FROM boost_manual b JOIN orders o ON o.id = b.order_id WHERE b.order_id = ?').bind(oid).first();
  if (b) b.agreed = Number((await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(AGREE(oid)).first().catch(() => null))?.v || 0) || null;
  return b;
};

async function notifyAdmins(env, cfg, oid, reason) {
  const b = { ...(await loadOrder(env, oid)), note: reason ? `자동 주문 실패 → 대리 지급으로 넘어왔어요: ${reason}` : null };
  const ch = mboostCfg(cfg).log || cfg.logs?.admin;
  if (!ch) return;
  const m = await send(env, ch, msg(adminCard(b), { parse: [] })).catch((err) => { console.log('mboost notify', err.message); return null; });
  if (m) await env.DB.prepare('UPDATE boost_manual SET msg_channel = ?, msg_id = ? WHERE order_id = ?').bind(m.channel_id, m.id, oid).run();
}

async function finish(c, oid, status) {
  const { env, gid } = c;
  const prev = await env.DB.prepare('SELECT status FROM boost_manual WHERE order_id = ? AND guild_id = ?').bind(oid, gid).first();
  const ok2 = status === 'canceled' ? ['pending', 'review', 'kept'] : ['pending', 'review'];
  const r = await env.DB.prepare(`UPDATE boost_manual SET status = ?, done_at = ?, done_by = ? WHERE order_id = ? AND guild_id = ? AND status IN (${ok2.map(() => '?').join(', ')})`)
    .bind(status, now(), c.uid, oid, gid, ...ok2).run();
  if (r.meta.changes !== 1) return reply(fail('이미 처리된 주문이에요'));
  const b = await loadOrder(env, oid);
  const cfg = await getConfig(env, gid);
  if (status === 'canceled') {
    // 환불 불가로 마감된 주문을 관리자가 돌려줄 때는 이미 일부 환불한 만큼 빼고
    const done0 = prev?.status === 'kept' ? Number((await env.DB.prepare('SELECT refund FROM order_costs WHERE order_id = ?').bind(oid).first())?.refund || 0) : 0;
    b.total -= done0;
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET balance = balance + ?, total_spent = MAX(0, total_spent - ?) WHERE guild_id = ? AND user_id = ?').bind(b.total, b.total, gid, b.user_id),
      env.DB.prepare('INSERT OR IGNORE INTO refunds (order_id, guild_id, amount, restocked, created_by, created_at) VALUES (?, ?, ?, 0, ?, ?)').bind(oid, gid, b.total, c.uid, now()),
    ]);
    await takeSource(env, oid);
    await sendDM(env, b.user_id, msg(container('red', text(head('cross', '부스트를 넣지 못했어요', `주문 #${oid} · ${won(b.total)}을 잔액으로 돌려드렸어요`)), text('-# 궁금한 점은 문의 티켓으로 알려주세요')))).catch(() => {});
    await boostDetailLog(env, cfg, b, await rest(env, 'GET', `/users/${b.user_id}`).catch(() => ({ id: b.user_id })), 0, `관리자 취소 · <@${c.uid}>`);
    await adminLog(env, cfg, c.uid, '부스트 주문 취소 · 환불', `#${oid} <@${b.user_id}> ${b.months}개월 ${b.count}개 · ${won(b.total)}`).catch(() => {});
  } else {
    const { recordOrderCost } = await import('./profit.js');
    const ak = JSON.parse((await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(`mbk:${oid}`).first())?.v || 'null');
    await recordOrderCost(env, gid, oid, ak?.cost ?? (mboostCfg(cfg).costs[b.months] || 0) * b.count).catch(() => {});
    await sendDM(env, b.user_id, msg(container('mint', text(head('spark', '서버 부스트 완료', `${esc(b.server_name)} · ${b.months}개월 ${b.count}개`)), text('-# 서버 설정 → 서버 부스트에서 확인할 수 있어요 · 이용해주셔서 감사해요')))).catch(() => {});
    const user = await rest(env, 'GET', `/users/${b.user_id}`).catch(() => ({ id: b.user_id }));
    await boostBuyLog(env, cfg, b.months, user, b.count, b.total, oid, await takeSource(env, oid));
    await boostDetailLog(env, cfg, b, user, b.count, `대리 지급 · <@${c.uid}>`);
  }
  if (b.msg_channel && b.msg_id && !(c.i.message?.id === b.msg_id)) await rest(env, 'PATCH', `/channels/${b.msg_channel}/messages/${b.msg_id}`, msg(adminCard(b))).catch(() => {});
  return c.i.message ? update(adminCard(b)) : reply(ok(ST[status]));
}

async function myOrders(c) {
  const { results } = await c.env.DB.prepare('SELECT b.*, o.total FROM boost_manual b JOIN orders o ON o.id = b.order_id WHERE b.guild_id = ? AND b.user_id = ? ORDER BY b.order_id DESC LIMIT 8').bind(c.gid, c.uid).all();
  return reply(container('blue',
    text(head('receipt', '내 부스트 주문')),
    results.length ? text(results.map((b) => `> #${b.order_id} · ${b.months}개월 ${b.count}개 · ${esc(b.server_name)} · **${ST[b.status]}** · ${ts(b.created_at, 'R')}`).join('\n')) : text('-# 아직 부스트 주문이 없어요'),
  ));
}

/* ───────────── 관리자: /부스트관리 (설정 + 부스트 로그) ───────────── */
async function adminView(c, asUpdate, note) {
  const { env, gid } = c;
  const mc = mboostCfg(await getConfig(env, gid));
  const { results: pend } = await env.DB.prepare("SELECT b.*, o.total FROM boost_manual b JOIN orders o ON o.id = b.order_id WHERE b.guild_id = ? AND b.status IN ('pending', 'review', 'processing') ORDER BY b.order_id LIMIT 10").bind(gid).all();
  const stock = autoOn(env, mc) ? await boostStock(env).catch(() => null) : null;
  const byMonth = {};
  for (const m of MONTHS) {
    const { results } = await env.DB.prepare("SELECT b.*, o.total FROM boost_manual b JOIN orders o ON o.id = b.order_id WHERE b.guild_id = ? AND b.months = ? AND b.status IN ('done', 'canceled') ORDER BY b.done_at DESC LIMIT 8").bind(gid, m).all();
    const sum = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(b.count), 0) AS boosts, COALESCE(SUM(o.total - COALESCE(oc.refund, 0)), 0) AS sales, COALESCE(SUM(oc.cost), 0) AS cost FROM boost_manual b JOIN orders o ON o.id = b.order_id LEFT JOIN order_costs oc ON oc.order_id = o.id WHERE b.guild_id = ? AND b.months = ? AND b.status = 'done'").bind(gid, m).first();
    byMonth[m] = { recent: results, sum };
  }
  const logBlock = (m) => {
    const { recent, sum } = byMonth[m];
    return text(`**${m}개월 부스트 로그**\n-# 지급 완료 ${sum.n}건 · 부스트 ${sum.boosts}개 · 매출 ${won(sum.sales)} · 차액 ${won(sum.sales - sum.cost)}\n${recent.length ? recent.map((b) => `> #${b.order_id} <@${b.user_id}> ${b.count}개 · ${esc(b.server_name)} · **${ST[b.status]}** · ${ts(b.done_at, 'R')}`).join('\n') : '-# 아직 없어요'}`);
  };
  const v = container('sky',
    text(head('spark', '부스트 관리', mc.on ? (autoOn(env, mc) ? '판매 중 (자동)' : '판매 중 (대리 지급)') : '판매 꺼짐')),
    sep(),
    text(rows([
      ['가격', MONTHS.map((m) => `${m}개월 ${won(mc.prices[m])}${mc.open[m] ? '' : ' (품절)'}`).join(' · ')],
      ['한 번에 최대', `${mc.max}개`],
      autoOn(env, mc) ? ['킹콩 재고 · 원가', stock ? MONTHS.map((m) => `${m}개월 ${stock[m] ? `${won(stock[m].price)} · ${stock[m].stock}개` : '없음'}`).join(' / ') + (stock.paused ? ' · **주문 중지됨**' : '') : '확인 못 함'] : null,
      ['주문 알림 채널', mc.log ? `<#${mc.log}>` : '미설정 (관리자 로그로 보내요)'],
      ['구매 로그', '원래 구매 로그 채널 (자판기와 같은 모양)'],
      ['1개월 부스트 로그', mc.buyLog1 || mc.buyLog ? `<#${mc.buyLog1 || mc.buyLog}>` : '미설정'],
      ['3개월 부스트 로그', mc.buyLog3 || mc.buyLog ? `<#${mc.buyLog3 || mc.buyLog}>` : '미설정'],
    ])),
    text(`**처리 대기 ${pend.length}건**\n${pend.length ? pend.map((b) => `> #${b.order_id} <@${b.user_id}> ${b.months}개월 ${b.count}개 · ${esc(b.server_name)} · discord.gg/${b.invite} · **${ST[b.status]}** · ${ts(b.created_at, 'R')}`).join('\n') : '-# 없어요'}`),
    sep(),
    logBlock(1),
    logBlock(3),
    note ? text(`-# ${note}`) : null,
    pend.some((b) => b.status !== 'processing') ? row(select('mbs:pick', '처리할 주문 고르기', pend.filter((b) => b.status !== 'processing').map((b) => ({ label: `#${b.order_id} · ${b.months}개월 ${b.count}개`, value: String(b.order_id), description: String(b.server_name).slice(0, 90), emoji: 'spark' })))) : null,
    row(channelSelect('mbs:log', '부스트 주문 알림 채널 (관리자용)', mc.log)),
    row(channelSelect('mbs:buylog1', '1개월 부스트 로그 채널 (개수 · 시간 · 서버)', mc.buyLog1 || mc.buyLog)),
    row(channelSelect('mbs:buylog3', '3개월 부스트 로그 채널 (개수 · 시간 · 서버)', mc.buyLog3 || mc.buyLog)),
    row(
      btn('mbs:toggle', mc.on ? '판매 끄기' : '판매 켜기', mc.on ? 'cross' : 'check', { style: mc.on ? 4 : 3 }),
      btn('mbs:price', '가격 · 최대 개수', 'edit'),
      btn('mbs:auto', mc.auto ? '자동 끄기 (대리 지급)' : '자동 켜기', 'spark'),
      btn('mbs:open1', mc.open[1] ? '1개월 품절로' : '1개월 판매', 'clock'),
      btn('mbs:open3', mc.open[3] ? '3개월 품절로' : '3개월 판매', 'clock'),
    ),
  );
  return asUpdate ? update(v) : reply(v);
}
export const cmdMBoost = (c) => adminView(c, false);

export async function handleMBoost(c) {
  const [ns, act, a1, a2] = c.args;
  const { env, gid } = c;
  if (ns === 'mb') {
    const mc = mboostCfg(await getConfig(env, gid));
    if (act === 'done' || act === 'cancel') {
      if (!c.admin) return reply(fail('관리자만 처리할 수 있어요'));
      return finish(c, parseInt(a1, 10), act === 'done' ? 'done' : 'canceled');
    }
    if (act === 'mine') return myOrders(c);
    if (!mc.on) return reply(fail('지금은 서버 부스트를 판매하지 않아요'));
    if (act === 'home') return mboostHome(c);
    if (act === 'dur') return countView(c, mc, parseInt(a1 ?? c.values?.[0], 10));
    if (act === 'cnt') return confirmView(c, mc, parseInt(a1, 10), parseInt(c.values?.[0], 10));
    if (act === 'go') return modal(`mb:m:${a1}:${a2}`, '부스트 받을 서버', input('invite', '서버 초대 링크', { placeholder: 'https://discord.gg/abcd', max: 100, description: '만료되지 않는 링크로 넣어주세요' }));
    if (act === 'm') {
      const m = parseInt(a1, 10), n = parseInt(a2, 10);
      return c.defer(async () => {
        const r = await order(c, m, n, c.fields.invite, { agreed: true }); // 동의 버튼을 눌러야 이 창이 열려요
        if (r.busy) return msg(busyView());
        if (r.error) return msg(container('red', text(head('cross', '주문하지 못했어요', r.error)), row(r.lack ? btn('vm:charge', '충전하기', 'coin') : null, btn('mb:home', '돌아가기', 'back'))));
        return msg(container('mint',
          text(head('check', '부스트 주문 접수', `${esc(r.server)} · ${m}개월 ${n}개`)),
          sep(),
          text(rows([['결제 금액', won(r.total)], ['남은 잔액', won(r.balance)], ['주문 번호', `#${r.orderId}`]])),
          text(r.auto ? '-# 자동으로 넣고 있어요 · 보통 몇 분 안에 끝나고 DM으로 알려드려요 · 못 넣은 개수는 환불돼요' : '-# 담당자가 확인 후 넣어드리고 DM으로 알려드려요 · 못 넣으면 전액 환불돼요'),
          row(btn('mb:mine', '내 부스트 주문', 'receipt')),
        ));
      }, { pending: ordering() });
    }
    return null;
  }
  // mbs: 관리자 설정
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  const set = async (patch, title, body) => {
    const cfg = await setConfig(env, gid, (cf) => { cf.mboost = { ...mboostCfg(cf), ...patch }; });
    await adminLog(env, cfg, c.uid, title, body).catch(() => {});
  };
  if (act === 'toggle') {
    const mc = mboostCfg(await getConfig(env, gid));
    if (!mc.on) await ensureBoostProduct(env, gid);
    await set({ on: !mc.on }, `서버 부스트 판매 ${mc.on ? '끔' : '켬'} (대리 지급)`);
    return adminView(c, true);
  }
  if (act === 'auto') { const mc = mboostCfg(await getConfig(env, gid)); await set({ auto: !mc.auto }, `부스트 자동 주문 ${mc.auto ? '끔 (대리 지급)' : '켬'}`); return adminView(c, true); }
  if (act === 'open1' || act === 'open3') {
    const m = act === 'open1' ? 1 : 3;
    const mc = mboostCfg(await getConfig(env, gid));
    await set({ open: { ...mc.open, [m]: !mc.open[m] } }, `부스트 ${m}개월 ${mc.open[m] ? '품절' : '판매'}`);
    return adminView(c, true);
  }
  if (act === 'buylog1' || act === 'buylog3') {
    const m = act.slice(-1);
    await set({ [`buyLog${m}`]: c.values?.[0] || null }, `${m}개월 부스트 구매 로그 채널 변경`, c.values?.[0] ? `<#${c.values[0]}>` : '해제 (일반 구매 로그로)');
    return adminView(c, true);
  }
  if (act === 'log') { await set({ log: c.values?.[0] || null }, '부스트 주문 알림 채널 변경', c.values?.[0] ? `<#${c.values[0]}>` : '해제'); return adminView(c, true); }
  if (act === 'price') {
    const mc = mboostCfg(await getConfig(env, gid));
    return modal('mbs:pm', '부스트 가격',
      input('p1', '1개월 · 부스트 1개 가격 (원)', { value: String(mc.prices[1]), max: 7 }),
      input('p3', '3개월 · 부스트 1개 가격 (원)', { value: String(mc.prices[3]), max: 7 }),
      input('max', '한 번에 최대 개수', { value: String(mc.max), max: 3 }),
      input('costs', '킹콩 원가 1개월/3개월 (차액 계산용, 예: 300/600)', { value: `${mc.costs[1]}/${mc.costs[3]}`, max: 15, required: false }));
  }
  if (act === 'pm') {
    const num = (v) => parseInt(String(v || '').replace(/[^\d]/g, ''), 10);
    const p1 = num(c.fields.p1), p3 = num(c.fields.p3), max = num(c.fields.max);
    if (!(p1 >= 100) || !(p3 >= 100) || !(max >= 1 && max <= 30)) return update(fail('가격은 100원 이상 · 최대 개수는 1~30개로 입력해주세요'));
    const [c1, c3] = String(c.fields.costs || '').split('/').map(num);
    const costs = c1 >= 0 && c3 >= 0 ? { 1: c1, 3: c3 } : mboostCfg(await getConfig(env, gid)).costs;
    await set({ prices: { 1: p1, 3: p3 }, costs, max }, '부스트 가격 변경', `1개월 ${won(p1)} · 3개월 ${won(p3)} · 최대 ${max}개 · 원가 ${won(costs[1])}/${won(costs[3])}`);
    return adminView(c, true);
  }
  if (act === 'pick') {
    const b = await loadOrder(env, parseInt(c.values?.[0], 10));
    if (!b) return reply(fail('주문을 찾을 수 없어요'));
    return reply(adminCard(b));
  }
  return null;
}

/* ───────────── 킹콩 자동 주문 ───────────── */
async function autoSubmit(env, cfg, oid, m, n, code, paid) {
  const mc = mboostCfg(cfg);
  const idem = `mbst-${env.WEB_GUILD_ID || 'g'}-${oid}`; // 같은 주문은 두 번 결제되지 않게
  try {
    const q = await kk(env, 'POST', '/boost/stock/quote', { months: m, quantity: n, invite: `https://discord.gg/${code}` });
    const cost = Number(q.total);
    if (!q.quote_id || !(cost > 0)) return { error: '견적을 받지 못했어요' };
    if (cost >= paid) return { error: `원가 ${won(cost)}가 판매가 ${won(paid)} 이상이에요` }; // 손해 보고 팔지 않음
    const r = await kk(env, 'POST', '/boost/stock/order', { quote_id: q.quote_id }, { 'Idempotency-Key': idem });
    const kid = r.order_id || r.id || r.order?.id;
    if (!kid) return { error: '주문 번호를 받지 못했어요' };
    await env.DB.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind(`mbk:${oid}`, JSON.stringify({ kid, cost, unit: cost / n, at: now(), paid, n })).run();
    await env.DB.prepare("UPDATE boost_manual SET status = 'processing' WHERE order_id = ?").bind(oid).run();
    await env.DB.prepare("DELETE FROM kv WHERE k = 'bstock:cat'").run();
    return { ok: true, kid, cost };
  } catch (err) {
    if (err instanceof KKError && err.status === 402) return { error: '킹콩 잔액이 부족해요' };
    return { error: err instanceof KKError ? (err.data?.err || `킹콩 오류 ${err.status}`) : '킹콩에 연결하지 못했어요' };
  }
}

// 자동 주문 결과 확인 (크론 1분 · 게이트웨이 5초)
export async function cronMBoost(env) {
  const { results } = await env.DB.prepare("SELECT k, v FROM kv WHERE k LIKE 'mbk:%' LIMIT 20").all();
  for (const { k, v } of results) {
    const oid = parseInt(k.slice(4), 10);
    const rec = JSON.parse(v);
    if (rec.closed) continue;
    const b = await loadOrder(env, oid);
    if (!b || b.status !== 'processing') { await env.DB.prepare('UPDATE kv SET v = ? WHERE k = ?').bind(JSON.stringify({ ...rec, closed: true }), k).run(); continue; }
    let o;
    try { o = await kk(env, 'GET', `/boost/stock/orders/${encodeURIComponent(rec.kid)}`); } catch { continue; }
    o = o.order || o;
    const st = String(o.status || '');
    if (!['delivered', 'partial', 'failed', 'completed', 'cancelled', 'canceled'].includes(st)) continue;
    const delivered = Number(o.delivered ?? o.done ?? (st === 'delivered' ? rec.n : st === 'failed' ? 0 : NaN));
    // 킹콩이 알려준 실패 사유 (필드 이름이 정해져 있지 않아 흔한 이름을 차례로 · 원문도 같이 남겨요)
    const why = [o.fail_reason, o.failure_reason, o.error_message, o.error, o.reason, o.message, o.note, o.no_refund_reason].find((x) => x && typeof x === 'string') || null;
    // 킹콩이 환불해 준 개수 (알려주면 그대로 · 금액만 주면 개당 원가로 나눠서)
    const rq = Number(o.refunded_quantity ?? o.refund_quantity ?? NaN);
    const ra = Number(o.refund_amount ?? o.refunded_amount ?? NaN);
    const refundN = Number.isFinite(rq) ? rq : Number.isFinite(ra) && rec.unit ? Math.round(ra / rec.unit) : null;
    await settle(env, b, rec, st, Number.isFinite(delivered) ? delivered : null, o.no_refund_reason || null, { why, kid: rec.kid, raw: JSON.stringify(o).slice(0, 700), refundN });
    const now2 = await loadOrder(env, oid);
    if (now2?.status === 'review') await env.DB.prepare('UPDATE kv SET v = ? WHERE k = ?').bind(JSON.stringify({ ...rec, closed: true, status: st }), k).run(); // 관리자 처리 때 원가 기록용으로 남겨요
    else await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(k).run();
  }
}

async function settle(env, b, rec, st, delivered, noRefund, info = {}) {
  // 실패 · 일부 실패는 원인을 관리자 로그에 남겨요 (킹콩 주문 번호 · 상태 · 사유 · 응답 원문)
  const failLog = (cfg, title, got) => adminLog(env, cfg, null, title,
    `#${b.order_id} <@${b.user_id}> ${b.months}개월 ${got}/${b.count}개 · ${esc(b.server_name || b.server_id)}\n> 킹콩 주문 \`${esc(info.kid || '?')}\` · 상태 \`${esc(st)}\`\n> 사유: **${esc(info.why || '킹콩이 사유를 안 보냈어요')}**${info.raw ? `\n\`\`\`json\n${info.raw.replace(/`/g, "'")}\n\`\`\`` : ''}`).catch(() => {});
  const gid = b.guild_id, oid = b.order_id;
  const cfg = await getConfig(env, gid);
  const { recordOrderCost } = await import('./profit.js');
  const set = (status, note) => env.DB.prepare("UPDATE boost_manual SET status = ?, done_at = ?, done_by = 'auto' WHERE order_id = ? AND status = 'processing'").bind(status, now(), oid).run();
  // 환불은 킹콩이 환불해 준 만큼만: 킹콩이 환불 안 함(no_refund_reason) → 우리도 환불 안 함
  const got = Math.max(0, Math.min(b.count, st === 'failed' || st === 'cancelled' || st === 'canceled' ? 0 : delivered ?? (st === 'delivered' || st === 'completed' ? b.count : 0)));
  const miss = b.count - got;
  const back = noRefund ? 0 : info.refundN != null ? Math.max(0, Math.min(miss, info.refundN)) : miss; // 킹콩이 돌려준 개수
  const kept = miss - back; // 못 넣었지만 킹콩이 환불 안 한 개수 → 구매자도 환불 없음
  const refund = back ? (back === b.count ? b.total : Math.floor((b.total / b.count) * back)) : 0;
  const reason = noRefund || info.why || null;
  const user = await rest(env, 'GET', `/users/${b.user_id}`).catch(() => ({ id: b.user_id }));
  if (got <= 0 && !kept) { // 전부 실패 · 킹콩도 전액 환불 → 전액 환불
    await set('canceled');
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET balance = balance + ?, total_spent = MAX(0, total_spent - ?) WHERE guild_id = ? AND user_id = ?').bind(b.total, b.total, gid, b.user_id),
      env.DB.prepare('INSERT OR IGNORE INTO refunds (order_id, guild_id, amount, restocked, created_by, created_at) VALUES (?, ?, ?, 0, ?, ?)').bind(oid, gid, b.total, 'auto', now()),
    ]);
    await takeSource(env, oid);
    await sendDM(env, b.user_id, msg(container('red', text(head('cross', '부스트를 넣지 못했어요', `주문 #${oid} · ${won(b.total)}을 잔액으로 돌려드렸어요`))))).catch(() => {});
    await boostDetailLog(env, cfg, b, user, 0, '자동 · 실패');
    await failLog(cfg, '⚠️ 부스트 자동 실패 · 전액 환불', 0);
    await refreshCard(env, oid, info.why ? `킹콩: ${info.why}` : null);
    return;
  }
  if (refund) await env.DB.prepare('UPDATE users SET balance = balance + ?, total_spent = MAX(0, total_spent - ?) WHERE guild_id = ? AND user_id = ?').bind(refund, refund, gid, b.user_id).run();
  await recordOrderCost(env, gid, oid, Math.round((rec.unit || 0) * (got + kept)), refund).catch(() => {});
  const keptNote = kept ? `${kept}개는 넣지 못했지만, 구매 전 안내(19금 · 초대 정지 · 가입 신청 서버 등)대로 공급처에서 환불되지 않아 환불되지 않아요${reason ? ` · 사유: ${reason}` : ''}` : null;
  if (got <= 0) { // 하나도 못 넣었는데 킹콩이 환불 안 함 → 환불 불가로 마감
    await set('kept');
    await takeSource(env, oid);
    await sendDM(env, b.user_id, msg(container('red', text(head('cross', '부스트를 넣지 못했어요', `주문 #${oid} · ${esc(b.server_name || '')}`)),
      text(`-# ${esc(keptNote)}${refund ? ` · ${back}개분 ${won(refund)}은 잔액으로 돌려드렸어요` : ''}`),
      text('-# 궁금한 점은 문의 티켓으로 알려주세요')))).catch(() => {});
    await boostDetailLog(env, cfg, b, user, 0, '자동 · 실패 (환불 불가)');
    await failLog(cfg, `⚠️ 부스트 자동 실패 · 환불 불가${refund ? ` (일부 ${won(refund)} 환불)` : ''}`, 0);
    await refreshCard(env, oid, `킹콩 환불 없음 → 환불 불가${reason ? ` · ${reason}` : ''}`);
    return;
  }
  await set('done');
  if (miss) await failLog(cfg, `⚠️ 부스트 일부 실패 · ${refund ? `${back}개분 환불` : ''}${refund && kept ? ' · ' : ''}${kept ? `${kept}개 환불 불가` : ''}`, got);
  await sendDM(env, b.user_id, msg(container('mint', text(head('spark', '서버 부스트 완료', `${esc(b.server_name)} · ${b.months}개월 ${got}개`)),
    refund ? text(`-# ${back}개는 넣지 못해 ${won(refund)}을 잔액으로 돌려드렸어요`) : null,
    keptNote ? text(`-# ${esc(keptNote)}`) : null,
    !miss ? text('-# 서버 설정 → 서버 부스트에서 확인할 수 있어요 · 이용해주셔서 감사해요') : null))).catch(() => {});
  await boostBuyLog(env, cfg, b.months, user, got, b.total - refund, oid, await takeSource(env, oid));
  await boostDetailLog(env, cfg, b, user, got, '자동');
  await refreshCard(env, oid, miss ? [refund ? `${back}개 못 넣음 · ${won(refund)} 환불` : null, kept ? `${kept}개 킹콩 환불 없음 → 환불 불가` : null].filter(Boolean).join(' · ') : null);
}

async function refreshCard(env, oid, note) {
  const b = await loadOrder(env, oid);
  if (b?.msg_channel && b.msg_id) await rest(env, 'PATCH', `/channels/${b.msg_channel}/messages/${b.msg_id}`, msg(adminCard({ ...b, note }))).catch(() => {});
}
