import {
  e, img, loadEmojis, setBase, baseUrl, text, sep, gallery, section, thumb, container, row, btn, channelSelect, roleSelect,
  input, modal, reply, update, msg, fail, ts, now, esc, head, rows,
} from './ui.js';
import { getConfig, setConfig, kvGet, kvSet, kvDel, adminLog } from './store.js';
import { rest, send, avatarUrl, snowflakeTime } from './discord.js';
import { withDB } from './db.js';

/* ───────────── 입장 환영 ───────────── */
export function welcomeView(env, user, guildName, count, w, pic = false) {
  const links = [
    w.verify ? ['인증하기', `<#${w.verify}>`] : null,
    w.terms ? ['이용약관', `<#${w.terms}>`] : null,
  ].filter(Boolean);
  return container('peach',
    section(`## ${e('hello')} 환영해요!\n<@${user.id}>님, **${esc(guildName)}**에 오신 걸 진심으로 환영해요`, thumb(avatarUrl(user, 512))),
    gallery(pic ? 'attachment://welcome.png' : img(env, 'welcome')),
    links.length ? [sep(), text(rows(links))] : null,
    sep(),
    text(`-# ${count ? `${count}번째로 오신 멤버예요` : '새로 오신 멤버예요'} (${ts(now())})`),
  );
}

// 환영 이미지 (aplus-deco-img Worker): 실제 디스코드 장식 그림(킹콩 카탈로그) + 들어온 사람 프로필 사진
const pngAvatar = (u) => (u?.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=256` : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u?.id || 0) >> 22n) % 6n)}.png`);
const stillPng = (url) => { try { const x = new URL(url); if (/discordapp\.(com|net)$/.test(x.hostname)) { x.searchParams.set('passthrough', 'false'); x.searchParams.set('size', '240'); x.pathname = x.pathname.replace(/\.(webp|gif)$/, '.png'); } return x.toString(); } catch { return null; } };
export async function welcomeDecos(env) {
  if (!env.KK_API_KEY) return [];
  const { decoCatalog } = await import('./kk.js');
  const list = (await decoCatalog(env).catch(() => [])).filter((i) => i.pv?.kind === 'deco' && i.pv.still).map((i) => stillPng(i.pv.still)).filter(Boolean);
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list.slice(0, 11);
}
export async function welcomeImage(env, user, count, style = 'side') {
  if (!env.IMG) return null;
  try {
    const decos = await welcomeDecos(env);
    const day = new Date((now() + 9 * 3600) * 1000).toISOString().slice(0, 10).replace(/-/g, '.');
    const r = await env.IMG.fetch('https://img/welcome', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      style, name: user.global_name || user.username || '새 멤버', count: count || 0, date: day, avatar: pngAvatar(user), deco: decos[0] || null, bg: decos.slice(1) }) });
    if (!r.ok) throw new Error(`img ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  } catch (err) { console.log('welcome img', err.message); return null; }
}

export async function onMemberAdd(env, d) {
  if (d.user?.bot) return;
  env = withDB(env);
  await loadEmojis(env);
  if (!baseUrl(env)) setBase(await kvGet(env, 'base'));
  const cfg = await getConfig(env, d.guild_id);
  const w = cfg.welcome;
  if (!w.channel) return;
  const guild = await rest(env, 'GET', `/guilds/${d.guild_id}?with_counts=true`).catch(() => null);
  const pic = await welcomeImage(env, d.user, guild?.approximate_member_count, w.style || 'side');
  await send(env, w.channel, msg(welcomeView(env, d.user, guild?.name || '서버', guild?.approximate_member_count, w, !!pic), { users: [d.user.id] }), pic ? [{ name: 'welcome.png', data: pic, type: 'image/png' }] : undefined)
    .catch((err) => console.log('welcome fail', err.message));
}

export async function cmdWelcome(c) {
  const opt = Object.fromEntries((c.i.data.options || []).map((o) => [o.name, o.value]));
  const cfg = await setConfig(c.env, c.gid, (cf) => {
    cf.welcome = { channel: opt['채널'], verify: opt['인증채널'] || null, terms: opt['이용약관'] || null, style: opt['모양'] || cf.welcome?.style || 'side' };
  });
  await adminLog(c.env, cfg, c.uid, '환영채널 설정', `<#${opt['채널']}>`);
  const guild = await rest(c.env, 'GET', `/guilds/${c.gid}?with_counts=true`).catch(() => null);
  // 미리보기: 이미지를 그리는 데 몇 초 걸려서 먼저 답하고, 이미지 미리보기는 이어서 보내요
  c.ctx.waitUntil((async () => {
    const pic = await welcomeImage(c.env, c.user, guild?.approximate_member_count, cfg.welcome.style);
    await rest(c.env, 'POST', `/webhooks/${c.env.DISCORD_APPLICATION_ID}/${c.i.token}`, { ...msg(welcomeView(c.env, c.user, guild?.name || '서버', guild?.approximate_member_count, cfg.welcome, !!pic)), flags: 64 | 32768 },
      { files: pic ? [{ name: 'welcome.png', data: pic, type: 'image/png' }] : undefined, auth: false });
  })().catch((err) => console.log('welcome preview', err.message)));
  return reply(container('mint', text(`### ${e('check')} 환영채널을 설정했어요\n-# <#${opt['채널']}> · ${{ center: '가운데형', side: '옆글자형', card: '카드형' }[cfg.welcome.style] || '옆글자형'} · 미리보기를 바로 보내드릴게요`)));
}

/* ───────────── 인증 ───────────── */
async function verifySettings(c, asUpdate) {
  const v = (await getConfig(c.env, c.gid)).verify;
  const view = container('mint',
    gallery(img(c.env, 'verify')),
    text(`### ${e('shield')} 인증 설정\n-# 역할과 로그채널을 고르고 전송하기를 눌러주세요`),
    sep(),
    text(rows([['인증 역할', v.role ? `<@&${v.role}>` : '미설정'], ['인증 로그', v.log ? `<#${v.log}>` : '미설정']])),
    row(roleSelect('vfs:role', '인증하면 받을 역할', v.role)),
    row(channelSelect('vfs:log', '인증 로그채널', v.log)),
    row(btn('vfs:send', '전송하기', 'send')),
  );
  return asUpdate ? update(view) : reply(view);
}

function verifyPanel(env, role) {
  return container('mint',
    gallery(img(env, 'verify')),
    text(`## ${e('shield')} 버튼을 눌러 인증을 완료해주세요!\n-# A+ DECO는 고객님의 개인정보를 수집하지 않아요.`),
    sep(),
    text(`> 인증하면 <@&${role}> 역할이 지급돼요`),
    row(btn('vf:start', '인증하기', 'shield')),
  );
}

const hasRole = (c, role) => c.member?.roles?.includes(role);

async function verifyStart(c) {
  const v = (await getConfig(c.env, c.gid)).verify;
  if (!v.role) return reply(fail('인증 역할이 설정되지 않았어요'));
  if (hasRole(c, v.role)) return reply(container('mint', text(`### ${e('check')} 이미 인증됐어요`)));
  const code = String(1000 + (crypto.getRandomValues(new Uint16Array(1))[0] % 9000));
  await kvSet(c.env, `vf:${c.gid}:${c.uid}`, code, 180);
  return reply(container('mint',
    text(`### ${e('lock')} 인증 코드\n-# 3분 안에 아래 코드를 입력해주세요`),
    sep(),
    text(`# \` ${code.split('').join(' ')} \``),
    row(btn('vf:enter', '코드 입력', 'edit')),
  ));
}

async function verifySubmit(c) {
  const { env, gid, uid } = c;
  const v = (await getConfig(env, gid)).verify;
  const code = await kvGet(env, `vf:${gid}:${uid}`);
  if (!code) return update(fail('코드가 만료됐어요. 인증하기를 다시 눌러주세요'));
  if (String(c.fields.code).replace(/\s/g, '') !== code) return update(fail('코드가 일치하지 않아요', '인증 실패'));
  await kvDel(env, `vf:${gid}:${uid}`);
  try {
    await rest(env, 'PUT', `/guilds/${gid}/members/${uid}/roles/${v.role}`, undefined, { reason: 'A+ DECO 인증' });
  } catch {
    return update(fail('역할을 줄 수 없어요. 봇 역할이 인증 역할보다 위에 있는지 확인해주세요'));
  }
  if (v.log) {
    await send(env, v.log, msg(container('mint',
      section(`### ${e('shield')} 인증 완료\n<@${uid}> · ${esc(c.user.username)}`, thumb(avatarUrl(c.user))),
      text(`-# 인증 로그 · 계정 생성 ${ts(snowflakeTime(uid), 'R')} · ${ts(now())}`),
    ))).catch(() => {});
  }
  return update(container('mint', text(`### ${e('check')} 인증 완료\n-# <@&${v.role}> 역할이 지급됐어요`)));
}

/* ───────────── 라우터 ───────────── */
export async function handleCommunity(c) {
  const [ns, act] = c.args;
  if (ns === 'vfs') {
    if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
    if (act === 'role' || act === 'log') {
      const cfg = await setConfig(c.env, c.gid, (cf) => { cf.verify[act] = c.values?.[0] || null; });
      await adminLog(c.env, cfg, c.uid, '인증 설정 변경', act === 'role' ? '인증 역할' : '인증 로그채널');
      return verifySettings(c, true);
    }
    if (act === 'send') {
      const v = (await getConfig(c.env, c.gid)).verify;
      if (!v.role) return update(fail('인증 역할을 먼저 선택해주세요'));
      await send(c.env, c.i.channel_id, msg(verifyPanel(c.env, v.role)));
      return update(container('mint', text(`### ${e('check')} 인증 패널을 전송했어요`), row(btn('vfs:home', '설정으로', 'back'))));
    }
    if (act === 'home') return verifySettings(c, true);
  }
  if (ns === 'vf') {
    if (act === 'start') return verifyStart(c);
    if (act === 'enter') return modal('vf:m', '인증 코드 입력', input('code', '인증 코드', { max: 8, placeholder: '숫자 4자리' }));
    if (act === 'm') return verifySubmit(c);
  }
  return null;
}

export const cmdVerifySettings = (c) => verifySettings(c, false);
