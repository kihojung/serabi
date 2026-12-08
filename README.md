# 무료쿠폰포털 (ourclub.co.kr)

무료쿠폰을 검색·등록·다운로드하는 웹(PWA)과 모바일 앱(Capacitor).
웹 코드 한 벌로 사이트, 설치형 PWA, 안드로이드·iOS 앱을 모두 만듭니다.

## 구성
- `server/`: Node 22 내장 `http`와 `node:sqlite`만 쓰는 API 서버 (외부 의존성 없음)
- `public/`: PWA 프론트 (매니페스트, 서비스 워커, 오프라인 쿠폰함)
- `capacitor.config.json`: 앱 패키징 설정 (`webDir: public`)
- `test/`: `node --test` API 테스트

## 실행
```bash
npm run dev        # 개발용 로그인 켜고 실행 (http://localhost:3000)
npm start          # 운영 모드
npm test
```

| 환경 변수 | 설명 |
| --- | --- |
| `PORT` | 기본 3000 |
| `DB_FILE` | 기본 data/coupons.db |
| `KAKAO_REST_API_KEY` | 카카오 앱 REST API 키. 없으면 카카오 로그인 꺼짐 |
| `KAKAO_CLIENT_SECRET` | REST API 키의 클라이언트 시크릿 (새 앱은 기본으로 켜져 있음) |
| `KAKAO_REDIRECT_URI` | 예: `https://ourclub.co.kr/auth/kakao/callback` (카카오 개발자 콘솔에 같은 주소 등록) |
| `ADMIN_KAKAO_IDS` | 관리자로 지정할 카카오 회원번호, 쉼표로 구분. 한 번 로그인한 뒤 `/api/me`의 `providerId`에서 확인 |
| `DEV_LOGIN` | `1`이면 닉네임만으로 로그인하는 개발용 로그인 켜짐. 운영에서는 끄기 |

## 로그인과 검수
- 카카오 로그인 후 서버가 세션 토큰을 발급하고, 화면은 `Authorization: Bearer` 헤더로 보냅니다 (앱에서도 같은 방식).
- 쿠폰 등록은 로그인한 회원만 할 수 있고, 새 쿠폰은 `검수 대기`로 저장돼 공개 목록에 나오지 않습니다.
- 관리자는 하단 `검수` 탭에서 코드까지 확인하고 승인하거나, 사유를 적어 반려합니다. 등록자는 `쿠폰 등록` 탭에서 상태와 반려 사유를 봅니다.
- 관리자가 등록한 쿠폰은 바로 공개됩니다.

## API
| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/coupons?q=&category=` | 검색 (만료 쿠폰 제외, 코드 숨김) |
| GET | `/api/coupons/:id` | 상세 (코드 숨김) |
| POST | `/api/coupons` | 등록, 로그인 필요 (`title`, `brand`, `code` 필수). 검수 대기로 저장 |
| POST | `/api/coupons/:id/download` | 다운로드 횟수 +1, 코드 반환 |
| GET | `/api/my/coupons` | 내가 등록한 쿠폰과 검수 상태 |
| GET | `/api/me`, `/api/auth/config` | 내 정보, 켜진 로그인 방식 |
| GET | `/auth/kakao` → `/auth/kakao/callback` | 카카오 로그인 |
| POST | `/api/auth/logout` | 로그아웃 |
| GET | `/api/admin/coupons?status=pending` | 검수 목록 (관리자) |
| POST | `/api/admin/coupons/:id/approve`, `/reject` | 승인, 반려(`reason` 필수) (관리자) |

## 앱 빌드 (Capacitor)
```bash
npm install
npm run cap:add:android   # Android Studio 필요
npm run cap:add:ios       # macOS + Xcode 필요
npm run cap:sync
```
앱 안에서는 `public/config.js`가 API 주소를 `https://ourclub.co.kr`로 바꿉니다.
App Store 심사(가이드라인 4.2 최소 기능) 대비로 출시 전에 네이티브 푸시(`@capacitor/push-notifications`) 같은
기기 기능을 추가할 예정입니다.
앱 안의 카카오 로그인은 딥링크(앱 URL 스킴)나 카카오 SDK 연동이 더 필요합니다. 지금은 웹에서만 동작합니다.
