// =====================================================================
// 지출 지도: 원 크기 = 금액, 색 · 아이콘 = 가장 많이 쓴 항목. 가까운 곳은 묶고 확대하면 나뉨
//  지도 라이브러리는 처음 열 때 불러옴
// =====================================================================
import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { openSheet } from '../components/ui.js';
import { money, dotDate } from '../lib/format.js';
import { CAT_ICON, CAT_COLOR } from '../lib/expense-view.js';
import { color } from '../lib/safe.js';
import { faIc } from '../lib/icon-html.js';
import { spendingPins } from '../lib/ledger.js';
import { clusterPins, sizeOf, topCategory, shortAmount } from '../lib/map-cluster.js';

const MAX_ZOOM = 19;
const chip = (on) => `${on ? 'chip-active' : 'chip'} touch-area whitespace-nowrap`;

// box: #st-map-box. ctx: { store, onExpense(id) }
export function createSpendMap(box, { store, onExpense }) {
  setHTML(box, html`<div class="p-3 space-y-3"><div data-m="days" class="flex gap-2 overflow-x-auto no-scrollbar"></div>
      <div data-m="cats" class="flex gap-2 overflow-x-auto no-scrollbar"></div></div>
    <div class="relative z-0 isolate"><div data-m="map" class="w-full h-80"></div></div>
    <div data-m="legend" class="flex flex-wrap gap-x-2.5 gap-y-1 px-3 pt-2 text-caption1 text-text-2"></div>
    <div data-m="list" class="px-3 py-2"></div>`);
  const q = (k) => box.querySelector(`[data-m="${k}"]`);
  let day = ''; let cat = '';
  let map = null; let layer = null; let lib = null; let loading = null;
  let rows = []; let pins = []; let value = () => 0; let H = 'KRW';
  let fitKey = ''; let focus = null; let dead = false;

  const dayKey = (e) => (e.prepaid ? 'pre' : e.spent_date);
  const keyOf = (p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
  function dayName(k) {
    if (k === 'pre') return '사전 결제';
    const start = store.trip?.start_date;
    const n = start ? Math.round((Date.parse(k) - Date.parse(start)) / 86400000) + 1 : 0;
    const end = store.trip?.end_date;
    return n >= 1 && (!end || k <= end) ? `${n}일차` : dotDate(k);
  }

  function openRows(title, list) {
    const sorted = [...list].sort((a, b) => value(b) - value(a));
    openSheet(html`<h3 class="text-headline font-semibold text-text mb-1">${title}</h3>
      <p class="text-label2 text-text-2 mb-2">${sorted.length}건 · <b class="tabular-nums text-text">${money(sorted.reduce((s, e) => s + value(e), 0), H)}</b></p>
      ${sorted.map((e) => html`<button data-action="m-exp" data-id="${e.id}" class="w-full min-h-11 flex items-center gap-2 py-2 border-t border-line-3 text-label1 text-left">
        <span class="flex" data-ink style="--ink:${color(CAT_COLOR[e.category], '#94a3b8')}">${faIc(CAT_ICON[e.category] || 'fa-receipt', 16)}</span>
        <span class="flex-1 min-w-0 truncate text-text">${dayName(dayKey(e))} · ${e.place_name}</span>
        <b class="font-semibold tabular-nums whitespace-nowrap">${money(value(e), H)}</b></button>`)}`,
    (el) => delegate(el, { 'm-exp': (btn) => onExpense(btn.dataset.id) }));
  }

  function drawMarkers() {
    if (!map || !layer) return;
    const { L } = lib;
    layer.clearLayers();
    const clusters = clusterPins(pins, map.getZoom());
    const max = Math.max(0, ...clusters.map((c) => c.total));
    // 큰 원을 먼저 올려서 작은 원이 위에 (눌리게)
    for (const c of clusters) {
      const top = topCategory(c.rows, value);
      const on = !!focus && c.pins.some((p) => keyOf(p) === focus);
      const marker = L.marker([c.lat, c.lng], {
        icon: lib.spendIcon({ color: color(CAT_COLOR[top], '#94a3b8'), icon: CAT_ICON[top] || 'fa-receipt', size: sizeOf(c.total, max),
          label: shortAmount(c.total, H), count: c.pins.length, selected: on }),
        zIndexOffset: on ? 100000 : Math.round(1000 - (max ? (c.total / max) * 1000 : 0)),
      }).addTo(layer);
      marker.on('click', () => {
        if (c.pins.length === 1) { openRows(c.name, c.rows); return; }
        const bounds = L.latLngBounds(c.pins.map((p) => [p.lat, p.lng]));
        const spread = bounds.getNorthEast().distanceTo(bounds.getSouthWest());
        if (map.getZoom() >= MAX_ZOOM - 1 || spread < 15) openRows(`${c.name} 외 ${c.pins.length - 1}곳`, c.rows);
        else map.fitBounds(bounds, { padding: [50, 50], maxZoom: MAX_ZOOM - 1 });
      });
    }
  }

  function fit() {
    if (!map || !pins.length) return;
    if (pins.length > 1) map.fitBounds(pins.map((p) => [p.lat, p.lng]), { padding: [40, 40], maxZoom: 16 });
    else map.setView([pins[0].lat, pins[0].lng], 16);
  }

  async function ensureMap() {
    if (map) return;
    loading ||= import('../components/map.js');
    lib = await loading;
    if (dead || map || !box.isConnected || box.classList.contains('hidden')) return;
    map = lib.createMap(q('map'), { center: pins[0] ? [pins[0].lat, pins[0].lng] : [35.68, 139.76], zoom: pins.length ? 13 : 4 });
    map.setMaxZoom(MAX_ZOOM);
    layer = lib.L.layerGroup().addTo(map);
    map.on('zoomend', drawMarkers);
    setTimeout(() => { if (!map) return; map.invalidateSize(); fit(); drawMarkers(); }, 120);
  }

  function render() {
    const placeOf = (id) => store.get('places', id);
    const days = [...new Set(rows.map(dayKey))].sort((a, b) => (a === 'pre' ? -1 : b === 'pre' ? 1 : String(a).localeCompare(String(b))));
    if (day && !days.includes(day)) day = '';
    const inDay = rows.filter((e) => !day || dayKey(e) === day);
    const cats = [...new Set(inDay.map((e) => e.category || '기타'))];
    if (cat && !cats.includes(cat)) cat = '';
    const shown = inDay.filter((e) => !cat || (e.category || '기타') === cat);
    pins = spendingPins(shown, placeOf, value);
    if (focus && !pins.some((p) => keyOf(p) === focus)) focus = null;
    setHTML(q('days'), html`<button data-action="m-day" data-v="" class="${chip(!day)}">전체</button>
      ${days.map((k) => html`<button data-action="m-day" data-v="${k}" class="${chip(day === k)}">${dayName(k)}</button>`)}`);
    setHTML(q('cats'), html`<button data-action="m-cat" data-v="" class="${chip(!cat)}">모든 항목</button>
      ${cats.map((c) => html`<button data-action="m-cat" data-v="${c}" class="${chip(cat === c)}"><span class="inline-flex mr-1 align-text-bottom" data-ink style="--ink:${color(CAT_COLOR[c], '#94a3b8')}">${faIc(CAT_ICON[c] || 'fa-receipt', 16)}</span>${c}</button>`)}`);
    const used = [...new Set(pins.map((p) => topCategory(p.rows, value)))];
    setHTML(q('legend'), pins.length ? html`<span>원이 클수록 많이 쓴 곳 · 색은 가장 많이 쓴 항목</span>
      ${used.map((c) => html`<span><i class="inline-block w-2 h-2 rounded-full mr-1" style="background:${color(CAT_COLOR[c], '#94a3b8')}"></i>${c}</span>`)}` : html``);
    const placed = pins.reduce((s, p) => s + p.rows.length, 0);
    setHTML(q('list'), pins.length ? html`${pins.map((p) => {
      const top = topCategory(p.rows, value);
      return html`<button data-action="m-pin" data-v="${keyOf(p)}" class="w-full min-h-11 flex items-center gap-2 py-2 px-1 rounded-8 text-label2 text-left ${focus === keyOf(p) ? 'bg-fill' : ''}">
        <span class="flex" data-ink style="--ink:${color(CAT_COLOR[top], '#94a3b8')}">${faIc(CAT_ICON[top] || 'fa-receipt', 16)}</span>
        <span class="flex-1 min-w-0 truncate text-text">${p.name} <span class="text-text-2">${p.rows.length}건</span></span><b class="font-semibold tabular-nums whitespace-nowrap">${money(p.total, H)}</b></button>`;
    })}
      <p class="text-caption1 text-text-2 px-1 pt-2">목록을 누르면 지도가 그곳으로 가요. 원을 누르면 지출이 보여요.${shown.length > placed ? ` 위치 없는 지출 ${shown.length - placed}건은 빠졌어요.` : ''}</p>`
      : html`<p class="text-label2 text-text-2">위치가 있는 지출이 없어요. 지출 수정에서 위치를 넣거나 장소와 연결해 주세요.</p>`);
    const key = `${day}|${cat}|${pins.map(keyOf).sort().join(';')}`;
    const refit = key !== fitKey;
    fitKey = key;
    if (map) { if (refit) fit(); drawMarkers(); }
  }

  const off = delegate(box, {
    'm-day': (el) => { day = el.dataset.v; focus = null; render(); },
    'm-cat': (el) => { cat = el.dataset.v; focus = null; render(); },
    'm-pin': (el) => {
      const p = pins.find((x) => keyOf(x) === el.dataset.v);
      if (!p) return;
      focus = el.dataset.v;
      render();
      if (!map) return;
      map.setView([p.lat, p.lng], Math.max(map.getZoom(), 17));
      drawMarkers();
      q('map').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
  });

  return {
    update(next) {
      rows = next.rows; value = next.value; H = next.currency;
      render();
      ensureMap();
    },
    hide() { map?.remove(); map = null; layer = null; fitKey = ''; focus = null; },
    destroy() { dead = true; off(); map?.remove(); map = null; },
  };
}
