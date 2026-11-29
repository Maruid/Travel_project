// =====================================================================
// 안드로이드 앱(Capacitor) 안에서만 켜지는 기능 — 서재 앱(Maruid/seojae)의 native.js 를 여행앱에 맞게 옮김
//   웹(크롬·PWA)에서는 isApp() 이 false → 여기 기능은 아무것도 하지 않음 (웹 동작은 그대로)
//   - 로그인 · 계정 연결: 크롬 탭으로 구글 로그인 → io.github.maruid.travel://login 으로 앱에 돌아옴 → 코드 교환
//     (구글은 앱 안 WebView 로그인을 막음)
//   - 웹 화면 업데이트: GitHub Pages 의 app/version.json 을 보고 새 묶음을 받아 "새로고침" 때 적용
//   - 앱 업데이트 안내: 새 웹 화면이 필요로 하는 앱 기능 버전(min_native_api)보다 앱이 낮으면 APK 받기 안내
//   - 공유: 앱 WebView 에는 navigator.share 가 없어서 안드로이드 공유 창(@capacitor/share)
//   - 초대 · 보기 전용 링크: 웹(안드로이드 크롬)에 [앱에서 열기] → io.github.maruid.travel://join/… 로 앱이 받음
//   - 화면 켜두기: TravelPlugin.keepAwake (앱 기능 버전 2)
//   - 구글 지도 [공유] 받기: TravelPlugin.getShared + 'shareReceived' (앱 기능 버전 3) → share-in.js
//   - 뒤로가기: App 플러그인은 기록이 없으면 무시하므로 back-nav.js appBack 이 직접 처리 (홈에서 2초 안에 두 번 → 종료)
// =====================================================================
import { registerPlugin, SystemBars } from '@capacitor/core';
import { appBack } from './back-nav.js';
import { schemePath, appIntentUrl } from './app-link.js';
import { html } from './dom.js';
import { appUpdateState } from './app-update.js';

export const APP_SCHEME = 'io.github.maruid.travel';
export const APP_LOGIN_URL = `${APP_SCHEME}://login`;
export const APK_URL = 'https://github.com/Maruid/Travel_project/releases/latest/download/travel.apk';
const PAGES_URL = 'https://maruid.github.io/Travel_project/';
const BUNDLE = import.meta.env?.VITE_APP_BUNDLE || 'dev';   // 이 웹 묶음의 버전 (빌드 때 커밋 해시)
const RETURN_KEY = 'auth:returnTo';

export const isApp = () => typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();
export const isAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

let travel = null;
const plugin = () => (travel ||= registerPlugin('Travel'));
export const nativePlugin = () => plugin();

// ---- 앱 쪽 기능 버전 ----
let nativeApi = null;
export async function nativeApiLevel() {
  if (!isApp()) return 0;
  if (nativeApi != null) return nativeApi;
  try { nativeApi = (await plugin().info()).api || 0; } catch { nativeApi = 0; }
  return nativeApi;
}

// ---- 로그인 · 계정 연결 (크롬 탭) ----
//   link: 익명 계정에 Google 연결(linkIdentity). 둘 다 PKCE → 돌아온 ?code= 를 교환
export async function appSignIn(supabase, { link = false } = {}) {
  try { sessionStorage.setItem(RETURN_KEY, location.hash || '#/'); } catch {}
  const options = { redirectTo: APP_LOGIN_URL, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } };
  const { data, error } = link
    ? await supabase.auth.linkIdentity({ provider: 'google', options })
    : await supabase.auth.signInWithOAuth({ provider: 'google', options });
  if (error) throw error;
  if (!data?.url) throw new Error('로그인 주소를 받지 못했어요.');
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url: data.url });
}

// 크롬 탭에서 앱으로 돌아온 주소 처리 → 처리했으면 true
async function handleAuthUrl(url, supabase, toast) {
  if (!url?.startsWith(APP_LOGIN_URL)) return false;
  try { const { Browser } = await import('@capacitor/browser'); await Browser.close(); } catch {}
  let u;
  try { u = new URL(url.replace(`${APP_SCHEME}://`, 'https://app/')); } catch { return false; }
  const q = u.searchParams;
  const h = new URLSearchParams(u.hash.slice(1));
  const err = q.get('error_description') || h.get('error_description') || q.get('error') || h.get('error');
  if (err) {
    const used = /identity_already_exists|already.*(linked|exists)/i.test(`${q.get('error_code') || ''} ${err}`);
    toast(used
      ? '이 Google 계정은 이미 사용 중이에요. 홈의 로그인 → "이미 다른 기기에서 Google 로 쓰고 있는 경우"를 선택하세요.'
      : `로그인하지 못했어요. ${err}`, 'error');
    return true;
  }
  const code = q.get('code');
  if (!code) return true;
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) { toast('로그인하지 못했어요. 다시 시도해 주세요.', 'error'); return true; }
  let back = '#/';
  try { back = sessionStorage.getItem(RETURN_KEY) || '#/'; sessionStorage.removeItem(RETURN_KEY); } catch {}
  location.hash = back;
  location.reload();
  return true;
}

// 앱이 받은 주소: 로그인 복귀 → 초대 · 보기 전용 링크(io.github.maruid.travel://join/… · view/…)
async function handleAppUrl(url, supabase, toast) {
  if (await handleAuthUrl(url, supabase, toast)) return true;
  const path = schemePath(url);
  if (!path) return false;
  location.hash = `#${path}`;
  return true;
}

// ---- 웹(안드로이드 크롬)의 [앱에서 열기] ----
//   초대 · 보기 전용 화면 위에. 앱이 없으면 크롬이 이 화면에 그대로 남음 (fallback = 지금 주소)
export function openInAppHtml(path, { compact = false } = {}) {
  if (isApp() || !isAndroid()) return '';
  const href = appIntentUrl(path, location.href);
  if (!href) return '';
  if (compact) {
    return html`<a href="${href}" class="flex-shrink-0 text-[10px] px-2 py-1 rounded-full bg-brand/15 text-brand border border-brand/40 whitespace-nowrap"><i class="fa-solid fa-mobile-screen-button mr-1"></i>앱에서 열기</a>`;
  }
  return html`
    <a href="${href}" class="flex items-center gap-2.5 p-3 rounded-2xl bg-brand/10 border border-brand/40">
      <i class="fa-solid fa-mobile-screen-button text-brand text-lg"></i>
      <span class="flex-1 min-w-0">
        <span class="block text-xs font-bold text-strong">여행 앱이 있다면 앱에서 열기</span>
        <span class="block text-[10px] text-muted">앱이 없으면 이 화면에 그대로 있어요.</span>
      </span>
      <i class="fa-solid fa-chevron-right text-[10px] text-brand"></i>
    </a>`;
}

// ---- 화면 켜두기 (앱 기능 버전 2부터) ----
const KEEP_AWAKE_KEY = 'app:keepAwake';
export const nativeApiCached = () => nativeApi ?? 0;
export const canKeepAwake = () => isApp() && nativeApiCached() >= 2;
export function keepAwakeOn() { try { return localStorage.getItem(KEEP_AWAKE_KEY) === '1'; } catch { return false; } }
export async function setKeepAwake(on) {
  try { localStorage.setItem(KEEP_AWAKE_KEY, on ? '1' : '0'); } catch {}
  if (!(await nativeApiLevel() >= 2)) return false;
  try { await plugin().keepAwake({ on: !!on }); return true; } catch { return false; }
}

// ---- 앱(APK) 업데이트 정보 (설정 탭 표시용, 마지막으로 받은 값을 기기에 보관) ----
const UPDATE_KEY = 'app:updateInfo';      // { min, latest, apk, at }
const NOTICED_KEY = 'app:updateNoticed';  // 띠를 이미 보여준 최신 기능 버전
let appVersion = null;                    // 깔린 APK 버전 이름 (예: 1.0.1)
const readUpdate = () => { try { return JSON.parse(localStorage.getItem(UPDATE_KEY) || 'null'); } catch { return null; } };

// 설정 탭: { state: required|available|latest|unknown, api, latest, version, apk }
export function appUpdateInfo() {
  const u = readUpdate() || {};
  const api = nativeApiCached();
  return { state: appUpdateState({ api, min: u.min || 0, latest: u.latest ?? null }), api, latest: u.latest ?? null, version: appVersion, apk: u.apk || APK_URL };
}

// 화면 묶음 업데이트 진단 (설정에서 확인용)
const BUNDLE_LOG_KEY = 'app:bundleLog';
function setBundleLog(o) {
  try { localStorage.setItem(BUNDLE_LOG_KEY, JSON.stringify({ ...o, at: new Date().toISOString() })); } catch {}
  window.dispatchEvent(new Event('app:update-info'));
}
export function bundleLog() {
  try { return JSON.parse(localStorage.getItem(BUNDLE_LOG_KEY) || 'null'); } catch { return null; }
}

// ---- 웹 화면 묶음 업데이트 + 앱 업데이트 확인 ----
async function checkBundle({ showBar }) {
  if (!navigator.onLine) return;
  let info;
  try {
    const r = await fetch(`${PAGES_URL}app/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return;
    info = await r.json();
  } catch { return; }
  const api = await nativeApiLevel();
  const apk = info.apk || APK_URL;
  try { localStorage.setItem(UPDATE_KEY, JSON.stringify({ min: info.min_native_api || 0, latest: info.latest_native_api ?? null, apk, at: Date.now() })); } catch {}
  window.dispatchEvent(new Event('app:update-info'));
  const state = appUpdateState({ api, min: info.min_native_api || 0, latest: info.latest_native_api ?? null });
  // 새 웹 화면이 이 앱보다 새 앱 기능을 필요로 하면 묶음은 바꾸지 않고 앱 업데이트 안내 (매번)
  if (state === 'required') {
    showBar({ text: '앱을 업데이트해 주세요.', action: '받기', run: () => openExternal(apk) });
    return;
  }
  // 꼭은 아니지만 새 앱이 있으면: 그 버전마다 한 번만 띠, 이후에는 설정 → 앱에서
  let noticed = false;
  if (state === 'available') {
    let seen = 0;
    try { seen = Number(localStorage.getItem(NOTICED_KEY) || 0); } catch {}
    if (seen < info.latest_native_api) {
      try { localStorage.setItem(NOTICED_KEY, String(info.latest_native_api)); } catch {}
      showBar({ text: '새 앱 버전이 있어요. 설정 → 앱에서도 받을 수 있어요.', action: '받기', run: () => openExternal(apk) });
      noticed = true;
    }
  }
  if (!info.version || !info.url || info.version === BUNDLE) { setBundleLog({ step: 'skip', same: info.version === BUNDLE, server: info.version, running: BUNDLE }); return; }
  let step = 'import';
  try {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    step = 'current';
    const cur = await CapacitorUpdater.current();
    if (cur?.bundle?.version === info.version) { setBundleLog({ step: 'already-current', server: info.version, current: cur.bundle.version }); return; }
    step = 'list';
    const listed = await CapacitorUpdater.list().catch(() => ({ bundles: [] }));
    let b = (listed.bundles || []).find((x) => x.version === info.version && x.status !== 'error');
    if (!b) {
      step = 'download';
      b = await CapacitorUpdater.download({ url: info.url, version: info.version, checksum: info.checksum || '' });
    }
    step = 'next';
    await CapacitorUpdater.next({ id: b.id });   // 다음에 앱을 열 때 적용
    setBundleLog({ step: 'scheduled', server: info.version, id: b.id });
    if (!noticed) showBar({ text: '새 버전이 있어요.', action: '새로고침', run: () => CapacitorUpdater.set({ id: b.id }) });
  } catch (e) {
    const msg = String(e?.message || e).slice(0, 160);
    console.warn('bundle update failed at', step, e);
    setBundleLog({ step: `fail:${step}`, error: msg, server: info.version, running: BUNDLE });
    showBar({ text: `화면 업데이트 실패 (${step})`, action: '자세히', run: () => alert(`화면 업데이트 실패\n단계: ${step}\n${msg}`) });
  }
}

// ---- 바깥 열기 · 공유 ----
export async function openExternal(url) {
  if (!isApp()) { window.open(url, '_blank', 'noopener'); return; }
  try { const { Browser } = await import('@capacitor/browser'); await Browser.open({ url }); } catch { location.href = url; }
}

// 공유 창을 쓸 수 있는지 (앱 · 공유 기능이 있는 브라우저)
export const canShare = () => isApp() || !!navigator.share;

// { title, text, url } → 앱: 안드로이드 공유 창, 웹: navigator.share. 취소는 조용히
export async function shareContent({ title, text, url }) {
  if (isApp()) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title, text, url, dialogTitle: title || '공유' });
    } catch {}
    return;
  }
  await navigator.share?.({ title, text, url }).catch(() => {});
}

// ---- 다른 앱에서 [공유]로 보낸 글 받기 (앱 기능 버전 3) ----
//   앱이 꺼져 있다 열려도, 떠 있을 때 받아도 getShared 가 한 번만 돌려줌 (꺼내면 지워짐)
export async function startShareIntake(handler) {
  if (!isApp() || (await nativeApiLevel()) < 3) return;
  let busy = false;
  const pull = async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await plugin().getShared();
      if (r?.text) await handler(r.text);
    } catch {} finally { busy = false; }
  };
  plugin().addListener('shareReceived', pull)?.catch?.(() => {});
  try {
    const { App } = await import('@capacitor/app');
    App.addListener('resume', pull)?.catch?.(() => {});
  } catch {}
  pull();
}

// ---- 앱 시작 때 (main.js boot) ----
export async function initApp({ supabase, toast, showBar, onResume = null }) {
  if (!isApp()) return;
  // 상태 막대 · 아래 막대의 글자색을 화면 테마에 맞춤 ('LIGHT' = 밝은 바탕용 어두운 글자)
  const bars = (scheme) => SystemBars?.setStyle?.({ style: scheme === 'light' ? 'LIGHT' : 'DARK' })?.catch?.(() => {});
  window.addEventListener('app:theme', (e) => bars(e.detail.scheme));
  bars(document.documentElement.dataset.scheme);
  document.documentElement.classList.add('is-app');
  // 새 묶음이 제대로 열렸다고 알림 (안 하면 15초 뒤 예전 묶음으로 되돌림)
  import('@capgo/capacitor-updater').then(({ CapacitorUpdater }) => CapacitorUpdater.notifyAppReady()).catch(() => {});

  // 로그인 복귀 (앱이 떠 있을 때 · 꺼져 있다가 열렸을 때)
  try {
    const { App } = await import('@capacitor/app');
    App.addListener('appUrlOpen', ({ url }) => { handleAppUrl(url, supabase, toast); })?.catch?.(() => {});
    // 뒤로가기: 플러그인 기본 동작은 기록이 없으면 아무것도 안 함 → 앱이 직접 처리 (홈에서 두 번이면 종료)
    App.addListener('backButton', ({ canGoBack }) => appBack({ canGoBack, exit: () => App.exitApp() }))?.catch?.(() => {});
    // 앱 쪽이 답하지 않아도 시작이 멈추지 않게 2초까지만 기다림
    App.getInfo().then((i) => { appVersion = i?.version || null; window.dispatchEvent(new Event('app:update-info')); }).catch(() => {});
    const launch = await Promise.race([App.getLaunchUrl().catch(() => null), new Promise((r) => setTimeout(() => r(null), 2000))]);
    if (launch?.url) await handleAppUrl(launch.url, supabase, toast);
    // 다시 앱으로 돌아올 때마다 업데이트 확인
    App.addListener('resume', () => { checkBundle({ showBar }); onResume?.(); })?.catch?.(() => {});
  } catch {}
  // 앱 기능 버전을 미리 알아 둠 (설정 탭의 화면 켜두기 표시) + 켜 둔 상태면 다시 적용
  nativeApiLevel().then((api) => {
    window.dispatchEvent(new Event('app:update-info'));
    if (api >= 2 && keepAwakeOn()) plugin().keepAwake({ on: true }).catch(() => {});
  });
  setTimeout(() => checkBundle({ showBar }), 4000);
}
