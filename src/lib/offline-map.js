import { mapSettings, styleUrlFor, resolveTone, ALL_STYLE_URLS } from './map-theme.js';
import { currentScheme } from './app-theme.js';
import { planTiles, APP_MAX_TILES } from './tile-plan.js';
import { useAppMapCache, cachedFetch } from './map-cache.js';

// 앱: 기기 저장소에 직접 저장 / 웹: 그냥 받으면 Service Worker 가 map-tiles 캐시에 저장
const get = (url) => (useAppMapCache() ? cachedFetch(url) : fetch(url));

const CONCURRENCY = 6;

// =====================================================================
// 여행 지역 지도 미리 받기
//  - 등록된 장소를 감싸는 범위의 벡터 타일을 미리 요청 → Service Worker 의 map-tiles 캐시에 저장
//  - OpenMapTiles 벡터 타일은 z14 까지만 있고 그 이상은 z14 를 확대해서 그리므로 z14 까지만 받으면 충분
//  - 무료 서비스 보호를 위해 최대 장수를 제한하고, 넘으면 최대 줌을 낮춤
// =====================================================================

// 오프라인에서 지도 설정을 바꿔도 덜 깨지게, 다른 모양과 아이콘 묶음(sprite)도 받아 둠 (실패해도 계속)
async function saveStyles() {
  await Promise.allSettled(ALL_STYLE_URLS.map(async (url) => {
    const style = await (await get(url)).json();
    if (typeof style.sprite !== 'string') return;
    await Promise.allSettled(['.json', '.png', '@2x.json', '@2x.png'].map((end) => get(style.sprite + end)));
  }));
}

async function tileTemplate() {
  const style = await (await get(styleUrlFor(resolveTone(mapSettings(), currentScheme())))).json();
  const src = Object.values(style.sources || {}).find((s) => s.type === 'vector');
  if (!src) throw new Error('지도 스타일에서 타일 정보를 찾지 못했습니다.');
  if (src.tiles?.length) return { template: src.tiles[0], maxzoom: src.maxzoom ?? 14 };
  const tj = await (await get(src.url)).json();
  return { template: tj.tiles[0], maxzoom: tj.maxzoom ?? 14 };
}

/**
 * @param {{lat:number,lng:number}[]} points
 * @param {(done:number,total:number)=>void} onProgress
 */
export async function downloadTripMap(points, onProgress = () => {}) {
  if (!useAppMapCache() && (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller)) {
    throw new Error('앱을 한 번 새로고침한 뒤 다시 시도해 주세요. (오프라인 저장소 준비 중)');
  }
  const { template, maxzoom } = await tileTemplate();
  await saveStyles();
  // 앱은 넉넉하게: 5,000장까지, 장소 주변 약 3km
  const opts = useAppMapCache() ? { maxTiles: APP_MAX_TILES, pad: 0.03 } : {};
  const { tiles, maxZoom } = planTiles(points, Math.min(14, maxzoom), opts);
  if (!tiles.length) throw new Error('위치가 등록된 장소가 없거나 범위가 너무 넓습니다.');

  let done = 0, failed = 0, i = 0;
  onProgress(0, tiles.length);
  async function worker() {
    while (i < tiles.length) {
      const [z, x, y] = tiles[i++];
      const url = template.replace('{z}', z).replace('{x}', x).replace('{y}', y);
      try {
        const res = await get(url);   // 웹: Service Worker 가 map-tiles 캐시에 저장 / 앱: map-cache.js 가 저장
        if (!res.ok) failed++;
      } catch { failed++; }
      onProgress(++done, tiles.length);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { total: tiles.length, failed, maxZoom };
}
