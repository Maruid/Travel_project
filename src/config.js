// 빌드 시 주입되는 공개 설정값 (GitHub Actions 의 repository variables 에서 넘어옴)
// 여기 들어가는 값은 전부 브라우저에 공개되는 값이어야 합니다. service_role key 는 절대 금지.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY;   // publishable(또는 legacy anon) key

// OpenFreeMap 벡터 스타일 (키 불필요). 화면 지도는 lib/map-theme.js 의 지도 설정을 따름. 이 값은 이미지용 그리기의 기본값
export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/dark';

// 앱 루트 URL (OAuth 리다이렉트용). 해시 라우팅이라 base 경로까지만 사용
// 안드로이드 앱 안에서는 주소가 https://localhost/ 라서, 남에게 보내는 링크(초대 · 보기 전용)는 웹 주소로 만듦
//   (VITE_WEB_URL 로 바꿀 수 있음. 앱의 로그인 복귀는 딥링크라 이 값을 쓰지 않음)
export const APP_URL = import.meta.env.VITE_APP === '1'
  ? (import.meta.env.VITE_WEB_URL || 'https://maruid.github.io/Travel_project/')
  : new URL(import.meta.env.BASE_URL, window.location.origin).href;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('VITE_SUPABASE_URL / VITE_SUPABASE_KEY 가 설정되지 않았습니다. .env.local 을 확인하세요.');
}
