import { verifyRequest, rest } from './discord.js';
import { loadEmojis, setBase, reply, msg, fail, EMOJI_NAMES, EMOJI_PREFIX, baseUrl, V2, EPHEMERAL } from './ui.js';
import { kvSet, kvGet, adminLog, getConfig } from './store.js';
import { handleVending, cmdVending, cmdVendingSettings } from './vending.js';
import { handleCharge, handleDeposit, expireCharges } from './charge.js';
import { handleTicket, cmdTicketSettings } from './ticket.js';
import { handleCommunity, cmdWelcome, cmdVerifySettings } from './community.js';
import { handleExtra, cmdSuggest, cmdSuggestBan, cmdEmbed } from './extra.js';
import { handleLive, postPanel, cronPanels } from './live.js';
import { handleKK, cronKK, ensureKKProduct } from './kk.js';
import { handleInvite, cmdInvite, cronInvites } from './invite.js';
import { handleRandomBox, cmdRandomBox } from './randbox.js';
import { handleGuard, cmdGuard, cronGuard } from './guard.js';
import { cronAudit } from './audit.js';
import { cmdMBoost, handleMBoost, cronMBoost, cronBoostStock } from './mboost.js';
import { startRank, myRank, cronInvRank, adjustRank } from './invrank.js';
import { cmdChatEvent, handleChatEvent, cronChatEvent, cronChatVoice } from './chatevent.js';
import { cmdServerLog, handleServerLog, pruneMsgCache } from './serverlog.js';
import { cmdDataBackup, handleDataBackup, cronDataBackup, serveDownload, importUpload, makeBackup } from './databackup.js';
import { handleProfit } from './profit.js';
import { handleLegal, cmdTerms, legalPage } from './legal.js';
import { handleBanner, cronBanners } from './banner.js';
import { handleBoost, handleBoostAdmin, cmdBoost, cronBoost, ensureBoostProduct, BOOST_ON } from './boost.js';
import { handlePartner, cmdPartnerSettings, cronPartners } from './partner.js';
import { handleRestock, cronRestock, cronSupply, ensureBundleProduct, ensureNitroProduct, applyPriceChangeOnce } from './restock.js';
import { handleApi, docsPage, cmdReseller, handleResellerDiscord, cronResellers } from './reseller.js';
import { myTierView } from './perks.js';
import { handleAI, cmdAsk } from './ai.js';
import { indexDeco, cmdStylist, handleStylist } from './decoai.js';
import { handleAssistant, cmdAssistant, serveAIImage } from './aiadmin.js';
import { handlePerks, cmdGiveaway, cronGiveaways, sendRestockDMs, isBlacklisted, blockedView } from './perks.js';
import SCHEMA from './schema.js';
import ASSETS from './assets.js';

const MIME = { png: 'image/png', jpg: 'image/jpeg', apk: 'application/vnd.android.package-archive' };
function serveAsset(path) {
  const data = ASSETS[path];
  if (!data) return null;
  const ext = path.split('.').pop();
  const headers = { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'public, max-age=86400' };
  if (ext === 'apk') headers['content-disposition'] = `attachment; filename="${path.split('/').pop()}"`;
  return new Response(data, { headers });
}

// 움직이는 배너 GIF (KV BANNERS) · 디스코드가 자주 불러가서 엣지 캐시를 길게
async function serveBanner(env, path) {
  if (!env.BANNERS || !/^\/img\/[a-z_]+\.gif$/.test(path)) return null;
  const data = await env.BANNERS.get(path.slice(1), { type: 'arrayBuffer', cacheTtl: 86400 }).catch(() => null);
  return data ? new Response(data, { headers: { 'content-type': 'image/gif', 'cache-control': 'public, max-age=604800' } }) : null;
}

export { Gateway } from './gateway.js';
export { Store } from './db.js';
export { Vault } from './vault.js';
import { handleWeb } from './web.js';
import { withDB } from './db.js';

const MANAGE_GUILD = 0x20n, ADMINISTRATOR = 0x8n;
const ADMIN_PERM = String(MANAGE_GUILD);
const guildOnly = { default_member_permissions: ADMIN_PERM, contexts: [0], integration_types: [0] };
const TEXT_CH = [0, 5];

export const COMMANDS = [
  { name: '자판기', description: '이 채널에 자판기 패널을 생성해요', ...guildOnly },
  { name: '자판기설정', description: '로그채널 · 계좌 · 상품 · 기타 설정', ...guildOnly },
  { name: '티켓설정', description: '로그채널 · 주제 · 티켓 카테고리 설정 후 문의 패널 전송', ...guildOnly },
  {
    name: '환영채널', description: '입장 환영 메시지를 보낼 채널을 설정해요', ...guildOnly,
    options: [
      { type: 7, name: '채널', description: '환영 메시지를 보낼 채널', required: true, channel_types: TEXT_CH },
      { type: 7, name: '인증채널', description: '인증하는 채널', required: false, channel_types: TEXT_CH },
      { type: 7, name: '이용약관', description: '이용약관 채널', required: false, channel_types: TEXT_CH },
      { type: 3, name: '모양', description: '환영 이미지 모양', required: false, choices: [{ name: '가운데형', value: 'center' }, { name: '옆글자형', value: 'side' }, { name: '카드형', value: 'card' }] },
    ],
  },
  { name: '인증설정', description: '인증 역할 · 인증 로그채널 설정 후 인증 패널 전송', ...guildOnly },
  { name: '대기현황', description: '이 채널에 대기 현황 패널을 올려요 (10분마다 자동 갱신)', ...guildOnly },
  {
    name: '익명건의함', description: '이 채널에 익명 건의함 패널을 올려요', ...guildOnly,
    options: [{ type: 7, name: '받을채널', description: '건의가 도착할 관리자 채널', required: true, channel_types: TEXT_CH }],
  },
  {
    name: '템플릿', description: '상품 소개 패널을 이 채널에 올려요 (가격 실시간 갱신)', ...guildOnly,
    options: [{ type: 3, name: '상품', description: '소개할 상품', required: true, choices: [
      { name: '선택장식', value: 'kk' }, { name: '랜덤장식', value: 'rdeco' }, { name: '랜덤번들', value: 'rbundle' },
      { name: '니트로', value: 'nitro' }, { name: '서버 부스트', value: 'boost' },
    ] }],
  },
  { name: '재고상태', description: '이 채널에 제품별 재고 패널을 올려요 (3분마다 자동 갱신)', ...guildOnly },
  { name: '서버상태', description: '이 채널에 서버 상태 패널을 올려요 (웹서버 · 봇 · DB · 24시간 기록 · 5분마다 갱신)', ...guildOnly },
  { name: '구매랭킹', description: '이 채널에 구매 랭킹 패널을 올려요 (1시간마다 자동 갱신)', ...guildOnly },
  {
    name: '추첨', description: '이 채널에 추첨을 열어요 (마감되면 자동 추첨)', ...guildOnly,
    options: [
      { type: 3, name: '상품', description: '추첨 상품', required: true, max_length: 100 },
      { type: 4, name: '시간', description: '마감까지 시간 (분)', required: true, min_value: 1, max_value: 10080 },
      { type: 4, name: '당첨인원', description: '당첨 인원 (기본 1명)', required: false, min_value: 1, max_value: 20 },
      { type: 4, name: '잔액보상', description: '당첨자에게 지급할 잔액 (원)', required: false, min_value: 0, max_value: 10000000 },
    ],
  },
  { name: '이용약관', description: '이용약관 · 개인정보처리방침 링크 패널을 이 채널에 올려요', ...guildOnly },
  { name: '상단배너', description: '이 채널에 상단배너 가격 패널을 올려요 (모두에게 보여요 · 가격 바꾸면 자동 갱신)', ...guildOnly },
  { name: '파트너신청', description: '이 채널에 파트너 신청 패널을 올려요 (조건 표시 · 1시간마다 자동 갱신)', ...guildOnly },
  { name: '파트너설정', description: '파트너 신청 조건 · 로그 · 매일 오후 9시 홍보 글 · 웹후크 프로필 설정', ...guildOnly },
  { name: '입고패널', description: '이 채널에 랜덤장식 자동 입고 패널을 올려요 (관리자용)', ...guildOnly },
  { name: '리셀러', description: '리셀러 안내 · 이용권 구매 · API 키 발급 (관리자가 쓰면 모두가 보는 패널을 올려요)', contexts: [0], integration_types: [0] },
  { name: '역할혜택', description: '이 채널에 역할별 혜택(등급 · 할인) 패널을 올려요', ...guildOnly },
  { name: '상담', description: 'AI 상담원에게 충전 · 주문 · 상품을 물어봐요 (본인에게만 보여요)', contexts: [0], integration_types: [0] },
  { name: '스타일리스트', description: 'AI가 내 프로필 사진에 어울리는 디스코드 장식을 골라줘요 (본인에게만 보여요)', contexts: [0], integration_types: [0] },
  { name: '비서', description: 'AI 비서에게 매출 · 재고 · 고객 · 공급처를 물어보거나 작업을 맡겨요 (관리자)', ...guildOnly },
  ...(BOOST_ON ? [{ name: '부스트설정', description: '서버 부스트 계정 · 패키지 · 가격 설정 (자판기에서 판매)', ...guildOnly }] : []),
  { name: '로그설정', description: '메시지 수정 · 삭제 · 초대 · 입장 · 역할 등 서버 로그를 관리자 로그 채널로', ...guildOnly },
  {
    name: '초대랭킹', description: '지금부터 마감까지 초대 순위 패널을 올리고 마감되면 1 · 2 · 3등을 발표해요', ...guildOnly,
    options: [{ type: 3, name: '마감', description: '예) 2027/1/1 또는 2027/1/1 21:00 (한국 시간 · 날짜만 쓰면 그날 끝까지)', required: true, max_length: 20 }],
  },
  {
    name: '건의작성자밴', description: '익명 건의를 보낸 사람을 밴해요 (누구인지는 보여주지 않아요 · 관리자)', ...guildOnly,
    options: [{ type: 4, name: '번호', description: '익명 건의 번호 (예: 5)', required: true, min_value: 1 }, { type: 3, name: '사유', description: '밴 사유 (예: 욕설)', required: false, max_length: 200 }],
  },
  {
    name: '초대수조정', description: '진행 중인 초대 랭킹에서 한 사람의 초대 수를 정해요 (관리자)', ...guildOnly,
    options: [{ type: 6, name: '유저', description: '초대 수를 바꿀 사람', required: true }, { type: 4, name: '초대수', description: '바꿀 초대 수 (예: 19)', required: true, min_value: 0, max_value: 100000 }],
  },
  {
    name: '채팅이벤트', description: '기한까지 채팅·음성 XP 랭킹 (메시지 +50 · 음성 5분당 +60) · 기한 없이 쓰면 랭킹 패널을 올려요', ...guildOnly,
    options: [{ type: 3, name: '기한', description: '예) 2027/1/1 21:00 (한국 시간) · 비우면 현재 랭킹 패널을 올려요', required: false, max_length: 20 }],
  },
  { name: '부스트관리', description: '서버 부스트 대리 지급 · 주문 처리 · 부스트 로그', ...guildOnly },
  { name: '데이터백업', description: '손님 잔액 · 주문 · 충전 기록 등 운영 데이터 백업 · 복원 · 내려받기', ...guildOnly },
  { name: '차액계산기', description: '오늘 · 어제 판매 차액(매출 − 원가) 패널을 이 채널에 올려요 (10분마다 갱신)', ...guildOnly },
  { name: '서버보안', description: '서버 테러 방지 · 역할 · 채널 백업과 복구', ...guildOnly },
  { name: '랜덤박스', description: '하루 한 번 무료 랜덤박스 설정 · 패널 전송 · 로그 채널', ...guildOnly },
  { name: '초대이벤트', description: '초대 이벤트 설정 · 패널 전송 (N명 초대마다 랜덤 장식 지급)', ...guildOnly },
  { name: '임배드생성', description: '제목 · 내용 · 이미지 · 버튼을 넣어 원하는 채널에 전송해요', ...guildOnly },
];
const PUBLIC_COMMANDS = new Set(['리셀러', '상담', '스타일리스트']);
const BLOCKABLE = new Set(['vm', 'buy', 'kk', 'bst', 'inv', 'rk', 'chg', 'tk', 'sg']);

const json = (data, status = 200) => Response.json(data, { status });

function modalFields(data) {
  const out = {};
  const walk = (list) => {
    for (const comp of list || []) {
      if (comp.custom_id && (comp.value !== undefined || comp.values !== undefined)) out[comp.custom_id] = comp.value ?? comp.values;
      if (comp.component) walk([comp.component]);
      if (comp.components) walk(comp.components);
    }
  };
  walk(data?.components);
  return out;
}

function makeContext(i, env, ctx) {
  const user = i.member?.user || i.user;
  const perms = BigInt(i.member?.permissions || '0');
  const c = {
    i, env, ctx,
    gid: i.guild_id,
    uid: user?.id,
    user,
    member: i.member,
    admin: (perms & ADMINISTRATOR) === ADMINISTRATOR || (perms & MANAGE_GUILD) === MANAGE_GUILD,
    args: (i.data?.custom_id || '').split(':'),
    values: i.data?.values,
    fields: i.type === 5 ? modalFields(i.data) : {},
    api: (method, path, body, opt) => rest(env, method, path, body, opt),
  };
  // 3초 안에 끝나지 않는 작업: 먼저 응답하고 나중에 메시지 수정
  // pending: 버튼을 누르자마자 보여줄 화면 (결제 버튼 연타 방지 — 바로 '주문 생성 중'으로 바꿔요)
  c.defer = (work, { ephemeralNew = false, pending = null } = {}) => {
    ctx.waitUntil((async () => {
      let payload;
      try {
        payload = await work();
      } catch (err) {
        console.log('deferred error', err.stack || err.message);
        payload = msg(fail('잠시 후 다시 시도해주세요', '오류가 발생했어요'));
      }
      if (!payload) return; // 화면을 바꾸지 않음 (같은 주문이 이미 처리 중)
      const files = payload._files;
      delete payload._files;
      await rest(env, 'PATCH', `/webhooks/${env.DISCORD_APPLICATION_ID}/${i.token}/messages/@original`, payload, { auth: false, files })
        .catch((err) => console.log('edit original', err.message));
    })());
    const fresh = ephemeralNew || i.type === 2 || !i.message;
    if (pending && !fresh) return { type: 7, data: msg(pending) };
    return fresh ? { type: 5, data: { flags: 64 } } : { type: 6 };
  };
  return c;
}

async function route(i, env, ctx) {
  const c = makeContext(i, env, ctx);
  if (i.type === 2) {
    if (!c.gid) return reply(fail('서버에서만 사용할 수 있어요'));
    if (!c.admin && !PUBLIC_COMMANDS.has(i.data.name)) return reply(fail('관리자만 사용할 수 있어요'));
    switch (i.data.name) {
      case '자판기': return cmdVending(c);
      case '자판기설정': return cmdVendingSettings(c);
      case '티켓설정': return cmdTicketSettings(c);
      case '환영채널': return cmdWelcome(c);
      case '인증설정': return cmdVerifySettings(c);
      case '대기현황': return postPanel(c, 'queue');
      case '재고상태': return postPanel(c, 'stock');
      case '서버상태': return postPanel(c, 'status');
      case '템플릿': { const k = c.i.data.options?.find((o) => o.name === '상품')?.value; return postPanel(c, ['kk', 'rdeco', 'rbundle', 'nitro', 'boost'].includes(k) ? `tpl_${k}` : 'tpl_kk'); }
      case '구매랭킹': return postPanel(c, 'rank');
      case '익명건의함': return cmdSuggest(c);
      case '건의작성자밴': return cmdSuggestBan(c);
      case '임배드생성': return cmdEmbed(c);
      case '추첨': return cmdGiveaway(c);
      case '초대이벤트': return cmdInvite(c);
      case '랜덤박스': return cmdRandomBox(c);
      case '서버보안': return cmdGuard(c);
      case '차액계산기': return postPanel(c, 'profit');
      case '데이터백업': return cmdDataBackup(c);
      case '부스트관리': return cmdMBoost(c);
      case '초대랭킹': return startRank(c);
      case '초대수조정': return adjustRank(c);
      case '채팅이벤트': return cmdChatEvent(c);
      case '로그설정': return cmdServerLog(c);
      case '이용약관': return cmdTerms(c);
      case '상단배너': return postPanel(c, 'banner');
      case '부스트설정': return cmdBoost(c);
      case '파트너신청': return postPanel(c, 'partner');
      case '입고패널': return postPanel(c, 'restock');
      case '역할혜택': return postPanel(c, 'tiers');
      case '상담': return cmdAsk(c);
      case '비서': return cmdAssistant(c);
      case '스타일리스트': return cmdStylist(c);
      case '리셀러': return c.admin ? postPanel(c, 'reseller') : cmdReseller(c);
      case '파트너설정': return cmdPartnerSettings(c);
    }
    return reply(fail('알 수 없는 명령어예요'));
  }
  if (c.args[0] === 'vs' && c.args[1] === 'menu' && c.values?.[0]) { // 자판기설정 드롭다운 → 해당 메뉴로
    c.args = String(c.values[0]).split(':');
    c.values = undefined;
  }
  const ns = c.args[0];
  if (!c.gid && ns !== 'rv' && ns !== 'bn' && ns !== 'pt') return reply(fail('서버에서만 사용할 수 있어요'));
  const handlers = {
    vm: handleVending, buy: handleVending, kk: handleKK, rv: handleVending, vs: handleVending,
    chg: handleCharge, adm: handleCharge,
    ts: handleTicket, tk: handleTicket,
    vfs: handleCommunity, vf: handleCommunity,
    q: handleExtra, sg: handleExtra, emb: handleExtra, live: handleLive,
    pk: handlePerks, gw: handlePerks, inv: handleInvite, invs: handleInvite, rb: handleRandomBox, rbs: handleRandomBox, grd: handleGuard, pf: handleProfit, dbk: handleDataBackup, mb: handleMBoost, mbs: handleMBoost, slog: handleServerLog, ir: (c) => (c.args[1] === 'me' ? myRank(c) : null), ce: handleChatEvent,
    lg: handleLegal, bn: handleBanner, bnp: handleBanner, bns: handleBanner, bst: handleBoost, bsts: handleBoostAdmin, pt: handlePartner, pts: handlePartner, rs: handleRestock, rk: handleResellerDiscord, ai: handleAI, ais: handleAI, aia: handleAssistant, tka: handleAssistant, sty: handleStylist, tr: (c) => (c.args[1] === 'me' ? myTierView(c) : null),
  };
  // 블랙리스트: 구매 · 충전 · 티켓 · 건의 이용 제한 (추첨은 참여 시 따로 검사)
  if (BLOCKABLE.has(ns) && !c.admin) {
    const bl = await isBlacklisted(env, c.gid, c.uid);
    if (bl) return blockedView(bl);
  }
  const res = handlers[ns] ? await handlers[ns](c) : null;
  if (res?._followup) { // 응답 후 본인에게만 보이는 안내 추가
    const fu = res._followup;
    delete res._followup;
    ctx.waitUntil(rest(env, 'POST', `/webhooks/${env.DISCORD_APPLICATION_ID}/${i.token}`, { flags: V2 | EPHEMERAL, components: [fu], allowed_mentions: { parse: [] } }, { auth: false }).catch(() => {}));
  }
  return res || reply(fail('만료된 버튼이에요. 다시 열어주세요'));
}

// Public Key: 비밀값이 없으면 /setup 에서 봇 토큰으로 조회해 저장한 값 사용
let PUBKEY = null;
async function publicKey(env) {
  if (env.DISCORD_PUBLIC_KEY) return env.DISCORD_PUBLIC_KEY;
  if (!PUBKEY) PUBKEY = await kvGet(env, 'public_key');
  return PUBKEY;
}

async function recordError(env, where, err) {
  try {
    const list = JSON.parse((await kvGet(env, 'errors')) || '[]');
    list.unshift({ t: new Date().toISOString(), where, err: String(err.stack || err.message).slice(0, 1500) });
    await kvSet(env, 'errors', JSON.stringify(list.slice(0, 15)));
  } catch { /* noop */ }
}

// 최근 오류 기록 보기 (SETUP_KEY 필요)
async function errorsView(request, env) {
  const url = new URL(request.url);
  if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
  return json(JSON.parse((await kvGet(env, 'errors')) || '[]'));
}

// 읽기 전용 점검: 처리 대기 중인 주문 · 최근 주문 (SETUP_KEY 필요, 토큰 · 선물 링크는 숨김)
async function diagView(request, env) {
  const url = new URL(request.url);
  if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
  const mask = (v) => String(v || '').replace(/(discord\.gift\/)[\w-]+/g, '$1***');
  const { results: pend } = await env.DB.prepare("SELECT k, v FROM kv WHERE k LIKE 'kkp:%' OR k LIKE 'bst:%' OR k LIKE 'rsk:%'").all();
  const { results: orders } = await env.DB.prepare(`SELECT o.id, o.user_id, o.product_id, o.product_name, o.qty, o.total, o.created_at,
      (SELECT COUNT(*) FROM stock s WHERE s.order_id = o.id) AS delivered, (SELECT amount FROM refunds r WHERE r.order_id = o.id) AS refunded
    FROM orders o ORDER BY o.id DESC LIMIT 15`).all();
  const aiIdx = await env.DB.prepare('SELECT COUNT(*) AS n FROM deco_ai WHERE vec IS NOT NULL').first().catch(() => ({ n: 0 }));
  const aiSample = (await env.DB.prepare('SELECT name, name_ko, tags FROM deco_ai ORDER BY updated_at DESC LIMIT 6').all().catch(() => ({ results: [] }))).results;
  const boostAcc = (await env.DB.prepare('SELECT guild_id, months, status, COUNT(*) AS n FROM boost_accounts GROUP BY guild_id, months, status').all().catch((e) => ({ results: [{ err: e.message }] }))).results;
  const boostOld = (await env.DB.prepare('SELECT guild_id, status, COUNT(*) AS n FROM boost_tokens GROUP BY guild_id, status').all().catch((e) => ({ results: [{ err: e.message }] }))).results;
  const bcfg = JSON.parse((await env.DB.prepare('SELECT data FROM guild_config WHERE guild_id = ?').bind(env.WEB_GUILD_ID).first())?.data || '{}').boost || null;
  return json({
    now: Math.floor(Date.now() / 1000),
    boost: { accounts: boostAcc, oldTable: boostOld, cfg: bcfg },
    gatewayMessageIntent: { refused: !!(await env.DB.prepare("SELECT 1 AS x FROM kv WHERE k = 'gw:nomsg'").first()), lastContent: Number((await env.DB.prepare("SELECT v FROM kv WHERE k = 'gw:content'").first())?.v || 0), lastEmpty: Number((await env.DB.prepare("SELECT v FROM kv WHERE k = 'gw:empty'").first())?.v || 0) },
    priceChange: await env.DB.prepare("SELECT v FROM kv WHERE k = 'mig:price:20261206'").first().then((r) => (r ? JSON.parse(r.v) : null)).catch(() => null),
    randomDeco: await (async () => { const c = JSON.parse((await env.DB.prepare('SELECT data FROM guild_config WHERE guild_id = ?').bind(env.WEB_GUILD_ID).first())?.data || '{}'); return { cfg: c.restock || null, product: c.restock?.productId ? await env.DB.prepare('SELECT id, name, price FROM products WHERE id = ?').bind(c.restock.productId).first() : null }; })().catch((e) => ({ err: e.message })),
    nitro: await (async () => { const n = JSON.parse((await env.DB.prepare('SELECT data FROM guild_config WHERE guild_id = ?').bind(env.WEB_GUILD_ID).first())?.data || '{}').nitro || null; return { cfg: n, product: n?.productId ? await env.DB.prepare('SELECT p.id, p.name, p.price, c.name AS cat FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?').bind(n.productId).first() : null }; })().catch((e) => ({ err: e.message })),
    bundle: await (async () => { const b = JSON.parse((await env.DB.prepare('SELECT data FROM guild_config WHERE guild_id = ?').bind(env.WEB_GUILD_ID).first())?.data || '{}').bundle || null; return { cfg: b, product: b?.productId ? await env.DB.prepare('SELECT p.id, p.name, p.price, c.name AS cat FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?').bind(b.productId).first() : null }; })().catch((e) => ({ err: e.message })),
    decoIndex: { done: aiIdx?.n || 0, sample: aiSample },
    pending: pend.map((x) => { const r = JSON.parse(x.v); return { key: x.k, oid: r.oid, kid: r.kid, name: r.name, kind: r.kind, status: r.status, at: r.at, late: r.late, uid: r.uid }; }),
    orders: orders.map((o) => ({ ...o, product_name: mask(o.product_name) })),
  });
}

async function interactions(request, env, ctx) {
  const key = await publicKey(env);
  if (!key) return new Response('run /setup first', { status: 503 });
  const body = await verifyRequest(request, key);
  if (body === null) return new Response('invalid signature', { status: 401 });
  const i = JSON.parse(body);
  if (i.type === 1) return json({ type: 1 });
  setBase(new URL(request.url).origin);
  await loadEmojis(env);
  try {
    const out = await route(i, env, ctx);
    const { withNames } = await import('./names.js');
    // 3초 안에 답해야 해서 이름 찾기는 최대 1.2초만 (넘으면 멘션 그대로)
    const named = await Promise.race([withNames(env, out, i.guild_id).catch(() => out), new Promise((r) => setTimeout(() => r(out), 1200))]);
    return json(named);
  } catch (err) {
    console.log('interaction error', err.stack || err.message);
    await recordError(env, i.data?.custom_id || i.data?.name, err);
    return json(reply(fail('잠시 후 다시 시도해주세요', '오류가 발생했어요')));
  }
}

/* ───────────── /setup : DB 생성 · 명령어 등록 · 이모지 업로드 ───────────── */
function b64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// Client Secret 입력 폼: /setup/secret?key=SETUP_KEY (값은 워커 저장소에만 저장)
export async function clientSecret(env) {
  return env.DISCORD_CLIENT_SECRET || kvGet(env, 'oauth_client_secret');
}
async function secretForm(request, env) {
  const url = new URL(request.url);
  if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
  let note = '', ok = false;
  if (request.method === 'POST') {
    const form = await request.formData();
    const secret = String(form.get('secret') || '').trim();
    const res = await fetch('https://discord.com/api/v10/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + btoa(`${env.DISCORD_APPLICATION_ID}:${secret}`) },
      body: 'grant_type=client_credentials&scope=identify',
    });
    if (secret && res.ok) {
      await kvSet(env, 'oauth_client_secret', secret);
      ok = true;
      note = '저장했어요. 디스코드에서 확인된 올바른 값이에요.';
    } else {
      note = '디스코드에서 확인되지 않은 값이에요. 다시 복사해서 넣어주세요.';
    }
  }
  const has = !!(await clientSecret(env));
  const redirect = `${url.origin}/auth/callback`;
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>A+ DECO · Client Secret</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Pretendard,-apple-system,system-ui,sans-serif;
background:radial-gradient(60% 60% at 0% 0%,#cfe9ff,transparent 60%),radial-gradient(60% 60% at 100% 100%,#7fb3ff,transparent 60%),linear-gradient(120deg,#5aa8ff,#1d4ff0 55%,#3a7bff);padding:20px}
.card{width:100%;max-width:440px;background:rgba(255,255,255,.82);backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,.9);border-radius:24px;padding:28px;box-shadow:0 24px 60px rgba(10,40,160,.35)}
.over{font-size:12px;font-weight:700;letter-spacing:.3em;color:#3a63f5}h1{margin:8px 0 6px;font-size:24px;color:#0f1c4d}p{margin:0 0 18px;color:#4a5680;font-size:14px;line-height:1.6}
input{width:100%;padding:14px 16px;border-radius:14px;border:1.5px solid #d6e0ff;font-size:15px;background:#fff;outline:none}input:focus{border-color:#3a63f5;box-shadow:0 0 0 4px rgba(58,99,245,.15)}
button{width:100%;margin-top:12px;padding:14px;border:0;border-radius:14px;background:linear-gradient(135deg,#4f8dff,#2448e8);color:#fff;font-weight:700;font-size:15px;cursor:pointer}
.note{margin-top:14px;padding:12px 14px;border-radius:12px;font-size:14px}.ok{background:#e3f8ee;color:#1f7a57}.bad{background:#ffe8ec;color:#b3264a}
.st{display:inline-block;margin-bottom:14px;padding:5px 10px;border-radius:99px;font-size:12px;font-weight:700}.on{background:#e3f8ee;color:#1f7a57}.off{background:#eef2ff;color:#3a63f5}
code{display:block;margin-top:6px;padding:10px 12px;background:#f1f5ff;border-radius:10px;font-size:12.5px;word-break:break-all;color:#2448e8}</style></head><body>
<form class="card" method="post"><div class="over">A+ DECO</div><h1>Client Secret 등록</h1>
<span class="st ${has ? 'on' : 'off'}">${has ? '● 등록됨' : '○ 아직 없음'}</span>
<p>개발자 포털 → A+ DECO → OAuth2 → Client Secret 을 붙여 넣어주세요. 값은 봇 서버에만 저장돼요.</p>
<input name="secret" type="password" placeholder="Client Secret" autocomplete="off" required>
<button type="submit">확인 후 저장</button>
${note ? `<div class="note ${ok ? 'ok' : 'bad'}">${note}</div>` : ''}
<p style="margin-top:18px;font-size:13px">같은 OAuth2 화면의 <b>Redirects</b> 에 이 주소도 추가해 주세요<code>${redirect}</code></p></form></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

// 서버(길드) 이모지 업로드: /guild-emojis?key=SETUP_KEY (서버 목록) · &guild=ID (업로드)
async function guildEmojis(request, env) {
  const url = new URL(request.url);
  if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
  const gid = url.searchParams.get('guild');
  if (!gid) {
    const guilds = await rest(env, 'GET', '/users/@me/guilds');
    return json(guilds.map((g) => ({ id: g.id, name: g.name })));
  }
  const guild = await rest(env, 'GET', `/guilds/${gid}`);
  const limit = [50, 100, 150, 250][guild.premium_tier || 0];
  const existing = await rest(env, 'GET', `/guilds/${gid}/emojis`);
  const names = new Set(existing.map((x) => x.name));
  const free = limit - existing.filter((x) => !x.animated).length;
  const todo = EMOJI_NAMES.filter((n) => !names.has(`deco_${n}`));
  const out = { guild: guild.name, slots: limit, free, remaining: todo.length, uploaded: [], errors: [] };
  for (const n of todo.slice(0, Math.min(8, Math.max(0, free)))) {
    const png = serveAsset(`/emoji/${n}.png`);
    try {
      await rest(env, 'POST', `/guilds/${gid}/emojis`, { name: `deco_${n}`, image: `data:image/png;base64,${b64(await png.arrayBuffer())}` }, { reason: 'A+ DECO 이모지' });
      out.uploaded.push(n);
    } catch (err) {
      out.errors.push(`${n}: ${err.status} ${JSON.stringify(err.data).slice(0, 120)}`);
      if (err.status === 429) break;
    }
  }
  out.remaining -= out.uploaded.length;
  return json(out);
}

async function setup(request, env) {
  const url = new URL(request.url);
  if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
  const log = [];
  const stmts = SCHEMA.split(';').map((s) => s.trim()).filter(Boolean);
  await env.DB.batch(stmts.map((s) => env.DB.prepare(s)));
  log.push(`DB 테이블 ${stmts.length}개 확인`);

  await kvSet(env, 'base', url.origin);
  const app = await rest(env, 'GET', '/applications/@me');
  await kvSet(env, 'public_key', app.verify_key);
  PUBKEY = app.verify_key;
  log.push(`봇 확인: ${app.name} (${app.id})`);
  const cb = `${url.origin}/auth/callback`;
  log.push((app.redirect_uris || []).includes(cb) ? `웹 로그인 Redirect 등록됨: ${cb}` : `웹 로그인 Redirect 미등록 (개발자 포털 OAuth2 → Redirects 에 추가): ${cb}`);

  const n = await syncCommands(env);
  log.push(n ? `명령어 ${n}개 등록` : `명령어 ${COMMANDS.length}개 이미 등록됨`);

  const existing = (await rest(env, 'GET', `/applications/${env.DISCORD_APPLICATION_ID}/emojis`)).items || [];
  const have = new Map(existing.map((x) => [x.name, x.id]));
  let uploaded = 0;
  const P = EMOJI_PREFIX;
  const missing = EMOJI_NAMES.filter((n) => !have.has(`${P}${n}`));
  for (const n of missing.slice(0, 13)) { // 요청 수 제한 때문에 한 번에 13개씩
    const png = serveAsset(`/emoji/${n}.png`);
    if (!png) { log.push(`이모지 파일 없음: ${n}`); continue; }
    const em = await rest(env, 'POST', `/applications/${env.DISCORD_APPLICATION_ID}/emojis`, {
      name: `${P}${n}`, image: `data:image/png;base64,${b64(await png.arrayBuffer())}`,
    });
    have.set(em.name, em.id);
    uploaded++;
  }
  const rows = EMOJI_NAMES.filter((n) => have.has(`${P}${n}`)).map((n) =>
    env.DB.prepare('INSERT INTO app_emojis (name, id) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET id = excluded.id').bind(n, have.get(`${P}${n}`)));
  if (rows.length) await env.DB.batch(rows);
  await loadEmojis(env, true);
  const remain = EMOJI_NAMES.length - rows.length;
  log.push(`이모지 ${uploaded}개 업로드 · ${rows.length}/${EMOJI_NAMES.length} 준비됨`);
  // 새 이모지가 다 올라가면 이전 버전 이모지 정리
  if (!remain) {
    const old = existing.filter((x) => /^(deco|dc\d*)_/.test(x.name) && !x.name.startsWith(P)).slice(0, 15);
    for (const x of old) await rest(env, 'DELETE', `/applications/${env.DISCORD_APPLICATION_ID}/emojis/${x.id}`).catch(() => {});
    if (old.length) log.push(`이전 이모지 ${old.length}개 정리`);
  }

  const gw = await env.GATEWAY.get(env.GATEWAY.idFromName('main')).fetch('https://gateway/reset').then((r) => r.json()).catch((err) => ({ error: err.message }));
  log.push(`게이트웨이 ${JSON.stringify(gw)}`);

  const endpoint = `${url.origin}/interactions`;
  if (app.interactions_endpoint_url !== endpoint) {
    try {
      await rest(env, 'PATCH', '/applications/@me', { interactions_endpoint_url: endpoint });
      log.push(`Interactions Endpoint 등록: ${endpoint}`);
    } catch (err) {
      log.push(`Interactions Endpoint 등록 실패 (개발자 포털에서 직접 입력): ${err.message}`);
    }
  } else log.push('Interactions Endpoint 이미 등록됨');

  const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>A+ DECO setup</title><body style="font-family:system-ui;background:#fff6fa;color:#6b3a55;padding:32px;max-width:640px;margin:auto">
<h2>🎀 A+ DECO 설정</h2><ul>${log.map((l) => `<li>${l.replace(/</g, '&lt;')}</li>`).join('')}</ul>
${remain > 0 ? `<p><b>이모지 ${remain}개가 남았어요. 이 페이지를 새로고침하세요.</b></p>` : '<p><b>모든 준비가 끝났어요 ✨</b></p>'}
<p style="opacity:.7">Interactions Endpoint URL: <code>${url.origin}/interactions</code></p></body>`;
  return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

// 보안 헤더: 모든 응답에 MIME 추측 금지 · HTML은 다른 사이트에 끼워 넣기 금지 · HTTPS 고정 · 주소 노출 최소화
function secure(res) {
  if (!res || res.status === 101 || res.webSocket) return res;
  const r = new Response(res.body, res);
  r.headers.set('x-content-type-options', 'nosniff');
  r.headers.set('strict-transport-security', 'max-age=31536000');
  if ((r.headers.get('content-type') || '').includes('text/html')) {
    if (!r.headers.has('x-frame-options')) r.headers.set('x-frame-options', 'DENY');
    r.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  }
  return r;
}
// 명령어는 바뀌었을 때만 등록 (반복 등록하면 디스코드 횟수 제한에 걸려요) · /setup 과 크론(배포 뒤 자동)에서 불러요
async function syncCommands(env) {
  const cmdSig = JSON.stringify(COMMANDS);
  if ((await kvGet(env, 'commands_sig')) === cmdSig) return 0;
  const cmds = await rest(env, 'PUT', `/applications/${env.DISCORD_APPLICATION_ID}/commands`, COMMANDS);
  await kvSet(env, 'commands_sig', cmdSig);
  return cmds.length;
}
// 관리 키 비교 (길이 · 내용 노출 없는 비교)
export function keyOk(env, given) {
  const a = new TextEncoder().encode(String(env.SETUP_KEY || '')), b = new TextEncoder().encode(String(given || ''));
  if (!a.length || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

const handler = {
  async fetch(request, env, ctx) {
    return secure(await handler.route(request, env, ctx));
  },
  async route(request, env, ctx) {
    env = withDB(env);
    const url = new URL(request.url);
    if (url.pathname === '/interactions' && request.method === 'POST') return interactions(request, env, ctx);
    if (url.pathname === '/api/deposit' || url.pathname === '/api/ping') {
      setBase(url.origin);
      await loadEmojis(env);
      return handleDeposit(request, env);
    }
    if (url.pathname === '/setup/secret') return secretForm(request, env);
    if (url.pathname === '/setup') {
      return setup(request, env).catch((err) => new Response(`setup error: ${err.message}\n새로고침해서 다시 시도하세요`, { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } }));
    }
    if (url.pathname === '/errors') return errorsView(request, env);
    if (url.pathname.startsWith('/backup/dl/')) return serveDownload(env, url.pathname.slice(11));
    if (url.pathname === '/backup/now') { if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 }); return json(await makeBackup(env, env.WEB_GUILD_ID, 'setup').catch((e) => ({ error: e.message }))); }
    if (url.pathname === '/backup/import' && request.method === 'POST') { if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 }); return importUpload(request, env); }
    if (url.pathname === '/diag') return diagView(request, env);
    if (url.pathname === '/diag/stock-add' && request.method === 'POST') { // 재고 직접 넣기 (관리 키 필요)
      if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
      const b = await request.json().catch(() => ({}));
      const pid = parseInt(b.pid, 10), content = String(b.content || '').trim();
      const p = await env.DB.prepare('SELECT id, name FROM products WHERE id = ?').bind(pid).first();
      if (!p || !content) return json({ ok: false, error: '제품 · 내용을 확인해주세요' }, 400);
      if (await env.DB.prepare('SELECT 1 AS x FROM stock WHERE product_id = ? AND content = ? AND order_id IS NULL').bind(pid, content).first()) return json({ ok: false, error: '이미 재고에 있어요' }, 400);
      await env.DB.prepare('INSERT INTO stock (product_id, content) VALUES (?, ?)').bind(pid, content).run();
      const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM stock WHERE product_id = ? AND order_id IS NULL').bind(pid).first()).n;
      await adminLog(env, await getConfig(env, env.WEB_GUILD_ID), null, '재고 직접 추가', `${p.name} +1 · 남은 재고 ${n}개`).catch(() => {});
      return json({ ok: true, product: p.name, stock: n });
    }
    if (url.pathname === '/diag/order') { // 주문 하나의 지급 내용 (관리 키 필요)
      if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
      const id = parseInt(url.searchParams.get('id'), 10);
      const o = await env.DB.prepare('SELECT id, user_id, product_name, qty, total, created_at FROM orders WHERE id = ?').bind(id).first();
      const { results } = await env.DB.prepare('SELECT content FROM stock WHERE order_id = ? ORDER BY id').bind(id).all();
      return json({ order: o, items: results.map((r) => r.content) });
    }
    if (url.pathname === '/diag/welcome.png') { // 환영 이미지 미리보기 (관리 키 필요)
      if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
      const { welcomeImage } = await import('./community.js');
      const { withDB } = await import('./db.js');
      const u = await rest(env, 'GET', `/users/${url.searchParams.get('uid') || '@me'}`).catch(() => ({ id: '0', username: '새 멤버' }));
      const pic = await welcomeImage(withDB(env), u, +(url.searchParams.get('n') || 128), url.searchParams.get('style') || 'side');
      return pic ? new Response(pic, { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } }) : json({ error: '이미지를 못 만들었어요' }, 500);
    }
    if (url.pathname === '/diag/shop-banner.png') { // 자판기 배너 (실제 장식 · 관리 키 필요) → public/img/shop.jpg 로 저장해서 써요
      if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
      if (!env.IMG) return json({ error: 'IMG 없음' }, 500);
      const { welcomeDecos } = await import('./community.js');
      const { withDB } = await import('./db.js');
      const decos = [...await welcomeDecos(withDB(env)), ...await welcomeDecos(withDB(env))].filter((u, i, a) => a.indexOf(u) === i).slice(0, 16); // 받다가 빠지는 그림이 있어도 10자리가 다 차게 넉넉히
      const r = await env.IMG.fetch('https://img/shop-banner', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decos }) });
      return new Response(r.body, { status: r.status, headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/diag/shop.gif') { // 자판기 배너 GIF 시험 (관리 키 필요)
      if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
      const { welcomeDecos } = await import('./community.js');
      const { withDB } = await import('./db.js');
      const decos = await welcomeDecos(withDB(env));
      const r = await env.IMG.fetch('https://img/shop-gif', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: decos.slice(0, 10).map((deco) => ({ deco })), frames: +(url.searchParams.get('f') || 160), fps: +(url.searchParams.get('fps') || 20), width: +(url.searchParams.get('w') || 800) }) });
      return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'text/plain', 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/diag/verify-banner.png') { // 인증 화면 이미지 (실제 장식 · 관리 키 필요) → public/img/verify.jpg 로 저장해서 써요
      if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
      const { welcomeDecos } = await import('./community.js');
      const { withDB } = await import('./db.js');
      const decos = [...await welcomeDecos(withDB(env)), ...await welcomeDecos(withDB(env))].filter((u, i, a) => a.indexOf(u) === i).slice(0, 16);
      const r = await env.IMG.fetch('https://img/verify-banner', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decos }) });
      return new Response(r.body, { status: r.status, headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/diag/review.png') { // 후기 이미지 미리보기 (관리 키 필요)
      if (!keyOk(env, url.searchParams.get('key'))) return new Response('forbidden', { status: 403 });
      if (!env.IMG) return json({ error: 'IMG 없음' }, 500);
      const u = await rest(env, 'GET', `/users/${url.searchParams.get('uid') || '@me'}`).catch(() => ({ id: '0', username: '손님' }));
      const r = await env.IMG.fetch('https://img/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        stars: +(url.searchParams.get('s') || 5), text: url.searchParams.get('t') || '진짜 빨라요! 결제하자마자 DM으로 선물 링크 와서 바로 적용했어요. 다음에도 여기서 살게요', name: u.global_name || u.username,
        product: '랜덤번들', date: '2026.12.07', avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128` : null }) });
      return new Response(r.body, { status: r.status, headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/guild-emojis') return guildEmojis(request, env).catch((err) => json({ error: err.message }, 500));
    if (url.pathname.startsWith('/api/v1/') || url.pathname === '/api/v1') return handleApi(request, env, ctx);
    if (url.pathname === '/api/docs') return new Response(docsPage(env), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
    if (url.pathname.startsWith('/img/ai/')) { const r = await serveAIImage(env, url.pathname.slice(8).replace(/\.jpg$/, '')); if (r) return r; }
    if (url.pathname === '/terms' || url.pathname === '/privacy') return legalPage(env, url.pathname.slice(1));
    if (url.pathname === '/health') return json({ ok: true, base: baseUrl(env) });
    const asset = serveAsset(url.pathname) || await serveBanner(env, url.pathname);
    if (asset) return asset;
    const web = await handleWeb(request, env, ctx);
    if (web) return web;
    return new Response('A+ DECO', { status: url.pathname === '/' ? 200 : 404 });
  },

  async scheduled(event, env, ctx) {
    env = withDB(env);
    ctx.waitUntil((async () => {
      await loadEmojis(env);
      if (!baseUrl(env)) setBase(await kvGet(env, 'base'));
      const stub = env.GATEWAY.get(env.GATEWAY.idFromName('main'));
      await stub.fetch('https://gateway/ensure').catch((err) => console.log('gateway ping', err.message));
      if (env.DISCORD_APPLICATION_ID) await syncCommands(env).catch((err) => console.log('commands', err.message)); // 새 명령어는 배포 뒤 1분 안에 자동 등록
      await cronGuard(env, new Date(event.scheduledTime || Date.now())).catch((err) => console.log('guard', err.message));
      await cronAudit(env, new Date(event.scheduledTime || Date.now())).catch((err) => console.log('audit', err.message));
      await cronDataBackup(env, new Date(event.scheduledTime || Date.now())).catch((err) => console.log('data backup', err.message));
      if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() === 30) await pruneMsgCache(env).catch(() => {});
      await expireCharges(env).catch((err) => console.log('expire', err.message));
      await cronGiveaways(env).catch((err) => console.log('giveaway', err.message));
      await sendRestockDMs(env).catch((err) => console.log('restock dm', err.message));
      await ensureKKProduct(env, env.WEB_GUILD_ID).catch((err) => console.log('kk product', err.message));
      await ensureBundleProduct(env, env.WEB_GUILD_ID).catch((err) => console.log('bundle product', err.message));
      await ensureNitroProduct(env, env.WEB_GUILD_ID).catch((err) => console.log('nitro product', err.message));
      await applyPriceChangeOnce(env, env.WEB_GUILD_ID).catch((err) => console.log('price change', err.message));
      await (await import('./invite.js')).invRewardOffOnce(env, env.WEB_GUILD_ID).catch((err) => console.log('inv off', err.message));
      await cronKK(env).catch((err) => console.log('kk', err.message));
      await cronInvites(env).catch((err) => console.log('invites', err.message));
      await cronInvRank(env).catch((err) => console.log('invite rank', err.message));
      await cronChatVoice(env).catch((err) => console.log('chat voice cron', err.message));
      await cronChatEvent(env).catch((err) => console.log('chat event', err.message));
      await cronBanners(env).catch((err) => console.log('banners', err.message));
      if (BOOST_ON) await ensureBoostProduct(env, env.WEB_GUILD_ID).catch((err) => console.log('boost product', err.message));
      await cronBoost(env).catch((err) => console.log('boost', err.message));
      await cronMBoost(env).catch((err) => console.log('mboost', err.message));
      await cronBoostStock(env, env.WEB_GUILD_ID).catch((err) => console.log('boost stock', err.message));
      await cronRestock(env).catch((err) => console.log('restock', err.message));
      await cronResellers(env).catch((err) => console.log('resellers', err.message));
      await cronSupply(env, new Date(event.scheduledTime || Date.now())).catch((err) => console.log('supply', err.message));
      await indexDeco(env).catch((err) => console.log('deco index', err.message));
      await cronPartners(env, new Date(event.scheduledTime || Date.now())).catch((err) => console.log('partners', err.message));
      await (await import('./status.js')).cronStatus(env, new Date(event.scheduledTime || Date.now()).getUTCMinutes()).catch((err) => console.log('status', err.message));
      await cronPanels(env, new Date(event.scheduledTime || Date.now()).getUTCMinutes()).catch((err) => console.log('panels', err.message));
    })());
  },
};
export default handler;
