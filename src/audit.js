// 잔액 원장 점검 — 매일 오전 6시(한국) + /서버보안 버튼
// 기대 잔액 = 승인된 충전 − 주문 금액 + 환불(전액 · 부분) + 추첨 잔액 보상 + 관리자 수동 변경
// 처음 점검한 사용자는 지금 차이를 '기준점'으로 저장 (예전 기록이 없는 부분) → 이후 새로 생긴 차이만 알림
// 의심 충전: 같은 입금자명 · 금액의 입금 알림 두 개가 3분 안에 각각 다른 충전을 승인한 경우 (중복 알림 재사용)
import { text, sep, container, row, btn, msg, won, ts, now, e } from './ui.js';
import { getConfig, adminLog } from './store.js';
import { send } from './discord.js';

// 관리자 수동 잔액 변경 (실제로 바뀐 금액을 기록)
export async function adjustBalance(env, gid, uid, amount, actor, reason) {
  const before = (await env.DB.prepare('SELECT balance FROM users WHERE guild_id = ? AND user_id = ?').bind(gid, uid).first())?.balance ?? 0;
  await env.DB.prepare('UPDATE users SET balance = MAX(0, balance + ?) WHERE guild_id = ? AND user_id = ?').bind(amount, gid, uid).run();
  const after = (await env.DB.prepare('SELECT balance FROM users WHERE guild_id = ? AND user_id = ?').bind(gid, uid).first())?.balance ?? 0;
  if (after !== before) {
    await env.DB.prepare('INSERT INTO balance_log (guild_id, user_id, delta, actor, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(gid, uid, after - before, actor || null, String(reason || '').slice(0, 100), now()).run();
  }
  return after;
}

async function expected(env, gid) {
  const sum = async (sql) => new Map((await env.DB.prepare(sql).bind(gid).all()).results.map((r) => [r.u, r.v || 0]));
  const [charged, spent, refunded, adjusted, gws] = await Promise.all([
    sum("SELECT user_id AS u, SUM(amount) AS v FROM charges WHERE guild_id = ? AND status = 'approved' GROUP BY user_id"),
    sum('SELECT user_id AS u, SUM(total) AS v FROM orders WHERE guild_id = ? GROUP BY user_id'),
    sum(`SELECT o.user_id AS u, SUM(COALESCE(oc.refund, 0) + COALESCE(r.amount, 0)) AS v FROM orders o
      LEFT JOIN order_costs oc ON oc.order_id = o.id LEFT JOIN refunds r ON r.order_id = o.id WHERE o.guild_id = ? GROUP BY o.user_id`),
    sum('SELECT user_id AS u, SUM(delta) AS v FROM balance_log WHERE guild_id = ? GROUP BY user_id'),
    env.DB.prepare("SELECT reward, winner_ids FROM giveaways WHERE guild_id = ? AND reward > 0 AND winner_ids IS NOT NULL AND winner_ids != ''").bind(gid).all().then((r) => r.results),
  ]);
  const gift = new Map();
  for (const g of gws) for (const w of g.winner_ids.split(',').filter(Boolean)) gift.set(w, (gift.get(w) || 0) + g.reward);
  return (uid) => (charged.get(uid) || 0) - (spent.get(uid) || 0) + (refunded.get(uid) || 0) + (adjusted.get(uid) || 0) + (gift.get(uid) || 0);
}

// 중복 입금 알림으로 승인된 것 같은 충전
async function suspiciousCharges(env, gid, since) {
  const { results } = await env.DB.prepare(`
    SELECT c2.id, c2.user_id, c2.amount, c2.done_at, c1.id AS first_id FROM deposits d1 JOIN charges c1 ON c1.id = d1.charge_id
    JOIN deposits d2 ON d2.guild_id = d1.guild_id AND d2.id != d1.id AND d2.charge_id > 0 AND ABS(d2.created_at - d1.created_at) <= 180
    JOIN charges c2 ON c2.id = d2.charge_id AND c2.id > c1.id
    WHERE d1.guild_id = ? AND c1.amount = c2.amount AND REPLACE(c1.depositor, ' ', '') = REPLACE(c2.depositor, ' ', '') AND c2.status = 'approved' AND c2.done_at >= ?`)
    .bind(gid, since).all();
  const seen = new Set();
  return results.filter((r) => !seen.has(r.id) && seen.add(r.id));
}

export async function runAudit(env, gid, { notify = true } = {}) {
  const exp = await expected(env, gid);
  const { results: users } = await env.DB.prepare('SELECT u.user_id, u.balance, a.base, a.last_diff, a.checked_at FROM users u LEFT JOIN balance_audit a ON a.guild_id = u.guild_id AND a.user_id = u.user_id WHERE u.guild_id = ?').bind(gid).all();
  const bad = [];
  let fresh = 0;
  const stmts = [];
  for (const u of users) {
    const gap = u.balance - exp(u.user_id);
    if (u.checked_at == null) { // 첫 점검 → 기준점
      fresh++;
      stmts.push(env.DB.prepare('INSERT OR REPLACE INTO balance_audit (guild_id, user_id, base, last_diff, checked_at) VALUES (?, ?, ?, 0, ?)').bind(gid, u.user_id, gap, now()));
      continue;
    }
    const diff = gap - u.base;
    if (diff !== 0) bad.push({ uid: u.user_id, diff, balance: u.balance, isNew: diff !== u.last_diff });
    stmts.push(env.DB.prepare('UPDATE balance_audit SET last_diff = ?, checked_at = ? WHERE guild_id = ? AND user_id = ?').bind(diff, now(), gid, u.user_id));
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  const sus = await suspiciousCharges(env, gid, now() - 30 * 86400);
  const report = { checked: users.length, fresh, bad, suspicious: sus, at: now() };
  await env.DB.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, ?)').bind(`audit:last:${gid}`, JSON.stringify(report), now() + 30 * 86400).run();
  const newOnes = bad.filter((b) => b.isNew);
  const newSus = [];
  for (const s of sus) {
    if (await env.DB.prepare('SELECT 1 AS x FROM kv WHERE k = ?').bind(`audit:sus:${s.id}`).first()) continue;
    await env.DB.prepare('INSERT OR IGNORE INTO kv (k, v, exp) VALUES (?, ?, ?)').bind(`audit:sus:${s.id}`, '1', now() + 60 * 86400).run();
    newSus.push(s);
  }
  if (notify && (newOnes.length || newSus.length)) await sendReport(env, gid, newOnes, newSus);
  return report;
}

export function reportView(bad, sus, { title = '잔액 점검 결과', all = false } = {}) {
  return container(bad.length || sus.length ? 'red' : 'mint',
    text(`### ${e('shield')} ${title}\n-# 잔액 원장 점검 · ${ts(now())}`),
    sep(),
    bad.length ? text(`**기록과 다른 잔액 ${bad.length}명**\n${bad.slice(0, 15).map((b) => `> <@${b.uid}> 잔액 ${won(b.balance)} · 기록보다 **${b.diff > 0 ? '+' : ''}${won(b.diff)}**`).join('\n')}${bad.length > 15 ? `\n-# 외 ${bad.length - 15}명` : ''}`) : null,
    sus.length ? text(`**중복 입금 알림으로 승인된 것 같은 충전 ${sus.length}건**\n${sus.slice(0, 10).map((s) => `> 충전 #${s.id} <@${s.user_id}> ${won(s.amount)} · ${ts(s.done_at, 'R')} (#${s.first_id}와 같은 입금)`).join('\n')}`) : null,
    !bad.length && !sus.length ? text(all ? '모든 잔액이 기록과 맞아요' : '새로 발견된 문제가 없어요') : null,
    bad.length || sus.length ? text('-# 실제 입금 없이 늘어난 잔액은 자판기설정 → 잔액 관리에서 차감해주세요 · 문제가 아니면 "확인 완료"를 눌러 기준점을 맞춰요') : null,
    bad.length ? row(btn('grd:audok', '확인 완료 (기준점 맞추기)', 'check')) : null,
  );
}

async function sendReport(env, gid, bad, sus) {
  const cfg = await getConfig(env, gid);
  const ch = cfg.guard?.log || cfg.logs?.admin;
  if (!ch) return;
  await send(env, ch, msg(reportView(bad, sus), { parse: [] })).catch((err) => console.log('audit report', err.message));
}

// 관리자가 확인한 차이는 기준점으로
export async function acceptAudit(env, gid, actor) {
  const r = await env.DB.prepare('UPDATE balance_audit SET base = base + last_diff, last_diff = 0 WHERE guild_id = ? AND last_diff != 0').bind(gid).run();
  await adminLog(env, await getConfig(env, gid), actor, '잔액 점검 · 확인 완료', `${r.meta.changes}명 기준점 맞춤`).catch(() => {});
  return r.meta.changes;
}

export async function cronAudit(env, date = new Date()) {
  const kst = new Date(date.getTime() + 9 * 3600000);
  if (kst.getUTCHours() !== 6 || kst.getUTCMinutes() !== 0) return;
  const { results } = await env.DB.prepare('SELECT DISTINCT guild_id FROM users').all();
  for (const { guild_id: gid } of results) await runAudit(env, gid).catch((err) => console.log('audit', gid, err.message));
}
