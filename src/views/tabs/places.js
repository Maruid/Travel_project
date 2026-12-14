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
import { bottomNavHeight, isPcWidth } from '../../lib/screen.js';
import { expenseCatOf } from '../../lib/expense-view.js';
import { openSheet, closeSheet, toast, emptyCard, ask } from '../../components/ui.js';
import { changedFields, placeLinkFields, fitMapsUrl, isLongMapsUrl, MAPS_URL_MAX } from '../../lib/patch.js';
import { walkInfo, priceRange, priceInHome, distanceKm, money } from '../../lib/format.js';
import { isCurrencyCode } from '../../lib/currency.js';
import { lookupMapsLink, geocode, currentPosition, enrichPlace } from '../../lib/place-lookup.js';
import { progressTicker, timingText, sourceLabel } from '../../lib/ai-stream.js';
import { isGoogleMapsUrl } from '../../lib/maps-link.js';
import { takePendingShare } from '../../lib/share-in.js';
import { color } from '../../lib/safe.js';
import { ic, faIc } from '../../lib/icon-html.js';
import { splitScroll, sheetTakesGesture, sheetMaxOff, cardMapHeight, releaseVelocity } from '../../lib/sheet-scroll.js';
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
import { todayIn, dateRange, dotDate } from '../../lib/format.js';
import { toZoned, fromZoned } from '../../lib/zoned-time.js';

// 지도 높이 세 단계 (장소 탭 높이 대비 %)
// 지도 높이: 기본 높이(%)는 손잡이로 끌어 정하고 기기에 기억. 지도는 크기가 그대로이고
//   목록 판이 손가락을 따라 지도 위로 올라옴(작은 지도 140px 만 남을 때까지).
//   카드를 고르거나 목록 맨 위에서 더 내리거나 손잡이를 누르면 판이 내려감
const MAP_DEFAULT_PCT = 45;
const MAP_COMPACT_PX = 140;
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
    ${r.queries?.length ? html`<p class="text-text-2"><span class="text-text-3">AI가 검색한 말:</span> ${r.queries.join(' · ')}</p>` : ''}
    ${r.sources?.length ? html`
      <div class="space-y-0.5">
        <p class="text-text-3">참고한 페이지</p>
        ${r.sources.map((s) => html`
          <a href="${s.uri}" target="_blank" rel="noopener" class="flex items-center justify-between gap-2 min-h-11 px-2 rounded-8 bg-surface text-ai-text">
            <span class="truncate">${sourceLabel(s)}</span><span class="flex-shrink-0 flex items-center gap-1 text-text-3">열기 ${ic('ext', 16)}</span></a>`)}
      </div>` : ''}
    ${t ? html`<p class="text-text-3">${t}</p>` : ''}`;
}

// 뱃지: 아이콘이 있어도 높이가 같도록 고정 높이 + 가운데 정렬
const BADGE = 'inline-flex items-center gap-1 h-5 px-2 rounded-full text-caption1 font-semibold leading-none whitespace-nowrap';
const NEUTRAL = 'bg-fill text-text-2';

// 영업 상태 뱃지 색
const HOURS_CLS = {
  open: 'bg-positive-soft text-positive-text',
  closing: 'bg-caution-soft text-caution-text',
  before: NEUTRAL,
  closed_now: 'bg-fill text-text-3',
  closed_today: 'bg-negative-soft text-negative-text',
};

// 목록 카드의 뱃지는 하나만: 주의 문구 > 오늘 휴무 > 곧 마감 (DESIGN_RULES 2장)
function listBadge(p, hs) {
  // 직접 적은 주의 문구는 길면 줄이고, 시각이 든 영업 뱃지는 끝까지 보임 (이름이 대신 줄어듦)
  if (p.warn_badge) return html`<span class="${BADGE} bg-negative-soft text-negative-text flex-shrink-0 max-w-2/3">${ic('warn', 16)}<span class="truncate">${p.warn_badge}</span></span>`;
  if (hs?.state === 'closed_today' || hs?.state === 'closing') return html`<span class="${BADGE} ${HOURS_CLS[hs.state]} flex-shrink-0">${ic('warn', 16)}${hs.text}</span>`;
  return null;
}

// 상세 화면의 뱃지
export function placeBadges(p, cat, tz) {
  const out = [];
  // 영업 상태 (구글 영업시간이 있는 곳만, 여행지 시간 기준)
  const hs = tz ? hoursStatus(p.opening_hours, tz) : null;
  if (hs) out.push(html`<span class="${BADGE} ${HOURS_CLS[hs.state]}">${ic('clock', 16)}${hs.text}</span>`);
  if (p.visited_at) out.push(html`<span class="${BADGE} bg-positive-soft text-positive-text">${ic('check', 16)}다녀옴</span>`);
  if (cat) out.push(html`<span class="${BADGE} ${NEUTRAL}"><span class="flex" data-ink style="--ink:${color(cat.color)}">${faIc(cat.icon, 16)}</span>${cat.name}</span>`);
  if (p.warn_badge) out.push(html`<span class="${BADGE} bg-negative-soft text-negative-text">${ic('warn', 16)}${p.warn_badge}</span>`);
  if (p.is_anchor) out.push(html`<span class="${BADGE} bg-brand-soft text-brand-text">기준점</span>`);
  if (p.source) out.push(html`<span class="${BADGE} bg-ai-soft text-ai-text">${ic('youtube', 16)}${p.source}</span>`);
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
      <div id="map-loading" class="absolute inset-0 flex items-center justify-center gap-1.5 text-label2 text-text-2">
        ${ic('map', 16)}<span>지도 불러오는 중…</span></div>
      <div id="map" class="w-full h-full z-10"></div>
      <!-- 기준점: 작은 버튼 하나 → 고르기 창 (보이는 높이 36, 누르는 높이 44) -->
      <button data-action="anchor-pick" class="absolute top-1 left-2 z-20 max-w-3/5 h-11 flex items-center" aria-label="거리 기준점">
        <span class="h-9 min-w-0 pl-2.5 pr-2 rounded-full bg-surface border border-line shadow-float flex items-center gap-1 text-label2 text-text font-semibold">
          ${ic('location', 16, 'text-brand-text')}<span id="anchor-label" class="truncate">기준점</span>${ic('chevD', 16, 'text-text-3')}</span>
      </button>
      <!-- 지도 보기 카드에서만: 목록 헤더의 필터 버튼이 같은 모양으로 판 바로 위(왼쪽)에 -->
      <div id="map-filter" class="hidden absolute bottom-2 left-3 z-20 rounded-12 bg-surface">
        <button data-action="filter" id="btn-map-filter"></button>
      </div>
      <!-- 내 위치 · 초기화: 오른쪽 아래 세로로 -->
      <div class="absolute bottom-2 right-2 z-20 flex flex-col gap-2">
        <button data-action="gps" class="w-11 h-11 rounded-full bg-surface border border-line shadow-float flex items-center justify-center text-brand-text" title="내 위치" aria-label="내 위치">${ic('compass', 20)}</button>
        <button data-action="reset-view" id="btn-reset-view" class="w-11 h-11 rounded-full bg-surface border border-line shadow-float flex items-center justify-center text-text-2"></button>
      </div>
    </div>
    <!-- 목록 판: 지도 위로 손가락을 따라 올라옴 (transform 만 바뀌어서 지도를 다시 그리지 않음) -->
    <div id="list-sheet" class="absolute inset-x-0 z-10 flex flex-col bg-bg rounded-t-16 border-t border-line-2 will-change-transform">
    <!-- 손잡이: 끌면 지도 기본 높이를 바꾸고, 누르면 판 올리기 ↔ 내리기. 왼쪽은 목록 보기 방식 -->
    <div id="map-handle" class="relative h-8 flex-shrink-0 flex items-center justify-center rounded-t-16 touch-none select-none cursor-row-resize">
      <span class="w-10 h-1 rounded-full bg-line"></span>
      <button data-action="list-mode" class="list-mode-btn"></button>
      <button data-action="toggle-map" class="absolute right-3 -top-1.5 h-11 flex items-center gap-0.5 text-caption1 text-text-2 font-semibold">${ic('chevU', 16)}접기</button>
    </div>
    <div id="map-bar" class="hidden relative w-full h-11 flex-shrink-0 border-b border-line-2">
      <button data-action="toggle-map" class="w-full h-full px-20 flex items-center justify-center gap-1.5 text-label2 text-text-2 font-semibold">
        ${ic('map', 16, 'text-brand-text')}<span id="map-bar-text" class="min-w-0 truncate">지도 펼치기</span>${ic('chevD', 16)}
      </button>
      <button data-action="list-mode" class="list-mode-btn"></button>
    </div>

    <div id="sheet-head" class="flex-shrink-0 px-3">
      <!-- 한 줄 툴바: [필터] [정렬 칩 (좁으면 이 부분만 옆으로 밀림)] [AI] [+] -->
      <div class="flex items-center gap-1 py-1 flex-shrink-0 min-w-0">
        <button data-action="filter" id="btn-filter"></button>
        <div id="sort-chips" class="flex-1 min-w-0 flex items-center gap-1 py-1.5 overflow-x-auto no-scrollbar"></div>
        <button data-action="recommend" title="AI 추천" aria-label="AI 추천" class="touch-area flex-shrink-0 w-9 h-9 rounded-12 bg-ai-soft text-ai-text flex items-center justify-center">${ic('wand', 20)}</button>
        <button data-action="add" title="장소 추가" aria-label="장소 추가" class="touch-area flex-shrink-0 w-9 h-9 rounded-12 bg-brand text-on-brand flex items-center justify-center">${ic('plus', 20)}</button>
      </div>
      <div id="filter-chips" class="hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1.5 flex-shrink-0"></div>
      <button data-action="geo-review" id="geo-banner" class="hidden w-full mb-1.5 px-3 h-11 flex-shrink-0 rounded-12 bg-caution-soft text-label2 text-caution-text font-semibold flex items-center justify-between">
        <span class="flex items-center gap-1.5">${ic('location', 16)}<span id="geo-banner-text"></span></span><span class="flex items-center">검토${ic('chevR', 16)}</span>
      </button>
    </div>
    <div id="place-scroll" class="relative flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-3 pb-3">
      <div id="place-list" class="space-y-2 pt-1"></div>
    </div>
    </div>
  `);

  // 장소 탭은 화면 높이에 맞춘 고정 레이아웃: 위는 지도, 아래 리스트만 스크롤
  //  (헤더와 하단 탭바 높이를 빼서 꽉 채움)
  const prevStyle = { height: root.style.height, paddingBottom: root.style.paddingBottom, flex: root.style.flex, position: root.style.position, overflow: root.style.overflow };
  const fitHeight = () => {
    const headerH = document.querySelector('header')?.offsetHeight || 44;
    const navH = bottomNavHeight();   // 하단 탭바 (PC 는 0)
    root.style.height = `calc(100dvh - ${headerH}px - ${navH}px)`;
    root.style.paddingBottom = '0';
    root.style.flex = 'none';   // 부모의 flex-1 로 늘어나 하단 탭바 뒤로 리스트가 숨지 않도록
    root.style.position = 'relative';   // 지도 · 목록 판을 겹쳐 놓음
    root.style.overflow = 'hidden';
  };
  fitHeight();
  // PC 는 왼쪽 목록 + 오른쪽 지도 (styles/layout.css): 지도 접기 · 올라오는 목록 판 · 지도 보기 카드가 없음
  const collapsed = () => state.collapsed && !isPcWidth();
  let wasPc = isPcWidth();
  const onResize = () => {
    fitHeight();
    if (wasPc !== isPcWidth()) {
      wasPc = isPcWidth();
      stopFling(); sheetOff = 0; cardPx = null;
      applyCollapsed();
      renderList(filtered());
    } else layoutSheet();
    map?.invalidateSize();
  };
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
    map = createMap($('#map', root), { center: start ? [start.lat, start.lng] : undefined, zoom: start ? 14 : 3, attribution: 'topright' });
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
        html: '<div class="w-4 h-4 rounded-full bg-brand border-2 border-on-color shadow-float"></div>' }),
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
    if (a && !collapsed()) map?.flyTo([a.lat, a.lng], ZOOM_ANCHOR, { duration: 0.6 });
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
      top: [{ id: 'gps', title: '내 위치 (GPS)', sub: '지금 있는 곳에서 거리 계산', icon: 'fa-location-crosshairs' }],
      sections: [{
        label: near ? '기준점 · 지금 지도 중심에서 가까운 순' : '기준점',
        items: anchors.map((a) => placeItem(store, a, c ? { sub: [store.category(a.category_id)?.name, `지도 중심에서 ${walkInfo({ lat: c.lat, lng: c.lng }, a).text || ''}`].filter(Boolean).join(' · ') } : {})),
      }],
      categories: store.categories(),
      emptyText: '기준점이 없어요. 장소 상세에서 [거리 계산 기준점으로 지정]을 눌러 주세요.',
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
    btn.className = `touch-area flex-shrink-0 h-9 px-2.5 rounded-12 text-label2 font-semibold flex items-center gap-1 ${n ? 'bg-brand-soft text-brand-text' : 'bg-fill text-text-2'}`;
    const onMap = $('#btn-map-filter', root);
    onMap.className = btn.className;
    setHTML(btn, html`${ic('filter', 16)}필터${n ? html` · ${n}` : ''}`);
    setHTML(onMap, html`${ic('filter', 16)}필터${n ? html` · ${n}` : ''}`);
    $('#map-filter', root).classList.toggle('hidden', !state.mapCard);
    const bar = $('#filter-chips', root);
    bar.classList.toggle('hidden', !n);
    if (!n) { setHTML(bar, html``); return; }
    const chip = 'touch-area flex-shrink-0 h-8 pl-2.5 pr-2 rounded-full text-label2 font-medium flex items-center gap-1 bg-fill text-text-2';
    const x = ic('close', 16, 'text-text-3');
    setHTML(bar, html`
      ${f.cats.map((id) => { const c = store.category(id); return c ? html`
        <button data-action="filter-off" data-cat="${id}" class="${chip}"><span class="flex" data-ink style="--ink:${color(c.color)}">${faIc(c.icon, 16)}</span>${c.name}${x}</button>` : ''; })}
      ${f.hideVisited ? html`<button data-action="filter-off" data-key="hideVisited" class="${chip}">${ic('check', 16)}안 간 곳만${x}</button>` : ''}
      ${f.onlyVisited ? html`<button data-action="filter-off" data-key="onlyVisited" class="${chip}">${ic('circleCheck', 16)}다녀온 곳만${x}</button>` : ''}
      ${f.liked ? html`<button data-action="filter-off" data-key="liked" class="${chip}">${ic('heartFill', 16, 'text-negative')}찜한 곳${x}</button>` : ''}
      <button data-action="filter-clear" class="touch-area flex-shrink-0 h-8 px-2 text-label2 text-text-2 underline underline-offset-2">모두 해제</button>`);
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
        const on = 'bg-brand text-on-brand border-brand font-semibold';
        const off = 'bg-surface text-text-2 border-line';
        setHTML($('#fs-head', body), html`
          <div class="flex items-center justify-between mb-2">
            <h3 class="text-headline font-semibold text-text">필터 <span class="text-brand-text">${shown}</span><span class="text-text-3 text-label1"> / ${places.length}곳</span></h3>
            ${activeCount(f) ? html`<button data-fs="clear" class="touch-area text-label2 text-text-2 underline underline-offset-2">모두 해제</button>` : ''}
          </div>`);
        const toggle = (key, active, enabled, iconHtml, label) => html`
            <button data-fs="${key}" ${enabled ? '' : 'disabled'} class="h-11 rounded-12 border text-label2 flex items-center justify-center gap-1 disabled:opacity-40 ${active ? on : off}">${iconHtml}${label}</button>`;
        setHTML($('#fs-body', body), html`
          <div class="grid grid-cols-3 gap-2 mb-4">
            ${toggle('hideVisited', f.hideVisited, hasVisited || f.hideVisited, ic('check', 16), '안 간 곳만')}
            ${toggle('onlyVisited', f.onlyVisited, hasVisited || f.onlyVisited, ic('circleCheck', 16), '다녀온 곳만')}
            ${toggle('liked', f.liked, likedIds.size || f.liked, ic('heartFill', 16, f.liked ? '' : 'text-negative'), html`찜한 곳 ${likedIds.size}`)}
          </div>
          ${groups.length ? html`<p class="text-label2 text-text-2 mb-2">카테고리 <span class="text-text-3">· 여러 개 고를 수 있어요</span></p>` : ''}
          <div class="space-y-3">
            ${groups.map((g) => html`
              <div>
                <p class="text-caption1 font-semibold text-text-3 mb-1.5">${g.label}</p>
                <div class="flex flex-wrap gap-2">
                  ${g.cats.map((c) => { const sel = f.cats.includes(c.id); return html`
                    <button data-fs="cat" data-id="${c.id}" class="touch-area h-9 px-3 rounded-full border text-label2 flex items-center gap-1 ${sel ? on : off}">
                      <span class="flex" data-ink style="--ink:${sel ? 'inherit' : color(c.color)}">${faIc(c.icon, 16)}</span>${c.name}
                      <span class="${sel ? '' : 'text-text-3'}">${c.count}</span></button>`; })}
                </div>
              </div>`)}
            ${uncategorized ? html`<p class="text-caption1 text-text-3">카테고리 없는 장소 ${uncategorized}곳은 카테고리를 고르면 숨겨져요.</p>` : ''}
          </div>`);
      };
      const drawResults = () => {
        const box = $('#fs-results', body);
        const hits = searchPlaces(store.list('places'), q, 12);
        if (!q.trim()) { setHTML(box, html``); box.classList.add('hidden'); return; }
        box.classList.remove('hidden');
        setHTML(box, hits.length ? html`${hits.map((p) => { const c = store.category(p.category_id); const hidden = !passesFilter(p, state.filter, { likedIds: likedSet() }); return html`
          <button data-fs="jump" data-id="${p.id}" class="w-full min-h-12 text-left px-3 py-2 rounded-12 bg-fill-2 flex items-center gap-2">
            <span class="flex" data-ink style="--ink:${color(c?.color)}">${faIc(c?.icon, 20)}</span>
            <span class="flex-1 min-w-0">
              <span class="block text-label1 font-semibold text-text truncate">${p.name}</span>
              <span class="block text-label2 text-text-2 truncate">${[p.zone, p.signature].filter(Boolean).join(' · ')}</span>
            </span>
            ${hidden ? html`<span class="text-caption1 text-caution-text flex-shrink-0">필터로 숨김</span>` : ''}
            ${p.visited_at ? ic('check', 16, 'text-positive-text') : ''}
          </button>`; })}` : html`<p class="text-label2 text-text-2 text-center py-2">'${q.trim()}' 에 맞는 장소가 없어요.</p>`);
      };
      setHTML(body, html`
        <div id="fs-head"></div>
        <div class="relative mb-2">
          ${ic('search', 20, 'absolute left-3 top-3.5 text-text-3')}
          <input id="fs-q" type="search" class="input !pl-10" placeholder="이름 · 동네 · 대표 메뉴 검색" autocomplete="off" enterkeyhint="search">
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
          if (collapsed() && store.get('places', id)?.lat != null) setCollapsed(false);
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
      return html`<button data-action="sort" data-key="${key}" class="touch-area flex-shrink-0 h-8 px-2 rounded-full text-label2 whitespace-nowrap flex items-center gap-0.5 ${on ? 'bg-brand-soft text-brand-text font-semibold' : 'text-text-2'}">
        ${on ? html`${def.dirLabel[state.sort.dir]}${ic(state.sort.dir === 'asc' ? 'arrowU' : 'arrowD', 16)}` : def.label}</button>`;
    })}`);
    // 좁은 화면에서도 고른 칩은 다 보이게
    const chips = $('#sort-chips', root);
    const picked = chips.querySelector(`[data-key="${state.sort.key}"]`);
    if (picked) {
      const a = chips.getBoundingClientRect(); const b = picked.getBoundingClientRect();
      if (b.right > a.right) chips.scrollLeft += b.right - a.right;
      else if (b.left < a.left) chips.scrollLeft -= a.left - b.left;
    }
    const sk = state.sort.key;
    const likes = store.likeMap();
    const meId = store.me?.id;

    if (state.mapCard && !rows.some((r) => r.p.id === state.selectedId)) setMapCard(false);
    const shown = state.mapCard ? rows.filter((r) => r.p.id === state.selectedId) : rows;
    setHTML($('#place-list', root), shown.length ? html`${shown.map(({ p, walk, cat }) => {
      const selected = p.id === state.selectedId;
      // 다녀온 곳은 색으로 흐리게 (카드 전체 opacity 는 일부 안드로이드에서 카드가 안 그려짐)
      const dim = !!p.visited_at && !selected && !state.filter.onlyVisited;
      const surface = dim ? 'bg-bg' : 'bg-surface';
      const ink = dim ? 'text-text-3' : 'text-text';
      const ink2 = dim ? 'text-text-3' : 'text-text-2';
      const clamp = !selected || state.mapCard;   // 지도 보기 카드는 설명 2줄 (전체는 상세에서)
      const tz = store.trip?.timezone;
      const hs = tz ? hoursStatus(p.opening_hours, tz) : null;
      const badge = listBadge(p, hs);
      // 펼친 카드에만: 뱃지로 안 올라간 영업 상태 · 기준점 · 출처
      const badgeIsHours = !p.warn_badge && ['closed_today', 'closing'].includes(hs?.state);
      const more = selected ? [hs && !badgeIsHours ? hs.text : null, p.is_anchor ? '기준점' : null, p.source].filter(Boolean) : [];
      // 2줄: 다녀옴 · 분류 · 별점(리뷰 수) · 가격 · 지역 — 지금 정렬 기준은 진하게
      const star = p.rating ? html`<span class="flex items-center gap-0.5 flex-shrink-0 ${dim ? 'text-text-3 font-semibold' : sk === 'rating' ? 'text-text font-bold' : 'text-text-2 font-semibold'}">${ic('starFill', 16, dim ? 'text-text-3' : 'text-caution')}${Number(p.rating).toFixed(1)}</span>` : null;
      const meta = [
        p.visited_at ? html`<span class="flex-shrink-0">다녀옴</span>` : null,
        cat && state.filter.cats.length !== 1 ? html`<span class="flex-shrink-0">${cat.name}</span>` : null,
        p.rating ? html`<span class="flex items-center gap-1 flex-shrink-0">${star}${p.rating_count != null ? html`<span class="text-text-3">(${Number(p.rating_count).toLocaleString()})</span>` : ''}</span>` : null,
        // 원화 환산은 펼친 카드에서만 (목록에서는 동네가 잘리지 않게)
        priceRange(p) ? html`<span class="tabular-nums flex-shrink-0 ${dim ? 'text-text-3 font-semibold' : sk === 'price' ? 'text-text font-bold' : 'text-text-2 font-semibold'}">${priceRange(p)}</span>${selected && priceInHome(p, store.budget) ? html`<span class="flex-shrink-0 text-text-3">(${priceInHome(p, store.budget)})</span>` : ''}` : null,
        p.zone ? html`<span class="truncate">${p.zone}</span>` : null,
      ].filter(Boolean);
      // 간단히: 한 줄 (아이콘 · 이름 · 별점 · 거리). 고르면 아래 자세한 카드로
      if (state.compactList && !selected) {
        return html`
        <div data-action="select" data-id="${p.id}" id="card-${p.id}" class="${surface} border border-line-2 px-3 h-12 rounded-12 cursor-pointer flex items-center gap-2 min-w-0">
          <span class="flex" data-ink style="--ink:${color(cat?.color, '#94a3b8')}">${faIc(cat?.icon, 20)}</span>
          <span class="flex-1 min-w-0 truncate text-label1 font-semibold ${ink}">${p.name}</span>
          ${star && !(sk === 'price' && priceRange(p)) ? html`<span class="text-caption1">${star}</span>` : ''}
          ${sk === 'price' && priceRange(p) ? html`<span class="flex-shrink-0 tabular-nums text-caption1 font-bold ${ink}">${priceRange(p)}</span>` : ''}
          ${walk.text && !(sk === 'price' && priceRange(p)) ? html`<span class="flex-shrink-0 text-caption1 ${sk === 'distance' ? `${ink} font-bold` : ink2}">${walk.text}</span>` : ''}
        </div>`;
      }
      const distance = walk.text ? html`<span class="flex-shrink-0 text-caption1 whitespace-nowrap ${sk === 'distance' ? `${ink} font-bold` : ink2}">${walk.text}</span>`
        : p.lat == null ? html`<span class="flex-shrink-0 text-caption1 text-text-3">위치 없음</span>` : '';
      const desc = p.signature || p.description ? html`<p class="text-label2 min-w-0 ${!selected ? 'line-clamp-1' : clamp ? 'line-clamp-2' : ''}">
        ${p.signature ? html`<span class="font-semibold ${dim ? 'text-text-3' : 'text-brand-text'}">${p.signature}</span>` : ''}
        ${p.description ? html`<span class="${ink2}">${p.signature ? ' · ' : ''}${p.description}</span>` : ''}</p>` : '';
      const actions = html`<div class="flex items-center gap-2 flex-shrink-0">
        ${likeButton(likes.get(p.id) || [], meId, p.id)}
        <a href="${googleMapsHref(p)}" target="_blank" rel="noopener" title="구글 맵 길찾기" aria-label="구글 맵 길찾기" class="touch-area w-9 h-9 rounded-12 bg-fill text-brand-text flex items-center justify-center">${ic('directions', 20)}</a>
      </div>`;
      // 이름 · 거리 → 2줄(카드 폭 전체, 가격이 잘리지 않게 줄바꿈) → 뱃지 · 설명 · 버튼
      return html`
      <div data-action="select" data-id="${p.id}" id="card-${p.id}" class="${surface} border p-3 rounded-16 cursor-pointer space-y-1 ${selected ? 'border-brand' : 'border-line-2'}">
        <div class="flex items-baseline gap-2 min-w-0">
          <h4 class="flex-1 text-body2 font-semibold ${ink} min-w-0 ${selected ? 'break-keep' : 'truncate'}">${p.name}</h4>
          ${distance}
        </div>
        ${meta.length ? html`<div class="flex flex-wrap items-center gap-x-1 text-caption1 ${ink2} min-w-0">
          ${meta.map((m, i) => html`<span class="flex items-center gap-1 min-w-0 whitespace-nowrap">${m}${i < meta.length - 1 ? html`<span class="text-text-3">·</span>` : ''}</span>`)}</div>` : ''}
        ${selected ? html`
          ${more.length ? html`<p class="text-caption1 text-text-2">${more.join(' · ')}</p>` : ''}
          <div class="flex items-center justify-between gap-2 min-w-0">
            <div class="flex-1 flex min-w-0">${badge || ''}</div>
            ${actions}
          </div>
          ${desc}
          <div class="grid ${collapsed() && p.lat != null ? 'grid-cols-2' : 'grid-cols-1'} gap-2 pt-3 border-t border-line-3">
            ${collapsed() && p.lat != null ? html`
              <button data-action="show-on-map" data-id="${p.id}" class="btn btn-s btn-fill">${ic('map', 16)}지도에서 보기</button>` : ''}
            <button data-action="detail" data-id="${p.id}" class="btn btn-s btn-fill">${ic('info', 16)}상세 보기</button>
          </div>` : html`
          <div class="flex items-center gap-2 min-w-0">
            <div class="flex-1 min-w-0 flex items-center gap-1.5">
              ${badge || ''}
              ${desc}
            </div>
            ${actions}
          </div>`}
      </div>`;
    })}` : store.list('places').length ? emptyCard('조건에 맞는 장소가 없어요.') : html`
      <div class="p-5 rounded-16 border border-line-3 text-center space-y-4">
        <p class="text-label1 text-text-2">아직 등록된 장소가 없어요.</p>
        <div class="grid grid-cols-2 gap-2">
          <button data-action="add" class="btn btn-fill">${ic('plus', 16)}직접 추가</button>
          <button data-action="import-places" class="btn btn-fill">${ic('download', 16)}다른 여행에서</button>
        </div>
      </div>`);
    if (state.mapCard) fitCard(); else clampOff();
  }

  // 장소 선택 (id = null 이면 해제). 지도가 펼쳐져 있으면 그 위치로 이동
  function select(id, { from = 'list' } = {}) {
    state.selectedId = id;
    const p = id ? store.get('places', id) : null;
    const onMap = !!p && p.lat != null && !collapsed();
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
      map.flyTo([p.lat, p.lng], zoom, { duration: 0.5 });
    }
    // 선택한 카드가 (판이 내려간 뒤) 보이는 목록 영역 안에 다 들어오게 스크롤
    //  (지도 핀으로 선택한 경우에도 같은 방식으로 카드를 보여줌)
    if (p && !state.mapCard) requestAnimationFrame(() => revealCard(id));
  }

  // ---------- 지도 보기 카드 ----------
  function cardFits(id) {
    if (isPcWidth()) return true;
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
    if (!on) { cardPx = null; sheetOff = 0; applyHeights(); setOff(0); }
  }
  // 선택한 채로 목록 판을 끝까지 내렸는데 카드가 안 들어가면 다시 지도 보기 카드로
  function settleDown() {
    if (state.mapCard || collapsed() || sheetOff > 0) return;
    const id = state.selectedId;
    if (!id || store.get('places', id)?.lat == null || cardFits(id)) return;
    setMapCard(true);
    renderList(filtered());
  }
  // 지도 높이를 카드에 맞춤: 카드는 늘 아래에 붙고 남는 곳은 지도 (정해 둔 지도 높이는 그대로)
  function fitCard() {
    scroller.scrollTop = 0;
    const px = cardMapHeight({
      rootH: rootH(), need: headH() + $('#place-list', root).offsetHeight + 12, compact: MAP_COMPACT_PX,
    });
    if (px !== cardPx) { cardPx = px; applyHeights(); }
    setOff(0);
  }
  // 카드를 위로 밀면: 헤더와 전체 목록으로 돌아가 판을 올림 (선택은 유지)
  function leaveMapCard() {
    if (!state.mapCard) return;
    const from = mapPx();
    setMapCard(false);
    renderList(filtered());
    scrollToCard(state.selectedId);
    // 카드가 있던 자리에서부터 올라오게
    sheet.style.transition = 'none';
    sheet.style.transform = `translate3d(0, ${from - mapPx()}px, 0)`;
    void sheet.offsetHeight;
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
    if (collapsed() || isPcWidth()) setMapCard(false);
    $('#map-wrap', root).classList.toggle('hidden', collapsed());
    $('#map-handle', root).classList.toggle('hidden', collapsed());
    $('#map-bar', root).classList.toggle('hidden', !collapsed());
    sheet.classList.toggle('rounded-t-16', !collapsed());
    sheet.classList.toggle('border-t', !collapsed());
    layoutSheet();
    const a = anchorPoint();
    $('#map-bar-text', root).textContent = `지도 펼치기${a?.name ? ` · ${a.name} 기준` : ''}`;
    if (!collapsed()) setTimeout(() => map?.invalidateSize(), 50);
  }
  // ---------- 지도 + 목록 판 ----------
  //  지도: 위에 기본 높이로 고정 (크기가 안 바뀜). 목록 판: 지도 바로 아래에서 시작해 손가락을 따라
  //  지도 위로 올라옴(sheetOff). 판 높이는 "작은 지도만 남았을 때" 화면을 채우는 높이.
  const sheet = $('#list-sheet', root);
  const scroller = $('#place-scroll', root);
  let sheetOff = 0;
  let drag = null;   // 손잡이를 끄는 중
  let cardPx = null; // 지도 보기 카드일 때의 지도 높이
  const rootH = () => root.clientHeight || 1;
  const mapPx = () => (collapsed() || isPcWidth() ? 0 :   // PC: 지도가 옆이라 목록 위에 없음
     cardPx ?? Math.max(MAP_COMPACT_PX, Math.round((rootH() * state.mapPct) / 100)));
  const headH = () => $('#map-handle', root).offsetHeight + $('#map-bar', root).offsetHeight + $('#sheet-head', root).offsetHeight;
  const maxOff = () => (collapsed() || isPcWidth() ? 0 : sheetMaxOff({
    mapPx: mapPx(), compact: MAP_COMPACT_PX, rootH: rootH(), headerH: headH(),
    contentH: $('#place-list', root).offsetHeight + 12,
  }));
  function setOff(v, animate = false) {
    sheetOff = Math.max(0, Math.min(state.mapCard ? 0 : maxOff(), v));
    sheet.style.transition = animate ? 'transform 300ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    sheet.style.transform = `translate3d(0, ${-sheetOff}px, 0)`;
  }
  function applyHeights() {
    if (isPcWidth()) {   // 크기는 CSS 가 정함
      $('#map-wrap', root).style.height = ''; sheet.style.top = ''; sheet.style.height = '';
      return;
    }
    const m = mapPx();
    const wrap = $('#map-wrap', root);
    const changed = wrap.style.height !== `${m}px`;
    wrap.style.height = `${m}px`;
    sheet.style.top = `${m}px`;
    sheet.style.height = `${rootH() - (state.collapsed ? 0 : MAP_COMPACT_PX)}px`;
    if (changed && m && !drag) map?.invalidateSize();
  }
  function layoutSheet() {
    applyHeights();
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
    if (collapsed() || e.touches.length !== 1) { g = null; return; }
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
    if (collapsed() || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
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
    if (isPcWidth() || e.target.closest('button')) return;
    stopFling();
    drag = { y: e.clientY, startPct: state.mapPct, savedPct: state.mapPct, moved: false };
    handle.setPointerCapture?.(e.pointerId);
  };
  const onHandleMove = (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(dy) <= 5) return;
      drag.moved = true;
      // 판이 올라와 있거나 카드에 맞춘 높이면 지금 보이는 경계에서부터
      if (sheetOff > 0 || cardPx != null) {
        drag.startPct = ((mapPx() - sheetOff) / rootH()) * 100;
        cardPx = null;
        sheetOff = 0;
      }
    }
    state.mapPct = Math.min(80, Math.max(18, drag.startPct + (dy / rootH()) * 100));
    layoutSheet();
  };
  const onHandleUp = () => {
    if (!drag) return;
    const { moved, savedPct } = drag;
    drag = null;
    if (!moved) {
      if (state.mapCard) leaveMapCard();
      else if (sheetOff > 0) { setOff(0, true); settleDown(); }
      else setOff(maxOff(), true);
      return;
    }
    state.mapPct = Math.round(state.mapPct);
    if (state.mapCard) refitMapCard(savedPct);
    else { saveMapPct(); layoutSheet(); }
    map?.invalidateSize();
  };
  function saveMapPct() { setPrefStr(PREF_MAP_SIZE, String(state.mapPct)); }
  // 카드에서 끈 뒤: 목록에 카드가 다 들어갈 만큼 키웠으면 목록으로, 아니면 카드로 돌아가고 지도 크기는 그대로
  function refitMapCard(savedPct) {
    const id = state.selectedId;
    setMapCard(false);
    renderList(filtered());
    if (cardFits(id)) { saveMapPct(); scrollToCard(id); return; }
    state.mapPct = savedPct;
    applyHeights();
    setMapCard(true);
    renderList(filtered());
    const p = store.get('places', id);
    if (map && p?.lat != null) setTimeout(() => map?.panTo([p.lat, p.lng]), 80);
  }
  handle.addEventListener('pointerdown', onHandleDown);
  handle.addEventListener('pointermove', onHandleMove);
  handle.addEventListener('pointerup', onHandleUp);
  handle.addEventListener('pointercancel', onHandleUp);

  // 목록 보기 방식: 자세히(카드) ↔ 간단히(한 줄)
  function renderListModeButtons() {
    root.querySelectorAll('.list-mode-btn').forEach((b) => {
      // 보이는 것은 작은 알약, 누르는 높이는 44
      b.className = `list-mode-btn absolute left-3 h-11 flex items-center ${b.closest('#map-bar') ? 'top-0' : '-top-1.5'}`;
      setHTML(b, html`<span class="h-6 px-2 rounded-8 flex items-center gap-0.5 text-caption1 font-semibold whitespace-nowrap ${state.compactList ? 'bg-brand-soft text-brand-text' : 'text-text-2'}">${ic('list', 16)}${state.compactList ? '간단히' : '자세히'}</span>`);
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
    btn.setAttribute('aria-label', btn.title);
    setHTML(btn, toAll ? ic('full', 20) : ic('flag', 20, 'text-brand-text'));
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
      if (!collapsed()) map?.flyTo([state.gps.lat, state.gps.lng], ZOOM_ANCHOR);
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
    if (el) el.textContent = '지도를 불러오지 못했어요 · 인터넷 연결을 확인해 주세요';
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
// 찜
// =====================================================================

// 카드 오른쪽 작은 하트: 내가 찜했으면 빨강, 누가 찜했으면 숫자
function likeButton(memberIds, meId, placeId) {
  const mine = meId && memberIds.includes(meId);
  const n = memberIds.length;
  return html`<button data-action="like" data-id="${placeId}" title="찜" aria-label="찜" aria-pressed="${mine ? 'true' : 'false'}"
    class="touch-area h-9 min-w-9 px-2 rounded-12 flex items-center justify-center gap-1 text-label2 font-semibold ${mine ? 'bg-negative-soft text-negative-text' : 'bg-fill text-text-2'}">
    ${ic(mine ? 'heartFill' : 'heart', 20)}${n ? html`<span>${n}</span>` : ''}</button>`;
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
  toast(mine ? `찜했어요 · ${names.join(', ')}` : names.length ? `찜을 취소했어요 · 남은 찜: ${names.join(', ')}` : '찜을 취소했어요.');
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
    p.rating ? html`<span class="inline-flex items-center gap-0.5 text-text font-semibold">${ic('starFill', 16, 'text-caution')}${Number(p.rating).toFixed(1)}${p.rating_count ? html`<span class="text-text-3 font-normal"> (${Number(p.rating_count).toLocaleString()})</span>` : ''}</span>` : null,
    priceRange(p) ? html`<span class="tabular-nums text-text font-semibold">${priceRange(p)}</span>${priceInHome(p, store.budget) ? html`<span class="text-text-3"> (${priceInHome(p, store.budget)})</span>` : ''}` : null,
    p.zone ? html`<span>${p.zone}</span>` : null,
  ].filter(Boolean);
  const act = (iconHtml, label, on = false) => html`
    <span class="flex flex-col items-center gap-1 min-w-0">
      <span class="w-11 h-11 rounded-full flex items-center justify-center ${on ? 'bg-brand-soft text-brand-text' : 'bg-fill text-text'}">${iconHtml}</span>
      <span class="text-caption1 ${on ? 'text-brand-text font-semibold' : 'text-text-2'} whitespace-nowrap">${label}</span>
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
  const linkRow = (action, iconName, text) => html`
      <button data-action="${action}" class="w-full min-h-12 mb-2 px-3 rounded-12 bg-fill-2 text-left flex items-center gap-2">
        ${ic(iconName, 20, 'text-text-2')}
        <span class="flex-1 min-w-0 text-label1 text-text truncate">${text}</span>
        ${ic('chevR', 16, 'text-text-3')}
      </button>`;
  const box = 'p-3 rounded-12 border border-line-2';
  const boxTitle = 'block text-caption1 font-semibold text-text-3 mb-0.5';
  return html`
    ${readOnly ? '' : geoReviewCard(p)}
    ${STATUS_TEXT[p.business_status] ? html`<p class="flex items-center gap-1.5 p-3 mb-3 rounded-12 bg-negative-soft text-negative-text text-label2 font-semibold">${ic('warn', 16)}${STATUS_TEXT[p.business_status]}</p>` : ''}
    <div class="flex items-center gap-1.5 flex-wrap">${placeBadges(p, cat, tz)}</div>
    <div class="flex items-start justify-between gap-2 mt-2">
      <h3 class="text-title3 font-bold text-text min-w-0 break-keep">${p.name}</h3>
      ${walk.text ? html`<span class="flex-shrink-0 mt-1 text-label2 font-semibold text-brand-text whitespace-nowrap">${walk.text}</span>` : ''}
    </div>
    ${meta.length ? html`<p class="text-label2 text-text-2 mt-1 flex flex-wrap items-center gap-x-1.5">${meta.map((m, i) => html`${i ? html`<span class="text-text-3">·</span>` : ''}${m}`)}</p>` : ''}

    <div class="grid ${readOnly ? 'grid-cols-1' : 'grid-cols-5'} gap-1 my-4">
      <a href="${googleMapsHref(p)}" target="_blank" rel="noopener" class="flex justify-center">${act(ic('directions', 20), '길찾기', true)}</a>
      ${readOnly ? '' : html`
        <button data-action="like" class="flex justify-center" aria-pressed="${mine ? 'true' : 'false'}">${act(ic(mine ? 'heartFill' : 'heart', 20, mine ? 'text-negative' : ''), likeIds.length ? `찜 ${likeIds.length}` : '찜')}</button>
        <button data-action="to-schedule" class="flex justify-center">${act(ic('calendar', 20), '일정에')}</button>
        <button data-action="toggle-visited" class="flex justify-center" aria-pressed="${p.visited_at ? 'true' : 'false'}">${act(ic(p.visited_at ? 'circleCheck' : 'check', 20), '다녀옴', !!p.visited_at)}</button>
        <button data-action="more" class="flex justify-center">${act(ic('more', 20), '더보기')}</button>`}
    </div>
    ${visit ? html`
      <div class="-mt-2 mb-2 flex items-center gap-2 text-label2">
        <span class="flex-1 min-w-0 flex items-center gap-1 text-positive-text">${ic('check', 16)}다녀옴 · ${dotDate(visit.date)} ${visit.time}</span>
        ${readOnly ? '' : html`<button data-action="visit-time" class="btn btn-s btn-fill">시각 수정</button>`}
      </div>` : ''}
    ${readOnly ? '' : html`
      <button data-action="spend-here" class="btn btn-l btn-line mb-2">${ic('pouch', 20)}지금 경비 넣기</button>`}
    ${names.length ? html`<p class="mb-2 flex items-center gap-1 text-label2 text-text-2 min-w-0">${ic('heartFill', 16, 'text-negative')}<span class="truncate">${names.join(', ')}</span></p>` : ''}
    ${stayPay ? linkRow('stay-pay', 'doc', stayPay.row ? html`숙박비 <b class="tabular-nums">${money(stayPay.row.amount, stayPay.row.currency)}</b> · 경비 사전 결제` : '숙박비 넣기 (경비 사전 결제)') : ''}
    ${guidesFor.length ? linkRow('guide-open', 'book', `가이드에서 보기 · ${guidesFor.map((g) => g.title).join(', ')}`) : ''}

    <div class="space-y-2">
      ${p.signature ? html`<div class="${box}"><span class="${boxTitle}">대표 메뉴 & 볼거리</span><p class="text-label1 font-semibold text-text">${p.signature}</p></div>` : ''}
      ${p.description ? html`<div class="${box}"><span class="${boxTitle}">소개</span><p class="text-label1 text-text-2 whitespace-pre-line">${p.description}</p></div>` : ''}
      ${p.visit_tip ? html`<div class="p-3 rounded-12 bg-caution-soft"><span class="block text-caption1 font-semibold text-caution-text mb-0.5">웨이팅 / 방문 팁</span><p class="text-label1 text-caution-text">${p.visit_tip}</p></div>` : ''}
      ${hours.length ? html`
        <details class="${box} group">
          <summary class="touch-area flex items-center justify-between gap-2 cursor-pointer list-none text-label1">
            <span class="min-w-0 truncate flex items-center gap-1.5">${ic('clock', 16, 'text-text-3')}<span class="text-text-2">오늘</span> <b class="text-text font-semibold truncate">${String(hours[today] || '').replace(/^[^:：]+[:：]\s*/, '') || '-'}</b></span>
            ${ic('chevD', 16, 'text-text-3 group-open:rotate-180 transition')}
          </summary>
          <ul class="mt-2 space-y-0.5 text-label2">${hours.map((h, i) => html`<li class="${i === today ? 'text-text font-semibold' : 'text-text-2'}">${h}</li>`)}</ul>
          <p class="text-caption1 text-text-3 mt-1">공휴일 · 연말연시 특별 휴무는 구글 지도에서 확인해 주세요.</p>
        </details>` : ''}
      ${p.phone || site ? html`<div class="flex gap-4 text-label1 px-1">
        ${p.phone ? html`<a href="tel:${p.phone.replace(/[^\d+]/g, '')}" class="min-h-11 flex items-center gap-1 text-brand-text">${ic('phone', 16)}${p.phone}</a>` : ''}
        ${site ? html`<a href="${site}" target="_blank" rel="noopener" class="min-h-11 min-w-0 flex items-center gap-1 text-brand-text">${ic('globe', 16)}<span class="truncate">웹사이트</span></a>` : ''}
      </div>` : ''}
    </div>`;
}

// 다녀온 날짜 · 시각 고치기 (여행지 시간). [다녀옴]은 누른 시각이 저장돼서 나중에 고칠 수 있게
function openVisitTime(store, id, done) {
  if (store.readOnly) { store.blockWrite(); return; }
  const p = store.get('places', id);
  const cur = toZoned(p?.visited_at, store.trip.timezone);
  if (!cur) { done(); return; }
  openSheet(html`<h3 class="text-headline font-semibold text-text mb-1">다녀온 시각</h3>
    <p class="text-label2 text-text-2 mb-3">${p.name} · 여행지 시간(${store.trip.timezone || 'UTC'}) 기준</p>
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

// 목적격 조사: 한글은 받침에 따라, 그 밖의 글자는 둘 다
function eul(word) {
  const c = String(word).trim().charCodeAt(String(word).trim().length - 1) - 0xac00;
  return c >= 0 && c <= 11171 ? (c % 28 ? '을' : '를') : '을(를)';
}

// ⋯ 더보기: 상세 위에 한 겹 (뒤로가기는 이 창만 닫음)
function openPlaceMore(store, p, from, reopen) {
  const yt = safeUrl(p.youtube_url);
  const items = [
    { id: 'edit', title: '수정', icon: 'fa-pen' },
    p.lat != null ? { id: 'anchor', title: p.is_anchor ? '기준점 해제' : '거리 계산 기준점으로 지정', sub: '숙소 · 역처럼 거리를 재는 기준', icon: 'fa-house-flag' } : null,
    { id: 'google', title: p.google_place_id ? '구글 정보 다시 가져오기' : '구글 정보 가져오기', sub: p.google_synced_at ? `마지막 ${String(p.google_synced_at).slice(0, 10)}` : '영업시간 · 평점 · 정확한 좌표', icon: 'fa-rotate' },
    yt ? { id: 'youtube', title: '유튜브 영상 보기', icon: 'fa-youtube' } : null,
    { id: 'delete', title: '삭제', icon: 'fa-trash-can', danger: true },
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
        // 고르기 창이 닫히며 방문 기록을 되돌리는 게 끝난 뒤에 확인 창을 띄움 (바로 띄우면 같이 닫힘)
        await new Promise((r) => setTimeout(r, 120));
        if (!await ask({ title: `'${p.name}'${eul(p.name)} 삭제할까요?`, desc: '삭제하면 되돌릴 수 없어요.', ok: '삭제', danger: true })) return;
        store.remove('places', p.id);
        closeSheet();
        toast('삭제했어요.');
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
    <h3 class="text-headline font-semibold text-text mb-3">${id ? '장소 수정' : '새 장소 추가'}</h3>

    <div class="bg-fill-2 p-3 rounded-16 space-y-2 mb-4">
      <label class="label">구글 맵 링크로 가져오기</label>
      <div class="flex gap-2">
        <input id="link-input" class="input" placeholder="maps.app.goo.gl/... 또는 google.com/maps/..." value="${p.maps_url || ''}">
        <button data-action="fetch-link" class="btn-ghost flex-shrink-0 whitespace-nowrap">가져오기</button>
      </div>
      <div class="flex gap-2">
        <input id="search-input" class="input" placeholder="주소나 장소 이름으로 검색">
        <button data-action="search" class="btn-ghost flex-shrink-0 whitespace-nowrap">검색</button>
      </div>
      <div id="search-results" class="space-y-1"></div>
      <div class="relative h-44 rounded-12 overflow-hidden border border-line-2">
        <div id="picker-map" class="w-full h-full"></div>
        <div id="picker-hint" class="absolute inset-x-0 bottom-0 z-[500] text-center text-caption1 bg-surface py-1 text-text-2">지도를 눌러 위치를 지정해 주세요</div>
      </div>
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span id="coord-text" class="text-caption1 tabular-nums text-text-2 min-w-0 break-keep"></span>
        <div class="flex gap-2 flex-shrink-0 ml-auto">
          <button data-action="here" class="btn btn-s btn-fill">${ic('compass', 16)}현재 위치</button>
          <button data-action="clear-pos" class="btn btn-s btn-line">위치 지우기</button>
        </div>
      </div>
      <div class="flex items-center justify-between gap-2 pt-2 border-t border-line-3">
        <span id="google-status" class="text-caption1 text-text-2 min-w-0">구글 지도 정보: 링크를 넣으면 자동으로 가져와요</span>
        <button data-action="google" class="btn btn-s btn-fill">${ic('google', 16)}가져오기</button>
      </div>
    </div>

    <form id="place-form" class="space-y-2.5">
      <div>
        <div class="flex items-center justify-between mb-1.5">
          <label class="label !mb-0">이름 *</label>
          <button type="button" data-action="ai-fill" class="btn btn-s bg-ai-soft text-ai-text">${ic('wand', 16)}AI로 정보 채우기</button>
        </div>
        <input name="name" class="input" required maxlength="100" value="${p.name || ''}">
        <div id="ai-result" class="hidden mt-2 p-3 rounded-12 bg-ai-soft text-caption1 text-text space-y-1.5"></div>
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
      <details class="rounded-12 border border-line-2 p-3" ${['description', 'visit_tip', 'warn_badge', 'price_min', 'price_max', 'source', 'youtube_url']
        .some((k) => p[k] != null && p[k] !== '') ? 'open' : ''}>
        <summary class="touch-area label !mb-0 cursor-pointer">더 적기 · 상세 안내, 팁, 가격, 출처</summary>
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
      <label class="flex items-center gap-2 min-h-11 text-label1 text-text-2">
        <input type="checkbox" name="is_anchor" ${p.is_anchor ? 'checked' : ''} class="w-5 h-5 accent-brand flex-shrink-0"> 거리 계산 기준점으로 사용 (숙소, 역 등)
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
        <p><b>AI 초안</b>${count ? ` · ${count}개 항목 채움` : ''} · 가격·휴무는 틀릴 수 있으니 확인해 주세요.
          ${!r.grounded ? html`<span class="text-caution-text">검색 없이 만든 결과라 대표 메뉴·소개만 채웠어요.</span>`
            : !r.sources?.length ? html`<span class="text-text-2">검색은 했지만 근거 링크를 받지 못했어요.</span>` : ''}</p>
        ${!r.grounded && hasEstimate(r.fields) ? html`
          <div class="p-2 rounded-8 bg-caution-soft text-caution-text space-y-1">
            <p><b>AI 추정 (검색 근거 없음)</b></p>
            ${r.fields.price_min || r.fields.price_max ? html`<p>1인 ${r.fields.price_min ?? '?'} ~ ${r.fields.price_max ?? '?'} ${r.fields.price_currency || ''}</p>` : ''}
            ${r.fields.warn_badge ? html`<p>주의: ${r.fields.warn_badge}</p>` : ''}
            ${r.fields.visit_tip ? html`<p>팁: ${r.fields.visit_tip}</p>` : ''}
            <button type="button" data-action="ai-apply-estimate" class="btn btn-s bg-surface text-text">그래도 빈 칸에 넣기</button>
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
        <p class="text-negative-text"><b>AI 정보를 가져오지 못했어요</b> · 아래 내용을 알려 주면 원인을 알 수 있어요</p>
        ${e.attempts.map((a) => html`<p class="break-all text-text-2">${a.model} · ${a.grounded ? '검색' : '검색 없음'} · ${a.status}${a.quota ? ` · ${a.quota}` : ''}</p>`)}`);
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
      const ring = source === 'google' ? 'ring-positive' : 'ring-ai';
      input.classList.add('ring-2', ring);
      setTimeout(() => input.classList.remove('ring-2', ring), 1500);
      return true;
    };

    // ----- 구글 장소 정보 -----
    let google = googleFromPlace(p);   // 저장 시 함께 기록
    let googleChanged = false;         // 이번 편집에서 새로 가져왔을 때만 구글 칸을 저장
    function renderGoogleStatus(text, tone = 'muted') {
      const elS = $('#google-status', el);
      elS.className = `text-caption1 min-w-0 ${tone === 'ok' ? 'text-positive-text' : tone === 'warn' ? 'text-caution-text' : tone === 'error' ? 'text-negative-text' : 'text-text-2'}`;
      elS.textContent = text;
    }
    if (google) {
      renderGoogleStatus(`구글 지도 정보 있음${google.rating ? ` · 평점 ${google.rating}` : ''}${google.openingHours?.weekday?.length ? ' · 영업시간' : ''}`, 'ok');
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
        const parts = [g.rating ? `평점 ${g.rating}${g.ratingCount ? ` (${g.ratingCount.toLocaleString()})` : ''}` : null,
          g.openingHours?.weekday?.length ? '영업시간' : null, g.priceMin || g.priceMax ? '가격대' : null].filter(Boolean);
        if (far) {
          renderGoogleStatus(`구글 위치가 링크 위치와 ${r.distance}m 떨어져 있어요. 다른 지점일 수 있으니 이름을 확인하세요.`, 'warn');
        } else if (g.businessStatus === 'CLOSED_PERMANENTLY') {
          renderGoogleStatus('구글 지도에 폐업으로 표시된 곳이에요.', 'error');
        } else {
          renderGoogleStatus(`구글 지도 정보 반영${parts.length ? ` · ${parts.join(' · ')}` : ''}`, 'ok');
        }
      } catch (e) {
        renderGoogleStatus(e.code === 'OFFLINE' ? '구글 정보를 가져오지 못했어요 · 인터넷 연결을 확인해 주세요' : e.message, 'error');
        if (!auto) toast(e.message, 'error');
      }
    }

    async function fetchLink() {
      const url = $('#link-input', el).value.trim();
      if (!url) return;
      if (!isGoogleMapsUrl(url)) { toast('구글 맵 링크가 아니에요.', 'error'); return; }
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
          toast('위치를 찾지 못해 주소로 검색해요. 결과를 고른 뒤 핀을 확인해 주세요.');
          await search();
        } else if (pos.lat == null) {
          toast('링크에서 위치를 찾지 못했어요 · 지도를 눌러 지정해 주세요', 'error');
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
      setHTML(box, html`<p class="text-caption1 text-text-2">검색 중…</p>`);
      try {
        const rows = await geocode(q, { near: pos.lat != null ? pos : near });
        setHTML(box, rows.length ? html`${rows.map((r, i) => html`
          <button type="button" data-action="pick" data-i="${i}" class="w-full min-h-11 flex items-center gap-1.5 text-left text-label2 px-3 rounded-12 bg-surface text-text">
            ${ic('location', 16, 'text-brand-text')}<span class="min-w-0 truncate">${r.label}</span></button>`)}`
          : html`<p class="text-caption1 text-text-2">검색 결과가 없어요. 지도를 눌러 직접 지정해 주세요.</p>`);
        box._rows = rows;
      } catch (e) {
        setHTML(box, html`<p class="text-caption1 text-negative-text">${e.message}</p>`);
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
        <p class="text-caution-text"><b>넣지 않았어요</b> · ${message}</p>
        ${r.fields?.description ? html`<p class="text-text-2">AI 답: ${r.fields.description}</p>` : ''}
        <button type="button" data-action="ai-force" class="btn btn-s bg-surface text-text">그래도 빈 칸에 넣기</button>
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
      const done = id ? '수정했어요.' : '장소를 추가했어요.';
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
      <div class="p-3 mb-3 rounded-12 bg-caution-soft">
        <p class="flex items-center gap-1.5 text-label1 text-caution-text font-semibold">${ic('location', 16)}위치 확인 필요</p>
        <p class="text-label2 text-text-2 mt-1">구글이 찾은 "${g.name || '?'}" 위치가 지금 핀과 ${distanceText(g.distance)} 떨어져 있어요.</p>
        <button data-action="geo-open" class="btn btn-l bg-surface text-text mt-2">지도에서 비교하기</button>
      </div>`;
  }
  return html`
    <div class="flex items-center justify-between gap-2 px-3 py-1 mb-3 rounded-12 bg-fill-2 text-caption1 text-text-2">
      <span class="flex items-center gap-1 min-w-0">${ic('google', 16)}구글 좌표로 바뀜 (${distanceText(g.distance)})</span>
      <span class="flex gap-3 flex-shrink-0">
        <button data-action="geo-open" class="min-h-11 text-brand-text font-semibold">비교 · 되돌리기</button>
        <button data-action="geo-keep" class="min-h-11 min-w-8 text-text font-semibold">확인</button>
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
      <h3 class="text-headline font-semibold text-text">${isReview ? '위치 확인' : '자동으로 바뀐 위치'}</h3>
      <span id="gr-count" class="text-label2 text-text-2 tabular-nums"></span>
    </div>
    <div id="gr-map" class="w-full h-56 rounded-16 overflow-hidden border border-line-2"></div>
    <div class="flex items-center gap-3 text-caption1 text-text-2 mt-1.5 px-1">
      <span><span class="inline-block w-2 h-2 rounded-full bg-negative mr-1"></span>${isReview ? '지금 저장된 핀' : '바뀌기 전'}</span>
      <span><span class="inline-block w-2 h-2 rounded-full bg-info mr-1"></span>${isReview ? '구글 위치' : '지금 (구글)'}</span>
    </div>
    <div id="gr-info" class="mt-2"></div>
    <div id="gr-actions" class="mt-2 space-y-2"></div>
    <div class="flex justify-between mt-2">
      <button data-action="prev" class="min-h-11 flex items-center text-label2 text-text-2">${ic('chevL', 16)}이전</button>
      <button data-action="next" class="min-h-11 flex items-center text-label2 text-text-2">건너뛰기${ic('chevR', 16)}</button>
    </div>
  `, (el) => {
    const gm = createMap($('#gr-map', el), { zoom: 14 });
    const layer = L.layerGroup().addTo(gm);
    const dot = (c) => L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9],
      html: `<div class="border-2 border-on-color shadow-float" style="width:18px;height:18px;border-radius:50%;background:var(--${c})"></div>` });

    function show() {
      const p = store.get('places', queue[idx]);
      const g = geoReviewOf(p);
      $('#gr-count', el).textContent = `${idx + 1} / ${queue.length}`;
      layer.clearLayers();
      if (!p || !g || decided.has(p.id)) {
        setHTML($('#gr-info', el), html`<p class="text-label1 text-positive-text font-semibold text-center py-3">${p ? `"${p.name}" 은(는) 처리했어요.` : '삭제된 장소예요.'}</p>`);
        setHTML($('#gr-actions', el), '');
        return;
      }
      const a = isReview ? [p.lat, p.lng] : [g.prevLat, g.prevLng];   // 빨강
      const b = isReview ? [g.lat, g.lng] : [p.lat, p.lng];           // 파랑
      L.marker(a, { icon: dot('negative') }).addTo(layer);
      L.marker(b, { icon: dot('info') }).addTo(layer);
      const lineColor = getComputedStyle(document.documentElement).getPropertyValue('--text-2').trim();
      L.polyline([a, b], { color: lineColor, weight: 2, dashArray: '6 6', opacity: 0.8 }).addTo(layer);
      setTimeout(() => { gm.invalidateSize(); gm.fitBounds(L.latLngBounds([a, b]), { padding: [36, 36], maxZoom: 17 }); }, 60);

      setHTML($('#gr-info', el), html`
        <div class="p-3 rounded-12 border border-line-2 text-label2 space-y-0.5">
          <p class="text-label1 text-text font-semibold truncate">${p.name}</p>
          ${isReview ? html`<p class="text-text-2 truncate">구글: <span class="text-info-text">${g.name || '?'}</span></p>` : ''}
          <p class="text-text-2">두 위치 차이 <b class="text-caution-text">${distanceText(g.distance)}</b>${p.zone ? html` · ${p.zone}` : ''}</p>
        </div>`);
      setHTML($('#gr-actions', el), isReview ? html`
        <button data-action="use-google" class="btn-primary">구글 위치로 바꾸기</button>
        <div class="grid grid-cols-2 gap-2">
          <button data-action="keep" class="btn btn-l btn-fill">지금 위치 유지</button>
          <button data-action="edit" class="btn btn-l btn-fill">${ic('edit', 16)}직접 수정</button>
        </div>` : html`
        <div class="grid grid-cols-2 gap-2">
          <button data-action="keep" class="btn btn-l btn-fill">이대로 두기</button>
          <button data-action="revert" class="btn btn-l btn-fill">${ic('history', 16)}되돌리기</button>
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
