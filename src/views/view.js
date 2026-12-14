// 보기 전용 공유 화면: #/view/:token  (migration_011 view_trip)
//  - 로그인 없이 열림 (익명 로그인도 하지 않음)
//  - 일정 · 장소(목록 + 지도) · 가이드만. 경비 · 할 일 · 멤버는 서버가 보내지 않음
//  - 열 때마다 최신 내용을 받아옴 (기기에 저장하지 않음)
import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { rpc, errorText } from '../lib/supabase.js';
import { spinner, openSheet, emptyCard } from '../components/ui.js';
import { tripProgress, priceRange, walkInfo } from '../lib/format.js';
import { color } from '../lib/safe.js';
import { ic, faIc } from '../lib/icon-html.js';
import { openInAppHtml } from '../lib/native.js';

const TABS = [
  { key: 'schedule', label: '일정', icon: 'calendar' },
  { key: 'places', label: '장소', icon: 'map' },
  { key: 'guides', label: '가이드', icon: 'bulb' },
];

// 일정 · 가이드 탭이 쓰는 store 와 같은 모양의 읽기 전용 데이터
export class ViewStore {
  constructor(d) {
    this.trip = d.trip || {};
    this.budget = null;
    this.tripId = null;
    this.globalCategories = d.categories || [];
    this.tables = {
      places: d.places || [], itinerary_days: d.itinerary_days || [], itinerary_items: d.itinerary_items || [],
      guides: d.guides || [], trip_transports: d.trip_transports || [], trip_images: [], trip_wallets: [], categories: [], place_likes: [],
    };
  }
  list(table) {
    return [...(this.tables[table] || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
      || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
  }
  get(table, id) { return id ? (this.tables[table] || []).find((r) => r.id === id) || null : null; }
  categories() { return this.globalCategories; }
  category(id) { return this.globalCategories.find((c) => c.id === id) || null; }
  likeMap() { return new Map(); }
  get me() { return null; }
}

export async function render(app, params) {
  setHTML(app, spinner());
  let data;
  try {
    data = await rpc('view_trip', { p_token: params.token });
  } catch (e) {
    const offline = !navigator.onLine;
    setHTML(app, html`<main class="p-6 text-center flex flex-col items-center gap-3" style="margin-top:calc(5rem + var(--sat))">
      ${ic(offline ? 'warn' : 'link', 32, 'text-text-3')}
      <p class="text-body2 text-text">${offline ? '인터넷에 연결되어 있지 않아요.' : '이 링크는 꺼졌거나 바뀌었어요.'}</p>
      <p class="text-label2 text-text-2">${offline ? '연결된 뒤 다시 열어 주세요.' : '링크를 보낸 사람에게 새 링크를 받아 주세요.'}</p>
      ${offline ? html`<button data-action="reload" class="btn btn-m btn-fill">다시 시도</button>` : ''}</main>`);
    if (!offline) console.warn(errorText(e));
    return { cleanup: delegate(app, { reload: () => location.reload() }) };
  }

  const store = new ViewStore(data);
  const prog = tripProgress(store.trip, store.trip.timezone);
  document.title = `${store.trip.title} · 일정`;

  setHTML(app, html`
    <header class="pl-4 pr-2 flex items-center gap-2 bg-bg border-b border-line-3 sticky top-0 z-40" style="height:calc(var(--h-topbar) + var(--sat)); padding-top:var(--sat)">
      <h1 class="flex-1 min-w-0 truncate text-headline font-semibold text-text">
        ${`${store.trip.cover_emoji || ''} ${store.trip.title}`.trim()}${prog ? html`<span class="ml-1.5 text-label2 font-semibold text-brand-text tabular-nums">· ${prog}</span>` : ''}</h1>
      ${openInAppHtml(`/view/${params.token}`, { compact: true }) || html`<span class="flex-shrink-0 text-label2 text-text-3 whitespace-nowrap">보기 전용</span>`}
      <button data-action="reload" class="to-menu icon-btn" title="새로고침" aria-label="새로고침">${ic('refresh', 22)}</button>
    </header>
    <section id="tab-root" class="flex-1 flex flex-col" style="padding-bottom:calc(var(--h-tabbar) + var(--sab))"></section>
    <nav class="side-nav glass-nav fixed bottom-0 left-0 right-0 app-col mx-auto flex items-stretch justify-around px-1 z-40" style="height:calc(var(--h-tabbar) + var(--sab)); padding-bottom:var(--sab)">
      <p class="side-only px-3 py-2 mb-2 text-headline font-bold text-text">Trip Guide</p>
      ${TABS.map((t) => html`
        <button data-action="tab" data-tab="${t.key}" class="tab-btn flex-1 flex flex-col items-center justify-center gap-0.5 text-text-3 transition">
          ${ic(t.icon, 24)}<span class="text-caption2">${t.label}</span>
        </button>`)}
      <span class="side-only flex-1"></span>
      <button data-action="reload" class="side-only side-item text-text-2">${ic('refresh', 24)}<span>새로고침</span></button>
    </nav>`);

  const root = $('#tab-root', app);
  let active = null;
  const openPlace = (id) => openViewPlace(store, id);

  async function showTab(key) {
    const tab = TABS.find((t) => t.key === key) || TABS[0];
    app.querySelectorAll('.tab-btn').forEach((b) => {
      const on = b.dataset.tab === tab.key;
      b.classList.toggle('text-brand-text', on); b.classList.toggle('font-semibold', on); b.classList.toggle('text-text-3', !on);
    });
    if (active?.key === tab.key) return;
    active?.instance?.destroy?.();
    root.replaceChildren();
    let instance;
    if (tab.key === 'schedule') instance = (await import('./tabs/schedule.js')).mount(root, store, { readOnly: true, onPlace: openPlace });
    else if (tab.key === 'guides') instance = (await import('./tabs/guides.js')).mount(root, store, { readOnly: true });
    else instance = await mountPlaces(root, store, openPlace);
    active = { key: tab.key, instance };
    window.scrollTo(0, 0);
  }
  await showTab('schedule');

  const off = delegate(app, {
    tab: (el) => showTab(el.dataset.tab),
    reload: () => location.reload(),
  });
  return { cleanup: () => { off(); active?.instance?.destroy?.(); } };
}

// 장소 상세 (읽기 전용)
async function openViewPlace(store, id) {
  const p = store.get('places', id);
  if (!p) return;
  const { placeDetailHtml } = await import('./tabs/places.js');
  openSheet(placeDetailHtml(store, p, { readOnly: true }));
}

// 장소 탭 (읽기 전용): 위 지도 + 아래 목록, 카테고리 칩으로 거르기
async function mountPlaces(root, store, openPlace) {
  const { loadMapLib, googleMapsHref } = await import('./tabs/places.js');
  const state = { cat: 'all', selectedId: null };
  const places = () => store.list('places').filter((p) => state.cat === 'all' || p.category_id === state.cat)
    .sort((a, b) => (!!b.is_anchor - !!a.is_anchor) || String(a.name).localeCompare(String(b.name), 'ko'));
  setHTML(root, html`
    <div id="v-map" class="w-full h-64 flex-shrink-0 z-10 relative">
      <div id="v-map-loading" class="absolute inset-0 flex items-center justify-center text-label2 text-text-3">지도 불러오는 중…</div>
    </div>
    <div class="p-3 space-y-2">
      <div id="v-chips" class="flex gap-1.5 overflow-x-auto no-scrollbar py-1.5"></div>
      <div id="v-list" class="space-y-2"></div>
    </div>`);

  let map = null; let layer = null; let lib = null; let destroyed = false;
  const anchor = store.list('places').find((p) => p.is_anchor && p.lat != null);

  function drawMarkers(rows) {
    if (!map) return;
    layer.clearLayers();
    const z = map.getZoom();
    for (const p of rows) {
      if (p.lat == null) continue;
      const cat = store.category(p.category_id);
      const selected = p.id === state.selectedId;
      const size = lib.pinSize(z, { selected, anchor: p.is_anchor, visited: false });
      const m = lib.L.marker([p.lat, p.lng], {
        icon: lib.pinIcon({ color: cat?.color, icon: cat?.icon, size, dot: z <= 13 && !selected, pulse: selected }),
        zIndexOffset: selected ? 1000 : p.is_anchor ? 500 : 0,
      }).addTo(layer);
      if (selected) m.bindTooltip(lib.esc(p.name), { permanent: true, direction: 'top', offset: [0, -size / 2 - 2], className: 'pin-label' }).openTooltip();
      m.on('click', () => select(p.id, true));
    }
  }

  function render() {
    const all = store.list('places');
    const used = new Map();
    all.forEach((p) => used.set(p.category_id, (used.get(p.category_id) || 0) + 1));
    const cats = store.categories().filter((c) => used.has(c.id));
    setHTML($('#v-chips', root), html`
      <button data-action="cat" data-cat="all" class="${state.cat === 'all' ? 'chip-active' : 'chip'} touch-area whitespace-nowrap">전체 ${all.length}</button>
      ${cats.map((c) => html`<button data-action="cat" data-cat="${c.id}" class="${state.cat === c.id ? 'chip-active' : 'chip'} touch-area flex items-center gap-1 whitespace-nowrap">
        <span class="flex" data-ink style="--ink:${state.cat === c.id ? 'inherit' : color(c.color)}">${faIc(c.icon, 16)}</span>${c.name} ${used.get(c.id)}</button>`)}`);
    const rows = places();
    setHTML($('#v-list', root), rows.length ? html`${rows.map((p) => {
      const cat = store.category(p.category_id);
      const walk = anchor && !p.is_anchor ? walkInfo(anchor, p) : null;
      const sel = p.id === state.selectedId;
      const meta = [p.is_anchor ? html`기준점` : null,
        p.rating ? html`<span class="inline-flex items-center gap-0.5 align-middle">${ic('starFill', 16, 'text-caution')}${Number(p.rating).toFixed(1)}</span>` : null,
        priceRange(p) ? html`${priceRange(p)}` : null, p.zone ? html`${p.zone}` : null].filter(Boolean);
      return html`
        <div data-action="select" data-id="${p.id}" id="v-card-${p.id}" class="bg-surface border p-3 rounded-16 cursor-pointer ${sel ? 'border-brand' : 'border-line-2'}">
          <div class="flex items-start gap-2">
            <span class="flex mt-0.5" data-ink style="--ink:${color(cat?.color)}">${faIc(cat?.icon, 20)}</span>
            <div class="flex-1 min-w-0">
              <h4 class="text-body2 font-semibold text-text truncate">${p.name}</h4>
              ${meta.length ? html`<p class="text-caption1 text-text-2 truncate">${meta.map((m, i) => html`${i ? ' · ' : ''}${m}`)}</p>` : ''}
              ${p.signature ? html`<p class="text-label2 text-brand-text truncate">${p.signature}</p>` : ''}
            </div>
            <div class="flex flex-col items-end gap-2 flex-shrink-0">
              ${walk?.text ? html`<span class="text-caption1 text-text-2 whitespace-nowrap">${walk.text}</span>` : ''}
              <a href="${googleMapsHref(p)}" target="_blank" rel="noopener" title="구글 맵 길찾기" aria-label="구글 맵 길찾기" class="touch-area w-9 h-9 rounded-12 bg-fill text-brand-text flex items-center justify-center">${ic('directions', 20)}</a>
            </div>
          </div>
          ${sel ? html`<button data-action="detail" data-id="${p.id}" class="btn btn-s btn-fill w-full mt-3">${ic('info', 16)}상세 보기</button>` : ''}
        </div>`;
    })}` : emptyCard('장소가 없어요.'));
    drawMarkers(rows);
  }

  function select(id, fromMap = false) {
    state.selectedId = state.selectedId === id && !fromMap ? null : id;
    const p = store.get('places', id);
    if (map && p?.lat != null && state.selectedId) map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 16), { duration: 0.5 });
    render();
    if (fromMap) document.getElementById(`v-card-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  const off = delegate(root, {
    cat: (el) => { state.cat = el.dataset.cat; state.selectedId = null; render(); fit(); },
    select: (el) => select(el.dataset.id),
    detail: (el) => openPlace(el.dataset.id),
  });

  function fit() {
    if (!map) return;
    const pts = places().filter((p) => p.lat != null).map((p) => [p.lat, p.lng]);
    if (pts.length > 1) map.fitBounds(lib.L.latLngBounds(pts), { padding: [24, 24], maxZoom: 16 });
    else if (pts.length === 1) map.setView(pts[0], 16);
  }

  render();
  loadMapLib().then((m) => {
    if (destroyed) return;
    lib = m;
    map = m.createMap($('#v-map', root), { zoom: 13, center: anchor ? [anchor.lat, anchor.lng] : undefined });
    layer = m.L.layerGroup().addTo(map);
    $('#v-map-loading', root)?.remove();
    let band = null;
    map.on('zoomend', () => { const z = map.getZoom(); const b = z <= 13 ? 0 : z <= 15 ? 1 : 2; if (b !== band) { band = b; drawMarkers(places()); } });
    fit();
    drawMarkers(places());
  }).catch(() => { const el = $('#v-map-loading', root); if (el) el.textContent = '지도를 불러오지 못했어요.'; });

  return { update: render, destroy: () => { destroyed = true; off(); map?.remove(); } };
}

