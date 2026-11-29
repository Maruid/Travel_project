// =====================================================================
// 앱 화면 테마: 이 기기에만 저장. 색 값은 src/theme.css, 여기는 어떤 테마를 쓸지 정하고 적용
// =====================================================================
import { getPrefStr, setPrefStr, PREF_APP_THEME } from './prefs.js';

// colors: 고르는 화면의 색 견본 [바탕, 카드, 강조] (theme.css 와 같은 값, 테스트가 확인)
export const APP_THEMES = [
  { id: 'neon', label: '네온', desc: '남색 바탕에 밝은 하늘색', scheme: 'dark', colors: ['#060911', '#15203b', '#00f2fe'] },
  { id: 'dark', label: '어둡게', desc: '회색 바탕에 차분한 파랑', scheme: 'dark', colors: ['#121212', '#202022', '#8ab4f8'] },
  { id: 'light', label: '밝게', desc: '흰 바탕에 진한 글씨', scheme: 'light', colors: ['#f3f5f8', '#ffffff', '#0057c2'] },
  { id: 'pastel', label: '파스텔', desc: '연보라 바탕에 부드러운 색', scheme: 'light', colors: ['#f6f2fb', '#ffffff', '#6443ad'] },
  { id: 'note', label: '여행 노트', desc: '크림색 종이에 갈색 글씨', scheme: 'light', colors: ['#f4ecdd', '#fffaf0', '#8f3d1e'] },
];
export const SYSTEM_THEME = { id: 'system', label: '폰 설정 따르기', desc: '폰이 밝은 모드면 밝게, 어두운 모드면 어둡게' };
const DEFAULT_ID = 'neon';

export const themeInfo = (id) => APP_THEMES.find((t) => t.id === id) || APP_THEMES.find((t) => t.id === DEFAULT_ID);
// 고른 값(없거나 모르면 네온). 'system' 포함
export function normalizeChoice(value) {
  return value === SYSTEM_THEME.id || APP_THEMES.some((t) => t.id === value) ? value : DEFAULT_ID;
}
// 고른 값 + 폰의 밝은 모드 여부 → 실제 테마
export const resolveTheme = (choice, prefersLight) =>
  themeInfo(normalizeChoice(choice) === SYSTEM_THEME.id ? (prefersLight ? 'light' : 'dark') : normalizeChoice(choice));

export const themeChoice = () => normalizeChoice(getPrefStr(PREF_APP_THEME));
export const choiceLabel = (choice) => (choice === SYSTEM_THEME.id ? SYSTEM_THEME.label : themeInfo(choice).label);

const media = () => (typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: light)') : null);
// 지금 화면의 밝기: 'dark' | 'light' (지도 '앱 따라가기'가 씀)
export const currentScheme = () => (typeof document !== 'undefined' && document.documentElement.dataset.scheme === 'light' ? 'light' : 'dark');

export function applyAppTheme() {
  const theme = resolveTheme(themeChoice(), !!media()?.matches);
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.scheme = theme.scheme;
  const bar = getComputedStyle(root).getPropertyValue('--color-bar').trim();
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
