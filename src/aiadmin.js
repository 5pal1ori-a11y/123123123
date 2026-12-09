// AI 관리자 비서 (/비서 · 웹 관리자) + AI 티켓 도우미
// 비서: 읽기 도구로 실제 데이터를 조회해 답하고, 바꾸는 작업은 '제안'만 해요 → 관리자가 실행을 눌러야 실행
import { text, sep, container, row, btn, input, modal, reply, update, msg, fail, ok, won, now, esc, head, rows } from './ui.js';
import { getConfig, setConfig, getUser, adminLog, kvGet, kvSet, randomKey } from './store.js';
import { rest, send } from './discord.js';
import { aiText, aiJSON } from './aikit.js';
import { kk } from './kk.js';
import { restockCfg, startRestock, supplyCost, targetProduct } from './restock.js';
import { refreshPanels } from './live.js';

const KST = 9 * 3600;
const dayStart = (back = 0) => { const d = Math.floor((now() + KST) / 86400) - back; return d * 86400 - KST; };
const kdate = (t) => new Date((t + KST) * 1000).toISOString().slice(0, 16).replace('T', ' ');
const st = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const notRefunded = 'AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.order_id = o.id)';

/* ───────────── 읽기 도구 ───────────── */
const TOOLS = {
  sales: {
    desc: '매출 · 주문 수 · 많이 팔린 상품 (days: 1=오늘, 2=어제부터, 7=최근 7일, 30)',
    async run(env, gid, a) {
      const days = Math.min(90, Math.max(1, parseInt(a.days, 10) || 1));
      const from = dayStart(days - 1);
      const s = await env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS sum FROM orders o WHERE guild_id = ? AND created_at >= ? ${notRefunded}`).bind(gid, from).first();
      const top = (await env.DB.prepare(`SELECT product_name AS name, SUM(qty) AS qty, SUM(total) AS sum FROM orders o WHERE guild_id = ? AND created_at >= ? ${notRefunded} GROUP BY product_name ORDER BY sum DESC LIMIT 5`).bind(gid, from).all()).results;
      const ch = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS sum FROM charges WHERE guild_id = ? AND status = 'approved' AND created_at >= ?").bind(gid, from).first();
      const y = days === 1 ? await env.DB.prepare(`SELECT COALESCE(SUM(total), 0) AS sum FROM orders o WHERE guild_id = ? AND created_at >= ? AND created_at < ? ${notRefunded}`).bind(gid, dayStart(1), dayStart(0)).first() : null;
      return { 기간: days === 1 ? '오늘' : `최근 ${days}일`, 주문: s.n, 매출: won(s.sum), 충전승인: `${ch.n}건 ${won(ch.sum)}`, ...(y ? { 어제매출: won(y.sum) } : {}), 인기상품: top.map((t) => `${t.name} ${t.qty}개 ${won(t.sum)}`) };
    },
  },
  yesterday: {
    desc: '어제 하루 매출 · 주문 · 충전',
    async run(env, gid) {
      const from = dayStart(1), to = dayStart(0);
      const s = await env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS sum FROM orders o WHERE guild_id = ? AND created_at >= ? AND created_at < ? ${notRefunded}`).bind(gid, from, to).first();
      const ch = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS sum FROM charges WHERE guild_id = ? AND status = 'approved' AND created_at >= ? AND created_at < ?").bind(gid, from, to).first();
      return { 날짜: kdate(from).slice(0, 10), 주문: s.n, 매출: won(s.sum), 충전승인: `${ch.n}건 ${won(ch.sum)}` };
    },
  },
  low_stock: {
    desc: '재고가 적은 상품 (max: 이 개수 이하, 기본 3)',
    async run(env, gid, a) {
      const max = Math.max(0, parseInt(a.max, 10) || 3);
      const { results } = await env.DB.prepare(`SELECT p.id, p.name, (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL) AS stock FROM products p WHERE p.guild_id = ? ORDER BY stock LIMIT 40`).bind(gid).all();
      const cfg = await getConfig(env, gid);
      const special = new Set([cfg.kk?.productId, cfg.boost?.productId, cfg.banner?.products?.d30, cfg.banner?.products?.perm].filter(Boolean));
      return results.filter((p) => !special.has(p.id) && p.stock <= max).map((p) => `${p.name}: ${p.stock}개${p.id === restockCfg(cfg).productId ? ' (재고 없으면 자동 구매)' : ''}`);
    },
  },
  refunds: {
    desc: '최근 환불 목록 (days 기본 7)',
    async run(env, gid, a) {
      const days = Math.min(90, Math.max(1, parseInt(a.days, 10) || 7));
      const { results } = await env.DB.prepare(`SELECT r.order_id, r.amount, r.created_by, r.created_at, o.product_name, o.user_id FROM refunds r LEFT JOIN orders o ON o.id = r.order_id WHERE r.guild_id = ? AND r.created_at >= ? ORDER BY r.created_at DESC LIMIT 20`).bind(gid, dayStart(days - 1)).all();
      return results.map((r) => `주문 #${r.order_id} ${st(r.product_name)} ${won(r.amount)} · ${r.created_by === 'system' ? '자동 환불' : '관리자 환불'} · ${kdate(r.created_at)}`);
    },
  },
  pending_charges: {
    desc: '입금 대기 중이거나 만료된 충전 신청',
    async run(env, gid) {
      const { results } = await env.DB.prepare("SELECT c.id, c.depositor, c.amount, c.status, c.expires_at, p.name AS uname FROM charges c LEFT JOIN profiles p ON p.user_id = c.user_id WHERE c.guild_id = ? AND c.status IN ('pending', 'expired') ORDER BY c.id DESC LIMIT 15").bind(gid).all();
      return results.map((c) => `#${c.id} ${st(c.uname || '')} 입금자명 ${st(c.depositor)} ${won(c.amount)} · ${c.status === 'pending' && c.expires_at > now() ? '입금 대기' : '만료'}`);
    },
  },
  user: {
    desc: '고객 한 명 조회 (query: 디스코드 ID 또는 이름 일부)',
    async run(env, gid, a) {
      const q = st(a.query).slice(0, 40);
      if (!q) return '이름이나 ID가 필요해요';
      const id = /^\d{17,20}$/.test(q) ? q : (await env.DB.prepare('SELECT user_id FROM profiles WHERE name LIKE ? LIMIT 1').bind(`%${q}%`).first())?.user_id;
      if (!id) return '찾을 수 없어요';
      const u = await getUser(env, gid, id);
      const prof = await env.DB.prepare('SELECT name FROM profiles WHERE user_id = ?').bind(id).first();
      const orders = (await env.DB.prepare('SELECT id, product_name, total, created_at FROM orders WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 5').bind(gid, id).all()).results;
      const bl = await env.DB.prepare('SELECT reason FROM blacklist WHERE guild_id = ? AND user_id = ?').bind(gid, id).first();
      return { 이름: prof?.name || '-', ID: id, 잔액: won(u.balance), 누적충전: won(u.total_charged), 누적구매: won(u.total_spent), 블랙리스트: bl ? `예 (${bl.reason || '사유 없음'})` : '아니요', 최근주문: orders.map((o) => `#${o.id} ${o.product_name} ${won(o.total)} ${kdate(o.created_at)}`) };
    },
  },
  supplier: {
    desc: '공급처(킹콩) 잔액 · 처리 대기 주문 · 랜덤장식 원가와 마진',
    async run(env, gid) {
      const cfg = await getConfig(env, gid);
      const bal = await kk(env, 'GET', '/balance').then((r) => r.balance).catch(() => null);
      const pend = (await env.DB.prepare("SELECT COUNT(*) AS n FROM kv WHERE k LIKE 'kkp:%' OR k LIKE 'bst:%' OR k LIKE 'rsk:%'").first()).n;
      const cost = await supplyCost(env, gid).catch(() => null);
      const p = await targetProduct(env, gid, cfg);
      return { 공급처잔액: bal == null ? '확인 불가' : won(bal), 처리대기: `${pend}건`, 랜덤장식: p ? `판매가 ${won(p.price)} · 원가 ${cost == null ? '?' : won(cost)} · 개당 마진 ${cost == null ? '?' : won(p.price - cost)}` : '제품 없음' };
    },
  },
  resellers: {
    desc: '리셀러 현황 · API 매출',
    async run(env, gid) {
      const r = await env.DB.prepare("SELECT COUNT(*) AS n, SUM(status = 'active') AS a, SUM(status = 'pending') AS p FROM resellers WHERE guild_id = ?").bind(gid).first();
      const s = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(o.total), 0) AS sum FROM reseller_orders ro JOIN orders o ON o.id = ro.order_id WHERE o.guild_id = ?').bind(gid).first();
      return { 전체: r.n, 활성: r.a || 0, 검토대기: r.p || 0, API주문: s.n, API매출: won(s.sum) };
    },
  },
  reviews: {
    desc: '최근 후기 평균 별점 · 숨긴 후기',
    async run(env, gid) {
      const r = await env.DB.prepare('SELECT COUNT(*) AS n, AVG(stars) AS avg, SUM(hidden) AS h FROM reviews WHERE guild_id = ?').bind(gid).first();
      const low = (await env.DB.prepare('SELECT product_name, stars, content FROM reviews WHERE guild_id = ? AND stars <= 3 ORDER BY id DESC LIMIT 5').bind(gid).all()).results;
      return { 후기: r.n, 평균: r.avg ? Math.round(r.avg * 10) / 10 : '-', 숨김: r.h || 0, 낮은별점: low.map((x) => `${x.stars}점 ${x.product_name}: ${st(x.content).slice(0, 60)}`) };
    },
  },
};

/* ───────────── 바꾸는 작업 (제안 → 관리자가 실행) ───────────── */
const ACTIONS = {
  create_coupon: {
    desc: '쿠폰 만들기 {code(영문 대문자 · 숫자), type:"percent"|"amount", value, max_uses(0=무제한), days(유효 일수, 0=무기한), min_total}',
    check(a) {
      const code = String(a.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
      const type = a.type === 'amount' ? 'amount' : 'percent';
      const value = parseInt(a.value, 10), max = Math.max(0, parseInt(a.max_uses, 10) || 0), days = Math.max(0, parseInt(a.days, 10) || 0), min = Math.max(0, parseInt(a.min_total, 10) || 0);
      if (code.length < 3) return { error: '쿠폰 코드는 영문 · 숫자 3자 이상이에요' };
      if (!(value > 0) || (type === 'percent' && value > 90)) return { error: '할인 값을 확인해주세요 (퍼센트는 1~90)' };
      return { args: { code, type, value, max, days, min }, label: `쿠폰 ${code} · ${type === 'percent' ? `${value}%` : won(value)} 할인 · ${max ? `${max}장` : '무제한'} · ${days ? `${days}일` : '기한 없음'}${min ? ` · ${won(min)} 이상` : ''}` };
    },
    async run(env, gid, a) {
      const exists = await env.DB.prepare('SELECT 1 FROM coupons WHERE guild_id = ? AND code = ?').bind(gid, a.code).first();
      if (exists) return '이미 있는 쿠폰 코드예요';
      await env.DB.prepare('INSERT INTO coupons (guild_id, code, type, value, max_uses, per_user, used, expires_at, min_total, created_at) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?, ?)')
        .bind(gid, a.code, a.type, a.value, a.max, a.days ? now() + a.days * 86400 : null, a.min, now()).run();
      return `쿠폰 ${a.code}를 만들었어요`;
    },
  },
  set_notice: {
    desc: '공지 바꾸기 {text}',
    check(a) {
      const t = String(a.text || '').trim().slice(0, 2000);
      if (t.length < 2) return { error: '공지 내용이 비어 있어요' };
      return { args: { text: t }, label: `공지 변경: ${t.slice(0, 80)}${t.length > 80 ? '…' : ''}` };
    },
    async run(env, gid, a) { await setConfig(env, gid, (cf) => { cf.notice = a.text; }); return '공지를 바꿨어요'; },
  },
  restock_random: {
    desc: '랜덤장식 입고 (킹콩에서 구매 · 공급처 잔액 사용) {qty 1~100}',
    check(a) {
      const qty = parseInt(a.qty, 10);
      if (!(qty >= 1 && qty <= 100)) return { error: '수량은 1~100개예요' };
      return { args: { qty }, label: `랜덤장식 ${qty}개 입고 (공급처 잔액 사용)` };
    },
    async run(env, gid, a, actor) {
      const r = await startRestock(env, gid, actor, a.qty);
      if (r.error) return `입고 실패: ${r.error}`;
      await refreshPanels(env, gid, 'restock').catch(() => {});
      return `랜덤장식 ${a.qty}개 입고를 시작했어요 (공급가 ${won(r.rec.total)}) · 링크가 오면 자동으로 재고에 들어가요`;
    },
  },
};

function plannerPrompt() {
  return `너는 디스코드 상점 "A+ DECO" 관리자의 비서야. 관리자의 질문을 보고 어떤 도구를 쓸지 JSON으로만 정해.
[읽기 도구]
${Object.entries(TOOLS).map(([k, t]) => `- ${k}: ${t.desc}`).join('\n')}
[바꾸는 작업 — 관리자가 직접 요청했을 때만]
${Object.entries(ACTIONS).map(([k, t]) => `- ${k}: ${t.desc}`).join('\n')}
답 형식: {"tools":[{"name":"도구","args":{}}],"actions":[{"name":"작업","args":{}}]}
읽기 도구는 최대 3개. 필요 없으면 빈 배열. 바꾸는 작업은 관리자가 분명히 시킨 것만 넣어.`;
}

export async function assistant(env, gid, actor, question, history = []) {
  const q = String(question || '').trim().slice(0, 600);
  if (q.length < 2) return { error: '질문을 적어주세요' };
  const plan = await aiJSON(env, [{ role: 'system', content: plannerPrompt() }, ...history.slice(-4), { role: 'user', content: q }], { max: 400 }).catch(() => ({ tools: [] }));
  const results = {};
  for (const t of (plan.tools || []).slice(0, 3)) {
    const tool = TOOLS[t?.name];
    if (!tool) continue;
    try { results[t.name] = await tool.run(env, gid, t.args || {}); } catch (err) { results[t.name] = `오류: ${err.message}`; }
  }
  const proposals = [];
  for (const a of (plan.actions || []).slice(0, 2)) {
    const act = ACTIONS[a?.name];
    if (!act) continue;
    const c = act.check(a.args || {});
    if (c.error) { results[`${a.name} 확인`] = c.error; continue; }
    const id = randomKey(12);
    await kvSet(env, `aiprop:${id}`, JSON.stringify({ gid, actor, name: a.name, args: c.args, label: c.label }), 900);
    proposals.push({ id, label: c.label });
  }
  const answer = await aiText(env, [
    { role: 'system', content: `너는 상점 관리자의 비서야. 한국어 해요체로 짧고 정확하게 답해. 아래 [조회 결과]에 있는 숫자와 사실만 써. 결과에 없는 건 모른다고 해. ${proposals.length ? '바꾸는 작업은 아직 실행되지 않았고, 아래 "실행" 버튼을 눌러야 실행된다고 알려줘.' : ''}\n[조회 결과]\n${JSON.stringify(results, null, 1).slice(0, 6000)}\n${proposals.length ? `[실행 대기 중인 작업]\n${proposals.map((p) => `- ${p.label}`).join('\n')}` : ''}` },
    ...history.slice(-4),
    { role: 'user', content: q },
  ], { max: 600, temp: 0.2 });
  return { answer: answer.replace(/@(everyone|here)/gi, '@​$1').slice(0, 1800), proposals, used: Object.keys(results) };
}

export async function runProposal(env, gid, actor, id) {
  const raw = await kvGet(env, `aiprop:${id}`);
  if (!raw) return { error: '시간이 지났거나 이미 처리한 작업이에요' };
  const p = JSON.parse(raw);
  if (p.gid !== gid) return { error: '다른 서버의 작업이에요' };
  await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(`aiprop:${id}`).run();
  const res = await ACTIONS[p.name].run(env, gid, p.args, actor);
  await adminLog(env, await getConfig(env, gid), actor, 'AI 비서 작업 실행', `${esc(p.label)}\n-# ${esc(res)}`).catch(() => {});
  return { ok: true, message: res };
}

/* ───────────── 디스코드: /비서 ───────────── */
const askModal = () => modal('aia:m', 'AI 비서', input('q', '무엇을 알려드릴까요?', { style: 2, max: 600, placeholder: '예) 어제 매출 얼마야? / 재고 3개 이하 상품 / 주말 10% 쿠폰 100장 만들어줘' }));
export const cmdAssistant = () => askModal();

export async function handleAssistant(c) {
  const [ns, act, id] = c.args;
  const { env, gid } = c;
  if (ns === 'tka') { // 티켓 담당 역할도 사용
    const t = (await getConfig(env, gid)).ticket;
    if (!c.admin && !(t.role && c.member?.roles?.includes(t.role))) return reply(fail('관리자나 티켓 담당자만 사용할 수 있어요'));
    return handleTicketAI(c);
  }
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  if (act === 'ask') return askModal();
  if (act === 'm') {
    const q = String(c.fields.q || '');
    return c.defer(async () => {
      if (!env.AI) return msg(fail('AI를 쓸 수 없어요'));
      const r = await assistant(env, gid, c.uid, q).catch((err) => ({ error: `답을 만들지 못했어요 (${err.message})` }));
      if (r.error) return msg(fail(r.error, 'AI 비서'));
      return msg(container('sky',
        text(head('spark', 'AI 비서', esc(q.slice(0, 80)))),
        sep(),
        text(r.answer),
        r.proposals.length ? text('**실행 대기 중**\n' + r.proposals.map((p) => `> ${esc(p.label)}`).join('\n')) : null,
        r.used.length ? text(`-# 조회: ${r.used.join(' · ')}`) : null,
        ...r.proposals.map((p) => row(btn(`aia:ok:${p.id}`, `실행 · ${p.label}`.slice(0, 80), 'check', { style: 3 }), btn(`aia:no:${p.id}`, '취소', 'cross'))),
        row(btn('aia:ask', '이어서 묻기', 'chat')),
      ));
    }, { ephemeralNew: true });
  }
  if (act === 'ok') {
    const r = await runProposal(env, gid, c.uid, id);
    return update(r.error ? fail(r.error) : ok(r.message, 'AI 비서 · 실행 완료'));
  }
  if (act === 'no') {
    await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(`aiprop:${id}`).run();
    return update(ok('실행하지 않았어요', '취소'));
  }
  return null;
}

/* ───────────── AI 티켓 도우미 ───────────── */
const plain = (m) => [m.content, ...((m.embeds || []).map((e) => e.description || ''))].filter(Boolean).join(' ').trim();

export async function ticketInsight(env, gid, tk, messages) {
  const { customerFacts } = await import('./ai.js');
  const convo = messages.filter((m) => !m.author?.bot || plain(m)).slice(-40)
    .map((m) => `${m.author?.id === tk.user_id ? '고객' : m.author?.bot ? '봇' : '관리자'}: ${plain(m).slice(0, 400)}`).filter((l) => !l.endsWith(': ')).join('\n');
  const facts = await customerFacts(env, gid, tk.user_id, '고객');
  const v = await aiJSON(env, [
    { role: 'system', content: '너는 상점 고객 문의를 정리하는 도우미야. JSON으로만 답해.' },
    { role: 'user', content: `[문의 주제] ${tk.topic}\n[대화]\n${convo || '(아직 고객 메시지가 없거나 읽을 수 없음)'}\n[고객 데이터]\n${facts}\n\n답 형식: {"category":"충전|미지급|환불|상품 문의|기타","urgency":"높음|보통|낮음","summary":"문의 내용과 고객 데이터에서 확인된 사실 2~3문장","draft":"관리자가 고객에게 보낼 답변 초안 (해요체, 고객 데이터의 사실만, 환불 · 지급을 약속하지 말고 확인하겠다고)"}` },
  ], { max: 700 });
  return { category: String(v.category || '기타').slice(0, 10), urgency: String(v.urgency || '보통').slice(0, 4), summary: String(v.summary || '').slice(0, 600), draft: String(v.draft || '').slice(0, 1500), readable: !!convo };
}

async function handleTicketAI(c) {
  const [, act] = c.args;
  const { env, gid } = c;
  const tk = await env.DB.prepare("SELECT * FROM tickets WHERE channel_id = ? AND status = 'open'").bind(c.i.channel_id).first();
  if (!tk) return reply(fail('열린 티켓에서만 쓸 수 있어요'));
  const dk = `tka:${tk.channel_id}`;
  if (act === 'sum') {
    return c.defer(async () => {
      if (!env.AI) return msg(fail('AI를 쓸 수 없어요'));
      const { fetchAll } = await import('./ticket.js');
      const messages = await fetchAll(env, tk.channel_id, 200).catch(() => []);
      const r = await ticketInsight(env, gid, tk, messages).catch((err) => ({ error: err.message }));
      if (r.error) return msg(fail('요약을 만들지 못했어요'));
      await kvSet(env, dk, r.draft, 1800);
      return msg(container('sky',
        text(head('spark', 'AI 티켓 도우미', '관리자에게만 보여요')),
        sep(),
        text(rows([['분류', esc(r.category)], ['급한 정도', esc(r.urgency)]])),
        text(`**요약**\n${esc(r.summary)}`),
        text(`**답변 초안**\n> ${esc(r.draft).replace(/\n/g, '\n> ')}`),
        r.readable ? null : text('-# 고객 메시지 내용을 읽지 못했어요. 디스코드 개발자 포털 → Bot → Message Content Intent를 켜면 대화까지 보고 정리해요'),
        row(btn('tka:send', '초안 그대로 보내기', 'send', { style: 3 }), btn('tka:edit', '고쳐서 보내기', 'edit')),
      ));
    }, { ephemeralNew: true });
  }
  if (act === 'edit') {
    return modal('tka:em', '답변 보내기', input('t', '답변', { style: 2, max: 1800, value: (await kvGet(env, dk)) || '' }));
  }
  if (act === 'send' || act === 'em') {
    const t = act === 'em' ? String(c.fields.t || '').trim() : (await kvGet(env, dk)) || '';
    if (t.length < 2) return reply(fail('보낼 내용이 없어요'));
    await send(env, tk.channel_id, msg(container('sky', text(`${head('chat', '관리자 답변')}\n${esc(t)}`), text(`-# <@${c.uid}> · <t:${now()}:f>`)), { parse: [] }));
    await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(dk).run();
    return update(ok('티켓에 답변을 보냈어요'));
  }
  return null;
}

// 티켓을 닫을 때 로그에 넣을 한두 줄 요약
export async function ticketCloseSummary(env, gid, tk, messages) {
  if (!env.AI) return null;
  const convo = messages.filter((m) => plain(m)).slice(-60).map((m) => `${m.author?.id === tk.user_id ? '고객' : m.author?.bot ? '봇' : '관리자'}: ${plain(m).slice(0, 300)}`).join('\n');
  if (!convo) return null;
  const t = await aiText(env, [
    { role: 'system', content: '고객 문의 대화를 한국어 1~2문장으로 요약해. 무엇을 문의했고 어떻게 끝났는지. 개인정보 · 계좌 · 링크는 빼.' },
    { role: 'user', content: convo.slice(0, 8000) },
  ], { max: 160, temp: 0.2 });
  return t.replace(/discord\.gift\/\S+/gi, '').slice(0, 300) || null;
}

/* ───────────── AI 마케팅: 글 · 배너 이미지 · 올리기 ───────────── */
const KINDS = {
  notice: '서버 공지 (자판기 · 웹 상점 공지에 올라감)',
  sale: '할인 · 이벤트 홍보 글',
  new: '신상품 · 재입고 안내 글',
  partner: '파트너 서버들에 매일 오후 9시 올라가는 홍보 글',
  dm: '단골 손님에게 보낼 재구매 안내 DM',
};
export async function writeCopy(env, gid, kind, brief, tone) {
  const cfg = await getConfig(env, gid);
  const { products, onSale } = await import('./vending.js');
  const list = (await onSale(env, gid, await products(env, gid))).slice(0, 25).map((p) => `${p.name} ${p.kk || p.boost ? '' : won(p.price)}`.trim());
  const v = await aiJSON(env, [
    { role: 'system', content: '너는 디스코드 상점 "A+ DECO"의 마케팅 담당이야. 한국어로 짧고 세련되게 써. 과장 · 거짓 정보 · 없는 할인은 쓰지 마. JSON으로만 답해.' },
    { role: 'user', content: `[종류] ${KINDS[kind] || KINDS.notice}\n[요청] ${String(brief).slice(0, 600)}\n[톤] ${tone || '깔끔하고 친근하게'}\n[판매 중인 상품] ${list.join(' / ')}\n[웹 상점] ${env.PUBLIC_URL || ''}\n\n디스코드 마크다운(굵게 · 목록)을 쓸 수 있어. @everyone · @here 는 쓰지 마. 본문은 ${kind === 'dm' ? '3~4문장' : '4~8줄'}.\n답 형식: {"title":"제목 (20자 이내)","body":"본문","image_prompt":"이 글에 어울리는 배너 이미지 묘사 (영어, 글자 없이, 파스텔 · 미니멀 · 디스코드 분위기)"}` },
  ], { max: 900, temp: 0.6 });
  return { title: String(v.title || '').slice(0, 60), body: String(v.body || '').replace(/@(everyone|here)/gi, '@​$1').slice(0, 1800), imagePrompt: String(v.image_prompt || '').slice(0, 500) };
}

export async function makeBanner(env, prompt) {
  const { aiImage } = await import('./aikit.js');
  const p = `${String(prompt || 'soft pastel gradient abstract shapes').slice(0, 600)}, clean modern banner, soft lighting, high quality, no text, no letters, no watermark`;
  const b64 = await aiImage(env, p);
  const id = randomKey(16);
  await env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, ?)').bind(`aiimg:${id}`, b64, now() + 60 * 86400).run();
  return { id, url: `${(env.PUBLIC_URL || '').replace(/\/$/, '')}/img/ai/${id}.jpg` };
}

// /img/ai/{id}.jpg — 만든 배너를 디스코드 · 웹후크에서 쓸 수 있게
export async function serveAIImage(env, id) {
  if (!/^[A-Za-z0-9]{16}$/.test(id)) return null;
  const row = await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(`aiimg:${id}`).first();
  if (!row) return null;
  const bin = atob(row.v); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  const png = b[0] === 0x89 && b[1] === 0x50;
  return new Response(b, { headers: { 'content-type': png ? 'image/png' : 'image/jpeg', 'cache-control': 'public, max-age=604800' } });
}

export async function publish(env, gid, actor, { target, title, body, image, channel }) {
  const t = String(title || '').trim(), b = String(body || '').trim();
  if (b.length < 2) return { error: '본문이 비어 있어요' };
  if (image && !/^https:\/\//.test(image)) return { error: '이미지 주소가 올바르지 않아요' };
  const { gallery } = await import('./ui.js');
  if (target === 'notice') {
    await setConfig(env, gid, (cf) => { cf.notice = `${t ? `${t}\n` : ''}${b}`.slice(0, 2000); });
  } else if (target === 'partner') {
    await setConfig(env, gid, (cf) => { cf.partner = { ...(cf.partner || {}), content: `${t ? `**${t}**\n` : ''}${b}`.slice(0, 4000), image: image || '' }; });
  } else if (target === 'channel') {
    if (!/^\d{17,20}$/.test(String(channel || ''))) return { error: '채널을 골라주세요' };
    try {
      await send(env, channel, msg(container('blue', t ? text(`## ${esc(t)}`) : null, text(b), image ? gallery(image) : null), { parse: [] }));
    } catch (err) { return { error: `채널에 보내지 못했어요 (${err.status || err.message})` }; }
  } else return { error: '올릴 곳을 골라주세요' };
  await adminLog(env, await getConfig(env, gid), actor, 'AI 마케팅 글 올림 (웹)', `${{ notice: '공지', partner: '파트너 홍보 글', channel: `<#${channel}>` }[target]} · ${esc(t || b.slice(0, 40))}`).catch(() => {});
  return { ok: true };
}

export async function textChannels(env, gid) {
  const list = await rest(env, 'GET', `/guilds/${gid}/channels`).catch(() => []);
  return (list || []).filter((c) => c.type === 0 || c.type === 5).sort((a, b) => a.position - b.position).map((c) => ({ id: c.id, name: c.name }));
}
