# 여행 안드로이드 앱 (APK) 안내

> 스토어 없이 GitHub Releases 에서 받아 설치하는 안드로이드 전용 앱입니다.
> 웹 화면을 앱 안에 넣은 구조(Capacitor)라 화면·기능은 웹과 같고, 앱에서만 되는 것만 더해집니다.
> 웹(크롬·PWA·아이폰)은 그대로 동작합니다 — 앱 기능은 모두 "앱 안일 때만" 켜집니다.
> 구조와 코드는 서재 앱(Maruid/seojae)의 방식을 그대로 따릅니다.

## 1. 앱에서 달라지는 것 (앱 기능 버전 1 · 2 · 3 · 4 · 5)
| 기능 | 내용 |
|---|---|
| 앱 저장 공간 | 여행 데이터·보낼 변경·지도가 크롬과 따로, 앱 안에 저장 (앱 삭제·데이터 지우기 때만 지워짐) |
| 로그인 | 구글은 앱 안 로그인을 막으므로 **크롬 탭**으로 열고 `io.github.maruid.travel://login` 으로 앱에 돌아옴. 계정 연결(익명 → Google)도 같은 방식 |
| 처음 실행 안내 | 앱은 "새 기기"로 보이므로 홈 위에 안내: Google 로그인 / 기기 추가 코드 / 초대 링크 붙여넣기. [✕]로 닫으면 다시 안 나옴 |
| 초대 링크로 참여 | 링크를 누르면 크롬이 열리므로, 홈의 [초대 링크로 참여]에 붙여넣기(메시지와 섞여 있어도 됨). 보기 전용 링크도 됨 |
| 앱에서 열기 (2단계 APK부터) | 안드로이드 크롬에서 초대 · 보기 전용 링크를 열면 위에 [앱에서 열기]. 누르면 `io.github.maruid.travel://join/…`(view/…)로 앱이 열림. 앱이 없으면(또는 옛 앱이면) 크롬 화면에 그대로 남음 |
| 구글 지도 [공유]로 장소 추가 (앱 기능 버전 3) | 구글 지도 앱에서 장소 → [공유] → **여행**. 진행 중 · 다가오는 여행이 하나면 바로, 여럿이면 고르기 창 → 그 여행 장소 탭의 [새 장소 추가]에 링크가 들어가고 자동으로 가져오기. 구글 지도 링크가 아니면 안내만. 앱이 꺼져 있다 열려도, 떠 있을 때 받아도 됨 |
| 화면 세로 고정 (3번 APK부터) | 휴대폰을 돌려도 화면이 세로로 유지 (`android:screenOrientation="portrait"`) |
| 사진 저장 (앱 기능 버전 4) | 사진 크게 보기 [저장] · 삭제 임박 띠 [모두 저장] → 기기 앨범 **Pictures/여행** (안드로이드 10 이상은 권한 없이, 그 아래는 앱 전용 사진 폴더). 옛 앱은 "앱을 업데이트해 주세요" 안내 |
| CSV 저장 (앱 기능 버전 5) | 경비 → 정산 · 결산 → 여행 결산 → [내보내기] → 지출 내역 CSV → **다운로드/여행** (안드로이드 10 이상, 그 아래는 앱 전용 다운로드 폴더). 옛 앱은 [새 앱 받기] 안내. 결산 · 지도 이미지는 기능 4의 사진 저장을 씀 → **Pictures/여행** |
| 화면 켜두기 (앱 기능 버전 2) | 설정 탭 → 앱 → [화면 켜두기] (이 기기만, 기본 끔). 앱이 열려 있는 동안 화면이 꺼지지 않음. 옛 앱에서는 메뉴가 안 보임 |
| 보내는 링크 | 초대·보기 전용 링크는 앱 안에서도 웹 주소(`https://maruid.github.io/Travel_project/#/…`)로 만듦 |
| 공유 | 안드로이드 공유 창 (`@capacitor/share`) |
| 오프라인 지도 | 서비스 워커 대신 `lib/map-cache.js` 가 지도 요청을 기기 저장소(Cache API)로. 설정 탭 "오프라인 지도 저장"은 앱에서 더 넉넉하게: **5,000장 · 장소 주변 약 3km** (웹은 1,500장 · 약 2km) |
| 위치 | 처음 [내 위치]를 누를 때 안드로이드 위치 권한 창 |
| 뒤로가기 | 앱이 직접 받음(`back-nav.js` `appBack`): 열린 창 닫기 → 다른 화면은 뒤로 → 홈에서 "한 번 더 누르면 종료돼요", 2초 안에 다시 누르면 바로 종료. (`@capacitor/app` 플러그인은 기록이 없으면 뒤로가기를 그냥 무시해서 예전엔 홈에서 꺼지지 않았음) |
| 화면 자동 업데이트 | 웹을 배포하면 앱이 다음에 열릴 때(또는 앱으로 돌아올 때) 새 화면 묶음을 받아 "새 버전이 있어요 [새로고침]" (APK 다시 설치 불필요) |
| 앱 업데이트 안내 | 웹 배포 때 `version.json` 에 `min_native_api`(꼭 필요한 앱 기능 버전, `app-version.json`)와 `latest_native_api`(실제로 받을 수 있는 최신 APK 의 앱 기능 버전, 최신 릴리스 태그의 `TravelPlugin.NATIVE_API` 에서 자동으로 읽음)를 같이 올림. 꼭 필요하면 아래 띠 "앱을 업데이트해 주세요"를 매번, 꼭은 아니지만 새 APK 가 있으면 "새 앱 버전이 있어요" 띠를 그 버전마다 한 번. 설정 → 앱에는 늘 "앱 1.0.1 · 기능 1" + 새 버전 · 새로 쓸 수 있는 기능 · [받기] (최신이면 "최신 버전") |
| 설치 안내 띠 | 앱에서는 숨김. 웹(안드로이드 크롬)의 설정 → 앱에 [안드로이드 앱 받기] |
| 앱 설정 (홈 ⚙) | 홈 오른쪽 위 ⚙ → 앱 업데이트 · 화면 켜두기 · 화면 정보. 앱의 [다시 받기]는 늘 보이고, 최신이면 "업데이트가 필요하지 않아요. 그래도 받을까요?" 확인. 웹(안드로이드)의 [안드로이드 앱 받기]는 여행이 있는 사람에게만 |

## 2. 처음 한 번 설정
### 2-1. 서명 키 만들기 (내 PC)
```
pip install cryptography
python tools/make_keystore.py        # 비밀번호 두 번 입력
```
- `travel-release.p12`(키)와 `travel-release.base64.txt`(Secret 용)가 생깁니다. **서재 키와 따로** 만듭니다.
- **`.p12` 파일과 비밀번호는 두 곳 이상 백업**(예: PC + 개인 클라우드). 잃어버리면 이미 깐 앱을 업데이트할 수 없어 지우고 다시 깔아야 하고, 그때 앱에 저장된 여행 데이터(아직 못 보낸 변경 포함)도 지워집니다.
- 저장소(공개)·대화·메신저에는 넣지 않습니다. `.gitignore` 에 `*.p12` 가 들어 있습니다.

### 2-2. GitHub Secrets (Travel_project → Settings → Secrets and variables → Actions → **Secrets**)
| 이름 | 값 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `travel-release.base64.txt` 내용 전체 |
| `ANDROID_KEYSTORE_PASSWORD` | 정한 비밀번호 |
| `ANDROID_KEY_ALIAS` | `travel` |
| `ANDROID_KEY_PASSWORD` | 같은 비밀번호 |

등록한 뒤 `travel-release.base64.txt` 는 지워도 됩니다(`.p12` 는 백업 보관).
Variables 의 `SUPABASE_URL` / `SUPABASE_KEY` 는 웹 배포와 같은 값을 그대로 씁니다.

### 2-3. Supabase 로그인 돌아올 주소
Authentication → URL Configuration → Redirect URLs 에 추가:
```
io.github.maruid.travel://login
```

## 3. APK 만들기 · 올리기
- GitHub → Actions → **Android APK** → Run workflow (또는 `app-v1.2.0` 같은 태그 push)
- 약 5~10분 뒤 Releases 에 `여행 앱 1.0.N` 과 `travel.apk` 가 올라감
- 끝나면 `Deploy to GitHub Pages` 가 자동으로 한 번 더 실행됨 (`version.json` 의 최신 앱 기능 버전 갱신)
- 받는 주소(항상 최신): `https://github.com/Maruid/Travel_project/releases/latest/download/travel.apk`
  - 웹의 설정 탭 → 앱 → [안드로이드 앱 받기] 버튼(안드로이드 크롬에서만 보임)
- 버전: 버전 코드 = 빌드 번호(자동 증가), 이름 = 태그 또는 `1.0.<빌드 번호>`

## 4. 휴대폰에 설치
1. 크롬에서 받기 링크를 누름 → 받기 완료 알림을 누름
2. 처음 한 번 "출처를 알 수 없는 앱 설치" → 크롬 허용
3. Play 프로텍트 경고가 뜨면 "무시하고 설치"(스토어에 없는 앱이라 뜨는 것)
4. 앱을 열면 처음 실행 안내 → 크롬에서 쓰던 여행을 이어서 쓰려면
   - Google 로 쓰던 사람: [로그인] → 크롬 탭에서 계정 고르기 → 앱으로 돌아옴
   - 로그인 없이 쓰던 사람: 크롬의 여행 → 설정 탭 → "다른 기기에서도 쓰기" 코드 → 앱의 [기기 코드]
- 앱과 크롬(웹)은 저장소가 따로 → 앱에서 처음 열 때 여행 데이터를 다시 받음(진행 중·출발 7일 전 여행은 자동으로 미리 받음)
- 오프라인 지도도 앱에서 한 번 다시 저장해야 함

## 5. 언제 APK 를 다시 만들어야 하나
| 바꾼 것 | 할 일 |
|---|---|
| 웹 화면(`src/` 등) | 지금처럼 main 에 push → Pages 배포(앱용 화면 묶음도 같이). 앱은 다음에 열 때 자동으로 새 화면 |
| 앱 쪽 코드(`android/`), 앱 플러그인 추가, 앱 이름·아이콘·권한 | Android APK 워크플로 실행 → 새 APK 설치 |
| 새 화면이 새 앱 기능을 씀 | `TravelPlugin.NATIVE_API` 를 올림 → 옛 앱에 "새 앱 버전이 있어요" 자동 안내. 그 기능 없이는 화면이 동작하지 않으면 `app-version.json` 의 `min_native_api` 도 올림(옛 앱은 매번 "업데이트해 주세요"). 새 기능 이름은 `src/lib/app-update.js` `API_FEATURES` 에 추가(설정 안내에 표시) |
| 순서 | push(웹 배포) 뒤 Android APK 워크플로 실행. APK 가 올라오기 전에는 웹이 "새 앱 버전"을 알리지 않고, APK 빌드가 끝나면 웹 배포가 자동으로 다시 돌아 번호가 갱신됨. 새 앱 기능을 쓰는 변경은 APK 까지 올라가야 끝난 것 (그 전에는 앱에서 그 기능이 "새 앱이 필요해요"로 보임) |
| 앱 기능 버전과 상관없는 APK 변경(아이콘·이름·권한) | 자동 안내 없음 → 필요하면 `NATIVE_API` 를 올려서 안내 |

## 6. 구조 (개발 참고)
- `capacitor.config.json` — 앱 ID `io.github.maruid.travel`, 이름 "여행", 화면 파일 `dist-app`(`npm run build:app`, `VITE_BASE=/ VITE_APP=1`)
- `vite.config.js` — `VITE_APP=1` 이면 PWA 플러그인을 빼고 `virtual:pwa-register` 를 빈 함수로 (앱에는 서비스 워커 없음)
- `src/config.js` — 앱 빌드에서는 `APP_URL` 을 웹 주소로 (`VITE_WEB_URL` 로 바꿀 수 있음)
- `src/lib/native.js` — 웹 쪽 앱 기능 (`isApp()` 일 때만): 로그인 · 계정 연결 복귀, 화면 묶음 업데이트(`@capgo/capacitor-updater`, 자동 업데이트·통계 끔), 앱 업데이트 안내, 공유, 상태바 글자색
  - `isApp()` = `window.Capacitor.isNativePlatform()` (앱 WebView 에 안드로이드 브리지가 있을 때)
  - 시작할 때 앱 쪽이 답하지 않아도 2초 뒤 계속 진행 (`getLaunchUrl` 시간 제한)
- `src/lib/map-cache.js` — 앱의 지도 저장: MapLibre `transformRequest` 로 `https://tiles.openfreemap.org/…` → `tcache://…`, `addProtocol('tcache')` 가 Cache API(`map-style` 최신 우선 4초 / `map-tiles` 저장본 우선)로 처리
- `src/lib/share-in.js` — 공유 글 처리: 첫 주소 꺼내기(`extractUrl`), 넣을 여행 고르기(`shareTargets`: 진행 중 → 다가오는, `my_trips` 의 `trip_id` 도 받음), `sessionStorage` `share:pending` 에 맡기고 장소 탭이 `takePendingShare` 로 꺼내 `openPlaceEditor({ link })`. 고르기 창을 닫는 `history.back()` 이 끝난 뒤 이동(먼저 이동하면 되돌려짐). 웹 쪽 시작은 `native.js` `startShareIntake`(main.js 가 라우터 시작 뒤 연결, 앱 기능 버전 3 이상, 시작 · 알림 · 앱 복귀 때 꺼냄)
- `src/lib/app-link.js` — 붙여넣은 초대·보기 전용 링크 → 앱 경로, 크롬 [앱에서 열기] 주소(`intent://…;S.browser_fallback_url=지금 주소;end`), 앱이 받은 딥링크 → 경로 (순수 함수)
- `android/` — Capacitor 안드로이드 프로젝트. `MainActivity`(플러그인 등록 + [공유]로 받은 글을 `TravelPlugin.onShared` 에 맡김), `TravelPlugin`(`info` 기능 버전, `keepAwake` 화면 켜두기, `getShared` 받은 공유 글 꺼내기(꺼내면 지움) + `shareReceived` 알림, `saveImage` 사진을 앨범에 저장, `saveFile` 파일을 다운로드 폴더에 저장 — `NATIVE_API` **5**), 딥링크 intent-filter(login · join · view), 공유 intent-filter(`ACTION_SEND` `text/plain`), 세로 고정, 위치 권한, 서명은 환경 변수
- 앱 기능 버전: 웹은 `nativeApiLevel()` 로 확인해서 없는 기능은 메뉴를 숨김. 꼭 필요한 기능만 `app-version.json` `min_native_api` 를 올림(지금 1 → 옛 앱도 그대로 동작)
  - `android/app/src/main/assets/public`, `capacitor-cordova-android-plugins` 는 `cap sync` 가 만드는 것이라 저장소에 넣지 않음(`android/.gitignore`)
- 화면 묶음: Pages 배포 때 `dist/app/bundle-<커밋>.zip` + `dist/app/version.json` 을 함께 올림 (deploy.yml)
- 화면 가장자리 여백: CSS `--sat` · `--sab` (앱은 Capacitor 가 `--safe-area-inset-*` 를 넣어 줌, 웹은 `env()`)
- 로컬에서 앱 빌드(선택): Android Studio + JDK 21 → `npm run cap:sync` → `android/` 열기

## 7. 글꼴 (웹 · 앱 공통 내장)
- `src/fonts/noto-sans-kr.woff2`(가변 100~900, 약 1.1MB) · `src/fonts/outfit.woff2`(약 33KB), `styles.css` 의 `@font-face`. Google Fonts 는 쓰지 않음.
- Noto Sans KR 담은 글자: 한글 11,172자 + 자모 + 영문·숫자·기호(원 숫자 ①② 등). 일본어·한자 등 그 밖의 글자는 기기 기본 글꼴.
- 다시 만들기 (fonttools):
  ```
  pip install fonttools brotli
  # google/fonts 저장소의 ofl/notosanskr/NotoSansKR[wght].ttf, ofl/outfit/Outfit[wght].ttf
  pyftsubset "NotoSansKR[wght].ttf" --text-file=kr-chars.txt --flavor=woff2 --layout-features='*' --output-file=noto-sans-kr.woff2
  pyftsubset "Outfit[wght].ttf" --text-file=latin-chars.txt --flavor=woff2 --layout-features='*' --output-file=outfit.woff2
  ```
  - `kr-chars.txt`: U+AC00–D7A3, U+3131–318E, U+0020–007E, U+00A0–00FF, U+2000–206F, U+2100–214F, U+2190–22FF, U+2460–26FF, U+2713–2714, U+3000–303F, U+FF01–FF5E, ₩ € ￦
  - 라이선스: `src/fonts/OFL-*.txt` (SIL Open Font License)

## 8. 휴대폰에서 확인할 것 (처음 APK)
1. 앱 열기 → 처음 실행 안내, 상태바·제스처 바에 화면이 가려지지 않는지
2. Google 로그인 → 크롬 탭 → 앱으로 돌아와 로그인됨
3. 뒤로가기: 시트 닫기 → 여행에서 홈 → 홈에서 "한 번 더 누르면 종료돼요" → 2초 안에 다시 누르면 앱이 꺼짐
4. [내 위치] → 위치 권한 창
5. 일정·장소의 [길찾기] → 구글 지도 앱으로 열림
6. 설정 → 오프라인 지도 저장 → 비행기 모드에서 지도 보임
7. 초대 링크 [공유] → 안드로이드 공유 창
8. 웹을 한 번 더 배포 → 앱을 다시 열면 "새 버전이 있어요"
9. (2단계 APK부터) 크롬에서 초대 링크 → [앱에서 열기] → 앱의 참여 화면
10. (2단계 APK부터) 설정 → 앱 → 화면 켜두기 → 화면이 꺼지지 않음
11. (3번 APK부터) 휴대폰을 가로로 돌려도 세로 화면 그대로
12. (3번 APK부터) 구글 지도 앱 → 장소 → [공유] → 여행 → 장소 탭 [새 장소 추가]에 링크가 들어가고 정보를 가져옴 (앱이 꺼져 있을 때 · 켜져 있을 때 둘 다)
13. (3번 APK부터) 옛 앱(기능 2)에서는 설정에 "새 앱 버전이 있어요 · 구글 지도 [공유]로 장소 추가 · 화면 세로 고정" 안내
