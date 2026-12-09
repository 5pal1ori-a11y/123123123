// 이용약관 · 개인정보처리방침 페이지 (/terms, /privacy) + /이용약관 패널
import { text, sep, gallery, container, row, btn, linkBtn, input, modal, reply, update, msg, fail, esc, head, rows, img, baseUrl } from './ui.js';
import { getConfig, setConfig, adminLog } from './store.js';
import { send } from './discord.js';

const LDEF = { operator: 'A+ DECO 운영팀', contact: '디스코드 서버 문의 티켓', email: '', effective: '2026-12-05' };
export const legalCfg = (cfg) => ({ ...LDEF, ...(cfg.legal || {}) });

const h = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function page(title, lg, sections, other) {
  const toc = sections.map(([t], i) => `<li><a href="#s${i + 1}">${h(t)}</a></li>`).join('');
  const body = sections.map(([t, html], i) => `<section id="s${i + 1}"><h2><span>제${i + 1}조</span>${h(t)}</h2>${html}</section>`).join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${h(title)} · A+ DECO</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>
*{box-sizing:border-box}body{margin:0;background:#F8FAFC;color:#111827;font:15px/1.75 "Inter","Pretendard Variable",Pretendard,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased;word-break:keep-all}
header{position:sticky;top:0;background:rgba(255,255,255,.9);backdrop-filter:blur(12px);border-bottom:1px solid #E5E7EB;z-index:5}
.bar{max-width:880px;margin:auto;padding:0 20px;height:60px;display:flex;align-items:center;gap:20px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;color:#111827;text-decoration:none;letter-spacing:-.02em}
.brand i{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,#3B82F6,#1D4ED8);display:grid;place-items:center;color:#fff;font-style:normal;font-size:13px;font-weight:800}
header nav{margin-left:auto;display:flex;gap:4px}header nav a{color:#64748B;text-decoration:none;font-size:14px;font-weight:500;padding:6px 12px;border-radius:8px}header nav a.on{color:#2563EB;background:#EFF4FF}header nav a:hover{color:#111827}
main{max-width:880px;margin:auto;padding:48px 20px 80px}
h1{font-size:34px;line-height:1.25;letter-spacing:-.03em;margin:0 0 10px}.lead{color:#64748B;margin:0 0 28px}
.meta{display:flex;flex-wrap:wrap;gap:8px 20px;font-size:13px;color:#64748B;padding:14px 18px;background:#fff;border:1px solid #E5E7EB;border-radius:12px;margin-bottom:28px}.meta b{color:#111827;font-weight:600}
.toc{background:#fff;border:1px solid #E5E7EB;border-radius:14px;padding:18px 22px;margin-bottom:28px}.toc b{font-size:13px;color:#64748B}
.toc ol{margin:8px 0 0;padding-left:20px;columns:2;column-gap:28px;font-size:14px}.toc a{color:#111827;text-decoration:none}.toc a:hover{color:#2563EB}
section{background:#fff;border:1px solid #E5E7EB;border-radius:14px;padding:24px 26px;margin-bottom:14px;scroll-margin-top:76px}
h2{font-size:18px;letter-spacing:-.02em;margin:0 0 10px;display:flex;gap:10px;align-items:baseline}h2 span{font-size:13px;color:#2563EB;font-weight:600}
p{margin:0 0 10px}p:last-child,ul:last-child,ol:last-child,table:last-child{margin-bottom:0}ul,ol{margin:0 0 10px;padding-left:20px}li{margin:3px 0}
table{width:100%;border-collapse:collapse;font-size:14px;margin:6px 0 10px}th,td{border:1px solid #E5E7EB;padding:9px 12px;text-align:left;vertical-align:top}th{background:#F8FAFC;font-weight:600;white-space:nowrap}
.note{font-size:13px;color:#64748B}
footer{border-top:1px solid #E5E7EB;padding:28px 20px;text-align:center;font-size:13px;color:#94A3B8}footer a{color:#64748B;margin:0 8px}
@media (max-width:640px){h1{font-size:26px}.toc ol{columns:1}section{padding:20px}th,td{padding:8px}header nav a{padding:6px 8px}}
</style></head><body>
<header><div class="bar"><a class="brand" href="/"><i>A+</i>A+ DECO</a><nav><a href="/terms" class="${other === 'terms' ? 'on' : ''}">이용약관</a><a href="/privacy" class="${other === 'privacy' ? 'on' : ''}">개인정보처리방침</a></nav></div></header>
<main><h1>${h(title)}</h1><p class="lead">A+ DECO 디스코드 자판기와 웹 상점(이하 "서비스")에 적용돼요.</p>
<div class="meta"><span>시행일 <b>${h(lg.effective)}</b></span><span>운영 <b>${h(lg.operator)}</b></span><span>문의 <b>${h(lg.contact)}${lg.email ? ` · ${h(lg.email)}` : ''}</b></span></div>
<div class="toc" role="navigation" aria-label="목차"><b>목차</b><ol>${toc}</ol></div>${body}</main>
<footer><a href="/terms">이용약관</a>·<a href="/privacy">개인정보처리방침</a><br>© A+ DECO</footer></body></html>`;
}

function terms(lg) {
  return page('이용약관', lg, [
    ['목적', `<p>이 약관은 ${h(lg.operator)}(이하 "운영자")가 제공하는 서비스의 이용 조건과 절차, 운영자와 이용자의 권리 · 의무를 정해요.</p>`],
    ['정의', `<ul><li><b>이용자</b>: 디스코드 계정으로 서비스를 이용하는 사람</li><li><b>잔액</b>: 이용자가 충전해 서비스 안에서 상품 구매에 쓰는 금액</li>
      <li><b>상품</b>: 서비스에서 판매하는 디지털 코드 · 선물 링크 · 디스코드 장식 · 상단배너 채널 등</li><li><b>상단배너</b>: 구매한 기간 동안 서버에 생성되는 이용자 홍보 채널</li></ul>`],
    ['약관의 효력과 변경', `<p>약관은 이 페이지에 게시하면 효력이 생겨요. 운영자는 관련 법령을 어기지 않는 범위에서 약관을 바꿀 수 있고, 바꿀 때는 시행 7일 전부터 서버 공지로 알려요. 이용자에게 불리한 변경은 30일 전부터 알려요.</p>
      <p>바뀐 약관에 동의하지 않으면 이용을 멈추고 남은 잔액 환불을 요청할 수 있어요.</p>`],
    ['이용 계약과 계정', `<p>디스코드 로그인 또는 서버 안 자판기를 처음 이용하면 이 약관에 동의한 것으로 봐요. 계정 관리 책임은 이용자에게 있고, 타인의 계정을 쓰거나 계정을 넘겨주면 안 돼요.</p>`],
    ['잔액 충전', `<ul><li>충전 신청 후 안내된 계좌로 <b>신청한 입금자명 · 금액과 똑같이</b> 입금하면 확인 후 잔액에 반영돼요.</li>
      <li>신청 시간 안에 입금하지 않으면 신청이 자동으로 취소돼요. 이름이나 금액이 다르면 자동 반영되지 않을 수 있어요.</li>
      <li>첫 충전이 승인되면 입금자명이 고정되며, 변경은 운영자에게 요청해요.</li>
      <li>잔액은 현금이 아니며 다른 사람에게 넘기거나 이자가 붙지 않아요.</li></ul>`],
    ['상품 구매와 전달', `<ul><li>구매하면 잔액에서 즉시 차감되고, 상품은 디스코드 DM과 웹 구매 내역으로 전달돼요.</li>
      <li>DM을 막아 두면 DM으로 받지 못할 수 있으니, 구매 화면이나 웹 구매 내역에서 확인해요.</li>
      <li>선택장식처럼 공급처에서 준비하는 상품은 전달까지 시간이 걸릴 수 있고, 지급에 실패하면 결제 금액을 잔액으로 자동 환불해요.</li>
      <li>회원 등급 할인 · 쿠폰은 상품마다 적용 여부가 다를 수 있어요.</li></ul>`],
    ['상단배너', `<ul><li>상단배너를 구매하면 DM으로 <b>상단배너 등록하기</b> 버튼을 보내요. 이모지와 서버명을 정하면 운영자가 정한 카테고리에 채널이 만들어져요.</li>
      <li>30일 상품은 등록한 시점부터 30일 동안 유지되고, 만료 7일 · 3일 · 1일 전에 DM으로 알려드린 뒤 기간이 끝나면 채널이 자동으로 삭제돼요. 영구 상품은 서비스가 운영되는 동안 유지돼요.</li>
      <li>배너 채널에서 불법 · 사기 · 음란 · 혐오 · 타인 권리 침해 내용을 올리거나 서버 규칙을 어기면 운영자는 환불 없이 채널을 삭제할 수 있어요.</li></ul>`],
    ['청약철회와 환불', `<ul><li>디지털 코드 · 선물 링크처럼 <b>전달과 동시에 사용할 수 있는 상품</b>은 전자상거래법 제17조 제2항에 따라 전달 후 청약철회가 제한돼요. 이 사실은 구매 화면에 표시해요.</li>
      <li>전달된 상품이 작동하지 않거나 설명과 다르면, 받은 날부터 7일 안에 문의 티켓으로 알려주세요. 확인 후 교환 또는 잔액 환불해 드려요.</li>
      <li>사용하지 않은 충전 잔액은 문의 티켓으로 환불을 요청할 수 있어요. 이벤트 · 보상으로 받은 잔액은 환불 대상이 아니에요.</li>
      <li>사용 중인 상단배너는 남은 기간에 대한 환불이 어려워요.</li>
      <li>리셀러 이용권은 구매 즉시 API를 쓸 수 있는 디지털 이용권이라, API 키를 발급하거나 사용한 뒤에는 환불이 어려워요.</li></ul>`],
    ['이벤트와 보상', `<p>초대 이벤트 · 추첨 등 이벤트 보상은 운영자가 정한 조건에 따라 지급해요. 부계정 · 매크로 · 자기 초대 등 부정한 방법으로 받은 보상은 회수하거나 이용을 제한할 수 있어요. 이벤트는 사전 공지 후 바꾸거나 끝낼 수 있어요.</p>`],
    ['금지 행위', `<ul><li>타인 정보 도용, 허위 입금 · 입금자명 조작</li><li>받은 상품의 재판매 목적 대량 구매 등 운영자가 공지로 금지한 행위</li>
      <li>서비스 · 봇의 오류를 이용하거나 자동화 도구로 비정상 요청을 보내는 행위</li><li>운영자 · 다른 이용자에 대한 욕설 · 협박 · 사기</li></ul>`],
    ['이용 제한', `<p>금지 행위를 하면 운영자는 경고 · 이용 제한(블랙리스트) · 잔액 동결 등 필요한 조치를 할 수 있어요. 제한된 이용자는 문의 티켓으로 이의를 제기할 수 있어요.</p>`],
    ['서비스 중단', `<p>점검 · 디스코드나 호스팅 업체 장애 · 공급처 사정 등으로 서비스가 잠시 멈출 수 있어요. 미리 알릴 수 있는 경우 서버 공지로 알려요.</p>`],
    ['책임의 한계', `<p>운영자는 고의 또는 중대한 과실이 없는 한, 디스코드 정책 변경 · 이용자 부주의(링크 공유 · DM 차단 등)로 생긴 손해에 책임지지 않아요. 다만 관련 법령상 운영자의 책임을 제한할 수 없는 경우는 예외예요.</p>`],
    ['분쟁 해결', `<p>문의는 ${h(lg.contact)}${lg.email ? ` 또는 ${h(lg.email)}` : ''}로 해주세요. 해결되지 않으면 한국소비자원 등 분쟁조정기관에 조정을 신청할 수 있고, 소송은 민사소송법에 따른 관할 법원에서 진행해요.</p>`],
  ], 'terms');
}

function privacy(lg) {
  return page('개인정보처리방침', lg, [
    ['처리하는 개인정보', `<table><tr><th>구분</th><th>항목</th><th>수집 방법</th></tr>
      <tr><td>디스코드 계정</td><td>사용자 ID, 사용자명 · 표시 이름, 프로필 사진, 서버 역할(관리자 확인용)</td><td>디스코드 로그인 · 봇 이용 시 디스코드에서 전달</td></tr>
      <tr><td>충전</td><td>입금자명, 충전 금액, 신청 · 처리 시각, 은행 입금 알림 문구(입금자명 · 금액)</td><td>충전 신청, 운영자 휴대폰의 입금 알림 앱</td></tr>
      <tr><td>이용 기록</td><td>잔액, 구매 · 충전 내역, 전달된 상품, 쿠폰 사용, 후기(별점 · 내용), 회원 등급</td><td>서비스 이용 시 생성</td></tr>
      <tr><td>커뮤니티</td><td>문의 티켓 대화(종료 시 로그 파일), 인증 기록, 초대 이벤트 기록(초대 링크 · 입장 · 퇴장, 계정 생성일), 익명 건의 내용, 상단배너 채널 이름</td><td>서비스 이용 시 생성</td></tr>
      <tr><td>자동 생성</td><td>로그인 세션 쿠키</td><td>웹 이용 시 생성</td></tr></table>
      <p class="note">주민등록번호 · 계좌 비밀번호 등 민감한 정보는 받지 않아요. 익명 건의는 운영자에게 작성자를 보여주지 않지만, 답장 전달을 위해 내부적으로 작성자 ID를 보관해요.</p>`],
    ['처리 목적', `<ul><li>본인 확인과 로그인, 관리자 권한 확인</li><li>충전 확인 · 잔액 관리 · 상품 전달 · 환불</li><li>문의 응대, 부정 이용(부계정 · 허위 입금 등) 방지, 이벤트 보상 지급</li><li>구매 랭킹 · 재고 · 대기 현황 등 서버 안 공개 패널 표시(디스코드 멘션 형태)</li><li>구매 후기를 웹 상점에 공개 (이름 일부를 가려서 표시)</li><li>AI 상담 답변 생성 (질문 내용과 본인의 잔액 · 충전 · 주문 기록을 Cloudflare Workers AI의 오픈소스 모델로 처리하며, 대화는 30분 뒤 지워져요)</li><li>AI 스타일리스트 (요청할 때만 디스코드 프로필 사진의 색 · 분위기를 오픈소스 모델로 분석하며, 사진은 저장하지 않아요)</li><li>구매 후기 AI 검수 (욕설 · 광고 · 개인정보가 담긴 후기를 자동으로 숨기고, 상품별 후기 요약을 만들어요)</li></ul>`],
    ['보관 기간', `<p>목적을 이루면 바로 파기해요. 다만 법령에 따라 아래 기간 동안 보관해요.</p>
      <table><tr><th>기록</th><th>기간</th><th>근거</th></tr>
      <tr><td>계약 · 청약철회, 대금 결제 · 상품 공급 기록</td><td>5년</td><td>전자상거래법</td></tr>
      <tr><td>소비자 불만 · 분쟁 처리 기록</td><td>3년</td><td>전자상거래법</td></tr>
      <tr><td>로그인 세션</td><td>7일</td><td>서비스 운영</td></tr>
      <tr><td>인증 코드</td><td>3분</td><td>서비스 운영</td></tr></table>`],
    ['제3자 제공', `<p>이용자 동의 없이 개인정보를 제3자에게 제공하지 않아요. 법령에 따라 수사기관이 요청하는 경우는 예외예요.</p>
      <p class="note">선택장식 · 초대 보상 장식은 공급처(킹콩 API)에 <b>상품 번호만</b> 보내 주문하며, 이용자의 개인정보는 보내지 않아요.</p>`],
    ['처리 위탁 · 국외 이전', `<table><tr><th>업체</th><th>내용</th><th>위치</th></tr>
      <tr><td>Cloudflare, Inc.</td><td>웹사이트 · 봇 서버 운영, 데이터 저장</td><td>미국 등 Cloudflare 데이터센터</td></tr>
      <tr><td>Discord Inc.</td><td>로그인, 메시지 · DM 전달</td><td>미국</td></tr></table>
      <p class="note">서비스 이용 중 네트워크를 통해 이전되며, 이전을 원하지 않으면 서비스 이용을 멈추고 삭제를 요청할 수 있어요.</p>`],
    ['파기 방법', `<p>보관 기간이 끝나거나 삭제를 요청하면 데이터베이스에서 지우고 복구할 수 없게 처리해요. 이미 디스코드 채널에 올라간 로그 메시지는 운영자가 직접 삭제해요.</p>`],
    ['이용자의 권리', `<p>언제든 내 개인정보의 열람 · 정정 · 삭제 · 처리 정지를 요청할 수 있어요. ${h(lg.contact)}로 요청하면 10일 안에 처리해요. 다만 법령상 보관해야 하는 기록은 보관 기간이 끝날 때까지 삭제가 제한돼요.</p>
      <p>만 14세 미만은 서비스를 이용할 수 없어요.</p>`],
    ['쿠키', `<p>웹 로그인 유지를 위해 <code>deco_sess</code> 쿠키 하나만 써요. 광고 · 분석 쿠키는 쓰지 않아요. 브라우저 설정으로 쿠키를 막으면 웹 로그인이 되지 않아요.</p>`],
    ['안전성 확보 조치', `<ul><li>모든 통신 HTTPS 암호화</li><li>세션 쿠키 HttpOnly · Secure 설정, 다른 사이트에서 보낸 결제 요청 차단</li><li>관리 기능은 서버 관리 권한이 있는 사람만 사용</li><li>API 키 등 비밀값은 코드가 아닌 서버 비밀 저장소에 보관</li></ul>`],
    ['개인정보 보호책임자', `<table><tr><th>책임자</th><td>${h(lg.operator)}</td></tr><tr><th>문의</th><td>${h(lg.contact)}${lg.email ? ` · ${h(lg.email)}` : ''}</td></tr></table>
      <p class="note">개인정보 침해 신고 · 상담: 개인정보침해신고센터(국번 없이 118), 개인정보분쟁조정위원회(1833-6972)</p>`],
    ['방침 변경', `<p>이 방침이 바뀌면 시행 7일 전부터 서버 공지와 이 페이지로 알려요.</p>`],
  ], 'privacy');
}

export async function legalPage(env, which) {
  const gid = env.WEB_GUILD_ID;
  const lg = legalCfg(gid ? await getConfig(env, gid) : {});
  const html = which === 'terms' ? terms(lg) : privacy(lg);
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}

/* ───────────── /이용약관 ───────────── */
function panel(env) {
  const base = baseUrl(env);
  return container('blue',
    gallery(img(env, 'terms')),
    text(head('notice', '이용약관 · 개인정보처리방침', '서비스를 이용하기 전에 꼭 확인해주세요', 2)),
    sep(),
    text('> 자판기 · 웹 상점을 이용하면 아래 약관과 개인정보처리방침에 동의한 것으로 봐요.\n> 디지털 상품은 전달 후 청약철회가 제한될 수 있어요.'),
    row(linkBtn(`${base}/terms`, '이용약관 보러가기', 'notice'), linkBtn(`${base}/privacy`, '개인정보 처리방침 보러가기', 'lock')),
  );
}

async function settingsView(c, asUpdate, note) {
  const lg = legalCfg(await getConfig(c.env, c.gid));
  const base = baseUrl(c.env);
  const view = container('sky',
    text(head('notice', '이용약관 · 개인정보처리방침', '페이지에 표시되는 운영자 정보를 확인하고 패널을 전송하세요')),
    sep(),
    text(rows([['운영자', esc(lg.operator)], ['문의', esc(lg.contact)], ['이메일', lg.email ? esc(lg.email) : '없음'], ['시행일', esc(lg.effective)]])),
    text(`-# ${base}/terms · ${base}/privacy`),
    note ? text(`-# ${note}`) : null,
    sep(),
    row(btn('lg:send', '이 채널에 패널 전송', 'send', { style: 1 }), btn('lg:edit', '운영자 정보 수정', 'edit'), linkBtn(`${base}/terms`, '미리보기', 'eye')),
  );
  return asUpdate ? update(view) : reply(view);
}

export const cmdTerms = (c) => settingsView(c, false);

export async function handleLegal(c) {
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  const [, act] = c.args;
  if (act === 'send') {
    await send(c.env, c.i.channel_id, msg(panel(c.env)));
    return settingsView(c, true, '패널을 전송했어요');
  }
  if (act === 'edit') {
    const lg = legalCfg(await getConfig(c.env, c.gid));
    return modal('lg:m', '운영자 정보',
      input('operator', '운영자 (상호 또는 이름)', { value: lg.operator, max: 60 }),
      input('contact', '문의 방법', { value: lg.contact, max: 80 }),
      input('email', '이메일 (선택)', { value: lg.email, max: 80, required: false }),
      input('effective', '시행일', { value: lg.effective, max: 20, placeholder: 'YYYY-MM-DD' }));
  }
  if (act === 'm') {
    const f = c.fields;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f.effective || '').trim())) return update(fail('시행일은 YYYY-MM-DD 형식으로 입력해주세요'));
    const cfg = await setConfig(c.env, c.gid, (cf) => {
      cf.legal = { operator: f.operator.trim(), contact: f.contact.trim(), email: (f.email || '').trim(), effective: f.effective.trim() };
    });
    await adminLog(c.env, cfg, c.uid, '약관 운영자 정보 변경', `${esc(f.operator)} · ${esc(f.contact)}`);
    return settingsView(c, true, '저장했어요');
  }
  return null;
}
