import { send } from './discord.js';
import { msg, container, text, sep, e, ts, now } from './ui.js';

export const DEFAULTS = {
  logs: { admin: null, purchase: null, review: null, charge: null, restock: null },
  restockRole: null,
  account: { holder: '', number: '', bank: '' },
  minCharge: 1000,
  maxCharge: 1000000,
  chargeExpire: 30, // 분
  notice: '',
  ticket: { log: null, category: null, role: null, topics: [] },
  welcome: { channel: null, verify: null, terms: null },
  verify: { role: null, log: null },
  suggest: { channel: null },
};

export async function getConfig(env, gid) {
  const row = await env.DB.prepare('SELECT data FROM guild_config WHERE guild_id = ?').bind(gid).first();
  const data = row ? JSON.parse(row.data) : {};
  const out = structuredClone(DEFAULTS);
  for (const [k, v] of Object.entries(data)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' ? { ...out[k], ...v } : v;
  }
  return out;
}

export async function setConfig(env, gid, mutate) {
  const cfg = await getConfig(env, gid);
  mutate(cfg);
  await env.DB.prepare('INSERT INTO guild_config (guild_id, data) VALUES (?, ?) ON CONFLICT(guild_id) DO UPDATE SET data = excluded.data')
    .bind(gid, JSON.stringify(cfg)).run();
  return cfg;
}

export async function getUser(env, gid, uid) {
  return (await env.DB.prepare('SELECT * FROM users WHERE guild_id = ? AND user_id = ?').bind(gid, uid).first())
    || { guild_id: gid, user_id: uid, balance: 0, total_charged: 0, total_spent: 0 };
}

export const ensureUser = (env, gid, uid) =>
  env.DB.prepare('INSERT OR IGNORE INTO users (guild_id, user_id) VALUES (?, ?)').bind(gid, uid);

// kv (임시값)
export async function kvGet(env, k) {
  const r = await env.DB.prepare('SELECT v, exp FROM kv WHERE k = ?').bind(k).first();
  if (!r || (r.exp && r.exp < now())) return null;
  return r.v;
}
export const kvSet = (env, k, v, ttl) =>
  env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp')
    .bind(k, v, ttl ? now() + ttl : null).run();
export const kvDel = (env, k) => env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(k).run();

// 로그 전송 (채널 미설정/권한 오류는 무시)
export async function sendLog(env, cfg, type, components, files, mentions) {
  const ch = cfg.logs?.[type];
  if (!ch) return null;
  try {
    return await send(env, ch, msg(components, mentions), files);
  } catch (err) {
    console.log('log fail', type, err.message);
    return null;
  }
}

export async function adminLog(env, cfg, actorId, title, body) {
  return sendLog(env, cfg, 'admin', container('sky',
    text(`### ${e('gear')} ${title}\n-# 관리자 로그`),
    body ? [sep(), text(body)] : null,
    sep(),
    text(`-# ${actorId ? `<@${actorId}> · ` : '자동 · '}${ts(now())}`)));
}

export function randomKey(len = 32) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const buf = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(buf, (b) => chars[b % chars.length]).join('');
}

// 결제 중복 방지 잠금: 같은 사람의 결제는 한 번에 하나만 (버튼 연타 · 동시 요청)
export async function acquireLock(env, key, ttl = 30) {
  const t = now();
  const r = await env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp WHERE kv.exp IS NOT NULL AND kv.exp < ? RETURNING k')
    .bind(key, '1', t + ttl, t).first();
  return !!r;
}
export const releaseLock = (env, key) => env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(key).run();
export async function withPayLock(env, gid, uid, fn) {
  const key = `paylock:${gid}:${uid}`;
  if (!(await acquireLock(env, key, 30))) return { error: '이미 주문을 처리하고 있어요. 잠시만 기다려주세요', busy: true };
  // 끝난 뒤 3초는 잠금 유지 (늦게 도착한 연타가 새 주문이 되지 않게)
  try { return await fn(); } finally { await env.DB.prepare('UPDATE kv SET exp = ? WHERE k = ?').bind(now() + (env.PAY_COOLDOWN != null ? Number(env.PAY_COOLDOWN) : 3), key).run().catch(() => {}); }
}
