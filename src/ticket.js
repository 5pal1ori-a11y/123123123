import {
  e, img, text, sep, gallery, section, thumb, container, row, btn, linkBtn, select, channelSelect, roleSelect,
  input, modal, reply, update, msg, fail, ok, ts, now, esc, kst, fileBlock, parseEmoji, head, rows,
} from './ui.js';
import { ticketCloseSummary } from './aiadmin.js';
import { getConfig, setConfig, adminLog } from './store.js';
import { rest, send, sendDM, avatarUrl, displayName } from './discord.js';
import { queuePosition } from './extra.js';
import { refreshQueuePanels } from './live.js';

const VIEW = 1024, SEND = 2048, EMBED = 16384, ATTACH = 32768, HISTORY = 65536, MANAGE_CH = 16, MANAGE_MSG = 8192;
const MEMBER_ALLOW = String(VIEW | SEND | EMBED | ATTACH | HISTORY);
const STAFF_ALLOW = String(VIEW | SEND | EMBED | ATTACH | HISTORY | MANAGE_MSG);
const BOT_ALLOW = String(VIEW | SEND | EMBED | ATTACH | HISTORY | MANAGE_CH | MANAGE_MSG);

const topicLine = (t) => `${t.emoji || e('chat')} **${esc(t.name)}**${t.desc ? ` · ${esc(t.desc)}` : ''}`;

/* ───────────── /티켓설정 ───────────── */
async function settingsView(c, asUpdate) {
  const t = (await getConfig(c.env, c.gid)).ticket;
  const view = container('lav',
    gallery(img(c.env, 'ticket')),
    text(`### ${e('ticket')} 티켓 설정\n-# 설정 후 전송을 누르면 이 채널에 문의 패널이 올라가요`),
    sep(),
    text(rows([
      ['로그채널', t.log ? `<#${t.log}>` : '미설정'],
      ['생성 카테고리', t.category ? `<#${t.category}>` : '미설정'],
      ['담당 역할', t.role ? `<@&${t.role}>` : '미설정'],
    ])),
    sep(),
    text(`**주제** ${t.topics.length}개\n` + (t.topics.length ? t.topics.map(topicLine).join('\n') : '-# 주제가 없으면 "일반 문의"로 생성돼요')),
    row(channelSelect('ts:log', '로그채널 선택', t.log)),
    row(channelSelect('ts:cat', '티켓 생성 카테고리 선택', t.category, [4])),
    row(roleSelect('ts:role', '담당 역할 선택', t.role)),
    row(btn('ts:add', '주제 추가', 'plus', { disabled: t.topics.length >= 25 }), btn('ts:del', '주제 삭제', 'minus', { disabled: !t.topics.length }), btn('ts:send', '전송', 'send')),
  );
  return asUpdate ? update(view) : reply(view);
}

function panelView(env) {
  return container('lav',
    gallery(img(env, 'ticket')),
    text(`## ${e('chat')} 무엇을 도와드릴까요?\n-# 아래 **문의하기**를 누르면 나만 보이는 상담 채널이 열려요`),
    sep(),
    text([
      `> ${e('spark')}　**24시간 AI가 자동으로 처리해드려요**`,
      `> ${e('clock')}　언제든 접수 · 필요하면 담당자가 이어서 답변드려요`,
      `> ${e('lock')}　대화 내용은 **나와 담당자에게만** 보여요`,
    ].join('\n')),
    sep(),
    row(btn('tk:open', '문의하기', 'ticket', { style: 1 }), btn('ai:open', 'AI 상담', 'spark'), btn('q:status', '대기 현황', 'hourglass')),
  );
}

async function settings(c, act) {
  const { env, gid } = c;
  if (act === 'log' || act === 'cat' || act === 'role') {
    const key = { log: 'log', cat: 'category', role: 'role' }[act];
    const cfg = await setConfig(env, gid, (cf) => { cf.ticket[key] = c.values?.[0] || null; });
    await adminLog(env, cfg, c.uid, '티켓 설정 변경', `${{ log: '로그채널', category: '생성 카테고리', role: '담당 역할' }[key]} 변경`);
    return settingsView(c, true);
  }
  if (act === 'add') {
    return modal('ts:addm', '주제 추가',
      input('name', '주제 이름', { max: 40, placeholder: '예) 구매 문의' }),
      input('emoji', '이모지', { required: false, max: 60, placeholder: '💳 또는 <:이름:ID> (선택)' }),
      input('desc', '설명', { required: false, max: 80 }));
  }
  if (act === 'addm') {
    await setConfig(env, gid, (cf) => {
      cf.ticket.topics.push({ id: Date.now().toString(36), name: c.fields.name.trim(), emoji: c.fields.emoji?.trim() || null, desc: c.fields.desc?.trim() || null });
    });
    return settingsView(c, true);
  }
  if (act === 'del') {
    const t = (await getConfig(env, gid)).ticket;
    return update(container('lav',
      text(`### ${e('minus')} 주제 삭제\n-# 삭제할 주제를 골라주세요 (여러 개 가능)`),
      row(select('ts:delsel', '주제 선택', t.topics.map((x) => ({ label: x.name, value: x.id, emoji: x.emoji ? parseEmoji(x.emoji) : 'chat' })), { min: 1, max: 25 })),
      row(btn('ts:home', '뒤로', 'back')),
    ));
  }
  if (act === 'delsel') {
    await setConfig(env, gid, (cf) => { cf.ticket.topics = cf.ticket.topics.filter((x) => !c.values.includes(x.id)); });
    return settingsView(c, true);
  }
  if (act === 'home') return settingsView(c, true);
  if (act === 'send') {
    const t = (await getConfig(env, gid)).ticket;
    if (!t.category) return update(fail('티켓 생성 카테고리를 먼저 선택해주세요'));
    await send(env, c.i.channel_id, msg(panelView(env)));
    return update(container('mint', text(`### ${e('check')} 문의 패널을 전송했어요`), row(btn('ts:home', '설정으로', 'back'))));
  }
  return update(fail('알 수 없는 메뉴예요'));
}

/* ───────────── 티켓 생성 ───────────── */
async function openStart(c) {
  const t = (await getConfig(c.env, c.gid)).ticket;
  const exist = await openTicketOf(c);
  if (exist) return reply(container('lav', text(`### ${e('ticket')} 이미 열린 티켓이 있어요`), row(linkBtn(`https://discord.com/channels/${c.gid}/${exist.channel_id}`, '티켓으로 이동', 'send'))));
  if (!t.topics.length) return contentModal('general');
  return reply(container('lav',
    text(`### ${e('chat')} 문의 주제\n-# 해당하는 주제를 골라주세요`),
    row(select('tk:topic', '주제 선택', t.topics.map((x) => ({ label: x.name, value: x.id, description: x.desc || undefined, emoji: x.emoji ? parseEmoji(x.emoji) : 'chat' })))),
  ));
}

const contentModal = (topicId) => modal(`tk:m:${topicId}`, '문의하기',
  input('content', '문의 내용', { style: 2, max: 1000, min: 2, placeholder: '자세히 적어주시면 빠르게 도와드릴게요' }));

const openTicketOf = (c) => c.env.DB.prepare("SELECT * FROM tickets WHERE guild_id = ? AND user_id = ? AND status = 'open'").bind(c.gid, c.uid).first();

function createTicket(c, topicId) {
  return c.defer(async () => {
    const { env, gid, uid } = c;
    const t = (await getConfig(env, gid)).ticket;
    if (!t.category) return msg(fail('티켓 카테고리가 설정되지 않았어요. 관리자에게 알려주세요'));
    const exist = await openTicketOf(c);
    if (exist) return msg(container('lav', text(`### ${e('ticket')} 이미 열린 티켓이 있어요`), row(linkBtn(`https://discord.com/channels/${gid}/${exist.channel_id}`, '티켓으로 이동', 'send'))));
    const topic = t.topics.find((x) => x.id === topicId) || { name: '일반 문의' };
    const uname = (c.user.username || 'user').replace(/[^a-z0-9_-]/gi, '').slice(0, 20) || 'user';

    const overwrites = [
      { id: gid, type: 0, deny: String(VIEW) },
      { id: uid, type: 1, allow: MEMBER_ALLOW },
      { id: env.DISCORD_APPLICATION_ID, type: 1, allow: BOT_ALLOW },
    ];
    if (t.role) overwrites.push({ id: t.role, type: 0, allow: STAFF_ALLOW });
    let ch;
    try {
      ch = await rest(env, 'POST', `/guilds/${gid}/channels`, {
        name: `티켓-${uname}`, type: 0, parent_id: t.category, permission_overwrites: overwrites,
        topic: `${topic.name} · ${uid}`,
      }, { reason: 'A+ DECO 티켓 생성' });
    } catch (err) {
      console.log('ticket create', err.message);
      return msg(fail('채널을 만들 수 없어요. 봇 권한(채널 관리/역할 관리)을 확인해주세요'));
    }
    await env.DB.prepare('INSERT INTO tickets (guild_id, channel_id, user_id, topic, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(gid, ch.id, uid, topic.name, now()).run();

    await send(env, ch.id, msg(container('sky',
      gallery(img(env, 'ticket_open')),
      section(`### ${topic.emoji || e('chat')} ${esc(topic.name)}\n<@${uid}> 님의 문의${t.role ? ` · <@&${t.role}>` : ''}`, thumb(avatarUrl(c.user))),
      sep(),
      text(`> ${esc(c.fields.content).replace(/\n/g, '\n> ')}`),
      text(`-# 담당자가 곧 답변드릴게요 · ${ts(now())}`),
      row(btn('tk:claim', '담당하기', 'crown'), btn('tka:sum', 'AI 요약', 'spark'), btn('tk:close', '티켓 닫기', 'lock')),
    ), { users: [uid], roles: t.role ? [t.role] : [] }));

    const qp = await queuePosition(env, gid, uid);
    await refreshQueuePanels(env, gid).catch(() => {});
    return msg(container('mint',
      text(head('check', '티켓이 생성됐어요', `<#${ch.id}> 에서 답변을 기다려주세요`)),
      qp.pos ? text(rows([['대기 순번', `${qp.pos}번째`], ['예상 대기', qp.ahead ? `약 ${qp.ahead * 10}분` : '곧 시작돼요']])) : null,
      row(linkBtn(`https://discord.com/channels/${gid}/${ch.id}`, '티켓으로 이동', 'send'), btn('q:mine', '내 순번 보기', 'eye')),
    ));
  }, { ephemeralNew: true });
}

/* ───────────── 담당 / 종료 ───────────── */
const isStaff = (c, t) => c.admin || (t.role && c.member?.roles?.includes(t.role));

async function claim(c) {
  const cfg = await getConfig(c.env, c.gid);
  if (!isStaff(c, cfg.ticket)) return reply(fail('담당 역할만 사용할 수 있어요'));
  const tk = await c.env.DB.prepare("SELECT * FROM tickets WHERE channel_id = ? AND status = 'open'").bind(c.i.channel_id).first();
  if (!tk) return reply(fail('티켓 정보를 찾을 수 없어요'));
  if (tk.claimed_by) return reply(fail(`이미 <@${tk.claimed_by}> 님이 담당 중이에요`));
  await c.env.DB.prepare('UPDATE tickets SET claimed_by = ? WHERE id = ?').bind(c.uid, tk.id).run();
  c.ctx.waitUntil(refreshQueuePanels(c.env, c.gid).catch(() => {}));
  return reply(container('butter', text(`### ${e('crown')} 담당자 배정\n<@${c.uid}> 님이 이 문의를 담당해요`)), { ephemeral: false, mentions: { parse: [] } });
}

async function closeAsk(c) {
  const cfg = await getConfig(c.env, c.gid);
  const tk = await c.env.DB.prepare("SELECT * FROM tickets WHERE channel_id = ? AND status = 'open'").bind(c.i.channel_id).first();
  if (!tk) return reply(fail('이미 닫혔거나 티켓 채널이 아니에요'));
  if (tk.user_id !== c.uid && !isStaff(c, cfg.ticket)) return reply(fail('티켓 작성자나 담당자만 닫을 수 있어요'));
  return reply(container('red',
    text(`### ${e('lock')} 티켓을 닫을까요?\n-# 대화 내용은 로그 파일로 저장되고 채널은 삭제돼요`),
    row(btn('tk:closeok', '닫기', 'check'), btn('tk:keep', '취소', 'back')),
  ));
}

function flattenText(components, out = []) {
  for (const comp of components || []) {
    if (comp.type === 10 && comp.content) out.push(comp.content);
    if (comp.components) flattenText(comp.components, out);
    if (comp.component) flattenText([comp.component], out);
  }
  return out;
}

export async function fetchAll(env, channelId, limit = 2000) {
  const all = [];
  let before;
  while (all.length < limit) {
    const batch = await rest(env, 'GET', `/channels/${channelId}/messages?limit=100${before ? `&before=${before}` : ''}`);
    if (!batch?.length) break;
    all.push(...batch);
    before = batch[batch.length - 1].id;
    if (batch.length < 100) break;
  }
  return all.reverse();
}

function transcript(tk, messages, closer, channelName) {
  const lines = [
    'A+ DECO · 티켓 로그',
    '═'.repeat(40),
    `채널    #${channelName}`,
    `주제    ${tk.topic}`,
    `작성자  ${tk.user_id}`,
    `담당    ${tk.claimed_by || '-'}`,
    `생성    ${kst(tk.created_at)} (KST)`,
    `종료    ${kst(now())} (KST) · ${closer}`,
    `메시지  ${messages.length}개`,
    '═'.repeat(40),
    '',
  ];
  for (const m of messages) {
    const name = m.author?.global_name || m.author?.username || '?';
    const body = [m.content, ...flattenText(m.components), ...(m.embeds || []).map((x) => [x.title, x.description].filter(Boolean).join(' '))]
      .filter(Boolean).join('\n').replace(/<a?:(\w+):\d+>/g, ':$1:');
    lines.push(`[${kst(Date.parse(m.timestamp) / 1000)}] ${name}${m.author?.bot ? ' [BOT]' : ''} (${m.author?.id})`);
    if (body) lines.push(...body.split('\n').map((l) => `  ${l}`));
    for (const a of m.attachments || []) lines.push(`  📎 ${a.filename} ${a.url}`);
    lines.push('');
  }
  return lines.join('\n');
}

function closeTicket(c) {
  return c.defer(async () => {
    const { env, gid } = c;
    const cfg = await getConfig(env, gid);
    const tk = await env.DB.prepare("SELECT * FROM tickets WHERE channel_id = ? AND status = 'open'").bind(c.i.channel_id).first();
    if (!tk) return msg(fail('이미 닫힌 티켓이에요'));
    if (tk.user_id !== c.uid && !isStaff(c, cfg.ticket)) return msg(fail('티켓 작성자나 담당자만 닫을 수 있어요'));
    await env.DB.prepare("UPDATE tickets SET status = 'closed', closed_at = ? WHERE id = ?").bind(now(), tk.id).run();
    await refreshQueuePanels(env, gid).catch(() => {});

    const chInfo = await rest(env, 'GET', `/channels/${tk.channel_id}`).catch(() => ({ name: 'ticket' }));
    const messages = await fetchAll(env, tk.channel_id).catch(() => []);
    const fname = `ticket-${tk.id}.txt`;
    const file = transcript(tk, messages, `${displayName(c.user, c.member)} (${c.uid})`, chInfo.name);
    const aiSum = await ticketCloseSummary(env, gid, tk, messages).catch(() => null);

    if (cfg.ticket.log) {
      const owner = await rest(env, 'GET', `/users/${tk.user_id}`).catch(() => null);
      await send(env, cfg.ticket.log, msg(container('lav',
        section(`### ${e('log')} 티켓 종료\n-# #${esc(chInfo.name)}`, thumb(avatarUrl(owner || { id: tk.user_id }))),
        sep(),
        text(rows([
          ['주제', esc(tk.topic)],
          ['작성자', `<@${tk.user_id}>`],
          ['담당', tk.claimed_by ? `<@${tk.claimed_by}>` : '-'],
          ['종료', `<@${c.uid}>`],
          ['메시지', `${messages.length}개`],
        ])),
        aiSum ? text(`**AI 요약**\n> ${esc(aiSum)}`) : null,
        fileBlock(fname),
        text(`-# 티켓 로그 · 생성 ${ts(tk.created_at)} · 종료 ${ts(now())}`),
      )), [{ name: fname, data: file }]).catch((err) => console.log('ticket log', err.message));
    }
    await sendDM(env, tk.user_id, msg(container('lav',
      text(`### ${e('ticket')} 문의가 종료됐어요\n-# ${esc(tk.topic)} · ${ts(now())}`),
      text('이용해 주셔서 감사해요'),
    ))).catch(() => {});
    await rest(env, 'DELETE', `/channels/${tk.channel_id}`, undefined, { reason: 'A+ DECO 티켓 종료' }).catch(() => {});
    return msg(ok('채널을 삭제하는 중이에요', '티켓 종료'));
  });
}

/* ───────────── 라우터 ───────────── */
export async function handleTicket(c) {
  const [ns, act, a1] = c.args;
  if (ns === 'ts') {
    if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
    return settings(c, act);
  }
  if (ns === 'tk') {
    if (act === 'open') return openStart(c);
    if (act === 'topic') return contentModal(c.values[0]);
    if (act === 'm') return createTicket(c, a1);
    if (act === 'claim') return claim(c);
    if (act === 'close') return closeAsk(c);
    if (act === 'closeok') return closeTicket(c);
    if (act === 'keep') return update(container('lav', text(`### ${e('ticket')} 계속 진행할게요`)));
  }
  return null;
}

export const cmdTicketSettings = (c) => settingsView(c, false);
