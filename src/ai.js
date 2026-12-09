// AI 상담원 (오픈소스 모델 · Cloudflare Workers AI)
// 상점 정책 + 고객 본인의 주문 · 충전 · 잔액을 근거로 답해요. 환불 · 지급 · 잔액 변경은 하지 않고 관리자에게 넘겨요.
import { text, sep, container, row, btn, select, input, modal, reply, update, msg, fail, won, now, esc, head, rows } from './ui.js';
import { getConfig, setConfig, getUser, adminLog, kvGet, kvSet } from './store.js';
import { products, onSale } from './vending.js';
import { tiersOf, tierOf, nextTier, isBlacklisted } from './perks.js';
import { boostCfg, MONTHS } from './boost.js';
import { bannerCfg } from './banner.js';
import { resellerCfg } from './reseller.js';
import { markup as kkMarkup } from './kk.js';
import { legalCfg } from './legal.js';

export const MODELS = [
  ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'Llama 3.3 70B', '빠르고 무난해요 (추천)'],
  ['@cf/openai/gpt-oss-120b', 'gpt-oss 120B', '답이 자세해요 · 조금 느려요'],
  ['@cf/mistralai/mistral-small-3.1-24b-instruct', 'Mistral Small 3.1', '가벼워요'],
];
const ADEF = { on: true, model: MODELS[0][0], faq: '' };
export const aiCfg = (cfg) => ({ ...ADEF, ...(cfg.ai || {}) });
const HOURLY = 20; // 사람당 1시간 질문 수
const MAX_Q = 500;

const st = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const kst = (t) => new Date((t + 9 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ');

/* ───────────── 근거 자료 ───────────── */
async function storeFacts(env, gid, cfg) {
  const list = await onSale(env, gid, await products(env, gid));
  const b = boostCfg(cfg), bn = bannerCfg(cfg), rc = resellerCfg(cfg), lg = legalCfg(cfg), ai = aiCfg(cfg);
  const tiers = tiersOf(cfg);
  const prod = list.slice(0, 40).map((p) => `- ${st(p.name)} (${st(p.cat_name)}): ${p.kk ? '장식마다 다름 (공급가 + ' + won(kkMarkup(cfg)) + ')' : p.boost ? '기간 · 개수별' : won(p.price)} · ${p.kk ? '검색해서 구매' : p.banner ? '즉시 발급' : p.boost ? '서버 부스트' : p.auto ? (p.realStock > 0 ? `재고 ${p.realStock}개 · 없으면 주문 즉시 자동 구매` : '재고 없음 · 주문하면 자동 구매해서 전달') : p.stock > 0 ? `재고 ${p.stock}개` : '품절'}`);
  return [
    `상점 이름: A+ DECO (디스코드 자판기 + 웹 상점 ${env.PUBLIC_URL || ''})`,
    `문의: ${lg.contact}`,
    cfg.notice ? `공지: ${st(cfg.notice).slice(0, 400)}` : null,
    '',
    '[충전]',
    `- 디스코드 /자판기 → 충전 → 충전 신청(금액 · 입금자명) 또는 웹 상점 → 충전. 신청하면 입금할 계좌를 알려줘요 (신청 전에는 계좌를 보여주지 않아요).`,
    `- 신청 후 ${cfg.chargeExpire}분 안에 같은 이름 · 같은 금액으로 입금하면 자동으로 승인돼요. 이름이나 금액이 다르면 자동 승인이 안 되고 관리자가 확인해야 해요.`,
    `- 최소 ${won(cfg.minCharge)} · 최대 ${won(cfg.maxCharge)}. 첫 충전이 승인되면 입금자명이 고정되고, 변경은 관리자에게 요청해요.`,
    '',
    '[구매 · 전달]',
    '- 디스코드 /자판기 → 구매, 또는 웹 상점. 결제하면 잔액에서 바로 빠지고 상품은 DM과 구매 화면으로 받아요.',
    '- 받은 상품은 디스코드 /자판기 → 정보 → 구매 내역, 또는 웹 상점 → 내 정보 → 구매 내역에서 언제든 다시 볼 수 있어요. DM이 막혀 있어도 거기서 볼 수 있어요.',
    `- 선택장식 · 웹 장식 상점: 원하는 디스코드 장식 · 이름표 · 프로필 효과를 골라 사요. 가격은 공급가 + ${won(kkMarkup(cfg))}. 선물 링크로 받고, 링크를 열고 수락하면 적용돼요. 보통 몇 초~몇 분 안에 오고, 공급처에서 지급에 실패하면 자동으로 전액 환불돼요.`,
    `- 서버 부스트: ${MONTHS.map((m) => `${m}개월 개당 ${won(b.prices[m])}`).join(', ')}. 개수와 서버 초대 링크를 넣고 결제해요. 실패하면 자동 환불돼요.`,
    `- 상단배너: 30일 ${won(bn.price30)}, 영구 ${won(bn.pricePerm)}. 결제 후 DM의 '상단배너 등록하기'로 이모지와 서버명을 정해요. 30일권은 만료 7 · 3 · 1일 전에 알려주고 끝나면 채널이 삭제돼요.`,
    `- 리셀러: 월 ${won(rc.passPrice)} 이용권을 잔액으로 사면 API로 리셀러 가격에 자동 구매할 수 있어요 (/리셀러).`,
    '',
    '[회원 등급 · 할인] 누적 구매 금액 기준, 결제할 때 자동 적용 (선택장식 · 부스트 · 리셀러 이용권 제외)',
    ...(tiers.length ? tiers.map((t) => `- ${t.name}: 누적 구매 ${won(t.min)} 이상 · ${t.discount ? `${t.discount}% 할인` : '할인 없음'}`) : ['- 등급 없음']),
    '',
    '[환불 정책]',
    '- 선물 링크 · 코드처럼 전달과 동시에 쓸 수 있는 디지털 상품은 전달 후 청약철회가 제한돼요.',
    '- 전달된 상품이 작동하지 않으면 받은 날부터 7일 안에 문의하면 확인 후 교환하거나 잔액으로 환불해요.',
    '- 사용하지 않은 충전 잔액은 관리자에게 환불을 요청할 수 있어요. 이벤트 · 보상 잔액은 환불 대상이 아니에요.',
    '',
    '[판매 중인 상품]',
    ...(prod.length ? prod : ['- 없음']),
    ai.faq ? `\n[관리자 추가 안내]\n${ai.faq.slice(0, 2000)}` : null,
  ].filter((x) => x !== null).join('\n');
}

export async function customerFacts(env, gid, uid, name) {
  const cfg = await getConfig(env, gid);
  const u = await getUser(env, gid, uid);
  const t = tierOf(cfg, u.total_spent), nx = nextTier(cfg, u.total_spent);
  const [bl, charges, orders, reseller] = await Promise.all([
    isBlacklisted(env, gid, uid),
    env.DB.prepare('SELECT id, depositor, amount, status, created_at, expires_at FROM charges WHERE guild_id = ? AND user_id = ? ORDER BY id DESC LIMIT 5').bind(gid, uid).all(),
    env.DB.prepare(`SELECT o.id, o.product_name, o.qty, o.total, o.created_at, (SELECT COUNT(*) FROM stock s WHERE s.order_id = o.id) AS n,
        (SELECT amount FROM refunds r WHERE r.order_id = o.id) AS refunded FROM orders o WHERE o.guild_id = ? AND o.user_id = ? ORDER BY o.id DESC LIMIT 8`).bind(gid, uid).all(),
    env.DB.prepare('SELECT status FROM resellers WHERE guild_id = ? AND user_id = ?').bind(gid, uid).first(),
  ]);
  const pendKeys = new Set((await env.DB.prepare("SELECT k FROM kv WHERE k LIKE 'kkp:%' OR k LIKE 'bst:%' OR k LIKE 'rsk:%'").all()).results.map((x) => x.k));
  const CH = { pending: '입금 대기', approved: '승인 완료', rejected: '거절', canceled: '취소', expired: '만료' };
  const pending = charges.results.find((c) => c.status === 'pending' && c.expires_at > now());
  const ordLine = (o) => {
    const waiting = pendKeys.has(`kkp:${o.id}`) || pendKeys.has(`bst:${o.id}`) || pendKeys.has(`rsk:${gid}-order-${o.id}`);
    const state = o.refunded ? `환불됨 (${won(o.refunded)})` : waiting ? '공급처에서 준비 중 (자동으로 확인해서 오면 바로 DM · 실패하면 자동 환불)'
      : o.n >= o.qty ? `전달 완료 (${o.n}개)` : o.n > 0 ? `일부 전달 (${o.n}/${o.qty})` : /이용권|상단배너|부스트/.test(o.product_name) ? '처리 완료' : '전달 기록 없음 (관리자 확인 필요)';
    return `- 주문 #${o.id} ${st(o.product_name)} × ${o.qty} · ${won(o.total)} · 주문한 시각 ${kst(o.created_at)} (전달 시각은 기록 안 됨) · 상태: ${state}`;
  };
  return [
    `이름: ${st(name)}`,
    `지금 시각: ${kst(now())} (한국 시간)`,
    `잔액: ${won(u.balance)} · 누적 충전 ${won(u.total_charged)} · 누적 구매 ${won(u.total_spent)}`,
    `등급: ${t ? `${t.name} (${t.discount}% 할인)` : '없음'}${nx ? ` · 다음 등급 ${nx.name}까지 ${won(nx.min - u.total_spent)}` : ''}`,
    bl ? `이용 제한 중${bl.reason ? ` (사유: ${st(bl.reason)})` : ''} — 구매 · 충전이 막혀 있어요` : null,
    reseller ? `리셀러 상태: ${{ active: '이용 중', pending: '검토 중', expired: '만료', suspended: '이용 중지', rejected: '거절' }[reseller.status] || reseller.status}` : null,
    pending ? `진행 중인 충전 신청: #${pending.id} ${won(pending.amount)} · 입금자명 ${st(pending.depositor)} · ${kst(pending.expires_at)}까지 입금 · 입금 계좌 ${st(cfg.account.bank)} ${st(cfg.account.number)} (${st(cfg.account.holder)})` : '진행 중인 충전 신청: 없음',
    '최근 충전:',
    ...(charges.results.length ? charges.results.map((c) => `- 충전 #${c.id} ${won(c.amount)} · 입금자명 ${st(c.depositor)} · ${kst(c.created_at)} · ${CH[c.status === 'pending' && c.expires_at <= now() ? 'expired' : c.status] || c.status}`) : ['- 없음']),
    '최근 주문:',
    ...(orders.results.length ? orders.results.map(ordLine) : ['- 없음']),
  ].filter((x) => x !== null).join('\n');
}

function systemPrompt(store, customer) {
  return `너는 디스코드 상점 "A+ DECO"의 AI 상담원이야.

[규칙]
- 한국어 해요체로, 짧고 정확하게 답해 (보통 2~5문장, 필요하면 번호 목록).
- 아래 [상점 정보]와 [이 고객 정보]에 있는 사실만 근거로 말해. 거기에 없는 건 추측하지 말고 "정확한 확인은 관리자 문의 버튼을 눌러주세요"라고 안내해.
- 채널 이름, 기간, 금액, 정책, 처리 시간을 지어내지 마.
- 너는 환불 · 충전 승인 · 잔액 변경 · 상품 지급을 직접 할 수 없어. 그런 요청은 방법을 안내하거나 관리자 문의로 넘겨.
- 이 고객 말고 다른 사람의 정보는 말하지 마. 입금 계좌는 [이 고객 정보]에 진행 중인 충전 신청이 있을 때만 알려줘.
- 선물 링크 · 코드 자체는 말하지 말고, 구매 내역에서 확인하는 방법을 알려줘.
- 디스코드 마크다운(굵게, 목록)만 써. @everyone · @here · 멘션은 쓰지 마.
- 상점과 관계없는 질문에는 상점 관련 질문만 도와줄 수 있다고 짧게 답해.

[상점 정보]
${store}

[이 고객 정보]
${customer}`;
}

/* ───────────── 질문 → 답변 ───────────── */
export function cleanAnswer(s) {
  return String(s || '')
    .replace(/<\|[^|>]*\|>/g, '') // 모델 특수 토큰
    .replace(/(assistant|user|system)\s*(?=\n|$)/gi, '') // 줄 끝에 새어 나온 역할 이름
    .replace(/\n{3,}/g, '\n\n').replace(/@(everyone|here)/gi, '@​$1').replace(/<@[!&]?\d+>/g, '').replace(/discord\.gift\/\S+/gi, 'discord.gift/…').trim().slice(0, 1800);
}

export async function askAI(env, gid, user, history, question) {
  const cfg = await getConfig(env, gid);
  const ai = aiCfg(cfg);
  if (!ai.on) return { error: '지금은 AI 상담을 쓸 수 없어요. 문의하기로 관리자에게 물어봐주세요' };
  if (!env.AI) return { error: 'AI 상담이 준비되지 않았어요' };
  const q = String(question || '').trim().slice(0, MAX_Q);
  if (q.length < 2) return { error: '질문을 조금 더 자세히 적어주세요' };
  // 1시간에 20번까지
  const rk = `ai:rl:${gid}:${user.id}:${Math.floor(Date.now() / 3600000)}`;
  const used = parseInt((await kvGet(env, rk)) || '0', 10);
  if (used >= HOURLY) return { error: '질문이 너무 많아요. 잠시 후 다시 물어봐주세요' };
  await kvSet(env, rk, String(used + 1), 3700);
  const [store, customer] = await Promise.all([storeFacts(env, gid, cfg), customerFacts(env, gid, user.id, user.global_name || user.username || '')]);
  const msgs = [
    { role: 'system', content: systemPrompt(store, customer) },
    ...(history || []).slice(-6).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 1200) })),
    { role: 'user', content: q },
  ];
  let out;
  try {
    const r = await env.AI.run(ai.model, { messages: msgs, max_tokens: 700, temperature: 0.2 });
    out = r.response ?? r.choices?.[0]?.message?.content ?? '';
  } catch (err) {
    console.log('ai', err.message);
    return { error: 'AI가 지금 답하지 못했어요. 잠시 후 다시 시도하거나 관리자에게 문의해주세요' };
  }
  const answer = cleanAnswer(out) || '죄송해요, 답을 만들지 못했어요. 관리자 문의 버튼을 눌러주세요.';
  await env.DB.prepare("INSERT INTO kv (k, v, exp) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1").bind(`ai:count:${gid}:${new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)}`, now() + 8 * 86400).run();
  return { answer, question: q };
}

/* ───────────── 디스코드: /상담 ───────────── */
const histKey = (gid, uid) => `ai:hist:${gid}:${uid}`;
const askModal = (cont) => modal('ai:m', cont ? 'AI 상담 · 이어서 묻기' : 'AI 상담',
  input('q', '무엇을 도와드릴까요?', { style: 2, max: MAX_Q, min: 2, placeholder: '예) 충전했는데 잔액이 안 들어왔어요 / 주문한 장식이 아직 안 왔어요' }));

export async function cmdAsk(c) {
  if (!aiCfg(await getConfig(c.env, c.gid)).on) return reply(fail('지금은 AI 상담을 쓸 수 없어요'));
  return askModal(false);
}

function answerView(q, a, turns) {
  return container('blue',
    text(head('spark', 'AI 상담원', '답이 정확하지 않을 수 있어요 · 본인에게만 보여요')),
    sep(),
    text(`> ${esc(q).replace(/\n/g, '\n> ')}`),
    text(a),
    sep(),
    row(btn('ai:ask', '이어서 묻기', 'chat', { style: 1 }), btn('tk:open', '관리자 문의', 'ticket'), turns > 1 ? btn('ai:reset', '새 대화', 'clock') : null),
  );
}

export async function handleAI(c) {
  const [ns, act] = c.args;
  const { env, gid } = c;
  if (ns === 'ais') return handleAIAdmin(c);
  if (act === 'open') return cmdAsk(c);
  if (act === 'ask') return askModal(true);
  if (act === 'reset') {
    await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(histKey(gid, c.uid)).run();
    return askModal(false);
  }
  if (act === 'm') {
    const q = String(c.fields.q || '');
    return c.defer(async () => {
      const hist = JSON.parse((await kvGet(env, histKey(gid, c.uid))) || '[]');
      const r = await askAI(env, gid, c.user, hist, q);
      if (r.error) return msg(fail(r.error, 'AI 상담'));
      const next = [...hist, { role: 'user', content: r.question }, { role: 'assistant', content: r.answer }].slice(-6);
      await kvSet(env, histKey(gid, c.uid), JSON.stringify(next), 1800);
      return msg(answerView(r.question, r.answer, next.length / 2));
    }, { ephemeralNew: true });
  }
  return null;
}

/* ───────────── 관리자 설정 (자판기설정 → AI 상담원) ───────────── */
async function settingsView(c, note) {
  const cfg = await getConfig(c.env, c.gid);
  const ai = aiCfg(cfg);
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const cnt = parseInt((await kvGet(c.env, `ai:count:${c.gid}:${today}`)) || '0', 10);
  return update(container('sky',
    text(head('spark', 'AI 상담원', '오픈소스 모델 · Cloudflare Workers AI')),
    sep(),
    text(rows([
      ['상태', ai.on ? '켜짐' : '꺼짐'],
      ['모델', MODELS.find(([m]) => m === ai.model)?.[1] || ai.model],
      ['오늘 질문', `${cnt}건`],
      ['추가 안내', ai.faq ? `${ai.faq.length}자` : '없음'],
    ])),
    text('-# 상점 정책 · 상품 · 가격과 질문한 사람 본인의 잔액 · 충전 · 주문만 보고 답해요. 환불 · 지급 · 잔액 변경은 하지 않고 관리자 문의로 넘겨요'),
    note ? text(`-# ${note}`) : null,
    row(select('ais:model', '모델 선택', MODELS.map(([v, l, d]) => ({ label: l, value: v, description: d, default: v === ai.model })))),
    row(btn('ais:toggle', ai.on ? '끄기' : '켜기', ai.on ? 'cross' : 'check', { style: ai.on ? 4 : 3 }), btn('ais:faq', '추가 안내 작성', 'edit'), btn('vs:home', '자판기설정', 'back')),
  ));
}

async function handleAIAdmin(c) {
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  const [, act] = c.args;
  const { env, gid } = c;
  const save = async (patch, title, body) => {
    const cfg = await setConfig(env, gid, (cf) => { cf.ai = { ...aiCfg(cf), ...patch }; });
    await adminLog(env, cfg, c.uid, title, body).catch(() => {});
  };
  if (act === 'home') return settingsView(c);
  if (act === 'toggle') { const ai = aiCfg(await getConfig(env, gid)); await save({ on: !ai.on }, `AI 상담원 ${ai.on ? '끔' : '켬'}`); return settingsView(c); }
  if (act === 'model') {
    const m = c.values?.[0];
    if (!MODELS.some(([v]) => v === m)) return settingsView(c, '알 수 없는 모델이에요');
    await save({ model: m }, 'AI 상담원 모델 변경', MODELS.find(([v]) => v === m)[1]);
    return settingsView(c, '모델을 바꿨어요');
  }
  if (act === 'faq') {
    const ai = aiCfg(await getConfig(env, gid));
    return modal('ais:faqm', 'AI 추가 안내', input('faq', '상담원이 알아야 할 내용', { style: 2, max: 2000, required: false, value: ai.faq, placeholder: '예) 영업시간 10시~새벽 2시 · 문화상품권 충전은 받지 않아요 · 환불은 티켓으로만' }));
  }
  if (act === 'faqm') { await save({ faq: String(c.fields.faq || '').trim() }, 'AI 추가 안내 변경'); return settingsView(c, '저장했어요'); }
  return null;
}
