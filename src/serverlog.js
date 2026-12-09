// 서버 로그 — 메시지 수정 · 삭제, 초대, 입장 · 퇴장, 역할 · 채널 · 닉네임 · 차단 · 음성 … 전부 관리자 로그 채널로
// 누가 했는지는 감사 로그(GUILD_AUDIT_LOG_ENTRY_CREATE)로, 지운 · 고친 메시지의 원래 내용은 받은 메시지를 7일 보관해서 보여줘요
import { text, sep, section, thumb, container, row, btn, select, channelSelect, reply, update, msg, fail, now, ts, esc, head, rows } from './ui.js';
import { getConfig, setConfig, adminLog } from './store.js';
import { send, avatarUrl } from './discord.js';

export const CATS = {
  msg: '메시지 수정 · 삭제', invite: '초대 링크', member: '입장 · 퇴장', role: '역할 · 권한', channel: '채널',
  mod: '차단 · 추방 · 타임아웃', nick: '닉네임 · 프로필', voice: '음성 채널', server: '서버 설정 · 이모지 · 웹후크 · 봇',
};
const DEF = { on: true, channel: null, cats: Object.keys(CATS) }; // 기본으로 켜져 있어요 (관리자 로그 채널로)
export const slogCfg = (cfg) => ({ ...DEF, ...(cfg.serverLog || {}) });
const KEEP_DAYS = 7;

// 메시지마다 설정을 다시 읽지 않게 30초 캐시
const cache = new Map();
async function conf(env, gid) {
  const hit = cache.get(gid);
  if (hit && Date.now() - hit.at < 30_000) return hit.v;
  const cfg = await getConfig(env, gid);
  const sc = slogCfg(cfg);
  const v = { ...sc, target: sc.channel || cfg.logs?.admin || null, skip: new Set([sc.channel, cfg.logs?.admin, cfg.guard?.log, ...Object.values(cfg.logs || {})].filter(Boolean)) };
  cache.set(gid, { v, at: Date.now() });
  return v;
}
export const clearLogCache = () => cache.clear();
const wants = (c, cat) => c.on && c.target && c.cats.includes(cat);
const out = (env, c, view) => send(env, c.target, msg(view, { parse: [] })).catch((err) => console.log('server log', err.status || err.message));
const clip = (s, n = 900) => { const t = String(s || ''); return t.length > n ? `${t.slice(0, n)}…` : t; };
const quote = (s) => (s ? clip(esc(s)).split('\n').map((l) => `> ${l}`).join('\n') : '> -# (내용 없음)');
const jump = (d) => `https://discord.com/channels/${d.guild_id}/${d.channel_id}/${d.id}`;

/* ───────────── 메시지 ───────────── */
export async function onMessageCreate(env, d) {
  if (!d.guild_id || d.author?.bot || d.webhook_id) return;
  const c = await conf(env, d.guild_id);
  if (!wants(c, 'msg')) return;
  const files = (d.attachments || []).map((a) => a.filename).slice(0, 5).join(', ');
  await env.DB.prepare('INSERT OR REPLACE INTO msg_cache (id, guild_id, channel_id, author_id, author_name, content, files, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(d.id, d.guild_id, d.channel_id, d.author.id, d.author.global_name || d.author.username || '', String(d.content || '').slice(0, 4000), files, now()).run();
}

export async function onMessageUpdate(env, d) {
  if (!d.guild_id || d.content === undefined || d.author?.bot || d.webhook_id) return;
  const c = await conf(env, d.guild_id);
  if (!wants(c, 'msg') || c.skip.has(d.channel_id)) return;
  const old = await env.DB.prepare('SELECT * FROM msg_cache WHERE id = ?').bind(d.id).first();
  if (old && old.content === d.content) return; // 링크 미리보기만 바뀐 경우
  await env.DB.prepare('UPDATE msg_cache SET content = ? WHERE id = ?').bind(String(d.content || '').slice(0, 4000), d.id).run();
  const uid = d.author?.id || old?.author_id;
  await out(env, c, container('butter',
    text(`### ✏️ 메시지 수정\n<@${uid}> · <#${d.channel_id}> · [메시지로 가기](${jump(d)})`),
    sep(),
    text(`**수정 전**\n${old ? quote(old.content) : '> -# 봇이 켜지기 전에 쓴 메시지라 원래 내용을 몰라요'}`),
    text(`**수정 후**\n${quote(d.content)}`),
    text(`-# 사용자 ${uid} · 메시지 ${d.id} · ${ts(now())}`),
  ));
}

export async function onMessageDelete(env, d) {
  if (!d.guild_id) return;
  const c = await conf(env, d.guild_id);
  if (!wants(c, 'msg') || c.skip.has(d.channel_id)) return;
  const old = await env.DB.prepare('SELECT * FROM msg_cache WHERE id = ?').bind(d.id).first();
  if (!old) return; // 봇 메시지 · 오래된 메시지는 내용을 몰라서 생략
  await env.DB.prepare('DELETE FROM msg_cache WHERE id = ?').bind(d.id).run();
  await out(env, c, container('red',
    text(`### 🗑️ 메시지 삭제\n<@${old.author_id}> · <#${d.channel_id}>`),
    sep(),
    text(quote(old.content)),
    old.files ? text(`-# 첨부: ${esc(old.files)}`) : null,
    text(`-# 사용자 ${old.author_id} · 메시지 ${d.id} · 작성 ${ts(old.created_at, 'R')} · 삭제 ${ts(now())}`),
  ));
}

export async function onMessageDeleteBulk(env, d) {
  if (!d.guild_id) return;
  const c = await conf(env, d.guild_id);
  if (!wants(c, 'msg') || c.skip.has(d.channel_id)) return;
  const ids = (d.ids || []).slice(0, 100);
  const { results } = ids.length ? await env.DB.prepare(`SELECT * FROM msg_cache WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at`).bind(...ids).all() : { results: [] };
  await out(env, c, container('red',
    text(`### 🗑️ 메시지 ${d.ids?.length || 0}개 한꺼번에 삭제\n<#${d.channel_id}>`),
    results.length ? text(clip(results.map((m) => `**${esc(m.author_name || m.author_id)}**: ${esc(String(m.content || '').replace(/\n/g, ' ').slice(0, 120))}`).join('\n'), 3500)) : text('-# 내용을 아는 메시지가 없어요'),
    text(`-# ${ts(now())}`),
  ));
}

/* ───────────── 입장 · 퇴장 · 음성 ───────────── */
export async function onJoin(env, d) {
  const c = await conf(env, d.guild_id);
  if (!wants(c, 'member') || !d.user) return;
  const created = Number((BigInt(d.user.id) >> 22n) + 1420070400000n) / 1000;
  const young = now() - created < 7 * 86400;
  await out(env, c, container(young ? 'butter' : 'mint',
    section(`### 📥 입장\n<@${d.user.id}> ${esc(d.user.global_name || d.user.username || '')}${d.user.bot ? ' · 봇' : ''}`, thumb(avatarUrl(d.user))),
    text(rows([['계정 생성', `${ts(created, 'R')}${young ? ' · ⚠️ 새 계정' : ''}`], ['ID', d.user.id]])),
  ));
}
export async function onLeave(env, d) {
  const c = await conf(env, d.guild_id);
  if (!wants(c, 'member') || !d.user) return;
  await out(env, c, container('sky',
    section(`### 📤 퇴장\n<@${d.user.id}> ${esc(d.user.global_name || d.user.username || '')}`, thumb(avatarUrl(d.user))),
    text(`-# ID ${d.user.id} · ${ts(now())}`),
  ));
}
export async function onVoice(env, d, prev) {
  if (!d.guild_id || prev === d.channel_id) return;
  const c = await conf(env, d.guild_id);
  if (!wants(c, 'voice')) return;
  const u = `<@${d.user_id}>`;
  const line = !prev ? `🔊 ${u} 님이 <#${d.channel_id}> 에 들어왔어요` : !d.channel_id ? `🔇 ${u} 님이 <#${prev}> 에서 나갔어요` : `🔀 ${u} 님이 <#${prev}> → <#${d.channel_id}> 로 옮겼어요`;
  await out(env, c, container('lav', text(`${line}\n-# ${ts(now())}`)));
}

/* ───────────── 감사 로그 (누가 무엇을) ───────────── */
const A = {
  1: ['server', '서버 설정 변경'], 10: ['channel', '채널 생성'], 11: ['channel', '채널 수정'], 12: ['channel', '채널 삭제'],
  13: ['channel', '채널 권한 추가'], 14: ['channel', '채널 권한 변경'], 15: ['channel', '채널 권한 삭제'],
  20: ['mod', '추방'], 21: ['mod', '멤버 정리'], 22: ['mod', '차단'], 23: ['mod', '차단 해제'],
  24: ['nick', '멤버 정보 변경'], 25: ['role', '멤버 역할 변경'], 26: ['voice', '음성 채널 이동 (관리자)'], 27: ['voice', '음성 연결 끊기 (관리자)'], 28: ['server', '봇 추가'],
  30: ['role', '역할 생성'], 31: ['role', '역할 수정'], 32: ['role', '역할 삭제'],
  40: ['invite', '초대 링크 생성'], 41: ['invite', '초대 링크 수정'], 42: ['invite', '초대 링크 삭제'],
  50: ['server', '웹후크 생성'], 51: ['server', '웹후크 수정'], 52: ['server', '웹후크 삭제'],
  60: ['server', '이모지 추가'], 61: ['server', '이모지 수정'], 62: ['server', '이모지 삭제'],
  72: ['msg', '다른 사람 메시지 삭제 (관리자)'], 73: ['msg', '메시지 대량 삭제 (관리자)'], 74: ['msg', '메시지 고정'], 75: ['msg', '메시지 고정 해제'],
  90: ['server', '스티커 추가'], 91: ['server', '스티커 수정'], 92: ['server', '스티커 삭제'],
  100: ['server', '이벤트 생성'], 101: ['server', '이벤트 수정'], 102: ['server', '이벤트 삭제'],
  110: ['channel', '스레드 생성'], 111: ['channel', '스레드 수정'], 112: ['channel', '스레드 삭제'],
  140: ['mod', '자동 검열 규칙 생성'], 141: ['mod', '자동 검열 규칙 수정'], 142: ['mod', '자동 검열 규칙 삭제'], 143: ['mod', '자동 검열 차단'],
};
const KEY = {
  name: '이름', nick: '닉네임', topic: '주제', permissions: '권한', color: '색', hoist: '따로 표시', mentionable: '멘션 허용', code: '코드',
  max_uses: '최대 사용', max_age: '유효 시간', channel_id: '채널', communication_disabled_until: '타임아웃', mute: '마이크 끔', deaf: '스피커 끔',
  rate_limit_per_user: '슬로우 모드', nsfw: '연령 제한', bitrate: '음질', user_limit: '인원 제한', position: '위치', parent_id: '카테고리',
  $add: '역할 추가', $remove: '역할 제거', allow: '허용', deny: '거부', avatar_hash: '프로필 사진', icon_hash: '아이콘', temporary: '임시',
};
function val(k, v) {
  if (v === undefined || v === null || v === '') return '없음';
  if (k === '$add' || k === '$remove') return (v || []).map((r) => `<@&${r.id}>`).join(' ');
  if (k === 'channel_id' || k === 'parent_id') return `<#${v}>`;
  if (k === 'communication_disabled_until') return ts(Date.parse(v) / 1000, 'R');
  if (k === 'max_age') return Number(v) ? `${Math.round(v / 3600)}시간` : '무제한';
  if (typeof v === 'boolean') return v ? '켜짐' : '꺼짐';
  if (typeof v === 'object') return clip(JSON.stringify(v), 120);
  return clip(esc(String(v)), 150);
}
function target(t, d) {
  if (!d.target_id) return '';
  if ([20, 21, 22, 23, 24, 25, 26, 27, 28].includes(t)) return `<@${d.target_id}>`;
  if (t >= 30 && t <= 32) return t === 32 ? `역할 ${d.target_id}` : `<@&${d.target_id}>`;
  if ((t >= 10 && t <= 15) || (t >= 110 && t <= 112)) return t === 12 || t === 112 ? `채널 ${d.target_id}` : `<#${d.target_id}>`;
  if (t === 72 || t === 73) return `<@${d.target_id}> 의 메시지`;
  return d.target_id;
}

export async function onAudit(env, d) {
  if (!d.guild_id || d.user_id === env.DISCORD_APPLICATION_ID) return; // 봇이 한 일은 생략
  const def = A[d.action_type];
  if (!def) return;
  const c = await conf(env, d.guild_id);
  if (!wants(c, def[0])) return;
  const ch = (d.changes || []).filter((x) => KEY[x.key] || x.key === '$add' || x.key === '$remove').slice(0, 8);
  const lines = ch.map((x) => `> ${KEY[x.key] || x.key}: ${x.old_value !== undefined && !x.key.startsWith('$') ? `${val(x.key, x.old_value)} → ` : ''}${val(x.key, x.new_value)}`);
  const extra = d.options || {};
  if (d.action_type === 72 || d.action_type === 73) lines.push(`> 개수: ${extra.count || '?'}${extra.channel_id ? ` · <#${extra.channel_id}>` : ''}`);
  if (d.action_type === 40 || d.action_type === 42) { // 초대 링크: changes 에 코드 · 채널 · 사용 횟수
    const code = ch.find((x) => x.key === 'code');
    if (code && !lines.some((l) => l.includes('discord.gg'))) lines.unshift(`> 링크: discord.gg/${code.new_value ?? code.old_value}`);
  }
  const color = /삭제|차단|추방|끊기/.test(def[1]) ? 'red' : /생성|추가/.test(def[1]) ? 'mint' : 'sky';
  await out(env, c, container(color,
    text(`### ${def[1]}\n${d.user_id ? `<@${d.user_id}>` : '알 수 없음'}${target(d.action_type, d) ? ` → ${target(d.action_type, d)}` : ''}`),
    lines.length ? text(lines.join('\n')) : null,
    d.reason ? text(`-# 사유: ${esc(clip(d.reason, 200))}`) : null,
    text(`-# ${CATS[def[0]]} · ${ts(now())}`),
  ));
}

export async function pruneMsgCache(env) {
  await env.DB.prepare('DELETE FROM msg_cache WHERE created_at < ?').bind(now() - KEEP_DAYS * 86400).run();
}

/* ───────────── /로그설정 ───────────── */
async function view(c, asUpdate, note) {
  const sc = slogCfg(await getConfig(c.env, c.gid));
  const cfg = await getConfig(c.env, c.gid);
  const v = container('sky',
    text(head('log', '서버 로그', sc.on ? '기록 중' : '꺼져 있어요')),
    sep(),
    text(rows([
      ['보낼 채널', sc.channel ? `<#${sc.channel}>` : cfg.logs?.admin ? `관리자 로그 <#${cfg.logs.admin}>` : '**미설정** — 관리자 로그 채널이나 아래에서 골라주세요'],
      ['기록할 것', sc.cats.map((k) => CATS[k]).join(' · ') || '없음'],
    ])),
    text(`-# 지운 · 고친 메시지의 원래 내용은 봇이 받은 메시지를 ${KEEP_DAYS}일 동안 보관해서 보여줘요 (봇 메시지 · 로그 채널은 제외)\n-# 디스코드 개발자 포털 → Bot → Message Content Intent 가 켜져 있어야 메시지 내용이 기록돼요`),
    note ? text(`-# ${note}`) : null,
    row(select('slog:cats', '기록할 로그 고르기', Object.entries(CATS).map(([k, l]) => ({ label: l, value: k, default: sc.cats.includes(k) })), { min: 0, max: Object.keys(CATS).length })),
    row(channelSelect('slog:ch', '로그 보낼 채널 (비우면 관리자 로그 채널)', sc.channel)),
    row(btn('slog:toggle', sc.on ? '로그 끄기' : '로그 켜기', sc.on ? 'cross' : 'check', { style: sc.on ? 4 : 3 })),
  );
  return asUpdate ? update(v) : reply(v);
}
export const cmdServerLog = (c) => view(c, false);
export async function handleServerLog(c) {
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  const [, act] = c.args;
  const set = async (patch, title) => {
    const cfg = await setConfig(c.env, c.gid, (cf) => { cf.serverLog = { ...slogCfg(cf), ...patch }; });
    clearLogCache();
    await adminLog(c.env, cfg, c.uid, title).catch(() => {});
  };
  if (act === 'toggle') { const sc = slogCfg(await getConfig(c.env, c.gid)); await set({ on: !sc.on }, `서버 로그 ${sc.on ? '끔' : '켬'}`); return view(c, true); }
  if (act === 'cats') { await set({ cats: (c.values || []).filter((k) => CATS[k]) }, '서버 로그 종류 변경'); return view(c, true); }
  if (act === 'ch') { await set({ channel: c.values?.[0] || null }, '서버 로그 채널 변경'); return view(c, true); }
  return null;
}
