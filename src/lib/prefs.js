// 이 기기에만 저장되는 화면 설정 (localStorage, 실패해도 기본값으로 동작)
export const PREF_MAP_COLLAPSED = 'places:mapCollapsed';
export const PREF_ANCHOR_NEAR_SORT = 'places:anchorNearSort';
export const PREF_MAP_SIZE = 'places:mapSize';            // 기본 높이 % (예전 값 's' | 'm' | 'l')
export const PREF_HIDE_VISITED = 'places:hideVisited';   // 안 간 곳만 보기 (예전 값, 필터에 합쳐짐)
export const PREF_ROUTE_OPEN = 'schedule:routeOpen';      // 일정 탭 동선 지도 펼침
export const PREF_ROUTE_HOTEL = 'schedule:routeHotel';    // 동선에 숙소 출발·복귀 포함
export const PREF_MAP_THEME = 'map:theme';              // 지도 설정: {tone, level, label} JSON (lib/map-theme.js)
export const PREF_APP_THEME = 'app:theme';              // 화면 테마: system(기본) | light | dark
export const PREF_UI_SCALE = 'app:uiScale';          // 화면 크기: normal(기본) | small | smaller
export const PREF_PLACE_FILTER = 'places:filter';        // 필터 창: {cats, hideVisited, onlyVisited, liked} JSON
export const PREF_TODO_HIDE_DONE = 'todos:hideDone';     // 할 일: 완료 숨기기
export const PREF_TODO_MINE = 'todos:mine';              // 할 일: 내 담당만

export function getPref(key) {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}
export function setPref(key, on) {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch {}
}

// 문자열 설정 (예: 장소 정렬 "rating:desc")
export const PREF_PLACE_SORT = 'places:sort';
export function getPrefStr(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function setPrefStr(key, value) {
  try { localStorage.setItem(key, value); } catch {}
}
