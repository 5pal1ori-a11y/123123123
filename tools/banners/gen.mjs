// 디스코드 배너 이미지 (1280×720) 만들기: SUIT_WOFF2=<글꼴 경로> node tools/banners/gen.mjs → out/*.jpg 를 public/img 로 복사하고 src/ui.js 의 ?v= 를 올려요
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire('/home/user/123123123/')('playwright');
const F = process.env.SUIT_WOFF2 || './SUIT-Variable.woff2'; // npm pack @sun-typeface/suit 의 fonts/variable/woff2 파일
const font = `@font-face{font-family:SUIT;src:url(data:font/woff2;base64,${readFileSync(F).toString('base64')}) format('woff2');font-weight:100 900}`;
const logo = `data:image/png;base64,${readFileSync('/home/user/123123123/public/img/logo.png').toString('base64')}`;
// 두 톤 아이콘 (면 + 선)
const W = '#fff';
const ICON = {
  wallet: (a, b) => `<rect x="10" y="22" width="76" height="58" rx="14" fill="url(#ga)"/><path d="M18 22l44-12a6 6 0 017 4l2 8" fill="${b}"/><rect x="58" y="40" width="34" height="22" rx="8" fill="#fff" opacity=".95"/><circle cx="69" cy="51" r="4.5" fill="${a}"/>`,
  crown: (a, b) => `<path d="M12 30l18 18 18-30 18 30 18-18-8 46H20z" fill="url(#ga)"/><rect x="20" y="80" width="56" height="10" rx="5" fill="${b}"/><circle cx="12" cy="28" r="6" fill="${b}"/><circle cx="48" cy="16" r="6" fill="${b}"/><circle cx="84" cy="28" r="6" fill="${b}"/>`,
  box: (a, b) => `<path d="M48 8l38 20v40L48 88 10 68V28z" fill="url(#ga)"/><path d="M48 48L10 28l38-20 38 20z" fill="#fff" opacity=".35"/><path d="M48 48v40" stroke="#fff" stroke-opacity=".5" stroke-width="3"/><path d="M29 18l38 20v12" stroke="${b}" stroke-width="7" fill="none" stroke-linecap="round"/>`,
  cart: (a, b) => `<path d="M8 14h12l10 46h44l10-32H26" fill="none" stroke="${b}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><path d="M26 28h58l-10 32H32z" fill="url(#ga)"/><circle cx="36" cy="78" r="8" fill="${a}"/><circle cx="70" cy="78" r="8" fill="${a}"/>`,
  user: (a, b) => `<circle cx="48" cy="32" r="20" fill="url(#ga)"/><path d="M12 88c0-20 16-32 36-32s36 12 36 32z" fill="url(#ga)"/><circle cx="42" cy="26" r="6" fill="#fff" opacity=".45"/>`,
  people: (a, b) => `<circle cx="64" cy="30" r="15" fill="${b}"/><path d="M40 82c0-16 11-26 24-26s24 10 24 26z" fill="${b}"/><circle cx="38" cy="34" r="18" fill="url(#ga)"/><path d="M6 88c0-19 14-30 32-30s32 11 32 30z" fill="url(#ga)"/>`,
  star: (a, b) => `<path d="M48 8l11 24 26 3-19 18 5 26-23-13-23 13 5-26L11 35l26-3z" fill="url(#ga)"/><path d="M48 8l11 24 26 3-19 18" fill="#fff" opacity=".25"/>`,
  gear: (a, b) => `<path d="M42 8h12l3 11 9 4 10-6 8 8-6 10 4 9 11 3v12l-11 3-4 9 6 10-8 8-10-6-9 4-3 11H42l-3-11-9-4-10 6-8-8 6-10-4-9-11-3V42l11-3 4-9-6-10 8-8 10 6 9-4z" fill="url(#ga)"/><circle cx="48" cy="48" r="14" fill="#fff"/><circle cx="48" cy="48" r="7" fill="${b}"/>`,
  doc: (a, b) => `<path d="M18 8h40l22 22v58H18z" fill="url(#ga)"/><path d="M58 8v22h22z" fill="#fff" opacity=".5"/><rect x="30" y="46" width="38" height="7" rx="3.5" fill="#fff"/><rect x="30" y="60" width="38" height="7" rx="3.5" fill="#fff" opacity=".8"/><rect x="30" y="74" width="24" height="7" rx="3.5" fill="#fff" opacity=".6"/>`,
  headset: (a, b) => `<path d="M14 54a34 34 0 0168 0" fill="none" stroke="url(#ga)" stroke-width="10" stroke-linecap="round"/><rect x="8" y="48" width="20" height="32" rx="10" fill="url(#ga)"/><rect x="68" y="48" width="20" height="32" rx="10" fill="url(#ga)"/><path d="M78 80c0 8-8 12-20 12" fill="none" stroke="${b}" stroke-width="6" stroke-linecap="round"/><circle cx="54" cy="92" r="5" fill="${b}"/>`,
  ticket: (a, b) => `<path d="M8 24h80v16a8 8 0 000 16v16H8V56a8 8 0 000-16z" fill="url(#ga)"/><path d="M60 24v48" stroke="#fff" stroke-width="3" stroke-dasharray="5 5"/><rect x="20" y="38" width="28" height="6" rx="3" fill="#fff"/><rect x="20" y="52" width="20" height="6" rx="3" fill="#fff" opacity=".7"/>`,
  shield: (a, b) => `<path d="M48 6l36 14v26c0 24-16 38-36 44C28 84 12 70 12 46V20z" fill="url(#ga)"/><path d="M32 48l11 11 22-22" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`,
  hourglass: (a, b) => `<rect x="16" y="6" width="64" height="10" rx="5" fill="${b}"/><rect x="16" y="80" width="64" height="10" rx="5" fill="${b}"/><path d="M24 16h48c0 18-14 24-14 32s14 14 14 32H24c0-18 14-24 14-32S24 34 24 16z" fill="url(#ga)"/><path d="M36 80c0-8 12-12 12-18 0 6 12 10 12 18z" fill="#fff" opacity=".8"/>`,
  gift: (a, b) => `<rect x="10" y="34" width="76" height="18" rx="6" fill="${b}"/><rect x="16" y="50" width="64" height="38" rx="6" fill="url(#ga)"/><rect x="42" y="34" width="12" height="54" fill="#fff" opacity=".85"/><path d="M48 34c-6-14-26-20-26-8 0 6 10 8 26 8zM48 34c6-14 26-20 26-8 0 6-10 8-26 8z" fill="${a}"/>`,
  mail: (a, b) => `<rect x="8" y="20" width="80" height="58" rx="12" fill="url(#ga)"/><path d="M14 28l34 24 34-24" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`,
  check: (a, b) => `<circle cx="48" cy="48" r="40" fill="url(#ga)"/><path d="M28 49l13 13 27-27" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`,
  rocket: (a, b) => `<path d="M48 6c18 10 24 30 22 48l-10 12H36L26 54C24 36 30 16 48 6z" fill="url(#ga)"/><circle cx="48" cy="36" r="9" fill="#fff"/><path d="M26 54l-12 14 18 2zM70 54l12 14-18 2z" fill="${b}"/><path d="M40 70h16l-8 20z" fill="${b}"/>`,
  gem: (a, b) => `<path d="M24 12h48l18 24-42 50L6 36z" fill="url(#ga)"/><path d="M6 36h84M36 12l-6 24 18 50 18-50-6-24" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="3" stroke-linejoin="round"/>`,
  sparkle: (a, b) => `<path d="M42 10l9 25 25 9-25 9-9 25-9-25-25-9 25-9z" fill="url(#ga)"/><path d="M76 8l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill="${b}"/><path d="M74 62l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="${b}"/>`,
  megaphone: (a, b) => `<path d="M14 38h16l40-22v64L30 58H14z" fill="url(#ga)"/><path d="M30 58l6 26h12l-6-26z" fill="${b}"/><path d="M80 36c6 6 6 18 0 24" fill="none" stroke="${b}" stroke-width="7" stroke-linecap="round"/>`,
  lucky: (a, b) => `<rect x="12" y="22" width="72" height="64" rx="14" fill="url(#ga)"/><path d="M12 40h72" stroke="#fff" stroke-opacity=".5" stroke-width="4"/><text x="48" y="76" text-anchor="middle" font-family="SUIT" font-weight="900" font-size="40" fill="#fff">?</text><path d="M30 22c0-10 8-14 18-6 10-8 18-4 18 6" fill="none" stroke="${b}" stroke-width="7" stroke-linecap="round"/>`,
};
const chk = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
const page = (o) => `<style>${font}*{box-sizing:border-box;margin:0}
body{width:1280px;height:720px;overflow:hidden;font-family:SUIT;letter-spacing:-.025em;-webkit-font-smoothing:antialiased;color:#0f172a;
  background:radial-gradient(60% 80% at 82% 45%,${o.soft} 0%,transparent 60%),linear-gradient(135deg,#fbfcfe 0%,#f2f5fb 100%)}
.dots{position:absolute;right:0;top:0;width:700px;height:720px;background-image:radial-gradient(${o.a}33 1.6px,transparent 1.7px);background-size:26px 26px;-webkit-mask-image:radial-gradient(50% 55% at 60% 50%,#000,transparent 75%)}
.brand{position:absolute;left:100px;top:86px;display:flex;align-items:center;gap:16px;font-size:30px;font-weight:800}
.brand img{width:56px;height:56px;border-radius:12px;box-shadow:0 6px 16px rgba(47,102,255,.3)}
.brand i{width:1.5px;height:20px;background:#cbd5e1;margin:0 4px}
.brand span{font-weight:800;color:${o.a};font-size:24px;letter-spacing:.12em}
.t{position:absolute;left:100px;top:210px}
.t h1{font-size:124px;font-weight:900;line-height:1;letter-spacing:-.05em}
.t h1 em{font-style:normal;color:${o.a};position:relative}
.t h1 em::after{content:"";position:absolute;left:-4px;right:-4px;bottom:10px;height:28px;background:${o.a}26;border-radius:6px;z-index:-1}
.t p{margin-top:28px;font-size:38px;font-weight:600;color:#5b6576}
.chips{position:absolute;left:100px;bottom:80px;display:flex;gap:14px}
.chip{display:flex;align-items:center;gap:9px;height:64px;padding:0 26px 0 16px;border-radius:99px;background:#fff;box-shadow:0 1px 0 #e5e9f2,0 10px 24px -14px rgba(15,23,42,.25);font-size:26px;font-weight:700;color:#334155}
.chip i{width:34px;height:34px;border-radius:50%;background:${o.a};color:#fff;display:grid;place-items:center}.chip i svg{width:19px;height:19px}
.hero{position:absolute;left:820px;top:150px;width:330px;height:330px;border-radius:84px;background:linear-gradient(160deg,#ffffff,#f3f6fc);
  box-shadow:inset 0 2px 0 #fff,0 2px 0 #e6eaf3,0 60px 90px -40px ${o.a}88,0 30px 60px -30px rgba(15,23,42,.25);display:grid;place-items:center;transform:rotate(-5deg)}
.hero svg{width:190px;height:190px;filter:drop-shadow(0 16px 20px ${o.a}55)}
.float{position:absolute;display:flex;align-items:center;gap:14px;padding:18px 28px 18px 18px;border-radius:26px;background:rgba(255,255,255,.92);backdrop-filter:blur(8px);
  box-shadow:0 1px 0 #e6eaf3,0 24px 50px -24px rgba(15,23,42,.35)}
.float .b{width:58px;height:58px;border-radius:16px;display:grid;place-items:center;background:${o.a}1f;color:${o.a};font-size:28px;font-weight:900}
.float .b svg{width:30px;height:30px}
.float small{display:block;font-size:20px;color:#8a94a6;font-weight:700}.float b{font-size:29px;font-weight:850}
.f1{left:700px;top:480px}.f2{left:960px;top:80px}
.url{position:absolute;right:60px;bottom:40px;font-size:22px;font-weight:700;color:#94a3b8;letter-spacing:.02em}
</style>
<svg width="0" height="0" style="position:absolute"><defs><linearGradient id="ga" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${o.a2}"/><stop offset="1" stop-color="${o.a}"/></linearGradient></defs></svg>
<div class="dots"></div>
<div class="brand"><img src="${logo}">A+ DECO<i></i><span>${o.en}</span></div>
<div class="t"><h1><em>${o.hi}</em>${o.rest}</h1><p>${o.sub}</p></div>
<div class="chips">${o.chips.map((c) => `<span class="chip"><i>${chk}</i>${c}</span>`).join('')}</div>
<div class="hero"><svg viewBox="0 0 96 96">${ICON[o.icon](o.a, o.a2)}</svg></div>
<div class="float f1"><div class="b">${o.f1[0]}</div><div><small>${o.f1[1]}</small><b>${o.f1[2]}</b></div></div>
<div class="float f2"><div class="b">${o.f2[0]}</div><div><small>${o.f2[1]}</small><b>${o.f2[2]}</b></div></div>
<div class="url">dec0.shop</div>`;
const K = {
  blue: { a: '#2f66ff', a2: '#7aa2ff', soft: '#dfe8ff' }, amber: { a: '#f59e0b', a2: '#fcd34d', soft: '#fff1cc' },
  sky: { a: '#0ea5e9', a2: '#7dd3fc', soft: '#d6f1ff' }, green: { a: '#10b981', a2: '#6ee7b7', soft: '#d5f7ea' },
  pink: { a: '#ec4899', a2: '#f9a8d4', soft: '#fde2f0' }, violet: { a: '#7c3aed', a2: '#c4b5fd', soft: '#ece5ff' },
  slate: { a: '#475569', a2: '#94a3b8', soft: '#e6ebf2' }, nitro: { a: '#8b5cf6', a2: '#f0abfc', soft: '#f3e8ff' },
};
const J = (n, k, en, hi, rest, sub, chips, icon, f1, f2) => [n, { ...K[k], en, hi, rest, sub, chips, icon, f1, f2 }];
const jobs = [
  J('charge', 'blue', 'CHARGE', '잔액', ' 충전', '입금하면 자동으로 충전돼요', ['자동 확인', '24시간', '보통 1분'], 'wallet', [chk, '충전 완료', '+10,000원'], ['₩', '입금자명', '홍길동']),
  J('rank', 'amber', 'RANKING', '구매', ' 랭킹', '누적 구매 금액 기준 TOP 10', ['1시간마다 갱신', '등급 혜택'], 'crown', ['1', '이번 달 1위', '김**님'], ['★', '누적 구매', '1,240,000원']),
  J('stock', 'sky', 'STOCK', '재고', ' 현황', '지금 바로 살 수 있는 상품', ['3분마다 갱신', '실시간 재고'], 'box', [chk, '선택 장식', '골라서 구매'], ['N', '니트로 1개월', '재고 있음']),
  J('buy', 'blue', 'PURCHASE', '상품', ' 구매', '원하는 상품을 골라 바로 결제해요', ['자동 지급', '잔액 결제'], 'cart', [chk, '결제 완료', '선물 링크 도착'], ['₩', '결제 금액', '2,100원']),
  J('info', 'violet', 'MY PAGE', '내', ' 정보', '잔액 · 등급 · 구매 내역을 한눈에', ['등급 할인', '구매 내역'], 'user', ['★', '내 등급', '실버'], ['₩', '보유 잔액', '12,500원']),
  J('invite', 'pink', 'INVITE', '친구', ' 초대', '친구를 초대하고 보상을 받아요', ['초대 랭킹', '보상 지급'], 'people', ['+', '초대한 친구', '5명'], [chk, '보상', '랜덤 장식']),
  J('products', 'sky', 'PRODUCTS', '상품', ' 목록', '판매 중인 상품을 모아봤어요', ['실시간 가격', '자동 지급'], 'box', [chk, '선택 장식', '2,100원~'], ['N', '니트로', '선물 링크']),
  J('review', 'amber', 'REVIEW', '구매', ' 후기', '구매한 분만 남길 수 있어요', ['구매 인증', '별점'], 'star', ['★', '평균 별점', '4.9'], ['“', '새 후기', '진짜 빨라요!']),
  J('settings', 'slate', 'SETTINGS', '자판기', ' 설정', '관리자 전용 설정 화면이에요', ['관리자 전용'], 'gear', [chk, '저장 완료', '바로 반영'], ['⚙', '설정 항목', '상품 · 로그']),
  J('terms', 'slate', 'TERMS', '이용', '약관', '이용 전에 꼭 확인해주세요', ['이용약관', '개인정보처리방침'], 'doc', [chk, '확인', '약관 동의'], ['§', '문서', '2종']),
  J('ticket', 'blue', 'SUPPORT', '문의', '하기', '궁금한 점은 언제든 남겨주세요', ['보통 몇 분 안에 답변'], 'headset', ['?', '문의', '충전이 안 돼요'], [chk, '답변 완료', '확인했어요!']),
  J('ticket_open', 'green', 'TICKET', '문의', ' 접수', '담당자가 곧 답변드려요', ['1:1 상담', '기록 보관'], 'ticket', [chk, '접수 완료', '티켓 생성'], ['…', '담당자', '확인 중']),
  J('verify', 'green', 'VERIFY', '서버', ' 인증', '버튼을 눌러 인증을 완료해주세요', ['개인정보 수집 안 함'], 'shield', [chk, '인증 완료', '역할 지급'], ['3s', '소요 시간', '3초면 끝']),
  J('queue', 'sky', 'QUEUE', '대기', ' 현황', '지금 처리 중인 주문이에요', ['10분마다 갱신'], 'hourglass', ['3', '대기 중', '3건'], [chk, '처리 완료', '방금 전']),
  J('giveaway', 'pink', 'GIVEAWAY', '추첨', ' 이벤트', '버튼 한 번으로 참여해요', ['자동 추첨', 'DM 안내'], 'gift', ['+', '참여자', '128명'], ['★', '경품', '랜덤 장식']),
  J('suggest', 'violet', 'FEEDBACK', '익명', ' 건의함', '이름 없이 의견을 보내요', ['익명 보장', '답장 DM'], 'mail', ['✉', '새 건의', '이런 상품도 있으면!'], [chk, '답장', 'DM 전송']),
  J('done', 'green', 'THANK YOU', '구매', ' 완료', '이용해주셔서 감사해요', ['선물 링크 DM', '구매 내역 보관'], 'check', [chk, '지급 완료', '선물 링크 도착'], ['★', '후기', '남기러 가기']),
  J('randombox', 'violet', 'RANDOM BOX', '랜덤', '박스', '하루 한 번 무료로 열 수 있어요', ['매일 무료', '당첨 시 DM'], 'lucky', ['?', '오늘의 상자', '열어볼까요?'], ['★', '당첨되면', '랜덤 장식']),
  J('random_deco', 'pink', 'RANDOM DECO', '랜덤', ' 장식', '정가 장식 중 하나를 랜덤으로', ['정가 장식', '선물 링크'], 'gift', ['?', '이번 장식은', '두근두근'], [chk, '지급', '바로 DM']),
  J('random_bundle', 'amber', 'RANDOM BUNDLE', '랜덤', ' 번들', '장식과 프로필 효과를 한 번에', ['번들 구성', '선물 링크'], 'box', ['+', '구성', '장식 + 효과'], ['?', '이번 번들은', '두근두근']),
  J('boost_intro', 'pink', 'SERVER BOOST', '서버', ' 부스트', '기간과 개수만 고르면 끝', ['1 · 3개월', '자동 지급'], 'rocket', ['Lv', '서버 레벨', 'Lv.3'], [chk, '부스트', '14개 완료']),
  J('nitro_intro', 'nitro', 'NITRO', '니트로', ' 선물', '선물 링크로 바로 받아요', ['선물 링크', '자동 지급'], 'gem', [chk, '니트로', '1개월'], ['★', '혜택', '프로필 꾸미기']),
  J('deco_intro', 'blue', 'DECORATION', '선택', ' 장식', '원하는 장식을 직접 골라요', ['검색 구매', '선물 링크'], 'sparkle', ['Q', '검색', '눈 내리는 밤'], [chk, '적용', '프로필 완료']),
  J('notice', 'amber', 'NOTICE', '공지', '사항', '새 소식을 알려드려요', ['이벤트', '업데이트'], 'megaphone', ['!', '새 공지', '12월 이벤트'], [chk, '확인', '읽음']),
  J('log', 'slate', 'LOG', '기록', ' 보관', '모든 기록을 남겨요', ['자동 기록'], 'doc', [chk, '저장', '방금 전'], ['#', '로그 채널', '연결됨']),
];
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
for (const [n, o] of jobs) { await pg.setContent(page(o)); await pg.waitForTimeout(150); await pg.screenshot({ path: `out/${n}.jpg`, type: 'jpeg', quality: 88 }); }
await b.close(); console.log('ok');
