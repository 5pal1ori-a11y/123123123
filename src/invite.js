// 초대 이벤트: 내 초대 링크 → 인정된 초대 N명마다 랜덤 장식 1개 (킹콩 API로 지급)
// 제외: 나간 멤버 · 자기 초대 · 재입장 · 신규 계정(부계정 의심) · 기본 프로필(유령 계정 의심) · 인증 안 함
import {
  e, img, loadEmojis, setBase, baseUrl, text, sep, gallery, section, thumb, container, row, btn, channelSelect,
  input, modal, reply, update, msg, fail, ok, won, ts, now, esc, head, rows,
} from './ui.js';
import { getConfig, setConfig, kvGet, kvSet, adminLog } from './store.js';
import { rest, send, avatarUrl, snowflakeTime } from './discord.js';
import { withDB } from './db.js';
import { kkRandomDeco, kkGift, KKError } from './kk.js';
import { rankActive, rankCfg, rankPanel } from './invrank.js';

const DEF = { on: false, goal: 5, minAgeDays: 7, holdHours: 24, needVerify: true, blockNoAvatar: true, maxCost: 3000, log: null, channel: null };
export const invCfg = (cfg) => ({ ...DEF, ...(cfg.invite || {}) });
const DAY = 86400;
const REASON = {
  self: '자기 초대', rejoin: '재입장', new_account: '신규 계정', no_avatar: '기본 프로필', unverified: '인증 안 함', left: '서버 나감',
};

/* ───────────── 집계 ───────────── */
async function stats(env, gid, uid) {
  const { results } = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM invite_joins WHERE guild_id = ? AND inviter_id = ? GROUP BY status').bind(gid, uid).all();
  const by = Object.fromEntries(results.map((r) => [r.status, r.n]));
  const given = (await env.DB.prepare('SELECT COUNT(*) AS n FROM invite_rewards WHERE guild_id = ? AND user_id = ?').bind(gid, uid).first()).n;
  return { valid: by.valid || 0, pending: by.pending || 0, left: by.left || 0, invalid: by.invalid || 0, given };
}
const dueOf = (st, goal) => Math.max(0, Math.floor(st.valid / goal) - st.given);
const bar = (n, goal) => { const k = Math.min(goal, 20), f = Math.round((n / goal) * k); return '●'.repeat(f) + '○'.repeat(k - f); };

/* ───────────── 입장 · 퇴장 (게이트웨이) ───────────── */
async function invLog(env, ic, components) {
  if (!ic.log) return;
  await send(env, ic.log, msg(components, { parse: [] })).catch((err) => console.log('invite log', err.message));
}

export async function onInviteJoin(env, d) {
  if (d.user?.bot) return;
  env = withDB(env);
  const gid = d.guild_id;
  const cfg0 = await getConfig(env, gid);
  const ic = invCfg(cfg0);
  if (!ic.on && !rankActive(cfg0)) return; // 초대 랭킹 중에도 누가 초대했는지 기록
  await loadEmojis(env);
  if (!baseUrl(env)) setBase(await kvGet(env, 'base'));
  const { results: ours } = await env.DB.prepare('SELECT code, user_id, uses FROM invite_codes WHERE guild_id = ?').bind(gid).all();
  if (!ours.length) return;
  let live;
  try { live = await rest(env, 'GET', `/guilds/${gid}/invites`); } catch (err) {
    console.log('invites list', err.message);
    if ((err.status === 403) && !(await kvGet(env, `inv:perm:${gid}`))) {
      await kvSet(env, `inv:perm:${gid}`, '1', DAY);
      await adminLog(env, await getConfig(env, gid), null, '초대 이벤트 · 권한 부족', '봇에게 **서버 관리** 권한이 있어야 누가 초대했는지 알 수 있어요');
    }
    return;
  }
  const uses = new Map(live.map((i) => [i.code, i.uses || 0]));
  const used = ours.filter((o) => (uses.get(o.code) ?? o.uses) > o.uses);
  const upd = ours.filter((o) => uses.has(o.code) && uses.get(o.code) !== o.uses)
    .map((o) => env.DB.prepare('UPDATE invite_codes SET uses = ? WHERE code = ?').bind(uses.get(o.code), o.code));
  if (upd.length) await env.DB.batch(upd);
  if (!used.length) return; // 이벤트 링크가 아닌 입장
  const inv = used[0];
  const m = d.user;
  const age = now() - snowflakeTime(m.id);
  let status = 'pending', reason = null;
  if (m.id === inv.user_id) { status = 'invalid'; reason = 'self'; }
  else if (age < ic.minAgeDays * DAY) { status = 'invalid'; reason = 'new_account'; }
  else if (ic.blockNoAvatar && !m.avatar) { status = 'invalid'; reason = 'no_avatar'; }
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO invite_joins (guild_id, member_id, inviter_id, code, status, reason, joined_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(gid, m.id, inv.user_id, inv.code, status, reason, now()).run();
  if (ins.meta.changes !== 1) { status = 'invalid'; reason = 'rejoin'; } // 한 사람은 처음 한 번만 인정
  const st = await stats(env, gid, inv.user_id);
  await invLog(env, ic, container(status === 'pending' ? 'blue' : 'red',
    section(`${head('user', '초대 입장')}\n<@${m.id}> · 초대한 사람 <@${inv.user_id}>`, thumb(avatarUrl(m))),
    sep(),
    text(rows([
      ['상태', status === 'pending' ? `확인 중 · ${ic.holdHours}시간 뒤 인정` : `제외 · ${REASON[reason]}`],
      ['계정 생성', `${Math.floor(age / DAY)}일 전`],
      ['초대한 사람 현황', `인정 ${st.valid}명 · 확인 중 ${st.pending}명`],
    ])),
    text(`-# 초대 로그 · ${inv.code} · ${ts(now())}`),
  ));
}

export async function onInviteLeave(env, d) {
  env = withDB(env);
  const gid = d.guild_id, uid = d.user?.id;
  if (!uid) return;
  const row0 = await env.DB.prepare("SELECT * FROM invite_joins WHERE guild_id = ? AND member_id = ? AND status IN ('pending', 'valid')").bind(gid, uid).first();
  if (!row0) return;
  await env.DB.prepare("UPDATE invite_joins SET status = 'left', reason = 'left', left_at = ? WHERE guild_id = ? AND member_id = ?").bind(now(), gid, uid).run();
  const ic = invCfg(await getConfig(env, gid));
  await loadEmojis(env);
  const st = await stats(env, gid, row0.inviter_id);
  await invLog(env, ic, container('red',
    text(`${head('cross', '초대 인원 퇴장 · 제외')}\n<@${uid}> · 초대한 사람 <@${row0.inviter_id}>`),
    text(rows([['초대한 사람 현황', `인정 ${st.valid}명 · 확인 중 ${st.pending}명`]])),
    text(`-# 초대 로그 · ${ts(now())}`),
  ));
}

/* ───────────── 크론: 체류 시간 · 인증 확인 → 인정 → 보상 ───────────── */
export async function cronInvites(env) {
  const { results } = await env.DB.prepare(`SELECT * FROM invite_joins WHERE status = 'pending' AND (checked_at IS NULL OR checked_at < ?)
    ORDER BY joined_at LIMIT 25`).bind(now() - 600).all();
  const cfgs = new Map();
  const toReward = new Set();
  for (const j of results) {
    if (!cfgs.has(j.guild_id)) cfgs.set(j.guild_id, { cfg: await getConfig(env, j.guild_id) });
    const { cfg } = cfgs.get(j.guild_id);
    const ic = invCfg(cfg);
    if (now() - j.joined_at < ic.holdHours * 3600) continue;
    let member = null;
    try { member = await rest(env, 'GET', `/guilds/${j.guild_id}/members/${j.member_id}`); } catch (err) {
      if (err.status === 404) {
        await env.DB.prepare("UPDATE invite_joins SET status = 'left', reason = 'left', left_at = ? WHERE guild_id = ? AND member_id = ?").bind(now(), j.guild_id, j.member_id).run();
      }
      continue;
    }
    const role = cfg.verify?.role;
    if (ic.needVerify && role && !(member.roles || []).includes(role)) {
      if (now() - j.joined_at > 7 * DAY) {
        await env.DB.prepare("UPDATE invite_joins SET status = 'invalid', reason = 'unverified' WHERE guild_id = ? AND member_id = ?").bind(j.guild_id, j.member_id).run();
      } else {
        await env.DB.prepare('UPDATE invite_joins SET checked_at = ? WHERE guild_id = ? AND member_id = ?').bind(now(), j.guild_id, j.member_id).run();
      }
      continue;
    }
    await env.DB.prepare("UPDATE invite_joins SET status = 'valid', checked_at = ? WHERE guild_id = ? AND member_id = ? AND status = 'pending'").bind(now(), j.guild_id, j.member_id).run();
    toReward.add(`${j.guild_id}:${j.inviter_id}`);
  }
  // 이전에 실패해 다시 지급해야 하는 사람도 확인
  const { results: owed } = await env.DB.prepare(`SELECT DISTINCT guild_id, inviter_id FROM invite_joins WHERE status = 'valid'
    AND checked_at > ? LIMIT 50`).bind(now() - 7 * DAY).all();
  for (const o of owed) toReward.add(`${o.guild_id}:${o.inviter_id}`);
  for (const k of toReward) {
    const [gid, uid] = k.split(':');
    await grantRewards(env, gid, uid).catch((err) => console.log('invite reward', err.message));
  }
}

// 지급할 보상이 있으면 1개씩 지급 (동시에 눌러도 같은 회차는 한 번만)
export async function grantRewards(env, gid, uid) {
  const cfg = await getConfig(env, gid);
  const ic = invCfg(cfg);
  if (!ic.on || rankActive(cfg) || !env.KK_API_KEY) return { given: 0, reason: 'off' }; // 초대 랭킹 중에는 N명 보상 멈춤
  const st = await stats(env, gid, uid);
  if (dueOf(st, ic.goal) < 1) return { given: 0 };
  if (await kvGet(env, `inv:hold:${gid}`)) return { given: 0, reason: 'hold' };
  const seq = st.given + 1;
  const r = await env.DB.prepare('INSERT OR IGNORE INTO invite_rewards (guild_id, user_id, seq, created_at) VALUES (?, ?, ?, ?) RETURNING id').bind(gid, uid, seq, now()).first();
  if (!r) return { given: 0 };
  const undo = () => env.DB.prepare('DELETE FROM invite_rewards WHERE id = ?').bind(r.id).run();
  try {
    const item = await kkRandomDeco(env, ic.maxCost);
    if (!item) {
      await undo();
      await kvSet(env, `inv:hold:${gid}`, '1', 1800);
      await adminLog(env, cfg, null, '초대 보상 · 지급할 장식 없음', `${won(ic.maxCost)} 이하 장식이 없어요. 보상 최대 금액을 올려주세요`);
      return { given: 0, reason: 'empty' };
    }
    const prof = await env.DB.prepare('SELECT name, avatar FROM profiles WHERE user_id = ?').bind(uid).first().catch(() => null);
    const user = await rest(env, 'GET', `/users/${uid}`).catch(() => ({ id: uid, username: prof?.name || '' }));
    await env.DB.prepare('UPDATE invite_rewards SET item = ? WHERE id = ?').bind(item.name, r.id).run();
    await kkGift(env, gid, user, { item, title: '초대 보상', idem: `inv-${gid}-${uid}-${seq}`, logChannel: ic.log, rewardId: r.id });
    return { given: 1, item };
  } catch (err) {
    await undo();
    await kvSet(env, `inv:hold:${gid}`, '1', err instanceof KKError && err.status === 402 ? 1800 : 300);
    if (err instanceof KKError && err.status === 402) {
      await adminLog(env, cfg, null, '초대 보상 · 공급처 잔액 부족', `<@${uid}> 보상 지급 대기 중\n-# 킹콩 API 잔액을 충전하면 자동으로 지급돼요`);
    }
    return { given: 0, reason: 'error', error: err.message };
  }
}

/* ───────────── 공개 패널 ───────────── */
function panel(env, ic, cfg) {
  const r = cfg && rankActive(cfg) ? rankCfg(cfg) : null;
  if (r) { // 초대 랭킹 진행 중: 기존 이벤트 대신 랭킹 안내
    return container('blue',
      gallery(img(env, 'invite')),
      text(head('people', '초대랭킹을 확인해보세요!', `${ts(r.end, 'f')} 마감 · 1 · 2 · 3등 발표`, 2)),
      sep(),
      text(`> ${e('send')} 내 초대 링크로 친구를 데려오면 순위가 올라가요\n> ${e('clock')} 마감 ${ts(r.end, 'R')}`),
      row(btn('inv:code', '내 초대 링크', 'send', { style: 1 }), btn('inv:rank', '초대 랭킹 보기', 'people')),
    );
  }
  if (!ic.on) { // N명 보상 이벤트 꺼짐
    return container('blue',
      gallery(img(env, 'invite')),
      text(head('people', '초대 이벤트', '지금은 진행 중인 초대 이벤트가 없어요', 2)),
      text('-# 새 이벤트가 열리면 이 패널에서 알려드릴게요'),
      row(btn('inv:me', '내 초대 현황', 'user')),
    );
  }
  return container('blue',
    gallery(img(env, 'invite')),
    text(head('gift', '초대 이벤트', `친구 ${ic.goal}명을 초대할 때마다 랜덤 장식 1개`, 2)),
    sep(),
    text([
      `> ${e('check')} 내 초대 링크로 들어온 친구만 인정돼요`,
      `> ${e('clock')} 들어온 뒤 **${ic.holdHours}시간** 지나야 인정돼요${ic.needVerify ? ' · 인증 완료 필수' : ''}`,
      `> ${e('cross')} 나간 친구 · 재입장 · 생성 ${ic.minAgeDays}일 미만 계정${ic.blockNoAvatar ? ' · 기본 프로필 계정' : ''}은 제외`,
      `> ${e('gift')} ${ic.goal}명마다 자동으로 **DM 선물 링크** 지급`,
    ].join('\n')),
    sep(),
    row(btn('inv:code', '내 초대 링크', 'send', { style: 1 }), btn('inv:me', '내 초대 현황', 'user')),
  );
}

async function myLink(c) {
  const cfg = await getConfig(c.env, c.gid);
  const ic = invCfg(cfg);
  if (!ic.on && !rankActive(cfg)) return reply(fail('지금은 초대 이벤트 기간이 아니에요'));
  let code = (await c.env.DB.prepare('SELECT code FROM invite_codes WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1').bind(c.gid, c.uid).first())?.code;
  if (code) {
    const alive = await rest(c.env, 'GET', `/invites/${code}`).then(() => true).catch((err) => err.status !== 404);
    if (!alive) { await c.env.DB.prepare('DELETE FROM invite_codes WHERE code = ?').bind(code).run(); code = null; }
  }
  if (!code) {
    try {
      const inv = await rest(c.env, 'POST', `/channels/${ic.channel || c.i.channel_id}/invites`, { max_age: 0, max_uses: 0, unique: true }, { reason: `초대 이벤트 · ${c.uid}` });
      code = inv.code;
      await c.env.DB.prepare('INSERT INTO invite_codes (code, guild_id, user_id, uses, created_at) VALUES (?, ?, ?, ?, ?)').bind(code, c.gid, c.uid, inv.uses || 0, now()).run();
    } catch {
      return reply(fail('초대 링크를 만들 수 없어요. 봇에게 초대 링크 만들기 권한이 있는지 관리자에게 문의해주세요'));
    }
  }
  const st = await stats(c.env, c.gid, c.uid);
  return reply(container('blue',
    text(head('send', '내 초대 링크', '이 링크로 들어온 친구만 인정돼요')),
    text(`\`\`\`\nhttps://discord.gg/${code}\n\`\`\``),
    sep(),
    ic.on && !rankActive(cfg) ? text(rows([['인정된 초대', `${st.valid}명`], ['다음 보상까지', `${ic.goal - (st.valid % ic.goal)}명`]])) : null,
    rankActive(cfg) ? row(btn('ir:me', '내 순위', 'user'), btn('inv:rank', '초대 랭킹 보기', 'people')) : row(btn('inv:me', '내 초대 현황', 'user')),
  ));
}

async function myStatus(c, note, asUpdate) {
  const cfg = await getConfig(c.env, c.gid);
  const ic = invCfg(cfg);
  const reward = ic.on && !rankActive(cfg); // 랭킹 중이거나 꺼져 있으면 N명 보상 안내를 빼요
  const st = await stats(c.env, c.gid, c.uid);
  const due = reward ? dueOf(st, ic.goal) : 0;
  const cur = st.valid - st.given * ic.goal;
  const prog = Math.max(0, Math.min(ic.goal, cur));
  const { results: recent } = await c.env.DB.prepare('SELECT member_id, status, reason, joined_at FROM invite_joins WHERE guild_id = ? AND inviter_id = ? ORDER BY joined_at DESC LIMIT 6').bind(c.gid, c.uid).all();
  const { results: gifts } = await c.env.DB.prepare('SELECT item, status, created_at FROM invite_rewards WHERE guild_id = ? AND user_id = ? ORDER BY seq DESC LIMIT 3').bind(c.gid, c.uid).all();
  const icon = { valid: e('check'), pending: e('clock'), left: e('cross'), invalid: e('cross') };
  const label = (j) => (j.status === 'valid' ? '인정' : j.status === 'pending' ? '확인 중' : REASON[j.reason] || '제외');
  const view = container('blue',
    section(head('user', '내 초대 현황', esc(c.user.global_name || c.user.username)), thumb(avatarUrl(c.user))),
    sep(),
    reward ? text(`**다음 보상까지** ${prog}/${ic.goal}\n${bar(prog, ic.goal)}`) : null,
    text(rows([
      ['인정', `${st.valid}명`], ['확인 중', `${st.pending}명`], ['제외', `${st.left + st.invalid}명`], st.given ? ['받은 보상', `${st.given}개`] : null,
    ])),
    recent.length ? text('**최근 초대**\n' + recent.map((j) => `-# ${icon[j.status] || ''} <@${j.member_id}> · ${label(j)} · ${ts(j.joined_at, 'R')}`).join('\n')) : text('-# 아직 초대한 친구가 없어요'),
    gifts.length ? text('**받은 장식**\n' + gifts.map((g) => `-# ${e('gift')} ${esc(g.item || '준비 중')} · ${g.status === 'delivered' ? 'DM 전송' : '준비 중'} · ${ts(g.created_at, 'R')}`).join('\n')) : null,
    note ? text(`-# ${note}`) : null,
    sep(),
    row(
      due > 0 ? btn('inv:claim', `보상 받기 (${due}개)`, 'gift', { style: 3 }) : null,
      btn('inv:code', '내 초대 링크', 'send'),
      btn('inv:me', '새로고침', 'clock'),
    ),
  );
  return asUpdate ? update(view) : reply(view);
}

/* ───────────── 관리자: /초대이벤트 ───────────── */
async function settingsView(c, asUpdate, note) {
  const cfg = await getConfig(c.env, c.gid);
  const ic = invCfg(cfg);
  const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n, SUM(status = 'valid') AS v FROM invite_joins WHERE guild_id = ?`).bind(c.gid).first();
  const given = (await c.env.DB.prepare('SELECT COUNT(*) AS n FROM invite_rewards WHERE guild_id = ?').bind(c.gid).first()).n;
  const view = container('sky',
    text(head('gift', '초대 이벤트 설정', ic.on ? '진행 중' : '꺼져 있어요')),
    sep(),
    text(rows([
      ['보상', `인정 ${ic.goal}명마다 랜덤 장식 1개 (공급가 ${won(ic.maxCost)} 이하)`],
      ['인정 조건', `입장 후 ${ic.holdHours}시간 · 계정 생성 ${ic.minAgeDays}일 이상`],
      ['인증 필수', ic.needVerify ? (cfg.verify.role ? `켜짐 · <@&${cfg.verify.role}>` : '켜짐 · **인증 역할 미설정**') : '꺼짐'],
      ['기본 프로필 제외', ic.blockNoAvatar ? '켜짐' : '꺼짐'],
      ['초대 로그', ic.log ? `<#${ic.log}>` : '미설정'],
      ['현황', `초대 ${total?.n || 0}명 · 인정 ${total?.v || 0}명 · 지급 ${given}개`],
    ])),
    !c.env.KK_API_KEY ? text('-# 선택장식 API 키가 없어 보상을 지급할 수 없어요') : null,
    note ? text(`-# ${note}`) : null,
    row(channelSelect('invs:log', '초대 로그 채널', ic.log)),
    row(
      btn('invs:toggle', ic.on ? '이벤트 끄기' : '이벤트 켜기', ic.on ? 'cross' : 'check', { style: ic.on ? 4 : 3 }),
      btn('invs:edit', '조건 변경', 'edit'),
      btn('invs:verify', ic.needVerify ? '인증 필수 끄기' : '인증 필수 켜기', 'shield'),
      btn('invs:avatar', ic.blockNoAvatar ? '기본 프로필 허용' : '기본 프로필 제외', 'user'),
    ),
    row(btn('invs:send', '이 채널에 패널 전송', 'send', { style: 1 })),
  );
  return asUpdate ? update(view) : reply(view);
}

const int = (v) => parseInt(String(v ?? '').replace(/[,\s원]/g, ''), 10);

export const cmdInvite = (c) => settingsView(c, false);

export async function handleInvite(c) {
  const [ns, act] = c.args;
  const { env, gid } = c;
  if (ns === 'invs') {
    if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
    const set = async (fn, title, body) => {
      const cfg = await setConfig(env, gid, (cf) => { cf.invite = { ...invCfg(cf), ...fn(invCfg(cf)) }; });
      await adminLog(env, cfg, c.uid, title, body);
    };
    if (act === 'log') { await set(() => ({ log: c.values?.[0] || null }), '초대 로그 채널 변경', c.values?.[0] ? `<#${c.values[0]}>` : '해제'); return settingsView(c, true); }
    if (act === 'toggle') { const ic = invCfg(await getConfig(env, gid)); await set(() => ({ on: !ic.on }), `초대 이벤트 ${ic.on ? '종료' : '시작'}`); return settingsView(c, true); }
    if (act === 'verify') { await set((ic) => ({ needVerify: !ic.needVerify }), '초대 이벤트 · 인증 필수 변경'); return settingsView(c, true); }
    if (act === 'avatar') { await set((ic) => ({ blockNoAvatar: !ic.blockNoAvatar }), '초대 이벤트 · 기본 프로필 제외 변경'); return settingsView(c, true); }
    if (act === 'edit') {
      const ic = invCfg(await getConfig(env, gid));
      return modal('invs:m', '초대 이벤트 조건',
        input('goal', '보상 기준 인원 (명)', { value: ic.goal, max: 3 }),
        input('cost', '장식 최대 공급가 (원)', { value: ic.maxCost, max: 7, description: '이 금액 이하 장식 중 랜덤으로 지급해요' }),
        input('age', '최소 계정 나이 (일) · 부계정 · 토큰 방지', { value: ic.minAgeDays, max: 4 }),
        input('hold', '인정까지 체류 시간 (시간)', { value: ic.holdHours, max: 4 }));
    }
    if (act === 'm') {
      const goal = int(c.fields.goal), cost = int(c.fields.cost), age = int(c.fields.age), hold = int(c.fields.hold);
      if (!(goal >= 1 && goal <= 100) || !(cost >= 100) || !(age >= 0 && age <= 3650) || !(hold >= 0 && hold <= 720)) {
        return update(fail('인원 1~100명 · 금액 100원 이상 · 계정 나이 0~3650일 · 체류 0~720시간으로 입력해주세요'));
      }
      await set(() => ({ goal, maxCost: cost, minAgeDays: age, holdHours: hold }), '초대 이벤트 조건 변경', `${goal}명 · ${won(cost)} 이하 · 계정 ${age}일 · 체류 ${hold}시간`);
      return settingsView(c, true);
    }
    if (act === 'send') {
      const cfg = await setConfig(env, gid, (cf) => { cf.invite = { ...invCfg(cf), channel: c.i.channel_id }; });
      await send(env, c.i.channel_id, msg(panel(env, invCfg(cfg), cfg)));
      return settingsView(c, true, '패널을 전송했어요 · 초대 링크는 이 채널로 연결돼요');
    }
  }
  if (ns === 'inv') {
    if (act === 'code') return myLink(c);
    if (act === 'rank') return reply(await rankPanel(env, gid));
    if (act === 'me') return myStatus(c, null, !!c.i.message?.flags && (c.i.message.flags & 64) === 64);
    if (act === 'claim') {
      return c.defer(async () => {
        const r = await grantRewards(env, gid, c.uid);
        const note = r.given ? `${r.item.name} 지급을 시작했어요 · 곧 DM으로 도착해요` : r.reason === 'hold' || r.reason === 'error' ? '지금은 지급할 수 없어요. 잠시 후 자동으로 지급돼요' : '받을 수 있는 보상이 없어요';
        const v = await myStatus(c, note, true);
        return v.data;
      });
    }
  }
  return null;
}

// 이미 올려 둔 초대 이벤트 패널 고치기 (랭킹 시작 · 마감 때) — 봇이 올린 패널을 찾아서 바꿔요
// 한 번만: N명(5명) 초대 보상 이벤트 끄기 (2026-12-07 요청 · 관리자가 /초대이벤트에서 다시 켤 수 있어요)
export async function invRewardOffOnce(env, gid) {
  const key = 'mig:inv5off:20261207';
  if (!gid || await env.DB.prepare('SELECT 1 AS x FROM kv WHERE k = ?').bind(key).first()) return false;
  const cfg = await setConfig(env, gid, (cf) => { cf.invite = { ...(cf.invite || {}), on: false }; });
  await env.DB.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, ?)').bind(key, '1', 4102444800).run();
  await adminLog(env, cfg, null, '초대 이벤트 (N명 보상) 끔', '초대 랭킹 기록은 그대로예요 · /초대이벤트 에서 다시 켤 수 있어요').catch(() => {});
  await refreshInvitePanels(env, gid).catch(() => {});
  return true;
}

export async function refreshInvitePanels(env, gid) {
  const cfg = await getConfig(env, gid);
  const ic = invCfg(cfg);
  if (!ic.channel) return 0;
  const list = await rest(env, 'GET', `/channels/${ic.channel}/messages?limit=50`).catch(() => []);
  let n = 0;
  for (const m of list || []) {
    const j = JSON.stringify(m.components || []);
    if (m.author?.id !== env.DISCORD_APPLICATION_ID || !(j.includes('"inv:me"') || j.includes('"inv:rank"'))) continue;
    await rest(env, 'PATCH', `/channels/${ic.channel}/messages/${m.id}`, msg(panel(env, ic, cfg))).then(() => n++).catch(() => {});
  }
  return n;
}
