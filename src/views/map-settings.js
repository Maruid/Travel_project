// =====================================================================
// 설정 탭 [지도 설정]: 밝기 · 정보 · 지명을 바꾸면 등록한 장소 위의 미리보기가 바로 바뀜 (바꾸는 즉시 저장)
// =====================================================================
import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { openSheet } from '../components/ui.js';
import { MAP_OPTIONS, mapSettings, saveMapSettings, densestSpot } from '../lib/map-theme.js';

const ZOOM = 15;
export function openMapSettings(store, { onChange } = {}) {
  const places = store.list('places').filter((p) => p.lat != null && p.lng != null);
  const spot = densestSpot(places);
  const anchor = places.find((p) => p.is_anchor);
  // 미리 볼 곳: 장소가 모인 곳(처음) · 기준점 주변 · 등록한 장소 전체
  const views = [
    spot && { id: 'spot', label: '모인 곳', at: spot },
    anchor && { id: 'anchor', label: '기준점 주변', at: anchor },
    places.length > 1 && { id: 'all', label: '전체' },
  ].filter(Boolean);
  let settings = mapSettings();
  let view = views[0]?.id;

  const controls = () => html`
    ${views.length > 1 ? html`<div class="flex gap-2">
      ${views.map((v) => html`<button data-action="map-view" data-id="${v.id}" aria-pressed="${v.id === view ? 'true' : 'false'}" class="touch-area ${v.id === view ? 'chip-active' : 'chip'}">${v.label}</button>`)}
    </div>` : ''}
    ${MAP_OPTIONS.map(({ key, label, items }) => html`
      <div class="flex items-center gap-2">
        <span class="w-10 flex-shrink-0 text-label1 font-medium text-text-2">${label}</span>
        <div class="flex-1 flex gap-1 p-1 rounded-12 bg-fill" role="radiogroup" aria-label="${label}">
          ${items.map(([id, text]) => { const on = settings[key] === id; return html`
            <button data-action="map-option" data-key="${key}" data-id="${id}" role="radio" aria-checked="${on ? 'true' : 'false'}" class="touch-area flex-1 min-w-0 py-2 rounded-8 text-label2 whitespace-nowrap ${on ? 'bg-surface text-brand-text font-bold shadow-float' : 'text-text-2 font-medium'}">${text}</button>`; })}
        </div>
      </div>`)}`;

  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-1">지도 설정</h3>
    <p class="text-label1 text-text-2 mb-3 break-keep">${places.length ? '등록한 장소로 미리 보여줘요.' : '위치가 있는 장소를 등록하면 그 주변으로 미리 보여줘요.'} 바꾸면 이 기기에 바로 저장돼요.</p>
    <div class="relative h-56 rounded-16 overflow-hidden border border-line-3">
      <div id="ms-map" class="absolute inset-0"></div>
      <p id="ms-status" role="status" class="absolute left-2 right-2 bottom-2 z-[1000] hidden rounded-8 bg-surface px-2 py-1 text-center text-label2 text-text-2"></p>
    </div>
    <div id="ms-controls" class="mt-3 space-y-2"></div>
    <p class="text-label2 text-text-2 mt-3 break-keep">한글 이름이 없는 곳은 원래 표기로 보여요. 오프라인에서 쓸 설정은 인터넷이 될 때 지도를 한 번 열어 두세요. 결산 지도 이미지는 바뀌지 않아요.</p>
  `, (el) => {
    let map = null; let closed = false; let drawPins = () => {}; let timer = null;
    const render = () => setHTML($('#ms-controls', el), controls());
    const status = (text) => {
      const box = $('#ms-status', el);
      box.textContent = text;
      box.classList.toggle('hidden', !text);
    };
    const show = () => {
      if (!map) return;
      const target = views.find((v) => v.id === view);
      if (!target) return;
      if (target.id === 'all') map.fitBounds(places.map((p) => [p.lat, p.lng]), { padding: [24, 24], maxZoom: ZOOM, animate: false });
      else map.setView([target.at.lat, target.at.lng], ZOOM, { animate: false });
    };
    const applied = (promise) => {
      status('지도를 불러오는 중…');
      promise.then((ok) => { if (!closed && ok !== null) status(ok ? '' : '지도를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'); });
    };
    render();

    import('../components/map.js').then(({ L, createMap, pinIcon, pinSize }) => {
      if (closed) return;
      const first = views[0]?.at;
      map = createMap($('#ms-map', el), { center: first ? [first.lat, first.lng] : undefined, zoom: first ? ZOOM : 12, attribution: 'topright' });
      const layer = L.layerGroup().addTo(map);
      drawPins = () => {
        layer.clearLayers();
        const zoom = map.getZoom();
        for (const p of places) {
          const cat = store.category(p.category_id);
          const isAnchor = !!p.is_anchor;
          const size = pinSize(zoom, { anchor: isAnchor });
          L.marker([p.lat, p.lng], {
            icon: pinIcon({ color: cat?.color, icon: cat?.icon, size, dot: zoom <= 13 && !isAnchor }),
            zIndexOffset: isAnchor ? 500 : 0, interactive: false, keyboard: false,
          }).addTo(layer);
        }
      };
      map.on('zoomend', drawPins);
      show();
      drawPins();
      applied(map.themeReady);
      // 창이 올라오는 동안에는 크기가 달라서, 다 올라온 뒤 다시 맞춤
      timer = setTimeout(() => { map.invalidateSize(); show(); }, 320);
    }).catch(() => { if (!closed) status('지도를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'); });

    const off = delegate(el, {
      'map-view': (b) => { view = b.dataset.id; render(); show(); },
      'map-option': (b) => {
        if (settings[b.dataset.key] === b.dataset.id) return;
        settings = { ...settings, [b.dataset.key]: b.dataset.id };
        saveMapSettings(settings);
        render();
        if (map) applied(map.setTheme(settings));
        onChange?.();
      },
    });
    return () => { closed = true; clearTimeout(timer); off(); map?.remove(); };
  });
}
