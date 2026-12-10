// 파트너: /파트너신청 → 조건 확인(우리 서버 인원 - 100명 이상 · 온라인 10% 이상) → 신청 로그에서 승인/거절
// 동종업계(장식 · 니트로 · 부스트 판매 등) 서버는 신청 단계에서 막아요
// 승인되면 관리자가 /파트너설정에서 이모지 · 서버명 · 웹훅 등록 → 우리 서버에 상단배너와 같은 채널 생성
// 매일 오후 9시(KST)에 관리자가 정한 홍보 글을 모든 파트너 웹훅으로 전송 (웹훅 이름 · 프로필 변경)
import {
  text, sep, section, thumb, gallery, container, row, btn, linkBtn, select, channelSelect, input, modal, reply, update, msg, fail, now, esc, head, rows, ts,
} from './ui.js';
import { getConfig, setConfig, adminLog, kvGet, kvSet } from './store.js';
import { isBlacklisted } from './perks.js';
import { rest, send, sendDM, avatarUrl } from './discord.js';
import { bannerCfg, createBannerChannel, cleanName, validEmoji } from './banner.js';
import { refreshPanels } from './live.js';

const PDEF = {
  on: false, log: null, gap: 100, online: 10, channelName: '장식 2100원',
  hookName: 'A+ DECO', hookAvatar: '', content: '', image: '',
  // 동종업계로 보는 단어 (서버 이름 · 서버 소개 · 신청 글)
  block: ['장식', '데코', 'deco', '니트로', 'nitro', '부스트', 'boost', '자판기', '벤딩', 'vending', '프로필효과', '이름표', '선물링크', '디코샵', '디코상점'],
  stats: true, // 홍보 글 맨 아래 구매자 · 구매 · 후기 수
};
const sameIndustry = (pc, ...texts) => {
  const t = texts.filter(Boolean).join(' ').toLowerCase().replace(/\s+/g, '');
  return (pc.block || []).find((w) => w && t.includes(String(w).toLowerCase().replace(/\s+/g, ''))) || null;
};
export const partnerCfg = (cfg) => ({ ...PDEF, ...(cfg.partner || {}) });
const INVITE = /(?:discord(?:app)?\.(?:gg|com\/invite)\/)?([a-zA-Z0-9-]{2,32})\/?\s*$/;
const HOOK = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/(\d{17,20})\/([\w-]{30,100})\/?$/;
export const parseHook = (s) => { const m = HOOK.exec(String(s || '').trim()); return m ? { id: m[1], token: m[2] } : null; };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

/* ───────────── 공개 패널 (/파트너신청 · 1시간마다 갱신) ───────────── */
export async function partnerPanel(env, gid) {
  const pc = partnerCfg(await getConfig(env, gid));
  const g = await rest(env, 'GET', `/guilds/${gid}?with_counts=true`).catch(() => null);
  const need = Math.max(0, (g?.approximate_member_count || 0) - pc.gap);
  return container(pc.on ? 'blue' : 'red',
    text(head('people', '파트너 신청', null, 2)),
    text(rows([['서버 인원', `${need.toLocaleString()}명 이상`], ['온라인률', `${pc.online}% 이상`]])),
    row(btn('pt:open', pc.on ? '파트너 신청하기' : '신청 마감', 'people', { style: pc.on ? 1 : 2, disabled: !pc.on })),
  );
}

/* ───────────── 신청 ───────────── */
export function cmdPartnerApply(c) {
  return modal('pt:m', '파트너 신청',
    input('invite', '내 서버 초대 링크', { max: 100, placeholder: 'discord.gg/abcd', description: '만료되지 않는 초대 링크를 넣어주세요' }),
    input('intro', '서버 소개 (선택)', { style: 2, max: 300, required: false, placeholder: '어떤 서버인지 짧게 알려주세요' }));
}

async function apply(c) {
  const { env, gid } = c;
  const cfg = await getConfig(env, gid);
  const pc = partnerCfg(cfg);
  if (!pc.on) return reply(fail('지금은 파트너 신청을 받지 않아요'));
  if (await isBlacklisted(env, gid, c.uid)) return reply(fail('이용이 제한된 계정이에요'));
  const mine = await env.DB.prepare("SELECT status FROM partners WHERE guild_id = ? AND user_id = ? AND status IN ('pending', 'approved', 'setting', 'active')").bind(gid, c.uid).first();
  if (mine) return reply(fail(mine.status === 'pending' ? '이미 신청한 내역이 검토 중이에요' : '이미 파트너로 등록돼 있어요'));
  const code = INVITE.exec(String(c.fields.invite || '').trim())?.[1];
  if (!code) return reply(fail('서버 초대 링크를 확인해주세요 (예: discord.gg/abcd)'));
  const inv = await rest(env, 'GET', `/invites/${code}?with_counts=true`).catch(() => null);
  if (!inv?.guild) return reply(fail('초대 링크를 열 수 없어요. 만료되지 않은 링크인지 확인해주세요'));
  if (inv.guild.id === gid) return reply(fail('이 서버의 초대 링크는 쓸 수 없어요'));
  const hit = sameIndustry(pc, inv.guild.name, inv.guild.description, c.fields.intro);
  if (hit) return reply(fail('장식 · 니트로 · 부스트 판매 같은 동종업계 서버는 파트너 신청을 받지 않아요', '파트너 신청 불가'));
  const dup = await env.DB.prepare("SELECT id FROM partners WHERE guild_id = ? AND guild_ref = ? AND status IN ('pending', 'approved', 'setting', 'active')").bind(gid, inv.guild.id).first();
  if (dup) return reply(fail('이미 신청됐거나 파트너인 서버예요'));
  const ours = (await rest(env, 'GET', `/guilds/${gid}?with_counts=true`).catch(() => null))?.approximate_member_count || 0;
  const members = inv.approximate_member_count || 0, online = inv.approximate_presence_count || 0;
  const need = Math.max(0, ours - pc.gap), rate = pct(online, members);
  const okMembers = members >= need, okOnline = rate >= pc.online;
  if (!okMembers || !okOnline) {
    return reply(container('red',
      text(head('cross', '파트너 신청 조건을 채우지 못했어요', esc(inv.guild.name))),
      sep(),
      text(rows([
        ['서버 인원', `${members.toLocaleString()}명 ${okMembers ? '✓' : `✗ (${need.toLocaleString()}명 이상)`}`],
        ['온라인률', `${rate}% ${okOnline ? '✓' : `✗ (${pc.online}% 이상)`}`],
      ])),
      text(`-# 조건: 우리 서버 인원(${ours.toLocaleString()}명) - ${pc.gap}명 이상 · 온라인 ${pc.online}% 이상`),
    ));
  }
  const icon = inv.guild.icon ? `https://cdn.discordapp.com/icons/${inv.guild.id}/${inv.guild.icon}.png?size=128` : avatarUrl(c.user);
  const intro = String(c.fields.intro || '').trim().slice(0, 300);
  const p = await env.DB.prepare(`INSERT INTO partners (guild_id, user_id, invite, guild_ref, guild_name, guild_icon, members, online, intro, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?) RETURNING id`).bind(gid, c.uid, code, inv.guild.id, inv.guild.name, icon, members, online, intro || null, now()).first();
  if (pc.log) {
    const m = await send(env, pc.log, msg(appView(await env.DB.prepare('SELECT * FROM partners WHERE id = ?').bind(p.id).first(), pc), { parse: [] })).catch(() => null);
    if (m) await env.DB.prepare('UPDATE partners SET log_channel = ?, log_message = ? WHERE id = ?').bind(m.channel_id, m.id, p.id).run();
  }
  return reply(container('mint',
    text(head('check', '파트너 신청을 보냈어요', esc(inv.guild.name))),
    text(rows([['서버 인원', `${members.toLocaleString()}명`], ['온라인률', `${rate}%`]])),
    text('-# 관리자가 승인하면 DM으로 다음 안내를 보내드려요'),
  ));
}

// 신청 로그 카드
function appView(p, pc, done) {
  const rate = pct(p.online, p.members);
  const state = done || (p.status === 'pending' ? null : { approved: '승인', setting: '승인', active: '승인 · 등록 완료', rejected: '거절', ended: '해제' }[p.status]);
  return container(p.status === 'rejected' || p.status === 'ended' ? 'red' : p.status === 'pending' ? 'blue' : 'mint',
    section(`${head('people', '파트너 신청', esc(p.guild_name))}\n<@${p.user_id}>`, thumb(p.guild_icon)),
    sep(),
    text(rows([
      ['서버 인원', `${(p.members || 0).toLocaleString()}명`], ['온라인', `${(p.online || 0).toLocaleString()}명 · ${rate}%`],
      ['초대 링크', `discord.gg/${esc(p.invite)}`],
    ])),
    p.intro ? text(`> ${esc(p.intro).replace(/\n/g, '\n> ')}`) : null,
    text(`-# 파트너 신청 로그 · #${p.id} · ${ts(p.created_at)}${state ? ` · **${state}**${p.reviewed_by ? ` <@${p.reviewed_by}>` : ''}` : ''}`),
    p.status === 'pending' ? row(btn(`pt:ap:${p.id}`, '승인', 'check', { style: 3 }), btn(`pt:rj:${p.id}`, '거절', 'cross', { style: 4 })) : null,
  );
}

/* ───────────── 승인 · 거절 ───────────── */
function setupView(gid, p, pc) {
  return container('mint',
    text(head('check', '파트너 신청이 승인됐어요', esc(p.guild_name))),
    sep(),
    text([
      `> **1.** 내 서버에 채널을 만들고 이름을 **\`${esc(pc.channelName)}\`** 으로 해주세요`,
      '> **2.** 그 채널 설정 → **연동** → **웹후크** → 새 웹후크 → **웹후크 URL 복사**',
      '> **3.** 복사한 웹후크 URL과 원하는 배너 이모지 · 서버명을 **문의 티켓으로 관리자에게** 보내주세요',
    ].join('\n')),
    text('-# 관리자가 등록하면 우리 서버에 내 서버 채널이 생기고, 매일 오후 9시에 그 웹후크로 홍보 글이 올라가요'),
  );
}

async function review(c, id, approve) {
  const { env, gid } = c;
  const to = approve ? 'approved' : 'rejected';
  const r = await env.DB.prepare("UPDATE partners SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND guild_id = ? AND status = 'pending'")
    .bind(to, c.uid, now(), id, gid).run();
  const p = await env.DB.prepare('SELECT * FROM partners WHERE id = ? AND guild_id = ?').bind(id, gid).first();
  if (!p) return reply(fail('신청을 찾을 수 없어요'));
  const pc = partnerCfg(await getConfig(env, gid));
  if (r.meta.changes !== 1) return update(appView(p, pc));
  if (approve) {
    await sendDM(env, p.user_id, msg(setupView(gid, p, pc))).catch(() => {});
  } else {
    await sendDM(env, p.user_id, msg(container('red',
      text(head('cross', '파트너 신청이 거절됐어요', esc(p.guild_name))),
      text('-# 자세한 내용은 문의 티켓으로 물어봐주세요'),
    ))).catch(() => {});
  }
  await adminLog(env, await getConfig(env, gid), c.uid, `파트너 신청 ${approve ? '승인' : '거절'}`, `${esc(p.guild_name)} · <@${p.user_id}>`).catch(() => {});
  return update(appView(p, pc));
}

/* ───────────── 등록 (DM) ───────────── */
function setupModal(gid, id) {
  return modal(`pts:regm:${id}`, '파트너 등록 (관리자)',
    input('emoji', '배너 이모지', { max: 8, placeholder: '예) 🍓', description: '채널 이름 맨 앞에 붙어요 · 기본 이모지 1개' }),
    input('name', '서버명', { max: 30, placeholder: '예) 딸기상점', description: '접두사 뒤에 붙어요 · 띄어쓰기는 - 로 바뀌어요' }),
    input('hook', '웹후크 URL', { max: 200, placeholder: 'https://discord.com/api/webhooks/...', description: '내 서버 홍보 채널의 웹후크 URL' }));
}

// 웹후크 이름 · 프로필 바꾸기
async function imageData(url) {
  if (!url) return undefined;
  try {
    const res = await fetch(url);
    if (!res.ok) return undefined;
    const type = res.headers.get('content-type') || 'image/png';
    if (!type.startsWith('image/')) return undefined;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) return undefined;
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return `data:${type.split(';')[0]};base64,${btoa(bin)}`;
  } catch { return undefined; }
}
async function hookAvatarUrl(env, gid, pc) {
  if (pc.hookAvatar) return pc.hookAvatar;
  const g = await rest(env, 'GET', `/guilds/${gid}`).catch(() => null);
  return g?.icon ? `https://cdn.discordapp.com/icons/${gid}/${g.icon}.png?size=256` : '';
}
export async function applyHookProfile(env, gid, pc, hook) {
  const avatar = await imageData(await hookAvatarUrl(env, gid, pc));
  return rest(env, 'PATCH', `/webhooks/${hook.id}/${hook.token}`, { name: pc.hookName.slice(0, 80), ...(avatar ? { avatar } : {}) }, { auth: false });
}

async function register(c, gid, id) {
  const { env } = c;
  if (!c.admin) return msg(fail('파트너 등록은 관리자만 할 수 있어요'));
  const f = c.fields;
  const emoji = String(f.emoji || '').trim().replace(/\s/g, '');
  const name = cleanName(f.name);
  const hook = parseHook(f.hook);
  if (!validEmoji(emoji)) return msg(fail('이모지는 기본 이모지 1개로 입력해주세요 (서버 이모지는 채널 이름에 쓸 수 없어요)'));
  if (!name) return msg(fail('서버명을 입력해주세요'));
  if (!hook) return msg(fail('웹후크 URL을 확인해주세요 (https://discord.com/api/webhooks/... 형식)'));
  const p = await env.DB.prepare('SELECT * FROM partners WHERE id = ? AND guild_id = ?').bind(id, gid).first();
  if (!p || p.status !== 'approved') return msg(fail('이미 등록했거나 승인되지 않은 신청이에요'));
  const wh = await rest(env, 'GET', `/webhooks/${hook.id}/${hook.token}`, undefined, { auth: false }).catch(() => null);
  if (!wh) return msg(fail('웹후크를 찾을 수 없어요. URL을 다시 복사해주세요'));
  if (wh.guild_id && wh.guild_id !== p.guild_ref) return msg(fail('신청한 서버의 웹후크가 아니에요. 신청한 서버에서 만든 웹후크를 넣어주세요'));
  const cfg = await getConfig(env, gid);
  const pc = partnerCfg(cfg), bc = bannerCfg(cfg);
  if (!bc.category) return msg(fail('관리자가 아직 배너 카테고리를 정하지 않았어요. 잠시 후 다시 눌러주세요'));
  const claim = await env.DB.prepare("UPDATE partners SET status = 'setting' WHERE id = ? AND status = 'approved'").bind(id).run();
  if (claim.meta.changes !== 1) return msg(fail('이미 등록 중이에요'));
  let ch;
  try {
    ch = await createBannerChannel(env, gid, bc, p.user_id, emoji, name, '파트너');
  } catch (err) {
    await env.DB.prepare("UPDATE partners SET status = 'approved' WHERE id = ?").bind(id).run();
    console.log('partner channel', err.message);
    return msg(fail('채널을 만들지 못했어요. 관리자에게 봇의 채널 관리 권한을 확인해달라고 해주세요'));
  }
  const hookUrl = `https://discord.com/api/webhooks/${hook.id}/${hook.token}`;
  await env.DB.prepare("UPDATE partners SET status = 'active', emoji = ?, name = ?, channel_id = ?, webhook = ?, hook_channel = ?, activated_at = ?, fails = 0 WHERE id = ?")
    .bind(emoji, name, ch.id, hookUrl, wh.channel_id || null, now(), id).run();
  const prof = await applyHookProfile(env, gid, pc, hook).then(() => true).catch(() => false);
  await send(env, ch.id, msg(container('blue',
    section(`${head('people', '파트너 서버', esc(`${emoji} ${name}`))}\n<@${p.user_id}> 님의 서버 채널이에요\ndiscord.gg/${esc(p.invite)}`, thumb(p.guild_icon)),
    text(rows([['기간', '파트너 유지 기간 동안'], ['권한', '메시지 · @everyone · 링크 · 외부 이모지']])),
  ), { users: [p.user_id] })).catch(() => {});
  await adminLog(env, cfg, c.uid, '파트너 등록 완료', `<#${ch.id}> · ${esc(p.guild_name)} · <@${p.user_id}>${prof ? '' : '\n-# 웹훅 이름 · 프로필 변경 실패'}`).catch(() => {});
  await sendDM(env, p.user_id, msg(container('mint', text(head('check', '파트너 등록이 끝났어요', esc(p.guild_name))), text(`우리 서버 채널: <#${ch.id}>\n-# 매일 오후 9시에 웹후크로 홍보 글이 올라가요 · 웹후크 채널 이름은 \`${esc(pc.channelName)}\` 으로 유지해주세요`)))).catch(() => {});
  if (p.log_channel && p.log_message) {
    await rest(env, 'PATCH', `/channels/${p.log_channel}/messages/${p.log_message}`, msg(appView({ ...p, status: 'active' }, pc), { parse: [] })).catch(() => {});
  }
  return (await settingsView(c, true, `${p.guild_name} 등록 완료 · <#${ch.id}>`)).data;
}

/* ───────────── 매일 오후 9시 홍보 전송 ───────────── */
// 보낼 때마다 새로 세는 숫자: 구매자 수 · 구매 건수 · 후기 수 (환불된 주문 · 무료 지급 제외)
export async function shopStats(env, gid) {
  const o = await env.DB.prepare(`SELECT COUNT(*) AS orders, COUNT(DISTINCT user_id) AS buyers FROM orders o
    WHERE o.guild_id = ? AND o.total > 0 AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.order_id = o.id)`).bind(gid).first();
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM reviews WHERE guild_id = ? AND hidden = 0').bind(gid).first();
  return { buyers: o?.buyers || 0, orders: o?.orders || 0, reviews: r?.n || 0 };
}
const statsLine = (st) => `🛒 구매자 **${st.buyers.toLocaleString('ko-KR')}명** · 📦 구매 **${st.orders.toLocaleString('ko-KR')}건** · ⭐ 후기 **${st.reviews.toLocaleString('ko-KR')}개**`;
// 임베드 안의 @everyone · @here 는 알림이 안 가요 → 컨테이너 밖 첫 줄로 빼서 실제로 핑
const PING = /@(everyone|here)\b/gi;
// discord.gg/xxx 처럼 https 없이 쓴 초대 링크 → https:// 붙여서 눌리게
const INV = /(^|[^/\w.])((?:discord\.gg|discord\.com\/invite)\/[\w-]+)/gi;
export const linkify = (s) => String(s || '').replace(INV, '$1https://$2');
// 컴포넌트 v2: [핑] + 파란 컨테이너 (이미지 · 본문 · 구분선 · 누적 숫자 · 서버 입장 버튼)
export function promoComponents(pc, st) {
  const raw = String(pc.content || '');
  const pings = [...new Set([...raw.matchAll(PING)].map((m) => `@${m[1].toLowerCase()}`))];
  const body = linkify(pings.length ? raw.replace(PING, '').replace(/[ \t]+\n/g, '\n').replace(/^\s*\n/, '').trim() : raw.trim());
  const inv = body.match(/https:\/\/(?:discord\.gg|discord\.com\/invite)\/[\w-]+/i)?.[0];
  const showStats = st && pc.stats !== false;
  return {
    pings,
    components: [
      pings.length ? text(pings.join(' ')) : null,
      container(0x2563EB,
        pc.image ? gallery(pc.image) : null,
        body ? text(body.slice(0, 3800)) : null,
        showStats ? sep() : null,
        showStats ? text(statsLine(st)) : null,
        inv ? row(linkBtn(inv, '서버 입장하기')) : null,
      ),
    ].filter(Boolean),
  };
}
export function promoPayload(pc, avatar, st) {
  const { pings, components } = promoComponents(pc, st);
  return {
    username: pc.hookName.slice(0, 80), ...(avatar ? { avatar_url: avatar } : {}),
    flags: 32768, components, allowed_mentions: { parse: pings.length ? ['everyone'] : [] },
  };
}

export async function postPromos(env, gid) {
  const cfg = await getConfig(env, gid);
  const pc = partnerCfg(cfg);
  if (!pc.content && !pc.image) return { sent: 0, failed: 0, skipped: true };
  const avatar = await hookAvatarUrl(env, gid, pc);
  const st = await shopStats(env, gid);
  const { results } = await env.DB.prepare("SELECT * FROM partners WHERE guild_id = ? AND status = 'active' AND webhook IS NOT NULL").bind(gid).all();
  let sent = 0, failed = 0;
  for (const p of results) {
    const h = parseHook(p.webhook);
    try {
      await rest(env, 'POST', `/webhooks/${h.id}/${h.token}?wait=true&with_components=true`, promoPayload(pc, avatar, st), { auth: false });
      await env.DB.prepare('UPDATE partners SET last_post_at = ?, fails = 0 WHERE id = ?').bind(now(), p.id).run();
      sent++;
    } catch (err) {
      failed++;
      const gone = err.status === 404 || err.status === 401;
      await env.DB.prepare('UPDATE partners SET fails = fails + 1 WHERE id = ?').bind(p.id).run();
      if (gone) {
        await env.DB.prepare("UPDATE partners SET status = 'broken' WHERE id = ?").bind(p.id).run();
        if (!isManual(p)) await sendDM(env, p.user_id, msg(container('red',
          text(head('cross', '파트너 웹후크가 사라졌어요', esc(p.guild_name))),
          text('-# 홍보 글을 보낼 수 없어요. 새 웹후크로 다시 등록하려면 관리자에게 문의해주세요'),
        ))).catch(() => {});
        await adminLog(env, cfg, null, '파트너 웹후크 끊김', isManual(p) ? `${esc(p.guild_name)} · 직접 추가한 웹후크` : `${esc(p.guild_name)} · <@${p.user_id}> · <#${p.channel_id}>`).catch(() => {});
      }
    }
  }
  return { sent, failed };
}

// 크론(1분마다): KST 21시에 하루 한 번
export async function cronPartners(env, date) {
  const k = new Date(date.getTime() + 9 * 3600 * 1000);
  if (k.getUTCHours() !== 21 || k.getUTCMinutes() > 10) return;
  const day = k.toISOString().slice(0, 10);
  const { results } = await env.DB.prepare("SELECT DISTINCT guild_id FROM partners WHERE status = 'active'").all();
  for (const { guild_id: gid } of results) {
    const key = `pt:posted:${gid}:${day}`;
    if (await kvGet(env, key)) continue;
    await kvSet(env, key, '1', 3 * 86400);
    const r = await postPromos(env, gid).catch((err) => ({ error: err.message }));
    if (!r.skipped) await adminLog(env, await getConfig(env, gid), null, '파트너 홍보 전송', r.error ? `오류: ${esc(r.error)}` : `성공 ${r.sent}곳 · 실패 ${r.failed}곳`).catch(() => {});
  }
}

// 관리자가 신청 · 승인 없이 웹후크 URL만 바로 추가 (채널 생성 없이 홍보 전송 대상만 등록)
// invite 가 비어 있으면 직접 추가한 웹후크예요 (DM · 채널 없음)
export const isManual = (p) => !p.invite;
async function addHook(c, gid) {
  const { env } = c;
  const hook = parseHook(c.fields.hook);
  const label = String(c.fields.name || '').trim().slice(0, 60);
  if (!hook) return (await settingsView(c, true, '⚠️ 웹후크 URL을 확인해주세요 (https://discord.com/api/webhooks/... 형식)')).data;
  const dup = await env.DB.prepare("SELECT id FROM partners WHERE guild_id = ? AND status IN ('active', 'broken', 'setting') AND webhook LIKE ?").bind(gid, `%/webhooks/${hook.id}/%`).first();
  if (dup) return (await settingsView(c, true, '⚠️ 이미 추가된 웹후크예요')).data;
  const wh = await rest(env, 'GET', `/webhooks/${hook.id}/${hook.token}`, undefined, { auth: false }).catch(() => null);
  if (!wh) return (await settingsView(c, true, '⚠️ 웹후크를 찾을 수 없어요. URL을 다시 복사해주세요')).data;
  const hookUrl = `https://discord.com/api/webhooks/${hook.id}/${hook.token}`;
  const name = label || `웹후크 ${String(wh.name || hook.id).slice(0, 40)}`;
  await env.DB.prepare(`INSERT INTO partners (guild_id, user_id, guild_ref, guild_name, status, name, webhook, hook_channel, reviewed_by, reviewed_at, activated_at, created_at)
    VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)`)
    .bind(gid, c.uid, wh.guild_id || null, name, name, hookUrl, wh.channel_id || null, c.uid, now(), now(), now()).run();
  const cfg = await getConfig(env, gid);
  const prof = await applyHookProfile(env, gid, partnerCfg(cfg), hook).then(() => true).catch(() => false);
  await adminLog(env, cfg, c.uid, '파트너 웹후크 직접 추가', `${esc(name)}${wh.guild_id ? ` · 서버 ${wh.guild_id}` : ''}${prof ? '' : '\n-# 웹훅 이름 · 프로필 변경 실패'}`).catch(() => {});
  return (await settingsView(c, true, `${name} 추가 완료 · 매일 오후 9시 홍보 전송 대상이에요`)).data;
}

/* ───────────── 관리자: /파트너설정 ───────────── */
async function settingsView(c, asUpdate, note) {
  const cfg = await getConfig(c.env, c.gid);
  const pc = partnerCfg(cfg), bc = bannerCfg(cfg);
  const { results: act } = await c.env.DB.prepare("SELECT * FROM partners WHERE guild_id = ? AND status IN ('active', 'broken') ORDER BY id DESC LIMIT 25").bind(c.gid).all();
  const wait = (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM partners WHERE guild_id = ? AND status = 'pending'").bind(c.gid).first()).n;
  const { results: ready } = await c.env.DB.prepare("SELECT * FROM partners WHERE guild_id = ? AND status = 'approved' ORDER BY id LIMIT 25").bind(c.gid).all();
  const view = container('sky',
    text(head('people', '파트너 설정', pc.on ? '신청 받는 중' : '신청 꺼짐')),
    sep(),
    text(rows([
      ['신청 조건', `우리 서버 인원 - ${pc.gap}명 이상 · 온라인 ${pc.online}% 이상`],
      ['신청 로그', pc.log ? `<#${pc.log}>` : '**미설정**'],
      ['파트너 채널', bc.category ? `<#${bc.category}> (상단배너와 같은 카테고리 · 권한)` : '**상단배너 카테고리 미설정** · `/상단배너`에서 정해주세요'],
      ['웹후크 채널명 안내', `\`${esc(pc.channelName)}\``],
      ['웹후크 프로필', `${esc(pc.hookName)}${pc.hookAvatar ? ' · 사진 설정됨' : ' · 서버 아이콘'}`],
      ['매일 오후 9시 홍보', pc.content || pc.image ? `${esc(pc.content.slice(0, 40))}${pc.content.length > 40 ? '…' : ''}${pc.image ? ' · 이미지' : ''}` : '**미설정**'],
      ['동종업계 차단', (pc.block || []).length ? `${(pc.block || []).slice(0, 8).map(esc).join(', ')}${pc.block.length > 8 ? ` 외 ${pc.block.length - 8}개` : ''}` : '꺼짐'],
      ['홍보 글 아래 숫자', pc.stats !== false ? '구매자 · 구매 · 후기 수 (보낼 때마다 새로 셈)' : '꺼짐'],
      ['현황', `파트너 ${act.filter((p) => p.status === 'active').length}곳 · 검토 대기 ${wait}건 · 등록 대기 ${ready.length}건${act.some((p) => p.status === 'broken') ? ` · 웹훅 끊김 ${act.filter((p) => p.status === 'broken').length}곳` : ''}`],
    ])),
    act.length ? text('**파트너**\n' + act.slice(0, 10).map((p) => `-# ${p.status === 'broken' ? '⚠️ ' : ''}${isManual(p) ? `🔗 ${esc(p.guild_name)} · 웹후크 직접 추가` : `<#${p.channel_id}> · ${esc(p.guild_name)} · <@${p.user_id}>`}`).join('\n')) : null,
    note ? text(`-# ${note}`) : null,
    row(channelSelect('pts:log', '파트너 신청 로그 채널', pc.log)),
    ready.length ? row(select('pts:reg', '승인된 신청 → 웹후크 등록하기', ready.map((p) => ({ label: String(p.guild_name).slice(0, 100), value: String(p.id), emoji: 'edit', description: `<@${p.user_id}> · discord.gg/${p.invite}`.slice(0, 100) })))) : null,
    act.length ? row(select('pts:end', '파트너 해제 (채널 삭제 · 웹후크 제거)', act.map((p) => ({ label: `${p.emoji || ''} ${p.guild_name}`.trim().slice(0, 100), value: p.id, emoji: 'trash', description: `${p.status === 'broken' ? '웹훅 끊김' : '활성'}${isManual(p) ? ' · 직접 추가' : ''}` })))) : null,
    row(
      btn('pts:toggle', pc.on ? '신청 끄기' : '신청 켜기', pc.on ? 'cross' : 'check', { style: pc.on ? 4 : 3 }),
      btn('pts:cond', '조건 변경', 'edit'),
      btn('pts:promo', '홍보 글 설정', 'notice'),
      btn('pts:hook', '웹후크 프로필', 'user'),
      btn('pts:addhook', '웹후크 바로 추가', 'plus', { style: 3 }),
    ),
    row(btn('pts:preview', '홍보 글 미리보기', 'eye'), btn('pts:send', '지금 전체 전송', 'send'), btn('pts:block', '동종업계 단어', 'lock'), btn('pts:stats', pc.stats !== false ? '숫자 끄기' : '숫자 켜기', 'list')),
  );
  return asUpdate ? update(view) : reply(view);
}

export const cmdPartnerSettings = (c) => settingsView(c, false);
const int = (v) => parseInt(String(v ?? '').replace(/[,\s%명]/g, ''), 10);

export async function handlePartner(c) {
  const [ns, act, a1, a2] = c.args;
  const { env } = c;
  if (ns === 'pt') {
    if (act === 'open') {
      if (!partnerCfg(await getConfig(env, c.gid)).on) return reply(fail('지금은 파트너 신청을 받지 않아요'));
      return cmdPartnerApply(c);
    }
    if (act === 'm') return apply(c);
    if (act === 'ap' || act === 'rj') {
      if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
      return review(c, int(a1), act === 'ap');
    }
    if (act === 'set' || act === 'sm') return reply(fail('웹후크 등록은 관리자가 해요. 웹후크 URL을 문의 티켓으로 보내주세요')); // 예전 DM 버튼
  }
  if (ns === 'pts') {
    if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
    const gid = c.gid;
    const save = async (patch, title, body) => {
      const cfg = await setConfig(env, gid, (cf) => { cf.partner = { ...partnerCfg(cf), ...patch }; });
      await adminLog(env, cfg, c.uid, title, body);
      c.ctx.waitUntil(refreshPanels(env, gid, 'partner').catch(() => {}));
      return partnerCfg(cfg);
    };
    if (act === 'home') return settingsView(c, true);
    if (act === 'reg') return setupModal(gid, int(c.values?.[0]));
    if (act === 'regm') return c.defer(() => register(c, gid, int(a1)));
    if (act === 'addhook') {
      return modal('pts:addhookm', '웹후크 바로 추가',
        input('hook', '웹후크 URL', { max: 200, placeholder: 'https://discord.com/api/webhooks/...', description: '신청 · 승인 없이 바로 홍보 전송 대상에 들어가요' }),
        input('name', '이름 (선택)', { max: 60, required: false, placeholder: '예) 딸기상점', description: '목록에 보일 이름 · 비우면 웹후크 이름' }));
    }
    if (act === 'addhookm') return c.defer(() => addHook(c, gid));
    if (act === 'stats') { const pc = partnerCfg(await getConfig(env, gid)); await save({ stats: pc.stats === false }, `파트너 홍보 글 숫자 ${pc.stats === false ? '켬' : '끔'}`); return settingsView(c, true); }
    if (act === 'block') {
      const pc = partnerCfg(await getConfig(env, gid));
      return modal('pts:blockm', '동종업계 차단 단어', input('words', '막을 단어 (쉼표로 구분 · 비우면 차단 안 함)', { style: 2, value: (pc.block || []).join(', '), max: 1000, required: false }));
    }
    if (act === 'blockm') {
      const block = [...new Set(String(c.fields.words || '').split(/[,\n]/).map((w) => w.trim()).filter(Boolean))].slice(0, 60);
      await save({ block }, '파트너 동종업계 단어 변경', esc(block.join(', ')).slice(0, 500));
      return settingsView(c, true, '저장했어요');
    }
    if (act === 'log') { await save({ log: c.values?.[0] || null }, '파트너 신청 로그 변경', c.values?.[0] ? `<#${c.values[0]}>` : '해제'); return settingsView(c, true); }
    if (act === 'toggle') { const pc = partnerCfg(await getConfig(env, gid)); await save({ on: !pc.on }, `파트너 신청 ${pc.on ? '끔' : '켬'}`); return settingsView(c, true); }
    if (act === 'cond') {
      const pc = partnerCfg(await getConfig(env, gid));
      return modal('pts:condm', '파트너 신청 조건',
        input('gap', '우리 서버 인원에서 뺄 인원 (명)', { value: pc.gap, max: 6, description: '신청 서버는 (우리 서버 인원 - 이 값) 명 이상이어야 해요' }),
        input('online', '최소 온라인률 (%)', { value: pc.online, max: 3 }),
        input('channelName', '웹후크 채널 이름 안내', { value: pc.channelName, max: 50 }));
    }
    if (act === 'condm') {
      const gap = int(c.fields.gap), online = int(c.fields.online);
      const channelName = String(c.fields.channelName || '').trim().slice(0, 50);
      if (!(gap >= 0) || !(online >= 0 && online <= 100) || !channelName) return update(fail('인원은 0 이상, 온라인률은 0~100으로 입력해주세요'));
      await save({ gap, online, channelName }, '파트너 신청 조건 변경', `인원 - ${gap}명 · 온라인 ${online}% · 채널명 ${esc(channelName)}`);
      return settingsView(c, true, '저장했어요');
    }
    if (act === 'promo') {
      const pc = partnerCfg(await getConfig(env, gid));
      return modal('pts:promom', '매일 오후 9시 홍보 글',
        input('content', '내용', { style: 2, value: pc.content, max: 4000, required: false, placeholder: '파트너 서버 웹후크로 매일 올라갈 글' }),
        input('image', '이미지 URL (선택)', { value: pc.image, max: 400, required: false, placeholder: 'https://...' }));
    }
    if (act === 'promom') {
      const content = String(c.fields.content || '').trim();
      const image = String(c.fields.image || '').trim();
      if (image && !/^https:\/\//.test(image)) return update(fail('이미지 URL은 https:// 로 시작해야 해요'));
      if (!content && !image) return update(fail('내용이나 이미지 중 하나는 넣어주세요'));
      await save({ content, image }, '파트너 홍보 글 변경', esc(content.slice(0, 200)));
      return settingsView(c, true, '저장했어요 · 매일 오후 9시에 전송돼요');
    }
    if (act === 'hook') {
      const pc = partnerCfg(await getConfig(env, gid));
      return modal('pts:hookm', '웹후크 프로필',
        input('name', '웹후크 이름', { value: pc.hookName, max: 80 }),
        input('avatar', '프로필 사진 URL (비우면 서버 아이콘)', { value: pc.hookAvatar, max: 400, required: false, placeholder: 'https://...' }));
    }
    if (act === 'hookm') {
      const hookName = String(c.fields.name || '').trim().slice(0, 80);
      const hookAvatar = String(c.fields.avatar || '').trim();
      if (!hookName || /discord|clyde/i.test(hookName)) return update(fail('웹후크 이름에는 discord · clyde 를 쓸 수 없어요'));
      if (hookAvatar && !/^https:\/\//.test(hookAvatar)) return update(fail('사진 URL은 https:// 로 시작해야 해요'));
      return c.defer(async () => {
        const pc = await save({ hookName, hookAvatar }, '파트너 웹후크 프로필 변경', esc(hookName));
        const { results } = await env.DB.prepare("SELECT webhook FROM partners WHERE guild_id = ? AND status = 'active'").bind(gid).all();
        let okN = 0;
        for (const p of results) if (await applyHookProfile(env, gid, pc, parseHook(p.webhook)).then(() => true).catch(() => false)) okN++;
        return (await settingsView(c, true, `저장했어요 · 파트너 웹후크 ${okN}/${results.length}곳에 반영`)).data;
      });
    }
    if (act === 'preview') {
      const cfg = await getConfig(env, gid);
      const pc = partnerCfg(cfg);
      if (!pc.content && !pc.image) return reply(fail('홍보 글을 먼저 설정해주세요'));
      const av = await hookAvatarUrl(env, gid, pc);
      const { components } = promoComponents(pc, await shopStats(env, gid));
      return reply([
        av ? section(`**${esc(pc.hookName)}** · 웹후크\n-# 미리보기 · 파트너 서버에 이 이름과 프로필로 아래처럼 올라가요`, thumb(av)) : text(`**${esc(pc.hookName)}** · 웹후크\n-# 미리보기 · 파트너 서버에 이 이름으로 아래처럼 올라가요`),
        ...components,
      ]);
    }
    if (act === 'send') {
      return c.defer(async () => {
        const r = await postPromos(env, gid);
        return (await settingsView(c, true, r.skipped ? '홍보 글을 먼저 설정해주세요' : `전송 완료 · 성공 ${r.sent}곳 · 실패 ${r.failed}곳`)).data;
      });
    }
    if (act === 'end') {
      const id = int(c.values?.[0]);
      const p = await env.DB.prepare("SELECT * FROM partners WHERE id = ? AND guild_id = ? AND status IN ('active', 'broken')").bind(id, gid).first();
      if (p) {
        if (p.channel_id) await rest(env, 'DELETE', `/channels/${p.channel_id}`, undefined, { reason: '파트너 해제' }).catch(() => {});
        await env.DB.prepare("UPDATE partners SET status = 'ended' WHERE id = ?").bind(id).run();
        if (!isManual(p)) await sendDM(env, p.user_id, msg(container('red', text(head('cross', '파트너가 해제됐어요', esc(p.guild_name)))))).catch(() => {});
        await adminLog(env, await getConfig(env, gid), c.uid, '파트너 해제', isManual(p) ? `${esc(p.guild_name)} · 직접 추가한 웹후크` : `${esc(p.guild_name)} · <@${p.user_id}>`);
      }
      return settingsView(c, true, p ? '해제했어요' : '이미 없는 파트너예요');
    }
  }
  return null;
}
