// 쿠폰 · 등급(VIP) · 블랙리스트 · 입금자명 고정 · 재입고 알림 · 추첨
import {
  e, img, text, sep, gallery, container, row, btn, linkBtn, select, input, modal, reply, update, msg, fail, ok,
  won, ts, now, esc, head, rows, modalUser, modalRole,
} from './ui.js';
import { getConfig, setConfig, getUser, ensureUser, adminLog } from './store.js';
import { rest, send, sendDM } from './discord.js';
import { refreshPanels } from './live.js';

const int = (v) => {
  const n = parseInt(String(v ?? '').replace(/[,\s원%]/g, ''), 10);
  return Number.isFinite(n) ? n : NaN;
};
const norm = (s) => String(s || '').replace(/\s/g, '').toLowerCase();
export const maskName = (n) => {
  const s = String(n || '');
  if (s.length <= 1) return s;
  if (s.length === 2) return `${s[0]}*`;
  return s[0] + '*'.repeat(s.length - 2) + s[s.length - 1];
};

/* ───────────── 블랙리스트 ───────────── */
export async function isBlacklisted(env, gid, uid) {
  if (!gid || !uid) return null;
  return env.DB.prepare('SELECT reason FROM blacklist WHERE guild_id = ? AND user_id = ?').bind(gid, uid).first();
}
export const blockedView = (bl) => reply(fail(bl.reason ? `사유: ${bl.reason}` : '관리자에게 문의해주세요', '이용이 제한된 계정이에요'));

/* ───────────── 입금자명 고정 ───────────── */
export async function depositorOf(env, gid, uid) {
  return (await env.DB.prepare('SELECT name FROM depositors WHERE guild_id = ? AND user_id = ?').bind(gid, uid).first())?.name || null;
}
export const depositorMismatch = (locked, name) => locked && norm(locked) !== norm(name);
export const lockDepositor = (env, gid, uid, name) =>
  env.DB.prepare('INSERT OR IGNORE INTO depositors (guild_id, user_id, name, created_at) VALUES (?, ?, ?, ?)').bind(gid, uid, name, now()).run();

/* ───────────── 등급 ───────────── */
export const tiersOf = (cfg) => [...(cfg.tiers || [])].sort((a, b) => a.min - b.min);
export function tierOf(cfg, spent) {
  const list = tiersOf(cfg).filter((t) => spent >= t.min);
  return list[list.length - 1] || null;
}
export function nextTier(cfg, spent) {
  return tiersOf(cfg).find((t) => t.min > spent) || null;
}

/* ───────────── /역할혜택 공개 패널 ───────────── */
const krw = (n) => `₩${Math.trunc(n || 0).toLocaleString('en-US')}`;
export async function tierBenefitsPanel(env, gid) {
  const cfg = await getConfig(env, gid);
  const list = tiersOf(cfg);
  return container(0xFACC15,
    text('## 역할별 혜택\n누적 구매 금액에 따라 등급 역할이 자동으로 지급되고,\n보유 등급에 따라 모든 상품 할인 혜택을 받을 수 있어요.'),
    sep(),
    text(list.length ? list.map((t) => `${t.role ? `<@&${t.role}>` : `**${esc(t.name)}**`} — ${t.discount ? `모든 상품 **${t.discount}% 할인**` : '기본 등급'}\n-# 누적 구매 ${krw(t.min)} 이상`).join('\n') : '-# 아직 등급이 없어요'),
    sep(),
    text('할인은 현재 등급 하나를 기준으로 결제할 때 자동 적용돼요.'),
    row(btn('tr:me', '내 등급 확인', 'crown')),
  );
}

// 내 등급 (본인에게만)
export async function myTierView(c) {
  const cfg = await getConfig(c.env, c.gid);
  const u = await getUser(c.env, c.gid, c.uid);
  const t = tierOf(cfg, u.total_spent), nx = nextTier(cfg, u.total_spent);
  const prev = t?.min || 0;
  const pct = nx ? Math.max(0, Math.min(1, (u.total_spent - prev) / Math.max(1, nx.min - prev))) : 1;
  const bar = '█'.repeat(Math.round(pct * 12)) + '░'.repeat(12 - Math.round(pct * 12));
  return reply(container(0xFACC15,
    text(head('crown', '내 등급', t ? esc(t.name) : '아직 등급이 없어요')),
    sep(),
    text(rows([
      ['현재 등급', t ? `${t.role ? `<@&${t.role}>` : esc(t.name)} · ${t.discount ? `${t.discount}% 할인` : '기본 등급'}` : '없음'],
      ['누적 구매', krw(u.total_spent)],
      nx ? ['다음 등급', `${nx.role ? `<@&${nx.role}>` : esc(nx.name)} · ${krw(nx.min - u.total_spent)} 남음`] : ['다음 등급', '최고 등급이에요'],
    ])),
    nx ? text(`\`${bar}\` ${Math.round(pct * 100)}%`) : null,
  ));
}

async function applyTierRoles(env, cfg, gid, uid, tier) {
  for (const t of tiersOf(cfg)) {
    if (!t.role) continue;
    if (tier && t.role === tier.role) {
      await rest(env, 'PUT', `/guilds/${gid}/members/${uid}/roles/${t.role}`, undefined, { reason: 'A+ DECO 등급' }).catch(() => {});
    } else {
      await rest(env, 'DELETE', `/guilds/${gid}/members/${uid}/roles/${t.role}`, undefined, { reason: 'A+ DECO 등급' }).catch(() => {});
    }
  }
}

// 구매 후 등급이 바뀌었으면 역할 지급 + DM
export async function onSpentChanged(env, cfg, gid, uid, before, after, guildName) {
  const a = tierOf(cfg, before), b = tierOf(cfg, after);
  if ((a?.name || null) === (b?.name || null)) return null;
  await applyTierRoles(env, cfg, gid, uid, b);
  if (b) {
    const nx = nextTier(cfg, after);
    await sendDM(env, uid, msg(container('blue',
      text(head('crown', `${esc(b.name)} 등급이 됐어요`, esc(guildName || 'A+ DECO'))),
      sep(),
      text(rows([['등급 할인', `${b.discount}%`], ['누적 구매', won(after)], nx ? ['다음 등급', `${esc(nx.name)} · ${won(nx.min - after)} 남음`] : null])),
    ))).catch(() => {});
  }
  return b;
}

/* ───────────── 쿠폰 ───────────── */
export const normCode = (s) => String(s || '').trim().toUpperCase();

export async function checkCoupon(env, gid, uid, code, subtotal) {
  code = normCode(code);
  const cp = await env.DB.prepare('SELECT * FROM coupons WHERE guild_id = ? AND code = ?').bind(gid, code).first();
  if (!cp) return { error: '없는 쿠폰이에요' };
  if (cp.expires_at && cp.expires_at <= now()) return { error: '기간이 지난 쿠폰이에요' };
  if (cp.max_uses && cp.used >= cp.max_uses) return { error: '모두 사용된 쿠폰이에요' };
  if (cp.min_total && subtotal < cp.min_total) return { error: `${won(cp.min_total)} 이상 구매 시 사용할 수 있어요` };
  if (cp.per_user) {
    const u = await env.DB.prepare('SELECT COUNT(*) AS n FROM coupon_uses WHERE guild_id = ? AND code = ? AND user_id = ?').bind(gid, code, uid).first();
    if (u.n >= cp.per_user) return { error: '이미 사용한 쿠폰이에요' };
  }
  return { coupon: cp };
}

export async function claimCoupon(env, gid, code) {
  const r = await env.DB.prepare('UPDATE coupons SET used = used + 1 WHERE guild_id = ? AND code = ? AND (max_uses = 0 OR used < max_uses) AND (expires_at IS NULL OR expires_at > ?)')
    .bind(gid, code, now()).run();
  return r.meta.changes === 1;
}
export const releaseCoupon = (env, gid, code) => env.DB.prepare('UPDATE coupons SET used = MAX(0, used - 1) WHERE guild_id = ? AND code = ?').bind(gid, code).run();
export const recordCouponUse = (env, gid, code, uid, orderId) =>
  env.DB.prepare('INSERT INTO coupon_uses (guild_id, code, user_id, order_id, created_at) VALUES (?, ?, ?, ?, ?)').bind(gid, code, uid, orderId, now()).run();

const couponLabel = (cp) => (cp.type === 'percent' ? `${cp.value}% 할인` : `${won(cp.value)} 할인`);

// 결제 금액 계산: 등급 할인 → 쿠폰 할인 (fixed: 정가 고정 상품 — 할인 없음)
export async function quote(env, cfg, gid, uid, unitPrice, qty, code, fixed) {
  const u = await getUser(env, gid, uid);
  const sub = unitPrice * qty;
  if (fixed) return { sub, tier: null, tierDisc: 0, coupon: null, couponDisc: 0, couponErr: code ? '이 상품은 할인이 적용되지 않아요' : null, total: sub, balance: u.balance, spent: u.total_spent };
  const tier = tierOf(cfg, u.total_spent);
  const tierDisc = tier ? Math.floor((sub * tier.discount) / 100) : 0;
  const after = sub - tierDisc;
  let coupon = null, couponDisc = 0, couponErr = null;
  if (code) {
    const r = await checkCoupon(env, gid, uid, code, sub);
    if (r.error) couponErr = r.error;
    else {
      coupon = r.coupon;
      couponDisc = coupon.type === 'percent' ? Math.floor((after * coupon.value) / 100) : Math.min(coupon.value, after);
    }
  }
  return { sub, tier, tierDisc, coupon, couponDisc, couponErr, total: after - couponDisc, balance: u.balance, spent: u.total_spent };
}
export const quoteRows = (q) => [
  ['상품 금액', won(q.sub)],
  q.tierDisc ? [`${esc(q.tier.name)} 등급 할인`, `-${won(q.tierDisc)}`] : null,
  q.couponDisc ? [`쿠폰 ${esc(q.coupon.code)}`, `-${won(q.couponDisc)}`] : null,
  ['결제 금액', won(q.total)],
];

/* ───────────── 재입고 알림 ───────────── */
export async function isSubscribed(env, gid, pid, uid) {
  return !!(await env.DB.prepare('SELECT 1 AS x FROM restock_subs WHERE guild_id = ? AND product_id = ? AND user_id = ?').bind(gid, pid, uid).first());
}
export async function toggleSub(env, gid, pid, uid) {
  if (await isSubscribed(env, gid, pid, uid)) {
    await env.DB.prepare('DELETE FROM restock_subs WHERE guild_id = ? AND product_id = ? AND user_id = ?').bind(gid, pid, uid).run();
    return false;
  }
  await env.DB.prepare('INSERT OR IGNORE INTO restock_subs (guild_id, product_id, user_id, pending, created_at) VALUES (?, ?, ?, 0, ?)').bind(gid, pid, uid, now()).run();
  return true;
}
export const markRestock = (env, gid, pid) =>
  env.DB.prepare('UPDATE restock_subs SET pending = 1 WHERE guild_id = ? AND product_id = ?').bind(gid, pid).run();

// 크론: 1분에 10명씩 DM
export async function sendRestockDMs(env) {
  const { results } = await env.DB.prepare(`SELECT r.guild_id, r.product_id, r.user_id, p.name, p.price,
      (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL) AS stock
    FROM restock_subs r JOIN products p ON p.id = r.product_id WHERE r.pending = 1 LIMIT 10`).all();
  for (const r of results) {
    await env.DB.prepare('DELETE FROM restock_subs WHERE guild_id = ? AND product_id = ? AND user_id = ?').bind(r.guild_id, r.product_id, r.user_id).run();
    if (r.stock < 1) continue;
    await sendDM(env, r.user_id, msg(container('mint',
      text(head('bell', '재입고 알림', '신청하신 제품이 입고됐어요')),
      sep(),
      text(rows([['제품', esc(r.name)], ['재고', `${r.stock}개`], ['가격', won(r.price)]])),
      row(linkBtn(`https://discord.com/channels/${r.guild_id}`, '서버로 이동', 'send')),
    ))).catch(() => {});
  }
  // 제품이 삭제된 신청 정리
  await env.DB.prepare('DELETE FROM restock_subs WHERE pending = 1 AND product_id NOT IN (SELECT id FROM products)').run();
}

/* ───────────── /자판기설정 화면들 ───────────── */
async function couponView(c, note) {
  const { results } = await c.env.DB.prepare('SELECT * FROM coupons WHERE guild_id = ? ORDER BY created_at DESC LIMIT 20').bind(c.gid).all();
  const line = (cp) => {
    const st = cp.expires_at && cp.expires_at <= now() ? '만료' : cp.max_uses && cp.used >= cp.max_uses ? '소진' : '사용 가능';
    return `> **${cp.code}** ${couponLabel(cp)} · ${cp.used}${cp.max_uses ? `/${cp.max_uses}` : ''}회 사용 · ${st}` +
      `${cp.min_total ? ` · ${won(cp.min_total)} 이상` : ''}${cp.expires_at ? ` · ${ts(cp.expires_at, 'R')} 만료` : ''}`;
  };
  return update(container('sky',
    text(head('receipt', '쿠폰 관리', note || `쿠폰 ${results.length}개`)),
    sep(),
    text(results.length ? results.map(line).join('\n') : '-# 만든 쿠폰이 없어요'),
    row(btn('pk:cpadd', '쿠폰 만들기', 'plus'), btn('pk:cpdel', '쿠폰 삭제', 'minus', { disabled: !results.length }), btn('vs:home', '뒤로', 'back')),
  ));
}

async function tierView(c, note) {
  const cfg = await getConfig(c.env, c.gid);
  const list = tiersOf(cfg);
  return update(container('sky',
    text(head('crown', '등급 설정', note || '누적 구매 금액에 따라 할인과 역할을 줘요')),
    sep(),
    text(list.length ? list.map((t) => `> **${esc(t.name)}** ${won(t.min)} 이상 · ${t.discount}% 할인${t.role ? ` · <@&${t.role}>` : ''}`).join('\n') : '-# 등급이 없어요'),
    row(btn('pk:tadd', '등급 추가', 'plus', { disabled: list.length >= 10 }), btn('pk:tdel', '등급 삭제', 'minus', { disabled: !list.length }), btn('vs:home', '뒤로', 'back')),
  ));
}

async function blacklistView(c, note) {
  const { results } = await c.env.DB.prepare('SELECT * FROM blacklist WHERE guild_id = ? ORDER BY created_at DESC LIMIT 25').bind(c.gid).all();
  return update(container('red',
    text(head('lock', '블랙리스트', note || `${results.length}명 · 구매 · 충전 · 티켓 · 건의 · 추첨 이용 제한`)),
    sep(),
    text(results.length ? results.map((b) => `> <@${b.user_id}> ${b.reason ? esc(b.reason) : '사유 없음'} · ${ts(b.created_at, 'd')}`).join('\n') : '-# 등록된 유저가 없어요'),
    row(btn('pk:bladd', '추가', 'plus'), btn('pk:bldel', '해제', 'minus', { disabled: !results.length }), btn('vs:home', '뒤로', 'back')),
  ));
}

async function depositorView(c, note) {
  const { results } = await c.env.DB.prepare('SELECT * FROM depositors WHERE guild_id = ? ORDER BY created_at DESC LIMIT 15').bind(c.gid).all();
  return update(container('sky',
    text(head('edit', '입금자명 고정', note || '첫 충전이 승인되면 그 이름으로 고정돼요')),
    sep(),
    text(results.length ? results.map((d) => `> <@${d.user_id}> **${esc(d.name)}**`).join('\n') : '-# 고정된 입금자명이 없어요'),
    row(btn('pk:dep', '변경 · 초기화', 'edit'), btn('vs:home', '뒤로', 'back')),
  ));
}

async function settings(c, act) {
  const { env, gid } = c;
  const f = c.fields;
  const cfg = () => getConfig(env, gid);
  switch (act) {
    case 'coupons': return couponView(c);
    case 'cpadd':
      return modal('pk:cpaddm', '쿠폰 만들기',
        input('code', '쿠폰 코드', { required: false, max: 20, placeholder: '비우면 자동 생성 (영문·숫자)' }),
        input('value', '할인', { max: 10, placeholder: '10% 또는 3000' }),
        input('uses', '사용 횟수 / 1인당 횟수', { required: false, max: 15, placeholder: '예) 100/1 · 비우면 무제한/1' }),
        input('days', '유효기간 (일)', { required: false, max: 4, placeholder: '비우면 무제한' }),
        input('min', '최소 결제 금액', { required: false, max: 10, placeholder: '비우면 제한 없음' }));
    case 'cpaddm': {
      const code = normCode(f.code) || Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
      if (!/^[A-Z0-9_-]{3,20}$/.test(code)) return couponView(c, '코드는 영문·숫자 3~20자로 입력해주세요');
      const pct = /%/.test(f.value);
      const value = int(f.value);
      if (!(value > 0) || (pct && value > 100)) return couponView(c, '할인은 10% 또는 3000 처럼 입력해주세요');
      const [maxUses, perUser] = String(f.uses || '').split('/').map((x) => int(x));
      const days = int(f.days);
      const min = int(f.min);
      const r = await env.DB.prepare(`INSERT OR IGNORE INTO coupons (guild_id, code, type, value, max_uses, per_user, used, expires_at, min_total, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`).bind(gid, code, pct ? 'percent' : 'amount', value,
        maxUses > 0 ? maxUses : 0, perUser >= 0 && Number.isFinite(perUser) ? perUser : 1,
        days > 0 ? now() + days * 86400 : null, min > 0 ? min : 0, now()).run();
      if (r.meta.changes !== 1) return couponView(c, '이미 있는 코드예요');
      await adminLog(env, await cfg(), c.uid, '쿠폰 생성', `**${code}** · ${pct ? `${value}%` : won(value)} 할인`);
      return couponView(c, `${code} 쿠폰을 만들었어요`);
    }
    case 'cpdel': {
      const { results } = await env.DB.prepare('SELECT code, type, value FROM coupons WHERE guild_id = ? ORDER BY created_at DESC LIMIT 25').bind(gid).all();
      return update(container('sky', text(head('minus', '쿠폰 삭제', '여러 개 선택할 수 있어요')),
        row(select('pk:cpdelsel', '쿠폰 선택', results.map((cp) => ({ label: cp.code, value: cp.code, description: couponLabel(cp) })), { max: 25 })),
        row(btn('pk:coupons', '뒤로', 'back'))));
    }
    case 'cpdelsel':
      await env.DB.batch(c.values.map((code) => env.DB.prepare('DELETE FROM coupons WHERE guild_id = ? AND code = ?').bind(gid, code)));
      await adminLog(env, await cfg(), c.uid, '쿠폰 삭제', c.values.join(', '));
      return couponView(c, `${c.values.length}개 삭제했어요`);

    case 'tiers': return tierView(c);
    case 'tadd':
      return modal('pk:taddm', '등급 추가',
        input('name', '등급 이름', { max: 20, placeholder: '예) VIP' }),
        input('min', '누적 구매 금액 기준', { max: 12, placeholder: '예) 100000' }),
        input('discount', '할인율 (%)', { max: 3, placeholder: '예) 5' }),
        modalRole('role', '지급할 역할 (선택)'));
    case 'taddm': {
      const min = int(f.min), discount = int(f.discount);
      if (!(min >= 0) || !(discount >= 0 && discount <= 90)) return tierView(c, '금액은 0 이상, 할인율은 0~90% 로 입력해주세요');
      const role = [].concat(f.role || [])[0] || null;
      const conf = await setConfig(env, gid, (cf) => {
        cf.tiers = [...(cf.tiers || []).filter((t) => t.name !== f.name.trim() && t.min !== min), { name: f.name.trim(), min, discount, role }];
      });
      await adminLog(env, conf, c.uid, '등급 추가', `**${esc(f.name)}** · ${won(min)} 이상 · ${discount}%${role ? ` · <@&${role}>` : ''}`);
      c.ctx.waitUntil(refreshPanels(env, gid, 'tiers').catch(() => {}));
      return tierView(c);
    }
    case 'tdel': {
      const list = tiersOf(await cfg());
      return update(container('sky', text(head('minus', '등급 삭제', '여러 개 선택할 수 있어요')),
        row(select('pk:tdelsel', '등급 선택', list.map((t) => ({ label: t.name, value: t.name, description: `${won(t.min)} 이상 · ${t.discount}%` })), { max: 10 })),
        row(btn('pk:tiers', '뒤로', 'back'))));
    }
    case 'tdelsel':
      await setConfig(env, gid, (cf) => { cf.tiers = (cf.tiers || []).filter((t) => !c.values.includes(t.name)); });
      c.ctx.waitUntil(refreshPanels(env, gid, 'tiers').catch(() => {}));
      return tierView(c);

    case 'blacklist': return blacklistView(c);
    case 'bladd':
      return modal('pk:bladdm', '블랙리스트 추가', modalUser('user', '유저'), input('reason', '사유', { required: false, max: 100 }));
    case 'bladdm': {
      const uid = [].concat(f.user || [])[0];
      if (!uid) return blacklistView(c, '유저를 선택해주세요');
      await env.DB.prepare('INSERT INTO blacklist (guild_id, user_id, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET reason = excluded.reason')
        .bind(gid, uid, f.reason?.trim() || null, c.uid, now()).run();
      await adminLog(env, await cfg(), c.uid, '블랙리스트 추가', `<@${uid}>${f.reason ? ` · ${esc(f.reason)}` : ''}`);
      return blacklistView(c);
    }
    case 'bldel': {
      const { results } = await env.DB.prepare('SELECT user_id, reason FROM blacklist WHERE guild_id = ? ORDER BY created_at DESC LIMIT 25').bind(gid).all();
      return update(container('red', text(head('minus', '블랙리스트 해제', '여러 명 선택할 수 있어요')),
        row(select('pk:bldelsel', '유저 선택', results.map((b) => ({ label: b.user_id, value: b.user_id, description: b.reason || '사유 없음' })), { max: 25 })),
        row(btn('pk:blacklist', '뒤로', 'back'))));
    }
    case 'bldelsel':
      await env.DB.batch(c.values.map((u) => env.DB.prepare('DELETE FROM blacklist WHERE guild_id = ? AND user_id = ?').bind(gid, u)));
      await adminLog(env, await cfg(), c.uid, '블랙리스트 해제', c.values.map((u) => `<@${u}>`).join(' '));
      return blacklistView(c);

    case 'deps': return depositorView(c);
    case 'dep':
      return modal('pk:depm', '입금자명 변경 · 초기화', modalUser('user', '유저'),
        input('name', '새 입금자명', { required: false, max: 20, placeholder: '비우면 초기화 (다음 충전 이름으로 다시 고정)' }));
    case 'depm': {
      const uid = [].concat(f.user || [])[0];
      if (!uid) return depositorView(c, '유저를 선택해주세요');
      const name = f.name?.trim();
      if (name) {
        await env.DB.prepare('INSERT INTO depositors (guild_id, user_id, name, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET name = excluded.name')
          .bind(gid, uid, name, now()).run();
      } else {
        await env.DB.prepare('DELETE FROM depositors WHERE guild_id = ? AND user_id = ?').bind(gid, uid).run();
      }
      await adminLog(env, await cfg(), c.uid, '입금자명 변경', `<@${uid}> → ${name ? `**${esc(name)}**` : '초기화'}`);
      return depositorView(c);
    }
  }
  return update(fail('알 수 없는 메뉴예요'));
}

/* ───────────── 추첨 ───────────── */
function giveawayView(env, g, count, winners) {
  const ended = g.status === 'ended';
  return container(ended ? 'mint' : 'blue',
    gallery(img(env, 'giveaway')),
    text(head('gift', esc(g.prize), ended ? '추첨이 끝났어요' : '아래 버튼을 눌러 참여하세요', 2)),
    sep(),
    text(rows([
      ['당첨 인원', `${g.winners}명`],
      ['참여', `${count}명`],
      g.reward ? ['당첨 보상', `잔액 ${won(g.reward)}`] : null,
      ended ? ['당첨자', winners?.length ? winners.map((w) => `<@${w}>`).join(' ') : '참여자가 없었어요'] : ['마감', ts(g.ends_at, 'R')],
    ])),
    text(`-# 추첨 #${g.id} · 마감 ${ts(g.ends_at)}`),
    ended ? null : row(btn(`gw:join:${g.id}`, '참여하기', 'gift'), btn(`gw:end:${g.id}`, '지금 마감', 'clock')),
  );
}

const entryCount = async (env, id) => (await env.DB.prepare('SELECT COUNT(*) AS n FROM giveaway_entries WHERE giveaway_id = ?').bind(id).first()).n;

export async function cmdGiveaway(c) {
  const o = Object.fromEntries((c.i.data.options || []).map((x) => [x.name, x.value]));
  const minutes = Math.max(1, Math.min(10080, o['시간'] || 60));
  const g = await c.env.DB.prepare(`INSERT INTO giveaways (guild_id, channel_id, prize, winners, reward, ends_at, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?) RETURNING *`).bind(c.gid, c.i.channel_id, String(o['상품']).slice(0, 100),
    Math.max(1, Math.min(20, o['당첨인원'] || 1)), Math.max(0, o['잔액보상'] || 0), now() + minutes * 60, c.uid, now()).first();
  const m = await send(c.env, c.i.channel_id, msg(giveawayView(c.env, g, 0)));
  await c.env.DB.prepare('UPDATE giveaways SET message_id = ? WHERE id = ?').bind(m.id, g.id).run();
  await adminLog(c.env, await getConfig(c.env, c.gid), c.uid, '추첨 시작', `#${g.id} ${esc(g.prize)} · ${g.winners}명 · ${ts(g.ends_at, 'R')} 마감`);
  return reply(ok(`${ts(g.ends_at, 'R')} 자동으로 추첨돼요`, '추첨을 시작했어요'));
}

async function refreshGiveaway(env, g, winners) {
  if (!g.message_id) return;
  await rest(env, 'PATCH', `/channels/${g.channel_id}/messages/${g.message_id}`, msg(giveawayView(env, g, await entryCount(env, g.id), winners))).catch(() => {});
}

function pick(list, n) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

export async function endGiveaway(env, id) {
  const r = await env.DB.prepare("UPDATE giveaways SET status = 'ended', ends_at = MIN(ends_at, ?) WHERE id = ? AND status = 'open'").bind(now(), id).run();
  if (r.meta.changes !== 1) return null;
  const g = await env.DB.prepare('SELECT * FROM giveaways WHERE id = ?').bind(id).first();
  const { results } = await env.DB.prepare('SELECT user_id FROM giveaway_entries WHERE giveaway_id = ?').bind(id).all();
  const winners = pick(results.map((x) => x.user_id), g.winners);
  await env.DB.prepare('UPDATE giveaways SET winner_ids = ? WHERE id = ?').bind(winners.join(','), id).run();
  await refreshGiveaway(env, g, winners);
  const cfg = await getConfig(env, g.guild_id);
  if (winners.length) {
    if (g.reward) {
      await env.DB.batch(winners.flatMap((w) => [
        ensureUser(env, g.guild_id, w),
        env.DB.prepare('UPDATE users SET balance = balance + ? WHERE guild_id = ? AND user_id = ?').bind(g.reward, g.guild_id, w),
      ]));
    }
    await send(env, g.channel_id, {
      ...msg(container('mint',
        text(head('gift', '추첨 결과', esc(g.prize))),
        text(`${winners.map((w) => `<@${w}>`).join(' ')} 님 축하해요!${g.reward ? `\n-# 잔액 ${won(g.reward)}이 지급됐어요` : ''}`),
      ), { users: winners }),
      message_reference: g.message_id ? { message_id: g.message_id, fail_if_not_exists: false } : undefined,
    }).catch(() => {});
    if (winners.length <= 10) {
      for (const w of winners) {
        await sendDM(env, w, msg(container('mint',
          text(head('gift', '추첨에 당첨됐어요', esc(g.prize))),
          g.reward ? text(rows([['보상', `잔액 ${won(g.reward)} 지급 완료`]])) : text('-# 운영진이 곧 연락드릴게요'),
          row(linkBtn(`https://discord.com/channels/${g.guild_id}/${g.channel_id}/${g.message_id}`, '추첨 보기', 'send')),
        ))).catch(() => {});
      }
    }
  }
  await adminLog(env, cfg, null, '추첨 종료', `#${g.id} ${esc(g.prize)} · 참여 ${results.length}명 · 당첨 ${winners.map((w) => `<@${w}>`).join(' ') || '없음'}`);
  return winners;
}

export async function cronGiveaways(env) {
  const { results } = await env.DB.prepare("SELECT id FROM giveaways WHERE status = 'open' AND ends_at <= ? LIMIT 3").bind(now()).all();
  for (const { id } of results) await endGiveaway(env, id).catch((err) => console.log('giveaway', err.message));
}

async function giveawayAction(c, act, id) {
  const g = await c.env.DB.prepare('SELECT * FROM giveaways WHERE id = ? AND guild_id = ?').bind(id, c.gid).first();
  if (!g) return reply(fail('추첨을 찾을 수 없어요'));
  if (act === 'end') {
    if (!c.admin) return reply(fail('관리자만 마감할 수 있어요'));
    const w = await endGiveaway(c.env, id);
    return reply(w ? ok(`당첨 ${w.length}명`, '추첨을 마감했어요') : fail('이미 끝난 추첨이에요'));
  }
  if (g.status !== 'open' || g.ends_at <= now()) return reply(fail('이미 마감된 추첨이에요'));
  const bl = await isBlacklisted(c.env, c.gid, c.uid);
  if (bl) return blockedView(bl);
  const ins = await c.env.DB.prepare('INSERT OR IGNORE INTO giveaway_entries (giveaway_id, user_id, created_at) VALUES (?, ?, ?)').bind(id, c.uid, now()).run();
  let joined = true;
  if (ins.meta.changes !== 1) {
    await c.env.DB.prepare('DELETE FROM giveaway_entries WHERE giveaway_id = ? AND user_id = ?').bind(id, c.uid).run();
    joined = false;
  }
  const count = await entryCount(c.env, id);
  return { type: 7, data: msg(giveawayView(c.env, g, count)), _followup: joined ? ok(`${ts(g.ends_at, 'R')} 추첨돼요 · 다시 누르면 참여 취소`, '참여했어요') : notice2() };
}
const notice2 = () => container('sky', text(head('minus', '참여를 취소했어요', '다시 누르면 다시 참여돼요')));

/* ───────────── 라우터 ───────────── */
export async function handlePerks(c) {
  const [ns, act, a1] = c.args;
  if (ns === 'pk') {
    if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
    return settings(c, act);
  }
  if (ns === 'gw') return giveawayAction(c, act, parseInt(a1, 10));
  return null;
}
