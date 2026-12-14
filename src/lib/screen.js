// 화면 폭 (DESIGN_RULES 9장): 1024px 이상은 PC — 아래 탭바 대신 왼쪽 메뉴 (styles/layout.css 와 같은 값)
export const PC_QUERY = '(min-width: 1024px)';
export const isPcWidth = () => !!globalThis.matchMedia?.(PC_QUERY).matches;
// 화면 높이를 꽉 채우는 탭(장소 · 경비)이 뺄 높이. PC 는 탭바가 왼쪽이라 0
export const bottomNavHeight = () => (isPcWidth() ? 0 : document.querySelector('nav')?.offsetHeight || 56);
