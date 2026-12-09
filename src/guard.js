// /서버보안 — 서버 테러 방지 + 백업 · 복구
// 감지: 게이트웨이 감사 로그 이벤트(GUILD_AUDIT_LOG_ENTRY_CREATE)로 누가 무엇을 했는지 확인
// 처벌: 1분 안에 채널 삭제 · 역할 삭제 · 차단 등이 기준을 넘으면 그 사람의 권한(역할)을 바로 회수 · 추방 · 차단
// 위험 변경: 역할에 관리자 권한 추가 · 관리자 역할 지급 → 즉시 되돌림, 허가 안 된 봇 추가 → 추방
// 백업: 역할 · 채널 · 권한 구조를 매일 자동 저장 (최근 7개), 테러 후 버튼 하나로 지워진 것만 다시 만들기
import {
  e, text, sep, container, row, btn, select, channelSelect, input, modal, reply, update, msg, fail, ok, now, ts, esc, head, rows,
} from './ui.js';
import { getConfig, setConfig, kvGet, kvSet, adminLog } from './store.js';
import { rest, send, sendDM } from './discord.js';
import { runAudit, acceptAudit, reportView } from './audit.js';

const ADMIN = 1n << 3n;
const DANGER_PERMS = ADMIN | (1n << 4n) /* 채널 관리 */ | (1n << 28n) /* 역할 관리 */ | (1n << 5n) /* 서버 관리 */ | (1n << 2n) /* 차단 */ | (1n << 1n) /* 추방 */ | (1n << 29n) /* 웹후크 관리 */;
const A = { CH_CREATE: 10, CH_DELETE: 12, KICK: 20, PRUNE: 21, BAN: 22, MEMBER_ROLE: 25, BOT_ADD: 28, ROLE_CREATE: 30, ROLE_UPDATE: 31, ROLE_DELETE: 32, HOOK_CREATE: 50 };
const BUCKET = { [A.CH_DELETE]: 'chDel', [A.ROLE_DELETE]: 'roleDel', [A.BAN]: 'ban', [A.KICK]: 'kick', [A.CH_CREATE]: 'chNew', [A.ROLE_CREATE]: 'roleNew', [A.HOOK_CREATE]: 'hook', [A.PRUNE]: 'prune' };
const LABEL = { chDel: '채널 삭제', roleDel: '역할 삭제', ban: '차단', kick: '추방', chNew: '채널 생성', roleNew: '역할 생성', hook: '웹후크 생성', prune: '멤버 정리' };
const DEF = {
  on: false, action: 'strip', botBlock: true, log: null, trusted: [], window: 60,
  limits: { chDel: 3, roleDel: 3, ban: 3, kick: 5, chNew: 10, roleNew: 10, hook: 5, prune: 1 },
};
export const guardCfg = (cfg) => ({ ...DEF, ...(cfg.guard || {}), limits: { ...DEF.limits, ...(cfg.guard?.limits || {}) } });
const ACTION = { strip: '역할 전부 회수', kick: '추방', ban: '차단' };
const KEEP = 7; // 백업 보관 개수

const ownerOf = async (env, gid) => {
  const k = `grd:owner:${gid}`;
  const hit = await kvGet(env, k);
  if (hit) return hit;
  const g = await rest(env, 'GET', `/guilds/${gid}`);
  await kvSet(env, k, g.owner_id, 600);
  return g.owner_id;
};
const big = (v) => { try { return BigInt(v || 0); } catch { return 0n; } };

async function alert(env, gid, gc, title, body, color = 'red', withRestore = false) {
  const view = container(color,
    text(`### ${e('shield')} ${title}\n-# 서버 보안 · ${ts(now())}`),
    sep(),
    text(body),
    withRestore ? row(btn('grd:restore', '백업으로 복구하기', 'back', { style: 1 })) : null,
  );
  if (gc.log) await send(env, gc.log, msg(view, { parse: [] })).catch((err) => console.log('guard log', err.message));
  const owner = await ownerOf(env, gid).catch(() => null);
  if (owner && color === 'red') await sendDM(env, owner, msg(view)).catch(() => {});
}

/* ───────────── 감지 ───────────── */
// 게이트웨이에서 순서대로 호출돼요
export async function onAuditLog(env, d) {
  const gid = d.guild_id, actor = d.user_id;
  if (!gid || !actor) return;
  const cfg = await getConfig(env, gid);
  const gc = guardCfg(cfg);
  if (!gc.on || actor === env.DISCORD_APPLICATION_ID) return;
  const owner = await ownerOf(env, gid).catch(() => null);
  if (actor === owner || gc.trusted.includes(actor)) return;
  const t = d.action_type;

  // 위험 변경은 횟수와 상관없이 바로 되돌려요
  if (t === A.ROLE_UPDATE) {
    const ch = (d.changes || []).find((x) => x.key === 'permissions');
    if (ch && (big(ch.new_value) & DANGER_PERMS & ~big(ch.old_value))) {
      await rest(env, 'PATCH', `/guilds/${gid}/roles/${d.target_id}`, { permissions: String(ch.old_value ?? '0') }, { reason: '서버 보안: 위험 권한 추가 되돌림' }).catch(() => {});
      await alert(env, gid, gc, '위험 권한 추가를 되돌렸어요', `<@${actor}> 님이 <@&${d.target_id}> 역할에 관리자급 권한을 추가했어요\n-# 원래 권한으로 되돌렸어요 · 의도한 변경이면 서버 주인이 하거나 신뢰 사용자로 등록해주세요`, 'butter');
      return punishIfOver(env, gid, gc, actor, 'danger', 2);
    }
    return;
  }
  if (t === A.MEMBER_ROLE) {
    const added = (d.changes || []).find((x) => x.key === '$add')?.new_value || [];
    if (!added.length) return;
    const roles = await rest(env, 'GET', `/guilds/${gid}/roles`).catch(() => []);
    const bad = added.filter((a) => big(roles.find((r) => r.id === a.id)?.permissions) & DANGER_PERMS);
    if (!bad.length) return;
    for (const r of bad) await rest(env, 'DELETE', `/guilds/${gid}/members/${d.target_id}/roles/${r.id}`, undefined, { reason: '서버 보안: 관리자급 역할 지급 되돌림' }).catch(() => {});
    await alert(env, gid, gc, '관리자급 역할 지급을 되돌렸어요', `<@${actor}> 님이 <@${d.target_id}> 님에게 ${bad.map((r) => `<@&${r.id}>`).join(' ')} 역할을 줬어요\n-# 역할을 다시 뺐어요`, 'butter');
    return punishIfOver(env, gid, gc, actor, 'danger', 2);
  }
  if (t === A.BOT_ADD) {
    if (!gc.botBlock) return;
    await rest(env, 'DELETE', `/guilds/${gid}/members/${d.target_id}`, undefined, { reason: '서버 보안: 허가 안 된 봇 추가' }).catch(() => {});
    await alert(env, gid, gc, '허가 안 된 봇을 내보냈어요', `<@${actor}> 님이 봇 <@${d.target_id}> 을(를) 추가했어요\n-# 봇 추가는 서버 주인 · 신뢰 사용자만 할 수 있어요`, 'butter');
    return punishIfOver(env, gid, gc, actor, 'danger', 2);
  }
  const b = BUCKET[t];
  if (b) return punishIfOver(env, gid, gc, actor, b, gc.limits[b]);
}

// 최근 window초 안의 횟수가 기준 이상이면 처벌
async function punishIfOver(env, gid, gc, actor, bucket, limit) {
  const k = `grd:c:${gid}:${actor}:${bucket}`;
  const cut = now() - gc.window;
  const list = JSON.parse((await kvGet(env, k)) || '[]').filter((x) => x > cut);
  list.push(now());
  await kvSet(env, k, JSON.stringify(list), gc.window + 60);
  if (!limit || list.length < limit) return;
  if (await kvGet(env, `grd:hit:${gid}:${actor}`)) return; // 이미 처벌함
  await kvSet(env, `grd:hit:${gid}:${actor}`, '1', 600);
  await punish(env, gid, gc, actor, bucket, list.length);
}

async function punish(env, gid, gc, uid, bucket, count) {
  const why = `서버 보안: 1분 안에 ${LABEL[bucket] || '위험 변경'} ${count}회`;
  let done = null, err = null;
  try {
    const m = await rest(env, 'GET', `/guilds/${gid}/members/${uid}`);
    const action = m.user?.bot ? 'kick' : gc.action; // 테러 봇은 항상 추방
    if (action === 'ban') await rest(env, 'PUT', `/guilds/${gid}/bans/${uid}`, {}, { reason: why });
    else if (action === 'kick') await rest(env, 'DELETE', `/guilds/${gid}/members/${uid}`, undefined, { reason: why });
    else await rest(env, 'PATCH', `/guilds/${gid}/members/${uid}`, { roles: [] }, { reason: why });
    done = ACTION[action];
  } catch (x) {
    err = x.status === 403 ? '봇 역할이 이 사람보다 낮아서 처벌하지 못했어요. 봇 역할을 맨 위로 올려주세요' : `처벌하지 못했어요 (${x.status || x.message})`;
  }
  await env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp')
    .bind(`grd:last:${gid}`, JSON.stringify({ uid, bucket, count, done, err, at: now() }), now() + 30 * 86400).run();
  await alert(env, gid, gc, done ? '서버 테러를 막았어요' : '⚠️ 서버 테러 감지 · 처벌 실패',
    rows([['대상', `<@${uid}> (${uid})`], ['감지', `1분 안에 ${LABEL[bucket] || '위험 변경'} ${count}회`], ['조치', done || '실패']]) + (err ? `\n-# ${esc(err)}` : '\n-# 지워진 채널 · 역할은 아래 버튼으로 백업에서 다시 만들 수 있어요'),
    'red', true);
}

/* ───────────── 백업 ───────────── */
export async function takeBackup(env, gid, by) {
  const [roles, channels] = await Promise.all([rest(env, 'GET', `/guilds/${gid}/roles`), rest(env, 'GET', `/guilds/${gid}/channels`)]);
  const data = {
    roles: roles.filter((r) => !r.managed).map((r) => ({ id: r.id, name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions, position: r.position })),
    channels: channels.filter((c) => [0, 2, 4, 5, 13, 15, 16].includes(c.type)).map((c) => ({
      id: c.id, type: c.type, name: c.name, topic: c.topic ?? null, nsfw: !!c.nsfw, position: c.position, parent_id: c.parent_id || null,
      bitrate: c.bitrate, user_limit: c.user_limit, rate_limit_per_user: c.rate_limit_per_user || 0, permission_overwrites: c.permission_overwrites || [],
    })),
  };
  const r = await env.DB.prepare('INSERT INTO guard_backups (guild_id, data, roles, channels, by, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(gid, JSON.stringify(data), data.roles.length, data.channels.length, by || 'auto', now()).first();
  await env.DB.prepare('DELETE FROM guard_backups WHERE guild_id = ? AND id NOT IN (SELECT id FROM guard_backups WHERE guild_id = ? ORDER BY id DESC LIMIT ?)').bind(gid, gid, KEEP).run();
  return { id: r.id, roles: data.roles.length, channels: data.channels.length };
}
const backups = (env, gid) => env.DB.prepare('SELECT id, roles, channels, by, created_at FROM guard_backups WHERE guild_id = ? ORDER BY id DESC LIMIT ?').bind(gid, KEEP).all().then((r) => r.results);

// 복구 계획: 지금 서버에 없는 역할 · 채널만 다시 만들고, 흩어진 채널은 원래 카테고리로, 지워진 역할의 채널 권한은 새 역할로
async function plan(env, gid, backupId) {
  const b = await env.DB.prepare('SELECT data FROM guard_backups WHERE id = ? AND guild_id = ?').bind(backupId, gid).first();
  if (!b) return null;
  const data = translate(JSON.parse(b.data), await idMap(env, gid));
  const [roles, channels] = await Promise.all([rest(env, 'GET', `/guilds/${gid}/roles`), rest(env, 'GET', `/guilds/${gid}/channels`)]);
  const haveR = new Set(roles.map((r) => r.id)), haveC = new Map(channels.map((c) => [c.id, c]));
  const missR = data.roles.filter((r) => r.id !== gid && !haveR.has(r.id)).sort((a, b) => a.position - b.position);
  const missC = data.channels.filter((c) => !haveC.has(c.id)).sort((a, b) => (a.type === 4 ? 0 : 1) - (b.type === 4 ? 0 : 1) || a.position - b.position);
  const missCSet = new Set(missC.map((c) => c.id)), missRSet = new Set(missR.map((r) => r.id));
  const steps = [
    ...missR.map((r) => ({ k: 'role', r })),
    ...missC.map((c) => ({ k: 'chan', c })),
    // 남아 있는 채널: 카테고리가 지워졌다 다시 만들어지면 원래 카테고리로
    ...data.channels.filter((c) => haveC.has(c.id) && c.parent_id && missCSet.has(c.parent_id) && haveC.get(c.id).parent_id !== c.parent_id).map((c) => ({ k: 'parent', id: c.id, parent: c.parent_id })),
    // 남아 있는 채널: 지워진 역할의 권한 설정을 새 역할로
    ...data.channels.filter((c) => haveC.has(c.id)).flatMap((c) => c.permission_overwrites.filter((o) => o.type === 0 && missRSet.has(o.id)).map((o) => ({ k: 'perm', id: c.id, o }))),
  ];
  return { steps, roles: missR.length, channels: missC.length };
}

const jobKey = (gid) => `grd:job:${gid}`;
// 복구로 새로 만든 역할 · 채널의 (옛 ID → 새 ID) — 같은 백업으로 다시 복구해도 중복으로 안 만들게
const idMap = async (env, gid) => JSON.parse((await kvGet(env, `grd:map:${gid}`)) || '{}');
function translate(data, map) {
  const t = (id) => { let x = id; for (let i = 0; i < 5 && x && map[x]; i++) x = map[x]; return x; };
  return {
    roles: data.roles.map((r) => ({ ...r, id: t(r.id) })),
    channels: data.channels.map((c) => ({ ...c, id: t(c.id), parent_id: c.parent_id ? t(c.parent_id) : null, permission_overwrites: (c.permission_overwrites || []).map((o) => ({ ...o, id: t(o.id) })) })),
  };
}
export async function startRestore(env, gid, backupId, by) {
  const p = await plan(env, gid, backupId);
  if (!p) return { error: '백업을 찾을 수 없어요' };
  if (!p.steps.length) return { error: '지워진 역할 · 채널이 없어요. 복구할 게 없어요' };
  const job = { gid, backupId, by, steps: p.steps, i: 0, roleMap: {}, chanMap: {}, errors: 0, at: now(), roles: p.roles, channels: p.channels };
  await env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp').bind(jobKey(gid), JSON.stringify(job), now() + 86400).run();
  return { job };
}

const mapOw = (job, list) => (list || []).map((o) => ({ id: o.type === 0 ? (job.roleMap[o.id] || o.id) : o.id, type: o.type, allow: String(o.allow), deny: String(o.deny) }));

// 정해진 시간 안에서 한 단계씩 (끝나지 않으면 다음 크론에서 이어서)
export async function runRestore(env, gid, budgetMs = 20000) {
  const row = await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(jobKey(gid)).first();
  if (!row) return null;
  const job = JSON.parse(row.v);
  const end = Date.now() + budgetMs;
  const reason = '서버 보안: 백업에서 복구';
  while (job.i < job.steps.length && Date.now() < end) {
    const s = job.steps[job.i];
    try {
      if (s.k === 'role') {
        const r = await rest(env, 'POST', `/guilds/${gid}/roles`, { name: s.r.name, permissions: String(s.r.permissions), color: s.r.color, hoist: s.r.hoist, mentionable: s.r.mentionable }, { reason });
        job.roleMap[s.r.id] = r.id;
      } else if (s.k === 'chan') {
        const c = s.c;
        const body = { name: c.name, type: c.type, topic: c.topic || undefined, nsfw: c.nsfw, position: c.position, permission_overwrites: mapOw(job, c.permission_overwrites) };
        if (c.parent_id) body.parent_id = job.chanMap[c.parent_id] || c.parent_id;
        if (c.type === 2 || c.type === 13) Object.assign(body, { bitrate: c.bitrate, user_limit: c.user_limit });
        if (c.type === 0 && c.rate_limit_per_user) body.rate_limit_per_user = c.rate_limit_per_user;
        const n = await rest(env, 'POST', `/guilds/${gid}/channels`, body, { reason });
        job.chanMap[c.id] = n.id;
      } else if (s.k === 'parent') {
        await rest(env, 'PATCH', `/channels/${s.id}`, { parent_id: job.chanMap[s.parent] || s.parent }, { reason });
      } else if (s.k === 'perm') {
        const nid = job.roleMap[s.o.id];
        if (nid) await rest(env, 'PUT', `/channels/${s.id}/permissions/${nid}`, { type: 0, allow: String(s.o.allow), deny: String(s.o.deny) }, { reason });
      }
    } catch (err) {
      job.errors++;
      console.log('restore step', s.k, err.message);
    }
    job.i++;
  }
  const gc = guardCfg(await getConfig(env, gid));
  if (job.i >= job.steps.length) {
    await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(jobKey(gid)).run();
    await kvSet(env, `grd:map:${gid}`, JSON.stringify({ ...(await idMap(env, gid)), ...job.roleMap, ...job.chanMap }), 90 * 86400);
    await alert(env, gid, gc, '백업 복구를 마쳤어요',
      rows([['다시 만든 역할', `${job.roles}개`], ['다시 만든 채널', `${job.channels}개`], ['실패', `${job.errors}건`]]) + '\n-# 지워진 채널에 있던 메시지 · 패널은 되살릴 수 없어요. 패널은 각 설정 명령어로 다시 전송해주세요', 'mint');
    return { done: true, job };
  }
  await env.DB.prepare('UPDATE kv SET v = ? WHERE k = ?').bind(JSON.stringify(job), jobKey(gid)).run();
  return { done: false, job };
}

// 크론: 복구 이어서 · 매일 오전 5시(한국) 자동 백업
export async function cronGuard(env, date = new Date()) {
  const { results: jobs } = await env.DB.prepare("SELECT k FROM kv WHERE k LIKE 'grd:job:%'").all();
  for (const { k } of jobs) await runRestore(env, k.slice(8), 25000).catch((err) => console.log('restore', err.message));
  const kst = new Date(date.getTime() + 9 * 3600000);
  if (kst.getUTCHours() !== 5 || kst.getUTCMinutes() !== 0) return;
  const { results } = await env.DB.prepare('SELECT guild_id, data FROM guild_config').all();
  for (const { guild_id: gid, data } of results) {
    if (!guardCfg(JSON.parse(data || '{}')).on) continue;
    await takeBackup(env, gid, 'auto').catch((err) => console.log('backup', gid, err.message));
  }
}

/* ───────────── /서버보안 ───────────── */
async function view(c, asUpdate, note) {
  const { env, gid } = c;
  const gc = guardCfg(await getConfig(env, gid));
  const list = await backups(env, gid);
  const last = JSON.parse((await kvGet(env, `grd:last:${gid}`)) || 'null');
  const job = await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(jobKey(gid)).first();
  const audit = JSON.parse((await kvGet(env, `audit:last:${gid}`)) || 'null');
  const gwk = async (k) => Number((await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(k).first())?.v || 0);
  const [lastContent, lastEmpty] = [await gwk('gw:content'), await gwk('gw:empty')];
  // 이벤트가 안 오거나, 최근 하루 동안 사람 메시지가 전부 빈 내용이면 Message Content Intent 꺼짐으로 봐요
  const noMsg = !!(await env.DB.prepare("SELECT 1 AS x FROM kv WHERE k = 'gw:nomsg'").first()) || (lastEmpty > now() - 86400 && lastContent < now() - 86400);
  const ph = gc.phish || {};
  const L = gc.limits;
  const v = container('sky',
    text(head('shield', '서버 보안', gc.on ? '보호 중' : '꺼져 있어요')),
    sep(),
    text(rows([
      ['감지 기준', `1분 안에 채널 삭제 ${L.chDel} · 역할 삭제 ${L.roleDel} · 차단 ${L.ban} · 추방 ${L.kick}회`],
      ['', `채널 생성 ${L.chNew} · 역할 생성 ${L.roleNew} · 웹후크 ${L.hook}회`],
      ['처벌', ACTION[gc.action]],
      ['위험 변경', '관리자급 권한 추가 · 지급은 즉시 되돌림'],
      ['봇 추가', gc.botBlock ? '서버 주인 · 신뢰 사용자만 (다른 사람이 추가하면 추방)' : '제한 없음'],
      ['신뢰 사용자', gc.trusted.length ? gc.trusted.map((u) => `<@${u}>`).join(' ') : '없음 (서버 주인만)'],
      ['보안 로그', gc.log ? `<#${gc.log}>` : '미설정'],
      ['백업', list.length ? `${list.length}개 · 최근 ${ts(list[0].created_at, 'R')} (역할 ${list[0].roles} · 채널 ${list[0].channels})` : '없음'],
      last ? ['최근 감지', `<@${last.uid}> · ${LABEL[last.bucket] || '위험 변경'} ${last.count}회 · ${last.done || '처벌 실패'} · ${ts(last.at, 'R')}`] : null,
      ['피싱 링크', ph.on ? `자동 삭제 · 채팅 ${ph.timeoutHours ?? 24}시간 금지${(ph.block || []).length ? ` · 차단 도메인 ${ph.block.length}개` : ''}${noMsg ? ' · ⚠️ **Message Content Intent 꺼짐 → 동작 안 함**' : ''}` : '꺼짐'],
      job ? ['복구', '진행 중이에요'] : null,
      audit ? ['잔액 점검', `${ts(audit.at, 'R')} · ${audit.checked}명 · ${audit.bad.length ? `**기록과 다른 잔액 ${audit.bad.length}명**` : '이상 없음'}${audit.suspicious.length ? ` · 의심 충전 ${audit.suspicious.length}건` : ''}`] : ['잔액 점검', '매일 오전 6시 자동'],
    ].filter((x) => x && (x[0] || x[1])))),
    ph.on && noMsg ? text('-# ⚠️ 피싱 링크 삭제를 쓰려면 디스코드 개발자 포털 → Bot → **Message Content Intent** 를 켜고 /setup 을 다시 열어주세요') : null,
    text('-# 설정 변경 · 복구는 **서버 주인**만 할 수 있어요 (관리자 계정이 털려도 보안을 못 끄게) · 봇 역할을 맨 위로 올려주세요'),
    note ? text(`-# ${note}`) : null,
    row(channelSelect('grd:log', '보안 로그 채널', gc.log)),
    row({ type: 5, custom_id: 'grd:trust', placeholder: '신뢰 사용자 (감지 · 처벌 제외)', min_values: 0, max_values: 10, default_values: gc.trusted.map((id) => ({ id, type: 'user' })) }),
    row(
      btn('grd:toggle', gc.on ? '보호 끄기' : '보호 켜기', gc.on ? 'cross' : 'check', { style: gc.on ? 4 : 3 }),
      btn('grd:limits', '감지 기준', 'edit'),
      btn('grd:action', `처벌: ${ACTION[gc.action]}`, 'gear'),
      btn('grd:bot', gc.botBlock ? '봇 추가 허용' : '봇 추가 막기', 'lock'),
    ),
    row(
      btn('grd:phish', ph.on ? '피싱 링크 삭제 끄기' : '피싱 링크 삭제 켜기', 'shield', { style: ph.on ? 4 : 3 }),
      btn('grd:phset', '피싱 설정', 'edit'),
    ),
    row(btn('grd:backup', '지금 백업', 'folder', { style: 1 }), btn('grd:restore', '백업으로 복구', 'back', { disabled: !list.length }), btn('grd:audit', '잔액 점검', 'wallet')),
  );
  return asUpdate ? update(v) : reply(v);
}

export const cmdGuard = (c) => view(c, false);
const n = (v) => parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10);

export async function handleGuard(c) {
  const [, act, a1] = c.args;
  const { env, gid } = c;
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  const owner = await ownerOf(env, gid).catch(() => null);
  const isOwner = c.uid === owner;
  const ownerOnly = () => reply(fail('서버 주인만 바꿀 수 있어요'));
  const set = async (patch, title, body) => {
    const cfg = await setConfig(env, gid, (cf) => { cf.guard = { ...guardCfg(cf), ...patch }; });
    await adminLog(env, cfg, c.uid, title, body).catch(() => {});
  };

  if (act === 'backup') {
    return c.defer(async () => {
      try {
        const b = await takeBackup(env, gid, c.uid);
        return (await view(c, true, `백업했어요 · 역할 ${b.roles}개 · 채널 ${b.channels}개`)).data;
      } catch (err) { return msg(fail(`백업하지 못했어요 (${err.status || err.message})`)); }
    });
  }
  if (act === 'audit') {
    return c.defer(async () => {
      const r = await runAudit(env, gid, { notify: false });
      return msg(reportView(r.bad, r.suspicious, { title: `잔액 점검 · ${r.checked}명${r.fresh ? ` (처음 점검 ${r.fresh}명은 기준점 저장)` : ''}`, all: true }));
    }, { ephemeralNew: true });
  }
  if (!isOwner) return ownerOnly();
  if (act === 'audok') { const n = await acceptAudit(env, gid, c.uid); return reply(ok(`${n}명의 차이를 확인 처리했어요`, '기준점 맞춤')); }
  if (act === 'toggle') { const gc = guardCfg(await getConfig(env, gid)); await set({ on: !gc.on }, `서버 보안 ${gc.on ? '끔' : '켬'}`); if (!gc.on && !(await backups(env, gid)).length) await takeBackup(env, gid, c.uid).catch(() => {}); return view(c, true, gc.on ? null : '보호를 켰어요 · 첫 백업도 만들었어요'); }
  if (act === 'phish') { const ph = guardCfg(await getConfig(env, gid)).phish || {}; await set({ phish: { timeoutHours: 24, block: [], allow: [], ...ph, on: !ph.on } }, `피싱 링크 삭제 ${ph.on ? '끔' : '켬'}`); return view(c, true); }
  if (act === 'phset') {
    const ph = guardCfg(await getConfig(env, gid)).phish || {};
    return modal('grd:phm', '피싱 링크 설정',
      input('hours', '올린 사람 채팅 금지 (시간, 0 = 삭제만)', { value: String(ph.timeoutHours ?? 24), max: 3 }),
      input('block', '추가로 막을 도메인 (줄마다 하나)', { style: 2, value: (ph.block || []).join('\n'), required: false, max: 1000, placeholder: 'scam-site.com' }),
      input('allow', '허용할 도메인 (잘못 막히면 여기에)', { style: 2, value: (ph.allow || []).join('\n'), required: false, max: 1000, placeholder: 'my-friend-site.com' }));
  }
  if (act === 'phm') {
    const hours = n(c.fields.hours);
    if (!(hours >= 0 && hours <= 672)) return update(fail('채팅 금지는 0~672시간으로 입력해주세요'));
    const dom = (v) => [...new Set(String(v || '').toLowerCase().split(/[\s,]+/).map((x) => x.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]).filter((x) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(x)))].slice(0, 50);
    const ph = guardCfg(await getConfig(env, gid)).phish || {};
    await set({ phish: { ...ph, timeoutHours: hours, block: dom(c.fields.block), allow: dom(c.fields.allow) } }, '피싱 링크 설정 변경', `채팅 금지 ${hours}시간`);
    return view(c, true);
  }
  if (act === 'bot') { const gc = guardCfg(await getConfig(env, gid)); await set({ botBlock: !gc.botBlock }, '서버 보안 · 봇 추가 제한 변경'); return view(c, true); }
  if (act === 'action') { const gc = guardCfg(await getConfig(env, gid)); const nx = { strip: 'kick', kick: 'ban', ban: 'strip' }[gc.action]; await set({ action: nx }, '서버 보안 · 처벌 방식 변경', ACTION[nx]); return view(c, true); }
  if (act === 'log') { await set({ log: c.values?.[0] || null }, '서버 보안 로그 채널 변경', c.values?.[0] ? `<#${c.values[0]}>` : '해제'); return view(c, true); }
  if (act === 'trust') { await set({ trusted: (c.values || []).slice(0, 10) }, '서버 보안 · 신뢰 사용자 변경', (c.values || []).map((u) => `<@${u}>`).join(' ') || '없음'); return view(c, true); }
  if (act === 'limits') {
    const L = guardCfg(await getConfig(env, gid)).limits;
    return modal('grd:lm', '감지 기준 (1분 안에 몇 번이면 처벌)',
      input('chDel', '채널 삭제', { value: String(L.chDel), max: 3 }),
      input('roleDel', '역할 삭제', { value: String(L.roleDel), max: 3 }),
      input('ban', '차단', { value: String(L.ban), max: 3 }),
      input('kick', '추방', { value: String(L.kick), max: 3 }),
      input('create', '채널 · 역할 생성 / 웹후크 생성 (예: 10/5)', { value: `${L.chNew}/${L.hook}`, max: 9 }));
  }
  if (act === 'lm') {
    const [cr, hk] = String(c.fields.create || '').split('/').map(n);
    const L = { chDel: n(c.fields.chDel), roleDel: n(c.fields.roleDel), ban: n(c.fields.ban), kick: n(c.fields.kick), chNew: cr, roleNew: cr, hook: hk };
    if (Object.values(L).some((x) => !(x >= 1 && x <= 100))) return update(fail('1~100 사이 숫자로 입력해주세요'));
    await set({ limits: { ...guardCfg(await getConfig(env, gid)).limits, ...L } }, '서버 보안 · 감지 기준 변경', Object.entries(L).map(([k, v]) => `${LABEL[k]} ${v}`).join(' · '));
    return view(c, true);
  }
  if (act === 'restore') {
    const list = await backups(env, gid);
    if (!list.length) return reply(fail('백업이 없어요'));
    return reply(container('sky',
      text(head('back', '백업으로 복구', '지금 서버에 없는 역할 · 채널만 다시 만들어요 (남아 있는 건 건드리지 않아요)')),
      row(select('grd:pick', '복구할 백업 고르기', list.map((b) => ({
        label: `${new Date((b.created_at + 9 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ')} · ${b.by === 'auto' ? '자동' : '수동'}`,
        value: String(b.id), description: `역할 ${b.roles}개 · 채널 ${b.channels}개`, emoji: 'folder',
      })))),
    ));
  }
  if (act === 'pick') {
    const id = parseInt(c.values?.[0], 10);
    let p;
    try { p = await plan(env, gid, id); } catch (err) { return update(fail(`서버 정보를 불러오지 못했어요 (${err.status || err.message})`)); }
    if (!p) return update(fail('백업을 찾을 수 없어요'));
    if (!p.steps.length) return update(ok('지워진 역할 · 채널이 없어요. 복구할 게 없어요', '복구할 것 없음'));
    return update(container('butter',
      text(head('back', '이 백업으로 복구할까요?')),
      text(rows([['다시 만들 역할', `${p.roles}개`], ['다시 만들 채널', `${p.channels}개`], ['권한 · 위치 맞추기', `${p.steps.length - p.roles - p.channels}건`]])),
      text('-# 채널에 있던 메시지는 되살릴 수 없어요 · 개수가 많으면 몇 분 걸릴 수 있어요'),
      row(btn(`grd:go:${id}`, '복구 시작', 'check', { style: 3 })),
    ));
  }
  if (act === 'go') {
    const r = await startRestore(env, gid, parseInt(a1, 10), c.uid);
    if (r.error) return update(fail(r.error));
    await adminLog(env, await getConfig(env, gid), c.uid, '서버 백업 복구 시작', `역할 ${r.job.roles}개 · 채널 ${r.job.channels}개`).catch(() => {});
    return c.defer(async () => {
      const x = await runRestore(env, gid, 20000);
      return msg(x?.done
        ? ok(`역할 ${x.job.roles}개 · 채널 ${x.job.channels}개를 다시 만들었어요${x.job.errors ? ` · 실패 ${x.job.errors}건` : ''}`, '복구 완료')
        : ok(`${x?.job.i || 0}/${x?.job.steps.length || 0} 진행 · 나머지는 1분마다 이어서 복구해요. 끝나면 보안 로그에 알려드려요`, '복구 중'));
    });
  }
  return null;
}
