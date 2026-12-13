// =====================================================================
// 앱 화면 테마: 이 기기에만 저장. 색 값은 src/theme.css, 여기는 어떤 테마를 쓸지 정하고 적용
// =====================================================================
import { getPrefStr, setPrefStr, PREF_APP_THEME } from './prefs.js';

// 밝게 · 어둡게 · 폰 설정 따르기 (규칙 1장). 색 값은 styles/tokens.css · brand.css
export const APP_THEMES = [
  { id: 'light', label: '밝게', desc: '흰 바탕에 진한 글씨', scheme: 'light' },
  { id: 'dark', label: '어둡게', desc: '어두운 바탕에 밝은 글씨', scheme: 'dark' },
];
export const SYSTEM_THEME = { id: 'system', label: '폰 설정 따르기', desc: '폰이 밝은 모드면 밝게, 어두운 모드면 어둡게' };
const DEFAULT_ID = SYSTEM_THEME.id;

export const themeInfo = (id) => APP_THEMES.find((t) => t.id === id) || APP_THEMES[0];
// 고른 값. 없거나 모르는 값(예전 네온 · 파스텔 · 여행 노트 포함)은 폰 설정 따르기
export function normalizeChoice(value) {
  return APP_THEMES.some((t) => t.id === value) ? value : DEFAULT_ID;
}
// 고른 값 + 폰의 밝은 모드 여부 → 실제 테마
export const resolveTheme = (choice, prefersLight) => {
  const c = normalizeChoice(choice);
  return themeInfo(c === SYSTEM_THEME.id ? (prefersLight ? 'light' : 'dark') : c);
};

export const themeChoice = () => normalizeChoice(getPrefStr(PREF_APP_THEME));
export const choiceLabel = (choice) => (choice === SYSTEM_THEME.id ? SYSTEM_THEME.label : themeInfo(choice).label);

const media = () => (typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: light)') : null);
// 지금 화면의 밝기: 'dark' | 'light' (지도 '앱 따라가기'가 씀)
export const currentScheme = () => (typeof document !== 'undefined' && document.documentElement.dataset.scheme === 'dark' ? 'dark' : 'light');

export function applyAppTheme() {
  const theme = resolveTheme(themeChoice(), !!media()?.matches);
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.scheme = theme.scheme;
  const bar = getComputedStyle(root).getPropertyValue('--bg').trim();
  if (bar) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar);
  // 지도 · 안드로이드 상태 막대가 따라 바꿈
  window.dispatchEvent(new CustomEvent('app:theme', { detail: { id: theme.id, scheme: theme.scheme } }));
  return theme;
}

export function saveThemeChoice(choice) {
  setPrefStr(PREF_APP_THEME, normalizeChoice(choice));
  return applyAppTheme();
}

// 앱 시작 때 한 번: 적용하고, '폰 설정 따르기'면 폰 모드가 바뀔 때 다시 적용
export function initAppTheme() {
  applyAppTheme();
  media()?.addEventListener?.('change', () => { if (themeChoice() === SYSTEM_THEME.id) applyAppTheme(); });
}
