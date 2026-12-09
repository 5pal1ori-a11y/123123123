// 서버 부스트 자동 판매: 운영자가 준비한 부스트 계정(토큰) 풀로 고객 서버에 부스트를 올려줘요.
// 킹콩 부스트 API(POST /boost/quote → /boost/jobs → GET /boost/jobs/{id}) 사용. 계정 관리(복구·초기화 등) 작업은 쓰지 않아요.
import {
  text, sep, section, thumb, gallery, container, row, btn, select, input, modal, update, reply, msg, fail, won, ts, now, esc, head, rows, img,
} from './ui.js';
import { getConfig, setConfig, getUser, ensureUser, sendLog, adminLog, kvGet } from './store.js';
import { rest, send, sendDM, avatarUrl } from './discord.js';
import { onSpentChanged } from './perks.js';
import { KKError } from './kk.js';

const BASE = 'https://api.kingkongs.xyz/api/v1/boost';
export const BOOST_NAME = '서버 부스트';
// 판매 중지: 킹콩 부스트 스토어가 API로 열리면 true 로 다시 켜요
export const BOOST_ON = false;
const OFF_MSG = '서버 부스트 판매는 잠시 중단됐어요';
// 개당 가격: 1개월 500원 · 3개월 800원 (기간은 계정의 니트로 기간으로 정해져요)
const DEF = { perAccount: 2, productId: null, prices: { 1: 500, 3: 800 } };
export const MONTHS = [1, 3];
export const boostCfg = (cfg) => ({ ...DEF, ...(cfg.boost || {}), prices: { ...DEF.prices, ...(cfg.boost?.prices || {}) } });
export const unitOf = (cfg, months) => boostCfg(cfg).prices[months];
export const boostPid = (cfg) => cfg.boost?.productId || null;
const INVITE = /(?:discord\.gg\/|discord\.com\/invite\/)?([a-zA-Z0-9-]{2,25})\s*$/;

async function kk(env, method, path, body, headers = {}) {
  if (!env.KK_API_KEY) throw new KKError(0, { err: '부스트 API 키가 설정되지 않았어요' });
  const res = await fetch(BASE + path, {
    method,
    headers: { 'X-API-Key': env.KK_API_KEY, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new KKError(res.status, data);
  return data;
}

function friendly(err) {
  if (!(err instanceof KKError)) return '공급처와 연결하지 못했어요. 잠시 후 다시 시도해주세요';
  if (err.status === 0) return err.message;
  if (err.status === 402) return '지금은 부스트를 올릴 수 없어요. 관리자에게 문의해주세요';
  if (err.status === 409) return '가격이 방금 바뀌었어요. 다시 시도해주세요';
  if (err.status === 400) return err.data?.err || '초대 링크를 확인해주세요';
  return err.data?.err || '부스트를 처리하지 못했어요';
}

export const parseInvite = (s) => {
  const m = INVITE.exec(String(s || '').trim());
  return m ? m[1] : null;
};
const accountsFor = (cfg, boosts) => Math.ceil(boosts / Math.max(1, boostCfg(cfg).perAccount));

/* ───────────── 계정 풀 (기간별) ───────────── */
export async function freeTokens(env, gid, months, limit) {
  const { results } = await env.DB.prepare("SELECT id, token FROM boost_accounts WHERE guild_id = ? AND months = ? AND status = 'free' ORDER BY id LIMIT ?").bind(gid, months, limit).all();
  return results;
}
export const freeCount = async (env, gid, months) =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM boost_accounts WHERE guild_id = ? AND months = ? AND status = 'free'").bind(gid, months).first()).n;
// 지금 올릴 수 있는 최대 부스트 수
export const maxBoosts = async (env, cfg, gid, months) => (await freeCount(env, gid, months)) * Math.max(1, boostCfg(cfg).perAccount);
// 고를 수 있는 개수 (계정당 부스트의 배수, 최대 25개 항목)
export function countOptions(cfg, max) {
  const per = Math.max(1, boostCfg(cfg).perAccount);
  const out = [];
  for (let n = per; n <= max && out.length < 25; n += per) out.push(n);
  return out;
}

/* ───────────── 제품 자동 등록 ───────────── */
export async function ensureBoostProduct(env, gid) {
  const cfg = await getConfig(env, gid);
  const cur = boostPid(cfg);
  if (cur && await env.DB.prepare('SELECT id FROM products WHERE id = ? AND guild_id = ?').bind(cur, gid).first()) return cur;
  let cat = await env.DB.prepare("SELECT id FROM categories WHERE guild_id = ? AND name = ?").bind(gid, BOOST_NAME).first();
  if (!cat) {
    cat = await env.DB.prepare('INSERT INTO categories (guild_id, name, emoji, description, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .bind(gid, BOOST_NAME, null, '내 서버에 부스트를 올려요', now()).first();
  }
  const p = await env.DB.prepare('INSERT INTO products (guild_id, category_id, name, price, description, image, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(gid, cat.id, BOOST_NAME, 0, '원하는 개수를 고르고 내 서버 초대 링크를 넣으면 부스트를 올려드려요.', null, now()).first();
  await setConfig(env, gid, (cf) => { cf.boost = { ...boostCfg(cf), productId: p.id }; });
  return p.id;
}

/* ───────────── 결제 · 작업 ───────────── */
const pendKey = (oid) => `bst:${oid}`;
const savePending = (env, oid, rec) =>
  env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, NULL) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(pendKey(oid), JSON.stringify(rec)).run();
export const boostPendingOf = async (env, oid) => JSON.parse((await kvGet(env, pendKey(oid))) || 'null');

// 결제: 토큰 확보 → 견적 → 잔액 차감 → 주문 생성 → 작업 접수(실패 시 환불 · 토큰 반환)
export async function boostPurchase(env, gid, user, months, boosts, inviteRaw, source) {
  if (!BOOST_ON) return { error: OFF_MSG };
  const cfg = await getConfig(env, gid);
  const pid = boostPid(cfg);
  if (!pid) return { error: '서버 부스트가 준비되지 않았어요' };
  if ((cfg.hiddenProducts || []).includes(pid)) return { error: '판매가 중지된 제품이에요' };
  const unit = MONTHS.includes(months) ? unitOf(cfg, months) : null;
  if (unit == null) return { error: '기간을 다시 골라주세요' };
  if (!Number.isInteger(boosts) || boosts < 1 || boosts > 100 || boosts % Math.max(1, boostCfg(cfg).perAccount)) return { error: '부스트 개수를 다시 골라주세요' };
  const invite = parseInvite(inviteRaw);
  if (!invite) return { error: '서버 초대 링크를 확인해주세요 (예: discord.gg/abcd)' };

  const need = accountsFor(cfg, boosts);
  const toks = await freeTokens(env, gid, months, need);
  if (toks.length < need) {
    await adminLog(env, cfg, null, '서버 부스트 · 계정 부족', `${months}개월 부스트 ${boosts}개에 계정 ${need}개가 필요한데 ${toks.length}개뿐이에요\n-# 부스트설정에서 ${months}개월 계정을 추가해주세요`).catch(() => {});
    return { error: '지금은 부스트 재고가 부족해요. 잠시 후 다시 시도해주세요' };
  }
  const ids = toks.map((t) => t.id);
  // 토큰 임시 확보 (동시 주문이 같은 토큰을 쓰지 않도록)
  const hold = await env.DB.prepare(`UPDATE boost_accounts SET status = 'hold' WHERE id IN (${ids.map(() => '?').join(',')}) AND status = 'free'`).bind(...ids).run();
  if (hold.meta.changes !== need) {
    await env.DB.prepare(`UPDATE boost_accounts SET status = 'free' WHERE id IN (${ids.map(() => '?').join(',')}) AND status = 'hold'`).bind(...ids).run();
    return { error: '잠시 후 다시 시도해주세요' };
  }
  const release = () => env.DB.prepare(`UPDATE boost_accounts SET status = 'free', order_id = NULL WHERE id IN (${ids.map(() => '?').join(',')}) AND status != 'used'`).bind(...ids).run();

  let quote;
  try {
    quote = await kk(env, 'POST', '/quote', { tool: 'boost', tokens: toks.map((t) => t.token), invite, boosts_needed: boosts });
  } catch (err) { await release(); return { error: friendly(err) }; }
  const cost = quote.total; // 공급가 (운영자 잔액에서 빠지는 금액)
  const price = unit * boosts; // 고객이 내는 금액 (개당 가격 × 개수)

  await ensureUser(env, gid, user.id).run();
  const before = await getUser(env, gid, user.id);
  const paid = await env.DB.prepare('UPDATE users SET balance = balance - ?, total_spent = total_spent + ? WHERE guild_id = ? AND user_id = ? AND balance >= ?')
    .bind(price, price, gid, user.id, price).run();
  if (paid.meta.changes !== 1) { await release(); return { error: `잔액이 ${won(price - before.balance)} 부족해요`, lack: price - before.balance }; }

  const order = await env.DB.prepare('INSERT INTO orders (guild_id, user_id, product_id, product_name, qty, total, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(gid, user.id, pid, `${BOOST_NAME} ${months}개월 ${boosts}개`, 1, price, now()).first();
  await env.DB.prepare(`UPDATE boost_accounts SET order_id = ? WHERE id IN (${ids.map(() => '?').join(',')})`).bind(order.id, ...ids).run();
  const idem = `boost-${gid}-${order.id}`;
  const rec = {
    gid, oid: order.id, uid: user.id, uname: user.global_name || user.username || '', avatar: user.avatar || null,
    months, boosts, invite, tokenIds: ids, cost, price, quoteId: quote.quote_id, idem, jid: null, source, at: now(),
    spentBefore: before.total_spent, spentAfter: before.total_spent + price,
  };
  try {
    const r = await kk(env, 'POST', '/jobs', { quote_id: quote.quote_id }, { 'Idempotency-Key': idem });
    rec.jid = r.job_id || r.id;
  } catch (err) {
    if (err instanceof KKError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
      // 확정 실패 → 결제 취소 · 토큰 반환
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET balance = balance + ?, total_spent = total_spent - ? WHERE guild_id = ? AND user_id = ?').bind(price, price, gid, user.id),
        env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(order.id),
        env.DB.prepare(`UPDATE boost_accounts SET status = 'free', order_id = NULL WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids),
      ]);
      if (err.status === 402) await adminLog(env, cfg, null, '서버 부스트 · 공급처 잔액 부족', '킹콩 API 잔액을 충전해주세요').catch(() => {});
      return { error: friendly(err) };
    }
    // 응답 끊김 → 대기, 같은 견적·요청번호로 크론에서 재접수
  }
  await savePending(env, order.id, rec);
  const guild = await rest(env, 'GET', `/guilds/${gid}`).catch(() => null);
  const upTier = await onSpentChanged(env, cfg, gid, user.id, rec.spentBefore, rec.spentAfter, guild?.name).catch(() => null);
  const u = await getUser(env, gid, user.id);
  return { rec, balance: u.balance, upTier };
}

// 작업 상태 확인 → 완료 시 토큰 소모 · DM · 로그, 실패 시 환불 · 토큰 반환
export async function boostSettle(env, rec) {
  if (!rec.jid) {
    try {
      const r = await kk(env, 'POST', '/jobs', { quote_id: rec.quoteId }, { 'Idempotency-Key': rec.idem });
      rec.jid = r.job_id || r.id;
      await savePending(env, rec.oid, rec);
    } catch (err) {
      if (err instanceof KKError && err.status === 409) return finish(env, rec, false, '견적이 만료됐어요'); // 재접수 불가 → 환불
      if (err instanceof KKError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) return finish(env, rec, false, friendly(err));
      return { status: 'pending' };
    }
  }
  let job;
  try { job = await kk(env, 'GET', `/jobs/${encodeURIComponent(rec.jid)}`); } catch { return { status: 'pending' }; }
  if (job.status === 'completed' && (job.done || 0) >= 1) return finish(env, rec, true);
  if (job.status === 'partial' || job.status === 'failed' || job.status === 'cancelled') return finish(env, rec, false, job.status === 'partial' ? '일부만 처리돼 전액 환불했어요' : '부스트에 실패했어요');
  return { status: 'pending' };
}

async function finish(env, rec, ok, why) {
  const claim = await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(pendKey(rec.oid)).run();
  if (claim.meta.changes !== 1) return { status: 'done-elsewhere' };
  const cfg = await getConfig(env, rec.gid);
  const user = { id: rec.uid, avatar: rec.avatar, global_name: rec.uname };
  const ids = rec.tokenIds || [];
  const ph = ids.map(() => '?').join(',');
  try {
    if (ok) {
      if (ids.length) await env.DB.prepare(`UPDATE boost_accounts SET status = 'used' WHERE id IN (${ph})`).bind(...ids).run();
      let dmOk = true;
      try {
        await sendDM(env, rec.uid, msg(container('mint',
          gallery(img(env, 'done')),
          text(head('rocket', '서버 부스트 완료', `${rec.months || 1}개월 · 부스트 ${rec.boosts}개`)),
          sep(),
          text(rows([['서버', `discord.gg/${esc(rec.invite)}`], ['부스트', `${rec.boosts}개`], ['기간', `${rec.months || 1}개월`]])),
          text('-# 서버 설정 → 부스트 상태에서 확인할 수 있어요. 반영까지 잠시 걸릴 수 있어요'),
          sep(),
          text(`-# 주문 #${rec.oid} · ${ts(now())}`),
        )));
      } catch { dmOk = false; }
      await sendLog(env, cfg, 'purchase', container('mint',
        section(`${head('rocket', '서버 부스트 완료')}\n<@${rec.uid}>`, thumb(avatarUrl(user))),
        sep(),
        text(rows([['상품', `${BOOST_NAME} ${rec.months || 1}개월 ${rec.boosts}개`], ['서버', `discord.gg/${esc(rec.invite)}`], ['금액', won(rec.price)], ['공급가', won(rec.cost)]])),
        sep(),
        text(`-# 구매 로그 · ${rec.source || '디스코드'} · 주문 #${rec.oid} · ${ts(now())}${dmOk ? '' : ' · DM 실패'}`),
      ));
      return { status: 'completed', dmOk };
    }
    // 실패 → 토큰 반환 · 전액 환불
    await env.DB.batch([
      ...(ids.length ? [env.DB.prepare(`UPDATE boost_accounts SET status = 'free', order_id = NULL WHERE id IN (${ph})`).bind(...ids)] : []),
      env.DB.prepare('UPDATE users SET balance = balance + ?, total_spent = MAX(0, total_spent - ?) WHERE guild_id = ? AND user_id = ?').bind(rec.price, rec.price, rec.gid, rec.uid),
      env.DB.prepare('INSERT OR IGNORE INTO refunds (order_id, guild_id, amount, restocked, created_by, created_at) VALUES (?, ?, ?, 0, ?, ?)').bind(rec.oid, rec.gid, rec.price, 'system', now()),
    ]);
    await sendDM(env, rec.uid, msg(container('red',
      text(head('cross', '서버 부스트 실패', '결제 금액을 잔액으로 돌려드렸어요')),
      sep(),
      text(rows([['상품', `${BOOST_NAME} ${rec.months || 1}개월 ${rec.boosts}개`], ['환불', won(rec.price)]])),
      text(`-# 주문 #${rec.oid} · ${esc(why || '')}`),
    ))).catch(() => {});
    await adminLog(env, cfg, null, '서버 부스트 실패 · 자동 환불', `<@${rec.uid}> · ${rec.boosts}개 · ${won(rec.price)}\n-# 주문 #${rec.oid} · ${esc(why || '')}`).catch(() => {});
    return { status: 'failed', error: why };
  } catch (err) {
    await savePending(env, rec.oid, rec);
    throw err;
  }
}

export async function boostWait(env, rec, ms = 18000) {
  const total = env.KK_WAIT_MS != null ? Number(env.KK_WAIT_MS) : ms;
  const gap = Math.min(2500, Math.max(5, total / 3));
  const end = Date.now() + total;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, gap));
    const r = await boostSettle(env, rec).catch(() => ({ status: 'pending' }));
    if (r.status !== 'pending') return r;
  }
  return { status: 'pending' };
}

export async function cronBoost(env) {
  const { results } = await env.DB.prepare("SELECT v FROM kv WHERE k LIKE 'bst:%' LIMIT 20").all();
  for (const { v } of results) {
    const rec = JSON.parse(v);
    await boostSettle(env, rec).catch((err) => console.log('boost settle', rec.oid, err.message));
  }
}

/* ───────────── 고객 화면 (자판기) ───────────── */
// 1) 기간 고르기 → 2) 개수 고르기 → 3) 확인 → 4) 초대 링크 → 결제
export async function boostHome(c, note) {
  const cfg = await getConfig(c.env, c.gid);
  const u = await getUser(c.env, c.gid, c.uid);
  const opts = [];
  for (const m of MONTHS) {
    const max = await maxBoosts(c.env, cfg, c.gid, m);
    if (max > 0) opts.push({ label: `${m}개월 부스트`, value: String(m), emoji: 'rocket', description: `개당 ${won(unitOf(cfg, m))} · 최대 ${max}개` });
  }
  const view = container('mint',
    gallery(img(c.env, 'buy')),
    text(head('rocket', BOOST_NAME, '기간과 개수를 고르고 내 서버 초대 링크를 넣으면 부스트를 올려드려요')),
    sep(),
    text(rows([...MONTHS.map((m) => [`${m}개월`, `개당 ${won(unitOf(cfg, m))}`]), ['내 잔액', won(u.balance)]])),
    note ? text(`-# ${note}`) : null,
    opts.length ? row(select('bst:dur', '기간 선택', opts)) : text('-# 지금은 부스트 재고가 부족해요. 잠시 후 다시 시도해주세요'),
    text('-# 미리 준비된 부스트 계정으로 올려드려요 · 반영까지 잠시 걸릴 수 있어요'),
  );
  return c.i.message ? update(view) : msg(view);
}

async function pickCount(c, months) {
  const cfg = await getConfig(c.env, c.gid);
  const unit = unitOf(cfg, months);
  if (!MONTHS.includes(months) || unit == null) return update(fail('기간을 다시 골라주세요'));
  const max = await maxBoosts(c.env, cfg, c.gid, months);
  const counts = countOptions(cfg, max);
  return update(container('mint',
    text(head('rocket', `${BOOST_NAME} · ${months}개월`, `개당 ${won(unit)}`)),
    sep(),
    counts.length
      ? row(select(`bst:cnt:${months}`, '부스트 개수 선택', counts.map((n) => ({ label: `부스트 ${n}개`, value: String(n), emoji: 'rocket', description: won(unit * n) }))))
      : text('-# 지금은 이 기간의 부스트 재고가 부족해요'),
    text('-# 서버 레벨 1은 2개, 레벨 2는 7개, 레벨 3은 14개가 필요해요'),
    row(btn('bst:home', '뒤로', 'back')),
  ));
}

async function confirm(c, months, boosts) {
  const cfg = await getConfig(c.env, c.gid);
  const unit = unitOf(cfg, months);
  if (!MONTHS.includes(months) || unit == null || !(boosts >= 1)) return update(fail('다시 골라주세요'));
  const price = unit * boosts;
  const u = await getUser(c.env, c.gid, c.uid);
  const lack = price > u.balance;
  return update(container('mint',
    text(head('rocket', `${BOOST_NAME} ${months}개월 ${boosts}개`, won(price))),
    sep(),
    text(rows([['기간', `${months}개월`], ['개수', `${boosts}개 × ${won(unit)}`], ['가격', won(price)], ['내 잔액', won(u.balance)], ['결제 후 잔액', lack ? `${won(price - u.balance)} 부족` : won(u.balance - price)]])),
    text('-# 다음에서 **내 서버 초대 링크**를 넣어주세요'),
    sep(),
    row(
      lack ? btn('vm:charge', '충전하기', 'coin') : btn(`bst:go:${months}:${boosts}`, '초대 링크 입력', 'edit', { style: 3 }),
      btn(`bst:dur:${months}`, '뒤로', 'back'),
    ),
  ));
}

function inviteModal(months, boosts) {
  return modal(`bst:m:${months}:${boosts}`, `서버 부스트 ${months}개월 ${boosts}개`,
    input('invite', '내 서버 초대 링크', { max: 100, placeholder: 'discord.gg/abcd', description: '만료되지 않는 초대 링크를 넣어주세요' }));
}

function pay(c, months, boosts, invite) {
  return c.defer(async () => {
    const res = await boostPurchase(c.env, c.gid, c.user, months, boosts, invite, '디스코드');
    if (res.error) {
      return msg(container('red',
        text(head('cross', '부스트 실패', esc(res.error))),
        row(res.lack ? btn('vm:charge', '충전하기', 'coin') : null, btn('bst:home', '돌아가기', 'back')),
      ));
    }
    const r = await boostWait(c.env, res.rec);
    const rec = res.rec;
    const base = [['기간', `${months}개월`], ['개수', `${boosts}개`], ['서버', `discord.gg/${esc(rec.invite)}`], ['결제 금액', won(rec.price)], ['남은 잔액', won(res.balance)]];
    const tier = res.upTier ? text(`-# ${esc(res.upTier.name)} 등급이 됐어요 · 앞으로 ${res.upTier.discount}% 할인`) : null;
    if (r.status === 'completed') {
      return msg(container('mint', text(head('check', '서버 부스트 완료', r.dmOk ? 'DM으로도 안내를 보냈어요' : '')), sep(), text(rows(base)), tier));
    }
    if (r.status === 'failed') {
      return msg(container('red', text(head('cross', '부스트 실패', '결제 금액을 잔액으로 돌려드렸어요')), text(rows([['개수', `${boosts}개`], ['환불', won(rec.price)]]))));
    }
    return msg(container('mint',
      text(head('clock', '부스트 처리 중', '완료되면 DM으로 알려드려요')),
      sep(),
      text(rows(base)),
      text(`-# 주문 #${rec.oid} · 보통 몇 분 안에 반영돼요. 실패하면 자동으로 환불돼요`),
      tier,
    ));
  });
}

export async function handleBoost(c) {
  if (!BOOST_ON) return reply(fail(OFF_MSG));
  const [ns, act, a1, a2] = c.args;
  if (ns === 'bst') {
    const m = parseInt(a1, 10);
    if (act === 'home') return boostHome(c);
    if (act === 'dur') return pickCount(c, parseInt(a1 ?? c.values?.[0], 10));
    if (act === 'cnt') return confirm(c, m, parseInt(c.values?.[0], 10));
    if (act === 'go') return inviteModal(m, parseInt(a2, 10));
    if (act === 'm') return pay(c, m, parseInt(a2, 10), c.fields.invite);
  }
  return null;
}

/* ───────────── 관리자: /부스트설정 ───────────── */
async function settingsView(c, asUpdate, note) {
  const cfg = await getConfig(c.env, c.gid);
  const b = boostCfg(cfg);
  const free1 = await freeCount(c.env, c.gid, 1), free3 = await freeCount(c.env, c.gid, 3);
  const free = free1 + free3;
  const used = (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM boost_accounts WHERE guild_id = ? AND status = 'used'").bind(c.gid).first()).n;
  const pending = (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM kv WHERE k LIKE 'bst:%'").first()).n;
  const view = container('sky',
    text(head('rocket', '서버 부스트 설정', '킹콩 부스트 API · 미리 준비한 계정으로 판매')),
    sep(),
    text(rows([
      ['연동', c.env.KK_API_KEY ? '연결됨' : '**API 키 없음**'],
      ['가격', MONTHS.map((m) => `${m}개월 개당 ${won(b.prices[m])}`).join(' · ')],
      ['사용 가능 계정', `1개월 ${free1}개 · 3개월 ${free3}개 (사용 중 ${used}개)`],
      ['계정당 부스트', `${b.perAccount}개`],
      ['처리 대기', `${pending}건`],
      ['제품', boostPid(cfg) ? `#${boostPid(cfg)}` : '미등록'],
    ])),
    free === 0 ? text('-# 사용 가능한 부스트 계정이 없어요. **1개월 / 3개월 계정 추가**로 넣어주세요') : null,
    note ? text(`-# ${note}`) : null,
    sep(),
    row(btn('bsts:tok:1', '1개월 계정 추가', 'plus'), btn('bsts:tok:3', '3개월 계정 추가', 'plus'), btn('bsts:pack', '가격 · 계정당 부스트', 'edit'), btn('vs:home', '자판기설정', 'back')),
  );
  return asUpdate ? update(view) : reply(view);
}

const int = (v) => parseInt(String(v ?? '').replace(/[,\s원]/g, ''), 10);

export async function cmdBoost(c) {
  if (!BOOST_ON) return reply(fail(OFF_MSG));
  await ensureBoostProduct(c.env, c.gid);
  return settingsView(c, false);
}

export async function handleBoostAdmin(c) {
  if (!BOOST_ON) return reply(fail(OFF_MSG));
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  const [, act, a1] = c.args;
  const { env, gid } = c;
  if (act === 'home') { await ensureBoostProduct(env, gid); return settingsView(c, true); }
  if (act === 'tok') {
    const m = parseInt(a1, 10) === 3 ? 3 : 1;
    return modal(`bsts:tokm:${m}`, `${m}개월 부스트 계정 추가`, input('tokens', '토큰 (한 줄에 1개)', { style: 2, max: 4000, placeholder: `${m}개월 니트로 계정 토큰을 한 줄에 하나씩` }));
  }
  if (act === 'tokm') {
    const months = parseInt(a1, 10) === 3 ? 3 : 1;
    const lines = [...new Set(String(c.fields.tokens || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s.length > 20))];
    let added = 0;
    for (let i = 0; i < lines.length; i += 50) {
      const batch = lines.slice(i, i + 50);
      const r = await env.DB.batch(batch.map((t) => env.DB.prepare("INSERT OR IGNORE INTO boost_accounts (guild_id, token, months, status, created_at) VALUES (?, ?, ?, 'free', ?)").bind(gid, t, months, now())));
      added += r.reduce((a, x) => a + x.meta.changes, 0);
    }
    await adminLog(env, await getConfig(env, gid), c.uid, '부스트 계정 추가', `${months}개월 +${added}개 (중복 제외)`);
    return settingsView(c, true, `${months}개월 계정 ${added}개를 추가했어요`);
  }
  if (act === 'pack') {
    const b = boostCfg(await getConfig(env, gid));
    return modal('bsts:packm', '부스트 가격',
      input('p1', '1개월 개당 가격 (원)', { value: b.prices[1], max: 7 }),
      input('p3', '3개월 개당 가격 (원)', { value: b.prices[3], max: 7 }),
      input('perAccount', '계정 1개가 올리는 부스트 수', { value: b.perAccount, max: 1, description: '보통 니트로 계정은 2개예요' }));
  }
  if (act === 'packm') {
    const per = int(c.fields.perAccount), p1 = int(c.fields.p1), p3 = int(c.fields.p3);
    if (!(per >= 1 && per <= 2)) return update(fail('계정당 부스트는 1 또는 2로 입력해주세요'));
    if (!(p1 >= 0) || !(p3 >= 0)) return update(fail('가격은 숫자로 입력해주세요'));
    const cfg = await setConfig(env, gid, (cf) => { cf.boost = { ...boostCfg(cf), perAccount: per, prices: { 1: p1, 3: p3 } }; });
    await adminLog(env, cfg, c.uid, '부스트 가격 변경', `1개월 개당 ${won(p1)} · 3개월 개당 ${won(p3)} · 계정당 ${per}개`);
    return settingsView(c, true, '저장했어요');
  }
  return update(fail('알 수 없는 메뉴예요'));
}
