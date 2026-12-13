// =====================================================================
// 화면 크기(기본 · 작게 · 더 작게): 이 기기에만 저장
//   뷰포트를 더 넓게 잡아 글자 · 여백 · 아이콘을 한꺼번에 줄임 (지도 터치 · 끌기 좌표는 그대로)
// =====================================================================
import { getPrefStr, setPrefStr, PREF_UI_SCALE } from './prefs.js';
import { isApp, nativeApiLevel, nativeApiCached } from './native.js';

export const UI_SCALES = [
  { id: 'normal', label: '기본', scale: 1 },
  { id: 'small', label: '작게', scale: 0.9 },
  { id: 'smaller', label: '더 작게', scale: 0.82 },
];
const SCALE_API = 6;   // 앱(APK)은 이 버전부터 viewport 설정을 따름
const BASE = 'width=device-width, initial-scale=1.0, viewport-fit=cover';

export const uiScaleInfo = (id) => UI_SCALES.find((s) => s.id === id) || UI_SCALES[0];
// 뷰포트 메타 값. deviceWidth: 배율을 바꾸기 전의 기기 폭(screen.width)
export function viewportContent(scale, deviceWidth) {
  if (!(scale < 1) || !(deviceWidth > 0)) return BASE;
  return `width=${Math.round(deviceWidth / scale)}, initial-scale=${scale}, viewport-fit=cover`;
}

export const uiScaleChoice = () => uiScaleInfo(getPrefStr(PREF_UI_SCALE)).id;
// 휴대폰에서만 (PC 는 뷰포트 설정을 무시, 태블릿은 이미 넓음)
export const canScaleUi = () => typeof window !== 'undefined'
  && !!window.matchMedia?.('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;

// 옛 앱은 크기가 안 바뀜 → 적용하지 않고 업데이트 안내
export const uiScaleNeedsUpdate = () => isApp() && nativeApiCached() < SCALE_API;

export function applyUiScale() {
  const { scale } = uiScaleInfo(canScaleUi() && !uiScaleNeedsUpdate() ? uiScaleChoice() : 'normal');
  const meta = document.querySelector('meta[name="viewport"]');
  const next = viewportContent(scale, screen.width);
  if (meta && meta.getAttribute('content') !== next) meta.setAttribute('content', next);
  const root = document.documentElement;
  // 줄어든 만큼 최소 터치 영역 · 화면 가장자리 여백을 키움 (styles.css)
  if (scale < 1) { root.dataset.uiScale = String(scale); root.style.setProperty('--ui-scale', String(scale)); }
  else { delete root.dataset.uiScale; root.style.removeProperty('--ui-scale'); }
}

export function saveUiScale(id) {
  setPrefStr(PREF_UI_SCALE, uiScaleInfo(id).id);
  applyUiScale();
}

export function initUiScale() {
  applyUiScale();
  if (isApp()) nativeApiLevel().then(applyUiScale);   // 앱 기능 버전을 알고 나서 다시
  window.addEventListener('orientationchange', () => setTimeout(applyUiScale, 200));
}
