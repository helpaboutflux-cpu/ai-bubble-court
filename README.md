# ⚖️ AI 거품 법정 — 내가 판사야?

**AI 6곳이 추천한 제품, 정말 사도 될까.** 검사와 변호인의 **실제 GenRank.com 증거**를 읽고, 당신이 직접 판결봉을 내리는 **법정형 제품 검증 게임**.

- **라이브**: https://ai-bubble-court.helpaboutflux.workers.dev — Cloudflare Worker `ai-bubble-court` · **v1.2.0** · Version ID `f5fe88af-2fbc-4196-a4d9-dc59e60cd9dc`
- **실시간 API 근거 페이지**: https://ai-bubble-court.helpaboutflux.workers.dev/live — `/api/genrank/live` · `/api/genrank/runs` · `/api/genrank/entity/{slug}`
- **GitHub 저장소**: https://github.com/helpaboutflux-cpu/ai-bubble-court (공개 · MIT 라이선스)
- **데이터 기준**: GenRank API v2 · 방법론 `7.3` · **`2026-53 주` · `2026-12-27` 에디션** · **출처: GenRank.com · 2026-53 주** · 제품 `981` · 인용 `1,417` · 카테고리 `102` · AI 6곳(글로벌 4 · 네이버 2) — 지난주 `2026-52 주` 스냅샷과 비교 · 관측 `2026-12-28 07:59 KST`
- **규모**: 개별 재판정 `/trial/{slug}` **981개**(사이트맵 982 URL) · 검색 인덱스 981개 · 오늘의 사건 8건 자동 선정 · 판결 규칙 고정 가중치
- **런타임 GenRank API v2 연동 (v1.2.0)**: `src/genrank.js`가 `https://www.genrank.com/api/v2`의 `/runs`, `/categories/{key}/rankings`, `/entities/{id}/overview`를 실제 호출(Cache API + 메모리 캐시 10~60분 · 타임아웃 · 에러 시 번들 스냅샷 자동 폴백)
- **주간 자동 갱신**: `wrangler.toml` Cron Trigger(매일 06:00 KST · 일요일 03:00 KST) + `scheduled()` → `scripts/refresh_data.mjs` + `.github/workflows/weekly-refresh.yml` (예약 워크플로)
- **비용 0원**: KV 0개 · LLM 호출 0회 · GenRank API v2 쿼터는 Cache API 캐시로 절약(같은 요청 재호출 0) · 모든 수치 결정론적 계산

`/workspace/work/factbadge`(팩트쇼핑 본체)와는 **완전히 분리된 독립 프로토타입**입니다. 본체의 스냅샷은 읽기 전용으로 복사만 했고 한 글자도 수정하지 않았습니다.

---

## v1.2.0 — GenRank.com API v2 런타임 연동 · 주간 갱신 · 판결 후 동선

`2026-12-30 00:00 KST` 예선 심사에서 **"코드에서 GenRank.com API 호출을 찾지 못했습니다"(6명 중 3명)** 라는 사유로 예선 탈락(43.9/80)한 뒤, 정적 스냅샷만 있던 구조를 **실제 런타임 API v2 연동 + 근거 원문 링크 + 판결 후 다음 행동 + 주간 자동 갱신 구조**로 고친 버전입니다.

### 1) 런타임 호출 코드 — `src/genrank.js`

| 이 사이트 엔드포인트 (Worker) | 함수 | 실제 GenRank.com API v2 호출 | 반환 |
|---|---|---|---|
| `GET /api/genrank/runs` | `getRuns()` | `GET https://www.genrank.com/api/v2/runs?language=ko&weeks=4` | 최신 완료 주차(`latestCompleted`) · 스냅샷 대비 갱신 필요 여부(`updateAvailable`) · 응답 쿼터 헤더 |
| `GET /api/genrank/live` | `getLiveSummary()` | 위 `/runs` + `GET https://www.genrank.com/api/v2/categories/products-food-snacks/rankings?language=ko&limit=5` | 실시간 상태(`source: live / snapshot_fallback`) · 카테고리 상위 5 · 캐시 여부 · 쿼터 · Cron 점검 상태 |
| `GET /api/genrank/entity/{slug}` | `getEntityLive()` | `GET https://www.genrank.com/api/v2/entities/{entityId}/overview?language=ko` | 제품별 실시간 순위·점수·생성 시각 · 스냅샷 순위 일치 여부 |
| `scheduled()` Cron Trigger | `runScheduledCheck()` | `GET https://www.genrank.com/api/v2/runs?language=ko&weeks=2` | 새 완료 주차 감지 → Cache API에 점검 상태 기록 |

- **인증**: 서버 사이드 Worker secret `GENRANK_API_KEY` (`Authorization: Bearer …`) — 값은 코드·문서·응답·로그·오류문 어디에도 넣지 않습니다. `/api/health`는 설정 여부(`keyConfigured: true/false`)만 노출합니다.
- **캐시**: Cloudflare Cache API(`caches.default`) + 아이솔레이트 메모리 캐시 2중 — `/runs` 10분, `/rankings`·`/overview` 60분. 같은 요청은 GenRank API 쿼터(분 30 · 일 1,000 · 월 10,000)를 다시 쓰지 않습니다.
- **타임아웃·에러 폴백**: `AbortController` 4.5초 타임아웃. 키 없음(`NO_API_KEY`) · 429(`RATE_LIMITED`/`QUOTA_EXCEEDED`) · 5xx · 타임아웃 · 네트워크 오류 어느 경우에도 던지지 않고 `200` + `source: "snapshot_fallback"` + 이유를 반환하며, 번들 스냅샷(`src/data.json`)으로 판결·화면이 그대로 동작합니다.
- **화면 연결**: 로비 `#api` 스트립에 엔드포인트 4장 · 재판정의 **"실시간 GenRank API v2로 다시 확인"** 버튼 · `/live` 페이지(열면 `/api/genrank/live` 자동 호출, `?slug=`면 `/api/genrank/entity/{slug}`도 호출) · `/api/health`의 `api.genrankV2` 블록.

### 2) 원문 근거 링크 · 관측 주차 · 확인 시각

- **로비 사건 카드 8장** 모두에 카드 바로 아래 **GenRank 원문 링크 3종**(`항목 원문` `/ko-kr/e/…` · `질문 원문` `/ko-kr/q/…` · `카테고리 원문` `/ko-kr/c/…`) + 실제 인용 원문(있는 제품) + `관측 2026-53 주 (2026-12-27) · 확인 2026-12-28 07:59 KST · 인용 N건` 표기.
- **재판정 981개** 모두에 같은 3종 원문 링크 + 최대 3개 인용 원문 + 관측·확인 시각(`accused-src`). 예: 빈츠 `1위 / 712 · AI 0/6` → `https://www.genrank.com/ko-kr/e/%EB%B9%88%EC%B8%A0` · `https://www.genrank.com/ko-kr/q/food-snacks-best-general-2` · `https://www.genrank.com/ko-kr/c/products-food-snacks`.
- 없는 URL은 만들지 않습니다 — 모두 스냅샷의 `links`·`citations[].url` 실제 값입니다.
- `4.9배` 같은 실측 통계 옆에는 `/api/health`(계산 값 `stats.globalOnly/naverOnly/engineRatio`) 링크를 둡니다.

### 3) 판결 후 다음 행동 4가지 (판결 공개 화면 `#reveal` 안)

1. **① 다음 사건 계속 심리하기** — 다음 오늘의 사건 `/trial/{nextSlug}` (없으면 로비)
2. **② 내 판결 결과 링크 공유·복사** — 내 판결·데이터 판결·지수 요약 + 사건 링크를 클립보드로 복사
3. **③ 전체 판결 기록표** — 이 브라우저(localStorage)에 쌓인 내 판결을 **내 판결 vs AI 쏠림(데이터 기준 판결) vs 거품 의심 지수 vs 일치 여부** 표로 펼침
4. **④ 실시간 GenRank API 근거 보기** — `/live?slug={slug}` (실시간 API 응답 + GenRank 원문 링크)

### 4) 주간 자동 갱신 구조

- `wrangler.toml` `[triggers] crons = ["0 21 * * *", "0 18 * * 6"]` → `src/worker.js` `scheduled()` → `runScheduledCheck()`가 `/runs?language=ko&weeks=2`로 최신 완료 주차를 확인하고 Cache API에 점검 상태를 기록(`/api/genrank/live`의 `cron` 필드).
- `scripts/refresh_data.mjs` — 같은 `/runs` 확인 → 새 완료 주차가 있으면 같은 GenRank API v2 파이프라인의 새 스냅샷(fact-shopping `src/snapshot.json`·`prevweek.json`)으로 교체 → `build_data.mjs` → `test_rules.mjs`·`test_genrank.mjs` → (옵션) deploy. 지금 실행하면 `✓ 이미 최신 주차입니다 (2026-12-27). 갱신 불필요.`로 끝납니다.
- `.github/workflows/weekly-refresh.yml` (사본 템플릿 `scripts/github-workflow-weekly-refresh.yml`) — 매주 일요일 03:00 KST(토 18:00 UTC) + `workflow_dispatch` 예약 실행. 저장소 secret `GENRANK_API_KEY`·`CLOUDFLARE_API_TOKEN`이 없으면 건너뛰고 notice를 남깁니다.
- 새 스냅샷이 배포되면 오늘의 사건 8건·지난주 대비 수치·관측 시각이 하드코딩 없이 자동 갱신됩니다.

### 5) 스타일 구조 — `src/styles.css` (canonical)

- 법정 디자인 토큰(`--ink #12100D`, `--paper #F4EDDF`, `--red #D5352A`, `--gold #C9A24B` 등)과 컴포넌트 규칙을 **`src/styles.css`** 한 파일에 문서화된 헤더와 함께 정리했습니다. `scripts/sync_styles.mjs`가 `public/styles.css`로 동기화하며, `test_rules.mjs`가 두 파일 동일성을 검사합니다.
- 이모지 0 · 자체 SVG 아이콘(`src/render.js` P 맵) · Pretendard Variable · 판결문 캔버스 카드(1080×1350) — 흔한 AI 템플릿을 쓰지 않은 직접 작성 테마입니다.

### 6) v1.2.0 화면 캡처 (`shots/`)

- [`shots/v12-lobby-cases.png`](shots/v12-lobby-cases.png) — 로비 오늘의 사건 카드 8장 아래 GenRank 원문 링크 3종(항목·질문·카테고리) + 인용 원문 + `관측 2026-53 주 (2026-12-27) · 확인 2026-12-28 07:59 KST`
- [`shots/v12-verdict-actions.png`](shots/v12-verdict-actions.png) — 판결 공개 화면의 **판결 후 다음 행동 4가지** + **전체 판결 기록표**(내 판결 vs AI 쏠림 기준 판결 vs 거품 의심 지수 vs 일치)
- [`shots/v12-live-api.png`](shots/v12-live-api.png) — `/live?slug=빈츠` 실시간 GenRank API v2 응답(LIVE · 완료 2939문항 · 스낵 및 과자 상위 5 · 제품 개요 순위 일치 · 쿼터 헤더)

### 7) v1.2.0 검증

- `node scripts/test_rules.mjs` → **85/85 통과** (v1.1.0의 70개 + v1.2.0 15개: 버전·스타일 동일성·로비 원문 링크/관측 시각/api-strip·981개 재판정 판결 후 4동선·`/live` SSR·갱신 스크립트·워크플로·`src/genrank.js` 실제 fetch)
- `node scripts/test_genrank.mjs` → **36/36 통과** (네트워크 0 · fetch 모의: 실제 URL/Authorization 헤더/쿼터 파싱/메모리 캐시/429·타임아웃 폴백/새 주차 감지/Worker 라우트·404·`scheduled()`)
- 라이브 스모크(`2026-12-30`): `/api/health` `version 1.2.0 · keyConfigured true` · `/api/genrank/runs` `source live · latestCompleted 2026-12-27 · updateAvailable false` · `/api/genrank/live` `source live · 스낵 및 과자 상위 5(빈츠 1위 77.9)` · `/api/genrank/entity/빈츠` `source live · rank 1/712 · rankMatchesSnapshot true` · `/live`·`/live?slug=빈츠`·`/`·`/trial/빈츠` 200.

---

## 실제 화면 (데스크톱 · 모바일 · 판결 카드)

라이브 배포본(`https://ai-bubble-court.helpaboutflux.workers.dev`, v1.1.0)을 Playwright(Chromium)로 실제 촬영한 화면입니다 — `python3 scripts/qa_shots.py`로 캡처했고, 모든 컷에서 **콘솔 오류 0 · 페이지 오류 0 · 가로 오버플로 0 · 깨진 이미지 0**을 확인했습니다(`shots/qa-report.json` **49/49** · `shots/qa-v11-tech.json` **26/26**).

| # | 화면 | 파일 | 크기 | 무엇을 보여 주나 |
|---|---|---|---|---|
| 1 | 법정 로비 `/` (데스크톱) | [`shots/lobby-desktop.png`](shots/lobby-desktop.png) | 1440×900 | "내가 판사야?" 히어로 · **COURT RECORD**(981 제품 · 1,417 인용 · 4.9배 · 블로그·커뮤니티 20.5%) · 981개 제품 검색 · 상단 `출처: GenRank.com · 2026-53 주` |
| 2 | 재판정 `/trial/airpods-pro-3` 판결 공개 (데스크톱) | [`shots/trial-verdict-desktop.png`](shots/trial-verdict-desktop.png) | 1440×900 | 나의 판결 도장 "보류" vs **데이터 기준 판결**(거품 의심 지수 22/100) · 산출 근거 +20/+6/+18/−14/−8 |
| 3 | 재판정 판결 공개 (모바일) | [`shots/trial-mobile.png`](shots/trial-mobile.png) | 390×844 | 같은 판결 공개 화면의 390px 1열 레이아웃 — 도장 · 지수 게이지 · 산출 근거 |
| 4 | 공유 판결문 PNG | [`shots/verdict-card-airpods.png`](shots/verdict-card-airpods.png) | 1080×1350 | "판결문 PNG 저장"으로 내려받은 한 장짜리 판결문 — 내 판결·데이터 판결·산출 근거·`출처: GenRank.com · 2026-53 주`·사건 URL |

### 1. 법정 로비 `/` — 1440×900
![AI 거품 법정 로비 — 내가 판사야? COURT RECORD와 981개 제품 검색](shots/lobby-desktop.png)

### 2. 재판정 판결 공개 `/trial/airpods-pro-3` — 1440×900
![애플 에어팟 프로 3 재판정 — 나의 판결 보류와 데이터 기준 판결 22점 산출 근거](shots/trial-verdict-desktop.png)

### 3. 모바일 판결 공개 — 390×844
![애플 에어팟 프로 3 모바일 판결 공개 — 보류 도장과 거품 의심 지수 22/100](shots/trial-mobile.png)

### 4. 공유 판결문 카드 — 1080×1350
![AI 거품 법정 공유 판결문 — 애플 에어팟 프로 3 보류 판결](shots/verdict-card-airpods.png)

> 추가 컷(같은 `shots/` 폴더): `lobby-desktop-full.png`·`lobby-mobile.png`·`lobby-search.png`(즉시 검색) · `trial-desktop-top.png`(기소장 + 근거 원문 3종 링크) · `trial-verdict-guilty-desktop.png`(필립스 아벤트 49점 "거품 기각") · `trial-mobile-defense.png`(모바일 변호인 탭) · `search-slow-notice.png`(2.5초 지연 안내) · `gavel-frame.png`

---

## 누가, 언제 여나

- **누가**: **결제/리뷰 직전 "이 제품 진짜인지 AI 거품인지" 30초 만에 증거로 판단하고 싶은 소비자.** 스펙 비교표가 아니라 "AI 6곳이 실제로 이 제품을 추천했는지, 어디서 인용했는지"를 자기 눈으로 확인하고 싶을 때 — 모델명이 비슷한 전자기기(에어팟 프로 3), 가격대가 넓은 가전(필립스 아벤트), 입소문만 도는 스낵·화장품을 살 때.
- **언제**: 쿠팡·네이버에서 **결제 버튼을 누르기 직전**, 유튜브·블로그 리뷰를 본 직후, "이거 진짜 1위야?"가 궁금해진 순간. 로비 검색창에 제품명을 넣거나 오늘의 재판 사건 8건 중 하나를 누르면 바로 법정이 열립니다.
- **무엇을 하나**: 검사 측(거품 의심)과 변호인 측(진짜 가치) 증거를 다 읽고 **구매 승인(무죄) · 보류(관망) · 거품 기각(유죄)** 중 하나로 판결봉을 내립니다 → 내 판결 vs 데이터 기준 판결(거품 의심 지수 0~100)과 항목별 가산·감산 근거가 공개 → 마음에 들면 **판결문 PNG·링크**로 공유하고, 같은 카테고리 **대체 1위 증인**을 이어서 재판합니다.
- **재방문 — 매주 일요일 새 측정 주 사건 업데이트**: GenRank.com은 측정 주마다 새 에디션을 냅니다. 새 스냅샷이 들어오면 `오늘의 재판 사건 8건`이 **하드코딩 없이 자동 재선정**되고, 모든 재판정의 "지난주 대비" 수치가 갱신됩니다. 실제로 `2026-52 주 → 2026-53 주`에 이렇게 바뀌었습니다 — 애플 에어팟 프로 3 `6/6 → 4/6` · 필립스 아벤트 `5/6 → 1/6` · Logitech MX Keys S `2/6 → 5/6` · VetriScience `136위 → 9위(+127)` · 라네즈 네오 쿠션 `9위 → 44위(−35)`.

---

## 실측 반전 팩트 (`2026-53 주` · GenRank.com API v2 스냅샷에서 실시간 계산 · 하드코딩 0)

| # | 반전 팩트 | 실측 수치 | 확인 방법 / 화면 |
|---|---|---|---|
| 1 | **국내 AI 사각지대** — 한국어 AI 2곳이 통째로 빠진 제품이 글로벌만 추천된 제품의 1/4.9 | 글로벌 AI만 추천 **235개** vs 국내 AI만 추천 **48개** = **4.9배** (둘 다 234개 · 어느 쪽도 0곳 478개 = 48.7%) | 로비 COURT RECORD 4번째 칸 · `/api/health` `stats.globalOnly/naverOnly/engineRatio` |
| 2 | **인용 출처 편중** — AI 답변의 근거 5건 중 1건이 블로그·커뮤니티 | 블로그·커뮤니티 인용 **20.5%** (**290 / 1,417건**) | 로비 COURT RECORD 막대 · `/api/health` `stats.ugcPct` |
| 3 | **1위인데 0/6** — 카테고리 1위인데 AI 6곳 어디도 언급 안 함 | **빈츠** — 스낵 및 과자 **1위 / 712개**, AI 합의 **0/6** (인용 0건) → 거품 의심 **48점 · 거품 기각(유죄)** | `/trial/빈츠` |
| 4 | **만장일치 붕괴** — 지난주 5곳이 꼽았는데 이번 주 1곳만 | **필립스 아벤트 스팀 건조 일체형 소독기** `5/6 → 1/6` → **49점 · 거품 기각(유죄)** | `/trial/필립스-아벤트-스팀-건조-일체형-소독기` |
| 5 | **국내 AI 0/2** — 에어팟 프로 3는 글로벌 4곳 만장일치, 네이버 AI 2곳은 침묵. 지난주 6/6에서 하락 | **애플 에어팟 프로 3** `6/6 → 4/6` · 글로벌 **4/4** · 국내 **0/2** → **22점 · 보류(관망)** | `/trial/airpods-pro-3` |
| 6 | **역주행 상승** — 지난주 2/6 → 이번 주 5/6 | **Logitech MX Keys S** `2/6 → 5/6` · 글로벌 4/4 → **0점 · 구매 승인(무죄)** | `/trial/logitech-mx-keys-s-2` |
| 7 | **4주 급등 · 급락** | **VetriScience** `136위 → 9위 (+127)` · **라네즈 네오 쿠션 더 글로우** `9위 → 44위 (−35)` | `/trial/vetriscience-2` · `/trial/laneige-neo-cushion` |
| 8 | **거품 의심 지수 분포** (981개 전 제품 고정 규칙 채점) | 구매 승인(무죄) **302** · 보류 **543** · 거품 기각(유죄) **136** | `node scripts/test_rules.mjs` |

- 모든 수치는 `src/data.json`(GenRank.com `2026-53 주` 스냅샷)에서 계산되며, 화면·API·판결문 PNG 어디에도 하드코딩된 제품 수치가 없습니다.
- 출처 표기: **`출처: GenRank.com · 2026-53 주`** — 로비 상단·재판정 사건 경로·기소장 아래·푸터·판결문 PNG·OG 이미지에 표시.

---

## 빠른 시작 · 로컬 실행 · 테스트 · 배포

| 하고 싶은 것 | 한 줄 |
|---|---|
| 라이브 확인 | https://ai-bubble-court.helpaboutflux.workers.dev · `/api/health` → `version: "1.2.0"` · `week: "2026-53 주"` · `api.genrankV2.keyConfigured: true` |
| 실시간 API 근거 | https://ai-bubble-court.helpaboutflux.workers.dev/live · `/api/genrank/live` · `/api/genrank/runs` · `/api/genrank/entity/{slug}` |
| 단위 · SSR 테스트 (네트워크 0) | `npm test` = `node scripts/test_rules.mjs` **85/85** + `node scripts/test_genrank.mjs` **36/36** |
| 새 주차 확인 (선택) | `GENRANK_API_KEY=… node scripts/refresh_data.mjs` → `/runs` 확인 · `--apply`로 새 스냅샷 재빌드 |
| 데이터 재생성 (선택) | `node scripts/build_data.mjs` (= `npm run data`) → `src/data.json` · `node scripts/sync_styles.mjs` → `public/styles.css` |
| 로컬 실행 | `npx wrangler dev` → http://127.0.0.1:8787 (로컬도 `.dev.vars`에 `GENRANK_API_KEY`를 두면 라이브 호출) |
| 배포 | `wrangler deploy` (= `npm run deploy`) — 환경변수 `CLOUDFLARE_API_TOKEN`만 사용 · 시크릿 `wrangler secret put GENRANK_API_KEY` |
| 라이브 QA · 스크린샷 재촬영 | `python3 scripts/qa_shots.py` → 49개 검사 + `shots/*.png` · `python3 scripts/qa_v11_tech.py` → 26개 검사 |

**요구 사항**: Node.js 22 이상 · Cloudflare 계정(무료 플랜) · (라이브 QA만) Python 3.12 + Playwright Chromium. 빌드 도구 없음 — `wrangler` 하나로 배포하는 Cloudflare Worker(`wrangler.toml` → `main = "src/worker.js"`, 정적 자산 `public/`).

| 단계 | 명령 | 설명 |
|---|---|---|
| 단위 · SSR 테스트 | `npm test` (`node scripts/test_rules.mjs` + `node scripts/test_genrank.mjs`) | 네트워크 0 · 규칙·SSR **85/85** + GenRank API v2 클라이언트·Worker 라우트 **36/36** = **121/121** |
| 데이터 빌드 | `node scripts/build_data.mjs` (= `npm run data`) | `scripts/source-*.json` → `src/data.json` (1.6 MB · gzip 약 250 KB, `eid`·`observedAt` 포함) |
| 스타일 동기화 | `node scripts/sync_styles.mjs` (= `npm run styles`) | `src/styles.css`(canonical) → `public/styles.css` · `--check`로 동일성 검사 |
| 주간 데이터 확인·갱신 | `node scripts/refresh_data.mjs [--apply] [--deploy]` (= `npm run refresh`) | GenRank API v2 `/runs`로 새 완료 주차 확인 → 새 스냅샷이면 재빌드·테스트 |
| 로컬 실행 | `npx wrangler dev` | http://127.0.0.1:8787 · KV 없이 동작 · `.dev.vars`에 `GENRANK_API_KEY`가 있으면 라이브 호출, 없으면 스냅샷 폴백 |
| 배포 | `npx wrangler deploy` (= `npm run deploy`) | Worker `ai-bubble-court` → https://ai-bubble-court.helpaboutflux.workers.dev · `CLOUDFLARE_API_TOKEN` 환경변수 · `wrangler secret put GENRANK_API_KEY` |
| 라이브 QA (Playwright) | `python3 scripts/qa_shots.py` | 로비·재판정·판결 공개·모바일·404·API 49개 검사 + `shots/*.png` 재촬영 → `shots/qa-report.json` |
| v1.1 기술 QA (Playwright) | `python3 scripts/qa_v11_tech.py` | 메타·JSON-LD·근거 원문 링크·느린 `/api/search` 2.5초 안내 26개 검사 → `shots/qa-v11-tech.json` |

**환경변수 · 바인딩 · 시크릿 이름** (값은 비공개 — 코드·문서·로그에 값 0건):

| 이름 | 종류 | 쓰는 곳 |
|---|---|---|
| `SITE_BASE` | `[vars]` (`wrangler.toml`) | 사이트 기준 URL — canonical · og:url · sitemap · Cache API 키 기준 |
| `COURT_VERSION` | `[vars]` (`wrangler.toml`) | `1.2.0` — `/api/health` version · CSS/JS 캐시 버스팅 `?v=` |
| `GENRANK_API_BASE` | `[vars]` (`wrangler.toml`) | `https://www.genrank.com/api/v2` — 런타임 GenRank API v2 베이스 URL |
| `GENRANK_API_TIMEOUT_MS` | `[vars]` (`wrangler.toml`) | `4500` — GenRank API 호출 AbortController 타임아웃(ms) |
| `ASSETS` | Assets 바인딩 (`wrangler.toml`) | `public/` 정적 자산 (styles.css · app.js · og.png · favicon.svg · Pretendard 폰트) |
| `GENRANK_API_KEY` | **Worker secret** (`wrangler secret put GENRANK_API_KEY`) | 런타임 GenRank.com API v2 호출 `Authorization: Bearer …` — 값은 비공개, `/api/health`는 설정 여부만 노출 |
| `CLOUDFLARE_API_TOKEN` | **배포 명령 실행 시 환경변수만** | `wrangler deploy` 인증 — 앱 런타임에는 쓰지 않음 |
| Cron Trigger | `[triggers] crons` (`wrangler.toml`) | `0 21 * * *` 매일 06:00 KST · `0 18 * * 6` 일요일 03:00 KST → `scheduled()` → `/runs` 점검 |

- KV 0개 · LLM 0회. `GENRANK_API_KEY`는 Worker secret으로만 존재하며, 미설정·한도 초과(429)·타임아웃·5xx이면 번들 스냅샷으로 자동 폴백합니다(응답의 `source: "snapshot_fallback"`과 `fallback.code`에 이유 표기).

---

## GenRank.com API v2 데이터 출처 & 활용 경로

- **출처 표기**: `출처: GenRank.com · 2026-53 주` (방법론 `7.3` · `2026-12-27` 에디션)
- **Base URL** `https://www.genrank.com/api/v2` · **공식 문서** https://www.genrank.com/api/v2/docs.md · **인증** `Authorization: Bearer $GENRANK_API_KEY` (스냅샷 빌드 시에만) · **모든 요청은 `GET`**
- **v1.2.0부터 이 Worker는 런타임에 GenRank.com API v2를 실제 호출합니다** — `src/genrank.js`의 `genrankGet()`이 `https://www.genrank.com/api/v2`로 `GET /runs`, `GET /categories/{key}/rankings`, `GET /entities/{id}/overview`를 호출합니다(위 표의 1~8번 스냅샷 빌드 경로와 같은 API). Cache API + 메모리 캐시(10~60분)로 쿼터를 아끼고, 실패하면 `2026-53 주` 스냅샷(`src/data.json`)으로 폴백해 판결이 항상 결정론적으로 동작합니다.
- 스냅샷은 같은 측정 주를 쓰는 자매 서비스 팩트쇼핑의 빌드 파이프라인이 GenRank API v2에서 수집한 것을 읽기 전용으로 복사했습니다 — `scripts/source-snapshot.json`(2026-53 주 · 방법론 7.3) · `scripts/source-prevweek.json`(2026-52 주 비교) · `scripts/source-images.json`(제품 사진) · `scripts/source-brands.json`(브랜드 항목 385개 제외용). `node scripts/build_data.mjs`가 `src/data.json`으로 압축합니다.

### 스냅샷 빌드 엔드포인트 (GenRank.com API v2 → `2026-53 주` 스냅샷)

| # | 용도 | 메서드 · 경로 (실제 쿼리까지) | 파라미터 | 수집 스크립트 | 이 앱에서 쓰이는 곳 |
|---|---|---|---|---|---|
| 1 | 완료 주차 목록 | `GET /runs?language=ko&weeks=3` | `language=ko` · `weeks=3` | `scripts/build_snapshot.py` | 측정 주 `2026-53 주 · 2026-12-27` 선택 → `meta.weekLabel`·`weekStart`·`methodologyVersion` |
| 2 | 쇼핑 카테고리 목록 | `GET /categories?language=ko` | `language=ko` | `scripts/collect_catalog.py` | `products-*` 하위 쇼핑 카테고리 **102개** 선별 → 카테고리명·순위 |
| 3 | 카테고리 순위 | `GET /categories/{key}/rankings?language=ko&limit=10` | `key` · `language=ko` · `limit=10` | `scripts/collect_catalog.py` · `scripts/build_snapshot.py` | 제품 순위(`rank`/`total`) · 대체 1위(`alts`) · 지난주 순위(`prevRank`) |
| 4 | 카테고리 질문 목록 | `GET /categories/{key}/questions?language=ko` | `key` · `language=ko` | `scripts/collect_catalog.py` | 제품이 등장하는 대표 질문 선택 |
| 5 | 카테고리 4주 추이 | `GET /categories/{key}/history?language=ko&weeks=4&top=10` | `key` · `weeks=4` · `top=10` | `scripts/collect_catalog.py` | `trend` 4주 순위 → 4주 급등·급락 사건 |
| 6 | 항목 요약 | `GET /entities/{id}/overview?language=ko` | `id` = 엔티티 이름/슬러그 | `scripts/build_snapshot.py` | 제품 카테고리 순위·질문·인용 → 오늘의 사건 원형 선정 |
| 7 | 질문별 결과 | `GET /questions/{slug}/results?language=ko` | `slug` · `language=ko` | `scripts/build_snapshot.py` · `scripts/collect_catalog.py` | AI 6곳 합의(`mentioned`·`models`·모델별 순위), 인용 URL(`citations`) → 증거 카드·판결 점수 |
| 8 | 이름 → 항목 검색 | `GET /entities/search?q={term}&language=ko&limit=8` | `q` · `language=ko` · `limit=8` | `scripts/discover_search.py` | 새 카테고리 제품 후보 탐색 |

> 1~8은 팩트쇼핑 빌드 파이프라인(`scripts/*.py` · `build_prevweek.mjs`)이 `scripts/source-*.json`을 만들 때 호출한 GenRank.com API v2 경로를 그대로 옮긴 것입니다. 이 저장소의 `scripts/build_data.mjs`는 네트워크를 쓰지 않고 `scripts/source-*.json`만 읽습니다.

### 항목 · 질문 · 인용 원문 직접 링크

| 데이터 옆 원문 | URL 형태 | 이 앱에서 보이는 곳 |
|---|---|---|
| **항목(제품) 원문** | `https://www.genrank.com/ko-kr/e/{entity}` | 재판정 "근거 원문 · 항목 원문" · 증거 카드의 `GenRank 항목 원문` |
| **질문 원문** | `https://www.genrank.com/ko-kr/q/{question}` | 재판정 "질문 원문" · 증거 카드의 `GenRank 질문 원문` |
| **카테고리 원문** | `https://www.genrank.com/ko-kr/c/{category}` | 재판정 "카테고리 원문" · 증거 카드의 `GenRank 카테고리 원문` |
| **AI가 실제로 인용한 원문** | 스냅샷의 `citations[].url` (블로그·커뮤니티·언론·쇼핑 플랫폼·영상) | 증거 카드의 `○○ 원문` 링크 |
| **GenRank.com 홈 · API 문서** | `https://www.genrank.com/ko-kr` · `/api/v2/docs.md` | 로비 COURT RECORD 하단 · 푸터 · 재판정 사건 경로 |

- 예시(`airpods-pro-3`): 항목 `https://www.genrank.com/ko-kr/e/apple-airpods-pro-3-2` · 질문 `https://www.genrank.com/ko-kr/q/electronics-audio-best-general-3` · 카테고리 `https://www.genrank.com/ko-kr/c/products-electronics-audio`
- 재판정 첫 HTML에는 **항목·질문·카테고리 원문 링크 3종**(`class="accused-src"`)과 증거 카드 링크(에어팟 프로 3 기준 12개)가 모두 SSR로 들어 있습니다(981개 전 페이지 항목 원문 링크 확인: `node scripts/test_rules.mjs`의 `ssr trials: all 981 GenRank entity link in first HTML`).

### 데이터 파이프라인 (읽기 전용 · 수치 지어내기 0)

```
scripts/source-snapshot.json  ← GenRank API v2 2026-53 주 스냅샷 복사본 (방법론 7.3, 수정 없음)
scripts/source-prevweek.json  ← 2026-52 주 비교용 스냅샷 복사본
scripts/source-images.json    ← 제품 사진 폴백 맵 복사본
scripts/source-brands.json    ← 브랜드 항목 슬러그 385개 (브랜드 항목은 제품 재판에서 제외)
        │  node scripts/build_data.mjs
        ▼
src/data.json  (1.55 MB · gzip 약 240 KB) — 981개 제품 · 검색 인덱스 981 · 실측 통계
```

- 원본 스냅샷의 값만 옮기며 어떤 수치도 지어내지 않습니다. 통계(`ugcPct`, `engineRatio` 등)도 `data.json` 생성 시 원본 필드에서 계산합니다.
- 소스를 갱신하려면 새 측정 주의 `snapshot.json`·`prevweek.json`을 `scripts/source-*.json`으로 복사한 뒤 `npm run data && npm test && npm run deploy`.

---

## 흐름

```
법정 로비 /  →  사건 선택(또는 981개 제품 검색)  →  재판정 /trial/{slug}
→  검사 vs 변호인 증거 공방  →  판결봉(구매 승인 · 보류 · 거품 기각)
→  판결 공개(내 판결 vs 데이터 기준 판결 · 산출 근거 · 이 브라우저 기록)
→  공유 판결문 PNG / 링크 복사  →  대체 1위 증인 소환 · 다음 사건
```

### 1. 법정 로비 `/`
- **오늘의 재판 사건 8건** — 8가지 반전 원형을 실제 스냅샷에서 자동 선정 (하드코딩 없음, `2026-53 주` 기준)
  1. **합의 붕괴** — 필립스 아벤트 스팀 건조 일체형 소독기 · `5/6 → 1/6` · 49점 유죄
  2. **국내 AI 사각지대** — 애플 에어팟 프로 3 · `글로벌 4/4 · 국내 0/2` (지난주 6/6 → 4/6) · 22점 보류
  3. **커뮤니티 인용** — 메로나 · `인용 2/2 커뮤니티` · 17점 보류
  4. **1위인데 0/6** — 빈츠 · `1위 / 712 · AI 0/6` · 48점 유죄
  5. **역주행 상승** — Logitech MX Keys S · `2/6 → 5/6` · 0점 무죄
  6. **4주 급등** — VetriScience · `136위 → 9위 (+127)` · 16점 보류
  7. **국내 AI만** — 루메나 무드등 SPACE S · `국내 2/2 · 글로벌 0/4` · 19점 보류
  8. **4주 급락** — 라네즈 네오 쿠션 더 글로우 · `9위 → 44위 (-35)` · 24점 보류
- **사건 검색**: 981개 제품 이름·브랜드·모델명·카테고리 즉시 필터 (`↑↓` + `Enter`). 즉시 결과가 없으면 `/api/search?q=`로 서버에서 한 번 더 찾고, 응답이 **2.5초를 넘기면** `응답이 지연되고 있어요 — 잠시만 기다려 주세요` + `[다시 시도]` `[취소]`를 표시합니다(AbortController).
- **법정 기록 카드**: 실측 통계만 표시 — `글로벌 AI만 235 vs 국내 AI만 48 (4.9배)`, `블로그·커뮤니티 인용 20.5% (290/1,417)`
- **법정 규칙**: 판결 규칙·가중치 안내

### 2. 재판정 `/trial/{slug}`
- **사건 헤더**: 사건번호 · 카테고리 · 피고인 이름 · 실제 제품 이미지(없거나 실패하면 모노그램) · 기소장 한 줄 · **근거 원문 3종 링크** · 핵심 수치 4종
- **증거 공방** (데스크톱 2단 / 모바일 탭)
  - **검사 측 · 거품 의심**: 주간 합의 이탈 · 국내/글로벌 AI 누락 · 블로그·커뮤니티 인용 쏠림 · 고순위·저합의 · 인용 0건 · 낮은 포함률 · 4주 하락
  - **변호인 측 · 진짜 가치**: 카테고리 순위 · AI 합의 수 · 글로벌/국내 교차 추천 · 주간 상승 · 4주 순위 상승 · 공식몰·언론·쇼핑 플랫폼·영상 인용
  - 모든 카드에 **GenRank.com 원문 링크**(`/ko-kr/e|q|c/...`)와 **AI가 실제 인용한 URL** 연결
- **판결**: `구매 승인 (무죄)` · `보류 (관망)` · `거품 기각 (유죄)` — 판결봉 SVG 애니메이션 + 도장 "쾅!"
- **판결 공개**: 내 판결 vs 데이터 기준 판결 일치 여부 · 거품 의심 지수(0~100) 게이지 · 항목별 가산/감산 근거 · **이 브라우저(localStorage) 판결 기록**(다른 사용자 통계가 아님을 명시) · 판결문 캔버스 카드(PNG 저장·링크 복사·공유) · 대체 1위 증인 소환 · 다음 사건

### 3. 판결 규칙 (고정 가중치, 전 제품 동일)
점수 = **검사 가중 합 − 변호인 가중 합**, 0~100으로 클램프.

| 구분 | 항목 | 가중치 |
|---|---|---|
| 검사 (+) | 주간 합의 이탈 (1/2/3/4곳+) | +10 / +20 / +30 / +40 |
| 검사 (+) | 직전 만장일치(6/6) 붕괴 | +6 |
| 검사 (+) | 국내 AI 0/2 누락 (글로벌 1~2/3+곳만) | +8 / +14 / +18 |
| 검사 (+) | 글로벌 AI 0/4 누락 (국내 1/2곳만) | +8 / +12 |
| 검사 (+) | 블로그·커뮤니티 인용 비중 (34%+/50%+/100%) | +7 / +14 / +28 |
| 검사 (+) | 고순위·저합의 (1~3위 0/6, 1~10위 0/6, 1~3위 1~2/6) | +34 / +18 / +22·+12 |
| 검사 (+) | 인용 원문 0건 | +14 |
| 검사 (+) | 4주 포함률 35% 미만 / 20% 미만 | +4 / +8 |
| 검사 (+) | 약한 합의 1/6 · 2/6 | +4 / +10 |
| 검사 (+) | 4주 순위 하락 20계단+ / 50계단+ | +8 / +14 |
| 변호인 (−) | AI 합의 3 · 4 · 5 · 6곳 | −6 / −14 / −24 / −30 |
| 변호인 (−) | 글로벌·국내 AI 교차 추천 (합의 4곳+) | −8 |
| 변호인 (−) | 주간 합의 상승 +1 / +2 / +3곳+ | −5 / −12 / −22 |
| 변호인 (−) | 4주 순위 상승 +8 / +20 / +50계단+ | −3 / −6 / −8 |
| 변호인 (−) | 공식몰·언론 등 신뢰 출처 1건 / 2건+ (합의 3곳+) | −4 / −8 |

- `0~14` **구매 승인 (무죄)** · `15~44` **보류 (관망)** · `45~100` **거품 기각 (유죄)**
- 합의 데이터가 없는 20개 뷰티 항목은 유·무죄를 단정하지 않고 `보류 (합의 데이터 없음)`로 처리
- 판결 공개 화면에 **항목별 점수와 설명이 그대로 표시**되며, `/api/trial/{slug}` 로도 같은 근거를 제공

---

## 구조

```
bubble-court/
├─ .github/workflows/
│  └─ weekly-refresh.yml    매주 일 03:00 KST(토 18:00 UTC) + workflow_dispatch — /runs 확인 → 스냅샷 재빌드 → 커밋 → wrangler deploy
├─ wrangler.toml            Worker 설정 (assets=./public, KV 없음, vars SITE_BASE·COURT_VERSION·GENRANK_API_BASE·GENRANK_API_TIMEOUT_MS, [triggers] crons 2개)
├─ src/
│  ├─ worker.js             라우팅(+scheduled): / · /live · /trial/{slug} · /api/health · /api/cases · /api/trial/{slug} · /api/search · /api/genrank/{runs,live,entity/{slug}} · /sitemap.xml · /robots.txt
│  ├─ genrank.js            **런타임 GenRank.com API v2 클라이언트** — fetch + Bearer + AbortController 타임아웃 + Cache API/메모리 캐시 + 스냅샷 폴백 + Cron 점검
│  ├─ rules.js              도메인 분류 · 거품 의심 지수/판결 · 오늘의 사건 8건 선정 · 증거/기소장 생성
│  ├─ render.js             SSR HTML (로비 · 재판정 · /live · 404) + 고유 title/description/canonical/og/JSON-LD + 판결 후 4동선
│  ├─ styles.css            **스타일 원본(canonical)** — 법정 디자인 토큰 문서화 헤더 + 컴포넌트 규칙 (sync_styles.mjs가 public/로 복사)
│  └─ data.json             build_data.mjs 산출물 (981개 제품 · 1,417 인용 · eid · observedAt)
├─ public/
│  ├─ styles.css            src/styles.css 동기화 사본(서빙용) — 잉크/크림 판결문/버밀리온 도장/골드 저울 테마 · 반응형(390·1440)
│  ├─ app.js                검색(+ /api/search 폴백·2.5초 지연 안내) · 모바일 탭 · 판결 공개 · 애니메이션 · localStorage · 캔버스 판결문 · PNG/복사/공유
│  ├─ og.png                1200×630 OG 이미지 (라이브 로비 화면)
│  ├─ fonts/PretendardVariable.woff2
│  └─ favicon.svg
├─ scripts/
│  ├─ build_data.mjs        데이터 압축 빌드 (source-*.json → src/data.json)
│  ├─ sync_styles.mjs       src/styles.css → public/styles.css 동기화 (--check로 검사)
│  ├─ github-workflow-weekly-refresh.yml  주간 갱신 워크플로 사본 (실제: .github/workflows/weekly-refresh.yml)
│  ├─ refresh_data.mjs      주간 갱신 — GenRank API v2 /runs 확인 → 새 스냅샷 → 재빌드 → 테스트 (--apply/--deploy)
│  ├─ test_rules.mjs        단위·SSR 검증 85개 (v1.2.0 15개 포함)
│  ├─ test_genrank.mjs      GenRank API v2 클라이언트·Worker 라우트 검증 36개 (fetch 모의, 네트워크 0)
│  ├─ qa_shots.py           라이브 Playwright QA 49개 + 스크린샷
│  ├─ qa_v11_tech.py        v1.1 기술 QA 26개 (메타·JSON-LD·근거 링크·느린 검색 안내)
│  ├─ source-snapshot.json · source-prevweek.json · source-images.json · source-brands.json
└─ shots/                   스크린샷 + QA 리포트(qa-report.json · qa-v11-tech.json) + 판결문 PNG 샘플
```

## API

| 경로 | 내용 |
|---|---|
| `GET /api/health` | 주차·방법론·건수·실측 통계·오늘의 사건 목록 · `api.genrankV2`(런타임 클라이언트·키 설정 여부·엔드포인트·업스트림 경로·Cron) |
| `GET /api/cases` | 오늘의 사건 8건 + 기소장·점수·데이터 판결 |
| `GET /api/trial/{slug}` | 제품 1건의 요약·점수·가중치 근거·증거·원문 링크 |
| `GET /api/search?q=` | 981개 제품 서버 검색 (상위 12건) — 로비 즉시 검색이 0건일 때 폴백 |
| `GET /api/genrank/runs` | **런타임 GenRank API v2** `GET /runs?language=ko&weeks=4` → 최신 완료 주차·`updateAvailable`·쿼터 (실패 시 `source: snapshot_fallback`) |
| `GET /api/genrank/live` | **런타임 GenRank API v2** `/runs` + `GET /categories/{key}/rankings?language=ko&limit=5` → 실시간 상태·카테고리 상위 5·Cron 점검 상태 |
| `GET /api/genrank/entity/{slug}` | **런타임 GenRank API v2** `GET /entities/{id}/overview?language=ko` → 제품별 실시간 순위·점수·스냅샷 일치 여부 |
| `GET /live` · `/live?slug=` | 실시간 API 근거 페이지 — 브라우저에서 `/api/genrank/live`·`/api/genrank/entity/{slug}`를 호출해 응답·캐시·쿼터·폴백을 그대로 표시 |

## 검색 노출 · 메타데이터

- `/` 와 `/trial/{slug}` 981개 전 페이지에 **고유 `<title>` · `<meta name="description">` · `<link rel="canonical">` · `og:title` / `og:description` / `og:url` / `og:image`(1200×630) · `twitter:card=summary_large_image` · JSON-LD**(로비 `WebSite`+`ItemList`, 재판정 `WebPage`+`BreadcrumbList`+`relatedLink`)를 SSR 첫 HTML에 포함합니다.
- `/sitemap.xml` 982 URL(로비 1 + 재판정 981) · `/robots.txt` · `/og.png` · 모든 페이지 `출처: GenRank.com · 2026-53 주` 표기와 GenRank.com 원문 링크.
- 렌더 결과는 `node scripts/test_rules.mjs`의 SSR 검사 13개가 981개 전 페이지에 대해 매번 검증합니다.

## 검증 (`2026-12-30`, v1.2.0 라이브 배포본)

- **단위 · SSR 테스트** `node scripts/test_rules.mjs` → **85/85 통과**
  - v1.1.0의 70개(데이터 메타 · 오늘의 사건 8건 · 981개 전 제품 채점 · 증거/링크 유효성 · SSR 메타/JSON-LD/원문 링크) + v1.2.0 15개(버전 · `eid`/`observedAt` · `src/styles.css`=canonical 동일성 · 로비 원문 링크/관측 시각/api-strip · 981개 재판정 판결 후 4동선 · `/live` SSR · `refresh_data.mjs` · 워크플로 · `genrank.js` 실제 fetch).
- **GenRank API v2 클라이언트 테스트** `node scripts/test_genrank.mjs` → **36/36 통과** (fetch 모의, 네트워크 0)
  - 실제 호출 URL(`https://www.genrank.com/api/v2/runs?language=ko&weeks=4`, `/categories/products-food-snacks/rankings?language=ko&limit=5`, `/entities/{id}/overview?language=ko`) · `Authorization: Bearer` 헤더(응답에 키 미노출) · 쿼터 헤더 파싱 · 메모리 캐시(2번째 호출 fetch 0) · 키 없음·429(`QUOTA_EXCEEDED`)·타임아웃 → `snapshot_fallback` · 새 완료 주차 감지 · Worker 라우트 200/404 · `scheduled()`.
- **라이브 스모크** (`2026-12-30`, Worker `f5fe88af-2fbc-4196-a4d9-dc59e60cd9dc`)
  - `/api/health` → `version 1.2.0` · `api.genrankV2.keyConfigured true`
  - `/api/genrank/runs` → `source live` · `latestCompleted 2026-12-27` · `updateAvailable false`
  - `/api/genrank/live` → `source live` · 카테고리 `스낵 및 과자` 상위 5(빈츠 1위 77.9점 · 새우깡 2위 67.5점 …) · 쿼터 헤더 확인
  - `/api/genrank/entity/빈츠` → `source live` · `스낵 및 과자 1위 / 712개` · `rankMatchesSnapshot true`
  - `/`(139KB) · `/live` · `/live?slug=빈츠` · `/trial/빈츠` HTTP 200 · 원문 링크·관측 시각·판결 후 4동선 마커 확인
- **재실행** `GENRANK_API_KEY=… node scripts/refresh_data.mjs` → `GET /runs → HTTP 200` · `최신 완료 주차 2026-12-27(2,939문항)` · `✓ 이미 최신 주차입니다. 갱신 불필요.`
- v1.1.0 라이브 QA 기록은 그대로 유지: `shots/qa-report.json` 49/49 · `shots/qa-v11-tech.json` 26/26 · `shots/*.png` 14장.

## 라이선스

MIT — [LICENSE](LICENSE). 웹 폰트 Pretendard(SIL Open Font License 1.1), 아이콘·일러스트 자체 SVG, 데이터는 GenRank.com API v2 스냅샷을 출처를 표기해 사용합니다.
