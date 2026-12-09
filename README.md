# 🎀 A+ DECO

Discord Components V2 봇 · Cloudflare Workers

| 기능 | 명령어 |
|---|---|
| 자판기 (자동충전 · 구매 DM 전송 · 후기) | `/자판기` `/자판기설정` |
| 티켓 (주제 · 로그 파일) | `/티켓설정` |
| 입장 환영 | `/환영채널 채널 [인증채널] [이용약관]` |
| 인증 (코드 입력 → 역할 지급) | `/인증설정` |

명령어는 모두 **서버 관리 권한**이 있는 사람만 보여요.

---

## 1. 디스코드 개발자 포털

1. <https://discord.com/developers/applications> → **New Application** → 이름 `A+ DECO`
2. **General Information**: `APPLICATION ID`, `PUBLIC KEY` 복사 · 아이콘은 `bot-avatar.png`
3. **Bot**: `Reset Token`으로 토큰 복사 · **Server Members Intent 켜기** (입장 환영에 필요)

## 2. Cloudflare 배포

데이터는 Durable Object 내장 SQLite에 저장돼서 D1 생성이 필요 없어요. 이미지·이모지·APK는 워커 번들에 포함돼요.

```bash
npm install
```

```bash
npx wrangler login
```

`wrangler.toml`의 `DISCORD_APPLICATION_ID`, `PUBLIC_URL`을 확인하고, 비밀값 2개 등록 (`SETUP_KEY`는 아무 긴 문자열):

```bash
npx wrangler secret put DISCORD_TOKEN
```

```bash
npx wrangler secret put SETUP_KEY
```

```bash
npx wrangler deploy
```

## 3. 초기 설정

1. 브라우저로 `https://<배포주소>/setup?key=<SETUP_KEY>` 열기
   → DB 생성 · 명령어 등록 · 커스텀 이모지 업로드 · Public Key 저장 · **Interactions Endpoint 자동 등록**
   **"모든 준비가 끝났어요"가 나올 때까지 새로고침** (보통 3번)
2. 봇 초대 (`APP_ID` 교체):
   `https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=8`
3. 서버 설정 → 역할에서 **A+ DECO 역할을 인증 역할보다 위로** 올리기

## 4. 서버에서 사용

1. `/자판기설정` → 로그채널 4개 · 계좌 · 카테고리 → 제품 → 재고 · 기타설정(최소 충전 금액, 공지)
2. `/자판기` → 이 채널에 패널 생성 (공지 · 제품 · 구매 · 충전 · 정보)
3. `/티켓설정` → 로그채널 · 티켓 카테고리 · 담당 역할 · 주제 추가 → **전송**
4. `/환영채널` → 채널 · 인증채널 · 이용약관 선택
5. `/인증설정` → 인증 역할 · 로그채널 → **전송하기**

## 5. 자동충전 APK (입금 받는 폰)

1. `/자판기설정` → **APK 연동** → **APK 다운로드** (폰에서 열기)
2. 설치 (출처를 알 수 없는 앱 허용)
3. 앱에 **서버 주소**와 **연동 키** 입력 → 저장 → **연결 테스트**
4. **알림 접근 허용** · **배터리 최적화 끄기**
5. 은행 앱 입금 알림(또는 은행 문자 알림)이 켜져 있는지 확인

### 동작 방식

```
유저: 충전 신청(입금자명, 금액) → 계좌 안내 · 대기
폰:   입금 알림 → APK → POST /api/deposit
서버: 대기 신청 중 [입금자명 + 금액] 일치 → 자동 승인 → 잔액 반영 · DM · 충전로그 갱신
```

- 신청보다 입금이 먼저 와도 30분 안에 신청하면 바로 승인돼요
- 같은 입금자명·금액의 대기 신청이 겹치면 금액을 바꾸도록 안내해요
- 일치하는 신청이 없으면 **관리자 로그**에 알림 → **충전 로그**의 `수동 승인`으로 처리
- 출금·카드결제·"○○님에게 보냈어요"는 무시
- 알림에 입금자 이름이 안 나오는 은행 앱은 자동 매칭이 안 돼요 (은행 문자 알림을 켜면 대부분 해결)

---

## 파일 구조

```
src/
  index.js       라우터 · 명령어 등록 · /setup · 크론
  vending.js     자판기 패널 · 제품 · 구매 · 정보 · 후기 · /자판기설정
  charge.js      충전 신청 · 입금 알림 매칭 · 수동 승인
  ticket.js      티켓
  community.js   입장 환영 · 인증
  gateway.js     입장 이벤트용 게이트웨이 (Durable Object)
  ui.js          Components V2 빌더 · 파스텔 테마 · 이모지
  db.js          저장소 (Durable Object SQLite, D1 호환 형태)
  assets.js      번들에 넣는 이미지 목록 (자동 생성)
public/
  img/           배너 14종 (jpg)
  emoji/         커스텀 이모지 39종 (deco_*)
  app/           입금알림 APK
android/         APK 소스 · build.sh
scripts/         이모지·배너·아이콘 생성기
test/            통합 테스트 · 은행 알림 파싱 테스트 · UI 미리보기
```

## 개발

```bash
npm test
```

이모지/배너 다시 만들기: `npm run assets` · APK 다시 빌드: `npm run apk` (Android SDK build-tools 35 필요)

> APK 서명 키 `android/release.keystore`는 꼭 백업하세요. 키가 바뀌면 기존 앱 위에 업데이트 설치가 안 돼요.

## 참고

- 무료 플랜으로 동작해요 (Workers · SQLite Durable Object · 1분 크론)
- 입장 환영은 게이트웨이 연결을 Durable Object가 유지해요. 1분마다 크론이 연결을 확인해요
- 로그채널을 비워두면 해당 로그는 보내지 않아요
