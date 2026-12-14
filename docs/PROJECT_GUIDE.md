# 여행앱 (Trip Guide) 작업 가이드

> 이 문서는 **다음 작업을 시작하기 전에 가장 먼저 읽는 문서**입니다.
> 구조, 규칙, 결정된 정책, 숫자 기준, 남은 일을 한곳에 모았습니다.
> 기능을 바꾸면 이 문서의 해당 부분도 같이 고쳐 주세요.
> **최신 코드와 문서의 기준은 GitHub `Maruid/travel_project`의 `main` 브랜치입니다.**
> 채팅 프로젝트에 올린 사본, 예전 zip, 이전 대화의 코드는 오래됐을 수 있으니 근거로 쓰지 않습니다.
> 마지막 정리: 2026-12-14 (PC · 태블릿 화면 폭, §3-10)

---

## 0. 작업 방식 (사용자 홍준의 선호)

- **코드는 바뀐 부분만** 제시합니다. 파일 전체를 다시 쓰지 않습니다.
- **디버깅은 분석 먼저.** 원인을 설명하고 합의한 뒤에 코딩합니다.
- 사용자가 "아직 코딩 시작하지 말고" / "논의해보자"라고 하면 **설계 논의만** 합니다.
- 작업을 시작할 때 `main`을 새로 받아 이 문서부터 읽습니다. Git에 접근할 수 없으면 먼저 알립니다.
- 코딩은 **시작해도 되는지 물어본 뒤**에 합니다.
- 전달 방식: 저장소에서 수정 → 확인(테스트·빌드) → 사용자 확인 → `main`에 push. **push하면 바로 실서비스에 배포됩니다.**
- SQL 실행이나 Edge Function 재배포가 필요하면 사용자가 먼저 적용한 뒤에 push합니다.
- DB 변경은 `supabase/migration_00N_*.sql` 새 파일로 만듭니다. `schema.sql`은 최초 설치본으로 두고 고치지 않습니다.
- 작업 후 확인: `npm test`(node --test) + `npx vite build`.
  가능하면 SQL은 로컬 Postgres에 schema → migration 순서로 적용해 검증합니다(§12).
- 화면 문구는 한국어 해요체입니다. 사용자에게 보이는 이름은 "멤버 탭"이 아니라 **설정 탭**, "투두"가 아니라 **할 일**입니다.

### 보안 원칙 (절대 규칙)

- 브라우저와 GitHub Variables에는 **publishable(anon) key만** 넣습니다. service_role / secret key는 절대 넣지 않습니다.
- Gemini, Google Places API 키는 **Supabase Edge Function Secrets에만** 둡니다. 코드나 대화에 실제 키 값(`AIza...`)을 붙이지 않습니다.
- 권한은 화면에서 숨기는 것이 아니라 **RLS + SECURITY DEFINER RPC**로 막습니다.

---

## 1. 한눈에 보기

| 항목 | 값 |
|---|---|
| 호스팅 | GitHub Pages (`Maruid/Travel_project`, https://maruid.github.io/Travel_project/) |
| 백엔드 | Supabase **서울(ap-northeast-2)** · project ref `gorucaeatxgeycliusyg` (https://gorucaeatxgeycliusyg.supabase.co): Postgres, Auth, Realtime, Edge Functions |
| 이전 기록 | 2026-11-02 아일랜드(`axlacbmreoxloxnnlqsq`) → 서울로 이전 (한국에서 요청당 약 0.3초 지연 해소). 절차는 `docs/REGION_MIGRATION.md` |
| 프론트 | Vanilla JS + Vite 8 + Tailwind v4, 해시 라우팅, PWA |
| 지도 | Leaflet + `@maplibre/maplibre-gl-leaflet` + OpenFreeMap(지도 설정에 따라 dark · positron · liberty, 못 받으면 다른 모양으로 대체) |
| 외부 API | Gemini(AI 정보 채우기), Google Places API (New), Nominatim(주소 검색), 무료 환율 API |
| 배포 | `main` push → `.github/workflows/deploy.yml` → Pages (+ 안드로이드 앱용 화면 묶음 `app/`). APK 는 `.github/workflows/android.yml`(수동 실행 · `app-v*` 태그) → Releases `travel.apk` |
| 유지 | `.github/workflows/keepalive.yml`이 3일마다 `ping()` 호출 + `.keepalive` 커밋 |

### 프로젝트 문서 경로 주의

- 프로젝트 루트의 `index.html`은 **리뉴얼 전 원래 오사카 앱(하드코딩)**입니다. 데이터 출처로만 참고합니다.
- 지금 앱의 HTML 셸은 `app-shell/index.html`입니다(저장소에서는 루트 `index.html`).
- 저장소 루트에 있는 단일 파일(`README.md`, `package.json`, `vite.config.js`, `.env.example`, `.gitignore`)은 프로젝트 문서에서 **`claude/`** 아래에 있습니다(프로젝트 규칙상 루트 파일명은 `claude/`로 들어감).
- 그 외 경로(`src/`, `supabase/`, `tests/`, `.github/`, `public/`, `docs/`)는 GitHub 저장소와 같습니다.
- 프로젝트 문서는 **스냅샷**입니다. 원본은 GitHub 저장소이고, 코드를 바꾸면 바뀐 파일을 프로젝트에도 다시 올려야 최신 상태가 유지됩니다.

---

## 2. 폴더 구조

```
index.html                 앱 셸 (#app, #sheet, #toast). 프로젝트 문서에서는 app-shell/index.html
vite.config.js             VITE_BASE, PWA(registerType: prompt), 지도 타일 런타임 캐시. VITE_APP=1 이면 PWA 없음(안드로이드 앱 빌드)
capacitor.config.json      안드로이드 앱(Capacitor): 앱 ID io.github.maruid.travel, 이름 "여행", 화면 dist-app
app-version.json           앱이 필요로 하는 앱 기능 버전(min_native_api) → 낮은 앱은 업데이트 안내
android/                   Capacitor 안드로이드 프로젝트 (TravelPlugin, 로그인 딥링크, 위치 권한, 서명 환경 변수) — docs/APP_GUIDE.md
tools/make_keystore.py     APK 서명 키 만들기 (내 PC, 한 번)
src/
  main.js                  라우트 등록, OAuth 복귀 처리, PWA 업데이트 배너
  router.js                해시 라우터: / · /create · /join/:token · /trip/:id/:tab? · /admin · /view/:token
  config.js                공개 설정 (VITE_SUPABASE_URL/KEY, MAP_STYLE, APP_URL)
  fonts/                   내장 글꼴: PretendardVariable.woff2 하나 (SIL OFL, 외부 글꼴 안 씀)
  styles/                  공통 토큰 tokens.css · brand.css · tailwind-theme.css (docs/design 사본) · layout.css(화면 폭, §3-10)
  theme.css                여행 전용 색 — §3-9
  styles.css               글꼴 · @utility(btn-*, chip, input …) · 지도/마크다운 스타일. styles/ 와 theme.css 를 불러옴
  components/
    ui.js                  openSheet/closeSheet(바텀시트), toast, copyText, confirmAction, emptyCard, spinner
    map.js                 createMap, pinIcon(점·흐림·번호·사각형), pinSize · routePinSize(줌 단계), arrowIcon, draggablePin, L (MapLibre 포함 → 무거움)
    picker.js              공용 고르기 창(시트 위 한 겹): 검색 + 카테고리 칩, 뒤로가기는 이 창만 닫음
    fx-calc.js             환율 계산기 (+ − · 이력)
    keypad.js              앱 안 숫자 키패드 (계산기 · 지출 금액 공용)
    account.js             계정 칩/메뉴, Google 로그인, 기기 코드 발급·입력
  lib/
    dom.js                 html`` 자동 escape, raw, esc, setHTML, delegate(data-action), formValues, $
    store.js               TripStore: 캐시 + outbox + Realtime + newer() 충돌 방지
    supabase.js            클라이언트, rpc(), ERROR_TEXT(서버 에러 코드 → 문구)
    auth.js                익명 로그인, Google 로그인/연결, 로그인 확인 3초 제한 · sessionReady · 연결 상태별 토큰 자동 갱신
    native.js              안드로이드 앱에서만: isApp(), 크롬 탭 로그인·계정 연결 복귀, 화면 묶음 업데이트, 앱 업데이트 안내, 공유(canShare/shareContent)
    map-cache.js           앱의 지도 오프라인 저장: tcache:// 프로토콜 → Cache API (웹은 Service Worker)
    app-link.js            붙여넣은 초대·보기 전용 링크 → 앱 경로 (순수 함수)
    offline.js             오프라인 보조: 사용자별 여행 목록 · 받은 시각 색인 · 미리 받기 대상 고르기 · "n시간 전" (순수 함수)
    net.js                 연결 상태 알림 (1.5초 유지된 변화만)
    prefetch.js            여행 자동 미리 받기 · 최신화 (화면 없는 TripStore 로 하나씩)
    maps-link.js           구글 맵 URL 파서, splitPlaceText (순수 함수)
    place-lookup.js        짧은 링크 펼치기, enrichPlace(AI), Nominatim geocode, GPS
    google-place.js        place-details 호출, mergeIntoExisting, 위치 검토 helper
    place-sort.js          거리·별점·가격 정렬 (순수 함수)
    place-copy.js          장소 복사: 중복 판정, 카테고리 대응 (순수 함수)
    place-filter.js        장소 필터(카테고리 여러 개·안 간 곳만·찜) + 이름 검색 (순수 함수)
    route-plan.js          하루 동선: 구간 도보 어림, 길찾기 링크, 숙소 출발·복귀 (순수 함수)
    md-edit.js             가이드 편집기 서식 버튼 (굵게·목록·번호·제목·쇼잉 카드, 순수 함수)
    ai-plan.js             AI 일정 짜기: 요청 만들기(장소 번호·남길 일정 F번호) · 결과 검증 · 적용 · 되돌리기 (순수 함수)
    likes.js               찜: (장소, 멤버) 고정 id, 장소별 찜한 멤버 묶기 (순수 함수)
    settle.js              정산: 멤버별 낸 돈·몫, 최소 송금 목록 (순수 함수)
    currency.js            통화 목록 + "일본 - 엔 (JPY)" 라벨 + 통화별 돈 감각 CURRENCY_MONEY(기준 단위·지폐 칩·소수점)
    fx-keys.js             숫자 키패드 규칙 · + − 계산식 · 계산 이력 (순수 함수)
    back-nav.js            휴대폰 뒤로가기: 시트 = 기록 1개, 탭 전환은 replace, 홈에서 한 번 더 누르면 종료
    install.js             앱 설치 버튼(beforeinstallprompt) · 화면 진단 정보
    fx.js                  무료 환율 조회 (fawazahmed0 → open.er-api)
    format.js              distanceKm, walkInfo, money, priceRange, 날짜
    prefs.js               기기별 화면 설정 (localStorage, 실패해도 기본값)
    offline-map.js / tile-plan.js   오프라인 지도 타일 미리 받기 (지도 설정에서 쓰는 세 모양과 sprite 도 함께)
    map-theme.js           지도 설정(밝기·정보·지명) → 지도 모양, 어둡게 색 변환, 한글 지명, 미리보기 위치 (순수 함수)
    app-theme.js           화면 테마 목록 · 선택 저장 · 적용 · 폰 설정 따르기
    markdown.js            가이드 카드 (marked + DOMPurify)
    pwa.js, safe.js(color/icon 화이트리스트)
  views/
    home.js, create.js, join.js, admin.js
    map-settings.js        설정 탭 [지도 설정] 창 (토글 + 내 장소 미리보기)
    theme-settings.js      설정 탭 [화면 테마] 창 (예시 카드 + 목록, 고르면 바로 적용)
    ai-plan.js             AI 일정 짜기 시트 (조건 → 미리보기 → 날짜별/전체 적용)
    view.js                보기 전용 공유 화면(#/view/:token, 로그인 없음). ViewStore 로 일정·가이드 탭을 readOnly 로 재사용
    trip.js                하단 탭 + 헤더, store.subscribe → 탭 update()
    place-import.js        다른 여행/공유 코드에서 장소 가져오기, 공유 코드 발급
    tabs/places.js         지도 + 리스트, 상세, 편집기, 위치 검토, 구글 반영 (가장 큼)
    tabs/schedule.js       날짜 탭 + 동선 지도(접이식) + 일정 카드
    tabs/guides.js, budget.js, todos.js
    tabs/more.js           설정 탭
supabase/
  schema.sql, seed_osaka.sql, migration_002 ~ 007, config.toml
  functions/resolve-maps-link | enrich-place | place-details | recommend-places | plan-itinerary  (Deno, Verify JWT OFF)
tests/                     node --test (maps-link, dom-router, tile-plan, place-sort, place-copy, store-newer, currency,
                           name-match, hours, place-filter, route-plan, md-edit, settle-likes, ai-plan, fx-calc,
                           offline, app-link, map-cache, fab)
public/privacy.html, terms.html   ※ [운영자 이름], [연락처 이메일] 자리표시 아직 채워야 함
```

---

## 3. 코딩 규칙

1. **HTML은 반드시 `html```로 만듭니다.** `${값}`은 자동 escape됩니다. 이미 안전한 조각은 `raw()`를 쓰거나 다른 `html``` 결과를 그대로 넣습니다.
   - Leaflet `bindTooltip` 등 외부 API에 문자열을 넘길 때는 `esc()`로 직접 escape합니다.
2. **이벤트는 `data-action` + `delegate(root, {...})`**로 처리합니다. inline onclick은 쓰지 않습니다.
   - `delegate`는 `preventDefault`를 합니다. 단, action 영역 안의 `<a href>`를 누르면 링크가 그대로 열립니다.
   - 체크박스, 검색 입력은 `change` / `input` 이벤트를 따로 답니다(click 위임은 체크 토글을 막음).
3. **색과 아이콘은 `safe.js`의 `color()` / `icon()`**을 거칩니다(사용자 입력 CSS 주입 방지).
4. **데이터 변경은 TripStore로** 합니다: `store.insert` / `update` / `remove`(soft delete) / `updateBudget`.
   로컬에 바로 반영 → outbox → 서버 순서입니다. 직접 `supabase.from(...).update`는 여행 밖 데이터(다른 여행 읽기, 생성 직후 설정)에만 씁니다.
5. **무거운 모듈(MapLibre)을 정적 import하지 않습니다.**
   `places.js`도 지도 라이브러리를 `loadMapLib()`로 나중에 불러옵니다(리스트 먼저, 지도는 준비되면 붙임). 지도 관련 코드는 `map`이 null일 수 있다고 가정합니다. 편집기와 위치 검토는 시작할 때 `await loadMapLib()`을 합니다.
   지도 CSS(leaflet, maplibre)는 `components/map.js`에서 import합니다.
   아이콘은 Montage 아이콘(SVG)만 씁니다. 화면에서는 `lib/icon-html.js` 의 `ic(이름)` · `faIc(fa-이름)` 을 쓰고, 새 아이콘은 `tools/montage-icons.cjs` 로 뽑아 `lib/icons.js` 에 넣습니다. DB에 저장된 `fa-` 이름은 바꾸지 않고 `FA_ALIAS` 로 연결합니다. Font Awesome · 이모지는 쓰지 않습니다.
   글꼴: Pretendard 가변 글꼴 하나(`src/fonts/PretendardVariable.woff2`).
   `more.js`, `place-import.js`는 `places.js`를 정적 import하면 안 됩니다. 필요하면 `await import('./places.js')`를 씁니다.
   공용 설정은 `lib/prefs.js` 같은 작은 모듈로 뺍니다.
6. 바텀시트는 `openSheet(content, onMount)`로 엽니다. `onMount`가 cleanup 함수를 반환하면 닫힐 때 호출됩니다. 다른 시트를 열면 이전 시트의 cleanup이 먼저 실행됩니다.
7. 서버 에러는 `raise exception 'CODE'`로 던지고, `supabase.js`의 `ERROR_TEXT`에 사용자 문구를 추가합니다.
8. Tailwind v4: 사용자 정의 클래스는 `@utility`로 만듭니다(`@apply` 안에 사용자 클래스 쓰면 오류).
9. **색 · 글자 크기 · 둥글기는 토큰 이름만 씁니다** (2026-12 리뉴얼, `docs/design/DESIGN_RULES.md`). `slate-400`·`white` 같은 팔레트 이름과 직접 색값은 쓰지 않습니다(`tests/theme-colors.test.js`가 팔레트 클래스, 정의 안 된 색 이름, `styles.css`의 직접 색값을 검사. JS 안에 직접 적은 hex 는 `tests/design-rules.test.js` 목록의 파일만 검사).
   - 공통 색: `styles/tokens.css` · `brand.css`. 바탕 `bg` `bg-2` `surface` `fill` · 글자 `text` `text-2` `text-3` · 선 `line` `line-3` · 강조 `brand` `on-brand` `brand-soft` `brand-text` · 상태 `caution` `negative` `positive` (`-soft` `-text`)
   - 여행 전용 색(`theme.css`): `info`(교통·지갑) · `ai` · `scrim` `media` `on-color` · 지도 `map-*` · 결산 보고서 `report-*`
   - 새 색이 필요하면 `theme.css`에 역할 이름으로 추가합니다.
   - 따로 관리: 멤버·카테고리·가이드 카드처럼 데이터를 구분하는 색, 아이콘 구분색(고르기 창·사용 방법), 지도 위 핀·동선, 지도 이미지(`report-map.js`), 그림자 검정, `index.html` theme-color·앱 아이콘·manifest.
   - **화면 테마** (2026-12-13 리뉴얼): 밝게 · 어둡게 · 폰 설정 따르기(기본). `lib/app-theme.js` 가 `<html>`에 `data-theme` · `data-scheme` 을 넣음. 색 값은 `src/styles/tokens.css` · `brand.css`(`docs/design` 사본), 여행 전용 색은 `theme.css`.
     - 모든 화면이 새 디자인입니다. 새 화면 파일은 `tests/design-rules.test.js` 목록에 더합니다(임의 값 · Font Awesome · 이모지 검사).
     - **데이터 구분색을 글자색으로 쓸 때는** `style="color:…"` 대신 `data-ink style="--ink:…"` (밝은 테마에서 진하게 섞어 읽히게 함, `styles.css`). 채움색 위 글자는 `on-color`.
     - 항상 어두운 곳(사진 크게 보기, 사진 위 표시)은 `data-surface="dark"`.
10. **화면 폭** (2026-12-14, `DESIGN_RULES.md` 9장, `styles/layout.css`)
    - 600px 미만: 휴대폰(448px 칸) · 600~1023px: 본문 640px · 1024px 이상: PC(왼쪽 240px 메뉴, 시트는 가운데 창). **PC 는 폭으로만** 판단하므로 가로로 1024px 이상인 휴대폰도 PC 배치가 됩니다.
    - PC 배치: 장소(목록 400px | 지도) · 일정(일정 | 동선 지도)은 화면 끝까지. 나머지는 1440px 까지: 경비(요약 | 내역) · 정산(보낼 돈 | 내역) · 가이드(벽돌 쌓기) · 할 일 · 홈(카드 여러 칸) · 설정 2칸 · 관리자(여러 칸, 생성 코드는 발급 | 목록).
    - PC 규칙은 `layout.css` 의 `@media (min-width: 1024px)` 안에만 씁니다. 화면은 `#…-wrap` 같은 id 를 `:has()` 로 골라 적용합니다. JS 에서 필요하면 `lib/screen.js`(`isPcWidth`, `bottomNavHeight`).
    - 마우스: 가로 줄(`overflow-x-auto no-scrollbar`)은 `lib/h-scroll.js` 가 휠 · 드래그로 넘겨 줍니다. 날짜 줄에는 마우스 기기에서만 `‹ ›` 가 뜹니다.

---

## 4. 데이터 모델 요약

모든 콘텐츠 테이블에는 `id`(클라이언트 UUID), `trip_id`, `created_*`, `updated_*`, `deleted_at`(soft delete)이 있습니다.
`tg_row_meta`가 `updated_at`과 불변 컬럼을 관리합니다.

| 테이블 | 핵심 |
|---|---|
| trips | title, destination, dates, timezone(IANA), cover_emoji, allow_custom_categories, creation_code_id |
| trip_members | display_name, role(owner/member), user_id null = 자리표시 멤버, removed_at |
| trip_member_devices | 한 멤버의 추가 기기(user_id) — 기기 연결 코드로 생성 |
| trip_invites | 초대 토큰 (owner가 재발급) |
| trip_budgets | home/local_currency, rate(현지 1 = 내 통화 rate), base_amount |
| categories | trip_id null = 전역 기본 8종, 값 있음 = 여행 커스텀 |
| places | 기본 칸 + 구글 칸(google_place_id, opening_hours jsonb, rating, rating_count, business_status, phone, website, google_synced_at) + is_anchor + geo_review jsonb + visited_at |
| itinerary_days / itinerary_items | 날짜 헤더(stay_place_id = 오늘 묵는 숙소) / 시간 항목(place_id 연결, ai_plan = AI 가 넣은 일정의 실행 id) |
| guides | 마크다운 카드 (day_date 지정 시 일정에도 노출). ai_guide = AI 가이드 카드 종류 weather/landmark/entry/stay (016) |
| trip_transports | 이동편 (015): direction out/back/other, mode flight/train/ship/bus, code, carrier, dep_/arr_ name · date · time · terminal, note |
| budget_topups / expenses | 환전 / 지출(currency, method, paid_by, split_with) |
| todos | kind todo/place/shop/pack(019), place_id(같은 여행 장소), day_date(일정 탭에도 표시, 019), assignee(담당 멤버, 019) |
| place_likes | 찜: place_id, member_id, liked. id = (장소, 멤버)로 계산한 고정 UUID (011) |
| trip_view_links | 보기 전용 링크: trip_id(1개), token, enabled (011) |
| creation_codes | 여행 생성 코드 (one_time/permanent, ended_at) |
| device_link_codes | 기기 연결 코드 (10분, 1회) |
| place_share_codes | 장소 공유 코드 (7일, place_ids[]) |
| ai_usage / places_api_usage | 사용량 카운터 |
| admins | 사이트 관리자 |

**여행당 행 수 제한**: categories 50, places 500, itinerary_days 60, itinerary_items 1000, guides 200, budget_topups 200, expenses 3000, todos 1000, trip_transports 30. 넘으면 `ROW_LIMIT` 에러가 납니다.

### 마이그레이션 순서

| 파일 | 내용 |
|---|---|
| schema.sql | 전체 기본 구조, RLS, RPC, GRANT(12-2), Realtime, 기본 카테고리 |
| seed_osaka.sql | 오사카 여행(고정 id `b1e4c6d2-5a7f-4c3e-9d81-2f6a0c9e7b13`), 장소 61곳, 멤버 자리 준(owner)·현 |
| 002_devices_ai | 기기 연결, `my_member_id()`, AI 하루 50회 |
| 003_google_places | places 구글 칸, places_api_usage, 월 900건 한도 |
| 004_places_refund | 구글 실패 시 한도 환불 |
| 005_geo_review | places.geo_review |
| 006_place_share | 장소 공유 코드 + RPC 4개 |
| 007_cleanup | 자동 정리(ping 안에서), creation_codes.ended_at, admin_delete_codes |
| 008_currency_text | 통화 칸 4개 char(3) → text + `^[A-Z]{3}$` 검사, 잘린 값(J/K) 복구 |
| 010_visited | places.visited_at (다녀옴 체크) |
| 009_ai_recommend | AI 추천 권한(ai_grants)·요청(ai_grant_requests)·AI 사용 기록(ai_calls, 토큰)·추천 결과(recommend_cache), 관련 RPC, 자동 정리 추가 |
| 014_stay_none | itinerary_days.stay_none (이 날 밤 숙소 없음: 귀국 · 야간 이동) |
| 013_day_stay | itinerary_days.stay_place_id (날짜별 오늘 묵는 숙소, 같은 여행 장소만, 장소 삭제 시 비움) |
| 012_ai_plan | AI 일정 짜기: ai_calls.kind 에 plan, 하루 한도 추천과 합산, 여행당 `ai_plan_trip_limit()`(3), `ai_plan_status`, itinerary_items.ai_plan, admin_ai_users 에 일정 통계 |
| 016_ai_guides | AI 가이드 카드: ai_calls.kind 에 guide + `sub`(카드 종류), 하루 한도 추천 · 일정과 합산, 카드마다 여행당 `ai_guide_card_limit()`(3), `begin_ai_guide`, `ai_guide_status`, guides.ai_guide, admin_ai_users 에 가이드 통계 |
| 018_wallets | 경비 공금: `trip_budgets.money_mode`(personal · pool_cash · pool_card), `trip_wallets`(이름 · 카드/현금 · 들고 있는 사람 · personal 개인 지갑), `budget_topups` 에 kind(budget · charge · withdraw) · wallet_id · from_wallet · home_amount · shares, `expenses.wallet_id`, 사전 결제 `expenses.prepaid` · `expenses.transport_id` |
| 017_images | 사진: `trip_images`(콘텐츠 표, 여행당 100 · 항목당 4, 보관 기간 지난 여행은 추가 막음), Storage 버킷 `trip-images`(비공개, 1.5MB, webp/jpeg) + 객체 RLS(멤버 · 받기 단계 · 저장공간 예산), `image_settings` · `image_usage`(월 받기 추정), `note_image_download` · `image_status` · `admin_image_stats` · `admin_set_image_settings`, 정리용 `image_gc_*`(service_role 전용) |
| 015_transports | 이동편 `trip_transports`(콘텐츠 표, 멤버 RLS, 행 30, Realtime) + `view_trip` 에 이동편 추가 |
| 019_todos | 할 일: `todos.day_date` · `todos.assignee`(멤버 삭제 시 비움), kind 에 `pack`(챙길 것), place_id · assignee 같은 여행 검사 트리거 |
| 020_settlement | 정산: `trip_budgets.rate_mode`(charged · fixed), `trip_wallets.cover_wallet`(안 씀: 아래 7-7-19), `budget_topups` kind `settle`(송금 기록) + from_member · to_member, `expenses.parts`(나눠 적기) · settled_at · move_id(인출 수수료 연결) · lat · lng · loc_name, `rename_placeholder_member` |
| 021_refund_fund | 택스리펀 `expenses.refund_rate · refund_base · refund_got · refund_currency · refund_to · refund_date`, 모은 여행비 `expenses.from_fund` · `budget_topups.from_fund` · `trip_budgets.fund_total · fund_shares · fund_left · fund_holder` |
| 011_likes_view | 찜 `place_likes`(콘텐츠 테이블, 자기 멤버 것만 추가·수정 RLS) + 보기 전용 링크 `trip_view_links`, `set_view_link`(owner), `view_trip`(anon 허용) |

Supabase 설정: Data API의 "새 테이블 자동 노출"이 **OFF**입니다. 새 테이블과 함수에는 **GRANT를 명시**해야 합니다. 함수는 `revoke all ... from public, anon` 후 `grant execute ... to authenticated`로 엽니다.

---

## 5. 권한 구조

- **admin**: `admins` 테이블. `#/admin` 화면(Google 로그인 필요)에서 여행 목록·삭제, 활성 사용자, 생성 코드, 구글 사용량을 봅니다.
- **owner**: 여행을 만든 사람(한 명). 할 수 있는 일:
  - 초대 링크 재발급, 강퇴, 연결 해제, owner 넘기기
  - 여행 정보 수정·삭제, 구글 일괄 가져오기, 장소 공유 코드 발급, 보기 전용 링크 켜기·끄기·다시 만들기
- **member**: 링크로 참여한 사람. 콘텐츠 전부 편집 가능, 커스텀 카테고리 편집 가능(여행 설정이 허용할 때).
- 판정: `is_trip_member` / `is_trip_owner`는 본 계정과 추가 기기 계정을 모두 봅니다(`my_member_id`).
- **찜**은 예외적으로 "자기 멤버 것만" 추가·수정(`member_id = my_member_id(trip_id)`). 자리표시 멤버는 찜할 수 없습니다.
- **보기 전용 링크**(anon): `view_trip(token)` 함수 하나만 anon 에게 열려 있습니다. 테이블 권한은 없습니다.
- 로그인:
  - 기본은 **익명 로그인**이고, 초대 링크로 들어와 이름을 고르면 참여됩니다.
  - 여러 기기에서 쓰려면 **Google 계정 연결**(linkIdentity)이나 **기기 연결 코드**(8자리, 10분)를 씁니다.
- 여행 생성: **생성 코드**가 필요합니다(관리자가 발급, 500MB 보호 목적).

---

## 6. 동기화 (store.js)

- 여행마다 localStorage에 캐시하고, 오프라인 변경은 **outbox**에 쌓습니다.
- 다시 보내는 때: 온라인 복귀, 화면 복귀(visibilitychange), outbox가 남아 있으면 30초마다.
- **보내기 전에 로그인 확인(`sessionReady`)**: 유효한 토큰이 없으면 보내지도 받지도 않고 `offline` 상태로 기다립니다. 재연결 직후 토큰 갱신 전에 보내면 anon 키로 나가서 RLS 거절 → 예전엔 그 변경을 버렸습니다(2026-11-14 수정).
- **버리지 않는 오류**: 네트워크 오류, 토큰 오류(`PGRST301~303`, 메시지에 `JWT`), 권한 오류인데 지금 로그인 확인이 안 되는 경우 → 남겨 두고 다음에 다시 보냄. 그 외(제약 위반, 진짜 권한 없음)만 버리고 서버 상태로 되돌립니다.
- 캐시에 `syncedAt`(마지막으로 받은 시각)과 `userId`를 함께 저장하고, `trip-sync-index:v1` 색인에도 기록합니다.
- `new TripStore(id, uid, { headless: true })`: 이벤트·타이머·실시간 구독 없이 `loadCache → sync → saveCacheNow` 만 하는 모드(자동 미리 받기용).
- 같은 행의 아직 안 보낸 update는 하나로 합칩니다.
- `sync()` = `flush()`(보내기) → `pull()`(커서 `updated_at` 이후 받기). 동시에 여러 번 불려도 한 번만 실행됩니다.
- **pull은 서버 왕복 1번**: 여행 정보, 예산, 멤버, 초대, 기본 카테고리, 기기 목록, 콘텐츠 8개 표를 모두 한 번에 병렬로 요청합니다. 받은 게 없으면 `false`를 반환합니다.
- **flush는 묶어서 보냄**
  - 쓰기(`insert`/`update`/`updateBudget`)는 `scheduleFlush()`로 같은 순간의 변경을 모읍니다. 장소 61곳 가져오기도 요청 1번입니다.
  - 순서: 예산 → 추가(표별 upsert 배열, 100건씩, 처음 나온 표 순서라 카테고리가 장소보다 먼저) → 수정(같은 행은 합치고 동시 6개).
  - 묶음 추가가 실패하면 한 건씩 다시 보내서 문제 있는 것만 버립니다.
- **기기 캐시 저장(`saveCache`)은 400ms 모아서** 한 번에 합니다. 앱을 내리거나(visibility hidden, pagehide) 종료할 때는 `saveCacheNow()`로 즉시 저장합니다. outbox는 유실 방지를 위해 항상 즉시 저장합니다.
- **같은 버전은 무시**: `applyRemote`는 `updated_at`이 같은 행을 건너뜁니다. 내 저장이 실시간으로 되돌아와도 화면을 다시 그리지 않습니다.
- Realtime: 콘텐츠 테이블, trip_members, trip_budgets, trips를 구독합니다.
- **`newer(cur, incoming)`**: 서버에서 온 값은 `updated_at`(마이크로초, 시간대 없는 값은 UTC)으로 비교해서 더 새 것만 반영합니다.
  - 목적: "받아오는 사이 저장한 값이 옛날 응답에 덮이는" 문제(통화 변경이 늦게 반영되던 버그) 방지.
  - 아직 서버에 못 보낸 값은 `applyOutboxLocally()`가 다시 덮어 유지합니다.
- `emit(kind)`은 30ms로 묶어서 `trip.js`에 알립니다. `'data'`면 헤더와 현재 탭의 `update()`(탭 전체 다시 그리기), **`'status'`면 헤더만** 갱신합니다. 동기화 시작·끝, 전송 완료처럼 내용이 바뀌지 않은 알림은 `'status'`로 보냅니다.

---

## 7. 기능별 정책과 숫자

### 7-1. 장소 탭 (places.js)

- **레이아웃**
  - 위쪽은 지도(기본 높이 45%), 아래쪽은 리스트입니다. 화면 높이에 맞춘 고정 레이아웃이고 리스트만 스크롤됩니다.
  - **지도 접기**를 누르면 "지도 펼치기 · ○○ 기준" 바만 남습니다. 접은 상태는 `PREF_MAP_COLLAPSED`로 기억합니다.
  - **지도 + 목록 판** (`lib/sheet-scroll.js`): 지도는 기본 높이(손잡이로 끌어 정함, 18~80%, `PREF_MAP_SIZE`, 예전 값 s·m·l 도 읽음)로 고정이고 크기가 바뀌지 않음. 목록 판이 손가락을 따라 지도 위로 올라옴(transform, 작은 지도 140px 만 남을 때까지, 목록이 짧으면 다 보이는 만큼만). 올릴 때는 판 먼저 → 이어서 목록, 내릴 때는 목록을 맨 위까지 → 이어서 판(한 손짓 안에서, 손 뗀 뒤 관성). 판이 다 올라온 뒤 목록을 내리는 건 기본 스크롤. 카드를 고르면 판이 내려가고 카드가 보이게 스크롤. 손잡이: 끌면 판이 올라가 있어도 지금 경계에서부터 지도 높이를 조절(목록 스크롤 · 관성 없음), 누르면 판 올리기 ↔ 내리기. 왼쪽 [자세히 ↔ 간단히](`places:listMode`, 간단히 = 아이콘 · 이름 · 별점 · 거리 한 줄), 오른쪽 [접기](지도 숨김, 판이 화면 전체).
  - **지도 보기 카드** (2026-11-30, `state.mapCard`): 장소를 골랐을 때 지도가 커서 선택한 카드가 다 안 들어가면 목록 헤더(필터 · 정렬 · AI · +)와 [자세히/간단히]를 숨기고 그 카드 1장만 표시(목록 카드 그대로, 설명 2줄, [상세 보기]. 간단히 모드에서도 자세한 카드). 다른 핀을 누르면 내용만 바뀜. 필터 버튼은 지도 왼쪽 아래(판 바로 위)에 목록 버튼과 같은 모양으로 대신 표시(같은 필터 창 · 상태). 카드를 위로 밀거나 손잡이를 누르면 전체 목록(선택 유지, 판 올림, 움직임 없이 선택 카드 위치로. 손잡이를 끌어 카드가 목록에 들어갈 만큼 키워도 목록), 지도 빈 곳은 선택 해제. 선택한 채 목록 판을 끝까지 내리면 다시 이 카드. 카드 상태에서는 지도 높이를 카드에 맞춤(`cardMapHeight`: 카드는 늘 아래에 붙고 남는 곳은 지도, 최소 140px). 손잡이로 정해 둔 지도 크기는 바꾸지 않음. 카드에서 손잡이를 끌었는데 카드가 목록에 안 들어가면(아래로 끈 경우 포함) 카드 높이로 돌아가고 크기를 저장하지 않음. 장소 탭 지도의 출처 ⓘ 는 오른쪽 위(`createMap` 의 `attribution`, 다른 지도는 왼쪽 아래). 접힌 지도 줄의 안내 글은 [자세히] 버튼 자리를 비우고 길면 `…`.
  - **장소 카드**: 2번째 줄은 별점 · 가격 · 동네(원화 환산은 펼친 카드에서만), 대표 메뉴 · 설명은 2줄까지(펼치면 전부). 펼친 카드 아래는 [상세 보기] 한 줄(길찾기는 오른쪽 아이콘).
  - 지도 위 버튼: 기준점은 왼쪽 위 작은 버튼("📍 난바역 ▾", 투명한 select를 겹쳐 누르면 목록이 열림), 내 위치·초기화는 오른쪽 아래에 세로로 둡니다. 터치 화면에서는 확대·축소 버튼을 숨기고(두 손가락 확대), 출처 표기는 왼쪽 아래 ⓘ로 접어 두었다가 누르면 펼칩니다(`components/map.js`, 모든 지도에 적용).
- **선택**
  - 카드를 누르면 펼쳐지면서 [상세 보기] [길찾기] 버튼이 나옵니다. 지도가 접힌 상태면 [지도에서 보기]도 나옵니다.
  - 펼쳐진 카드를 다시 누르거나, 위치가 없는 장소를 누르면 상세가 열립니다.
  - 선택하면 펼쳐진 카드 전체가 보이도록 리스트를 스크롤합니다(위·아래에 걸친 카드 대응).
  - 선택한 핀은 은은하게 퍼지는 고리와 이름 라벨(`pin-label`)이 붙습니다. 지도 빈 곳을 누르면 선택이 풀립니다.
- **핀 크기**(2-A, `pinSize`): 줌이 바뀌어 단계가 달라질 때만(`zoomend`) 다시 그립니다.

  | 줌 | 일반 | 기준점 | 선택 | 다녀옴 |
  |---|---|---|---|---|
  | 13 이하 | 10 (아이콘 없는 점) | 14 | 30 | 8 |
  | 14~15 | 20 | 24 | 32 | 16 |
  | 16 이상 | 24 | 28 | 34 | 20 |

  - 누르는 영역은 최소 32px(겉 상자), 그림은 가운데 작게. 그림자·빛 번짐은 약하게.
  - 다녀온 곳: 35% 불투명 + 흑백, 빛 번짐 없음, 다른 핀 아래(zIndex -500). 선택하면 원래 모습.
  - 기준점 고리 깜빡임은 점 단계(줌 13 이하)에서는 끕니다. `prefers-reduced-motion`이면 깜빡임 없음.
  - 지도 아래 미니 카드는 **없앴습니다**.
- **확대 규칙**
  - 기준점 이동, 내 위치: **15**
  - 카드·핀 선택: **max(현재, 16)**
- **초기화 버튼**: 누를 때마다 **기준점 ↔ 전체 보기**를 오갑니다.
  - 전체 보기는 **기준점(없으면 지도 중심)에서 50km 안의 장소만** 화면에 맞춥니다(`FIT_RADIUS_KM`).
  - 빠진 장소가 있으면 몇 곳이 빠졌는지와 이름을 토스트로 알립니다.
- **기준점(is_anchor)**
  - 숙소·역 등 거리 계산의 기준이 되는 장소입니다. 지도 위 선택 목록에서 고릅니다.
  - 링크로 추가할 때 구글 분류가 lodging/transit이면 자동으로 체크됩니다(사용자가 손대지 않았을 때만).
  - 상세 화면에서 지정·해제할 수 있습니다.
  - 선택 기능: 설정 탭에서 "지도 중심에서 가까운 순 정렬"을 켤 수 있습니다(`PREF_ANCHOR_NEAR_SORT`, 기기별).
- **정렬**: `[거리] [별점] [가격]` 중 하나가 항상 켜져 있고, 기본은 거리 가까운 순입니다. "7분 이내" 필터는 없앴습니다.
  - 칩을 누르면 그 기준의 기본 방향으로 정렬됩니다: 거리 asc, 별점 desc, 가격 asc. 켜진 칩을 다시 누르면 방향이 바뀝니다. `PREF_PLACE_SORT`(예: `"rating:desc"`)로 기억합니다.
  - 정보가 없는 장소는 방향과 상관없이 맨 아래로 갑니다.
  - 별점: 리뷰 **20개 미만**(`MIN_REVIEWS`)은 리뷰가 충분한 곳 아래에 둡니다. 별점이 같으면 리뷰가 많은 곳이 먼저입니다.
  - 가격: 싼 순은 최저가, 비싼 순은 최고가로 비교합니다. 통화는 구분하지 않습니다.
  - 필터와 함께 동작합니다. 지도 핀은 정렬과 무관합니다.
- **필터 창**(2-A, `place-filter.js`): 카테고리 칩 줄 대신 툴바 왼쪽 `[⚙ 필터 · n]` 버튼(n = 켜진 조건 수) → 바텀시트.
  - 위에서부터: "필터 12 / 40곳"(조건에 맞는 수), 이름 검색, [안 간 곳만] [❤️ 찜한 곳(2-B에서 켬)], 종류(식당·카페·명소…)별로 묶은 카테고리(개수, 여러 개 선택).
  - 조건은 시트 안에서 누르는 즉시 리스트·지도에 반영. 지도에도 걸러진 장소만 나옵니다.
  - 조건이 하나라도 있으면 툴바 아래에 `[라멘 ✕] [안 간 곳만 ✕] 모두 해제` 줄이 생깁니다.
  - 기기별 기억: `PREF_PLACE_FILTER`(JSON). 예전 `places:hideVisited` 값은 처음 한 번 이어받습니다. 지워진 카테고리는 조용히 빠집니다.
  - **이름 검색**: 이름 · 현지 이름(`map_query`) · 동네 · 대표 메뉴. 공백·대소문자·전각 무시, 0.15초 뒤 검색. 결과는 시트 안에 목록으로(필터와 무관하게 전체에서 찾음, 숨겨진 곳은 "필터로 숨김" 표시). 누르면 시트를 닫고 그 장소를 선택합니다(선택된 장소는 필터에 걸려도 리스트에 보임). 검색어는 시트를 닫으면 비워집니다.
  - 툴바에서 "n곳 · ○○ 기준" 글자는 없앴습니다(기준점은 지도 위 버튼에 있음).
- **카드 4줄 구조**: 이름 / ★별점(리뷰 수)·가격·지역 / 뱃지 / 대표 메뉴·소개. 오른쪽에 도보 시간과 길찾기 버튼이 있습니다.
  - 지금 정렬 기준인 값(도보 시간, 별점, 가격)은 테두리 칩으로 강조합니다.
  - 뱃지는 높이 **18px로 고정**합니다(이모지 허용). 순서는 카테고리(아이콘) → ⚠️ 주의 → 기준점 → 📺 출처입니다.
  - 접힌 카드는 뱃지 3개 + "+N", 펼치면 전부 보입니다.
- **장소가 하나도 없으면** [직접 추가] [다른 여행에서] 버튼을 보여줍니다.

### 7-1-1. 일정 · 가이드의 추가 · 수정 버튼 (2026-11-30, `components/add-actions.js`, `lib/fab.js`)

- 두 탭 모두 **상단 줄**: 제목 + [AI] [추가]. 일정은 날짜 줄 바로 아래(날짜가 없으면 숨김). 아래쪽 추가 버튼은 없음.
- 상단 줄이 헤더 위로 사라지면 오른쪽 아래 둥근 **[+]** → 시트에서 [직접 추가] / [AI]. 상단 줄이 안 보이는 동안은 스크롤 중에도 계속 표시(짧은 페이드 0.12초). 목록 끝은 여백(`pb-20`). 보기 전용에는 없음.
- **수정(연필)**: 일정 · 날짜 제목 · 이동편 · 가이드 모두 카드 오른쪽 위, 같은 모양(`styles.css` 의 `edit-btn`: 보이는 크기 24px, 터치 영역 40px). 날짜 제목 · 이동편은 카드 전체를 눌러도 수정, 일정 · 가이드는 연필로만.

### 7-2. 장소 추가·편집

- 구글 맵 링크를 붙여넣으면 정보가 자동으로 채워집니다.
  - 긴 URL은 브라우저에서 바로 파싱합니다(`!3d!4d` 우선 → 쿼리 → `@lat,lng`).
  - 짧은 링크는 `resolve-maps-link`로 펼칩니다(구글 도메인만 허용).
  - 좌표가 없으면 이름·주소를 나눠서(`splitPlaceText`) 구글 Places로 찾습니다.
  - 그래도 없으면 Nominatim(번지를 빼고 재시도)을 씁니다.
- 자동으로 채운 칸은 `autoFilled {value, source}`로 추적합니다. 링크를 다시 붙여넣으면 자동으로 채운 칸만 갱신하고, 직접 쓴 칸은 유지합니다.
- 편집기에서 핀을 직접 옮겨 저장하면 그 장소의 위치 검토 기록이 지워집니다.

### 7-3. 구글 Places (place-details, 옵션 B: 받아온 값을 편집 가능한 칸에 저장)

- 호출은 2단계입니다.
  - Text Search(IDs Only, field mask `places.id`, `languageCode:'ko'`, 좌표가 있으면 반경 1km 위치 편향)
  - Place Details(Enterprise 필드)
  - `google_place_id`가 이미 있으면 Details 1건만 호출합니다.
- 받는 필드: id, displayName, location, googleMapsUri, addressComponents, primaryType, types, businessStatus, regularOpeningHours, priceRange, rating, userRatingCount, nationalPhoneNumber, websiteUri.
  - 리뷰나 요약 같은 Atmosphere 필드는 요청하지 않습니다(과금 등급이 올라감).
- 가공:
  - `kindOf`: food/cafe/bar/lodging/transit/shop/spot
  - 휴무 뱃지: "화요 휴무", "화·수 휴무", "주말 휴무"
  - 폐업·임시휴업이면 기존 뱃지보다 우선합니다.
- **한도**: 앱 자체 **월 900건**(kind별로 셉니다. 구글 무료량은 SKU별 월 1,000건). 달 기준은 태평양 시간입니다.
  - 구글 오류가 나면 차감한 한도를 환불합니다(004).
  - 구글 분당 쿼터는 사용자가 **30**으로 설정해 두었습니다.
- 에러 코드: NO_API_KEY, PLACES_LIMIT(429), PLACES_RATE(429), NOT_FOUND(404), PLACES_FAILED, FORBIDDEN.
- **등록된 장소에 합치기**(`mergeIntoExisting`)
  - 구글 전용 칸은 항상 갱신하고, 빈 칸(지역, 가격, 뱃지, 길찾기 링크)만 채웁니다.
  - 이름, 소개, 메뉴는 건드리지 않습니다.
- **좌표 처리**
  - 기존 좌표가 없으면 구글 좌표를 넣습니다.
  - **300m 이내**(`REVIEW_DISTANCE_M`)면 구글 좌표로 교체하고, **15m 이상** 움직였을 때만 `geo_review {type:'auto', prevLat, prevLng, distance, at}`를 남깁니다.
  - 300m를 넘으면 좌표를 바꾸지 않고 `geo_review {type:'review', lat, lng, name, distance, at}`를 남깁니다.
- **일괄 가져오기**(owner, 설정 탭)
  - 구글 정보가 없는 장소만 처리합니다. 장소당 3초 간격입니다.
  - PLACES_RATE가 나면 60초 기다렸다가 최대 3번까지 다시 시도합니다.

### 7-4. 위치 검토 (geo_review)

- **확인 필요(review)**: 장소 탭 리스트 위 배너, 설정 탭, 상세 화면 경고 카드에서 열립니다.
  - 검토 화면은 지도에 **빨강(지금 핀)**과 **파랑(구글 위치)**을 점선으로 잇습니다.
  - 버튼: [구글 위치로 바꾸기] [지금 위치 유지] [직접 수정]. 처리하면 다음 장소로 넘어갑니다.
- **자동으로 바뀜(auto)**: 배너에는 띄우지 않고 조용히 모아둡니다. 설정 탭이나 상세 화면의 작은 줄에서 [이대로 두기] [되돌리기]를 고릅니다.
- 결정하면 `geo_review = null`이 됩니다. 기록이 DB에 있어서 편집기에 갔다 와도 사라지지 않습니다.

### 7-5. AI 정보 채우기 (enrich-place, Gemini)

- **2단계 구조**입니다.
  1. 조사: Google 검색 그라운딩(`tools:[{googleSearch:{}}]`, `thinkingLevel: MINIMAL`)
  2. 추출: 그라운딩 없이 JSON만 뽑기. 구글 Places에서 받은 사실(영업시간, 가격, 휴무)을 함께 주고, 그 값을 우선합니다.
- 모델 순서: `GEMINI_MODEL` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite`(404/429면 다음). 2.5 계열은 종료되어 뺐습니다.
- 그라운딩은 무료 등급에서 쓸 수 없어서 **결제를 붙여 사용 중**입니다.
- 여행당 **하루 50회**(`consume_ai_quota`).
- 비어 있거나 자동으로 채운 칸만 덮어씁니다.
- 검색이 실제로 수행됐는지는 `diagnose()`로 판정합니다(groundingChunks, webSearchQueries, toolUsePromptTokenCount).

### 7-6. 장소 가져오기 · 공유 (place-import.js, 006)

- **가져오기**(멤버 누구나): 내 다른 여행(멤버로 들어가 있는 여행) 또는 공유 코드에서 가져옵니다.
  - 고르는 화면: 카테고리별 묶음 체크, 검색, 전체 선택/해제.
- **중복**: `google_place_id`가 같거나, 이름이 같으면(공백·기호 무시) "이미 있음"으로 표시하고 기본으로 체크를 꺼둡니다.
- **카테고리**
  - 기본 카테고리는 같은 id를 씁니다.
  - 커스텀은 같은 이름이 있으면 그걸 쓰고, 없으면 새로 만듭니다.
  - 커스텀이 꺼진 여행이면 같은 kind의 기본 카테고리로 넣습니다.
- **복사하는 칸**: 구글 정보와 설명·팁·기준점을 포함한 전부를 복사합니다. id, 작성 기록, geo_review는 제외합니다.
- **공유 코드**(owner만)
  - 장소를 골라 8자리 코드를 만들고, **7일 뒤 만료**됩니다. 언제든 끌 수 있고, 여행당 동시에 10개까지입니다.
  - 받는 사람은 멤버가 아니어도 코드로 고른 장소만 읽습니다(`read_place_share`). 다른 정보는 볼 수 없습니다.
  - 장소 내용은 가져가는 시점의 최신 내용입니다.
- **공개 장소(커뮤니티 DB)**는 검토 끝에 **하지 않기로** 했습니다. 이유: 관리 부담, 개인 메모 노출, 구글 데이터 재배포 문제.

### 7-7. 경비 · 환율

- 환율은 여행 전체에 하나입니다(`rate` = 현지 1단위가 내 통화 얼마). 환율을 바꾸면 **이미 적은 지출의 환산액도 다시 계산**됩니다.
- **자동 채우기만 하고, 자동 갱신은 하지 않습니다.**
  - 여행을 만들 때: 만드는 동안 조회하고, 4초 안에 받으면 넣습니다.
  - 예산 관리에서 통화를 바꾸거나 [최신 환율로]를 누를 때: 조회해서 칸을 채우고, 저장해야 적용됩니다.
- 출처는 fawazahmed0 exchange-api(jsDelivr, 실패 시 `latest.currency-api.pages.dev`)가 기본이고, 실패하면 open.er-api.com을 씁니다(이 경우 출처 링크 표시가 필수). 유효숫자 4자리로 표시합니다.
- AI로 환율을 묻는 방식은 쓰지 않습니다(학습 시점의 오래된 값, 비용).
- **통화 표시**
  - 선택 화면은 "일본 - 엔 (JPY)"로 보여줍니다.
  - 금액은 한국어 단위로 보여줍니다: `93,000엔`, `809,100원`, `12.5달러`. 모르는 코드는 `5 XYZ`.
  - 환율은 "100엔 = 870원"처럼, 환산 결과가 100 이상이 되는 단위로 보여줍니다(`rateText`).
  - 장소 가격이 현지 통화이면 내 통화 환산을 같이 보여줍니다: `7,000~12,000엔 (약 6.1~10.4만원)`(`priceInHome`). 원화는 1만 이상이면 `약 ○.○만원`.
- **통화 코드 규칙**: DB 칸은 `text` + 영문 대문자 3글자 검사입니다. **`char(n)`을 쓰지 않습니다.**
  - 이유: Supabase Realtime이 `char(3)` 값을 길이 없는 `character`(1글자)로 변환해 `JPY`가 `J`로 잘려 왔고, 그 값이 다시 저장되는 문제가 있었습니다(2026-11-02 수정).
  - 앱 방어: `store.keepValidCodes`가 잘린 값이 들어오면 기존 값을 유지합니다. 통화 선택은 잘못된 값을 버리고 기본값을 고르고, 장소 편집기는 3글자가 아니면 저장을 막습니다.
  - 지원 19종: KRW JPY USD EUR CNY TWD HKD MOP THB VND SGD PHP MYR IDR GBP CHF AUD NZD CAD.

### 7-7-19. 경비 나눠 적기 · 정산 · 결산 (020, 2026-11-28)

- **020 적용 전/후**: `'rate_mode' in store.budget`(`hasV20`). 적용 전에는 새 칸을 보내지 않음(store 는 거절된 변경을 버림).
- 공용 읽기: `lib/ledger-data.js`(`settleData`). 계산은 `lib/settle.js` · `lib/fx-settle.js` · `lib/ledger.js`(순수 함수, tests/ledger.test.js).
- 입력창: `views/expense-editor.js`, `views/move-editor.js`(budget.js 가 `openExpenseEditor` 를 다시 내보냄). 날짜 · 메모는 접어 둠.
- **나눠 적기**: 지출 한 행의 `parts = {shared, own:{멤버:금액}}`(지출 통화). 합이 금액과 다르면 무시. 함께 쓴 금액은 전원(또는 split_with)이 나눔.
- **원화 정산**: 충전 때 낸 원(`home_amount`, 환율로도 입력)의 지갑별 평균 환율. 설정 환율과 2배 넘게 다르면 이상한 값으로 보고 설정 환율 사용 + 경고. 개인 돈의 현지 통화는 설정 환율.
- **용돈 → 공금 옮기기**: `budget_topups` kind `withdraw` 에 from_wallet = 개인 지갑, wallet_id = 공금 지갑. 주인이 공금을 더 낸 것(그 지갑 환율). `cover_wallet`(메우는 지갑)은 환율만 바꾸고 낸 사람을 반영하지 못해 2026-11-28 에 뺌(칸은 DB에 남음).
- **여러 지갑으로 결제**: `splitPayment` 로 지갑마다 지출 한 행(묶음 칸 없음). 함께 · 개인 금액은 낸 비율대로.
- **공금 부족**: 공금 지갑이 마이너스면 부족분은 들고 있는 사람이 낸 것으로 계산됨 → 정산 화면에서 경고 + [옮기기] · [지출 고치기].
- **정산 끝남**(settled_at): 개인 돈 · 사전 결제만(지갑 지출은 잔액 계산 때문에 제외). 금액 · 몫 · 낸 사람이 바뀌면 풀림.
- **송금 기록**: `budget_topups` kind `settle`. 지갑 목록 · 평균 환율에는 안 넣음. 같은 돈을 송금 기록과 정산 끝남 둘 다에 넣으면 두 번 빠짐.
- **정산 · 결산 화면**: `#/trip/:id/settle`(아래 메뉴에는 없음, 경비의 [정산 · 결산]). 정산: 보낼 돈 → 사람별 출처(합 = 차액) · 환율. 결산: 총액 · 사람 · 항목 · 날짜 · 큰 지출 · 지출 지도(지출 좌표 → 연결 장소 좌표).
- **인출 수수료**: `move_id` 로 연결(예전 것은 이름 · 날짜 · 지갑이 하나만 맞을 때). 인출 수정 · 삭제에 같이 반영.

### 7-7-21. 택스리펀 · 모은 여행비 · 지출 지도 (021, 2026-11-29)
- 아래 메뉴 이름은 **경비**(예전 "가계부"). 코드의 키 · 파일 이름(`budget`)은 그대로.
- **택스리펀**(`lib/refund.js`): `expenses.refund_rate`가 있으면 대상. 금액은 세금 포함 기준이라 예상 = 대상 금액 × 세율/(100+세율), 정수 통화는 내림. 나라별 **추천값**(표준 세율, `REFUND_COUNTRIES`)은 화면에 "추천값" 표시, 직접 고치면 표시가 사라짐. 영국은 여행자 환급이 없어 목록에 없음. 일본은 2026-11-01부터 환급 방식(세금 포함 결제 → 출국 확인 뒤 환급).
  - 받기 전(환급 대기)은 정산에 넣지 않음. [받은 금액 입력](`views/refund-receive.js`)은 여러 건을 한 번에, 예상액 비율로 나눔. 통화는 지출 통화 또는 내 통화. 실질 환급률 · "수수료 등 차액"을 보여줌(수수료 · 환율 · 제외 품목은 구분 못 함).
  - **받는 곳은 사람 이름만**(`refund_to`). 정산: 환급액만큼 원래 지출의 몫 비율대로 비용이 줄고, 받은 사람이 그 돈을 가진 것으로 계산. "정산 끝남" 지출의 환급도 나눔. 공금 지갑 잔액은 늘리지 않음(화면에 안내).
  - **받을 예정인 사람**: 받기 전에도 `refund_to`만 저장할 수 있음(지출 수정창 "받을 사람", 대기 카드 [받을 사람 정하기]). `refund_got`이 없으면 정산에 안 들어감. [받음 취소]는 받을 사람을 남김.
  - **대기 카드**(`views/tabs/settle-refund.js`, `refundForecast`): 받을 사람별 예상액과 [받음 입력], 환급이 돌아갈 몫, 모두 정해지면 "환급까지 합친 송금"(수수료 전 예상). 입금이 사람마다 따로면 사람별로 저장. 받음 창에서 사람을 고르면 그 사람 예정 항목만 체크(직접 체크를 바꾼 뒤에는 유지).
- **보관 중인 공금**: 남은 여행비 · 공금 지갑을 든 사람의 정산 카드와 돈의 흐름에 "그대로 갖고, 보낼 금액에 이미 반영" 안내. 공금 부족 경고는 합계 1원 이상일 때만(계산 오차 제외).
- **모은 여행비**(`from_fund`, 지출 · 충전): 낸 사람 · 지갑이 없는 지출(`isFundExpense`) 또는 여행비에서 나간 환전(누가 넣은 것으로 치지 않음). 지출 입력의 "어디서 냈나"(사전 결제 포함), 충전 창 체크, [모은 여행비] 창(`views/fund-editor.js`)에서 기존 기록을 골라 바꾸기.
  - `trip_budgets.fund_total · fund_shares · fund_left · fund_holder`(내 통화, 모두 선택). total 을 모르면 "쓴 돈 + 남은 돈"을 똑같이 모은 것으로 침(똑같이 모았다면 정산 결과는 같음). left 를 모르면 total 로 계산, 둘 다 없으면 0. 둘 다 적었는데 안 맞으면 차이를 똑같이 나누고 "기록에 없는 돈"으로 표시.
  - **남은 여행비는 아직 환전 · 사용하지 않은 돈만**. 지갑에 남은 현지 돈은 기록으로 계산.
- **돈의 흐름**(`views/tabs/settle-flow.js`, `poolBalances().flow`): 처음 모은 돈 + 추가로 낸 돈(옮기기 · 직접 충전 · 개인 돈으로 낸 함께 쓴 몫, 사람별 내역 펼침) = 남은 공금 + 함께 쓴 돈 + 공금에서 개인 사용 ± 차이. 환급은 아래 줄로 따로.
- **지출 지도**(`views/spend-map.js`, `lib/map-cluster.js`): 원 크기 4단계 = 금액, 색 · 아이콘 = 가장 많이 쓴 항목, 원 안에 짧은 금액. 화면 52px 안의 핀은 묶고 "n곳" 표시, 누르면 확대(더 못 나누면 지출 목록). 날짜(n일차 · 사전 결제) · 항목 필터, 목록을 누르면 그곳으로 이동. 결산 · 지도 금액은 받은 환급을 뺀 값.

### 7-7-22. 지도 링크 길이 · 필터 · 지출 위치 지도 (2026-11-29)
- **지도 링크 500자**: `places.maps_url`은 DB 제한 500자(`places_maps_url_check`). 새로 저장하는 경로는 `lib/patch.js` `fitMapsUrl`을 거침(자르지 않음). 긴 링크는 구글에서 받은 링크로 대신하고, 없으면 위치가 그대로일 때만 예전 링크 유지, 아니면 링크 없이 저장 + 안내. 유튜브 링크도 500자까지.
- **경비 위치 필터**: 위치 없음 · 위치만 있음으로 나눔(7-7-23). 지운 장소에 연결한 지출은 연결 안 된 것으로. 현지 지출 목록에만.
- **장소 필터 "다녀온 곳만"**: "안 간 곳만"과 둘 중 하나만. 다녀온 곳만 볼 때는 핀 · 카드를 흐리게 하지 않음.
- **지출 위치 지도**: 장소 탭의 명소(카테고리 종류 `spot`) · 기준점을 이름표로 표시(`addLandmarks`). 누를 수 없어 이름표 위를 눌러도 핀이 찍힘. 겹치면 이름은 감추고 점만(확대하면 보임).

- **구글 분류 → 카테고리 종류**(`place-details` `kindOf`): 대표 분류(`primaryType`)를 먼저, 모르면 types 에서 마트 · 편의점 · 백화점 · 드럭스토어를 카페 · 식당보다 먼저, 넓은 분류 `food`는 마지막(마트가 식당이 되던 문제). 이미 저장한 장소의 카테고리는 바꾸지 않음. 함수 재배포 필요.

### 7-7-23. 장소에서 경비 넣기 · 위치 필터
- 장소 상세 [지금 경비 넣기]: 사용처 · 장소 연결 · 날짜 · 누른 시각 · 항목(장소 종류 `expenseCatOf`)을 채운 새 지출. `openExpenseEditor(store, null, { fromPlace, prefill })` — 사용처를 고쳐 적어도 연결 유지. 저장할 때 그 장소 그대로이고 사전 결제가 아니면 `visited_at` 표시. 읽기 전용에는 없음.
- 경비 필터 "위치": `none` 위치 없음(장소 · 좌표 없음) / `pin` 위치만 있음(좌표만, 장소 목록 연결 없음 — 지도 · 링크 · 현재 위치). `locState`.

### 7-7-24. 여행 결산 내보내기 (`views/report-export.js`)
- **결산 화면과 결산 이미지는 같은 보고서 모양**(흰 바탕): 총액 → 핵심 수치 3개 → 항목 도넛 → 날짜별 → 사람별 몫 → 큰 지출 TOP 5. 숫자 · 글자는 `lib/report-model.js`(순수 함수, `tests/report-model.test.js`) 한 곳에서 만들고, 화면은 `views/report-view.js`, 이미지는 `lib/report-paper.js` 가 그림. 색은 `theme.css` 의 `--color-report-*`. 새 항목 · 문구는 report-model 에 넣어 양쪽에 같이 반영.
  - 핵심 수치: 사전 결제 포함(사전 결제가 있을 때)은 사전 결제 · 현지 지출 · 현지 하루 평균, 아니면 지출 건수 · 하루 평균 · 가장 많이 쓴 날. 하루 평균은 오늘까지 지난 여행 일수로 나눔.
  - 날짜가 7일을 넘으면 세로 막대 대신 가로 줄. 금액 숨기기에서는 일수 · 건수 · 비율만(금액이 어디에도 안 나오는지 테스트).
- 결산 이미지 · 지도 이미지(PNG, 폭 1080) · 지출 내역 CSV. 금액 숨기기(이미지에서 금액 대신 비율, 지도는 금액 없음), 사람별 몫 빼기(결산 이미지). 결산 이미지의 사전 결제 포함은 결산 화면 선택, CSV 는 전체.
- **지도 이미지**(보고서 모양, 2026-11-30). [지도 이미지]를 누르면 선택이 펼쳐짐: 구성(전체 요약 + 날짜별 / 날짜별만) · 저장 방식(긴 이미지 1장 / 여러 장) · 다녀온 곳 포함. 금액 숨기기는 위 선택을 따름.
  - 흐름: `lib/map-report.js`(내용, 순수 함수 · `tests/map-report.test.js`) → `lib/report-map.js`(그리기) + `components/map.js` `snapshotMap`(화면 밖 MapLibre 를 캔버스로). 공통 도구는 `report-canvas.js`, 보고서 머리 · 수치 칸은 `report-paper.js` 와 같이 씀.
  - 전체 요약: 원이 클수록 많이 쓴 곳. 상위 5곳은 카테고리 모양 + 순위, 나머지는 작은 점, 다녀온 곳은 빈 점. 아래에 날짜별 흐름 · 많이 쓴 곳.
  - 날짜별: 쓴 시각(여행 시간대) 순서로 선. 원 안은 순서 번호(지출 = 채운 원, 다녀옴만 = 빈 원, 겹치면 "1·3"). 목록에는 작은 카테고리 아이콘. 이동 거리는 표시하지 않음.
  - 규칙: 사전 결제 제외. 시각 없는 지출은 목록 끝 · 선에서 제외. 위치 없는 기록은 목록에만. 여행 기간 밖 다녀온 시각은 빼고 개수를 알림. 같은 날 같은 장소 지출은 한 점. 지출이 있는 곳은 다녀온 곳으로 또 넣지 않음. 그날 숙소는 점선 + "가정" 표시.
  - 몇 곳만 멀면(공항 등) 본 지도는 몰린 곳에 맞추고 "먼 곳 포함" 작은 지도를 둠(`splitFar`: 빼면 1.6단계 이상 더 확대되고, 남는 곳에서 1.5km 이상이면서 남는 곳들이 퍼진 크기 이상 떨어졌을 때, 최대 4곳).
  - 배경 "정보 줄이기"(`lib/map-style.js`): Positron 에서 건물 · 도로 이름 · 경계선 · 작은 지명을 뺌. 역 이름은 타일의 `poi` 에서 읽어 이름마다 하나씩 직접 그림. 지도는 모양에서 쓰는 층만 읽으므로 안 보이는 `report-stations` 층을 지우면 안 됨. 배경을 못 받으면 눈금 배경 + 안내. 지도 출처 표기 필수.
  - 여러 장 저장은 한 장씩 저장(앱 기능 4 `saveImage`). 앱 안 지출지도와 지도 테마는 그대로.
- CSV(`lib/expense-csv.js`): UTF-8 BOM · CRLF, `= + - @` 로 시작하는 글자 칸은 `'` 를 붙임. 앱 저장은 앱 기능 5(`saveFile`).

### 7-7-20. 수정창 공통 규칙 (2026-11-28)

- 수정 저장은 바뀐 칸만(`lib/patch.js` `changedFields`). 삭제는 `removeWithUndo`(알림의 [되돌리기]).
- 장소 링크를 지우면 maps_url 도 비움, 핀을 30m 넘게 옮기면 예전 링크를 버림(`placeLinkFields`).
- 일정 · 가이드 순서는 ▲▼(`lib/reorder.js`). 여행 기간 밖 날짜는 날짜 변경 · 삭제 가능.
- 여행 정보 저장이 실패하면 창을 닫지 않음.

### 7-7-2. AI 장소 추천 (recommend.js, recommend-places, 009)

- **검색 지역**(2026-11-28): 기준점 근처일 때 동네 · 역 이름 칸(기준점의 지역, 없으면 Nominatim 역지오코딩). 프롬프트 · 캐시 키에 반영. 검색을 안 했고 결과도 없으면 지역 이름 중심으로 1번 더, 그래도 없으면 `no_search`(횟수 차감 없음). 함수 재배포 필요.
- 장소 탭 리스트 위 ✨ 버튼 → 키워드(100자) + 범위(기준점 근처 / 여행지 전체) + 개수(5/10).
- **구조 C**: Gemini가 검색해서 후보와 추천 이유를 만들고(2단계: 조사 → JSON), **[추가]를 누를 때만** 구글 Places로 실제 장소를 확인합니다. 구글 월 한도를 아끼기 위해서입니다.
- **추가 방식 (편집기 없이 바로)**: 카드 [추가] 또는 체크박스로 여러 곳 선택 → [선택한 n곳 추가]. 한 곳씩 `place-details`로 확인합니다(기준점 근처면 기준점 좌표로 위치 편향).
  - 구글 이름이 AI 이름(한국어·현지 표기)과 일치하면 **바로 저장**합니다(`lib/name-match.js`: 포함 관계 또는 2글자 묶음 겹침 0.5 이상). 저장 내용은 구글 좌표·영업시간·평점 + AI 추천 이유(소개)·주의·가격, 출처 "AI 추천"입니다.
  - 이름이 다르면 ⚠️ "구글에서 찾은 곳: ○○" → [이걸로 추가] [건너뛰기] [직접 편집]. 예: 청년고기집 → 청년다방
  - 못 찾으면 [위치 없이 추가] [직접 편집]. 구글 한도·분당 제한에 걸리면 여러 곳 추가를 멈춥니다.
  - 중복: 이름 비교에 더해, 구글 장소 ID가 같은 곳이 이미 있으면 "이미 있음"입니다. 추천에서 추가한 곳은 이번 접속 동안 "추가됨"으로 남습니다.
  - ✏️(직접 편집)만 편집기(`prefill`)를 엽니다.
- **검색 언어**(`recommend-places` `researchPrompt`): 여행지 현지 언어로 검색하고 현지어 후기 · 지도 평점 · 현지 매체를 우선 참고하도록 지시, 정리는 한국어. 실제 검색어는 AI가 정하므로 보장은 아님(화면의 "AI가 검색한 말"로 확인).
- **카테고리는 AI가 고름**: AI 정보 채우기와 AI 추천 모두, 이 여행의 카테고리 목록(커스텀 먼저, 최대 40개)을 함께 보내고 AI가 번호로 고릅니다(`category_id`). 목록에 없거나 비면 종류(kind) 기준 기본 카테고리를 씁니다. 편집기에서는 비어 있거나 자동으로 고른 값(`dataset.auto`)일 때만 바꾸고, 사용자가 직접 고른 값은 유지합니다. AI 없는 경로(링크 추가 등)는 지금처럼 종류 기준입니다.
- AI에게 주는 정보: 여행지, 날짜, 기준점 이름과 좌표, 이미 등록된 장소 이름(중복 제외).
- **권한(사람 단위, Google 로그인 전제)**
  - 관리자는 무제한(사용 기록만 남김).
  - 그 외는 관리자가 허용한 사람만. 기간(7일/30일/날짜) 또는 영구이고, 관리자가 언제든 끌 수 있습니다.
  - 권한 없는 Google 사용자에게는 [사용 요청하기]가 보이고, 관리자 화면에 "요청 n건"으로 표시됩니다. 익명 사용자에게는 Google 로그인 안내가 나옵니다.
- **한도**: 사람별 하루 횟수(기본 10, 한국 시간 0시 기준). AI 정보 채우기(여행당 하루 50회)와는 별도입니다. 실패한 호출은 횟수에서 빠집니다.
  - 사람별 수정: 관리자 화면 → AI 추천 권한 → "하루 한도" 칸
  - 새로 허용할 때의 기본값: `alter table public.ai_grants alter column daily_limit set default 10;`
- **결과 저장**: 같은 여행·키워드·범위(기준점은 이름+약 1km 좌표)·개수는 24시간 동안 저장된 결과를 보여주고 한도를 쓰지 않습니다. "새로 추천받기"를 누르면 새로 받습니다. 여행 멤버끼리 "최근 추천"(30일, 20개)을 공유합니다.
- **Google 검색 제안 위젯은 표시하지 않기로** 했습니다(소규모 개인 사용). 대신 "AI가 검색한 말"과 "참고한 페이지" 목록, 단계별 시간을 보여줍니다(`aiEvidence`).
- AI 정보 채우기도 같은 방식으로 진행 단계("확인 중 → 구글 검색 중 → 결과 정리 중")와 경과 시간을 보여줍니다.

### 7-7-3. 여행 중 편의 기능 (2026-11-06, 1차)

- **헤더 한 줄**(높이 44px): `← 🍜 여행 이름 · D-18   [계산기] ●`. 여행 전 "D-n", 여행 중 "n일차", 끝난 뒤 "11.24–28"(`tripProgress`).
- **동기화 점**: 초록 동기화됨 / 파랑 깜빡임 동기화 중 / 주황 오프라인(보낼 건수 숫자) / 빨강 오류. 누르면 상태와 마지막 동기화 시각을 안내하고 바로 동기화를 시도합니다.
- **하단 탭바**: 56px + 아이폰 홈 바 영역(`env(safe-area-inset-bottom)`). 장소 탭 높이 계산은 헤더·탭바 높이를 실제로 재서 씁니다.
- **환율 계산기**(`components/fx-calc.js`): 헤더 계산기 버튼(현지·내 통화가 다르고 환율이 있을 때만). 경비 환율로 현지 ⇄ 내 통화.
  - 시스템 키보드 대신 **앱 안 키패드**(`components/keypad.js`, 7 8 9 ⌫ / 4 5 6 − / 1 2 3 + / 00 0 000 = , 센트 통화는 아랫줄 . 0 00 =). 크롬 자동완성 줄·화면 가림이 없음. ⌫ 길게 누르면 계속 지움.
  - **+ − 계산** (2026-11-30): "1,200 + 350 − 100"과 합계를 보여주고 환산도 합계 기준. [=]는 합계 하나로 바꿈(바로 숫자를 치면 새로 시작). 규칙은 `lib/fx-keys.js`(순수 함수, 1/100 단위 정수로 합산).
  - **지폐 칩 [+1,000]은 누를 때마다 식에 더함**, [−] 뒤에 누르면 뺌. [비우기]로 0.
  - **이력**: [=] · [비우기] · 창 닫기 때 저장(바로 이어진 같은 기록은 한 번). 머리의 [이력]을 누르면 키패드 자리에 목록(식 · 합계 · 그때 환산액 · 시각), 누르면 다시 불러옴, [전체 삭제]. 여행별 최근 30개를 이 기기에만(`fx:history:여행id`, DB 없음).
  - **지출 입력 창의 금액 칸**(결제 금액 · 나눠 적기 개인 금액)도 같은 키패드(2026-11-30). 칸은 `inputmode="none"`이라 폰 키보드가 안 뜨고, PC 키보드 입력 · 붙여넣기는 됨. 합계는 칸 아래에 표시, **저장은 합계만**(다시 열면 합계). 결제 금액 합계가 0 이하면 저장 안 됨. 여러 지갑 금액 · 택스리펀 · 환전 · 정산 칸은 기존 숫자 입력.
  - 칩·키는 통화별(`CURRENCY_MONEY`): 엔 +100·+500·+1,000·+5,000·+10,000 / 바트 +20…+1,000 / 동 +1만…+50만(000 키) / 달러 +1…+100(. 키) 등. [바꾸기]로 방향을 뒤집으면 내 통화 칩·키로.
- **통화 기준 단위**(`CURRENCY_MONEY.base`): 환율 표시 "100엔 = 870원", "100바트 = 4,000원", "10,000동 = 548원", "1달러 = 1,380원". 경비 예산 관리의 환율 입력도 같은 단위("100엔 = ?원")로 받고, 저장은 1단위 기준(`rate`, DB 변경 없음). 표에 없는 통화는 1단위로 입력, 표시는 자동(내 통화로 100 이상이 될 때까지 10배).
- **영업시간 경고**(`lib/hours.js`, 여행지 시간대 기준)
  - 장소 카드 첫 뱃지: 영업 중 · 23:00 마감 / 곧 마감 03:00(60분 이내) / 11:00 오픈 / 영업 종료 / 오늘 휴무. 구글 영업시간이 있는 곳만 표시합니다.
  - 일정 탭: 연결된 장소가 그 요일 휴무이거나 그 시각에 영업하지 않으면 빨간 줄로 표시. 일정을 저장할 때도 알려줍니다(저장은 그대로).
  - 자정을 넘기는 영업, 24시간 영업을 처리합니다. 공휴일 특별 휴무는 알 수 없습니다.
- **일정에 넣기**: 장소 상세 → [일정에 넣기] → 일정 편집기(`schedule.js`의 `openItemEditor(store, null, day, { place })`)가 제목·연결 장소·아이콘(카테고리 종류 기준)을 채운 채 열립니다. 기본 날짜는 여행 중이면 오늘, 아니면 첫날입니다.
- **방문 체크**(010): 장소 상세 [다녀옴] 토글 → `visited_at`. 카드에 "✓ 다녀옴" 뱃지, 흐리게 표시. `visited_at` 은 누른 시각이라, 장소 상세의 "다녀옴 · 날짜 시각 [시각 수정]"에서 여행지 시간으로 고침(`lib/zoned-time.js`, 보기 전용은 표시만). "안 간 곳만"은 2-A부터 필터 창 안에 있습니다. 후기는 저장하지 않습니다.

### 7-7-4. 2차 A (2026-11-06): 마커 정리 · 필터 창 · 동선 지도 · 가이드 서식

- 마커·필터 창: §7-1 참고.
- **하루 동선 지도**(일정 탭, `route-plan.js`)
  - 날짜 탭 아래 접이식 칸 "🗺 동선 지도 4곳 · 약 7.0km · 걷기 16분 · 전철 1구간". 기본은 접힘, 펼침 상태는 `PREF_ROUTE_OPEN`으로 기기에 기억. 지도 라이브러리는 펼칠 때 처음 불러옵니다(`loadMapLib`).
  - 장소가 연결된 일정만 화면 순서대로 ①②③. 장소 없는 일정·위치 없는 장소는 건너뜀(몇 곳 뺐는지 표시). 같은 장소가 연달아 나오면 한 번만.
  - 구간 시간: 직선 거리 × 1.3 ÷ 분당 75m → "약 도보 8분 (590m)". 1.5km 넘으면 "약 2.3km · 전철 권장"(지도에 노란 점선). 구간마다 [길찾기](구글 지도, 가까우면 도보 · 멀면 대중교통, place_id 있으면 같이 넘김).
  - [숙소 출발·복귀] 토글(기본 끔, `PREF_ROUTE_HOTEL`): 그날 첫 장소에서 가장 가까운 기준점을 출발·도착으로 붙입니다. 기준점이 없으면 버튼이 없습니다.
  - 펼쳐 있을 때 일정 카드 아이콘에 번호 표시. 핀을 누르면 장소 상세.
  - 날짜나 장소가 바뀔 때만 화면을 다시 맞추고, 같은 날 다시 그릴 때는 보던 위치를 유지합니다.
- **가이드 편집기**(`md-edit.js`)
  - 서식 버튼 [굵게][목록][번호][제목][쇼잉 카드]: 고른 글자를 감싸거나 줄 앞에 붙임. 같은 버튼을 다시 누르면 풀림, 목록 ↔ 번호 바꿔 끼움, 빈 선택이면 예시 글자를 넣고 선택.
  - [편집 | 미리보기] 전환: 입력 칸 자리에 미리보기를 보여주고, 누를 때만 한 번 그립니다(입력 중 렌더링 없음 → 폰에서도 가벼움).

### 7-7-5. 2차 B (2026-11-06): 찜 · 정산 송금 목록 · 보기 전용 링크 (011)

- **찜(❤️)**: `place_likes` 를 다른 콘텐츠처럼 동기화(`CONTENT_TABLES`, outbox, Realtime).
  - 행 id = `likeId(장소, 멤버)` 고정 UUID → 같은 사람이 여러 기기에서 눌러도 한 줄. 끄면 `liked=false`(행 유지).
  - 장소 카드 오른쪽 하트: 누르면 내 찜 켜고 끔, 토스트로 "찜했어요 · 민수, 홍준". 숫자 = 찜한 사람 수, 내가 찜했으면 빨강.
  - 상세 시트 위쪽에 찜한 사람 이름 + [찜하기/찜 취소].
  - 필터 창 [찜한 곳] = 한 명이라도 찜한 장소. 나간 멤버의 찜은 세지 않습니다.
  - 이 기기가 멤버로 연결돼 있지 않으면(`store.me` 없음) 찜할 수 없다고 알립니다.
- **정산 송금 목록**(경비, `settle.js`): 기존 "받을 돈/보낼 돈" 아래 "이렇게 보내면 끝나요" — 가장 많이 보낼 사람 → 가장 많이 받을 사람 순으로 짝지어 송금 수를 줄임.
  - 현지 통화 금액 + 내 통화 어림("약 3.2만원"). 엔·원 등은 1단위, 그 외는 0.01 단위로 반올림, 1단위 미만 차이는 무시.
  - 자리표시 멤버 포함. 나눌 사람을 고르지 않은 지출은 지금 멤버 전원 균등. [복사]로 단톡방용 글.
- **보기 전용 링크**(`#/view/:token`, `view.js`)
  - 설정 탭 "보기 전용 링크": owner 가 [켜기] 체크로 만들고 끔, [링크 다시 만들기]로 옛 링크 무효화. 여행당 1개. 멤버는 켜져 있으면 링크를 보고 복사.
  - 열면 익명 로그인 없이 `view_trip` 1번 호출 → 일정(동선 지도 포함) · 장소(지도 + 목록, 카테고리 칩) · 가이드. 수정 버튼 없음. 열 때마다 최신, 기기에 저장 안 함.
  - 서버가 보내는 것: 여행 제목·목적지·날짜·시간대·이모지, 카테고리, 장소(작성자·위치 검토 등 내부 칸 제외), 일정, 가이드. 경비·할 일·멤버·찜은 보내지 않습니다.
  - 꺼졌거나 바뀐 링크: "이 링크는 꺼졌거나 바뀌었어요" 화면.

### 7-7-6. 3차 (2026-11-06): AI 일정 짜기 (plan-itinerary, 012)

- **권한·한도**
  - 권한은 AI 추천과 같음(관리자 무제한 / 관리자가 허용한 Google 사용자).
  - 하루 한도는 추천과 **같이 씀**: 일정 짜기 1번 = 추천 1번 (`ai_recommend_used_today` 가 recommend + plan 합산).
  - **여행당 3번**(멤버 합산, 관리자 실행은 세지 않음). 숫자는 `ai_plan_trip_limit()` 함수의 `select 3` 만 바꿔 다시 실행.
  - AI 오류·빈 결과·해석 실패는 `ok=false` → 세지 않음. 미리보기까지 나온 뒤 취소한 것은 셈.
- **시작**: 일정 탭 위 [AI로 짜기] (또는 따라오는 [+]) → 시트
  - 채울 날짜(일정 없는 날이 기본 선택, 칩에 기존 개수), 기존 일정 [유지하고 채우기 / 지우고 새로 짜기]
  - 지우고 새로 짜기: 남길 일정 체크(장소 없는 일정은 미리 체크), 지울 개수 표시
  - 하루 밀도 여유 3~4 / 보통 5~6 / 빡빡 7~9, 하루 시작·끝 시간(09:00~21:00), 찜 반영 꼭 넣기 / 우선 / 반영 안 함, 다녀온 곳 빼기(찜한 곳은 남김), 요청 200자
  - 찜 꼭 넣기인데 찜한 곳 > 날짜 × 하루 최대면 미리 경고
- **AI 에게 보내는 것**(`buildPlanRequest`): 장소 최대 150곳(찜 많은 순 → 안 간 곳 → 이름)을 번호로, 종류·동네·좌표(소수 4자리)·고른 요일의 영업시간 한 줄·찜 수·기준점·다녀옴·다른 날 일정에 있음. 남길 일정은 F번호. 검색 없음.
- **AI 가 돌려주는 것**: 날짜별 하루 순서 `[{f}, {place, time, title, note}, {title, time}]` + 한 줄 설명.
- **앱 검증**(`validatePlan`): 없는 번호·같은 장소 두 번·남길 일정과 같은 장소 제거, 장소 없는 일정은 하루 2개까지, AI 가 빠뜨린 남길 일정은 시간 순서 자리에 다시 넣음, 영업시간 문제 ⚠️(`hoursIssueAt`), 시간 역순 표시, 찜 꼭 넣기에서 빠진 찜 목록.
- **미리보기**: 날짜별로 기존(회색) · 새 일정(AI 표시, 메모, ⚠️) · 지워질 일정(취소선). [이 날만 적용 · 1개 지우고 3개 추가] / [전체 적용]. 시트를 닫아도 미리보기는 이 접속 동안 유지.
- **적용**(`applyPlan`): 지울 일정 soft delete → 새 일정 insert(`ai_plan` = 실행 id) → 그날 순서를 계획 순서대로 `sort_order` 10, 20, ….
- **되돌리기**: 적용한 기기의 일정 탭 위에 "AI 일정 적용됨 · [되돌리기]" 띠(localStorage, 24시간, 다음 적용 전까지). 넣은 건 숨기고 지운 건 되살림. 그 사이 다른 멤버가 고친 일정은 건드리지 않음.
- 일정 카드 제목 옆 작은 "AI" 표시.
- 미리보기 안 동선 지도는 없음(적용 뒤 일정 탭 동선 지도로 확인). 식사 자리 지정 칸도 없음(프롬프트 규칙: 점심 11:30~13:30, 저녁 18:00~20:00).

### 7-7-7. 모바일 다듬기 (2026-11-06)

- **화면 넘침**: 장소 탭 툴바가 폭 384(갤럭시 S25+)에서 넘쳐 페이지 전체가 확대·스크롤되고 헤더·하단 탭이 잘렸음. 툴바를 [필터][정렬 칩(이 부분만 옆으로 밀림)][AI][+]로 바꾸고 `html, body { overflow-x: clip }`. 앞으로 화면 확인은 폭 360·384에서도.
- **상태바 여백**: 모든 sticky 헤더에 `env(safe-area-inset-top)` (설치형에서 상태바 밑으로 들어가지 않게).
- **뒤로가기**(`back-nav.js`): 바텀시트를 열면 기록 1개 → 뒤로가기는 시트만 닫음. 여행 안 탭 전환은 기록을 바꿔치기 → 뒤로가기 한 번이면 홈. 여행 [←]는 홈에서 들어왔으면 history.back(). 시트가 열린 채 다른 화면으로 가면 시트 기록 자리를 바꿔치기. 홈에서는 guard 기록 → "한 번 더 누르면 종료돼요"(2초).
- **앱 설치**(`install.js`): `beforeinstallprompt`를 받아 두었다가 홈 위쪽 띠 [설치]·설정 [앱으로 설치]에서 바로 설치 창(바로가기 선택 없음). 띠 [닫기]는 이 기기 30일. 설치형으로 열면 숨김. 아이폰은 "공유 → 홈 화면에 추가" 안내.
- **화면 정보**(설정 → 앱 → 화면 정보): 실행 방식, 화면·보이는 영역, 100dvh/svh, 상태바·제스처 바 영역(env 값), 가로 넘침, 크롬 버전, 설치 신호. [복사].
- **AI 일정**: 후보 장소 카테고리(종류별 칩, 기본은 숙소·교통 뺀 전부, 기준점은 항상 출발점으로 전달, 찜 꼭 넣기면 고른 카테고리 밖 찜도 포함). 미리보기 날짜마다 [지도] → 그날 순서대로 번호(기존 회색·AI 보라)와 선.

### 7-7-8. 날짜별 숙소 (013, 2026-11-07)

- 일정 탭 날짜 헤더를 눌러 여는 "날짜 정보"에 **오늘 묵는 숙소** 선택(숙소 종류 카테고리 장소 + 기준점, 숙소 종류 먼저).
- **비워두면 앞 날 숙소가 이어짐**(`stayFor`): 첫날만 정하면 바꿀 때까지 계속. 바꾸는 날만 다시 고름. 지운 장소는 건너뜀.
- 그날 동선(`dayStays`): 출발 = 전날 밤 숙소(없으면 그날 숙소), 도착 = 그날 밤 숙소 → 숙소를 옮기는 날은 "A → B (숙소 이동)".
- 날짜 헤더 아래 "🏨 숙소 이름" 한 줄(이어진 값은 흐리게).
- 동선 지도 [숙소 출발·복귀]와 AI 일정 짜기가 이 값을 씀. 정한 숙소가 없으면 예전처럼 그날 첫 장소에서 가장 가까운 기준점.
- AI 일정: 날짜마다 `stayStart`/`stayEnd`(장소 번호)를 보내고, 숙소는 후보에서 빠지지 않음(출발점), 일정 항목으로는 넣지 않음(앱 검증에서도 제거).

### 7-7-9. 동선 지도 보기 좋게 · 날짜 넘기기 (2026-11-08)

- **핀 크기**(`routePinSize`): 번호가 늘 읽히게 점으로 줄이지 않음. 줌 ≤13: 20 / 14~15: 24 / 16+: 28, 숙소는 +10. 줌 단계가 바뀔 때만 다시 그림. AI 미리보기 지도도 같음.
- **숙소**: 주황 사각형, 번호 핀보다 크게 그 아래 층(번호 핀이 겹쳐도 주황 테두리가 보임). 누르면 이름. [숙소 출발·복귀]가 꺼져 있어도 표시. 숙소를 정한 날은 토글 기본 켬(버튼을 누르면 이 기기에 기억). 숙소와 같은 장소인 번호 핀은 주황 테두리.
- **선**: 장소 사이는 순서대로 하늘색 → 보라 → 빨강(`segColor`), 번호 핀도 같은 순서 색. 숙소 오가는 구간은 주황 점선, 전철 권장 구간은 점선. 선 가운데 방향 화살표(`arrowIcon`).
- **구간 목록**: 앞에 그 구간 색 점, 숙소는 이름으로 표시. 누르면 그 구간만 강조(나머지 흐리게)하고 그 구간으로 지도 이동, 다시 누르면 전체.
- **날짜 줄**: 칩을 "1일 · 11/10 화"로 줄임. 날짜를 눌러도 줄을 다시 만들지 않아 넘겨둔 위치 유지, 고른 날짜가 화면 밖이면 가운데로.
- **좌우로 밀어서 날짜 넘기기**: 일정 화면을 왼쪽으로 밀면 다음 날, 오른쪽은 이전 날(60px 이상, 가로 움직임이 세로의 1.6배 이상, 0.7초 안). 지도 · 가로 스크롤 줄 · 입력칸 위에서는 동작 안 함.

### 7-7-10. 숙소 번호 · 숙소 없음 · 마지막 날 (014, 2026-11-08)

- **숙소에 연결된 일정은 번호 없음**: 일정(체크아웃, 짐 맡기기 등)이 그날 숙소와 같은 장소에 연결돼 있으면 동선 지도에서 번호 대신 숙소 사각형으로, 번호는 실제로 들르는 곳만(`buildRoute` hotelIds). 일정 카드의 번호도 같음. 하루 중간에 숙소에 들르면 그 자리에 🏨 지점. 첫 · 마지막 지점이 숙소면 출발 · 도착 구간을 따로 붙이지 않음.
- **날짜 정보 숙소 선택 3가지**: 앞 날과 같음(비움) / 숙소 선택 / **이 날 밤 숙소 없음**(`stay_none`). "숙소 없음"도 다음 날로 이어짐(다시 숙소를 고를 때까지).
- **마지막 날 자동**(`dayStays` lastDate = 여행 종료일과 일정 날짜 중 가장 늦은 날): 그날 정한 값이 없으면 숙소로 돌아오지 않음. 헤더 "🏨 도미인 체크아웃 · 마지막 날이라 돌아오지 않아요". 마지막 날에 숙소를 직접 고르면 돌아옴(레이트 체크아웃 · 데이유즈).
- 숙소 오가는 주황 점선은 조금 가늘고 연하게(장소 사이 선이 먼저 보이게).
- AI 일정: 돌아오지 않는 날은 "N번에서 출발(체크아웃), 숙소로 돌아오지 않음"으로 전달. 미리보기 지도도 숙소는 번호 없이.

### 7-7-11. 공용 고르기 창 (2026-11-08)

- `components/picker.js` `openPicker({ title, top, sections, categories, selected, onPick })`: 바텀시트 위에 한 겹 더 뜨는 창(z 70). 항목이 8개를 넘으면 검색칸(이름 · 현지 이름 · 동네 · 대표 메뉴, 0.15초)과 카테고리 칩. `top`은 검색과 상관없이 맨 위(연결 안 함 · 내 위치 등). 열릴 때 키보드는 띄우지 않음.
- 뒤로가기: `back-nav.js` `pickerOpened/pickerClosedByApp` — 맨 위 창부터 닫음. 아래 시트에 쓰던 내용은 그대로.
- **일정 → 연결할 장소**: 기본 선택 상자 대신 버튼 → 고르기 창. "이 날 동선 근처"(그날 다른 일정 장소에서 1.5km 안, 가까운 순, 도보 n분) → "나머지(이름순)". 표시: n일차에 있음 · ✓ 다녀옴 · ❤️ n. 제목이 비어 있으면 장소 이름을 채움.
- **장소 탭 기준점 버튼**: 투명 선택 상자 대신 고르기 창. 맨 위 "내 위치 (GPS)", 기준점마다 지도 중심에서의 거리.
- **날짜 정보 → 오늘 묵는 숙소**: 고르기 창. 맨 위 "앞 날과 같음(마지막 날은 자동)" · "이 날 밤 숙소 없음", 아래 숙소 목록.
- PC 크롬에서 기본 선택 상자 목록이 흰 바탕 + 흰 글씨로 보이던 문제: 투명 선택 상자에 배경색이 없어서. `:root { color-scheme: dark }` + option 배경색으로 전체 방지.

### 7-7-12. 정리 · 장소 상세 · 공유 · 이동편 · AI 가이드 (2026-11-15, 015 · 016)

- **정리**: 앱 세로 고정. 머리줄 없는 화면(참여 · 여행 첫 화면 · 보기 전용)에 `--sat` 위 여백. 체크박스는 `delegate` 가 기본 동작을 막지 않음(`dom.js`, 막으면 체크 표시가 되돌아감). 경비 머리줄: 환율은 글자만 + ⚙(예산 관리). 할 일 이름 "할 일"(할 것 · 갈 곳 · 살 것). 홈 ⚙ = 앱 설정 시트(`components/app-settings.js`, 설정 탭과 같은 블록 공유). 운영자 윤홍준 · hj.travel@gmail.com(privacy · terms).
- **장소 상세** (`places.js` `placeDetailHtml` — 보기 전용 화면도 같이 씀): 위험 띠(폐업) → 뱃지 → 이름 · 거리 → ★ · 가격 · 동네 한 줄 → 동그란 동작 줄 [길찾기 · 찜 n · 일정에 · 다녀옴 · 더보기] → 찜한 사람 → 대표 메뉴 · 소개 · 팁 → "오늘 hh:mm" 접힌 영업시간(누르면 한 주) → 전화 · 웹사이트. ⋯ 더보기(고르기 창): 수정 · 기준점 지정/해제 · 구글 정보 (다시) 가져오기 · 유튜브 · 삭제.
- **AI 정보 채우기 검수**: `enrich-place` 가 장소 종류별 안내(`KIND_GUIDE`: 식당 · 교통 · 숙소 · 명소 · 쇼핑)로 묻고, 교통 · 쇼핑은 가격을 비움. 앱은 `enrich-check.js` `checkEnrich` 로 알고 있는 종류(구글 · 카테고리)와 AI 가 답한 종류를 비교 → 다르면 넣지 않고 안내 + [그래도 넣기]. (미리보기 단계는 두지 않음)
- **AI 추천 개수**: 10곳 고정.
- **구글 지도 [공유] → 장소 추가** (앱 기능 버전 3): `docs/APP_GUIDE.md` §1 · §6, `lib/share-in.js`.
- **일정 탭**: 고른 날짜 칩은 cyan, 날짜 머리 카드 왼쪽 줄도 cyan. 제목이 없으면 흐린 "이 날의 제목을 정해보세요". 일정 카드 사이에 이동 한 줄(`segmentInfo`: 도보 n분 / 1.5km 넘으면 전철 권장 + [길찾기]).
- **이동편** (015, `lib/transport.js`, `components/transports.js`): 출발 · 도착 날짜의 일정 탭에 하늘색 카드. 첫날에 가는 편 · 마지막 날에 오는 편이 없으면 점선 [등록]. AI 일정 짜기는 `dayWindow`: 도착 + 여유(항공 120분 · 기차 30분 · 배 60분 · 버스 30분) 뒤 시작, 출발 - 여유(항공 210분 · 기차 45분 · 배 90분 · 버스 40분) 전 끝 → 요청 날짜에 `from` · `until` · `move`. 서버에 표가 아직 없으면(SQL 전) store 가 빈 표로 두고 Realtime 구독에서 뺌(`OPTIONAL_TABLES`).
- **AI 가이드 카드** (016, `guide-cards`, `views/ai-guide.js`, `lib/ai-guide.js`): 가이드 탭 [AI 가이드] → 네 카드.
  - 날씨 · 옷차림: Open-Meteo 지난 3년 같은 날짜(최대 14일) 실제 기록 표(평균 최고 · 최저 · 가장 더운/추운 날 · 비 온 날 %) + 출발 16일 안이면 예보 표 → AI(검색 없음)가 옷차림 · 챙길 것. 위치는 숙소 → 기준점 → 아무 장소 좌표.
  - 명소 체크포인트: '명소' 카테고리(찜 많은 순 12곳)별 꼭 볼 것 · 예약 · 붐비는 시간 (구글 검색).
  - 입국 · 출국: 가는 편 도착지 · 시각 + 오는 편 출발지 · 시각 + 숙소 → 공항 ↔ 숙소 방법 · 나설 시각 · 체크리스트 (구글 검색).
  - 숙소 정보: 일정 탭 묵는 곳(없으면 숙소 카테고리) 6곳까지 체크인 · 아웃 · 짐 · 가까운 역 (구글 검색).
  - 필요한 정보가 없으면 버튼이 막히고 "먼저 등록: …". 권한은 AI 추천과 같음, 하루 한도 같이, 카드마다 여행당 3번(관리자 무제한). 결과는 가이드 카드(`ai_guide`)로 저장 — 같은 종류는 그 카드를 덮어씀(확인 창), 제목 옆 AI 표시, 맨 아래 "AI 가 YYYY-MM-DD 에 만든 안내" + 출처 링크. 표는 `.md table` 스타일.

### 7-7-15. 경비 화면 (2026-11-19, 1단계)

- 위 요약 판(남은 잔액 · 지출 · 총 예산 · 현금/카드 · 환율) 위로 목록 판이 손가락을 따라 올라옴(`components/slide-sheet.js`, 장소 탭과 같은 규칙). 다 올라오면 한 줄(남은 잔액 · 지출)만 남음. 판 위 손잡이를 누르면 올리기 ↔ 내리기.
- 판 안: [현지 지출 | 사전 결제 | 정산] 전환. 정산 보기에 사람별 낸 돈 · 쓴 몫 · 받을/보낼 돈과 송금 목록.
- 지출 목록(`lib/expense-view.js`): 정렬 `budget:sort` 날짜순(날짜 소제목 · 그날 합계) · 금액순 · 카테고리별(합계 · 비율 막대). 필터 `budget:filter:<tripId>` 결제 수단 · 낸 사람 · 누구 몫 · 카테고리 → 칩 표시 + 걸린 합계. 한 줄: 카테고리 아이콘 · 이름 · 시간(또는 날짜) · 수단 · 낸 사람 · 몫(모두/이름/개인).

### 7-7-16. 경비 공금 지갑 (018, 2026-11-19, 2단계)

- 돈 쓰는 방식(경비 ⚙): **각자 내고 정산**(기존과 같음. 기본 환전금 · 추가 환전은 예산 숫자, 정산과 무관) · **공금 현금** · **공금 카드 + 현금**. 공금으로 바꾸면 "공금 현금"(· "공금 카드") 지갑을 만들고, 이름(트래블월렛 등)과 들고 있는 사람을 고침. 공금 지출 · 충전 기록이 있으면 각자 방식으로 못 돌아감.
- 위 요약: 맨 위 한 줄은 남은 공금 합계(+ 내 지갑 합계) · 지출. 펼치면 공금 지갑마다 남은 돈 · 들고 있는 사람, "내 지갑"(내 개인 지갑만), [충전 · 환전] · [현금 인출](카드 + 현금 지갑일 때) · 충전 평균 환율.
- 개인 지갑(`personal`, 주인 = holder): 내 용돈 카드 · 현금. 충전은 주인 돈(누가 얼마 숨김), 그 지갑 지출은 주인이 낸 것으로 정산, 남은 돈은 정산과 무관. 인출은 공금끼리 · 같은 주인 개인 지갑끼리만. 지갑 수정에서 공금 ↔ 개인을 바꿀 수 있음.
- 충전(`kind=charge`): 받은 현지 금액, 빠져나간 원화(선택 → 평균 환율, 설정에서 [평균 환율로 맞추기]), 누가 얼마(기본 모두 같게, [직접]은 합이 받은 금액과 같아야 함 → `shares`). 인출(`withdraw`): 카드 지갑 → 현금 지갑, 수수료를 적으면 카드에서 나간 "ATM 인출 수수료" 지출(모두 몫)도 같이.
- 지출: "어디서 냈나" = 공금 지갑(낸 사람 없음, 수단 = 지갑 종류) 또는 개인 돈(결제자 · 수단). 마지막 선택 기억(`budget:lastSource:<tripId>`). "누구 몫"에 [모두] · [나만(개인)].
- 목록: 지갑 지출은 지갑 이름, 개인 돈은 "개인 카드 · 이름". 날짜순 · 필터 없음이면 충전 · 인출이 그날 끝에 점선 줄(합계 제외, 누르면 수정). 필터 "어디서 냈나" = 지갑 · 개인 현금 · 개인 카드.
- 정산(`settle.js poolBalances`): 차액 = (넣은 충전 + 개인 돈으로 낸 지출) − 쓴 몫 − 들고 있는 공금 잔액 → 합 0 → 송금 목록. 남은 공금은 들고 있는 사람이 넣은 비율대로 돌려주는 것과 같음. 들고 있는 사람이 없는 지갑은 모두가 같이 든 것으로. 지갑이 없으면 예전 `balances` 와 같은 결과(테스트).

### 7-7-17. 사전 결제 (018, 2026-11-19, 3단계)

- `expenses.prepaid`: 항공 · 숙소처럼 여행 전에 낸 돈. 현지 지출 목록 · 합계 · 남은 잔액 · 지갑 잔액에서 빠지고, 정산에는 포함(개인 돈만, 지갑 고르기 숨김). 기본 통화는 내 통화.
- 경비 [사전 결제] 보기: 목록 · 합계, [+ 추가]. 요약에 "사전 결제 · 여행 총비용(사전 결제 + 현지 지출, 내 통화)". 지출 입력 창 맨 위 체크박스로 바꿀 수 있음.
- 이동편 수정 창 [결제 금액 넣기] → 사전 결제(`transport_id`, 사용처 = 편명 + 구간), 있으면 그 기록을 엶. 숙소 카테고리 장소 상세 [숙박비 넣기] → 사전 결제(`place_id`).

### 7-7-14. 가이드 ↔ 장소 연결 (2026-11-19)

- `lib/place-link.js`: 가이드 제목 `[이름](#place:<id>)` 는 `markdown.js` 가 장소 버튼(`.md-place`, `data-action="place"`)으로 바꿈 → 가이드 탭 · 일정 탭에서 누르면 장소 상세. 보기 전용 링크 · 편집 미리보기는 글만.
- AI 명소 · 숙소 카드: 서버가 `### 번호. 이름` 으로 쓰고, 앱이 저장 전에 요청 순서의 장소 id 로 바꿈(`guideTargetIds` · `numberedToLinks`).
- 이미 만든 카드 · 직접 쓴 카드: `##`~`####` 제목을 등록한 장소 이름 · 현지 이름과 비교(공백 · 기호 · 괄호 무시, 같은 이름 우선, 포함 관계는 3자 이상)해서 후보가 하나일 때만 연결.
- 장소 상세: 연결된 가이드가 있으면 [가이드에서 보기] → 가이드 탭으로 가서 그 제목으로 스크롤 · 강조(`sessionStorage guide:focus`, `app:guide-focus`).

### 7-7-18. 할 일 개선 (019, 2026-11-19)

- 보기 규칙은 `lib/todo-view.js`(순수 함수, `tests/todo-view.test.js`): 안 한 것 먼저(같은 상태 안은 sort_order), 분류 칩마다 `완료/전체`, [완료 숨기기](`todos:hideDone`) · [내 담당만](`todos:mine`, 멤버 2명 이상) 이 기기에 기억.
- 분류 4개: 할 것 · 갈 곳 · 살 것 · **챙길 것(pack)**. [🧳 준비물 목록] = 기본 15개(서류 · 돈 · 전자기기 · 생활)를 골라 넣음, 같은 제목(공백 · 기호 무시)은 "이미 있음".
- 카드: 날짜 · 담당 · 연결 장소 칩(장소 칩 = 장소 상세), 긴 메모는 ⌄ 로 펼침, 메모 속 https 링크는 누르면 열림. 수정 창: 메모 여러 줄 · 연결할 장소(공용 고르기 창, 찜 많은 순) · 날짜(여행 날짜) · 담당. 저장은 바뀐 칸만(`todoPatch`).
- 삭제: 확인 창 없이 지우고 알림 [되돌리기](`deleted_at = null`). `toast(msg, kind, { action: { label, onClick } })` 로 알림에 버튼.
- 체크: 갈 곳 + 연결 장소 → 장소도 다녀옴(`visited_at`, 한쪽 방향). 살 것 → 알림 [지출 기록] → 지출 입력 창(사용처 = 연결 장소 이름 또는 항목, 카테고리 쇼핑, 메모 = 항목). `openExpenseEditor` 의 `prefill` 이 일반 지출에도 적용됨.
- 순서: 안 한 항목 왼쪽 손잡이를 끌어 옮김(`movedSortOrder`, 이웃 사이 가운데 값). 화면이 다시 그려지면 끌기는 취소.
- 일정 탭: 그 날 `day_date` 할 일을 "이 날 할 일" 카드로(가이드 아래, 일정 위), 눌러서 체크(`toggleTodo` 공유). 보기 전용 링크에는 없음.
- 찜과 "갈 곳"은 그대로 둘 다 씀(찜 = 사람별 관심 표시, 갈 곳 = 같이 챙길 목록).

### 7-7-13. 사진 붙이기 (017, 2026-11-18)

- **어디에**: 일정 항목 · 가이드 카드 · 할 일. 편집 창 맨 아래 사진 칸(`components/photos.js` `mountPhotoEditor`), 카드에는 작은 썸네일 줄(`photoThumbsHtml`, 누르면 크게 보기). 할 일은 ✎ 버튼으로 수정 창(사진 포함). 새 항목도 저장 전에 붙일 수 있게 편집 창이 id 를 미리 정함(저장 안 하면 7일 뒤 서버 정리가 지움). 보기 전용 링크에는 사진 없음.
- **줄이기** (`lib/image-resize.js`, 기기에서): 사진 긴 변 1280px · 품질 0.75(약 100~200KB), **문서 · 바우처** 2400px · 0.85(A4 약 205dpi, 글자 위주 300~600KB), 썸네일 320px. WebP(못 만들면 JPEG), 1.4MB 넘으면 품질을 낮춰 다시. 사진/문서는 편집 창에서 고름(`photo:kind`).
- **경로**: `trip-images/{trip}/{id}.webp` · `{id}_t.webp`. 한 번 올린 경로는 내용이 안 바뀜.
- **기기 캐시** (`lib/images.js`): Cache Storage `trip-images-v1` 에 경로를 키로 저장 → 한 번 본 사진은 다시 받지 않음(웹 · 앱 둘 다, 서명 URL 은 매번 달라서 안 씀). 올린 사람은 올릴 때 캐시에 넣음. 출발 7일 전 ~ 여행 중에는 썸네일 + 문서 원본을 미리 받아 둠(`prefetchTripImages`, 여행 열 때 · 자동 미리 받기).
- **받기 한도**: 서버에서 실제로 받을 때만 `note_image_download` 로 크기를 더함(주기는 `cycle_day` 기준). `image_settings.egress_limit_mb`(기본 4000MB = 무료 5GB 의 80%) 대비 70% 경고 · 85% 썸네일과 문서만 · 100% 막음. 서버(Storage 객체 RLS `image_read_allowed`)와 앱(`canFetch`)이 같은 기준. 막혀도 기기 캐시에 있는 사진은 보임.
- **저장공간**: `storage_limit_mb`(기본 900MB) 넘으면 올리기 막음(객체 RLS `image_upload_allowed`).
- **보관 기간**: 여행 종료일 + `keep_days`(기본 30일). 편집 창 안내 문구에 삭제일, 처음 [추가] 때 한 번 확인 창, 삭제 7일 전부터 여행 화면 위 띠(`photoNoticeHtml`, [모두 저장] · 닫기는 세션 동안), 지난 뒤에는 휴지통 자리 표시 + 기기 캐시도 비움(`purgeExpiredCache`).
- **기기에 저장**: 크게 보기 [저장] · [모두 저장]. 앱은 `Travel.saveImage`(앱 기능 4, Pictures/여행), 웹은 내려받기. 앱 기능 4 미만이면 "앱을 업데이트해 주세요".
- **정리** (`cleanup-images`, keepalive 3일마다): 끝난 여행(보관 기간 지남 → 행은 `purged_at`) · 지운 여행 · 지운 사진/항목(7일 뒤) · 기록 없는 파일(하루 뒤). 1시간 안에 다시 부르면 건너뜀. 여행 삭제 버튼(설정 · 관리자)은 파일을 먼저 지워 봄.
- **관리자 화면**: 저장공간 · 이번 주기 받기(추정) · 단계 · 7일 안 삭제 예정 · 여행별 사용량 · 한도 설정.

### 7-8. 설정 탭 (more.js) 구성 (2026-11-19 정리)

모양: 묶음 제목 + 묶음 카드(`.set-group`) 안의 한 줄 행(`.set-row`: 아이콘 · 제목 · 설명 · 오른쪽 값/›). 행은 `more.js` 의 `row()` 로 그림. 자주 안 쓰는 기능은 행을 누르면 시트로 열림(`openLiveSheet`: 시트 안에서 값이 바뀌면 `draw()` 로 다시 그림).

0. **여행 카드**(맨 위): 이모지 · 이름 · 여행지 · 기간 · 멤버 수, owner 는 [수정](여행 정보 수정)
1. **함께하기**: 초대 링크(행에서 바로 복사 · 공유, 누르면 시트 — owner 재발급), 보기 전용 링크(켜짐/꺼짐, 시트에서 켜기 · 복사 · 다시 만들기), 멤버 목록(이름 변경, 멤버 메뉴, + 동행자 추가)
2. **장소**: 카테고리(시트: 직접 만든 카테고리 + owner 의 "직접 만들기 허용" — 여행 정보 수정 창에서 옮김) · 장소 가져오기 · 장소 공유 코드(owner) · 위치 검토(늘 보임, 0곳이면 흐림, 한 종류만 있으면 바로 열림) · 구글 정보 일괄 채우기(owner)
3. **이 기기**: 오프라인 지도 [저장](z10–14, 최대 1,500장) · 화면 테마(§3-9) · 지도 설정(아래) · 기준점 가까운 순(토글) / 그 아래 앱 칸(`appSectionHtml`, 홈 ⚙ 와 공유: 버전 · 업데이트 · 화면 켜두기 · 설치 · 화면 정보)
4. **계정**: Google 연결(연결됨 표시) · 다른 기기 연결 코드 · 사용 방법
5. 맨 아래 따로: 여행 삭제(owner) / 이 여행에서 나가기(member)

- **지도 설정** (2026-11-30, `views/map-settings.js` + `lib/map-theme.js`): 밝기(앱 따라가기/어둡게/밝게) · 정보(단순히/자세히) · 지명(기본/한글+현지/한글만). 기기별 저장(`PREF_MAP_THEME`, JSON), 처음 값은 앱 따라가기 · 단순히 · 기본. 앱 따라가기는 화면 테마의 밝은/어두운 구분을 따르고(`resolveTone`), 열려 있는 지도도 바로 바뀜. 시트 안 지도에서 바로 미리 봄: 등록한 장소 핀 + [모인 곳](1km 안에 장소가 가장 많은 곳, 처음) · [기준점 주변] · [전체]. 바꾸는 즉시 저장.
  - 앱 안의 모든 화면 지도는 `createMap` 이 이 설정을 적용(`map.setTheme(settings)`, `map.themeReady`). 모양 JSON 을 직접 받아 `themeStyle()` 로 바꿔 넣음. 결산 지도 이미지(`snapshotMap`, `lib/map-style.js`)는 따로.
  - 지도 모양: 어둡게·단순히 dark / 밝게·단순히 positron / 자세히 liberty. '어둡고 자세한' 모양은 없어서 liberty 의 색을 바꿔 만듦(raster 음영 층은 뺌). 제공처가 층 구성(특히 `casing` 층 이름)을 바꾸면 일부 색이 어색해질 수 있음.
  - 지명: `name:ko` 가 있는 곳만 한글, 없으면 원래 표기. 길을 따라 쓰는 글자는 줄을 바꾸지 않음.
- "출발 전 체크리스트"는 뺌(사용 방법의 오프라인 항목 · 할 일의 준비물 목록과 겹침).

하단 탭: 장소 · 일정 · 가이드 · 경비 · **할 일** · **설정(톱니바퀴)**

### 7-9. 오프라인 · PWA

- Service Worker가 빌드 파일을 미리 캐시하고, 지도 타일은 런타임에 캐시합니다.
- 새 버전이 나오면 "새 버전이 있어요 · 새로고침" 배너를 띄웁니다(강제로 바꾸지 않음, 옵션 A).
- 로그인 토큰을 갱신할 수 없는 오프라인 상태에서는 마지막으로 확인된 사용자로 동작합니다.

### 7-9-1. 오프라인 개선 (2026-11-14)

증상: 관리자 화면을 띄워 둔 채 비행기 모드 → "Google 로그인" 화면. 앱을 다시 켜면 되지만 느림.

- **원인**: 토큰(1시간)이 만료된 채 오프라인이면 supabase-js 가 갱신을 약 25초(0.2·0.4·…·12.8초) 재시도하고, 그동안 `getSession()`이 끝나지 않음. 끝나면 세션은 저장소에 남지만 `null`을 돌려줌 → 관리자 화면·계정 칩이 "로그인 안 함"으로 판단.
- **로그인 확인**: `getUser()` 는 오프라인이면 서버를 묻지 않고 기기에 저장된 로그인 정보로 즉시 답함. 온라인이면 최대 3초만 기다림. 확인 못 해도 기기에 갱신용 토큰이 남아 있으면 그 사용자(`{ offline: true }`)로 동작.
- **새 익명 계정 금지**: 기기에 로그인 정보가 남아 있으면 `ensureUser()` 가 절대 `signInAnonymously()` 를 부르지 않음 (약한 신호에서 이 기기의 참여 기록을 잃는 것 방지). 오프라인 + 정보 없음 → `OFFLINE` 오류.
- **토큰 자동 갱신**(`setupAuthConnection`): 오프라인이면 멈춤(배터리), 다시 연결되면 supabase-js 의 "60초 실패 기억"(`lastRefreshFailure`)을 지우고 바로 갱신. 처음 오프라인/온라인 이벤트 이후에는 라이브러리의 화면 전환 처리 대신 앱이 관리.
- **홈**
  - 기기에 저장된 목록(`trips-list:v1:<userId>`, owner·인원 포함)을 먼저 그리고, 온라인이면 받아서 칸(slot)만 바꿈. 입력 창(시트)은 건드리지 않음.
  - `my_trips` 는 로그인 확인이 된 경우에만 호출 (확인 전 anon 으로 부르면 빈 목록이 와서 저장된 목록을 지움).
  - 오프라인 띠 "오프라인 · 3시간 전 받은 내용이에요", 서버에 못 닿으면 "서버에 연결하지 못했어요 [다시 시도]" + 20초마다 조용히 재시도.
  - 최신 목록이 아닐 때 카드에 "저장됨 · n시간 전" / "이 기기에 아직 저장되지 않았어요". 오프라인에서 저장 안 된 여행은 흐리게 + 누르면 안내.
  - 오프라인 · 확인 전에는 "다른 기기에서 쓰던 여행" 로그인 안내 숨김.
  - 연결 변화는 1.5초 유지된 것만 반영(깜빡임 방지). 다시 연결되면 목록 · 계정 자동 갱신. 앱으로 돌아왔을 때 목록이 5분 넘었으면 갱신.
  - 예전 기기(목록 저장 전)는 여행 캐시에서 목록을 만들되 다른 사용자 캐시는 제외.
- **계정 칩**: 확인 못 한 사용자면 "이메일 · 오프라인"(또는 "연결 확인 중"), 누르면 안내만. Google 로그인은 오프라인에서 막음.
- **관리자 화면**: 오프라인 · 확인 전이면 로그인 요구 대신 "인터넷에 연결된 상태에서만 쓸 수 있어요 [다시 시도]".
- **여행 화면**: 캐시가 없고 오프라인이면 "이 기기에 아직 저장되지 않았어요" (예전: "볼 수 없습니다").
- **자동 미리 받기 · 최신화**(`prefetch.js`, 앱이 열려 있는 동안)
  - 언제: 앱 시작 4초 후 · 다시 연결 · 앱으로 돌아옴(5분 간격) · 홈 목록을 새로 받았을 때.
  - 대상(`pickPrefetch`): 보낼 변경이 남은 여행(항상) → 진행 중 → 출발 7일 전 이내(저장된 적 없어도) → 이 기기에 저장된 그 외 여행(끝난 지 30일 이내). 마지막으로 받은 지 30분 넘은 것만, 한 번에 8개.
  - 하나씩 차례로. 보낼 변경을 먼저 보내고 실패하면 받지 않음. 지금 열려 있는 여행은 건너뛰고, 받는 중에 그 여행을 열면 끝날 때까지 기다림(`whenIdle`, 보낼 변경 목록을 두 곳에서 고치지 않게).
  - 앱이 완전히 닫혀 있을 때는 받지 않음 (브라우저 백그라운드 동기화는 신뢰하기 어려움).
- 로그아웃 시 `trips-list:v1:*`, `trip-sync-index:v1`, `ai-plan-undo:v1:*` 도 지움.

### 7-9-2. 안드로이드 앱 (APK, 2026-11-14)

자세한 설치·빌드·구조는 **`docs/APP_GUIDE.md`**. 서재 앱(Maruid/seojae)과 같은 Capacitor 방식.

- 앱 이름 "여행", ID `io.github.maruid.travel`, 로그인 복귀 `io.github.maruid.travel://login`(Supabase Redirect URLs 에 추가), 받는 주소 `…/Travel_project/releases/latest/download/travel.apk`.
- 웹은 그대로, 앱일 때만(`isApp()`) 달라짐: 크롬 탭 로그인·계정 연결, 화면 묶음 자동 업데이트(Pages `app/version.json`), 앱 업데이트 안내, 안드로이드 공유 창, 지도 저장(`map-cache.js`), 설치 안내 띠 숨김, 처음 실행 안내(앱은 "새 기기" → Google 로그인 / 기기 코드 / 초대 링크 붙여넣기), 홈 [초대 링크로 참여].
- 앱 안 주소는 `https://localhost/` 이므로 **남에게 보내는 링크는 `APP_URL` = 웹 주소**(앱 빌드에서만).
- 여백은 CSS 변수 `--sat`/`--sab` (앱: Capacitor 의 `--safe-area-inset-*`, 웹: `env()`). 새 화면도 `env(safe-area-inset-*)` 대신 이 변수를 씀.
- 앱 업데이트 안내(`src/lib/app-update.js` `appUpdateState`): `version.json` 의 `min_native_api` · `latest_native_api`(배포 때 최신 APK 릴리스 태그의 `NATIVE_API` 에서 읽음. APK 빌드가 끝나면 `workflow_run` 으로 웹을 다시 배포) ↔ 깔린 앱 기능 버전 → required(띠 매번) / available(띠 버전마다 한 번 + 설정) / latest. 설정 → 앱에 "앱 1.0.1 · 기능 1"(App.getInfo) 표시. 기기 키 `app:updateInfo`, `app:updateNoticed`.
- 앱 기능 버전: `TravelPlugin.NATIVE_API`(지금 **6**: info · keepAwake · getShared(공유 받기) · saveImage · saveFile · 화면 크기(`lib/ui-scale.js`, 옛 앱은 안내만)) ↔ `app-version.json` `min_native_api`(1). 웹은 `nativeApiLevel()` 로 확인해 없는 기능은 숨김. 꼭 필요한 새 기능만 min 을 올리고 새 APK 먼저.
- **2단계 (2026-11-14)**: 웹(안드로이드 크롬) 초대 · 보기 전용 화면에 [앱에서 열기](Chrome intent, 앱 없으면 그 화면에 남음) → 앱 딥링크 `io.github.maruid.travel://join/…` · `view/…`. 설정 → 앱 → 화면 켜두기(`app:keepAwake`). 앱 지도 저장 5,000장 · 주변 약 3km(`planTiles` 옵션, 웹은 1,500장 · 2km).
- **뒤로가기**: `@capacitor/app` 은 웹 기록이 없으면 뒤로가기를 무시함(앱이 꺼지지 않음) → `backButton` 을 받아 `back-nav.js` `appBack` 이 처리: 열린 창 → 다른 화면 → 홈 2초 안 두 번이면 `App.exitApp()`.
- **시트 닫고 이동 주의**: `closeSheet()` 뒤에 `navigate()` 하면 시트 기록을 지우는 `history.back()` 이 이동을 되돌림 → 시트에서 다른 화면으로 갈 때는 `navigate()` 만 부름(이동하면서 시트가 닫힘). 기기 추가 코드 입력·로그아웃에 있던 같은 문제도 고침.

### 7-10. 관리자 · 자동 정리 (007)

- keepalive가 3일마다 `ping()`을 부르고, 그 안에서 `cleanup_expired()`를 실행합니다. 이 함수는 외부에서 직접 호출할 수 없습니다.

| 기록 | 삭제 시점 |
|---|---|
| 기기 연결 코드 | 만료 1일 후 |
| 장소 공유 코드 | 만료되거나 끈 지 7일 후 |
| AI 사용량 | 90일 지난 날짜 |
| 구글 사용량 | 12개월 지난 달 |
| 여행 생성 코드 | 만료·소진·폐기 후 90일 (`ended_at`은 트리거가 기록) |

- 관리자 화면의 생성 코드 목록은 "사용 가능"과 "지난 코드"(접힘, "○일 뒤 자동 삭제")로 나뉩니다.
  - 지난 코드는 하나씩 또는 한 번에 완전 삭제(`admin_delete_codes`)할 수 있습니다. 사용 가능한 코드는 먼저 폐기해야 삭제됩니다(`CODE_IN_USE`).
- 생성 코드를 삭제해도 여행은 남고, 여행의 `creation_code_id`만 null이 됩니다.

### 7-10-1. 관리자 화면 · 관리자 보기 (2026-11-19)

- **관리자 화면** (`views/admin.js`): 맨 위 요약(여행 수 · 7일 활성 · DB 용량 막대) + 탭 4개(마지막 탭은 `sessionStorage admin:tab`).
  - [여행]: 검색(이름 · 여행지 · owner · 코드), 정렬(최근 활동 · 만든 날 · 여행 날짜), 상태 표시(D-n · 여행 중 · 지남, 이 기기 날짜 기준). 행을 누르면 관리자 보기, ⋯ = 열기 · id 복사 · 삭제.
  - [생성 코드] 발급 · 사용 가능 · 지난 코드 / [AI 권한] (요청 건수 배지) / [사용량] 통계 전체 · 구글 조회 한도 · 사진.
- **관리자 보기** `#/admin/trip/:id/:tab?` (`trip.js` 의 `params.admin`): 멤버가 아닌 여행도 읽기 전용으로 엶. DB 변경 없음 — 표 조회 정책에 이미 `or is_admin()` 이 있음(`trip_invites` · `trip_view_links` 는 없어서 빈 값).
  - `TripStore({ readOnly: true })`: 이 기기 캐시 · 보낼 목록 · `markSynced`(trip-sync-index) 를 쓰지 않음 → 홈 내 여행 목록 · 자동 미리 받기에 안 남음. `insert/update/remove/updateBudget/toggleLike` 는 바꾸지 않고 `app:readonly` 알림 → "관리자 보기에서는 고칠 수 없어요" (편집 버튼은 그대로 보임).
  - `touch_trip` · 사진 상태 · 사진 미리 받기 · 삭제 임박 띠 안 함. 머리줄에 [관리자 보기] 표시, [←] 는 관리자 화면으로(`sessionStorage nav:fromAdmin`).
  - 설정 탭 자리는 [관리](`tabs/admin-info.js`): 여행 정보 · 데이터 개수 · 멤버별 최근 활동 · 여행 삭제(관리자, 이름 확인).

---

## 8. Edge Functions

| 이름 | 역할 | Secrets |
|---|---|---|
| resolve-maps-link | 짧은 링크의 리다이렉트를 따라가서 `{finalUrl, chain}` 반환. 구글 호스트만 허용 | — |
| enrich-place | AI 정보 채우기(2단계) | GEMINI_API_KEY, (GEMINI_MODEL) |
| place-details | 구글 Places 조회 + 한도 차감·환불 | GOOGLE_PLACES_API_KEY |
| recommend-places | 키워드 → 장소 후보 추천 (스트리밍) | GEMINI_API_KEY, (GEMINI_MODEL) |
| plan-itinerary | AI 일정 짜기: 장소 번호로 하루 순서 (스트리밍, 검색 없음, 생각 LOW). 날짜별 이동편 시간대(from · until · move) 반영 | GEMINI_API_KEY, (GEMINI_MODEL) |
| cleanup-images | 사진 정리 (keepalive 가 3일마다 호출). 지울 목록은 DB(`image_gc_candidates`)가 정하고 서비스 키로 Storage 삭제 → `image_gc_done` | — (자동으로 들어 있는 SUPABASE_SERVICE_ROLE_KEY) |
| guide-cards | AI 가이드 카드 4종 (스트리밍). 날씨는 Open-Meteo(키 없음) + 글쓰기, 나머지는 구글 검색. `begin_ai_guide` | GEMINI_API_KEY, (GEMINI_MODEL) |

- `enrich-place`, `recommend-places`, `plan-itinerary`, `guide-cards`는 **스트리밍(NDJSON)** 으로 응답합니다: `{"t":"stage",...}` 여러 줄 → `{"t":"result",...}` 또는 `{"t":"error","error":"코드"}`. 클라이언트는 `src/lib/ai-stream.js`의 `streamFunction()`으로 받습니다(`supabase.functions.invoke`는 스트림을 못 받음).
- AI 함수는 `begin_ai_call`(가이드는 `begin_ai_guide`) → `finish_ai_call`로 호출마다 토큰 수와 걸린 시간을 기록합니다.
- 대시보드에서 붙여넣어 배포하므로 각 함수는 **파일 하나로 완결**됩니다(공용 모듈 없이 helper를 복사해 둠). 한쪽 helper를 고치면 다른 쪽도 같이 고칩니다.

- 모든 함수가 **Verify JWT OFF**입니다(`supabase/config.toml`). 함수 안에서 사용자 세션과 멤버 여부를 직접 검증합니다.
- 대시보드에서 만들 때 **이름을 정확히** 지정합니다(자동 이름 `swift-function`으로 만들어져 404가 난 적이 있음).

---

## 9. 배포 · 환경 설정 체크리스트

- GitHub Variables: `SUPABASE_URL`, `SUPABASE_KEY`(publishable). deploy.yml이 `VITE_BASE=/<repo>/`로 빌드합니다.
- Pages Source: GitHub Actions. Actions가 돌지 않으면 workflow_dispatch로 수동 실행합니다.
- Supabase Auth: Anonymous ON, Google ON, Manual linking ON. Site URL과 Redirect URL은 Pages 주소와 `localhost:5173`입니다.
- Google Cloud: OAuth 클라이언트, Places API (New) 사용 설정 + 키 제한, 분당 쿼터 30.
- AI Studio: 결제 설정(그라운딩에 필요).
- 마이그레이션을 추가하면 **SQL을 먼저 실행하고 나서 프론트를 push**합니다. 새 컬럼을 쓰는 코드가 먼저 올라가면 저장이 실패합니다.

---

## 10. 기기별 설정 키 (localStorage)

| 키 | 의미 |
|---|---|
| `places:mapCollapsed` | 지도 접기 |
| `places:anchorNearSort` | 기준점 가까운 순 정렬 |
| `places:sort` | 장소 정렬 `"key:dir"` |
| `places:mapSize` | 지도 기본 높이 % (18~80, 예전 값 `s`·`m`·`l`) |
| `places:listMode` | 장소 목록 `compact`(간단히) · 그 밖은 자세히 |
| `places:hideVisited` | 안 간 곳만 보기 (예전 값, 필터와 같이 저장) |
| `places:filter` | 필터 창 `{cats, hideVisited, liked}` JSON |
| `schedule:routeOpen` | 일정 탭 동선 지도 펼침 |
| `schedule:routeHotel` | 동선에 숙소 출발·복귀 포함 (값이 없으면 그날 숙소를 정했을 때 켬) |
| `install:dismissedAt` | 설치 안내 띠 닫은 시각 (30일) |
| `nav:fromHome` (sessionStorage) | 여행을 홈에서 열었는지 ([←] 동작) |
| `share:pending` (sessionStorage) | 앱 [공유]로 받은 구글 지도 링크 `{tripId, url, at}` (장소 탭이 열릴 때 한 번 꺼냄, 10분) |
| `ai-plan-undo:v1:<tripId>` | AI 일정 되돌리기 기록 (24시간) |
| `app:welcomedAt` | 안드로이드 앱 처음 실행 안내를 닫은 시각 |
| `app:keepAwake` | 안드로이드 앱 화면 켜두기 (`'1'`/`'0'`) |
| `app:updateInfo` | 마지막으로 받은 앱 업데이트 정보 `{min, latest, apk, at}` (설정 표시용) |
| `todos:hideDone` | 할 일 완료 숨기기 |
| `todos:mine` | 할 일 내 담당만 |
| `photo:kind` | 사진 칸에서 마지막으로 고른 종류 (`photo`/`doc`) |
| `photo:notice-seen` | 처음 사진 추가 때 보관 기간 안내를 본 적 있음 |
| `img-status:v1:<tripId>` | 사진 단계 · 보관 일수 · 삭제일 (`image_status`, 10분) |
| `photo:notice:<tripId>:<삭제일>` (sessionStorage) | 삭제 임박 띠 닫음 |
| `app:updateNoticed` | "새 앱 버전이 있어요" 띠를 이미 보여준 최신 기능 버전 |
| 여행별 cache / outbox 키 | store.js (`cacheKey`, `outboxKey`) |
| 마지막 사용자 | auth.js (`LAST_USER_KEY`) |
| `trips-list:v1:<userId>` | 홈 여행 목록 `{at, trips}` (my_trips 결과 그대로, 사용자별) |
| `trip-sync-index:v1` | 여행별 마지막으로 받은 시각 `{tripId: {at, uid}}` |

모든 localStorage 접근은 try/catch로 감쌉니다. 실패해도 기본값으로 동작해야 합니다.

---

## 11. 결정 기록 (왜 이렇게 했나)

| 결정 | 이유 |
|---|---|
| Supabase + GitHub Pages | 무료, 정적 호스팅에서 브라우저가 DB에 직접 접근, RLS로 보안 |
| Supabase 리전 서울 | 처음 만든 아일랜드 리전은 한국에서 요청마다 약 0.25~0.3초 왕복 지연 → 2026-11-02 새 프로젝트로 이전 |
| 링크 참여 + 익명 로그인 | 동행자가 가입 없이 바로 참여. 여러 기기는 Google 연결 또는 코드 |
| OpenFreeMap | 키 없음, 무료, 벡터 스타일(어두운 것 · 밝은 것 · 자세한 것) |
| Places 옵션 B (값을 칸에 저장) | 개인용이라 편집 가능성이 우선. 매번 조회하지 않아 비용 절약 |
| 월 한도 900 (하루 한도 아님) | 구글 무료량이 월 단위. 일괄 작업을 하루에 몰아서 할 수 있게 |
| AI 2단계 (조사 → 추출) | 단일 호출에서 JSON 강제 + 검색을 같이 하면 검색을 건너뜀 |
| 300m 기준 위치 검토 + auto 기록 | 같은 체인 다른 지점(도톤보리 등)을 잘못 고르는 사례 대비 |
| 전체 보기 50km | 간사이 당일치기 권역. 잘못 찍힌 핀(예: 후쿠시마구 → 후쿠시마현) 때문에 지도가 일본 전체로 커지는 것 방지 |
| 정렬 끄기 없음 (항상 하나 켜짐) | 세 번째 누름에 꺼지는 토글은 헷갈림 |
| 공유는 코드 방식, 공개 DB는 안 함 | §7-6 |
| 환율 자동 갱신 없음 | 단일 환율이라 과거 지출 환산액이 같이 바뀜 |
| 생성 코드 90일 자동 삭제 + 수동 삭제 | 관리자 목록 정리. 여행에는 영향 없음 |
| AI 추천: AI 후보 + 추가할 때 구글 확인 | AI만 쓰면 없는 가게를 말할 위험, 구글만 쓰면 추천 이유가 없고 월 한도를 많이 씀 |
| AI 추천 권한은 사람 단위 + Google 로그인 | 토큰 비용 관리. 익명 계정은 기기마다 달라 권한이 따라가지 않음 |
| 카테고리 칩 줄 → 필터 창 | 카테고리가 많아지면 가로 스크롤이 길어짐. 여러 개 선택·검색·찜을 한곳에 |
| 이름 검색 결과는 시트 안 목록 | 리스트를 거르는 대신 "찾아서 바로 가기". 필터에 숨겨진 곳도 찾을 수 있게 |
| 동선 시간은 직선 × 1.3 어림 | 경로 API는 비용·키가 필요. 일정 짜기에는 대략이면 충분, 실제 길은 [길찾기]로 |
| 가이드 미리보기는 전환 방식 | 입력할 때마다 마크다운을 그리면 폰에서 무거움 |
| 찜 id 를 (장소, 멤버)로 계산 | 여러 기기·오프라인에서 눌러도 중복 행이 생기지 않음. 끄기는 행 삭제 대신 liked=false (오프라인 기기가 바뀐 사실을 받도록) |
| 보기 전용은 함수 1개(view_trip)로 | anon 에게 테이블을 열지 않고 보낼 칸을 서버가 고름. 링크를 끄면 바로 막힘 |
| 앱 안 키패드 + 더하는 지폐 칩 | 크롬 자동완성 줄은 웹에서 끌 수 없음. 손에 든 돈을 그대로 눌러 세기 |
| 통화별 기준 단위 표 | 환율 숫자로 추측하면 "10바트"처럼 현지 감각과 어긋남 |
| APK 대신 PWA 설치 + 웹 수정 (2026-11-06) → **안드로이드 APK 추가 (2026-11-14)** | 처음엔 구글 로그인 딥링크·배포 부담으로 미룸. 서재 앱에서 Capacitor + 크롬 탭 로그인 + 화면 묶음 자동 업데이트가 검증돼 같은 방식으로 추가. 웹·PWA·아이폰은 그대로 |
| 초대 링크 앱 열기는 [앱에서 열기] 버튼(intent) | 링크를 누르면 바로 앱이 열리는 App Links 는 maruid.github.io 맨 위 사이트에 확인 파일이 필요. 버튼 방식은 저장소 추가 없이 되고 앱이 없으면 웹에 남음 |
| 알림(토스트)은 화면 폭에 맞춘 둥근 사각형 | 예전 알약 모양은 화면 절반 폭까지만 넓어져 문구 68개 중 29개가 2~3줄로 찌그러짐 |
| 앱 지도 저장은 tcache:// 프로토콜 | 앱에는 서비스 워커가 없음. MapLibre 요청을 Cache API 로 돌리면 웹 SW 와 같은 규칙으로 오프라인 지도 |
| 글꼴 내장 (한글 11,172자 가변 글꼴 1.1MB) | 오프라인 첫 화면부터 같은 글꼴, Google Fonts 의존 제거. 2,350자(0.37MB)는 "똠양꿍"의 똠 같은 글자가 다른 글꼴로 섞여 보여서 전체 한글로 |
| AI 일정은 장소 번호로만 + 앱이 다시 검증 | 없는 가게를 만들지 못하게, 영업시간·중복은 앱이 확실히 확인 |
| AI 일정 한도는 추천과 합산 + 여행당 3번 | 한 번에 여러 날을 짜서 토큰이 큼(5천~1만 2천). 여행 단위로 몇 번이면 충분 |
| 지우고 새로 짜기는 soft delete + 되돌리기 띠 | 실수해도 복구. 다른 멤버 수정은 덮지 않음 |
| 찜 많은 순 정렬은 아직 없음 | 정렬 칩 줄 폭(모바일 390px)이 꽉 참. 필터 [찜한 곳] 으로 대신. 3차 자동 일정에서 찜 수를 씀 |
| 로그인 확인 3초 제한 + 기기 저장 세션 신뢰 | supabase-js 가 오프라인에서 25초간 갱신 재시도 → 화면 멈춤. 저장된 갱신 토큰이 있으면 같은 사용자이므로 읽기·변경 쌓기는 안전 |
| 확인 전에는 보내지 않고, 토큰 · 확인 불가 권한 오류는 버리지 않음 | 재연결 직후 anon 으로 나간 요청이 RLS 에 막혀 변경이 사라지던 문제 |
| 저장된 로그인 정보가 있으면 새 익명 계정 금지 | 약한 신호에서 확인 실패 → 익명 가입 성공 시 이 기기의 참여 기록을 잃음 |
| 자동 미리 받기는 출발 7일 전부터, 앱이 열려 있을 때만 | 데이터 사용량과 효과의 균형. 백그라운드 동기화는 크롬 설치 앱에서만 가끔 돌아 신뢰 불가 |
| AI 가이드 날씨는 실제 기록 + AI 는 옷차림만 | AI 가 기온을 지어내지 않게. 숫자 표는 서버가 직접 만들고 AI 에는 "숫자를 다시 쓰지 말라" |
| AI 가이드는 카드마다 여행당 3번 · 같은 종류는 덮어쓰기 | 여행 정보가 바뀌면 다시 만들 수 있게, 카드가 쌓이지 않게 |
| AI 정보 채우기 검수는 종류 비교만 (미리보기 없음) | 역을 식당으로 답하는 식의 큰 실수만 막고, 한 번 더 누르는 단계는 늘리지 않음 |
| 이동편은 별도 표 (일정 항목 아님) | 출발 · 도착 두 날짜 · 터미널 등 칸이 다르고 AI 일정 · 가이드가 구조화된 값으로 써야 함 |
| 고르기 창 → 다른 화면 이동은 popstate 뒤 | 고르기 창을 닫는 history.back 이 먼저 한 이동을 되돌림 (시트와 같은 문제) |
| AI 진행 표시는 스트리밍 | 요청을 둘로 나누면 한도 없이 정리 단계만 부를 틈이 생김, 시간으로 흉내 내면 실제와 안 맞음 |

---

## 12. 검증 방법

- `npm test`: 순수 함수 테스트. 새 순수 로직은 `src/lib/*`에 두고 `tests/*.test.js`를 추가합니다.
- 오프라인 E2E(2026-11-14 방식): `.env.local`(`VITE_SUPABASE_URL=http://mock.local`, `VITE_SUPABASE_KEY=x`) + `npx vite --port 5179` + Playwright.
  - `addInitScript` 로 `Navigator.prototype.onLine` 을 덮어 오프라인 시작을 흉내 내고, `context.route` 로 mock.local 응답(토큰 갱신 · my_trips · 표 조회 · 쓰기)을 만듦. 저장소 키는 `sb-mock-auth-token`.
  - 확인 항목: 오프라인 시작 속도, 계정 칩 · 띠 · 잠긴 카드, 관리자 안내, 재연결 후 outbox 전송(anon 쓰기 0건), 미리 받기 대상, 약한 신호에서 signup 0회, 처음 방문 익명 로그인.
  - 끝나면 하네스 파일과 `.env.local` 삭제.
- `npm run build:app` (`VITE_APP=1 VITE_BASE=/`): 안드로이드 앱용 화면(`dist-app`)이 서비스 워커 없이 만들어지는지.
- 화면 줄바꿈 점검(2026-11-14 방식): 폭 384 · 360 · 320 에서 모든 탭 + 시트를 열고, 버튼 · 칩의 글자 줄 수(텍스트 노드의 줄 위치, 아이콘 제외)와 넘침을 셈. 알림 문구는 소스의 `toast('…')` 를 모아 실제 알림 칸에 넣어 줄 수 확인. 새 버튼 · 칩은 `whitespace-nowrap` + 넘치면 가로 스크롤, 좁은 칸의 선택 상자는 짧은 이름(`currencyShort`).
- 앱 쪽 동작까지 흉내(2026-11-14): Playwright `addInitScript` 로 ① `window.androidBridge.postMessage` 가 받은 호출에 `window.Capacitor.fromNative({callbackId, pluginId, methodName, success, data})` 로 답하는 가짜 ② `node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js` ③ `window.Capacitor.PluginHeaders`(플러그인 · 메서드 목록) 를 넣으면 `Travel.info`, `App.getInfo` 등이 실제처럼 응답 → 업데이트 안내 · 화면 켜두기 표시 확인.
- 앱 모드 브라우저 확인: `dist-app` 을 `vite preview --outDir dist-app` 으로 띄우고 Playwright `addInitScript` 로 `window.androidBridge = { postMessage(){} }` 를 넣으면 `isApp()` 이 true (플러그인 호출은 응답이 없으므로 화면 동작만 확인). APK 자체는 GitHub Actions 에서 빌드(작업 환경에서 안드로이드 SDK 를 받을 수 없음).
- `npx vite build`: 청크 크기를 확인합니다. places 청크는 MapLibre 때문에 약 1.2MB이고, more/place-import 청크는 작게 유지되어야 합니다.
- SQL 검증(작업 환경에 Postgres 16이 있을 때):
  1. Supabase 흉내 객체 만들기: `anon` / `authenticated` 역할, `auth` 스키마(`auth.users`, `auth.uid()`는 `request.jwt.claim.sub`에서 읽기), `extensions` 스키마의 pgcrypto, `supabase_realtime` publication
  2. `schema.sql` → `migration_002` ~ `021` 순서로 적용 (`auth`, `extensions` 스키마에 anon · authenticated usage 권한, DB `search_path = public, extensions`. 파일은 postgres 사용자가 읽을 수 있는 곳(/tmp)에 복사)
  3. `set request.jwt.claim.sub = '<uuid>'`로 사용자를 바꿔 가며 RPC를 호출해 확인

---

## 13. 남은 일 · 알려진 이슈

- **성능 개선 완료(2026-11-02)**: 서울 리전 이전, 지도 지연 로딩, 아이콘·글꼴·CSS 경량화, pull 1회 왕복, 묶음 전송, 캐시 저장 모으기, 상태 알림 분리, 카드 흐림 제거.
  남은 후보: 지도를 이미지 타일로 바꾸기(350KB → 40KB, 단 OpenFreeMap과 오프라인 저장 방식 변경 필요), 아이콘 80개만 SVG로 묶기(solid 글꼴 119KB 제거).
- (참고: 처음 분석 당시 의심 순서)
  1. `glass-card`의 `backdrop-filter: blur`가 카드마다 있어서 모바일 스크롤이 무거움 (가장 유력, 수정 간단)
  2. store 변경마다 탭 전체 재렌더 + 지도 핀 전부 다시 만들기 (sync 시작·끝, realtime마다)
  3. 변경마다 `saveCache()`가 전체 데이터를 localStorage에 동기 저장
  4. MapLibre(약 1.2MB)와 WebGL 렌더링, 장소 탭 첫 진입
  5. 글꼴: Noto Sans KR 6굵기 + 2종
  - 사용자에게 증상 확인을 요청한 상태: 스크롤 버벅임 / 누를 때 멈칫 / 첫 진입 느림
- 다른 탭(일정, 할 일 등)의 이모지 뱃지도 장소 카드처럼 높이 고정이 필요한지 확인
- 지출을 쓸 때마다 환율을 기록하는 방식(지출별 환율)은 필요해지면 검토

---

## 14. 다음 단계 (합의된 로드맵)

- **2차 A (완료, 2026-11-06)**: 마커 정리 · 필터 창 + 이름 검색 · 하루 동선 지도 · 가이드 서식 버튼/미리보기 전환. DB 변경 없음. §7-7-4
- **2차 B (완료, 2026-11-06)**: §7-7-5. migration_011 적용 필요
- (참고: 합의 내용) 찜(likes 테이블, 카드에 ❤️ 수, 누르면 누가 찜했는지, 각자 자기 것만 켜고 끔, 필터 창 [찜한 곳] 켜기) · 정산 송금 목록(최소 송금, 현지 통화 + 원화 어림, 자리표시 멤버 포함) · 읽기 전용 공유 링크(`#/view/…`, 일정·장소(목록+지도)·가이드만, 경비·할 일·멤버 숨김, owner가 만들고 끄기, 여행당 1개, 로그인 없음, 열 때 최신). migration 011 필요
- **오프라인 개선 (완료, 2026-11-14)**: §7-9-1. DB 변경 없음
- **안드로이드 앱 1단계 (완료, 2026-11-14)**: §7-9-2, `docs/APP_GUIDE.md`. DB 변경 없음. 서명 키 · Secrets · Supabase Redirect URL 필요
- **안드로이드 앱 2단계 (완료, 2026-11-14)**: 뒤로가기 종료 수정, 두 줄 깨짐 점검·수정, [앱에서 열기], 화면 켜두기, 앱 지도 저장 확대. 새 APK 필요(딥링크 · keepAwake)
- **3차 (완료, 2026-11-06)**: AI 일정 짜기 §7-7-6. migration_012 + plan-itinerary 함수 배포 필요
- (참고: 처음 합의 메모) **3차: 일정 자동 짜기**(AI, 검색 없음)
  - 입력: 후보 장소(이름·카테고리·지역 묶음·숙소에서 도보 분·영업시간 요약·찜 수), 날짜·숙소·이미 있는 일정(고정), 자유 문구 200자("화요일은 USJ"), 시작·끝 시간, 페이스, 식사 자리, 후보 범위(찜 우선 / 카테고리 / 안 간 곳만)
  - 찜 반영: 필수 / 우선(기본) / 반영 안 함. 앱이 결과를 검사해 빠진 찜·영업시간 문제를 표시하고, 요청 전에 "너무 많음"을 미리 경고
  - 장소는 번호로만 고르게 함(없는 장소 방지). 미리보기(날짜 탭 + 동선 지도) → [적용]
  - 토큰 예상 1회 약 5천~1만 2천(생각 기능 끄면 아래쪽). 권한은 AI 추천과 같은 허용 방식(한도 방식은 만들 때 결정)
