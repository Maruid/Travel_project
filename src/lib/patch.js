// 수정 창 저장: 창을 열 때의 값(before)과 달라진 칸만 보냄 (순수 함수)
//  - 오래 열어 둔 창에서 저장해도 그사이 동행자가 고친 다른 칸은 그대로
//  - 빈 값(null · '' · 없음 · false 기본값)은 서로 같다고 봄, 시각은 'HH:MM' 까지만 비교
const TIME = /^(\d{2}:\d{2})(:\d{2}(\.\d+)?)?$/;

function norm(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'string') { const m = TIME.exec(v); return m ? m[1] : v; }
  if (Array.isArray(v)) return JSON.stringify([...v].sort());
  if (typeof v === 'object') return JSON.stringify(Object.keys(v).sort().map((k) => [k, norm(v[k])]));
  return v;
}

export function sameValue(a, b) {
  const x = norm(a); const y = norm(b);
  if (x === y) return true;
  if ((x === false && y === null) || (y === false && x === null)) return true;
  if (typeof x === 'number' || typeof y === 'number') return x !== null && y !== null && Number(x) === Number(y);
  return false;
}

export function changedFields(before, after) {
  const out = {};
  for (const [k, v] of Object.entries(after)) if (!sameValue(before?.[k], v)) out[k] = v;
  return out;
}

// 장소 저장 때 길찾기에 쓰는 칸 (maps_url · map_query)
//  link: 링크 칸의 값, pinMovedM: 핀을 옮긴 거리(m, 없던 핀을 새로 찍으면 Infinity), googleUrl: 이번에 새로 받은 구글 링크
export const PIN_KEEP_M = 30;
// DB 제한: places.maps_url 은 500자까지 (schema.sql). 자르면 주소가 깨지므로 넘으면 쓰지 않음
export const MAPS_URL_MAX = 500;
const isHttps = (u) => /^https:\/\//i.test(u || '');
export const fitMapsUrl = (u) => (isHttps(u) && u.length <= MAPS_URL_MAX ? u : null);
export const isLongMapsUrl = (u) => isHttps(u) && u.length > MAPS_URL_MAX;
export function placeLinkFields({ before = {}, link = '', pinMovedM = 0, googleFetched = false, googleUrl = null }) {
  const typed = String(link || '').trim();
  const https = fitMapsUrl;
  const changed = typed !== String(before.maps_url || '');
  const moved = pinMovedM > PIN_KEEP_M;
  // 새로 넣은 링크가 너무 길면: 이번에 받은 구글 링크. 그것도 없고 위치가 그대로면 예전 링크를 둠
  if (changed && isLongMapsUrl(typed)) {
    const fromGoogle = googleFetched ? https(googleUrl) : null;
    if (!fromGoogle && !googleFetched && !moved && https(before.maps_url)) {
      return { maps_url: before.maps_url, map_query: before.map_query || null };
    }
    return { maps_url: fromGoogle, map_query: null };
  }
  let url;
  if (changed) url = https(typed) || (typed ? https(before.maps_url) : null) || (googleFetched ? https(googleUrl) : null);
  else if (googleFetched && https(googleUrl)) url = googleUrl;
  else if (moved) url = null;                       // 핀을 옮겼으면 예전 링크는 다른 곳을 가리킴
  else url = before.maps_url || null;
  const stale = changed || moved || googleFetched;
  return { maps_url: url, map_query: stale ? null : before.map_query || null };
}
