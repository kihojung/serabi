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
npm start          # http://localhost:3000, DB는 data/coupons.db
npm test
```
환경 변수: `PORT`(기본 3000), `DB_FILE`(기본 data/coupons.db).

## API
| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/coupons?q=&category=` | 검색 (만료 쿠폰 제외, 코드 숨김) |
| GET | `/api/coupons/:id` | 상세 (코드 숨김) |
| POST | `/api/coupons` | 등록 (`title`, `brand`, `code` 필수) |
| POST | `/api/coupons/:id/download` | 다운로드 횟수 +1, 코드 반환 |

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
