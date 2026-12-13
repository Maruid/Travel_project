import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import L from 'leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl, addProtocol, Map as GlMap } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { MAP_STYLE } from '../config.js';
import { mapSettings, styleUrlFor, fallbackUrl, themeStyle, resolveTone } from '../lib/map-theme.js';
import { currentScheme } from '../lib/app-theme.js';
import { esc } from '../lib/dom.js';
import { iconSvg, faName } from '../lib/icon-html.js';
import { registerMapCache, mapTransformRequest, toCacheUrl, useAppMapCache, cachedFetch } from '../lib/map-cache.js';
import { pickLabels } from '../lib/map-cluster.js';

setWorkerUrl(workerUrl);
registerMapCache(addProtocol);   // 안드로이드 앱만: 지도 요청을 기기 저장소로 (웹은 Service Worker)

const ATTRIBUTION = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

// OpenFreeMap 벡터 타일을 쓰는 Leaflet 지도 (키 없음, 출처 표기 필수)
export function createMap(el, { center = [37.5665, 126.978], zoom = 13, attribution = 'bottomleft' } = {}) {
  const map = L.map(el, { zoomControl: false, attributionControl: false }).setView(center, zoom);
  // 출처는 구석(기본 왼쪽 아래, 장소 탭은 오른쪽 위)의 작은 ⓘ 로 접어 두고, 누르면 펼침 (OpenFreeMap 출처 표기 의무)
  const attr = L.control.attribution({ position: attribution, prefix: false }).addTo(map);
  const attrEl = attr.getContainer();
  attrEl.classList.add('attr-fold');
  attrEl.title = '지도 출처';
  L.DomEvent.on(attrEl, 'click', (e) => {
    if (!attrEl.classList.contains('open')) { L.DomEvent.preventDefault(e); attrEl.classList.add('open'); }
  });
  map.on('click', () => attrEl.classList.remove('open'));
  // 터치 화면은 두 손가락으로 확대·축소하므로 버튼을 두지 않음 (지도를 가리지 않게)
  if (!window.matchMedia?.('(pointer: coarse)').matches) L.control.zoom({ position: 'topright' }).addTo(map);

  const gl = maplibreGL({ style: { version: 8, sources: {}, layers: [] }, attribution: ATTRIBUTION, transformRequest: mapTransformRequest }).addTo(map);
  const glMap = gl.getMaplibreMap();
  let removed = false; let turn = 0;
  // 지도 설정 적용. 끝나면 true(성공) · false(못 받음) · null(그 사이 다른 설정을 적용했거나 지도를 닫음)
  map.setTheme = async (chosen) => {
    const mine = ++turn;
    const settings = resolveTone(chosen, currentScheme());
    el.dataset.mapTone = settings.tone;
    const url = styleUrlFor(settings);
    // 모양 주소가 바뀌었거나 일시 장애면 다른 모양으로 대체
    for (const u of [url, fallbackUrl(url)]) {
      let style = null;
      try { style = await loadStyle(u); } catch { /* 다음 모양 */ }
      if (removed || mine !== turn) return null;
      if (style) { glMap.setStyle(themeStyle(style, settings), { diff: false }); return true; }
    }
    return false;
  };
  map.themeReady = map.setTheme(mapSettings());
  // 지도가 열린 채 앱 밝기가 바뀌면 '앱 따라가기' 지도도 바꿈
  const follow = () => {
    const saved = mapSettings();
    if (saved.tone === 'auto' && el.dataset.mapTone !== currentScheme()) map.setTheme(saved);
  };
  window.addEventListener('app:theme', follow);
  map.on('unload', () => { removed = true; window.removeEventListener('app:theme', follow); });
  return map;
}

// 지도 모양(style) 받기: 앱은 기기 저장소를 거치고, 웹은 Service Worker 가 저장. 받은 것은 다시 씀
const styleCache = new Map();
async function loadStyle(url) {
  if (!styleCache.has(url)) {
    const res = await (useAppMapCache() ? cachedFetch(url) : fetch(url));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    styleCache.set(url, await res.json());
  }
  return styleCache.get(url);
}

// 줌 단계별 마커 크기 (멀리서는 아이콘 없는 점, 가까이서는 아이콘 핀)
export function pinSize(zoom, { selected = false, anchor = false, visited = false } = {}) {
  if (zoom <= 13) return selected ? 30 : anchor ? 14 : visited ? 8 : 10;
  if (zoom <= 15) return selected ? 32 : anchor ? 24 : visited ? 16 : 20;
  return selected ? 34 : anchor ? 28 : visited ? 20 : 24;
}

const HIT = 32; // 손가락으로 누르기 쉬운 최소 터치 영역

// shape: 'round' | 'square'(숙소), ring: 테두리 색 (번호 핀이 숙소와 같은 장소일 때 등)
export function pinIcon({ color = '#38bdf8', icon = 'fa-location-dot', size = 28, pulse = false, faded = false, dot = false, label = '', shape = 'round', ring = null } = {}) {
  const safeColor = /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#38bdf8';
  const safeIcon = /^fa-[a-z0-9-]+$/.test(icon) ? icon : 'fa-location-dot';
  const box = Math.max(size, HIT);
  const iconPx = size >= 30 ? 18 : size >= 24 ? 16 : 12;
  const glow = faded || dot ? 'none' : `0 0 6px ${safeColor}66`;
  const radius = shape === 'square' ? '28%' : '9999px';
  const border = ring && /^#[0-9a-f]{3,8}$/i.test(ring) ? `2.5px solid ${ring}` : `${dot && size < 12 ? 1 : 1.5}px solid rgba(255,255,255,.75)`;
  const inner = label
    ? `<span style="font:800 ${size >= 26 ? 13 : size >= 22 ? 12 : 10}px/1 'Pretendard Variable',sans-serif">${esc(String(label))}</span>`
    : dot ? '' : `<span class="flex" style="width:${iconPx}px;height:${iconPx}px">${iconSvg(faName(safeIcon), 16, '!w-full !h-full')}</span>`;
  return L.divIcon({
    className: '',
    iconSize: [box, box],
    iconAnchor: [box / 2, box / 2],
    html: `
      <div class="flex items-center justify-center" style="width:${box}px;height:${box}px">
        <div class="relative flex items-center justify-center" style="width:${size}px;height:${size}px;${faded ? 'opacity:.35;filter:grayscale(1)' : ''}">
          ${pulse ? `<div class="absolute inset-0 rounded-full pulse-marker" style="background:${safeColor}"></div>` : ''}
          <div class="relative w-full h-full flex items-center justify-center text-on-color"
               style="border-radius:${radius};background:${safeColor};border:${border};box-shadow:0 1px 3px rgba(0,0,0,.45)${glow === 'none' ? '' : ',' + glow}">
            ${inner}
          </div>
        </div>
      </div>`,
  });
}

// 동선 지도(일정 탭 · AI 미리보기) 핀 크기: 번호가 늘 읽히도록 점으로 줄이지 않음
//  숙소는 번호 핀보다 10px 큰 사각형 → 번호 핀이 위에 겹쳐도 주황 테두리가 둘러 보임
export function routePinSize(zoom, { hotel = false } = {}) {
  const base = zoom <= 13 ? 20 : zoom <= 15 ? 24 : 28;
  return hotel ? base + 10 : base;
}
export const routeZoomBand = (z) => (z <= 13 ? 0 : z <= 15 ? 1 : 2);

// 선 가운데 진행 방향 화살표 (화면 좌표 기준 각도 → 확대해도 같음)
export function arrowIcon(map, from, to, color) {
  const a = map.project(from, 10); const b = map.project(to, 10);
  const deg = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
  const safe = /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#f43f5e';
  return L.divIcon({
    className: '', iconSize: [14, 14], iconAnchor: [7, 7],
    html: `<div style="width:14px;height:14px;transform:rotate(${deg}deg);display:flex;align-items:center;justify-content:center">
      <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 1.5 L10.5 6 L2 10.5 Z" fill="${safe}" stroke="rgba(0,0,0,.5)" stroke-width="1"/></svg></div>`,
  });
}

// 지출 지도 원: 아이콘 + 짧은 금액, 묶인 원은 아래에 장소 수
export function spendIcon({ color = '#38bdf8', icon = 'fa-receipt', size = 46, label = '', count = 1, selected = false } = {}) {
  const safeColor = /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#38bdf8';
  const safeIcon = /^fa-[a-z0-9-]+$/.test(icon) ? icon : 'fa-receipt';
  const font = size >= 52 ? 13 : size >= 46 ? 12 : 11;
  const ring = selected ? '3px solid #fff' : count > 1 ? '3px double rgba(255,255,255,.9)' : '1.5px solid rgba(255,255,255,.8)';
  return L.divIcon({
    className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
    html: `<div style="position:relative;width:${size}px;height:${size}px;border-radius:9999px;background:${safeColor};border:${ring};box-shadow:0 2px 6px rgba(0,0,0,.5)${selected ? `,0 0 0 5px ${safeColor}66` : ''};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:#0b1020">
      ${iconSvg(faName(safeIcon), 16)}
      <span style="font:900 ${font}px/1 'Pretendard Variable',sans-serif;white-space:nowrap">${esc(String(label))}</span>
      ${count > 1 ? `<span style="position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);padding:1px 6px;border-radius:9999px;background:#0f172a;color:#fff;border:1px solid rgba(255,255,255,.4);font:700 10px/1.3 'Pretendard Variable',sans-serif;white-space:nowrap">${Number(count)}곳</span>` : ''}
    </div>`,
  });
}

// 참고용 이름표 (명소 · 기준점): 지도 글자가 현지어 · 영어라 위치를 가늠하기 쉽게
//  누를 수 없음 → 이름표 위를 눌러도 지도에 핀이 찍힘. 겹치면 이름은 감추고 점만
//  items: [{ name, lat, lng, anchor }]
export function addLandmarks(map, items) {
  const layer = L.layerGroup().addTo(map);
  const draw = () => {
    layer.clearLayers();
    const bounds = map.getBounds().pad(0.1);
    const c = map.latLngToContainerPoint(map.getCenter());
    const seen = items.filter((x) => bounds.contains([x.lat, x.lng]))
      .map((x) => ({ x, pt: map.latLngToContainerPoint([x.lat, x.lng]) }))
      // 기준점 먼저, 그다음 화면 가운데에 가까운 것
      .sort((a, b) => Number(!!b.x.anchor) - Number(!!a.x.anchor) || a.pt.distanceTo(c) - b.pt.distanceTo(c));
    const named = pickLabels(seen.map((s) => s.pt));
    seen.forEach((s, i) => {
      const clr = s.x.anchor ? '#fb923c' : '#c084fc';
      L.marker([s.x.lat, s.x.lng], {
        interactive: false, keyboard: false, zIndexOffset: -500,
        icon: L.divIcon({
          className: 'landmark-mark', iconSize: [0, 0], iconAnchor: [0, 0],
          html: `<div style="position:absolute;left:-12px;top:-12px;width:24px;height:24px;border-radius:${s.x.anchor ? '28%' : '9999px'};background:${clr};border:1.5px solid #fff;display:flex;align-items:center;justify-content:center;color:#0b1020;pointer-events:none">
            ${iconSvg(s.x.anchor ? 'hotel' : 'landmark', 16)}</div>
            ${named.has(i) ? `<span style="position:absolute;left:0;top:13px;transform:translateX(-50%);max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:1px 6px;border-radius:6px;background:rgba(6,9,17,.9);border:1px solid ${clr};color:#fff;font:700 11px/1.4 'Pretendard Variable',sans-serif;pointer-events:none">${esc(String(s.x.name || ''))}</span>` : ''}`,
        }),
      }).addTo(layer);
    });
  };
  map.on('zoomend moveend', draw);
  draw();
  return () => { map.off('zoomend moveend', draw); layer.remove(); };
}

export function draggablePin(map, latlng, onMove) {
  const marker = L.marker(latlng, { draggable: true, icon: pinIcon({ color: '#00f2fe', icon: 'fa-crosshairs', size: 32, pulse: true }) }).addTo(map);
  marker.on('dragend', () => onMove(marker.getLatLng()));
  return marker;
}

// 이미지로 저장할 지도 배경: 화면 밖에 그린 뒤 캔버스로 복사
//  view: { lat, lng, zoom(MapLibre 기준) }. → { canvas, partial, extra } 또는 null (시간 초과 · WebGL 불가 · 지도 못 받음)
//  collect(gl): 지도를 지우기 전에 읽어 갈 것 (역 이름 등) → extra
export function snapshotMap(view, width, height, { pixelRatio = 2, timeout = 15000, style = MAP_STYLE, collect = null } = {}) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;pointer-events:none`;
    document.body.appendChild(el);
    let gl = null; let done = false; let partial = false; let timer = 0;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      let out = null;
      if (ok && gl) {
        try {
          const src = gl.getCanvas();
          const canvas = document.createElement('canvas');
          canvas.width = width * pixelRatio; canvas.height = height * pixelRatio;
          canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
          let extra = null;
          try { extra = collect?.(gl) ?? null; } catch { /* 없이 그림 */ }
          out = { canvas, partial, extra };
        } catch { out = null; }
      }
      try { gl?.remove(); } catch { /* 무시 */ }
      el.remove();
      resolve(out);
    };
    try {
      gl = new GlMap({
        container: el, style: useAppMapCache() ? (typeof style === 'string' && toCacheUrl(style)) || style : style, center: [view.lng, view.lat], zoom: view.zoom,
        interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio,
        canvasContextAttributes: { preserveDrawingBuffer: true }, transformRequest: mapTransformRequest,
      });
    } catch { finish(false); return; }
    timer = setTimeout(() => finish(false), timeout);
    let styled = false;
    gl.once('style.load', () => { styled = true; });
    // 지도 모양(style)부터 못 받으면 기다리지 않음. 타일 일부 실패는 '일부 비어 있음'
    gl.on('error', () => { partial = true; if (!styled) setTimeout(() => { if (!styled) finish(false); }, 1500); });
    gl.once('idle', () => finish(gl.isStyleLoaded() !== false));
  });
}

export { L, esc };
