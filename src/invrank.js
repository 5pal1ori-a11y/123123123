// /초대랭킹 마감:2027/1/1 — 지금부터 마감까지 초대한 인원으로 순위 · 마감되면 1 · 2 · 3등 발표
// 진행 중에는 기존 초대 이벤트(N명마다 보상)를 잠깐 멈추고, 초대 이벤트 패널은 "초대랭킹을 확인해보세요!"로 바뀌어요
import { text, sep, container, row, btn, reply, msg, fail, ts, now, head, rows } from './ui.js';
import { getConfig, setConfig, adminLog } from './store.js';
import { send, sendDM } from './discord.js';

export const rankCfg = (cfg) => cfg.invRank || null;
export const rankActive = (cfg) => cfg.invRank?.status === 'running';
const MEDAL = ['🥇', '🥈', '🥉'];

// "2027/1/1", "2027-01-01 21:00", "2027.1.1" (한국 시간) · 날짜만 쓰면 그날 23:59:59 까지
export function parseDeadline(s) {
  const m = String(s || '').trim().replace(/^~/, '').match(/^(\d{4})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{1,2})(?:\s+(\d{1,2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const hasTime = m[4] !== undefined;
  const h = hasTime ? +m[4] : 23, mi = hasTime ? +(m[5] || 0) : 59, sec = hasTime ? 0 : 59;
  const t = Date.UTC(y, mo - 1, d, h, mi, sec) / 1000 - 9 * 3600;
  const chk = new Date((t + 9 * 3600) * 1000);
  if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d || h > 23 || mi > 59) return null;
  return t;
}

// 순위: 기간 안에 들어온 초대 (인정 + 확인 중) · 같으면 먼저 달성한 사람이 위
// 관리자 조정(r.adj: 유저 → 더하거나 뺄 수)도 반영해요 · 조정 뒤 새로 들어온 초대는 그 위에 계속 더해져요
export async function standings(env, gid, r, limit = 10, raw = false) {
  const { results } = await env.DB.prepare(`SELECT inviter_id AS uid, SUM(status = 'valid') AS valid, SUM(status = 'pending') AS pending, COUNT(*) AS n, MAX(joined_at) AS last
    FROM invite_joins WHERE guild_id = ? AND joined_at >= ? AND joined_at <= ? AND status IN ('valid', 'pending')
    GROUP BY inviter_id ORDER BY n DESC, last ASC`).bind(gid, r.start, r.end).all();
  const adj = raw ? {} : r.adj || {};
  const map = new Map(results.map((x) => [x.uid, { ...x }]));
  for (const [uid, d] of Object.entries(adj)) {
    const x = map.get(uid) || { uid, valid: 0, pending: 0, n: 0, last: r.adjAt?.[uid] || r.start };
    x.n = Math.max(0, x.n + d);
    map.set(uid, x);
  }
  return [...map.values()].filter((x) => x.n > 0).sort((a, b) => b.n - a.n || a.last - b.last).slice(0, limit);
}

// /초대수조정 유저 초대수 — 진행 중인 초대 랭킹에서 이 사람의 초대 수를 정해진 숫자로 (관리자)
export async function adjustRank(c) {
  const { env, gid } = c;
  const o = (k) => c.i.data.options?.find((x) => x.name === k)?.value;
  const uid = o('유저'), target = Math.max(0, Math.floor(Number(o('초대수')) || 0));
  const r = rankCfg(await getConfig(env, gid));
  if (r?.status !== 'running') return reply(fail('진행 중인 초대 랭킹이 없어요 · /초대랭킹 으로 먼저 시작해주세요'));
  const real = (await standings(env, gid, r, 100000, true)).find((x) => x.uid === uid)?.n || 0;
  const before = (await standings(env, gid, r, 100000)).find((x) => x.uid === uid)?.n || 0;
  const d = target - real;
  const cfg = await setConfig(env, gid, (cf) => {
    const adj = { ...(cf.invRank.adj || {}) }, at = { ...(cf.invRank.adjAt || {}) };
    if (d) { adj[uid] = d; at[uid] = now(); } else { delete adj[uid]; delete at[uid]; }
    cf.invRank = { ...cf.invRank, adj, adjAt: at };
  });
  await adminLog(env, cfg, c.uid, '초대 수 조정', `<@${uid}> · ${before}명 → ${target}명 (실제 초대 ${real}명 · 조정 ${d >= 0 ? '+' : ''}${d})`).catch(() => {});
  const { refreshPanels } = await import('./live.js');
  c.ctx.waitUntil(refreshPanels(env, gid, 'irank', cfg).catch(() => {}));
  const all = await standings(env, gid, cfg.invRank, 100000);
  const i = all.findIndex((x) => x.uid === uid);
  return reply(container('mint',
    text(head('check', '초대 수를 바꿨어요', `<@${uid}>`)),
    text(rows([['초대 수', `${before}명 → ${target}명`], ['순위', i >= 0 ? `${i + 1}등` : '-'], ['실제 초대', `${real}명 (조정 ${d >= 0 ? '+' : ''}${d})`]])),
    text('-# 앞으로 새로 들어오는 초대는 이 숫자 위에 계속 더해져요 · 랭킹 패널도 바로 갱신돼요'),
  ), { mentions: { parse: [] } });
}

export async function rankPanel(env, gid) {
  const r = rankCfg(await getConfig(env, gid));
  if (!r) return container('sky', text(head('people', '초대 랭킹', '진행 중인 랭킹이 없어요', 2)));
  const done = r.status === 'done';
  const list = done ? (r.final || []) : await standings(env, gid, r, 10);
  const line = (x, i) => `${MEDAL[i] || `**${i + 1}.**`} <@${x.uid}> · **${x.n}명**${!done && x.pending ? ` (확인 중 ${x.pending})` : ''}`;
  return container(done ? 'butter' : 'blue',
    text(head('people', done ? '초대 랭킹 결과' : '초대 랭킹', done ? `${ts(r.end, 'f')} 마감` : `${ts(r.end, 'f')} 마감 · ${ts(r.end, 'R')}`, 2)),
    sep(),
    done && list.length ? text(`### 🏆 수상자\n${list.slice(0, 3).map(line).join('\n')}`) : null,
    text(list.length ? (done ? list.slice(3, 10) : list).map((x, i) => line(x, done ? i + 3 : i)).join('\n') || '-# ' : '-# 아직 초대한 사람이 없어요. 내 초대 링크로 친구를 데려와보세요!'),
    sep(),
    text(`-# 내 초대 링크로 들어온 친구만 세요 · 나간 친구 · 재입장 · 부계정은 빠져요${done ? '' : ' · 5분마다 갱신'}`),
    done ? null : row(btn('inv:code', '내 초대 링크', 'send', { style: 1 }), btn('ir:me', '내 순위', 'user')),
  );
}

export async function startRank(c) {
  const { env, gid } = c;
  const raw = c.i.data.options?.find((o) => o.name === '마감')?.value;
  const end = parseDeadline(raw);
  if (!end) return reply(fail('마감은 2027/1/1 또는 2027/1/1 21:00 처럼 적어주세요 (한국 시간)'));
  if (end <= now() + 60) return reply(fail('마감은 지금보다 뒤여야 해요'));
  await setConfig(env, gid, (cf) => { cf.invRank = { status: 'running', start: now(), end, by: c.uid }; });
  const cfg = await getConfig(env, gid);
  await adminLog(env, cfg, c.uid, '초대 랭킹 시작', `${ts(end, 'f')} 마감 · 기존 초대 보상은 랭킹 동안 멈춰요`).catch(() => {});
  const { refreshInvitePanels } = await import('./invite.js');
  c.ctx.waitUntil(refreshInvitePanels(env, gid).catch(() => {}));
  const { postPanel } = await import('./live.js');
  return postPanel(c, 'irank');
}

export async function myRank(c) {
  const r = rankCfg(await getConfig(c.env, c.gid));
  if (!r) return reply(fail('진행 중인 초대 랭킹이 없어요'));
  const all = await standings(c.env, c.gid, r, 1000);
  const i = all.findIndex((x) => x.uid === c.uid);
  const me = all[i];
  return reply(container('blue',
    text(head('user', '내 초대 순위', `${ts(r.end, 'R')} 마감`)),
    text(rows([['순위', me ? `${i + 1}등 / ${all.length}명` : '아직 없어요'], ['초대', me ? `${me.n}명${me.pending ? ` (확인 중 ${me.pending})` : ''}` : '0명'],
      i > 0 ? ['바로 위와 차이', `${all[i - 1].n - me.n + 1}명 더 데려오면 ${i}등`] : null])),
    text('-# 들어온 친구가 서버에 남아 있어야 인정돼요'),
  ));
}

// 크론: 마감되면 1 · 2 · 3등 발표
export async function cronInvRank(env) {
  const { results } = await env.DB.prepare('SELECT guild_id, data FROM guild_config').all();
  for (const { guild_id: gid, data } of results) {
    const r = JSON.parse(data || '{}').invRank;
    if (r?.status !== 'running' || now() < r.end) continue;
    const final = await standings(env, gid, r, 10);
    const cfg = await setConfig(env, gid, (cf) => { if (cf.invRank?.status === 'running') cf.invRank = { ...cf.invRank, status: 'done', final, doneAt: now() }; });
    const top = final.slice(0, 3);
    const announce = msg(container('butter',
      text(head('people', '초대 랭킹 결과 발표', `${ts(r.end, 'f')} 마감`, 2)),
      sep(),
      text(top.length ? top.map((x, i) => `${MEDAL[i]} **${i + 1}등** <@${x.uid}> · ${x.n}명`).join('\n') : '-# 이번 랭킹에는 참여한 사람이 없어요'),
      text('-# 수상하신 분께는 관리자가 따로 연락드려요 · 참여해주셔서 감사해요'),
    ), { users: top.map((x) => x.uid) });
    for (const p of cfg.live?.irank || []) await send(env, p.channel, announce).catch(() => {});
    for (const [i, x] of top.entries()) {
      await sendDM(env, x.uid, msg(container('butter', text(`### ${MEDAL[i]} 초대 랭킹 ${i + 1}등을 축하해요!\n초대 ${x.n}명 · 관리자가 곧 보상을 안내해드릴게요`)))).catch(() => {});
    }
    await adminLog(env, cfg, null, '🏆 초대 랭킹 마감', top.length ? top.map((x, i) => `${i + 1}등 <@${x.uid}> · ${x.n}명`).join('\n') : '참여자 없음').catch(() => {});
    const { refreshPanels } = await import('./live.js');
    await refreshPanels(env, gid, 'irank', cfg).catch(() => {});
    const { refreshInvitePanels } = await import('./invite.js');
    await refreshInvitePanels(env, gid).catch(() => {}); // 초대 이벤트 패널 원래대로
  }
}
