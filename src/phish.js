// 피싱 링크 자동 삭제 — 가짜 디스코드 · 니트로 · 스팀 사이트 링크를 지우고 올린 사람 채팅을 잠시 막아요
// 게이트웨이 MESSAGE_CREATE (Message Content Intent 필요) → /서버보안 에서 켜고 끔
import { text, sep, container, msg, ts, now, esc, e, rows } from './ui.js';
import { getConfig } from './store.js';
import { rest, send, sendDM } from './discord.js';

// 진짜 사이트 (하위 도메인 포함)
const ALLOW = ['discord.com', 'discord.gg', 'discord.gift', 'discordapp.com', 'discordapp.net', 'discord.media', 'discord.new', 'discord.co', 'discord.dev',
  'discordstatus.com', 'discordmerch.com', 'discord.store', 'dis.gd', 'top.gg', 'disboard.org', 'discord.bots.gg', 'discordbotlist.com', 'discords.com', 'discadia.com', 'discordservers.com', 'discord.me', 'steampowered.com', 'steamcommunity.com', 'steamstatic.com', 'steamcdn-a.akamaihd.net'];
const BRANDS = ['discord', 'discordapp', 'discordgift', 'discordnitro', 'steamcommunity', 'steampowered'];

const URL_RE = /\bhttps?:\/\/[^\s<>()"']+/gi;
// 주소 형태가 아닌 맨 도메인도 (dlscord-gift.com/abc)
const BARE_RE = /\b((?:[a-z0-9-]+\.)+(?:com|net|org|gift|gg|ru|xyz|top|site|online|click|link|shop|store|io|co|me|info|pw|cc|tk|ml|ga|cf|fun|live|life|app|lol|icu|cyou|sbs|rest|bond|kr))(?:\/[^\s]*)?/gi;

const leet = (s) => s.replace(/0/g, 'o').replace(/[1!|]/g, 'l').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/-/g, '');
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 3) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const allowed = (host, extra) => [...ALLOW, ...extra].some((a) => host === a || host.endsWith(`.${a}`));

export function hostsIn(content) {
  const out = new Set();
  for (const m of String(content || '').matchAll(URL_RE)) { try { out.add(new URL(m[0]).hostname.toLowerCase().replace(/^www\./, '')); } catch { /* noop */ } }
  for (const m of String(content || '').toLowerCase().matchAll(BARE_RE)) out.add(m[1].replace(/^www\./, ''));
  return [...out];
}

// 왜 피싱으로 보는지 (아니면 null)
export function phishReason(host, { allow = [], block = [] } = {}) {
  if (allowed(host, allow)) return null;
  if (block.some((b) => host === b || host.endsWith(`.${b}`))) return '차단 목록';
  const parts = host.split('.');
  const name = parts.slice(0, -1).join('.'); // 맨 끝(com 등) 뺀 부분
  const sld = leet((parts.length >= 3 && ['co', 'com', 'net', 'org', 'ac'].includes(parts.at(-2)) ? parts.at(-3) : parts.at(-2)) || ''); // 등록 도메인 이름 (dlscord-gift.com → dlscordgift · discordapp.co.uk → discordapp)
  // 특수문자 도메인(xn--)은 영문 부분으로 비교 (xn--dscord-c5a → dscord)
  const plain = name.split('.').map((l) => (l.startsWith('xn--') ? l.slice(4).replace(/-[a-z0-9]+$/, '') : l)).join('.');
  const flat = leet(plain.replace(/\./g, ''));
  const bait = /nitro|gift|free|promo|claim|drop|login|verify|auth|event|giveaway|reward|airdrop|bonus|account|security/;
  if (/discordgift|discordnitro|nitrodiscord|giftdiscord|steamgift/.test(flat)) return '니트로 · 선물 사칭';
  for (const b of BRANDS) {
    if (sld === b) return `${b} 사칭 (가짜 주소)`; // discord.ru, discord.xyz …
    if (flat.includes(b) && bait.test(flat)) return `${b} 사칭`;
    for (const label of plain.split('.').map(leet)) {
      if (BRANDS.some((x) => label.includes(x))) continue; // discordjs · discordia 같은 진짜 커뮤니티 이름은 통과 (미끼 단어가 있으면 위에서 걸러요)
      if (label.length >= 5 && lev(label, b) <= (b.length > 10 ? 3 : 2)) return `${b} 사칭 (비슷한 철자)`;
      const core = label.replace(bait, '');
      if (core !== label && core.length >= 5 && core !== b && lev(core, b) <= 2) return `${b} 사칭 (비슷한 철자)`;
    }
  }
  if (/(free|get|claim|gift)?-?nitro|nitro-?(gift|free|drop)|discord-?gift|giftnitro|steam-?gift/.test(name)) return '니트로 · 선물 사칭';
  if (host.startsWith('xn--') || host.includes('.xn--')) return /disc|nitro|steam/.test(host) ? '특수문자 도메인 사칭' : null;
  return null;
}

export async function onMessage(env, d) {
  if (!d.guild_id || !d.content || d.author?.id === env.DISCORD_APPLICATION_ID || d.webhook_id) return;
  const hosts = hostsIn(d.content);
  if (!hosts.length) return;
  const cfg = await getConfig(env, d.guild_id);
  const gc = cfg.guard || {};
  const ph = gc.phish || {};
  if (!ph.on) return;
  const own = (env.PUBLIC_URL || '').replace(/^https?:\/\//, '').split('/')[0];
  const opts = { allow: [own, ...(ph.allow || [])].filter(Boolean), block: ph.block || [] };
  const hit = hosts.map((h) => [h, phishReason(h, opts)]).find(([, r]) => r);
  if (!hit) return;
  const uid = d.author?.id;
  const owner = (await rest(env, 'GET', `/guilds/${d.guild_id}`).catch(() => null))?.owner_id;
  if (uid === owner || (gc.trusted || []).includes(uid)) return;

  let deleted = false, muted = false;
  try { await rest(env, 'DELETE', `/channels/${d.channel_id}/messages/${d.id}`, undefined, { reason: '서버 보안: 피싱 링크' }); deleted = true; } catch (err) { console.log('phish delete', err.status); }
  const hours = Number.isFinite(ph.timeoutHours) ? ph.timeoutHours : 24;
  if (hours > 0 && !d.author?.bot) {
    const until = new Date(Date.now() + hours * 3600000).toISOString();
    try { await rest(env, 'PATCH', `/guilds/${d.guild_id}/members/${uid}`, { communication_disabled_until: until }, { reason: '서버 보안: 피싱 링크' }); muted = true; } catch (err) { console.log('phish timeout', err.status); }
  }
  const masked = hit[0].replace(/\./g, '[.]'); // 로그에서 눌러도 안 열리게
  const ch = gc.log || cfg.logs?.admin;
  if (ch) {
    await send(env, ch, msg(container('red',
      text(`### ${e('shield')} 피싱 링크를 지웠어요\n-# 서버 보안 · ${ts(now())}`),
      sep(),
      text(rows([['보낸 사람', `<@${uid}> (${uid})`], ['채널', `<#${d.channel_id}>`], ['링크', `\`${masked.replace(/`/g, "'")}\``], ['이유', hit[1]],
        ['조치', [deleted ? '메시지 삭제' : '삭제 실패', hours > 0 ? (muted ? `채팅 ${hours}시간 금지` : '채팅 금지 실패') : null].filter(Boolean).join(' · ')]])),
      text('-# 해킹된 계정일 수 있어요 · 실수라면 타임아웃을 풀어주세요'),
    ), { parse: [] })).catch(() => {});
  }
  if (muted || deleted) {
    await sendDM(env, uid, msg(container('red',
      text(`### ${e('shield')} 위험한 링크라서 메시지를 지웠어요`),
      text(`보내신 링크가 가짜 디스코드 · 니트로 사이트로 보여요.${muted ? ` ${hours}시간 동안 채팅이 막혀요.` : ''}\n직접 보낸 게 아니라면 **계정이 해킹됐을 수 있어요** — 디스코드 비밀번호를 바꾸고 2단계 인증을 켜주세요.`),
    ))).catch(() => {});
  }
  return { deleted, muted, host: hit[0], reason: hit[1] };
}
