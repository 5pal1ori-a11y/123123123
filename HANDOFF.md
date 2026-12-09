# A+ DECO — 작업 인계 프롬프트 (다른 에이전트용)

당신은 **A+ DECO** 프로젝트를 이어받아 작업합니다. 아래 내용을 모두 읽고, 사용자의 지시에 따라 기능을 추가·수정·배포하세요. 모든 사용자 응답은 **한국어**로, 친근한 "~요" 말투로 합니다. **수행하지 못한 작업을 완료했다고 말하지 말고, 못 했으면 못 했다고 사실대로 말하세요.**

## 1. 프로젝트 개요
- **A+ DECO**: 디스코드 디지털 상품(장식·니트로·서버 부스트 등) 자동 판매 봇 + 웹 상점 + 관리자 대시보드.
- **플랫폼**: Cloudflare Workers (ES modules). Durable Objects로 상태 저장(SQLite).
- **메인 워커**: `aplus-deco` · **이미지 워커**: `aplus-deco-img`(별도, 서비스 바인딩 `IMG`).
- **도메인**: 커스텀 도메인 `https://dec0.shop`(+ `www.dec0.shop`)에 연결됨. 기존 `https://aplus-deco.tyopal18.workers.dev`도 살아 있음(디스코드 상호작용·웹훅이 이 주소를 사용하므로 끄면 안 됨).
- **WEB_GUILD_ID**: `1578646524093538365` · **Cloudflare account**: `0d534114b2ec23051f976533656d46f1`.

## 2. 아키텍처 / 주요 파일
- `src/index.js`: 라우팅, 명령어 등록(COMMANDS, 현재 31개), 디스코드 상호작용 처리, 핸들러 맵, 크론, `/diag/*` 진단 엔드포인트, 설정 등록(`/setup`).
- `src/gateway.js`: Discord Gateway Durable Object. MESSAGE_CREATE / VOICE_STATE_UPDATE / GUILD_MEMBER_ADD 등 이벤트 수신. 여기서 phish·serverlog·invite·chatevent 훅을 호출.
- `src/store.js`: `getConfig/setConfig(길드별 JSON 설정)`, `adminLog`, `sendLog`, `withPayLock`.
- `src/ui.js`: Components V2 빌더(`container,text,sep,row,btn,section,gallery,img,head,rows,reply,update,msg,modal,input,select,channelSelect,roleSelect`), 이모지 `e(name)`, `img(env,name)`(배너는 `?v=N` 캐시 버전 — 이미지 바꾸면 N 올릴 것), 색/won/ts/now 등.
- `src/discord.js`: `rest(env,method,path,body,{files,auth})`, `send`, `sendDM`, `avatarUrl`, `displayName`. **중요**: `rest()`는 보내는 메시지의 `<@id>` 멘션을 자동으로 실제 이름으로 바꿔요(`src/names.js` — "알 수 없는 사용자" 방지). 알림용 멘션은 `allowed_mentions.users`에 넣으면 그대로 유지.
- `src/vending.js`: 자판기 패널, 상품 목록, 내 정보, 구매 처리, 구매 로그. 설정 메뉴(`/자판기설정`).
- `src/kk.js`: 공급처(KingKongs) API 연동(`https://api.kingkongs.xyz/api/v1`, 헤더 `X-API-Key`). `sellPrice`, PRICE_TABLE/RESELLER_TABLE/BUNDLE_TABLE, `decoCatalog`.
- `src/restock.js`: 랜덤장식/번들/니트로 자동 입고·판매.
- `src/mboost.js`: 서버 부스트 자동/대리 판매, 부스트 로그.
- `src/invite.js` / `src/invrank.js`: 초대 이벤트 / 초대 랭킹(`/초대랭킹 마감:...`).
- `src/chatevent.js`: **채팅 XP 이벤트**(`/채팅이벤트 기한:...`). 메시지 +50XP(단타·도배 제외), 음성 5분당 +60XP, 레벨 시스템(`needXp(L)=50·L·(L+1)`, 레벨업 축하), 마감 시 1·2·3등 발표. 테이블 `chat_xp`, `chat_voice`.
- `src/partner.js`: **파트너(제휴) 시스템**. 신청·승인 후 각 파트너 서버의 웹훅을 등록하면, 매일 오후 9시(KST) + 수동으로 모든 파트너 웹훅에 홍보 글을 전송. `/파트너설정`.
- `src/community.js`: 환영(입장) 메시지(이미지), 인증 패널·역할.
- `src/ticket.js`: 문의하기(티켓).
- `src/live.js`: 실시간 자동 갱신 패널(PANELS: queue/stock/rank/partner/restock/reseller/tiers/profit/irank/cevent/tpl_* 등). `postPanel`, `refreshPanels`.
- `src/logimg.js`: 구매/후기 로그를 이미지로(IMG 워커 호출, 실패 시 글자 로그).
- `src/web.js` + `src/web/app.html`: 웹 상점/관리자 SPA(한 파일, ~2500줄). **다크 테마 + Wanted Sans 글꼴**. 상점 상단에 **히어로**(아바타 둘레로 실제 장식이 도는 궤도 + 클릭하면 아바타에 착용 + 미리보기 카드 + 통계). 상품 카드는 다크 썸네일(`public/img/p_*.jpg`).
- `src/schema.js`: 전체 DB 스키마(SQL 문자열 1개).
- 기타: `guard.js`(안티누크·백업/복구), `audit.js`(잔액 점검), `phish.js`(피싱 링크 삭제), `serverlog.js`(서버 로그), `databackup.js`+`vault.js`(운영 데이터 백업), `randbox.js`(랜덤박스), `profit.js`(차액 계산기), `reviews.js`, `perks.js`(등급·쿠폰).
- `img-worker/`: 별도 워커. `src/index.js`가 resvg-wasm + gifenc로 이미지/GIF 생성(부스트로그·구매로그·후기·환영·인증·자판기 배너·자판기 GIF). 배경은 Playwright로 미리 렌더(`make-*.mjs`)하고 동적 글자/장식은 SVG로 얹음. **메모리 주의**: Resvg 렌더마다 `.free()` 호출 필수(안 하면 자원 한도 초과).

## 3. 개발·배포 규칙
- **편집**: 작은 변경은 정밀 문자열 치환(Python `rep()` 헬퍼, 정확히 1회 등장 검증). 소스에 em-space ` `가 섞여 있으니 패턴 주의.
- **테스트**: `npm test` (test/harness.mjs — 디스코드/KK/IMG 목, 가짜 DB). 현재 **764개 검사 통과**. 기능 추가 시 반드시 테스트도 추가하고 통과시킬 것. (가끔 "수상자 DM" 하나가 간헐적으로만 실패 — 타이밍 문제, 무시 가능.)
- **배포**:
  ```bash
  export CLOUDFLARE_API_TOKEN=dummy CLOUDFLARE_ACCOUNT_ID=0d534114b2ec23051f976533656d46f1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt
  cd img-worker && npx wrangler deploy   # 이미지 워커 바꿨을 때만
  cd .. && npx wrangler deploy           # 메인
  ```
  배포 후, 명령어를 바꿨으면 `/setup`을 호출해 재등록해야 함(관리 키 `SETUP_KEY` 필요 — 사용자에게 받거나 기존 호출 참고). `wrangler.toml`에 `workers_dev = true` 유지(기존 주소 살려야 디스코드 상호작용 안 끊김).
- **커밋 규칙**: 커밋 메시지 끝에 아래를 붙임(이 세션 기준; 다른 에이전트는 자기 세션 기준 서명 사용):
  ```
  Co-Authored-By: Claude <noreply@anthropic.com>
  ```
- **비밀값**: 코드/레포에 토큰 없음. `DISCORD_TOKEN`, `SETUP_KEY`, `KK_API_KEY` 등은 `wrangler secret put`으로 관리.

## 4. UI/문구 규칙
- 모든 사용자 문구는 자연스러운 **"~요" 말투**. 가운뎃점(`·`)으로 항목 나열하던 스타일을 **풀어서 문장으로** 바꾸는 작업이 진행 중이었음(손님이 보는 화면 위주로 1차 완료, 나머지 계속 가능).
- 이미지들은 다크 테마 + 두꺼운 SUIT/Wanted Sans 글꼴, 왼쪽 남색→오른쪽 하늘색 사선 브랜드 배경을 공통으로 씀.

## 5. 지금 진행 중이던 작업 (바로 이어서 할 것)
**`/파트너설정`에서 "웹훅만 추가"로 홍보를 돌릴 수 있게 하기.**
- 현재 파트너 등록은 "신청 → 승인 → 웹훅 등록"의 복잡한 흐름(`pts:reg`, `pts:regm:<id>`, 파트너 채널 생성 등)을 거침.
- 사용자 요청: 그 과정 없이 **관리자가 `/파트너설정`에서 웹훅 URL만 바로 추가**하면, 그 웹훅이 홍보 전송 대상(`partners` 테이블의 active + webhook)에 들어가서 매일 오후 9시 / 수동 전송(`pts:send`)으로 홍보가 나가게 할 것.
- 구현 힌트: `src/partner.js`의 `settingsView`에 버튼 `pts:addhook`(모달) 추가 → 모달에서 웹훅 URL 입력 → `HOOK` 정규식(이미 있음)으로 검증 → `rest(GET /webhooks/{id}/{token}, {auth:false})`로 유효성 확인 → `partners`에 `status='active', webhook=url, guild_name='수동 웹훅' 등`으로 INSERT(또는 전용 간단 저장) → 홍보 전송 로직(`sendPromo`/`promoPayload`, line ~235~255)은 그대로 재사용됨. 신청/채널 생성은 건너뜀.
- 테스트도 추가하고 `npm test` 통과 후 배포.

## 6. 주의 (보안·윤리)
- 이전에 사용자가 요청했다가 **거절한** 기능이 있음(절대 만들지 말 것): ① 인증을 가장해 OAuth `guilds.join` 토큰을 모아 몰래 다른 서버로 대량 이동시키는 "복구", ② 인증 시 IP·통신사·이메일 등 개인정보를 몰래 수집·표시. 동의·투명성 없는 대량 계정 이동/개인정보 수집은 거절할 것.
- 실제 사람·조직을 사칭하거나, 다른 스토어의 이름·로고·문구·이미지를 그대로 베끼지 말 것. 레이아웃/분위기 참고는 가능하나 브랜드는 A+ DECO 고유로.

---
이 문서는 레포 루트의 `HANDOFF.md`. 코드를 읽고, 위 5번 작업부터 사용자와 확인하며 진행하세요.
