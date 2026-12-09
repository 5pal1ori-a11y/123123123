// /채팅이벤트 기한:2027/1/1 21:00 — 지금부터 기한까지 채팅·음성 활동으로 XP 랭킹 · 기한이 되면 1·2·3등 발표
// 메시지마다 +50 XP (단타·도배 제외), 음성 채널 5분당 +60 XP · /채팅이벤트 로 순위를 봐요
import { text, sep, container, row, btn, reply, msg, fail, ok, ts, now, esc, head, rows } from './ui.js';
import { getConfig, setConfig, adminLog } from './store.js';
import { send, sendDM } from './discord.js';
import { parseDeadline } from './invrank.js';

export const chatCfg = (cfg) => cfg.chatEvent || null;
export const chatActive = (cfg) => cfg.chatEvent?.status === 'running';
const MEDAL = ['🥇', '🥈', '🥉'];

// XP 규칙
const MSG_XP = 50;          // 메시지 1개당
const VOICE_XP = 60;        // 음성 5분당
const VOICE_BLOCK = 300;    // 5분(초)
const MSG_COOLDOWN = 60;    // 도배 방지: 같은 사람은 60초에 한 번만 인정
const MIN_CHARS = 3;        // 단타 방지: 공백 뺀 길이가 이보다 짧으면 제외
const fmtXp = (n) => `${Number(n || 0).toLocaleString('ko-KR')} XP`;
// 레벨: Lv.L 까지 필요한 누적 XP = 50 × L × (L+1)  (Lv1 100 · Lv2 300 · Lv3 600 · Lv5 1,500 · Lv10 5,500)
export const needXp = (L) => 50 * L * (L + 1);
export const levelOf = (xp) => { let L = 0; while (needXp(L + 1) <= (xp || 0)) L++; return L; };
const lvBar = (xp) => { const L = levelOf(xp), a = needXp(L), b = needXp(L + 1), p = Math.max(0, Math.min(1, (xp - a) / (b - a))); const n = Math.round(p * 10); return `${'▰'.repeat(n)}${'▱'.repeat(10 - n)} ${Math.round(p * 100)}%`; };
// 아주 짧은 해시 (도배: 직전과 똑같은 말 반복 방지)
const hashOf = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); };

// ───────────── 메시지 XP (게이트웨이 MESSAGE_CREATE) ─────────────
export async function onMessage(env, d) {
  if (!d?.guild_id || d.author?.bot || d.webhook_id) return;
  const cfg = await getConfig(env, d.guild_id);
  const ev = chatCfg(cfg);
  const t = now();
  if (ev?.status !== 'running' || t < ev.start || t > ev.end) return;
  const content = String(d.content || '').trim();
  const bare = content.replace(/\s+/g, '');
  if (bare.length < MIN_CHARS) return;             // 단타
  if (/^(.)\1*$/u.test(bare)) return;              // 같은 글자만 반복 (ㅋㅋㅋ · ㅇㅇ · 11111)
  const uid = d.author.id, h = hashOf(content);
  const row = await env.DB.prepare('SELECT xp, last_at, last_hash FROM chat_xp WHERE guild_id = ? AND user_id = ?').bind(d.guild_id, uid).first();
  if (row && t - row.last_at < MSG_COOLDOWN) return;   // 도배 (쿨다운)
  if (row && row.last_hash === h) return;              // 도배 (직전과 같은 말)
  await env.DB.prepare(`INSERT INTO chat_xp (guild_id, user_id, xp, msgs, voice_sec, last_at, last_hash, created_at)
    VALUES (?, ?, ?, 1, 0, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET xp = xp + ?, msgs = msgs + 1, last_at = ?, last_hash = ?`)
    .bind(d.guild_id, uid, MSG_XP, t, h, t, MSG_XP, t, h).run();
  const before = row?.xp || 0, after = before + MSG_XP;
  if (levelOf(after) > levelOf(before) && d.channel_id) {
    await send(env, d.channel_id, msg(container('mint', text(`### 🎉 레벨 업!\n<@${uid}>님이 **Lv.${levelOf(after)}**이 되었어요 (${fmtXp(after)})`)), { parse: [] })).catch(() => {});
  }
}

// ───────────── 음성 XP (게이트웨이 VOICE_STATE_UPDATE) ─────────────
// 입장 → 시작 시각 기록 / 퇴장·이동 → 쌓인 5분 블록만큼 지급
export async function onVoice(env, d, prevChannel) {
  if (!d?.guild_id || !d.user_id) return;
  const cfg = await getConfig(env, d.guild_id);
  if (!chatActive(cfg)) return;
  const joined = !!d.channel_id, was = !!prevChannel;
  if (joined && !was) {
    await env.DB.prepare('INSERT OR REPLACE INTO chat_voice (guild_id, user_id, start_at) VALUES (?, ?, ?)').bind(d.guild_id, d.user_id, now()).run();
  } else if (!joined && was) {
    await settleVoice(env, d.guild_id, d.user_id, true);
  }
  // 이동(joined && was)은 같은 세션으로 이어가요
}

// 쌓인 시간 → 5분 블록마다 60XP · final 이면 세션 삭제
async function settleVoice(env, gid, uid, final = false) {
  const s = await env.DB.prepare('SELECT start_at FROM chat_voice WHERE guild_id = ? AND user_id = ?').bind(gid, uid).first();
  if (!s) return 0;
  const sec = now() - s.start_at;
  const blocks = Math.floor(sec / VOICE_BLOCK);
  if (blocks > 0) {
    const t = now();
    await env.DB.prepare(`INSERT INTO chat_xp (guild_id, user_id, xp, msgs, voice_sec, last_at, created_at)
      VALUES (?, ?, ?, 0, ?, 0, ?)
      ON CONFLICT(guild_id, user_id) DO UPDATE SET xp = xp + ?, voice_sec = voice_sec + ?`)
      .bind(gid, uid, blocks * VOICE_XP, blocks * VOICE_BLOCK, t, blocks * VOICE_XP, blocks * VOICE_BLOCK).run();
  }
  if (final) await env.DB.prepare('DELETE FROM chat_voice WHERE guild_id = ? AND user_id = ?').bind(gid, uid).run();
  else if (blocks > 0) await env.DB.prepare('UPDATE chat_voice SET start_at = start_at + ? WHERE guild_id = ? AND user_id = ?').bind(blocks * VOICE_BLOCK, gid, uid).run();
  return blocks * VOICE_XP;
}

// 크론(1분): 음성에 계속 머무는 사람도 5분마다 쌓이게 · 끝난 서버 세션은 정리
export async function cronChatVoice(env) {
  const { results } = await env.DB.prepare('SELECT DISTINCT guild_id FROM chat_voice').all();
  for (const { guild_id: gid } of results) {
    const running = chatActive(await getConfig(env, gid));
    const open = await env.DB.prepare('SELECT user_id FROM chat_voice WHERE guild_id = ?').bind(gid).all();
    for (const { user_id: uid } of open.results) {
      if (running) await settleVoice(env, gid, uid, false).catch(() => {});
      else await env.DB.prepare('DELETE FROM chat_voice WHERE guild_id = ? AND user_id = ?').bind(gid, uid).run().catch(() => {});
    }
  }
}

// ───────────── 랭킹 ─────────────
export async function standings(env, gid, limit = 10) {
  const { results } = await env.DB.prepare('SELECT user_id AS uid, xp, msgs, voice_sec FROM chat_xp WHERE guild_id = ? AND xp > 0 ORDER BY xp DESC, created_at ASC LIMIT ?').bind(gid, limit).all();
  return results;
}

export async function chatEventPanel(env, gid) {
  const r = chatCfg(await getConfig(env, gid));
  if (!r) return container('sky', text(head('chat', '채팅 이벤트', '진행 중인 이벤트가 없어요', 2)));
  const done = r.status === 'done';
  const list = done ? (r.final || []) : await standings(env, gid, 10);
  const line = (x, i) => `${MEDAL[i] || `**${i + 1}.**`} <@${x.uid}> **Lv.${levelOf(x.xp)}** (${fmtXp(x.xp)})`;
  return container(done ? 'butter' : 'blue',
    text(head('chat', done ? '채팅 이벤트 결과' : '채팅 이벤트', done ? `${ts(r.end, 'f')} 마감` : `${ts(r.end, 'f')} 마감 · ${ts(r.end, 'R')}`, 2)),
    sep(),
    done && list.length ? text(`### 🏆 수상자\n${list.slice(0, 3).map(line).join('\n')}`) : null,
    text(list.length ? (done ? list.slice(3, 10) : list).map((x, i) => line(x, done ? i + 3 : i)).join('\n') || '-# ' : '-# 아직 활동한 사람이 없어요. 채팅을 남기거나 음성 채널에 들어와보세요!'),
    sep(),
    text(`-# 메시지 +${MSG_XP} XP · 음성 5분당 +${VOICE_XP} XP · 단타 · 도배는 빼요${done ? '' : ' · 5분마다 갱신'}`),
    done ? null : row(btn('ce:me', '내 순위', 'user')),
  );
}

// ───────────── /채팅이벤트 ─────────────
export async function cmdChatEvent(c) {
  const { env, gid } = c;
  const raw = c.i.data.options?.find((o) => o.name === '기한')?.value;
  if (!raw) { // 기한 없이 쓰면: 패널을 올려 랭킹을 보여줘요
    if (!chatCfg(await getConfig(env, gid))) return reply(fail('진행 중인 채팅 이벤트가 없어요. `/채팅이벤트 기한:2027/1/1 21:00` 으로 시작해주세요'));
    const { postPanel } = await import('./live.js');
    return postPanel(c, 'cevent');
  }
  if (!c.admin) return reply(fail('이벤트 시작은 관리자만 할 수 있어요'));
  const end = parseDeadline(raw);
  if (!end) return reply(fail('기한은 2027/1/1 또는 2027/1/1 21:00 처럼 적어주세요 (한국 시간)'));
  if (end <= now() + 60) return reply(fail('기한은 지금보다 뒤여야 해요'));
  // 새 이벤트: 이전 기록 초기화
  await env.DB.prepare('DELETE FROM chat_xp WHERE guild_id = ?').bind(gid).run();
  await env.DB.prepare('DELETE FROM chat_voice WHERE guild_id = ?').bind(gid).run();
  await setConfig(env, gid, (cf) => { cf.chatEvent = { status: 'running', start: now(), end, by: c.uid }; });
  const cfg = await getConfig(env, gid);
  await adminLog(env, cfg, c.uid, '채팅 이벤트 시작', `${ts(end, 'f')} 마감 · 메시지 +${MSG_XP} XP · 음성 5분당 +${VOICE_XP} XP`).catch(() => {});
  const { postPanel } = await import('./live.js');
  return postPanel(c, 'cevent');
}

export async function myChatRank(c) {
  const r = chatCfg(await getConfig(c.env, c.gid));
  if (!r) return reply(fail('진행 중인 채팅 이벤트가 없어요'));
  const all = await standings(c.env, c.gid, 1000);
  const i = all.findIndex((x) => x.uid === c.uid);
  const me = all[i];
  const voiceMin = me ? Math.floor(me.voice_sec / 60) : 0;
  return reply(container('blue',
    text(head('user', '내 채팅 순위', `${ts(r.end, 'R')} 마감`)),
    text(rows([
      ['순위', me ? `${i + 1}등 / ${all.length}명` : '아직 없어요'],
      ['레벨', me ? `Lv.${levelOf(me.xp)}` : 'Lv.0'],
      ['XP', me ? fmtXp(me.xp) : '0 XP'],
      ['다음 레벨까지', me ? `${fmtXp(needXp(levelOf(me.xp) + 1) - me.xp)} 남았어요\n${lvBar(me.xp)}` : `${fmtXp(needXp(1))} 남았어요`],
      ['메시지', me ? `${me.msgs.toLocaleString('ko-KR')}개` : '0개'],
      ['음성', `${voiceMin.toLocaleString('ko-KR')}분`],
      i > 0 ? ['바로 위와 차이', `${fmtXp(all[i - 1].xp - me.xp)} 더 모으면 ${i}등`] : null,
    ])),
    text('-# 메시지는 60초에 한 번만 인정돼요 · 단타 · 도배는 빠져요'),
  ));
}

export async function handleChatEvent(c) {
  if (c.args[1] === 'me') return myChatRank(c);
  return reply(fail('알 수 없는 요청이에요'));
}

// ───────────── 크론: 기한이 되면 1·2·3등 발표 ─────────────
export async function cronChatEvent(env) {
  const { results } = await env.DB.prepare('SELECT guild_id, data FROM guild_config').all();
  for (const { guild_id: gid, data } of results) {
    const r = JSON.parse(data || '{}').chatEvent;
    if (r?.status !== 'running' || now() < r.end) continue;
    // 음성에 남아 있던 시간 마지막으로 정산
    const open = await env.DB.prepare('SELECT user_id FROM chat_voice WHERE guild_id = ?').bind(gid).all();
    for (const { user_id: uid } of open.results) await settleVoice(env, gid, uid, true).catch(() => {});
    const final = await standings(env, gid, 10);
    const cfg = await setConfig(env, gid, (cf) => { if (cf.chatEvent?.status === 'running') cf.chatEvent = { ...cf.chatEvent, status: 'done', final, doneAt: now() }; });
    const top = final.slice(0, 3);
    const announce = msg(container('butter',
      text(head('chat', '채팅 이벤트 결과 발표', `${ts(r.end, 'f')} 마감`, 2)),
      sep(),
      text(top.length ? top.map((x, i) => `${MEDAL[i]} **${i + 1}등** <@${x.uid}> Lv.${levelOf(x.xp)} (${fmtXp(x.xp)})`).join('\n') : '-# 이번 이벤트에는 활동한 사람이 없어요'),
      text('-# 수상하신 분께는 관리자가 따로 연락드려요 · 참여해주셔서 감사해요'),
    ), { users: top.map((x) => x.uid) });
    const { refreshPanels } = await import('./live.js');
    for (const p of cfg.live?.cevent || []) await send(env, p.channel, announce).catch(() => {});
    for (const [i, x] of top.entries()) {
      await sendDM(env, x.uid, msg(container('butter', text(`### ${MEDAL[i]} 채팅 이벤트 ${i + 1}등을 축하해요!\n${fmtXp(x.xp)} · 관리자가 곧 보상을 안내해드릴게요`)))).catch(() => {});
    }
    await adminLog(env, cfg, null, '🏆 채팅 이벤트 마감', top.length ? top.map((x, i) => `${i + 1}등 <@${x.uid}> · ${fmtXp(x.xp)}`).join('\n') : '참여자 없음').catch(() => {});
    await refreshPanels(env, gid, 'cevent', cfg).catch(() => {});
  }
}
