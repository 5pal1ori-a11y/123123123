import {
  e, img, text, sep, gallery, container, row, btn, input, modal, reply, update, msg, fail, won, ts, now, esc, code, head, rows,
} from './ui.js';
import { getConfig, getUser, ensureUser, sendLog, adminLog } from './store.js';
import { rest, sendDM } from './discord.js';
import { depositorOf, depositorMismatch, lockDepositor, maskName } from './perks.js';

const STATUS = {
  pending: ['butter', 'clock', '입금 대기'],
  approved: ['mint', 'check', '충전 완료'],
  rejected: ['red', 'cross', '거절됨'],
  canceled: ['red', 'cross', '신청 취소'],
  expired: ['peach', 'clock', '시간 만료'],
};

const norm = (s) => String(s || '').replace(/[\s()\[\]·.,]/g, '').toLowerCase();

function accountText(cfg) {
  const a = cfg.account;
  return rows([['은행', esc(a.bank)], ['계좌', esc(a.number)], ['예금주', esc(a.holder)]]);
}

/* ───────────── 사용자 화면 ───────────── */
async function pendingOf(env, gid, uid) {
  return env.DB.prepare("SELECT * FROM charges WHERE guild_id = ? AND user_id = ? AND status = 'pending' AND expires_at > ? ORDER BY id DESC LIMIT 1")
    .bind(gid, uid, now()).first();
}

function waitingView(env, cfg, ch) {
  return container('butter',
    gallery(img(env, 'charge')),
    text(head('clock', '입금 대기중', '아래 정보 그대로 입금하면 자동으로 충전돼요')),
    sep(),
    text(rows([['입금자명', esc(ch.depositor)], ['입금 금액', won(ch.amount)]])),
    sep(),
    text(accountText(cfg)),
    text(`-# 신청 #${ch.id} · ${ts(ch.expires_at, 'R')} 만료`),
    row(btn(`chg:check:${ch.id}`, '새로고침', 'clock'), btn(`chg:cancel:${ch.id}`, '신청 취소', 'cross')),
  );
}

export async function chargeHome(c) {
  const cfg = await getConfig(c.env, c.gid);
  if (!cfg.account.number) return reply(fail('관리자가 아직 계좌를 설정하지 않았어요', '충전 준비 중'));
  const pending = await pendingOf(c.env, c.gid, c.uid);
  if (pending) return reply(waitingView(c.env, cfg, pending));
  const u = await getUser(c.env, c.gid, c.uid);
  return reply(container('butter',
    gallery(img(c.env, 'charge')),
    text(head('coin', '충전', '신청하면 입금할 계좌를 알려드려요')),
    sep(),
    text(`${rows([['내 잔액', won(u.balance)]])}\n-# 최소 ${won(cfg.minCharge)} · 입금자명과 금액이 정확히 같아야 해요`),
    row(btn('chg:req', '충전 신청', 'send')),
  ));
}

// 충전 신청 (디스코드·웹 공통) → { error } | { pending } | { charge } | { approved, balance }
export async function createCharge(env, gid, uid, rawName, rawAmount) {
  const cfg = await getConfig(env, gid);
  const name = String(rawName || '').trim().replace(/\s+/g, ' ');
  const amount = parseInt(String(rawAmount).replace(/[,\s원]/g, ''), 10);
  if (!cfg.account.number) return { error: '관리자가 아직 계좌를 설정하지 않았어요' };
  if (!Number.isInteger(amount) || amount < cfg.minCharge) return { error: `최소 충전 금액은 ${won(cfg.minCharge)}이에요` };
  if (amount > cfg.maxCharge) return { error: `최대 충전 금액은 ${won(cfg.maxCharge)}이에요` };
  if (name.length < 2 || name.length > 20) return { error: '입금자명을 정확히 입력해주세요' };

  const locked = await depositorOf(env, gid, uid);
  if (depositorMismatch(locked, name)) {
    return { error: `등록된 입금자명(${maskName(locked)})으로만 충전할 수 있어요. 변경은 관리자에게 문의해주세요`, title: '입금자명이 달라요' };
  }
  const mine = await pendingOf(env, gid, uid);
  if (mine) return { pending: mine, cfg };

  // 같은 이름·금액의 대기 신청이 있으면 자동 매칭이 헷갈리므로 거절
  const dup = await env.DB.prepare("SELECT id FROM charges WHERE guild_id = ? AND status = 'pending' AND expires_at > ? AND amount = ? AND REPLACE(depositor, ' ', '') = ?")
    .bind(gid, now(), amount, name.replace(/\s/g, '')).first();
  if (dup) return { error: '같은 입금자명·금액의 신청이 이미 대기 중이에요. 금액을 조금 다르게 해주세요' };

  const t = now();
  const ch = await env.DB.prepare('INSERT INTO charges (guild_id, user_id, depositor, amount, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *')
    .bind(gid, uid, name, amount, t, t + cfg.chargeExpire * 60).first();
  const log = await sendLog(env, cfg, 'charge', chargeLogView(ch));
  if (log) await env.DB.prepare('UPDATE charges SET log_channel = ?, log_message = ? WHERE id = ?').bind(log.channel_id, log.id, ch.id).run();

  // 신청 전에 먼저 들어온 입금이 있는지 확인 (이미 쓴 입금의 중복 알림은 제외)
  const { results: deps } = await env.DB.prepare('SELECT * FROM deposits WHERE guild_id = ? AND charge_id IS NULL AND created_at > ? ORDER BY created_at')
    .bind(gid, t - 30 * 60).all();
  for (const d of deps) {
    if (!matches(d.text, name, amount)) continue;
    if (await isDuplicate(env, gid, name, amount, d.created_at)) { await markDuplicate(env, cfg, d, ch.id); continue; }
    const linked = await env.DB.prepare('UPDATE deposits SET charge_id = ? WHERE id = ? AND charge_id IS NULL').bind(ch.id, d.id).run();
    if (linked.meta.changes === 1) {
      const res = await approveCharge(env, ch.id, 'auto', null, { skipDM: true });
      if (res) return { approved: res.charge, balance: res.balance, cfg };
    }
  }
  return { charge: { ...ch, log_message: log?.id }, cfg };
}

async function requestSubmit(c) {
  const r = await createCharge(c.env, c.gid, c.uid, c.fields.name, c.fields.amount);
  if (r.error) return update(fail(r.error, r.title));
  if (r.approved) return update(doneView(c.env, r.approved, r.balance));
  return update(waitingView(c.env, r.cfg, r.pending || r.charge));
}

export async function cancelCharge(env, id, uid) {
  const r = await env.DB.prepare("UPDATE charges SET status = 'canceled', done_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'")
    .bind(now(), id, uid).run();
  if (r.meta.changes === 1) await refreshLog(env, id);
  return r.meta.changes === 1;
}

export async function rejectCharge(env, id, actor) {
  const r = await env.DB.prepare("UPDATE charges SET status = 'rejected', done_at = ?, done_by = ?, method = 'manual' WHERE id = ? AND status IN ('pending', 'expired')")
    .bind(now(), actor, id).run();
  if (r.meta.changes !== 1) return null;
  const ch = await env.DB.prepare('SELECT * FROM charges WHERE id = ?').bind(id).first();
  await refreshLog(env, id);
  await sendDM(env, ch.user_id, msg(container('red', text(`### ${e('cross')} 충전이 거절됐어요\n-# 신청 #${id} · ${won(ch.amount)} · 문의는 관리자에게`)))).catch(() => {});
  return ch;
}

function doneView(env, ch, balance) {
  return container('mint',
    gallery(img(env, 'charge')),
    text(head('check', '충전 완료')),
    sep(),
    text(rows([['충전 금액', `+${won(ch.amount)}`], ['현재 잔액', won(balance)]])),
    text(`-# 신청 #${ch.id} · ${ts(now())}`),
    row(btn('vm:buy', '구매하러 가기', 'cart')),
  );
}

async function checkView(c, id) {
  const ch = await c.env.DB.prepare('SELECT * FROM charges WHERE id = ? AND user_id = ?').bind(id, c.uid).first();
  if (!ch) return update(fail('신청을 찾을 수 없어요'));
  const cfg = await getConfig(c.env, ch.guild_id);
  if (ch.status === 'approved') return update(doneView(c.env, ch, (await getUser(c.env, ch.guild_id, c.uid)).balance));
  if (ch.status === 'pending' && ch.expires_at > now()) return update(waitingView(c.env, cfg, ch));
  const [color, emo, label] = STATUS[ch.status === 'pending' ? 'expired' : ch.status];
  return update(container(color, text(`### ${e(emo)} ${label}\n-# 신청 #${ch.id} · 다시 신청해주세요`)));
}

async function cancel(c, id) {
  const r = await c.env.DB.prepare("UPDATE charges SET status = 'canceled', done_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'")
    .bind(now(), id, c.uid).run();
  if (r.meta.changes === 1) await refreshLog(c.env, id);
  return update(container('red', text(`### ${e('cross')} 신청을 취소했어요\n-# 신청 #${id}`)));
}

/* ───────────── 로그 ───────────── */
function chargeLogView(ch, extra) {
  const [color, emo, label] = STATUS[ch.status] || STATUS.pending;
  const method = ch.method === 'auto' ? '자동' : ch.method === 'manual' ? `수동 <@${ch.done_by}>` : '';
  const open = ch.status === 'pending' || ch.status === 'expired';
  return container(color,
    text(`### ${e(emo)} 충전 · ${label}`),
    sep(),
    text(rows([['신청자', `<@${ch.user_id}>`], ['입금자명', esc(ch.depositor)], ['금액', won(ch.amount)]])),
    extra ? text(extra) : null,
    text(`-# 충전 로그 · #${ch.id} · 신청 ${ts(ch.created_at)}${ch.done_at ? ` · 처리 ${ts(ch.done_at)}` : ''}${method ? ` · ${method}` : ''}`),
    open ? row(btn(`adm:ok:${ch.id}`, '수동 승인', 'check'), btn(`adm:no:${ch.id}`, '거절', 'cross')) : null,
  );
}

async function refreshLog(env, id) {
  const ch = await env.DB.prepare('SELECT * FROM charges WHERE id = ?').bind(id).first();
  if (!ch?.log_message) return;
  try {
    await rest(env, 'PATCH', `/channels/${ch.log_channel}/messages/${ch.log_message}`, msg(chargeLogView(ch)));
  } catch (err) { console.log('log edit fail', err.message); }
}

/* ───────────── 승인 처리 ───────────── */
export async function approveCharge(env, id, method, actor, { skipDM = false } = {}) {
  const r = await env.DB.prepare("UPDATE charges SET status = 'approved', method = ?, done_at = ?, done_by = ? WHERE id = ? AND status IN ('pending', 'expired')")
    .bind(method, now(), actor, id).run();
  if (r.meta.changes !== 1) return null;
  const ch = await env.DB.prepare('SELECT * FROM charges WHERE id = ?').bind(id).first();
  await env.DB.batch([
    ensureUser(env, ch.guild_id, ch.user_id),
    env.DB.prepare('UPDATE users SET balance = balance + ?, total_charged = total_charged + ? WHERE guild_id = ? AND user_id = ?')
      .bind(ch.amount, ch.amount, ch.guild_id, ch.user_id),
  ]);
  await lockDepositor(env, ch.guild_id, ch.user_id, ch.depositor);
  const u = await getUser(env, ch.guild_id, ch.user_id);
  await refreshLog(env, id);
  if (!skipDM) {
    await sendDM(env, ch.user_id, msg(doneView(env, ch, u.balance))).catch(() => {});
  }
  return { charge: ch, balance: u.balance };
}

async function adminAction(c, act, id) {
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  const cfg = await getConfig(c.env, c.gid);
  if (act === 'ok') {
    const res = await approveCharge(c.env, id, 'manual', c.uid);
    if (!res) return reply(fail('이미 처리된 신청이에요'));
    await adminLog(c.env, cfg, c.uid, '충전 수동 승인', `#${id} <@${res.charge.user_id}> \`${won(res.charge.amount)}\``);
  } else {
    const r = await c.env.DB.prepare("UPDATE charges SET status = 'rejected', done_at = ?, done_by = ?, method = 'manual' WHERE id = ? AND status IN ('pending', 'expired')")
      .bind(now(), c.uid, id).run();
    if (r.meta.changes !== 1) return reply(fail('이미 처리된 신청이에요'));
    const ch = await c.env.DB.prepare('SELECT * FROM charges WHERE id = ?').bind(id).first();
    await adminLog(c.env, cfg, c.uid, '충전 거절', `#${id} <@${ch.user_id}> \`${won(ch.amount)}\``);
    await sendDM(c.env, ch.user_id, msg(container('red', text(`### ${e('cross')} 충전이 거절됐어요\n-# 신청 #${id} · ${won(ch.amount)} · 문의는 관리자에게`)))).catch(() => {});
  }
  const ch = await c.env.DB.prepare('SELECT * FROM charges WHERE id = ?').bind(id).first();
  return update(chargeLogView(ch));
}

/* ───────────── 입금 알림 (APK) ───────────── */
export function amountsIn(t) {
  const out = new Set();
  const re = /(잔액|잔고|누적)?\s*:?\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{3,})(?:\s*원)?/g;
  let m;
  while ((m = re.exec(t))) {
    if (m[1]) continue;
    const n = parseInt(m[2].replace(/,/g, ''), 10);
    if (n > 0) out.add(n);
  }
  return [...out];
}

export const looksLikeDeposit = (t) => /입금|받았|보냈|송금|이체/.test(t)
  && !(/출금|결제|승인|님에게|에게\s/.test(t) && !/입금/.test(t));

export function matches(t, name, amount) {
  if (!looksLikeDeposit(t)) return false;
  return norm(t).includes(norm(name)) && amountsIn(t).includes(amount);
}

// 은행 앱이 같은 입금을 알림 2개로 보내는 경우가 있어요 (형식만 다름).
// 3분 안에 같은 입금자명 · 금액의 입금이 이미 다른 신청에 쓰였으면 중복 알림으로 보고 다시 쓰지 않아요.
const DUP_WINDOW = 180;
async function isDuplicate(env, gid, name, amount, at) {
  return !!(await env.DB.prepare(`SELECT 1 AS x FROM deposits d JOIN charges c ON c.id = d.charge_id
    WHERE d.guild_id = ? AND d.charge_id > 0 AND ABS(d.created_at - ?) <= ? AND c.amount = ? AND REPLACE(c.depositor, ' ', '') = ? LIMIT 1`)
    .bind(gid, at, DUP_WINDOW, amount, String(name).replace(/\s/g, '')).first());
}
async function markDuplicate(env, cfg, d, chargeId) {
  const r = await env.DB.prepare('UPDATE deposits SET charge_id = 0 WHERE id = ? AND charge_id IS NULL').bind(d.id).run(); // 0 = 중복 알림 (사용 안 함)
  if (r.meta.changes === 1) {
    await adminLog(env, cfg, null, '중복 입금 알림 무시', `같은 입금의 알림이 한 번 더 왔어요. 충전에 다시 쓰지 않았어요${chargeId ? ` (신청 #${chargeId} 은 실제 입금을 기다려요)` : ''}\n-# 실제로 두 번 입금한 거라면 충전 로그에서 수동 승인해주세요`).catch(() => {});
  }
}

export async function handleDeposit(request, env) {
  const key = request.headers.get('x-api-key') || '';
  const row = key && await env.DB.prepare('SELECT guild_id FROM api_keys WHERE api_key = ?').bind(key).first();
  if (!row) return Response.json({ ok: false, error: 'invalid key' }, { status: 401 });
  const gid = row.guild_id;
  if (request.method === 'GET') return Response.json({ ok: true, guild: gid });
  const bucket = `dep:rl:${gid}:${Math.floor(Date.now() / 60000)}`;
  const hit = await env.DB.prepare("INSERT INTO kv (k, v, exp) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1 RETURNING v").bind(bucket, now() + 120).first();
  if (Number(hit?.v) > 30) {
    if (Number(hit.v) === 31) await adminLog(env, await getConfig(env, gid), null, '⚠️ 입금 알림이 너무 많이 와요', '1분에 30건을 넘어 잠시 받지 않아요. 입금 알림 앱 키가 새지 않았는지 확인해주세요').catch(() => {});
    return Response.json({ ok: false, error: 'rate limited' }, { status: 429 });
  }

  let body;
  try { body = await request.json(); } catch { return Response.json({ ok: false, error: 'bad json' }, { status: 400 }); }
  const full = `${body.title || ''} ${body.text || ''}`.trim().slice(0, 1000);
  const id = String(body.id || '').slice(0, 100) || crypto.randomUUID();
  if (!full) return Response.json({ ok: false, error: 'empty' }, { status: 400 });

  const ins = await env.DB.prepare('INSERT OR IGNORE INTO deposits (id, guild_id, pkg, text, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, gid, String(body.pkg || '').slice(0, 100), full, now()).run();
  if (ins.meta.changes !== 1) return Response.json({ ok: true, duplicate: true });
  if (!looksLikeDeposit(full)) return Response.json({ ok: true, matched: false, ignored: true });

  const { results: pend } = await env.DB.prepare("SELECT * FROM charges WHERE guild_id = ? AND status = 'pending' AND expires_at > ? ORDER BY id")
    .bind(gid, now()).all();
  for (const ch of pend) {
    if (!matches(full, ch.depositor, ch.amount)) continue;
    if (await isDuplicate(env, gid, ch.depositor, ch.amount, now())) {
      await markDuplicate(env, await getConfig(env, gid), { id }, ch.id);
      return Response.json({ ok: true, matched: false, duplicate: true });
    }
    const linked = await env.DB.prepare('UPDATE deposits SET charge_id = ? WHERE id = ? AND charge_id IS NULL').bind(ch.id, id).run();
    if (linked.meta.changes !== 1) break;
    const res = await approveCharge(env, ch.id, 'auto', null);
    if (res) return Response.json({ ok: true, matched: true, charge: ch.id });
  }
  const cfg = await getConfig(env, gid);
  await adminLog(env, cfg, null, '매칭되지 않은 입금', `\`\`\`\n${full.replace(/```/g, "'''").slice(0, 500)}\n\`\`\`\n-# 신청과 일치하지 않아요. 충전 로그에서 수동 승인할 수 있어요`);
  return Response.json({ ok: true, matched: false });
}

// 크론: 만료 처리
export async function expireCharges(env) {
  const { results } = await env.DB.prepare("SELECT id FROM charges WHERE status = 'pending' AND expires_at <= ? LIMIT 20").bind(now()).all();
  for (const { id } of results) {
    const r = await env.DB.prepare("UPDATE charges SET status = 'expired' WHERE id = ? AND status = 'pending'").bind(id).run();
    if (r.meta.changes === 1) await refreshLog(env, id);
  }
  await env.DB.prepare('DELETE FROM kv WHERE exp IS NOT NULL AND exp < ?').bind(now()).run();
}

/* ───────────── 라우터 ───────────── */
export async function handleCharge(c) {
  const [ns, act, a1] = c.args;
  if (ns === 'chg') {
    if (act === 'req') {
      const cfg = await getConfig(c.env, c.gid);
      return modal('chg:m', '충전 신청',
        input('name', '입금자명', { max: 20, placeholder: '실제 입금할 이름' }),
        input('amount', '충전 금액 (원)', { max: 10, placeholder: `${cfg.minCharge} 이상` }));
    }
    if (act === 'm') return requestSubmit(c);
    if (act === 'check') return checkView(c, parseInt(a1, 10));
    if (act === 'cancel') return cancel(c, parseInt(a1, 10));
  }
  if (ns === 'adm') return adminAction(c, act, parseInt(a1, 10));
  return null;
}
