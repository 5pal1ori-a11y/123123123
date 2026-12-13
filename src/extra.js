// 대기현황 · 익명 건의함 · 임베드 생성
import {
  e, img, text, sep, gallery, section, thumb, container, row, btn, linkBtn, select, channelSelect,
  input, modal, reply, update, msg, fail, ok, ts, now, esc, head, rows, parseEmoji, COLOR,
} from './ui.js';
import { getConfig, setConfig, kvGet, kvSet, kvDel, adminLog } from './store.js';
import { rest, send, sendDM } from './discord.js';

const MIN_PER_PERSON = 10;

/* ───────────── 대기 현황 ───────────── */
export async function queueData(env, gid) {
  const { results } = await env.DB.prepare("SELECT * FROM tickets WHERE guild_id = ? AND status = 'open' ORDER BY created_at, id")
    .bind(gid).all();
  const waiting = results.filter((t) => !t.claimed_by);
  return { open: results.length, waiting, active: results.length - waiting.length, all: results };
}

export async function queuePosition(env, gid, uid) {
  const q = await queueData(env, gid);
  const mine = q.all.find((t) => t.user_id === uid);
  if (!mine) return { q, mine: null };
  const pos = q.waiting.findIndex((t) => t.id === mine.id) + 1; // 0이면 상담 중
  return { q, mine, pos, ahead: Math.max(0, pos - 1) };
}

const waitText = (ahead) => (ahead > 0 ? `약 ${ahead * MIN_PER_PERSON}분` : '곧 시작돼요');

export function queuePanel(env, q) {
  return container('blue',
    gallery(img(env, 'queue')),
    text(head('hourglass', '대기 현황', `1명당 약 ${MIN_PER_PERSON}분 기준`, 2)),
    sep(),
    text(rows([
      ['열린 문의', `${q.open}건`],
      ['대기 중', `${q.waiting.length}명`],
      ['상담 중', `${q.active}건`],
      ['새 문의 예상 대기', q.waiting.length ? `약 ${q.waiting.length * MIN_PER_PERSON}분` : '바로 상담 가능'],
    ])),
    text(`-# 마지막 갱신 ${ts(now(), 'R')} · 문의가 생기거나 끝나면 자동으로 바뀌어요`),
    row(btn('q:mine', '내 문의 확인', 'eye'), btn('q:refresh', '새로고침', 'clock')),
  );
}

// 이미지 대기 현황 (aplus-deco-img Worker) · 못 만들면 글자 패널 · { view, files } 로 돌려줘요
export async function queuePanelImg(env, q) {
  if (env.IMG) {
    try {
      const r = await env.IMG.fetch('https://img/queue', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        open: q.open, active: q.active, per: MIN_PER_PERSON, est: q.waiting.length ? `약 ${q.waiting.length * MIN_PER_PERSON}분` : '바로 상담 가능',
        waiting: q.waiting.map((t) => Math.floor((now() - t.created_at) / 60)) }) });
      if (!r.ok) throw new Error(`img ${r.status}`);
      const data = new Uint8Array(await r.arrayBuffer());
      return { view: container('blue',
        gallery('attachment://queue.png'),
        text(`-# 마지막 갱신 ${ts(now(), 'R')} · 문의가 생기거나 끝나면 자동으로 바뀌어요`),
        row(btn('q:mine', '내 문의 확인', 'eye'), btn('q:refresh', '새로고침', 'clock')),
      ), files: [{ name: 'queue.png', data, type: 'image/png' }] };
    } catch (err) { console.log('queue img', err.message); }
  }
  return { view: queuePanel(env, q) };
}

const queueView = async (c, asUpdate) => {
  const q = await queueData(c.env, c.gid);
  if (!asUpdate) return reply(queuePanel(c.env, q));
  const b = await queuePanelImg(c.env, q);
  if (b.files) return c.defer(async () => ({ ...msg(b.view), _files: b.files }));
  return update(b.view);
};

async function myQueue(c) {
  const r = await queuePosition(c.env, c.gid, c.uid);
  if (!r.mine) {
    return reply(container('blue', text(head('eye', '내 문의', '지금 열려 있는 문의가 없어요'))));
  }
  const link = linkBtn(`https://discord.com/channels/${c.gid}/${r.mine.channel_id}`, '문의 채널로 이동', 'send');
  if (!r.pos) {
    return reply(container('mint',
      text(head('chat', '상담 진행 중', esc(r.mine.topic))),
      sep(),
      text(rows([['담당자', `<@${r.mine.claimed_by}>`], ['접수', ts(r.mine.created_at, 'R')]])),
      row(link),
    ));
  }
  return reply(container('blue',
    text(head('hourglass', `대기 ${r.pos}번째`, esc(r.mine.topic))),
    sep(),
    text(rows([
      ['내 순번', `${r.pos}번째`],
      ['앞 대기', `${r.ahead}명`],
      ['예상 대기', waitText(r.ahead)],
      ['접수', ts(r.mine.created_at, 'R')],
    ])),
    row(link, btn('q:mine', '새로고침', 'clock')),
  ));
}

/* ───────────── 익명 건의함 ───────────── */
function suggestPanel(env) {
  return container('blue',
    gallery(img(env, 'suggest')),
    text(head('mail', '익명 건의함', '누가 보냈는지 아무도 알 수 없어요', 2)),
    sep(),
    text('> 불편한 점이나 바라는 점을 편하게 남겨주세요\n> 운영진 답변은 **DM**으로 전달돼요'),
    row(btn('sg:open', '건의하기', 'send')),
  );
}

export async function cmdSuggest(c) {
  const ch = (c.i.data.options || []).find((o) => o.name === '받을채널')?.value;
  const cfg = await setConfig(c.env, c.gid, (cf) => { cf.suggest = { channel: ch }; });
  await send(c.env, c.i.channel_id, msg(suggestPanel(c.env)));
  await adminLog(c.env, cfg, c.uid, '익명 건의함 설정', `받을 채널 <#${ch}>`);
  return reply(ok(`건의는 <#${ch}> 로 전달돼요`, '건의함 패널을 올렸어요'));
}

function suggestCard(s, extra = [], banned = false) {
  if (banned) {
    return container('red',
      text(head('cross', `익명 건의 #${s.id}`, '작성자를 밴했어요')),
      sep(),
      text(`> ${esc(s.content).replace(/\n/g, '\n> ')}`),
      text(`-# ${ts(s.created_at)} · 작성자 밴됨 (누구인지는 표시하지 않아요)`),
    );
  }
  return container(s.replies ? 'mint' : 'lav',
    text(head('mail', `익명 건의 #${s.id}`, s.title ? esc(s.title) : '제목 없음')),
    sep(),
    text(`> ${esc(s.content).replace(/\n/g, '\n> ')}`),
    ...extra,
    text(`-# ${ts(s.created_at)}${s.replies ? ` · 답변 ${s.replies}회` : ' · 답변 대기'}`),
    row(btn(`sg:r:${s.id}`, s.replies ? '추가 답장' : '답장하기', 'reply'), btn(`sg:ban:${s.id}`, '작성자 밴', 'cross', { style: 4 })),
  );
}

// 익명 건의 작성자 밴: 누구인지 보여주지 않고 봇이 바로 밴해요 (욕설 · 도배 대응)
async function banSuggester(c, id, reason) {
  const { env, gid } = c;
  const s = await env.DB.prepare('SELECT * FROM suggestions WHERE id = ? AND guild_id = ?').bind(id, gid).first();
  if (!s) return { err: `익명 건의 #${id}를 찾을 수 없어요` };
  if (s.user_id === c.uid) return { err: '본인이 쓴 건의예요' };
  try {
    await rest(env, 'PUT', `/guilds/${gid}/bans/${s.user_id}`, { delete_message_seconds: 0 }, { reason: `익명 건의함 규칙 위반${reason ? ` · ${reason}` : ''}`.slice(0, 500) });
  } catch (err) {
    return { err: err.status === 403 ? '봇이 이 사람을 밴할 수 없어요 (봇 역할이 더 낮거나 서버 주인 · 밴 권한 없음)' : '밴하지 못했어요. 잠시 후 다시 시도해주세요' };
  }
  if (s.channel_id && s.message_id) await rest(env, 'PATCH', `/channels/${s.channel_id}/messages/${s.message_id}`, msg(suggestCard(s, [], true))).catch(() => {});
  const cfg = await getConfig(env, gid);
  await adminLog(env, cfg, c.uid, '익명 건의 작성자 밴', `익명 건의 #${id}${reason ? ` · ${esc(reason)}` : ''} (작성자는 표시하지 않아요)`).catch(() => {});
  return { s };
}

// /건의작성자밴 번호 [사유]
export async function cmdSuggestBan(c) {
  const o = (k) => c.i.data.options?.find((x) => x.name === k)?.value;
  const r = await banSuggester(c, parseInt(o('번호'), 10), String(o('사유') || '').trim());
  if (r.err) return reply(fail(r.err));
  return reply(ok('누구인지는 표시하지 않아요 · 건의 메시지도 밴됨으로 바뀌었어요', `익명 건의 #${r.s.id} 작성자를 밴했어요`));
}

async function suggestSubmit(c) {
  const { env, gid, uid } = c;
  const cfg = await getConfig(env, gid);
  if (!cfg.suggest?.channel) return reply(fail('건의함이 아직 설정되지 않았어요'));
  const cool = `sgcool:${gid}:${uid}`;
  if (await kvGet(env, cool)) return reply(fail('잠시 후 다시 보내주세요 (1분에 1번)'));
  await kvSet(env, cool, '1', 60);
  const content = String(c.fields.content || '').trim();
  const title = String(c.fields.title || '').trim();
  const s = await env.DB.prepare('INSERT INTO suggestions (guild_id, user_id, title, content, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *')
    .bind(gid, uid, title || null, content, now()).first();
  try {
    const m = await send(env, cfg.suggest.channel, msg(suggestCard(s)));
    await env.DB.prepare('UPDATE suggestions SET channel_id = ?, message_id = ? WHERE id = ?').bind(m.channel_id, m.id, s.id).run();
  } catch {
    return reply(fail('건의 채널에 보낼 수 없어요. 관리자에게 알려주세요'));
  }
  return reply(container('mint',
    text(head('check', '건의가 전달됐어요', `익명 건의 #${s.id}`)),
    text('-# 운영진이 답장하면 DM으로 알려드려요. DM 수신을 켜두세요'),
  ));
}

async function suggestReplySubmit(c, id) {
  const { env, gid } = c;
  const s = await env.DB.prepare('SELECT * FROM suggestions WHERE id = ? AND guild_id = ?').bind(id, gid).first();
  if (!s) return reply(fail('건의를 찾을 수 없어요'));
  const answer = String(c.fields.answer || '').trim();
  const guild = await rest(env, 'GET', `/guilds/${gid}`).catch(() => null);
  try {
    await sendDM(env, s.user_id, msg(container('blue',
      text(head('reply', '건의에 대한 답변', `${esc(guild?.name || '서버')} 운영진`)),
      sep(),
      text(`**내 건의**\n> ${esc(s.content.slice(0, 300)).replace(/\n/g, '\n> ')}`),
      text(`**답변**\n> ${esc(answer).replace(/\n/g, '\n> ')}`),
      text(`-# 익명 건의 #${s.id} · ${ts(now())}`),
    )));
  } catch {
    return reply(fail('작성자가 DM을 막아두어 답변을 전달하지 못했어요'));
  }
  await env.DB.prepare('UPDATE suggestions SET replies = replies + 1 WHERE id = ?').bind(id).run();
  const updated = { ...s, replies: s.replies + 1 };
  return update(suggestCard(updated, [sep(), text(`**최근 답변**\n> ${esc(answer).replace(/\n/g, '\n> ')}`)]));
}

/* ───────────── 임베드 생성 ───────────── */
const EMPTY = { title: '', subtitle: '', body: '', footer: '', color: '#3A63F5', image: '', thumb: '', buttons: [], channel: null };
const draftKey = (c) => `emb:${c.gid}:${c.uid}`;
async function getDraft(c) {
  const raw = await kvGet(c.env, draftKey(c));
  return raw ? { ...EMPTY, ...JSON.parse(raw) } : { ...EMPTY };
}
const saveDraft = (c, d) => kvSet(c.env, draftKey(c), JSON.stringify(d), 7 * 86400);
const isEmpty = (d) => !d.title && !d.subtitle && !d.body && !d.footer && !d.image && !d.thumb && !d.buttons.length;
const hex = (s) => parseInt(String(s).replace('#', ''), 16);
const isUrl = (s) => /^https?:\/\/\S+$/i.test(String(s || '').trim());

export function renderEmbed(d) {
  if (isEmpty(d)) {
    return container('blue', text(head('embed', '임배드가 비어있어요', '아래 버튼으로 내용을 채워주세요')));
  }
  const color = Number.isFinite(hex(d.color)) ? hex(d.color) : COLOR.blue;
  const top = [d.title ? `## ${d.title}` : '', d.subtitle ? `-# ${d.subtitle}` : ''].filter(Boolean).join('\n');
  const parts = [];
  if (d.thumb && (top || d.body)) {
    parts.push(section(top || d.body, thumb(d.thumb)));
    if (top && d.body) parts.push(text(d.body));
  } else {
    if (top) parts.push(text(top));
    if (d.body) parts.push(text(d.body));
  }
  if (d.image) parts.push(gallery(d.image));
  if (d.footer) parts.push(sep(), text(`-# ${d.footer}`));
  if (d.buttons.length) parts.push(row(d.buttons.map((b) => ({ type: 2, style: 5, url: b.url, label: b.label, ...(b.emoji ? { emoji: parseEmoji(b.emoji) } : {}) }))));
  return { type: 17, accent_color: color, components: parts };
}

function builder(d, note) {
  const empty = isEmpty(d);
  return [
    renderEmbed(d),
    container('sky',
      text(head('edit', '임배드 편집', note || (d.channel ? `보낼 채널 <#${d.channel}>` : '보낼 채널을 골라주세요'))),
      row(btn('emb:text', '텍스트', 'text'), btn('emb:design', '색상 · 이미지', 'palette'),
        btn('emb:btnadd', '버튼 추가', 'link', { disabled: d.buttons.length >= 5 }), btn('emb:btndel', '버튼 삭제', 'minus', { disabled: !d.buttons.length })),
      row(channelSelect('emb:ch', '보낼 채널 선택', d.channel)),
      row(btn('emb:send', '전송', 'send', { disabled: empty || !d.channel }), btn('emb:reset', '초기화', 'trash', { disabled: empty })),
    ),
  ];
}

async function embed(c, act) {
  const d = await getDraft(c);
  const f = c.fields;
  switch (act) {
    case 'open': return reply(builder(d));
    case 'text':
      return modal('emb:textm', '텍스트',
        input('title', '제목', { required: false, value: d.title, max: 200 }),
        input('subtitle', '부제목', { required: false, value: d.subtitle, max: 150 }),
        input('body', '내용', { style: 2, required: false, value: d.body, max: 2500 }),
        input('footer', '하단 문구', { required: false, value: d.footer, max: 200 }));
    case 'textm':
      Object.assign(d, { title: f.title.trim(), subtitle: f.subtitle.trim(), body: f.body.trim(), footer: f.footer.trim() });
      await saveDraft(c, d);
      return update(builder(d));
    case 'design':
      return modal('emb:designm', '색상 · 이미지',
        input('color', '테두리 색상', { required: false, value: d.color, max: 7, placeholder: '#3A63F5' }),
        input('image', '큰 이미지 URL', { required: false, value: d.image, max: 500, placeholder: 'https://...' }),
        input('thumb', '썸네일 URL (오른쪽 작은 이미지)', { required: false, value: d.thumb, max: 500, placeholder: 'https://...' }));
    case 'designm': {
      const color = f.color.trim() || '#3A63F5';
      if (!/^#?[0-9a-f]{6}$/i.test(color)) return update(builder(d, '색상은 #3A63F5 형식으로 입력해주세요'));
      if ((f.image.trim() && !isUrl(f.image)) || (f.thumb.trim() && !isUrl(f.thumb))) return update(builder(d, '이미지는 https:// 로 시작하는 주소여야 해요'));
      Object.assign(d, { color: color.startsWith('#') ? color : `#${color}`, image: f.image.trim(), thumb: f.thumb.trim() });
      await saveDraft(c, d);
      return update(builder(d));
    }
    case 'btnadd':
      return modal('emb:btnm', '버튼 추가',
        input('label', '버튼 이름', { max: 80 }),
        input('url', '링크', { max: 500, placeholder: 'https://...' }),
        input('emoji', '이모지', { required: false, max: 60, placeholder: '🔗 또는 <:이름:ID> (선택)' }));
    case 'btnm':
      if (!isUrl(f.url)) return update(builder(d, '링크는 https:// 로 시작해야 해요'));
      d.buttons = [...d.buttons, { label: f.label.trim(), url: f.url.trim(), emoji: f.emoji?.trim() || null }].slice(0, 5);
      await saveDraft(c, d);
      return update(builder(d));
    case 'btndel':
      return update([renderEmbed(d), container('sky',
        text(head('minus', '버튼 삭제', '지울 버튼을 골라주세요')),
        row(select('emb:btndelsel', '버튼 선택', d.buttons.map((b, i) => ({ label: b.label, value: i, description: b.url.slice(0, 90) })), { max: 5 })),
        row(btn('emb:back', '뒤로', 'back')))]);
    case 'btndelsel': {
      const drop = new Set(c.values.map(Number));
      d.buttons = d.buttons.filter((_, i) => !drop.has(i));
      await saveDraft(c, d);
      return update(builder(d));
    }
    case 'back': return update(builder(d));
    case 'ch':
      d.channel = c.values?.[0] || null;
      await saveDraft(c, d);
      return update(builder(d));
    case 'reset':
      await kvDel(c.env, draftKey(c));
      return update(builder({ ...EMPTY, channel: d.channel }));
    case 'send': {
      if (isEmpty(d) || !d.channel) return update(builder(d));
      let m;
      try {
        m = await send(c.env, d.channel, msg(renderEmbed(d)));
      } catch {
        return update(builder(d, '전송하지 못했어요. 봇이 그 채널에 쓸 수 있는지, 이미지 주소가 올바른지 확인해주세요'));
      }
      return update([
        renderEmbed(d),
        container('mint',
          text(head('check', '전송했어요', `<#${d.channel}> · 편집 내용은 그대로 남아 있어요`)),
          row(linkBtn(`https://discord.com/channels/${c.gid}/${m.channel_id}/${m.id}`, '메시지 보기', 'send'), btn('emb:back', '계속 편집', 'edit'))),
      ]);
    }
  }
  return update(fail('알 수 없는 메뉴예요'));
}

/* ───────────── 라우터 ───────────── */
export async function handleExtra(c) {
  const [ns, act, a1] = c.args;
  if (ns === 'q') {
    if (act === 'refresh') return queueView(c, true);
    if (act === 'mine') return myQueue(c);
    if (act === 'status') return queueView(c, false);
  }
  if (ns === 'sg') {
    if (act === 'open') {
      return modal('sg:m', '익명 건의',
        input('title', '제목', { required: false, max: 80 }),
        input('content', '내용', { style: 2, max: 1500, min: 5, placeholder: '익명으로 전달돼요' }));
    }
    if (act === 'm') return suggestSubmit(c);
    if (act === 'r') {
      if (!c.admin) return reply(fail('관리자만 답장할 수 있어요'));
      return modal(`sg:rm:${a1}`, `익명 건의 #${a1} 답장`, input('answer', '답변', { style: 2, max: 1500, min: 2 }));
    }
    if (act === 'rm') {
      if (!c.admin) return reply(fail('관리자만 답장할 수 있어요'));
      return suggestReplySubmit(c, parseInt(a1, 10));
    }
    if (act === 'ban') {
      if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
      return modal(`sg:banm:${a1}`, `익명 건의 #${a1} 작성자 밴`, input('reason', '사유 (밴 기록에 남아요 · 누구인지는 안 보여요)', { required: false, max: 200, placeholder: '예) 욕설' }));
    }
    if (act === 'banm') {
      if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
      const r = await banSuggester(c, parseInt(a1, 10), String(c.fields.reason || '').trim());
      if (r.err) return reply(fail(r.err));
      return update(suggestCard(r.s, [], true));
    }
  }
  if (ns === 'emb') {
    if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
    return embed(c, act);
  }
  return null;
}

export const cmdEmbed = (c) => embed(c, 'open');
