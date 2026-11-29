// =====================================================================
// 지도 이미지의 배경 "정보 줄이기" (순수 함수 + 모양 받기)
//  Positron 에서 건물 · 도로 이름 · 경계선 · 작은 지명을 뺌. 전철역 이름은 지도에 맡기지 않고
//  타일에서 읽어 직접 그림 (같은 역이 여러 번 나오거나 이름표에 가려지지 않게)
// =====================================================================
import { cachedFetch, useAppMapCache } from './map-cache.js';

export const REPORT_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const DROP_SOURCE = new Set(['building', 'boundary', 'transportation_name', 'aeroway']);
const DROP_ID = new Set(['label_other', 'waterway_line_label']);
const STATION_LAYER = 'report-stations';
const STATION_ZOOM = 12.5;

// 지도는 모양에서 쓰는 층만 타일에서 읽으므로, 역 지점을 읽을 수 있게 안 보이는 층을 하나 둠
export function lessStyle(style) {
  const layers = (style.layers || []).filter((l) => !DROP_SOURCE.has(l['source-layer']) && !DROP_ID.has(l.id));
  const source = layers.find((l) => l['source-layer'] === 'water')?.source;
  if (source) {
    layers.push({ id: STATION_LAYER, type: 'circle', source, 'source-layer': 'poi', minzoom: STATION_ZOOM,
      filter: ['==', ['get', 'class'], 'railway'], paint: { 'circle-radius': 0, 'circle-opacity': 0 } });
  }
  return { ...style, layers };
}

// 모양을 못 받으면 주소 그대로 (그 경우 snapshotMap 도 배경 없이 그림)
export async function reportStyle() {
  try {
    const res = useAppMapCache() ? await cachedFetch(REPORT_STYLE_URL) : await fetch(REPORT_STYLE_URL, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return REPORT_STYLE_URL;
    return lessStyle(await res.json());
  } catch { return REPORT_STYLE_URL; }
}

// 같은 역을 알아보는 이름: 공백 · 괄호 · 끝의 역/駅/Station 을 뗌
export const stationKey = (name) => String(name || '').normalize('NFKC').toLowerCase()
  .replace(/\(.*?\)/g, '').replace(/\s/g, '').replace(/(station|駅|역)$/, '');

// 타일의 지점들 → 역 이름마다 하나
export function pickStations(features) {
  const out = new Map();
  for (const f of features) {
    const p = f.properties || {};
    if (p.class !== 'railway' || !['station', 'subway'].includes(p.subclass)) continue;
    const name = p['name:ko'] || p['name:latin'] || p.name;
    const [lng, lat] = f.geometry?.coordinates || [];
    const key = stationKey(name);
    if (!key || out.has(key) || !Number.isFinite(lat)) continue;
    out.set(key, { name, key, lat, lng });
  }
  return [...out.values()];
}

// snapshotMap 의 collect: 화면에 그린 지도에서 역 지점을 읽음
export function stationsOf(gl) {
  const layer = gl.getLayer(STATION_LAYER);
  if (!layer || gl.getZoom() < STATION_ZOOM) return [];
  return pickStations(gl.querySourceFeatures(layer.source, { sourceLayer: 'poi' }));
}
