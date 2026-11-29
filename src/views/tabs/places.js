import { html, raw, setHTML, delegate, formValues, $, esc } from '../../lib/dom.js';
// 지도 라이브러리(MapLibre, 약 1.2MB)는 따로 불러옴: 장소 리스트를 먼저 보여주고 지도는 준비되는 대로 붙임
let L = null; let createMap = null; let pinIcon = null; let pinSize = null; let draggablePin = null;
let mapLibPromise = null;
export function loadMapLib() {
  if (!mapLibPromise) {
    mapLibPromise = import('../../components/map.js').then((m) => {
      ({ L, createMap, pinIcon, pinSize, draggablePin } = m);
      return m;
    }).catch((e) => { mapLibPromise = null; throw e; });
  }
  return mapLibPromise;
}
import { expenseCatOf } from '../../lib/expense-view.js';
import { openSheet, closeSheet, toast, emptyCard, confirmAction } from '../../components/ui.js';
import { changedFields, placeLinkFields, fitMapsUrl, isLongMapsUrl, MAPS_URL_MAX } from '../../lib/patch.js';
import { walkInfo, priceRange, priceInHome, distanceKm, money } from '../../lib/format.js';
import { isCurrencyCode } from '../../lib/currency.js';
import { lookupMapsLink, geocode, currentPosition, enrichPlace } from '../../lib/place-lookup.js';
import { progressTicker, timingText, sourceLabel } from '../../lib/ai-stream.js';
import { isGoogleMapsUrl } from '../../lib/maps-link.js';
import { takePendingShare } from '../../lib/share-in.js';
import { color, icon } from '../../lib/safe.js';
import { splitScroll, sheetTakesGesture, sheetMaxOff, sheetCardOff, releaseVelocity } from '../../lib/sheet-scroll.js';
import { linkedPlaceIds } from '../../lib/place-link.js';
import { navigate } from '../../router.js';
import {
  fetchPlaceDetails, googleColumns, googleFromPlace, mergeIntoExisting, todayIndexMondayFirst, STATUS_TEXT, REVIEW_DISTANCE_M,
  geoReviewOf, geoReviewList, distanceText,
} from '../../lib/google-place.js';
import { getPref, setPref, getPrefStr, setPrefStr, PREF_MAP_COLLAPSED, PREF_ANCHOR_NEAR_SORT, PREF_PLACE_SORT, PREF_MAP_SIZE, PREF_HIDE_VISITED, PREF_PLACE_FILTER } from '../../lib/prefs.js';
import { openPicker, placeItem } from '../../components/picker.js';
import { parseFilter, filterToString, activeCount, pruneFilter, passesFilter, searchPlaces, groupCategories, EMPTY_FILTER } from '../../lib/place-filter.js';
import { hoursStatus } from '../../lib/hours.js';
import { checkEnrich } from '../../lib/enrich-check.js';
import { todayIn, dateRange, dayLabel } from '../../lib/format.js';
import { toZoned, fromZoned } from '../../lib/zoned-time.js';

// 지도 높이 세 단계 (장소 탭 높이 대비 %)
// 지도 높이: 기본 높이(%)는 손잡이로 끌어 정하고 기기에 기억. 지도는 크기가 그대로이고
//   목록 판이 손가락을 따라 지도 위로 올라옴(작은 지도 140px 만 남을 때까지).
//   카드를 고르거나 목록 맨 위에서 더 내리거나 손잡이를 누르면 판이 내려감
const MAP_DEFAULT_PCT = 45;
const MAP_COMPACT_PX = 140;
const FILTER_ROW_PX = 36;   // 지도 위 필터 버튼이 차지하는 높이
const OLD_SIZES = { s: 30, m: 45, l: 70 };   // 예전 설정값(작게 · 기본 · 크게) 읽기
function readMapPct(v) {
  if (OLD_SIZES[v]) return OLD_SIZES[v];
  const n = Number(v);
  return Number.isFinite(n) && n >= 18 && n <= 80 ? n : MAP_DEFAULT_PCT;
}
const PREF_LIST_MODE = 'places:listMode';    // 'compact' 간단히 · 그 밖은 자세히
import { SORTS, sortRows, nextSort, parseSort, sortToString } from '../../lib/place-sort.js';

const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : null);

export function googleMapsHref(p) {
  const direct = safeUrl(p.maps_url);
  if (direct) return direct;
  const q = p.map_query || (p.lat != null ? `${p.lat},${p.lng}` : p.name);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

// AI 결과의 근거: 읽은 페이지 목록 · AI 가 검색한 말 · 단계별 시간 (정보 채우기와 추천에서 같이 씀)
export function aiEvidence(r) {
  const t = timingText(r.timings);
  return html`
    ${r.queries?.length ? html`<p class="text-soft"><span class="text-muted">AI가 검색한 말:</span> ${r.queries.join(' · ')}</p>` : ''}
    ${r.sources?.length ? html`
      <div class="space-y-0.5">
        <p class="text-muted">참고한 페이지</p>
        ${r.sources.map((s) => html`
          <a href="${s.uri}" target="_blank" rel="noopener" class="flex items-center justify-between gap-2 px-2 py-1 rounded bg-page/60 text-ai-200">
            <span class="truncate">${sourceLabel(s)}</span><span class="flex-shrink-0 text-[9px] text-muted">열기 <i class="fa-solid fa-arrow-up-right-from-square"></i></span></a>`)}
      </div>` : ''}
    ${t ? html`<p class="text-faint">${t}</p>` : ''}`;
}

// 뱃지: 이모지가 들어가도 높이가 같도록 고정 높이 + 가운데 정렬
const BADGE = 'inline-flex items-center gap-0.5 h-[18px] px-1.5 rounded border text-[9px] font-bold leading-none whitespace-nowrap';
const BADGE_COLLAPSED_MAX = 3;   // 접힌 카드에서 보이는 뱃지 수 (나머지는 +N, 펼치면 전부)

// 영업 상태 뱃지 색
const HOURS_CLS = {
  open: 'bg-ok-500/15 text-ok-300 border-ok-500/40',
  closing: 'bg-warn-500/20 text-warn-200 border-warn-500/50',
  before: 'bg-raised/60 text-soft border-line/10',
  closed_now: 'bg-raised/60 text-muted border-line/10',
  closed_today: 'bg-danger-500/20 text-danger-300 border-danger-500/40',
};

export function placeBadges(p, cat, tz) {
  const out = [];
  // 영업 상태 (구글 영업시간이 있는 곳만, 여행지 시간 기준)
  const hs = tz ? hoursStatus(p.opening_hours, tz) : null;
  if (hs) out.push(html`<span class="${BADGE} ${HOURS_CLS[hs.state]}"><i class="fa-solid fa-clock text-[8px]"></i>${hs.text}</span>`);
  if (p.visited_at) out.push(html`<span class="${BADGE} bg-ok-500/20 text-ok-200 border-ok-500/40"><i class="fa-solid fa-check text-[8px]"></i>다녀옴</span>`);
  if (cat) out.push(html`<span class="${BADGE}" style="color:${color(cat.color)};border-color:${color(cat.color)}66"><i class="fa-solid ${icon(cat.icon)} text-[8px]"></i>${cat.name}</span>`);
  if (p.warn_badge) out.push(html`<span class="${BADGE} bg-danger-500/20 text-danger-300 border-danger-500/40">⚠️ ${p.warn_badge}</span>`);
  if (p.is_anchor) out.push(html`<span class="${BADGE} bg-warn-500/20 text-warn-300 border-warn-500/30">기준점</span>`);
  if (p.source) out.push(html`<span class="${BADGE} bg-ai-500/20 text-ai-300 border-ai-500/30">📺 ${p.source}</span>`);
  return out;
}

// 전체 보기 범위: 기준점(없으면 지도 중심)에서 이 거리 안의 장소만
const FIT_RADIUS_KM = 50;

// 확대 규칙 (한 곳에서 관리)
const ZOOM_ANCHOR = 15;   // 기준점 · 내 위치 · 기준점으로 초기화: 반경 약 1km
const ZOOM_SELECT = 16;   // 카드·핀 선택: 이보다 멀면 16까지 확대, 이미 더 확대했으면 유지
const DOT_ZOOM = 13;      // 이보다 멀리 보면 핀을 아이콘 없는 점으로
// 핀 크기 단계: ≤13 점 · 14~15 중간 · 16+ 크게 (pinSize 와 같은 경계)
const zoomBand = (z) => (z <= 13 ? 0 : z <= 15 ? 1 : 2);

export function mount(root, store) {
  const state = {
    filter: parseFilter(getPrefStr(PREF_PLACE_FILTER), { hideVisited: getPref(PREF_HIDE_VISITED) }),
    anchorId: null,        // 기준점 place id 또는 'gps'
    gps: null,
    sort: parseSort(getPrefStr(PREF_PLACE_SORT)),   // { key: distance|rating|price, dir: asc|desc }
    selectedId: null,
    collapsed: getPref(PREF_MAP_COLLAPSED),
    mapPct: readMapPct(getPrefStr(PREF_MAP_SIZE)),
    mapCard: false,        // 지도 보기 카드: 선택한 카드가 다 안 들어갈 만큼 지도가 크면 헤더 없이 그 카드만
    compactList: getPrefStr(PREF_LIST_MODE) === 'compact',
    resetNext: 'all',      // 초기화 버튼이 다음에 할 동작: 'all'(전체 보기) ↔ 'anchor'(기준점)
  };

  setHTML(root, html`
    <div id="map-wrap" class="absolute inset-x-0 top-0 z-0 isolate" style="height:${state.mapPct}%">
      <div id="map-loading" class="absolute inset-0 flex items-center justify-center text-[11px] text-faint">
        <i class="fa-solid fa-map mr-1.5"></i>지도 불러오는 중...</div>
      <div id="map" class="w-full h-full z-10"></div>
      <!-- 기준점: 작은 버튼 하나 → 고르기 창 -->
      <button data-action="anchor-pick" class="absolute top-2 left-2 z-20 max-w-[60%] h-8 pl-2.5 pr-2 rounded-full glass-card bg-page/85 border border-line/20 flex items-center gap-1 text-[11px] text-title font-bold" aria-label="거리 기준점">
        <i class="fa-solid fa-location-dot text-brand text-[10px]"></i>
        <span id="anchor-label" class="truncate">기준점</span>
        <i class="fa-solid fa-caret-down text-muted text-[10px]"></i>
      </button>
      <!-- 지도 보기 카드에서만: 목록 헤더의 필터 버튼이 같은 모양으로 판 바로 위(왼쪽)에. 바탕은 목록과 같은 색 -->
      <div id="map-filter" class="hidden absolute bottom-2 left-3 z-20 rounded-lg bg-page">
        <button data-action="filter" id="btn-map-filter"></button>
      </div>
      <!-- 내 위치 · 초기화: 오른쪽 아래 세로로 -->
      <div id="map-tools" class="absolute bottom-2 right-2 z-20 flex flex-col gap-1.5">
        <button data-action="gps" class="w-9 h-9 rounded-full glass-card bg-page/85 flex items-center justify-center text-brand border border-brand/40" title="내 위치">
          <i class="fa-solid fa-location-crosshairs text-sm"></i>
        </button>
        <button data-action="reset-view" id="btn-reset-view" class="w-9 h-9 rounded-full glass-card bg-page/85 flex items-center justify-center text-body border border-line/20"></button>
      </div>
    </div>
    <!-- 목록 판: 지도 위로 손가락을 따라 올라옴 (transform 만 바뀌어서 지도를 다시 그리지 않음) -->
    <div id="list-sheet" class="absolute inset-x-0 z-10 flex flex-col bg-page rounded-t-2xl border-t border-line/10 shadow-[0_-8px_24px_rgba(0,0,0,0.45)] will-change-transform">
    <!-- 손잡이: 끌면 지도 기본 높이를 바꾸고, 누르면 판 올리기 ↔ 내리기. 왼쪽은 목록 보기 방식 -->
    <div id="map-handle" class="relative h-6 flex-shrink-0 flex items-center justify-center rounded-t-2xl touch-none select-none cursor-row-resize">
      <span class="w-10 h-1 rounded-full bg-dim"></span>
      <button data-action="list-mode" class="list-mode-btn absolute left-2 h-5 px-2 rounded-md text-[10px] font-bold"></button>
      <button data-action="toggle-map" class="absolute right-2 h-5 px-2 rounded-md text-[10px] text-muted font-bold"><i class="fa-solid fa-chevron-up mr-0.5"></i>접기</button>
    </div>
    <div id="map-bar" class="hidden relative w-full h-9 flex-shrink-0 border-b border-line/10">
      <button data-action="toggle-map" class="w-full h-full px-[4.75rem] flex items-center justify-center gap-2 text-[11px] text-soft font-bold">
        <i class="fa-solid fa-map text-brand flex-shrink-0"></i><span id="map-bar-text" class="min-w-0 truncate">지도 펼치기</span><i class="fa-solid fa-chevron-down flex-shrink-0"></i>
      </button>
      <button data-action="list-mode" class="list-mode-btn absolute left-2 top-2 h-5 px-2 rounded-md text-[10px] font-bold"></button>
    </div>

    <div id="sheet-head" class="flex-shrink-0 px-3 pt-1">
      <!-- 한 줄 툴바: [필터] [정렬 칩 (좁으면 이 부분만 옆으로 밀림)] [AI] [+] -->
      <div class="flex items-center gap-1.5 text-xs py-1 mb-1 flex-shrink-0 min-w-0">
        <button data-action="filter" id="btn-filter" class="flex-shrink-0 h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1"></button>
        <div id="sort-chips" class="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar"></div>
        <button data-action="recommend" title="AI 추천" class="flex-shrink-0 w-7 h-7 rounded-lg bg-ai-500/20 text-ai-200 border border-ai-400/40 text-[11px]"><i class="fa-solid fa-wand-magic-sparkles"></i></button>
        <button data-action="add" title="장소 추가" class="flex-shrink-0 w-7 h-7 rounded-lg bg-brand text-on-brand text-xs font-black"><i class="fa-solid fa-plus"></i></button>
      </div>
      <div id="filter-chips" class="hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 flex-shrink-0"></div>
      <button data-action="geo-review" id="geo-banner" class="hidden w-full mb-1.5 px-3 h-8 flex-shrink-0 rounded-xl bg-warn-500/10 border border-warn-500/30 text-[11px] text-warn-200 font-bold flex items-center justify-between">
        <span><i class="fa-solid fa-location-dot mr-1"></i><span id="geo-banner-text"></span></span><span class="text-warn-300">검토 <i class="fa-solid fa-chevron-right text-[9px]"></i></span>
      </button>
    </div>
    <div id="place-scroll" class="relative flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-3 pb-3">
      <div id="place-list" class="space-y-1.5"></div>
    </div>
    </div>
  `);

  // 장소 탭은 화면 높이에 맞춘 고정 레이아웃: 위는 지도, 아래 리스트만 스크롤
  //  (헤더와 하단 탭바 높이를 빼서 꽉 채움)
  const prevStyle = { height: root.style.height, paddingBottom: root.style.paddingBottom, flex: root.style.flex, position: root.style.position, overflow: root.style.overflow };
  const fitHeight = () => {
    const headerH = document.querySelector('header')?.offsetHeight || 44;
    const navH = document.querySelector('nav')?.offsetHeight || 56;   // 하단 탭바 (아이폰 홈 바 영역 포함)
    root.style.height = `calc(100dvh - ${headerH}px - ${navH}px)`;
    root.style.paddingBottom = '0';
    root.style.flex = 'none';   // 부모의 flex-1 로 늘어나 하단 탭바 뒤로 리스트가 숨지 않도록
    root.style.position = 'relative';   // 지도 · 목록 판을 겹쳐 놓음
    root.style.overflow = 'hidden';
  };
  fitHeight();
  const onResize = () => { fitHeight(); layoutSheet(); map?.invalidateSize(); };
  window.addEventListener('resize', onResize);

  // ---------- 지도 (라이브러리가 준비되면 생성. 그 전에는 map = null 이고 리스트만 동작) ----------
  let map = null;
  let markerLayer = null;
  let gpsMarker = null;
  let destroyed = false;

  function initMap() {
    if (destroyed || map) return;
    const anchors0 = store.list('places').filter((p) => p.is_anchor && p.lat != null);
    const withCoords0 = store.list('places').filter((p) => p.lat != null);
    const a = anchorPoint();
    const start = a || anchors0[0] || withCoords0[0];
    map = createMap($('#map', root), { center: start ? [start.lat, start.lng] : undefined, zoom: start ? 14 : 3 });
    markerLayer = L.layerGroup().addTo(map);
    $('#map-loading', root)?.remove();
    setTimeout(() => map?.invalidateSize(), 100);
    // 지도의 빈 곳을 누르면 선택 해제 (핀 클릭은 지도로 전달되지 않음)
    map.on('click', () => { if (state.selectedId) select(null); });
    // 지도를 움직인 뒤 기준점 목록 순서 갱신 (목록을 열어둔 중에는 건드리지 않음)
    map.on('moveend', () => {
      if (getPref(PREF_ANCHOR_NEAR_SORT)) renderAnchorSelect();
    });
    // 확대 단계가 바뀔 때만 핀 크기를 다시 그림 (점 ↔ 아이콘 핀)
    let lastZoomBand = zoomBand(map.getZoom());
    map.on('zoomend', () => {
      const band = zoomBand(map.getZoom());
      if (band !== lastZoomBand) { lastZoomBand = band; renderMarkers(filtered()); }
    });
    drawGps();
    renderMarkers(filtered());
    const sel = state.selectedId && store.get('places', state.selectedId);
    if (sel?.lat != null) map.setView([sel.lat, sel.lng], ZOOM_SELECT);
  }

  function drawGps() {
    if (!map || !state.gps) return;
    gpsMarker?.remove();
    gpsMarker = L.marker([state.gps.lat, state.gps.lng], {
      icon: L.divIcon({ className: '', iconSize: [16, 16], iconAnchor: [8, 8],
        html: '<div class="w-4 h-4 rounded-full bg-brand border-2 border-on-color shadow-[0_0_12px_var(--color-brand)]"></div>' }),
    }).addTo(map);
  }

  function anchorPoint() {
    if (state.anchorId === 'gps') return state.gps;
    const p = store.get('places', state.anchorId);
    return p && p.lat != null ? { lat: p.lat, lng: p.lng, name: p.name } : null;
  }

  function filtered() {
    const from = anchorPoint();
    let rows = store.list('places').map((p) => ({ p, walk: walkInfo(from, p), cat: store.category(p.category_id) }));
    // 선택한 장소는 필터에 걸려도 보여줌 (검색으로 찾아 간 경우)
    const likedIds = likedSet();
    rows = rows.filter((r) => r.p.id === state.selectedId || passesFilter(r.p, state.filter, { likedIds }));
    return sortRows(rows, state.sort);
  }

  // 기준점 목록: 설정에서 켜면 "지금 지도 중심에서 가까운 순" (여러 도시를 도는 여행용)
  function anchorList() {
    let anchors = store.list('places').filter((p) => p.is_anchor && p.lat != null);
    if (map && getPref(PREF_ANCHOR_NEAR_SORT) && anchors.length > 1) {
      const c = map.getCenter();
      const center = { lat: c.lat, lng: c.lng };
      anchors = anchors.map((a) => ({ a, d: walkInfo(center, a).meters })).sort((x, y) => x.d - y.d).map((x) => x.a);
    }
    return anchors;
  }
  function renderAnchorSelect() {
    const anchors = anchorList();
    if (state.anchorId == null && anchors[0]) state.anchorId = anchors[0].id;
    const cur = state.anchorId === 'gps' ? '내 위치' : anchors.find((a) => a.id === state.anchorId)?.name;
    $('#anchor-label', root).textContent = cur || '기준점 없음';
  }
  function chooseAnchor(v) {
    if (v === 'gps') { locate(); return; }
    state.anchorId = v || null;
    const a = anchorPoint();
    if (a && !state.collapsed) map?.flyTo([a.lat, a.lng], ZOOM_ANCHOR, { duration: 0.6 });
    state.resetNext = 'all';
    renderResetButton();
    update();
  }
  function openAnchorPicker() {
    const anchors = anchorList();
    const c = map?.getCenter();
    const near = map && getPref(PREF_ANCHOR_NEAR_SORT) && anchors.length > 1;
    openPicker({
      title: '거리 기준점',
      selected: state.anchorId,
      top: [{ id: 'gps', title: '내 위치 (GPS)', sub: '지금 있는 곳에서 거리 계산', icon: 'fa-location-crosshairs', color: '#22d3ee' }],
      sections: [{
        label: near ? '기준점 · 지금 지도 중심에서 가까운 순' : '기준점',
        items: anchors.map((a) => placeItem(store, a, c ? { sub: [store.category(a.category_id)?.name, `지도 중심에서 ${walkInfo({ lat: c.lat, lng: c.lng }, a).text || ''}`].filter(Boolean).join(' · ') } : {})),
      }],
      categories: store.categories(),
      emptyText: '기준점이 없어요. 장소 상세에서 [거리 계산 기준점으로 지정]을 누르세요.',
      onPick: chooseAnchor,
    });
  }

  // 한 명이라도 찜한 장소 id
  function likedSet() { return new Set(store.likeMap().keys()); }

  // 필터 버튼 + 켜진 조건 칩 줄 (조건이 있을 때만)
  function renderFilterBar() {
    const valid = new Set(store.categories().map((c) => c.id));
    const pruned = pruneFilter(state.filter, valid);
    if (pruned !== state.filter) saveFilter(pruned);
    const f = state.filter;
    const n = activeCount(f);
    const btn = $('#btn-filter', root);
    btn.className = `flex-shrink-0 h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 ${n ? 'bg-brand/15 text-brand border border-brand/50' : 'glass-card text-soft'}`;
    const onMap = $('#btn-map-filter', root);
    onMap.className = btn.className;
    setHTML(btn, html`<i class="fa-solid fa-sliders text-[10px]"></i>필터${n ? html` · ${n}` : ''}`);
    setHTML(onMap, html`<i class="fa-solid fa-sliders text-[10px]"></i>필터${n ? html` · ${n}` : ''}`);
    $('#map-filter', root).classList.toggle('hidden', !state.mapCard);
    const bar = $('#filter-chips', root);
    bar.classList.toggle('hidden', !n);
    if (!n) { setHTML(bar, html``); return; }
    const chip = 'flex-shrink-0 h-6 pl-2 pr-1.5 rounded-full text-[10px] font-bold flex items-center gap-1 bg-field border border-line/15 text-body';
    setHTML(bar, html`
      ${f.cats.map((id) => { const c = store.category(id); return c ? html`
        <button data-action="filter-off" data-cat="${id}" class="${chip}"><i class="fa-solid ${icon(c.icon)} text-[9px]" style="color:${color(c.color)}"></i>${c.name}<i class="fa-solid fa-xmark text-[9px] text-muted ml-0.5"></i></button>` : ''; })}
      ${f.hideVisited ? html`<button data-action="filter-off" data-key="hideVisited" class="${chip}"><i class="fa-solid fa-check text-[9px] text-ok-300"></i>안 간 곳만<i class="fa-solid fa-xmark text-[9px] text-muted ml-0.5"></i></button>` : ''}
      ${f.onlyVisited ? html`<button data-action="filter-off" data-key="onlyVisited" class="${chip}"><i class="fa-solid fa-circle-check text-[9px] text-ok-300"></i>다녀온 곳만<i class="fa-solid fa-xmark text-[9px] text-muted ml-0.5"></i></button>` : ''}
      ${f.liked ? html`<button data-action="filter-off" data-key="liked" class="${chip}"><i class="fa-solid fa-heart text-[9px] text-danger-400"></i>찜한 곳<i class="fa-solid fa-xmark text-[9px] text-muted ml-0.5"></i></button>` : ''}
      <button data-action="filter-clear" class="flex-shrink-0 h-6 px-2 text-[10px] text-muted underline underline-offset-2">모두 해제</button>`);
  }

  function saveFilter(f) {
    state.filter = f;
    setPrefStr(PREF_PLACE_FILTER, filterToString(f));
    setPref(PREF_HIDE_VISITED, f.hideVisited);
  }
  function setFilter(f) {
    saveFilter(f);
    update();
    $('#place-scroll', root).scrollTop = 0;
  }

  // 필터 창: 위에 이름 검색, 아래 종류별 카테고리 (여러 개 선택) · 안 간 곳만 / 다녀온 곳만 · 찜
  function openFilterSheet() {
    openSheet(html`<div id="filter-sheet"></div>`, (el) => {
      let q = '';
      let timer = null;
      const body = $('#filter-sheet', el);
      const draw = () => {
        const places = store.list('places');
        const f = state.filter;
        const likedIds = likedSet();
        const shown = places.filter((p) => passesFilter(p, f, { likedIds })).length;
        const { groups, uncategorized } = groupCategories(store.categories(), places);
        const hasVisited = places.some((p) => p.visited_at);
        const on = 'bg-brand text-on-brand border-brand font-bold';
        const off = 'bg-field/80 text-body border-line/10';
        setHTML($('#fs-head', body), html`
          <div class="flex items-center justify-between mb-2.5">
            <h3 class="text-sm font-black text-strong">필터 <span class="text-brand">${shown}</span><span class="text-muted font-bold text-xs"> / ${places.length}곳</span></h3>
            ${activeCount(f) ? html`<button data-fs="clear" class="text-[11px] text-muted underline underline-offset-2">모두 해제</button>` : ''}
          </div>`);
        setHTML($('#fs-body', body), html`
          <div class="grid grid-cols-3 gap-1.5 mb-3">
            <button data-fs="hideVisited" ${hasVisited || f.hideVisited ? '' : 'disabled'} class="h-9 rounded-xl border text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-40 ${f.hideVisited ? on : off}">
              <i class="fa-solid fa-check text-[10px]"></i>안 간 곳만</button>
            <button data-fs="onlyVisited" ${hasVisited || f.onlyVisited ? '' : 'disabled'} class="h-9 rounded-xl border text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-40 ${f.onlyVisited ? on : off}">
              <i class="fa-solid fa-circle-check text-[10px]"></i>다녀온 곳만</button>
            <button data-fs="liked" ${likedIds.size || f.liked ? '' : 'disabled'} class="h-9 rounded-xl border text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-40 ${f.liked ? on : off}">
              <i class="fa-solid fa-heart text-[10px] ${f.liked ? '' : 'text-danger-400'}"></i>찜한 곳 <span class="text-[10px] ${f.liked ? 'text-on-brand/70' : 'text-faint'}">${likedIds.size}</span></button>
          </div>
          ${groups.length ? html`<p class="text-[10px] text-muted mb-1.5">카테고리 <span class="text-faint">· 여러 개 고를 수 있어요</span></p>` : ''}
          <div class="space-y-2.5">
            ${groups.map((g) => html`
              <div>
                <p class="text-[10px] font-bold text-faint mb-1">${g.label}</p>
                <div class="flex flex-wrap gap-1.5">
                  ${g.cats.map((c) => { const sel = f.cats.includes(c.id); return html`
                    <button data-fs="cat" data-id="${c.id}" class="h-8 px-2.5 rounded-full border text-[11px] flex items-center gap-1 ${sel ? on : off}">
                      <i class="fa-solid ${icon(c.icon)} text-[10px]" style="color:${sel ? 'inherit' : color(c.color)}"></i>${c.name}
                      <span class="${sel ? 'text-on-brand/70' : 'text-faint'} text-[10px]">${c.count}</span></button>`; })}
                </div>
              </div>`)}
            ${uncategorized ? html`<p class="text-[10px] text-faint">카테고리 없는 장소 ${uncategorized}곳은 카테고리를 고르면 숨겨져요.</p>` : ''}
          </div>`);
      };
      const drawResults = () => {
        const box = $('#fs-results', body);
        const hits = searchPlaces(store.list('places'), q, 12);
        if (!q.trim()) { setHTML(box, html``); box.classList.add('hidden'); return; }
        box.classList.remove('hidden');
        setHTML(box, hits.length ? html`${hits.map((p) => { const c = store.category(p.category_id); const hidden = !passesFilter(p, state.filter, { likedIds: likedSet() }); return html`
          <button data-fs="jump" data-id="${p.id}" class="w-full text-left px-2.5 py-2 rounded-xl bg-field/70 border border-line/10 flex items-center gap-2">
            <i class="fa-solid ${icon(c?.icon)} text-[11px] w-4 text-center" style="color:${color(c?.color)}"></i>
            <span class="flex-1 min-w-0">
              <span class="block text-xs font-bold text-strong truncate">${p.name}</span>
              <span class="block text-[10px] text-muted truncate">${[p.zone, p.signature].filter(Boolean).join(' · ')}</span>
            </span>
            ${hidden ? html`<span class="text-[9px] text-warn-300 flex-shrink-0">필터로 숨김</span>` : ''}
            ${p.visited_at ? html`<i class="fa-solid fa-check text-[10px] text-ok-400 flex-shrink-0"></i>` : ''}
          </button>`; })}` : html`<p class="text-[11px] text-faint text-center py-2">'${q.trim()}' 에 맞는 장소가 없어요.</p>`);
      };
      setHTML(body, html`
        <div id="fs-head"></div>
        <div class="relative mb-2">
          <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-faint"></i>
          <input id="fs-q" type="search" class="input pl-8" placeholder="이름 · 동네 · 대표 메뉴 검색" autocomplete="off" enterkeyhint="search">
        </div>
        <div id="fs-results" class="hidden space-y-1.5 mb-3 max-h-[40vh] overflow-y-auto no-scrollbar"></div>
        <div id="fs-body"></div>`);
      draw();
      const input = $('#fs-q', body);
      input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => { q = input.value; drawResults(); }, 150);
      });
      body.addEventListener('click', (e) => {
        const b = e.target.closest('[data-fs]');
        if (!b || b.disabled) return;
        const f = state.filter;
        const act = b.dataset.fs;
        if (act === 'jump') {
          const id = b.dataset.id;
          closeSheet();
          if (state.collapsed && store.get('places', id)?.lat != null) setCollapsed(false);
          select(id);
          return;
        }
        if (act === 'clear') setFilter({ ...EMPTY_FILTER, cats: [] });
        else if (act === 'hideVisited') setFilter({ ...f, hideVisited: !f.hideVisited, onlyVisited: false });
        else if (act === 'onlyVisited') setFilter({ ...f, onlyVisited: !f.onlyVisited, hideVisited: false });
        else if (act === 'liked') setFilter({ ...f, liked: !f.liked });
        else if (act === 'cat') {
          const id = b.dataset.id;
          setFilter({ ...f, cats: f.cats.includes(id) ? f.cats.filter((x) => x !== id) : [...f.cats, id] });
        }
        draw();
        if (q) drawResults();
      });
      // 닫으면 검색어는 비움 (다음에 열 때 빈 칸)
      return () => clearTimeout(timer);
    });
  }

  function renderMarkers(rows) {
    if (!markerLayer) return;
    markerLayer.clearLayers();
    const zoom = map.getZoom();
    const dot = zoom <= DOT_ZOOM;
    for (const { p, cat } of rows) {
      if (p.lat == null) continue;
      const selected = p.id === state.selectedId;
      const visited = !!p.visited_at && !selected && !state.filter.onlyVisited;   // 다녀온 곳: 흐리고 작게, 다른 핀 아래로 (다녀온 곳만 볼 때는 그대로)
      const anchor = !!p.is_anchor;
      const size = pinSize(zoom, { selected, anchor, visited });
      const m = L.marker([p.lat, p.lng], {
        icon: pinIcon({ color: cat?.color, icon: cat?.icon, size, dot: dot && !selected, faded: visited, pulse: selected || (anchor && !dot) }),
        zIndexOffset: selected ? 1000 : anchor ? 500 : visited ? -500 : 0,
        keyboard: false,
      }).addTo(markerLayer);
      // 선택된 핀 위에 이름 라벨 (bindTooltip 은 텍스트를 escape 하지 않으므로 직접 escape)
      if (selected) m.bindTooltip(esc(p.name), { permanent: true, direction: 'top', offset: [0, -size / 2 - 2], className: 'pin-label' }).openTooltip();
      m.on('click', () => select(p.id, { from: 'map' }));
    }
  }

  function renderList(rows) {
    // 정렬 칩: 켜진 칩은 방향 이름(예: 별점 높은 순)과 화살표, 다시 누르면 방향 반전
    setHTML($('#sort-chips', root), html`${Object.entries(SORTS).map(([key, def]) => {
      const on = state.sort.key === key;
      return html`<button data-action="sort" data-key="${key}" class="text-[11px] px-2 py-0.5 rounded-lg whitespace-nowrap ${on ? 'bg-brand/15 text-brand border border-brand/50 font-bold' : 'glass-card text-muted'}">
        ${on ? html`${def.dirLabel[state.sort.dir]} <i class="fa-solid ${state.sort.dir === 'asc' ? 'fa-arrow-up' : 'fa-arrow-down'} text-[9px]"></i>` : def.label}</button>`;
    })}`);
    const sk = state.sort.key;
    const likes = store.likeMap();
    const meId = store.me?.id;

    if (state.mapCard && !rows.some((r) => r.p.id === state.selectedId)) setMapCard(false);
    const shown = state.mapCard ? rows.filter((r) => r.p.id === state.selectedId) : rows;
    setHTML($('#place-list', root), shown.length ? html`${shown.map(({ p, walk, cat }) => {
      const selected = p.id === state.selectedId;
      const clamp = !selected || state.mapCard;   // 지도 보기 카드는 설명 2줄 (전체는 상세에서)
      const badges = placeBadges(p, cat, store.trip?.timezone);
      // 2줄: 별점(리뷰 수) · 가격 · 지역 — 지금 정렬 기준은 강조
      const hl = 'px-1 rounded border';
      const meta = [
        p.rating ? html`<span class="font-bold flex-shrink-0 ${sk === 'rating' ? `${hl} bg-warn-400/15 text-warn-200 border-warn-400/40` : 'text-warn-300'}">★${Number(p.rating).toFixed(1)}${p.rating_count != null ? html`<span class="font-normal text-muted"> (${Number(p.rating_count).toLocaleString()})</span>` : ''}</span>` : null,
        // 원화 환산은 펼친 카드에서만 (목록에서는 동네가 잘리지 않게)
        priceRange(p) ? html`<span class="font-mono font-bold flex-shrink-0 ${sk === 'price' ? `${hl} bg-ok-400/15 text-ok-300 border-ok-400/40` : 'text-ok-400'}">${priceRange(p)}</span>${selected && priceInHome(p, store.budget) ? html`<span class="flex-shrink-0 text-muted">(${priceInHome(p, store.budget)})</span>` : ''}` : null,
        p.zone ? html`<span class="truncate">${p.zone}</span>` : null,
      ].filter(Boolean);
      // 간단히: 한 줄 (아이콘 · 이름 · 별점 · 거리). 고르면 아래 자세한 카드로
      if (state.compactList && !selected) {
        return html`
        <div data-action="select" data-id="${p.id}" id="card-${p.id}" class="glass-card px-3 h-11 rounded-xl cursor-pointer flex items-center gap-2 min-w-0 ${p.visited_at && !state.filter.onlyVisited ? 'opacity-60' : ''}">
          <i class="fa-solid ${icon(cat?.icon)} w-4 text-center text-[11px] flex-shrink-0" style="color:${color(cat?.color, '#94a3b8')}"></i>
          <span class="flex-1 min-w-0 truncate text-[12px] font-bold text-strong">${p.name}</span>
          ${p.rating ? html`<span class="flex-shrink-0 text-[10px] font-bold ${sk === 'rating' ? 'text-warn-200' : 'text-warn-300'}">★${Number(p.rating).toFixed(1)}</span>` : ''}
          ${sk === 'price' && priceRange(p) ? html`<span class="flex-shrink-0 font-mono text-[10px] font-bold text-ok-400">${priceRange(p)}</span>` : ''}
          ${walk.text ? html`<span class="flex-shrink-0 text-[10px] ${sk === 'distance' ? 'text-ok-300 font-bold' : 'text-ok-400'}">${walk.text}</span>` : ''}
        </div>`;
      }
      return html`
      <div data-action="select" data-id="${p.id}" id="card-${p.id}" class="glass-card p-3 rounded-2xl cursor-pointer hover:border-edge transition ${selected ? 'brand-glow' : ''} ${p.visited_at && !selected && !state.filter.onlyVisited ? 'opacity-60' : ''}">
        <div class="flex gap-2">
          <div class="flex-1 min-w-0 space-y-1">
            <h4 class="font-bold text-[13px] text-strong truncate leading-tight">${p.name}</h4>
            ${meta.length ? html`<div class="flex items-center gap-1 text-[10px] text-muted min-w-0 ${selected ? 'flex-wrap' : 'overflow-hidden whitespace-nowrap'}">
              ${meta.map((m, i) => html`${i ? html`<span class="text-ghost">·</span>` : ''}${m}`)}</div>` : ''}
            ${badges.length ? html`<div class="flex items-center gap-1 ${selected ? 'flex-wrap' : 'overflow-hidden'}">
              ${selected ? badges : badges.slice(0, BADGE_COLLAPSED_MAX)}
              ${!selected && badges.length > BADGE_COLLAPSED_MAX ? html`<span class="${BADGE} bg-field text-soft border-line/10">+${badges.length - BADGE_COLLAPSED_MAX}</span>` : ''}
            </div>` : ''}
            ${p.signature || p.description ? html`<p class="text-[11px] ${clamp ? 'line-clamp-2' : ''}">
              ${p.signature ? html`<span class="font-medium text-brand">${p.signature}</span>` : ''}
              ${p.description ? html`<span class="text-muted">${p.signature ? ' · ' : ''}${p.description}</span>` : ''}</p>` : ''}
          </div>
          <div class="flex flex-col items-end justify-between gap-1 flex-shrink-0">
            ${walk.text ? html`<span class="${BADGE} ${sk === 'distance' ? 'bg-ok-500/20 text-ok-300 border-ok-400/50' : 'bg-ok-500/10 text-ok-400 border-ok-500/20'}">${walk.text}</span>`
              : p.lat == null ? html`<span class="text-[10px] text-faint">위치 없음</span>` : html`<span></span>`}
            <div class="flex items-center gap-1">
              ${likeButton(likes.get(p.id) || [], meId, p.id)}
              <a href="${googleMapsHref(p)}" target="_blank" rel="noopener" title="구글 맵 길찾기" class="w-8 h-8 rounded-lg bg-field text-brand border border-line/10 flex items-center justify-center text-xs">
                <i class="fa-solid fa-diamond-turn-right"></i></a>
            </div>
          </div>
        </div>
        ${selected ? html`
          <!-- 길찾기는 오른쪽 아이콘과 같아서 빼고 얇은 한 줄로 -->
          <div class="grid ${state.collapsed && p.lat != null ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5 mt-2 pt-2 border-t border-line/10">
            ${state.collapsed && p.lat != null ? html`
              <button data-action="show-on-map" data-id="${p.id}" class="py-1.5 rounded-lg bg-field text-title text-[11px] font-bold border border-line/10">
                <i class="fa-solid fa-map-location-dot mr-1 text-brand"></i>지도에서 보기</button>` : ''}
            <button data-action="detail" data-id="${p.id}" class="py-1.5 rounded-lg bg-field text-title text-[11px] font-bold border border-line/10">
              <i class="fa-solid fa-circle-info mr-1"></i>상세 보기</button>
          </div>` : ''}
      </div>`;
    })}` : store.list('places').length ? emptyCard('조건에 맞는 장소가 없습니다.') : html`
      <div class="glass-card p-5 rounded-2xl text-center space-y-3">
        <p class="text-xs text-soft">아직 등록된 장소가 없어요.</p>
        <div class="grid grid-cols-2 gap-2">
          <button data-action="add" class="btn-ghost py-2.5"><i class="fa-solid fa-plus mr-1"></i>직접 추가</button>
          <button data-action="import-places" class="btn-ghost py-2.5"><i class="fa-solid fa-file-import mr-1"></i>다른 여행에서</button>
        </div>
      </div>`);
    if (state.mapCard) fitCard(); else clampOff();
  }

  // 장소 선택 (id = null 이면 해제). 지도가 펼쳐져 있으면 그 위치로 이동
  function select(id, { from = 'list' } = {}) {
    state.selectedId = id;
    const p = id ? store.get('places', id) : null;
    const onMap = !!p && p.lat != null && !state.collapsed;
    if (!onMap) setMapCard(false);
    // 카드를 고르면 목록 판을 내려 지도를 다 보여 줌
    stopFling();
    if (onMap && !state.mapCard && sheetOff > 0) setOff(0, true);
    let rows = filtered();
    renderMarkers(rows);
    renderList(rows);
    // 지도가 커서 카드가 다 안 들어가면 지도 보기 카드로 (한 번 바뀌면 다른 핀을 골라도 유지)
    if (onMap && !state.mapCard && !cardFits(id)) {
      setMapCard(true);
      renderList(rows);
    }
    if (map && onMap) {
      const zoom = Math.max(map.getZoom(), ZOOM_SELECT);
      map.flyTo(visibleCenter([p.lat, p.lng], zoom), zoom, { duration: 0.5 });
    }
    // 선택한 카드가 (판이 내려간 뒤) 보이는 목록 영역 안에 다 들어오게 스크롤
    //  (지도 핀으로 선택한 경우에도 같은 방식으로 카드를 보여줌)
    if (p && !state.mapCard) requestAnimationFrame(() => revealCard(id));
  }

  // ---------- 지도 보기 카드 ----------
  function cardFits(id) {
    const card = document.getElementById(`card-${id}`);
    return !card || card.offsetHeight + 8 <= rootH() - mapPx() - headH();
  }
  function setMapCard(on) {
    if (state.mapCard === on) return;
    state.mapCard = on;
    $('#sheet-head', root).classList.toggle('hidden', on);
    $('#map-handle .list-mode-btn', root).classList.toggle('invisible', on);
    scroller.scrollTop = 0;
    renderFilterBar();
    if (!on) { sheetOff = 0; setOff(0, true); liftMapTools(0); }
  }
  // 선택한 채로 목록 판을 끝까지 내렸는데 카드가 안 들어가면 다시 지도 보기 카드로
  function settleDown() {
    if (state.mapCard || state.collapsed || sheetOff > 0) return;
    const id = state.selectedId;
    if (!id || store.get('places', id)?.lat == null || cardFits(id)) return;
    setMapCard(true);
    renderList(filtered());
  }
  // 카드가 다 보일 만큼만 판을 올림 (정해 둔 지도 높이는 그대로). 지도 아래 버튼 · 출처 표시는 판 위로
  function fitCard() {
    scroller.scrollTop = 0;
    const off = sheetCardOff({
      need: headH() + $('#place-list', root).offsetHeight + 12,
      base: rootH() - mapPx(), mapPx: mapPx(), compact: MAP_COMPACT_PX,
    });
    setOff(off, true);
    liftMapTools(sheetOff);
  }
  function liftMapTools(px) {
    const up = (el, y) => { if (el) el.style.transform = y ? `translateY(${-y}px)` : ''; };
    up($('#map-tools', root), px);
    up($('#map-filter', root), px);
    up($('#map .leaflet-bottom.leaflet-left', root), px + (state.mapCard ? FILTER_ROW_PX : 0));   // 출처(i)는 필터 버튼 위
  }
  // 판이 지도를 가린 만큼, 보이는 부분의 가운데에 핀이 오도록 지도 중심을 아래로
  function visibleCenter(at, zoom) {
    if (!state.mapCard || !sheetOff) return at;
    return map.unproject(map.project(at, zoom).add([0, sheetOff / 2]), zoom);
  }
  // 카드를 위로 밀면: 헤더와 전체 목록으로 돌아가 판을 올림 (선택은 유지)
  function leaveMapCard() {
    if (!state.mapCard) return;
    const from = sheetOff;
    setMapCard(false);
    sheetOff = from;
    renderList(filtered());
    scrollToCard(state.selectedId);
    setOff(maxOff(), true);
  }
  // 움직임 없이 그 카드를 맨 위에
  function scrollToCard(id) {
    const card = document.getElementById(`card-${id}`);
    if (card) scroller.scrollTop = Math.max(0, card.offsetTop - 4);
  }

  function revealCard(id) {
    const card = document.getElementById(`card-${id}`);
    if (!card) return;
    const visH = rootH() - (mapPx() - sheetOff) - headH();   // 지금 판에서 보이는 목록 높이
    const top = card.offsetTop; const bottom = top + card.offsetHeight;
    let st = scroller.scrollTop;
    if (bottom > st + visH - 8) st = bottom - visH + 8;
    if (top < st + 4) st = top - 4;
    if (st !== scroller.scrollTop) scroller.scrollTo({ top: Math.max(0, st), behavior: 'smooth' });
  }

  // ---------- 지도 접기 / 펼치기 ----------
  function applyCollapsed() {
    if (state.collapsed) setMapCard(false);
    $('#map-wrap', root).classList.toggle('hidden', state.collapsed);
    $('#map-handle', root).classList.toggle('hidden', state.collapsed);
    $('#map-bar', root).classList.toggle('hidden', !state.collapsed);
    sheet.classList.toggle('rounded-t-2xl', !state.collapsed);
    sheet.classList.toggle('border-t', !state.collapsed);
    layoutSheet();
    const a = anchorPoint();
    $('#map-bar-text', root).textContent = `지도 펼치기${a?.name ? ` · ${a.name} 기준` : ''}`;
    if (!state.collapsed) setTimeout(() => map?.invalidateSize(), 50);
  }
  // ---------- 지도 + 목록 판 ----------
  //  지도: 위에 기본 높이로 고정 (크기가 안 바뀜). 목록 판: 지도 바로 아래에서 시작해 손가락을 따라
  //  지도 위로 올라옴(sheetOff). 판 높이는 "작은 지도만 남았을 때" 화면을 채우는 높이.
  const sheet = $('#list-sheet', root);
  const scroller = $('#place-scroll', root);
  let sheetOff = 0;
  let drag = null;   // 손잡이를 끄는 중
  const rootH = () => root.clientHeight || 1;
  const mapPx = () => (state.collapsed ? 0 : Math.max(MAP_COMPACT_PX, Math.round((rootH() * state.mapPct) / 100)));
  const headH = () => $('#map-handle', root).offsetHeight + $('#map-bar', root).offsetHeight + $('#sheet-head', root).offsetHeight;
  const maxOff = () => (state.collapsed ? 0 : sheetMaxOff({
    mapPx: mapPx(), compact: MAP_COMPACT_PX, rootH: rootH(), headerH: headH(),
    contentH: $('#place-list', root).offsetHeight + 12,
  }));
  function setOff(v, animate = false) {
    const top = state.mapCard ? Math.max(0, mapPx() - MAP_COMPACT_PX) : maxOff();
    sheetOff = Math.max(0, Math.min(top, v));
    sheet.style.transition = animate ? 'transform 300ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    sheet.style.transform = `translate3d(0, ${-sheetOff}px, 0)`;
  }
  function layoutSheet() {
    const m = mapPx();
    $('#map-wrap', root).style.height = `${m}px`;
    sheet.style.top = `${m}px`;
    sheet.style.height = `${rootH() - (state.collapsed ? 0 : MAP_COMPACT_PX)}px`;
    if (state.mapCard && !drag?.moved) fitCard(); else setOff(sheetOff);
  }
  // 목록이 바뀌어 짧아지면 판도 그만큼만
  function clampOff() { if (sheetOff > maxOff()) setOff(sheetOff, true); }

  // 판과 목록 스크롤을 한꺼번에 움직임 (d > 0: 내용을 위로)
  function moveBy(d) {
    const r = splitScroll(d, { off: sheetOff, max: maxOff(), scrollTop: scroller.scrollTop, scrollMax: scroller.scrollHeight - scroller.clientHeight });
    if (r.off !== sheetOff) setOff(r.off);
    if (r.scrollTop !== scroller.scrollTop) scroller.scrollTop = r.scrollTop;
    return r;
  }
  // 손을 뗀 뒤 관성
  let fling = 0;
  function stopFling() { if (fling) cancelAnimationFrame(fling); fling = 0; }
  function startFling(v, done) {
    stopFling();
    if (Math.abs(v) < 0.05) { done?.(); return; }
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(32, now - last); last = now;
      const before = { sheetOff, st: scroller.scrollTop };
      moveBy(v * dt);
      v *= Math.pow(0.996, dt);
      const stuck = before.sheetOff === sheetOff && before.st === scroller.scrollTop;
      fling = Math.abs(v) > 0.02 && !stuck ? requestAnimationFrame(step) : 0;
      if (!fling) done?.();
    };
    fling = requestAnimationFrame(step);
  }
  // 끈 뒤 바로 따라오는 클릭(카드 고르기)은 무시
  function swallowNextClick() {
    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    sheet.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => sheet.removeEventListener('click', stop, { capture: true }), 350);
  }

  // 손가락: 판을 움직일 상황이면 이 손짓은 끝까지 직접 처리(판 → 목록 순서), 아니면 목록 기본 스크롤
  let g = null;
  sheet.addEventListener('touchstart', (e) => {
    stopFling();
    if (state.collapsed || e.touches.length !== 1) { g = null; return; }
    if (e.target.closest('#map-handle')) { g = null; return; }   // 손잡이: 지도 높이 조절 (목록은 움직이지 않음)
    const t = e.touches[0];
    g = { fromOff: sheetOff, x: t.clientX, y: t.clientY, last: t.clientY, mode: null, samples: [{ y: t.clientY, t: e.timeStamp }] };
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (!g || g.mode === 'native') return;
    const t = e.touches[0];
    // 지도 보기 카드: 위로 밀면 목록으로 (그 밖의 손짓은 아무것도 움직이지 않음)
    if (g.mode === null && state.mapCard) {
      const dx = t.clientX - g.x; const dy = t.clientY - g.y;
      if (Math.abs(dy) < 24 || Math.abs(dy) < Math.abs(dx)) return;
      g.mode = 'card';
      if (dy < 0) leaveMapCard();
    }
    if (g.mode === 'card') { if (e.cancelable) e.preventDefault(); return; }
    if (g.mode === null) {
      const dx = t.clientX - g.x; const dy = t.clientY - g.y;
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      const take = Math.abs(dy) > Math.abs(dx)
        && sheetTakesGesture(dy < 0, { off: sheetOff, max: maxOff(), scrollTop: scroller.scrollTop });
      g.mode = take && e.cancelable ? 'sheet' : 'native';
      if (g.mode === 'native') return;
    }
    e.preventDefault();
    moveBy(g.last - t.clientY);
    g.last = t.clientY;
    g.samples.push({ y: t.clientY, t: e.timeStamp });
    if (g.samples.length > 8) g.samples.shift();
  }, { passive: false });
  const onTouchEnd = (e) => {
    if (g?.mode === 'card') swallowNextClick();
    if (g?.mode === 'sheet') {
      swallowNextClick();
      startFling(releaseVelocity(g.samples, e.timeStamp), g.fromOff > 0 ? settleDown : null);
    }
    g = null;
  };
  sheet.addEventListener('touchend', onTouchEnd);
  sheet.addEventListener('touchcancel', onTouchEnd);
  // PC 휠: 같은 순서
  sheet.addEventListener('wheel', (e) => {
    if (state.collapsed || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    if (state.mapCard) { e.preventDefault(); if (d > 0) leaveMapCard(); return; }
    if (!sheetTakesGesture(d > 0, { off: sheetOff, max: maxOff(), scrollTop: scroller.scrollTop })) return;
    e.preventDefault();
    stopFling();
    moveBy(d);
  }, { passive: false });

  // 손잡이: 끌면 지도와 목록의 경계가 손가락을 따라감(놓은 높이를 기억). 누르면 판 올리기 ↔ 내리기
  const handle = $('#map-handle', root);
  const onHandleDown = (e) => {
    if (e.target.closest('button')) return;
    stopFling();
    drag = { y: e.clientY, startPct: state.mapPct, moved: false };
    handle.setPointerCapture?.(e.pointerId);
  };
  const onHandleMove = (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(dy) <= 5) return;
      drag.moved = true;
      // 판이 올라와 있으면 지금 보이는 경계를 지도 높이로 바꾸고 거기서부터
      if (sheetOff > 0) {
        drag.startPct = ((mapPx() - sheetOff) / rootH()) * 100;
        sheetOff = 0;
        liftMapTools(0);
      }
    }
    state.mapPct = Math.min(80, Math.max(18, drag.startPct + (dy / rootH()) * 100));
    layoutSheet();
  };
  const onHandleUp = () => {
    if (!drag) return;
    const { moved } = drag;
    drag = null;
    if (!moved) {
      if (state.mapCard) leaveMapCard();
      else if (sheetOff > 0) { setOff(0, true); settleDown(); }
      else setOff(maxOff(), true);
      return;
    }
    state.mapPct = Math.round(state.mapPct);
    setPrefStr(PREF_MAP_SIZE, String(state.mapPct));
    if (state.mapCard) refitMapCard(); else layoutSheet();
    map?.invalidateSize();
  };
  // 카드에서 크기를 바꾼 뒤: 목록에 카드가 다 들어가면 목록으로, 아니면 카드 그대로
  function refitMapCard() {
    const id = state.selectedId;
    setMapCard(false);
    layoutSheet();
    renderList(filtered());
    if (cardFits(id)) { scrollToCard(id); return; }
    setMapCard(true);
    renderList(filtered());
    const p = store.get('places', id);
    if (map && p?.lat != null) setTimeout(() => map?.panTo(visibleCenter([p.lat, p.lng], map.getZoom())), 80);
  }
  handle.addEventListener('pointerdown', onHandleDown);
  handle.addEventListener('pointermove', onHandleMove);
  handle.addEventListener('pointerup', onHandleUp);
  handle.addEventListener('pointercancel', onHandleUp);

  // 목록 보기 방식: 자세히(카드) ↔ 간단히(한 줄)
  function renderListModeButtons() {
    root.querySelectorAll('.list-mode-btn').forEach((b) => {
      b.className = `list-mode-btn absolute left-2 ${b.closest('#map-bar') ? 'top-2' : ''} h-5 px-2 rounded-md text-[10px] font-bold whitespace-nowrap ${state.compactList ? 'bg-brand/15 text-brand' : 'text-muted'}`;
      setHTML(b, state.compactList ? html`<i class="fa-solid fa-list mr-0.5"></i>간단히` : html`<i class="fa-solid fa-table-list mr-0.5"></i>자세히`);
    });
  }

  function setCollapsed(on) {
    state.collapsed = on;
    sheetOff = 0;
    setPref(PREF_MAP_COLLAPSED, on);
    applyCollapsed();
    renderList(filtered());
  }

  // ---------- 초기화: 기준점(15) ↔ 전체 보기 ----------
  function renderResetButton() {
    const toAll = state.resetNext === 'all';
    const btn = $('#btn-reset-view', root);
    btn.title = toAll ? '전체 보기' : '기준점으로';
    setHTML(btn, toAll ? html`<i class="fa-solid fa-expand text-sm"></i>` : html`<i class="fa-solid fa-house-flag text-sm text-warn-300"></i>`);
  }
  function resetView() {
    if (!map) { toast('지도를 불러오는 중이에요.'); return; }
    if (state.resetNext === 'all') {
      // 기준점(없으면 지도 중심)에서 50km 안만: 잘못 찍힌 핀이나 다른 지역 장소 때문에 지도가 너무 넓어지지 않도록
      const a = anchorPoint();
      const c = a || { lat: map.getCenter().lat, lng: map.getCenter().lng };
      const located = filtered().filter(({ p }) => p.lat != null);
      const inside = located.filter(({ p }) => distanceKm(c, p) <= FIT_RADIUS_KM);
      const far = located.length - inside.length;
      const pts = inside.map(({ p }) => [p.lat, p.lng]);
      if (far) {
        const names = located.filter(({ p }) => distanceKm(c, p) > FIT_RADIUS_KM).slice(0, 2).map(({ p }) => p.name).join(', ');
        toast(`${a ? `${a.name || '기준점'}에서` : '지도 중심에서'} ${FIT_RADIUS_KM}km 넘게 떨어진 ${far}곳은 제외했어요 (${names}${far > 2 ? ' 등' : ''}). 위치가 잘못됐다면 수정해 주세요.`);
      }
      if (pts.length > 1) map.flyToBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: ZOOM_SELECT, duration: 0.6 });
      else if (pts.length === 1) map.flyTo(pts[0], ZOOM_SELECT);
      else toast('지도에 표시할 장소가 없어요.');
      state.resetNext = 'anchor';
    } else {
      const a = anchorPoint();
      if (a) map.flyTo([a.lat, a.lng], ZOOM_ANCHOR, { duration: 0.6 });
      else toast('기준점이 없어요. 장소 상세에서 기준점으로 지정할 수 있어요.');
      state.resetNext = 'all';
    }
    renderResetButton();
  }

  function update() {
    renderAnchorSelect();
    renderFilterBar();
    if (state.selectedId && !store.get('places', state.selectedId)) state.selectedId = null;
    const rows = filtered();
    renderMarkers(rows);
    renderList(rows);
    const pending = geoReviewList(store.list('places'), 'review').length;
    $('#geo-banner', root).classList.toggle('hidden', !pending);
    $('#geo-banner-text', root).textContent = `위치 확인 필요 ${pending}곳`;
  }

  // ---------- 이벤트 ----------

  async function locate() {
    try {
      state.gps = { ...(await currentPosition()), name: '내 위치' };
      state.anchorId = 'gps';
      drawGps();
      if (!state.collapsed) map?.flyTo([state.gps.lat, state.gps.lng], ZOOM_ANCHOR);
      state.resetNext = 'all';
      renderResetButton();
      update();
    } catch (e) {
      toast(e.message, 'error');
      renderAnchorSelect();
    }
  }

  const off = delegate(root, {
    gps: locate,
    'reset-view': resetView,
    'toggle-map': () => setCollapsed(!state.collapsed),
    'list-mode': () => {
      state.compactList = !state.compactList;
      setPrefStr(PREF_LIST_MODE, state.compactList ? 'compact' : 'full');
      renderListModeButtons();
      renderList(filtered());
    },
    filter: openFilterSheet,
    'anchor-pick': openAnchorPicker,
    'filter-off': (el) => {
      const f = state.filter;
      if (el.dataset.cat) setFilter({ ...f, cats: f.cats.filter((x) => x !== el.dataset.cat) });
      else setFilter({ ...f, [el.dataset.key]: false });
    },
    'filter-clear': () => setFilter({ ...EMPTY_FILTER, cats: [] }),
    sort: (el) => {
      state.sort = nextSort(state.sort, el.dataset.key);
      setPrefStr(PREF_PLACE_SORT, sortToString(state.sort));
      update();
      $('#place-scroll', root).scrollTop = 0;
    },
    add: () => openPlaceEditor(store, null, { near: anchorPoint() }),
    'geo-review': () => openGeoReview(store, 'review'),
    recommend: async () => (await import('../recommend.js')).openRecommend(store, { anchor: anchorPoint() }),
    'import-places': async () => (await import('../place-import.js')).openPlaceImport(store),
    // 카드 탭: 지도에서 위치 확인 + 버튼 줄 펼침. 선택된 카드를 다시 누르거나 위치가 없으면 상세
    select: (el, e) => {
      if (e.target.closest('button')) return;   // 펼쳐진 버튼 줄의 버튼은 각자 동작
      const id = el.dataset.id;
      const p = store.get('places', id);
      if (!p) return;
      if (p.lat == null || state.selectedId === id) openPlaceDetail(store, id, anchorPoint());
      else select(id);
    },
    detail: (el) => openPlaceDetail(store, el.dataset.id, anchorPoint()),
    like: (el) => toggleLikeWithToast(store, el.dataset.id),
    'show-on-map': (el) => {
      setCollapsed(false);
      const { id } = el.dataset;
      setTimeout(() => select(id), 80);   // 지도 크기가 잡힌 뒤
    },
  });

  applyCollapsed();
  renderListModeButtons();
  renderResetButton();
  update();
  // 리스트를 먼저 그린 뒤 지도 라이브러리를 불러와 붙임
  loadMapLib().then(initMap).catch(() => {
    const el = $('#map-loading', root);
    if (el) el.textContent = '지도를 불러오지 못했어요. 온라인 상태에서 다시 열어주세요.';
  });

  // 구글 지도 [공유]로 들어온 링크 → 새 장소 추가 창 (앱)
  const takeShare = () => {
    const link = takePendingShare(store.tripId);
    if (link) openPlaceEditor(store, null, { near: anchorPoint(), link });
  };
  window.addEventListener('share:place', takeShare);
  setTimeout(takeShare, 0);

  return {
    update,
    destroy: () => {
      off();
      window.removeEventListener('share:place', takeShare);
      window.removeEventListener('resize', onResize);
      root.style.height = prevStyle.height;
      root.style.paddingBottom = prevStyle.paddingBottom;
      root.style.flex = prevStyle.flex;
      root.style.position = prevStyle.position;
      root.style.overflow = prevStyle.overflow;
      stopFling();
      destroyed = true;
      map?.remove();
    },
  };
}

// =====================================================================
// 찜 (❤️)
// =====================================================================

// 카드 오른쪽 작은 하트: 내가 찜했으면 빨강, 누가 찜했으면 숫자
function likeButton(memberIds, meId, placeId) {
  const mine = meId && memberIds.includes(meId);
  const n = memberIds.length;
  return html`<button data-action="like" data-id="${placeId}" title="찜" aria-pressed="${mine ? 'true' : 'false'}"
    class="h-8 min-w-8 px-1.5 rounded-lg border flex items-center justify-center gap-1 text-[11px] font-bold ${mine ? 'bg-danger-500/20 text-danger-300 border-danger-500/50' : 'bg-field border-line/10 ' + (n ? 'text-danger-300/80' : 'text-faint')}">
    <i class="fa-solid fa-heart text-[11px]"></i>${n ? html`<span>${n}</span>` : ''}</button>`;
}

export function likeNames(store, memberIds) {
  return memberIds.map((id) => store.member(id)?.display_name).filter(Boolean);
}

// 내 찜 켜고 끄기 + 누가 찜했는지 토스트
export function toggleLikeWithToast(store, placeId) {
  if (store.readOnly) { store.blockWrite(); return; }
  if (!store.toggleLike(placeId)) { toast('이 기기는 멤버로 연결되어 있지 않아 찜할 수 없어요.', 'error'); return; }
  const names = likeNames(store, store.likeMap().get(placeId) || []);
  const mine = store.likedByMe(placeId);
  toast(mine ? `❤️ 찜했어요 · ${names.join(', ')}` : names.length ? `찜을 취소했어요 · 남은 찜: ${names.join(', ')}` : '찜을 취소했어요.');
}

// =====================================================================
// 상세 시트
// =====================================================================
// 상세 본문 (보기 전용 화면도 같이 씀)
//  위: 상태 뱃지 · 이름 · 별점 · 가격 · 동네  → 동그란 동작 줄 → 대표 메뉴 · 소개 · 팁 → 오늘 영업시간(펼치기)
//  가끔 쓰는 동작(수정 · 기준점 · 구글 다시 가져오기 · 유튜브 · 삭제)은 ⋯ 안에
export function placeDetailHtml(store, p, { from = null, readOnly = false } = {}) {
  const cat = store.category(p.category_id);
  const walk = walkInfo(from, p);
  const tz = store.trip?.timezone;
  const likeIds = readOnly ? [] : store.likeMap().get(p.id) || [];
  const mine = !readOnly && store.likedByMe(p.id);
  const names = readOnly ? [] : likeNames(store, likeIds);
  const meta = [
    p.rating ? html`<span class="text-warn-300 font-bold">★${Number(p.rating).toFixed(1)}${p.rating_count ? html`<span class="text-muted font-normal"> (${Number(p.rating_count).toLocaleString()})</span>` : ''}</span>` : null,
    priceRange(p) ? html`<span class="font-mono text-ok-400 font-bold">${priceRange(p)}</span>${priceInHome(p, store.budget) ? html`<span class="text-muted"> (${priceInHome(p, store.budget)})</span>` : ''}` : null,
    p.zone ? html`<span>${p.zone}</span>` : null,
  ].filter(Boolean);
  const act = (attrs, iconCls, label, on = false, extra = '') => html`
    <span class="flex flex-col items-center gap-1 min-w-0">
      <span class="w-11 h-11 rounded-full flex items-center justify-center border ${on ? 'bg-brand/15 text-brand border-brand/50' : 'bg-field text-body border-line/10'}">${raw(iconCls)}</span>
      <span class="text-[10px] ${on ? 'text-brand font-bold' : 'text-muted'} whitespace-nowrap">${label}${extra}</span>
    </span>`;
  const hours = p.opening_hours?.weekday || [];
  const today = todayIndexMondayFirst(tz);
  // 이 장소에 연결된 가이드 카드 (명소 체크포인트 · 숙소 정보 등)
  const guidesFor = readOnly ? [] : guidesLinking(store, p.id);
  const visit = toZoned(p.visited_at, tz);
  // 숙소 카테고리: 숙박비를 경비 사전 결제로 (migration_018)
  const stayPay = !readOnly && cat?.kind === 'lodging' && 'money_mode' in (store.budget || {})
    ? { row: store.list('expenses').find((e) => e.prepaid && e.place_id === p.id) || null } : null;
  const site = safeUrl(p.website);
  return html`
    ${readOnly ? '' : geoReviewCard(p)}
    ${STATUS_TEXT[p.business_status] ? html`<p class="p-2 mb-2 rounded-xl bg-danger-500/15 border border-danger-500/40 text-danger-200 text-[11px] font-bold">⚠️ ${STATUS_TEXT[p.business_status]}</p>` : ''}
    <div class="flex items-center gap-1.5 flex-wrap">${placeBadges(p, cat, tz)}</div>
    <div class="flex items-start justify-between gap-2 mt-1.5">
      <h3 class="text-lg font-black text-strong leading-snug min-w-0 break-keep">${p.name}</h3>
      ${walk.text ? html`<span class="flex-shrink-0 mt-1 text-[11px] font-bold text-ok-400 whitespace-nowrap">${walk.text}</span>` : ''}
    </div>
    ${meta.length ? html`<p class="text-[11px] text-muted mt-0.5 flex flex-wrap items-center gap-x-1.5">${meta.map((m, i) => html`${i ? html`<span class="text-ghost">·</span>` : ''}${m}`)}</p>` : ''}

    <div class="grid ${readOnly ? 'grid-cols-1' : 'grid-cols-5'} gap-1 my-3">
      <a href="${googleMapsHref(p)}" target="_blank" rel="noopener" class="flex justify-center">${act('', '<i class="fa-solid fa-diamond-turn-right"></i>', '길찾기', true)}</a>
      ${readOnly ? '' : html`
        <button data-action="like" class="flex justify-center" aria-pressed="${mine ? 'true' : 'false'}">${act('', `<i class="fa-solid fa-heart ${mine ? 'text-danger-400' : ''}"></i>`, '찜', false, likeIds.length ? ` ${likeIds.length}` : '')}</button>
        <button data-action="to-schedule" class="flex justify-center">${act('', '<i class="fa-solid fa-calendar-plus"></i>', '일정에')}</button>
        <button data-action="toggle-visited" class="flex justify-center">${act('', '<i class="fa-solid fa-check"></i>', p.visited_at ? '다녀옴 ✓' : '다녀옴', !!p.visited_at)}</button>
        <button data-action="more" class="flex justify-center">${act('', '<i class="fa-solid fa-ellipsis"></i>', '더보기')}</button>`}
    </div>
    ${visit ? html`
      <div class="-mt-1 mb-2 px-1 flex items-center gap-2 text-[11px]">
        <span class="flex-1 min-w-0 text-ok-300"><i class="fa-solid fa-check mr-1"></i>다녀옴 · ${dayLabel(visit.date)} ${visit.time}</span>
        ${readOnly ? '' : html`<button data-action="visit-time" class="btn-ghost !py-1 flex-shrink-0">시각 수정</button>`}
      </div>` : ''}
    ${readOnly ? '' : html`
      <button data-action="spend-here" class="btn-ghost w-full mb-2 py-2.5 !text-ok-200 !border-ok-400/40"><i class="fa-solid fa-receipt mr-1.5"></i>지금 경비 넣기</button>`}
    ${names.length ? html`<p class="-mt-1 mb-2 text-[11px] text-danger-200 truncate"><i class="fa-solid fa-heart text-danger-400 mr-1"></i>${names.join(', ')}</p>` : ''}
    ${stayPay ? html`
      <button data-action="stay-pay" class="w-full mb-2 p-2.5 rounded-2xl bg-prepaid-500/10 border border-prepaid-400/30 text-left flex items-center gap-2">
        <i class="fa-solid fa-receipt text-prepaid-300 text-xs"></i>
        <span class="flex-1 min-w-0 text-[11px] text-prepaid-100 truncate">${stayPay.row ? html`숙박비 <b class="font-mono">${money(stayPay.row.amount, stayPay.row.currency)}</b> · 경비 사전 결제` : '숙박비 넣기 (경비 사전 결제)'}</span>
        <i class="fa-solid fa-chevron-right text-[10px] text-prepaid-300/70"></i>
      </button>` : ''}
    ${guidesFor.length ? html`
      <button data-action="guide-open" class="w-full mb-2 p-2.5 rounded-2xl bg-ai-500/10 border border-ai-400/30 text-left flex items-center gap-2">
        <i class="fa-solid fa-book-open text-ai-300 text-xs"></i>
        <span class="flex-1 min-w-0 text-[11px] text-ai-100 truncate">가이드에서 보기 · ${guidesFor.map((g) => g.title).join(', ')}</span>
        <i class="fa-solid fa-chevron-right text-[10px] text-ai-300/70"></i>
      </button>` : ''}

    <div class="space-y-2 text-xs">
      ${p.signature ? html`<div class="p-3 rounded-2xl glass-card"><span class="text-[10px] font-bold text-muted block mb-0.5">대표 메뉴 & 볼거리</span><p class="font-bold text-strong">${p.signature}</p></div>` : ''}
      ${p.description ? html`<div class="p-3 rounded-2xl glass-card"><span class="text-[10px] font-bold text-muted block mb-0.5">소개</span><p class="text-soft leading-relaxed whitespace-pre-line">${p.description}</p></div>` : ''}
      ${p.visit_tip ? html`<div class="p-3 rounded-2xl bg-warn-500/10 border border-warn-500/30"><span class="text-[10px] font-bold text-warn-400 block mb-0.5">웨이팅 / 방문 팁</span><p class="text-warn-200 font-medium">${p.visit_tip}</p></div>` : ''}
      ${hours.length ? html`
        <details class="p-3 rounded-2xl glass-card group">
          <summary class="flex items-center justify-between cursor-pointer list-none">
            <span class="min-w-0 truncate"><i class="fa-solid fa-clock text-muted mr-1.5"></i><span class="text-muted">오늘</span> <b class="text-strong">${String(hours[today] || '').replace(/^[^:：]+[:：]\s*/, '') || '-'}</b></span>
            <i class="fa-solid fa-chevron-down text-[10px] text-faint group-open:rotate-180 transition"></i>
          </summary>
          <ul class="mt-2 space-y-0.5">${hours.map((h, i) => html`<li class="${i === today ? 'text-strong font-bold' : 'text-muted'}">${h}</li>`)}</ul>
          <p class="text-[10px] text-faint mt-1">공휴일 · 연말연시 특별 휴무는 구글 지도에서 확인하세요.</p>
        </details>` : ''}
      ${p.phone || site ? html`<div class="flex gap-4 text-[11px] px-1">
        ${p.phone ? html`<a href="tel:${p.phone.replace(/[^\d+]/g, '')}" class="text-brand"><i class="fa-solid fa-phone mr-1"></i>${p.phone}</a>` : ''}
        ${site ? html`<a href="${site}" target="_blank" rel="noopener" class="text-brand truncate"><i class="fa-solid fa-globe mr-1"></i>웹사이트</a>` : ''}
      </div>` : ''}
    </div>`;
}

// 다녀온 날짜 · 시각 고치기 (여행지 시간). [다녀옴]은 누른 시각이 저장돼서 나중에 고칠 수 있게
function openVisitTime(store, id, done) {
  if (store.readOnly) { store.blockWrite(); return; }
  const p = store.get('places', id);
  const cur = toZoned(p?.visited_at, store.trip.timezone);
  if (!cur) { done(); return; }
  openSheet(html`<h3 class="text-base font-black text-strong mb-1">다녀온 시각</h3>
    <p class="text-[11px] text-muted mb-3">${p.name} · 여행지 시간(${store.trip.timezone || 'UTC'}) 기준</p>
    <form id="visit-form" class="space-y-2.5">
      <div class="grid grid-cols-2 gap-2">
        <div><label class="label">날짜</label><input type="date" name="date" class="input" required value="${cur.date}"></div>
        <div><label class="label">시각</label><input type="time" name="time" class="input" required value="${cur.time}"></div></div>
      <button class="btn-primary">저장</button></form>`, (el) => {
    $('#visit-form', el).addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = formValues(ev.target);
      const at = fromZoned(v.date, v.time, store.trip.timezone);
      if (!at) { toast('날짜와 시각을 입력해 주세요.', 'error'); return; }
      if (v.date !== cur.date || v.time !== cur.time) {
        store.update('places', id, { visited_at: at });
        toast('다녀온 시각을 바꿨어요.');
      }
      done();
    });
  });
}

export function openPlaceDetail(store, id, from) {
  const p = store.get('places', id);
  if (!p) return;
  const reopen = () => openPlaceDetail(store, id, from);
  openSheet(placeDetailHtml(store, p, { from }), (el) => delegate(el, {
    like: () => { toggleLikeWithToast(store, id); reopen(); },
    'geo-open': () => openGeoReview(store, geoReviewOf(p).type, { startId: id, onDone: reopen }),
    'geo-keep': () => {
      store.update('places', id, { geo_review: null });
      toast('지금 위치를 그대로 두었어요.');
      reopen();
    },
    'to-schedule': async () => {
      const { openItemEditor } = await import('./schedule.js');
      openItemEditor(store, null, defaultScheduleDay(store), { place: p });
    },
    'toggle-visited': () => {
      const on = !p.visited_at;
      store.update('places', id, { visited_at: on ? new Date().toISOString() : null });
      toast(on ? '다녀온 곳으로 표시했어요.' : '다녀옴 표시를 지웠어요.');
      reopen();
    },
    'visit-time': () => openVisitTime(store, id, reopen),
    more: () => openPlaceMore(store, p, from, reopen),
    'spend-here': async () => {
      const { openExpenseEditor } = await import('./budget.js');
      openExpenseEditor(store, null, { fromPlace: id,
        prefill: { place_name: p.name.slice(0, 100), place_id: id, category: expenseCatOf(store.category(p.category_id)?.kind) } });
    },
    'stay-pay': async () => {
      const { openExpenseEditor } = await import('./budget.js');
      const row = store.list('expenses').find((e) => e.prepaid && e.place_id === id);
      if (row) openExpenseEditor(store, row.id);
      else openExpenseEditor(store, null, { prepaid: true, prefill: { place_name: p.name, place_id: id, category: '숙박' } });
    },
    'guide-open': () => {
      closeSheet();
      try { sessionStorage.setItem('guide:focus', id); } catch {}
      window.dispatchEvent(new Event('app:guide-focus'));   // 이미 가이드 탭이면 바로 스크롤
      navigate(`${store.readOnly ? '/admin' : ''}/trip/${store.tripId}/guides`, { replace: true });
    },
  }));
}

function guidesLinking(store, placeId) {
  const places = store.list('places');
  return store.list('guides').filter((g) => linkedPlaceIds(g.body_md, places).has(placeId));
}

// ⋯ 더보기: 상세 위에 한 겹 (뒤로가기는 이 창만 닫음)
function openPlaceMore(store, p, from, reopen) {
  const yt = safeUrl(p.youtube_url);
  const items = [
    { id: 'edit', title: '수정', icon: 'fa-pen' },
    p.lat != null ? { id: 'anchor', title: p.is_anchor ? '기준점 해제' : '거리 계산 기준점으로 지정', sub: '숙소 · 역처럼 거리를 재는 기준', icon: 'fa-house-flag', color: '#f59e0b' } : null,
    { id: 'google', title: p.google_place_id ? '구글 정보 다시 가져오기' : '구글 정보 가져오기', sub: p.google_synced_at ? `마지막 ${String(p.google_synced_at).slice(0, 10)}` : '영업시간 · 평점 · 정확한 좌표', icon: 'fa-rotate' },
    yt ? { id: 'youtube', title: '유튜브 영상 보기', icon: 'fa-circle-play', color: '#ef4444' } : null,
    { id: 'delete', title: '삭제', icon: 'fa-trash-can', color: '#f43f5e' },
  ].filter(Boolean);
  openPicker({
    title: p.name,
    sections: [{ items }],
    onPick: async (act) => {
      if (act === 'edit') openPlaceEditor(store, p.id, { near: from });
      else if (act === 'anchor') {
        const on = !p.is_anchor;
        store.update('places', p.id, { is_anchor: on });
        toast(on ? `"${p.name}" 을(를) 기준점으로 지정했어요. 지도 위 기준 목록에서 고를 수 있어요.` : '기준점에서 해제했어요.');
        reopen();
      } else if (act === 'google') {
        toast('구글 정보 가져오는 중...');
        try {
          const r = await refreshFromGoogle(store, store.get('places', p.id) || p);
          toast(r.review
            ? `구글 위치가 기존 핀과 ${r.review.distance}m 떨어져 있어 위치는 바꾸지 않았어요. 다른 지점인지 확인해 주세요.`
            : '구글 정보를 반영했어요.', r.review ? 'error' : 'info');
          reopen();
        } catch (e) { toast(e.message, 'error'); }
      } else if (act === 'youtube') window.open(yt, '_blank', 'noopener');
      else if (act === 'delete') {
        if (!confirmAction(`"${p.name}" 을(를) 삭제할까요?`)) return;
        store.remove('places', p.id);
        closeSheet();
        toast('삭제했습니다.');
      }
    },
  });
}

// =====================================================================
// 추가/수정 시트: 링크 붙여넣기 → 좌표 자동 추출 → 미니 지도에서 핀 확인
// =====================================================================
export async function openPlaceEditor(store, id, { near, prefill = null, link = null } = {}) {
  await loadMapLib();   // 위치 선택 미니 지도용
  const p = id ? store.get('places', id) : {};
  const cats = store.categories();
  const pos = { lat: p.lat ?? null, lng: p.lng ?? null };

  openSheet(html`
    <h3 class="text-base font-black text-strong mb-3">${id ? '장소 수정' : '새 장소 추가'}</h3>

    <div class="glass-card p-3 rounded-2xl space-y-2 mb-3">
      <label class="label">구글 맵 링크로 가져오기</label>
      <div class="flex gap-1.5">
        <input id="link-input" class="input" placeholder="maps.app.goo.gl/... 또는 google.com/maps/..." value="${p.maps_url || ''}">
        <button data-action="fetch-link" class="btn-ghost flex-shrink-0">가져오기</button>
      </div>
      <div class="flex gap-1.5">
        <input id="search-input" class="input" placeholder="주소나 장소 이름으로 검색">
        <button data-action="search" class="btn-ghost flex-shrink-0">검색</button>
      </div>
      <div id="search-results" class="space-y-1"></div>
      <div class="relative h-44 rounded-xl overflow-hidden border border-line/10">
        <div id="picker-map" class="w-full h-full"></div>
        <div id="picker-hint" class="absolute inset-x-0 bottom-0 z-[500] text-center text-[10px] bg-page/80 py-1 text-soft">지도를 눌러 위치를 지정하세요</div>
      </div>
      <div class="flex items-center justify-between gap-2 text-[10px]">
        <span id="coord-text" class="font-mono text-muted min-w-0 break-keep"></span>
        <div class="flex gap-1.5 flex-shrink-0">
          <button data-action="here" class="btn-ghost !py-1 whitespace-nowrap"><i class="fa-solid fa-location-crosshairs mr-1"></i>현재 위치</button>
          <button data-action="clear-pos" class="btn-ghost !py-1 text-muted whitespace-nowrap">위치 지우기</button>
        </div>
      </div>
      <div class="flex items-center justify-between gap-2 pt-1 border-t border-line/5">
        <span id="google-status" class="text-[10px] text-muted min-w-0">구글 지도 정보: 링크를 넣으면 자동으로 가져와요</span>
        <button data-action="google" class="btn-ghost !py-1 flex-shrink-0"><i class="fa-brands fa-google mr-1"></i>가져오기</button>
      </div>
    </div>

    <form id="place-form" class="space-y-2.5">
      <div>
        <div class="flex items-center justify-between mb-1">
          <label class="label !mb-0">이름 *</label>
          <button type="button" data-action="ai-fill" class="text-[10px] px-2 py-0.5 rounded-lg bg-ai-500/20 text-ai-200 border border-ai-400/40 font-bold">
            <i class="fa-solid fa-wand-magic-sparkles mr-1"></i>AI로 정보 채우기</button>
        </div>
        <input name="name" class="input" required maxlength="100" value="${p.name || ''}">
        <div id="ai-result" class="hidden mt-2 p-2.5 rounded-xl bg-ai-500/10 border border-ai-400/30 text-[10px] text-ai-100 space-y-1.5"></div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div><label class="label">카테고리</label>
          <select name="category_id" class="input">
            <option value="">없음</option>
            ${cats.map((c) => html`<option value="${c.id}" ${c.id === p.category_id ? 'selected' : ''}>${c.name}${c.trip_id ? '' : ' (기본)'}</option>`)}
          </select></div>
        <div><label class="label">지역</label><input name="zone" class="input" maxlength="50" value="${p.zone || ''}" placeholder="예: 난바"></div>
      </div>
      <div><label class="label">대표 메뉴 / 볼거리</label><input name="signature" class="input" maxlength="200" value="${p.signature || ''}"></div>
      <details class="rounded-xl border border-line/10 p-2" ${['description', 'visit_tip', 'warn_badge', 'price_min', 'price_max', 'source', 'youtube_url']
        .some((k) => p[k] != null && p[k] !== '') ? 'open' : ''}>
        <summary class="label !mb-0 cursor-pointer">더 적기 · 상세 안내, 팁, 가격, 출처</summary>
        <div class="space-y-2.5 pt-2">
      <div><label class="label">상세 안내</label><textarea name="description" class="input" rows="3" maxlength="2000">${p.description || ''}</textarea></div>
      <div class="grid grid-cols-2 gap-2">
        <div><label class="label">웨이팅 / 방문 팁</label><input name="visit_tip" class="input" maxlength="300" value="${p.visit_tip || ''}"></div>
        <div><label class="label">주의 뱃지</label><input name="warn_badge" class="input" maxlength="30" value="${p.warn_badge || ''}" placeholder="예: 화요 휴무"></div>
      </div>
      <div class="grid grid-cols-[1fr_1fr_auto] gap-2">
        <div><label class="label">최저가</label><input name="price_min" type="number" min="0" step="any" class="input" value="${p.price_min ?? ''}"></div>
        <div><label class="label">최고가</label><input name="price_max" type="number" min="0" step="any" class="input" value="${p.price_max ?? ''}"></div>
        <div><label class="label">통화</label><input name="price_currency" class="input w-16 uppercase" maxlength="3" value="${isCurrencyCode(p.price_currency) ? p.price_currency : isCurrencyCode(store.budget?.local_currency) ? store.budget.local_currency : ''}"></div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div><label class="label">출처</label><input name="source" class="input" maxlength="50" value="${p.source || ''}" placeholder="예: 유튜버 이름"></div>
        <div><label class="label">유튜브 링크</label><input name="youtube_url" class="input" maxlength="500" value="${p.youtube_url || ''}"></div>
      </div>
        </div>
      </details>
      <label class="flex items-center gap-2 text-xs text-soft py-1">
        <input type="checkbox" name="is_anchor" ${p.is_anchor ? 'checked' : ''} class="accent-brand-check"> 거리 계산 기준점으로 사용 (숙소, 역 등)
      </label>
      <button class="btn-primary" type="submit">${id ? '수정 저장' : '장소 추가'}</button>
    </form>
  `, (el) => {
    // ----- 위치 선택 미니 지도 -----
    const center = pos.lat != null ? [pos.lat, pos.lng] : near ? [near.lat, near.lng] : [35.68, 139.76];
    const pm = createMap($('#picker-map', el), { center, zoom: pos.lat != null || near ? 15 : 4 });
    let pin = null;
    setTimeout(() => pm.invalidateSize(), 300);

    function setPos(lat, lng, { fly = true, note = '' } = {}) {
      pos.lat = lat; pos.lng = lng;
      if (lat == null) { pin?.remove(); pin = null; renderCoord(note); return; }
      if (!pin) pin = draggablePin(pm, [lat, lng], (ll) => { pos.lat = +ll.lat.toFixed(6); pos.lng = +ll.lng.toFixed(6); renderCoord('핀 위치 조정됨'); });
      else pin.setLatLng([lat, lng]);
      if (fly) pm.setView([lat, lng], 16);
      renderCoord(note);
    }
    function renderCoord(note) {
      $('#coord-text', el).textContent = pos.lat != null ? `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}${note ? ` · ${note}` : ''}` : (note || '위치 없음 (지도에 안 보여요)');
      $('#picker-hint', el).classList.toggle('hidden', pos.lat != null);
    }
    if (pos.lat != null) setPos(pos.lat, pos.lng, { fly: false }); else renderCoord();
    pm.on('click', (e) => setPos(+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6), { fly: false, note: '직접 지정' }));

    const form = $('#place-form', el);
    function renderAiResult(r, count) {
      const box = $('#ai-result', el);
      setHTML(box, html`
        <p><i class="fa-solid fa-wand-magic-sparkles mr-1"></i><b>AI 초안</b>${count ? ` · ${count}개 항목 채움` : ''} · 가격·휴무는 틀릴 수 있으니 확인하세요.
          ${!r.grounded ? html`<span class="text-warn-300">검색 없이 만든 결과라 대표 메뉴·소개만 채웠어요.</span>`
            : !r.sources?.length ? html`<span class="text-soft">검색은 했지만 근거 링크를 받지 못했어요.</span>` : ''}</p>
        ${!r.grounded && hasEstimate(r.fields) ? html`
          <div class="p-2 rounded-lg bg-warn-500/10 border border-warn-500/30 text-warn-100 space-y-1">
            <p><b>AI 추정 (검색 근거 없음)</b></p>
            ${r.fields.price_min || r.fields.price_max ? html`<p>1인 ${r.fields.price_min ?? '?'} ~ ${r.fields.price_max ?? '?'} ${r.fields.price_currency || ''}</p>` : ''}
            ${r.fields.warn_badge ? html`<p>주의: ${r.fields.warn_badge}</p>` : ''}
            ${r.fields.visit_tip ? html`<p>팁: ${r.fields.visit_tip}</p>` : ''}
            <button type="button" data-action="ai-apply-estimate" class="px-2 py-0.5 rounded bg-warn-500/20 border border-warn-400/40 font-bold">그래도 빈 칸에 넣기</button>
          </div>` : ''}
        ${aiEvidence(r)}`);
      box._estimate = r.grounded ? null : r.fields;
      box.classList.remove('hidden');
    }

    function hasEstimate(f = {}) {
      return f.price_min != null || f.price_max != null || f.warn_badge || f.visit_tip;
    }

    // 실패 시 어떤 모델/한도에 걸렸는지 보여줌 (원인 파악용)
    function renderAiError(e) {
      if (!e.attempts?.length) return;
      const box = $('#ai-result', el);
      setHTML(box, html`
        <p class="text-danger-200"><b>AI 호출 실패 상세</b> (이 내용을 알려주시면 원인을 바로 알 수 있어요)</p>
        ${e.attempts.map((a) => html`<p class="font-mono break-all text-soft">${a.model} · ${a.grounded ? '검색' : '검색 없음'} · ${a.status}${a.quota ? ` · ${a.quota}` : ''}</p>`)}`);
      box.classList.remove('hidden');
    }

    const autoFilled = {};   // 필드명 → { value, source } 마지막으로 자동 입력한 값
    // source: 'link' | 'google' | 'ai'. 구글이 채운 사실 정보는 AI 가 덮어쓰지 않음
    const fill = (name, value, source = 'link') => {
      const input = form.elements[name];
      if (!input || value == null || value === '') return false;
      const cur = input.value.trim();
      const prev = autoFilled[name];
      if (cur && cur !== prev?.value) return false;                       // 사용자가 직접 쓴 값은 보존
      if (cur && prev?.source === 'google' && source === 'ai') return false;
      input.value = String(value);
      input.closest('details')?.setAttribute('open', '');   // 자동으로 채운 칸은 보이게
      autoFilled[name] = { value: input.value.trim(), source };
      const ring = source === 'google' ? 'ring-ok-400/60' : 'ring-ai-400/60';
      input.classList.add('ring-1', ring);
      setTimeout(() => input.classList.remove('ring-1', ring), 1500);
      return true;
    };

    // ----- 구글 장소 정보 -----
    let google = googleFromPlace(p);   // 저장 시 함께 기록
    let googleChanged = false;         // 이번 편집에서 새로 가져왔을 때만 구글 칸을 저장
    function renderGoogleStatus(text, tone = 'muted') {
      const elS = $('#google-status', el);
      elS.className = `text-[10px] min-w-0 ${tone === 'ok' ? 'text-ok-300' : tone === 'warn' ? 'text-warn-300' : tone === 'error' ? 'text-danger-300' : 'text-muted'}`;
      elS.textContent = text;
    }
    if (google) {
      renderGoogleStatus(`구글 지도 정보 있음${google.rating ? ` · ★${google.rating}` : ''}${google.openingHours?.weekday?.length ? ' · 영업시간' : ''}`, 'ok');
    }

    async function loadGoogle({ name, address, lat, lng, cacheKey, auto = false } = {}) {
      const q = {
        tripId: store.tripId,
        placeId: google?.placeId || null,
        name: name || form.elements.name.value.trim() || null,
        address: address || null,
        zone: form.elements.zone.value.trim() || null,
        destination: store.trip.destination || null,
        lat: lat ?? pos.lat, lng: lng ?? pos.lng,
      };
      if (!q.placeId && !q.name) { if (!auto) toast('이름을 먼저 입력하거나 링크를 넣어 주세요.', 'error'); return; }
      renderGoogleStatus('구글 지도에서 정보를 가져오는 중...');
      try {
        const r = await fetchPlaceDetails(q, { cacheKey });
        const g = r.place;
        google = g;
        googleChanged = true;
        const far = r.distance != null && r.distance > REVIEW_DISTANCE_M;
        fill('name', g.name, 'google');
        if (g.lat != null && !far) setPos(g.lat, g.lng, { note: '구글 지도 위치' });
        fill('zone', g.zone, 'google');
        if (g.priceMin || g.priceMax) {
          fill('price_min', g.priceMin, 'google');
          fill('price_max', g.priceMax, 'google');
          fill('price_currency', g.priceCurrency, 'google');
        }
        if (g.warnBadge) {
          const closed = g.businessStatus === 'CLOSED_PERMANENTLY' || g.businessStatus === 'CLOSED_TEMPORARILY';
          if (closed) { form.elements.warn_badge.value = g.warnBadge; autoFilled.warn_badge = { value: g.warnBadge, source: 'google' }; }
          else fill('warn_badge', g.warnBadge, 'google');
        }
        const catSel = form.elements.category_id;
        if (g.kind && !catSel.value) {
          const c = store.globalCategories.find((x) => x.kind === g.kind);
          if (c) { catSel.value = c.id; catSel.dataset.auto = '1'; }   // 종류만 보고 고른 값 → AI 결과로 바뀔 수 있음
        }
        // 새 장소이고 숙소·역이면 거리 계산 기준점으로 미리 체크 (해제 가능)
        if (!id && (g.kind === 'lodging' || g.kind === 'transit') && !form.elements.is_anchor.dataset.touched) {
          form.elements.is_anchor.checked = true;
        }
        const parts = [g.rating ? `★${g.rating}${g.ratingCount ? ` (${g.ratingCount.toLocaleString()})` : ''}` : null,
          g.openingHours?.weekday?.length ? '영업시간' : null, g.priceMin || g.priceMax ? '가격대' : null].filter(Boolean);
        if (far) {
          renderGoogleStatus(`구글 위치가 링크 위치와 ${r.distance}m 떨어져 있어요. 다른 지점일 수 있으니 이름을 확인하세요.`, 'warn');
        } else if (g.businessStatus === 'CLOSED_PERMANENTLY') {
          renderGoogleStatus('구글 지도에 폐업으로 표시된 곳이에요.', 'error');
        } else {
          renderGoogleStatus(`구글 지도 정보 반영${parts.length ? ` · ${parts.join(' · ')}` : ''}`, 'ok');
        }
      } catch (e) {
        renderGoogleStatus(e.code === 'OFFLINE' ? '오프라인이라 구글 정보를 가져오지 못했어요.' : e.message, 'error');
        if (!auto) toast(e.message, 'error');
      }
    }

    async function fetchLink() {
      const url = $('#link-input', el).value.trim();
      if (!url) return;
      if (!isGoogleMapsUrl(url)) { toast('구글 맵 링크가 아닙니다.', 'error'); return; }
      const btn = el.querySelector('[data-action="fetch-link"]');
      btn.disabled = true; btn.textContent = '...';
      try {
        const r = await lookupMapsLink(url);
        fill('name', r.name);
        if (r.lat != null) setPos(r.lat, r.lng, { note: r.precision === 'pin' ? '링크에서 가져옴' : '지도 중심 좌표 · 핀을 확인하세요' });
        // 링크를 붙여넣으면 구글 지도 정보 자동 조회 (같은 링크는 다시 조회하지 않음)
        if (r.name || r.address) {
          google = null;   // 다른 장소 링크로 바꾼 경우 이전 place_id 를 쓰지 않도록
          await loadGoogle({ name: r.name, address: r.address, lat: r.lat, lng: r.lng, cacheKey: `link:${r.resolvedUrl || url}`, auto: true });
        }
        if (pos.lat == null && r.query) {
          // 구글 조회도 실패한 경우에만 무료 주소 검색으로 대체
          $('#search-input', el).value = r.query;
          toast('위치를 찾지 못해 주소로 검색합니다. 결과를 고른 뒤 핀을 확인해 주세요.');
          await search();
        } else if (pos.lat == null) {
          toast('링크에서 위치를 찾지 못했습니다. 지도를 눌러 지정해 주세요.', 'error');
        }
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        btn.disabled = false; btn.textContent = '가져오기';
      }
    }

    let lastSearch = 0;
    async function search() {
      const q = $('#search-input', el).value.trim();
      if (!q) return;
      if (Date.now() - lastSearch < 1100) return;   // Nominatim 초당 1회 제한
      lastSearch = Date.now();
      const box = $('#search-results', el);
      setHTML(box, html`<p class="text-[10px] text-muted">검색 중...</p>`);
      try {
        const rows = await geocode(q, { near: pos.lat != null ? pos : near });
        setHTML(box, rows.length ? html`${rows.map((r, i) => html`
          <button type="button" data-action="pick" data-i="${i}" class="w-full text-left text-[11px] px-2 py-1.5 rounded-lg bg-field/80 hover:bg-raised text-body truncate">
            <i class="fa-solid fa-location-dot text-brand mr-1"></i>${r.label}</button>`)}`
          : html`<p class="text-[10px] text-muted">검색 결과가 없습니다. 지도를 눌러 직접 지정해 주세요.</p>`);
        box._rows = rows;
      } catch (e) {
        setHTML(box, html`<p class="text-[10px] text-danger-300">${e.message}</p>`);
      }
    }

    // AI 결과를 빈 칸에 넣기 (검수를 통과했거나 [그래도 넣기])
    function applyAi(r) {
      const f = r.fields || {};
      // 검색 근거가 없으면 틀리기 쉬운 값(가격·휴무·팁)은 자동으로 넣지 않고 "추정"으로만 보여줌
      const textKeys = r.grounded ? ['signature', 'description', 'visit_tip', 'warn_badge', 'zone'] : ['signature', 'description', 'zone'];
      const filled = textKeys.filter((k) => fill(k, f[k], 'ai'));
      if (r.grounded) {
        if (fill('price_min', f.price_min, 'ai')) filled.push('price_min');
        if (fill('price_max', f.price_max, 'ai')) filled.push('price_max');
        if (f.price_currency) fill('price_currency', f.price_currency, 'ai');
      }
      // 카테고리: 비어 있거나 자동으로 고른 값이면 AI 가 고른 것으로 (없으면 같은 종류의 기본 카테고리)
      const catSel = form.elements.category_id;
      if (!catSel.value || catSel.dataset.auto === '1') {
        const pick = (f.category_id && store.category(f.category_id) ? f.category_id : null)
          || (!catSel.value && f.kind ? store.globalCategories.find((x) => x.kind === f.kind)?.id : null);
        if (pick && pick !== catSel.value) { catSel.value = pick; catSel.dataset.auto = '1'; filled.push('category'); }
      }
      renderAiResult(r, filled.length);
      toast(filled.length ? `${filled.length}개 항목을 채웠어요. 확인 후 저장하세요.` : '새로 채울 수 있는 정보가 없었어요.');
    }
    // 종류가 맞지 않는 결과: 넣지 않고 이유 + [그래도 넣기]
    function renderAiMismatch(r, message, force) {
      const box = $('#ai-result', el);
      setHTML(box, html`
        <p class="text-warn-200"><i class="fa-solid fa-triangle-exclamation mr-1"></i><b>넣지 않았어요</b> · ${message}</p>
        ${r.fields?.description ? html`<p class="text-soft">AI 답: ${r.fields.description}</p>` : ''}
        <button type="button" data-action="ai-force" class="px-2 py-0.5 rounded bg-warn-500/20 border border-warn-400/40 font-bold text-warn-100">그래도 빈 칸에 넣기</button>
        ${aiEvidence(r)}`);
      box._force = () => { box._force = null; force(); };
      box.classList.remove('hidden');
    }

    const off = delegate(el, {
      'fetch-link': fetchLink,
      search,
      pick: (b) => {
        const r = $('#search-results', el)._rows?.[+b.dataset.i];
        if (!r) return;
        setPos(r.lat, r.lng, { note: '검색 결과' });
        fill('name', r.name);
        setHTML($('#search-results', el), html``);
      },
      here: async () => {
        try { const g = await currentPosition(); setPos(g.lat, g.lng, { note: '현재 위치' }); }
        catch (e) { toast(e.message, 'error'); }
      },
      'clear-pos': () => setPos(null, null, { note: '위치 없음' }),
      google: async (b) => {
        if (b.dataset.busy) return;
        b.dataset.busy = '1';
        try { await loadGoogle(); } finally { delete b.dataset.busy; }
      },
      'ai-fill': async (b) => {
        const name = form.elements.name.value.trim();
        if (!name) { toast('이름을 먼저 입력하거나 링크로 가져와 주세요.', 'error'); return; }
        if (b.dataset.busy) return;
        b.dataset.busy = '1';
        const label = b.innerHTML;
        const ticker = progressTicker((text) => { b.textContent = text; });
        // 이 장소의 종류 (구글 분류 → 직접 고른 카테고리): AI 에게 알려 주고, 결과가 다르면 넣지 않음
        const knownKind = google?.kind || store.category(form.elements.category_id.value)?.kind || null;
        try {
          const r = await enrichPlace({
            knownKind,
            tripId: store.tripId, name,
            zone: form.elements.zone.value.trim() || null,
            destination: store.trip.destination || null,
            lat: pos.lat, lng: pos.lng,
            mapsUrl: $('#link-input', el).value.trim() || null,
            currency: store.budget?.local_currency || null,
            facts: google ? {
              hours: google.openingHours?.weekday || [],
              priceMin: google.priceMin ?? null, priceMax: google.priceMax ?? null, priceCurrency: google.priceCurrency ?? null,
              closed: google.warnBadge || null,
            } : null,
            // AI 가 이 중에서 카테고리를 고름 (커스텀 먼저)
            categories: store.categories().map((c) => ({ id: c.id, name: c.name, kind: c.kind })).slice(0, 40),
          }, ticker.onEvent);
          const f = r.fields || {};
          const chk = checkEnrich({ knownKind, aiKind: f.kind });
          if (!chk.ok) {
            renderAiMismatch(r, chk.message, () => applyAi(r));
            toast('AI 결과가 이 장소와 맞지 않아 넣지 않았어요. 아래에서 확인해 주세요.', 'error');
            return;
          }
          applyAi(r);
        } catch (e) {
          toast(e.message, 'error');
          renderAiError(e);
        } finally {
          ticker.stop();
          delete b.dataset.busy;
          b.innerHTML = label;
        }
      },
      'ai-force': () => $('#ai-result', el)._force?.(),
      'ai-apply-estimate': () => {
        const est = $('#ai-result', el)._estimate || {};
        const done = ['price_min', 'price_max', 'price_currency', 'visit_tip', 'warn_badge'].filter((k) => est[k] != null && fill(k, est[k], 'ai'));
        toast(done.length ? '추정값을 넣었어요. 꼭 확인해 주세요.' : '넣을 수 있는 빈 칸이 없어요.');
      },
    });
    $('#link-input', el).addEventListener('paste', () => setTimeout(fetchLink, 0));
    // 공유로 받은 링크: 넣고 바로 가져오기
    if (link && !id) { $('#link-input', el).value = link; setTimeout(fetchLink, 0); }
    // 사용자가 기준점 체크를 직접 바꿨으면 자동 체크하지 않음
    form.elements.is_anchor.addEventListener('change', (e) => { e.target.dataset.touched = '1'; });
    // 사용자가 카테고리를 직접 고르면 자동 선택이 덮어쓰지 않음
    form.elements.category_id.addEventListener('change', (e) => { delete e.target.dataset.auto; });

    // AI 추천에서 [추가]로 온 경우: 추천 내용을 초안으로 넣고 구글 지도에서 실제 장소를 확인
    if (prefill && !id) {
      fill('name', prefill.name, 'ai');
      fill('zone', prefill.zone, 'ai');
      fill('description', prefill.reason, 'ai');
      fill('warn_badge', prefill.warn, 'ai');
      if (prefill.price_min != null || prefill.price_max != null) {
        fill('price_min', prefill.price_min, 'ai');
        fill('price_max', prefill.price_max, 'ai');
        fill('price_currency', prefill.currency, 'ai');
      }
      const catId = (prefill.category_id && store.category(prefill.category_id) ? prefill.category_id : null)
        || (prefill.kind && store.globalCategories.find((x) => x.kind === prefill.kind)?.id);
      if (catId && !form.elements.category_id.value) form.elements.category_id.value = catId;
      // 현지 이름이 있으면 그걸로 찾는 게 더 정확함. 실패하면 상태 줄에 "찾지 못함"이 표시됨
      loadGoogle({ name: prefill.local_name || prefill.name, auto: true });
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formValues(form);
      const link = $('#link-input', el).value.trim();
      const cur = (v.price_currency || '').toUpperCase();
      if (link && link !== (p.maps_url || '') && !safeUrl(link)) { toast('지도 링크는 https:// 로 시작해야 해요. 지우려면 칸을 비워 주세요.', 'error'); return; }
      if (v.youtube_url && v.youtube_url.length > MAPS_URL_MAX) { toast('유튜브 링크가 너무 길어요(500자까지). 짧은 공유 링크를 넣어 주세요.', 'error'); return; }
      if (v.youtube_url && !safeUrl(v.youtube_url)) { toast('유튜브 링크는 https:// 로 시작해야 해요.', 'error'); return; }
      const hadPin = p.lat != null; const hasPin = pos.lat != null;
      const pinMovedM = !id ? 0 : hadPin && hasPin ? distanceKm(p, pos) * 1000 : hadPin !== hasPin ? Infinity : 0;
      if ((v.price_min != null || v.price_max != null) && !isCurrencyCode(cur)) {
        toast('가격 통화는 JPY 처럼 영문 3글자로 입력해 주세요.', 'error');
        return;
      }
      const data = {
        name: v.name,
        category_id: v.category_id,
        zone: v.zone, signature: v.signature, description: v.description,
        visit_tip: v.visit_tip, warn_badge: v.warn_badge,
        price_min: v.price_min != null ? Number(v.price_min) : null,
        price_max: v.price_max != null ? Number(v.price_max) : null,
        price_currency: v.price_min != null || v.price_max != null ? cur : null,
        source: v.source,
        youtube_url: safeUrl(v.youtube_url),
        ...(id ? placeLinkFields({ before: p, link, pinMovedM, googleFetched: googleChanged, googleUrl: google?.mapsUrl })
          : { maps_url: fitMapsUrl(link) || fitMapsUrl(google?.mapsUrl), map_query: null }),
        is_anchor: !!form.elements.is_anchor.checked,
        lat: pos.lat, lng: pos.lng,
        ...(googleChanged ? googleColumns(google) : {}),
      };
      // 위치 검토 대기 중이던 장소의 핀을 직접 옮겼으면 검토 완료로 처리
      if (id && geoReviewOf(p) && !googleChanged && (pos.lat !== p.lat || pos.lng !== p.lng)) data.geo_review = null;
      if (id) {
        const patch = changedFields(p, data);   // 바뀐 칸만: 그사이 동행자가 고친 칸은 그대로
        if (Object.keys(patch).length) store.update('places', id, patch);
      } else store.insert('places', data);
      closeSheet();
      const done = id ? '수정했습니다.' : '장소를 추가했습니다.';
      // 긴 링크를 그대로 못 넣은 경우: 장소는 저장하고 링크가 어떻게 됐는지 알림
      if (isLongMapsUrl(link) && link !== (p.maps_url || '')) {
        const kept = data.maps_url;
        toast(`${done} 지도 링크는 500자를 넘어 넣지 못했어요. ${!kept ? '링크 없이 저장했고, 길찾기는 위치나 이름으로 찾아요.'
          : kept === p.maps_url ? '예전 링크를 그대로 뒀어요.' : '구글에서 받은 짧은 링크로 저장했어요.'}`);
      } else toast(done);
    });

    return () => { off(); pm.remove(); };
  });
}

// "일정에 넣기" 기본 날짜: 여행 중이면 오늘, 아니면 여행 첫날
function defaultScheduleDay(store) {
  const days = dateRange(store.trip.start_date, store.trip.end_date);
  const today = todayIn(store.trip.timezone);
  return days.includes(today) ? today : days[0] || today;
}

// 등록된 장소 1곳에 구글 정보 반영 (place_id 가 있으면 1건, 없으면 검색 포함 2건)
export async function refreshFromGoogle(store, p) {
  const r = await fetchPlaceDetails({
    tripId: store.tripId,
    placeId: p.google_place_id || null,
    name: p.name, zone: p.zone || null, destination: store.trip.destination || null,
    lat: p.lat ?? null, lng: p.lng ?? null,
  });
  const { patch, review } = mergeIntoExisting(p, r.place, r.distance);
  store.update('places', p.id, patch);
  return { review, place: r.place, distance: r.distance };
}


// =====================================================================
// 구글 위치 검토 (places.geo_review)
//  - review: 구글 위치가 300m 넘게 떨어져 좌표를 바꾸지 않은 곳 → 바꾸기 / 유지 / 직접 수정
//  - auto:   300m 이내라 자동으로 바꾼 곳 → 이대로 두기 / 되돌리기
// =====================================================================
function geoReviewCard(p) {
  const g = geoReviewOf(p);
  if (!g) return '';
  if (g.type === 'review') {
    return html`
      <div class="p-3 mb-3 rounded-2xl bg-warn-500/10 border border-warn-500/30 text-[11px]">
        <p class="text-warn-200 font-bold"><i class="fa-solid fa-location-dot mr-1"></i>위치 확인 필요</p>
        <p class="text-warn-100/80 mt-0.5">구글이 찾은 "${g.name || '?'}" 위치가 지금 핀과 ${distanceText(g.distance)} 떨어져 있어요.</p>
        <button data-action="geo-open" class="mt-2 w-full py-2 rounded-xl bg-warn-500/20 text-warn-100 font-bold border border-warn-500/40">지도에서 비교하기</button>
      </div>`;
  }
  return html`
    <div class="flex items-center justify-between gap-2 px-3 py-2 mb-3 rounded-xl bg-field/70 border border-line/10 text-[10px] text-muted">
      <span><i class="fa-brands fa-google mr-1"></i>구글 좌표로 바뀜 (${distanceText(g.distance)})</span>
      <span class="flex gap-2 flex-shrink-0">
        <button data-action="geo-open" class="text-brand font-bold">비교 · 되돌리기</button>
        <button data-action="geo-keep" class="text-soft">확인</button>
      </span>
    </div>`;
}

export async function openGeoReview(store, type = 'review', { startId = null, onDone = null } = {}) {
  await loadMapLib();
  const queue = geoReviewList(store.list('places'), type).map((p) => p.id);
  if (!queue.length) { toast(type === 'review' ? '확인할 위치가 없어요.' : '자동으로 바뀐 위치가 없어요.'); return; }
  let idx = Math.max(0, startId ? queue.indexOf(startId) : 0);
  const decided = new Set();

  const isReview = type === 'review';
  openSheet(html`
    <div class="flex items-center justify-between mb-2">
      <h3 class="text-sm font-black text-strong">${isReview ? '위치 확인' : '자동으로 바뀐 위치'}</h3>
      <span id="gr-count" class="text-[11px] text-muted font-mono"></span>
    </div>
    <div id="gr-map" class="w-full h-56 rounded-2xl overflow-hidden border border-line/10"></div>
    <div class="flex items-center gap-3 text-[10px] text-muted mt-1.5 px-1">
      <span><span class="inline-block w-2 h-2 rounded-full bg-danger-400 mr-1"></span>${isReview ? '지금 저장된 핀' : '바뀌기 전'}</span>
      <span><span class="inline-block w-2 h-2 rounded-full bg-info-400 mr-1"></span>${isReview ? '구글 위치' : '지금 (구글)'}</span>
    </div>
    <div id="gr-info" class="mt-2"></div>
    <div id="gr-actions" class="mt-2 space-y-2"></div>
    <div class="flex justify-between mt-2">
      <button data-action="prev" class="text-[11px] text-muted px-2 py-1"><i class="fa-solid fa-chevron-left mr-1"></i>이전</button>
      <button data-action="next" class="text-[11px] text-muted px-2 py-1">건너뛰기<i class="fa-solid fa-chevron-right ml-1"></i></button>
    </div>
  `, (el) => {
    const gm = createMap($('#gr-map', el), { zoom: 14 });
    const layer = L.layerGroup().addTo(gm);
    const dot = (c) => L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9],
      html: `<div style="width:18px;height:18px;border-radius:50%;background:${c};border:2px solid #fff;box-shadow:0 0 8px ${c}"></div>` });

    function show() {
      const p = store.get('places', queue[idx]);
      const g = geoReviewOf(p);
      $('#gr-count', el).textContent = `${idx + 1} / ${queue.length}`;
      layer.clearLayers();
      if (!p || !g || decided.has(p.id)) {
        setHTML($('#gr-info', el), html`<p class="text-xs text-ok-300 font-bold text-center py-3">${p ? `"${p.name}" 은(는) 처리했어요.` : '삭제된 장소예요.'}</p>`);
        setHTML($('#gr-actions', el), '');
        return;
      }
      const a = isReview ? [p.lat, p.lng] : [g.prevLat, g.prevLng];   // 빨강
      const b = isReview ? [g.lat, g.lng] : [p.lat, p.lng];           // 파랑
      L.marker(a, { icon: dot('#fb7185') }).addTo(layer);
      L.marker(b, { icon: dot('#38bdf8') }).addTo(layer);
      L.polyline([a, b], { color: '#e2e8f0', weight: 2, dashArray: '6 6', opacity: 0.8 }).addTo(layer);
      setTimeout(() => { gm.invalidateSize(); gm.fitBounds(L.latLngBounds([a, b]), { padding: [36, 36], maxZoom: 17 }); }, 60);

      setHTML($('#gr-info', el), html`
        <div class="p-3 rounded-2xl glass-card text-[11px] space-y-0.5">
          <p class="text-strong font-bold truncate">${p.name}</p>
          ${isReview ? html`<p class="text-muted truncate">구글: <span class="text-info-300">${g.name || '?'}</span></p>` : ''}
          <p class="text-muted">두 위치 차이 <b class="text-warn-200">${distanceText(g.distance)}</b>${p.zone ? html` · ${p.zone}` : ''}</p>
        </div>`);
      setHTML($('#gr-actions', el), isReview ? html`
        <button data-action="use-google" class="btn-primary w-full">구글 위치로 바꾸기</button>
        <div class="grid grid-cols-2 gap-2">
          <button data-action="keep" class="btn-ghost py-2.5">지금 위치 유지</button>
          <button data-action="edit" class="btn-ghost py-2.5"><i class="fa-solid fa-pen mr-1"></i>직접 수정</button>
        </div>` : html`
        <div class="grid grid-cols-2 gap-2">
          <button data-action="keep" class="btn-ghost py-2.5">이대로 두기</button>
          <button data-action="revert" class="btn-ghost py-2.5 text-warn-200"><i class="fa-solid fa-rotate-left mr-1"></i>되돌리기</button>
        </div>`);
    }

    function decide(patch, msg) {
      const id = queue[idx];
      store.update('places', id, { ...patch, geo_review: null });
      decided.add(id);
      toast(msg);
      const next = queue.findIndex((qid, i) => i > idx && !decided.has(qid));
      const any = next >= 0 ? next : queue.findIndex((qid) => !decided.has(qid));
      if (any < 0) { onDone ? onDone() : closeSheet(); toast(isReview ? '위치 확인을 모두 마쳤어요.' : '모두 확인했어요.'); return; }
      idx = any; show();
    }

    const off = delegate(el, {
      'use-google': () => { const g = geoReviewOf(store.get('places', queue[idx])); decide({ lat: g.lat, lng: g.lng }, '구글 위치로 바꿨어요.'); },
      keep: () => decide({}, '지금 위치를 그대로 두었어요.'),
      revert: () => { const g = geoReviewOf(store.get('places', queue[idx])); decide({ lat: g.prevLat, lng: g.prevLng }, '이전 위치로 되돌렸어요.'); },
      // 편집기로 이동: 검토 기록은 DB 에 남아 있어서 나중에 다시 이어서 볼 수 있음
      edit: () => openPlaceEditor(store, queue[idx], {}),
      prev: () => { idx = (idx - 1 + queue.length) % queue.length; show(); },
      next: () => { idx = (idx + 1) % queue.length; show(); },
    });
    show();
    return () => { off(); gm.remove(); };
  });
}
