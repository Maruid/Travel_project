// 결산 보고서 테마: 화면(report-view.js)과 저장 이미지(report-paper.js · report-map.js)가 같이 씀
//  고르기 전에는 앱 화면(라이트 · 다크)을 따라감. 선택은 이 기기에 저장. 색은 theme.css 의 [data-report]
import { getPrefStr, setPrefStr } from './prefs.js';

export const REPORT_THEMES = [['light', '밝게'], ['dark', '어둡게'], ['paper', '보고서']];
const KEY = 'report:theme';

export function reportTheme() {
  const saved = getPrefStr(KEY);
  if (REPORT_THEMES.some(([k]) => k === saved)) return saved;
  return globalThis.document?.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}
export const setReportTheme = (v) => setPrefStr(KEY, v);
