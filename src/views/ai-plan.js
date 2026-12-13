// =====================================================================
// AI 일정 짜기 (3차, Edge Function plan-itinerary)
//  1) 조건: 날짜 · 기존 일정(유지하고 채우기 / 지우고 새로 짜기 + 남길 것) · 하루 밀도 · 찜 반영 · 요청 글
//  2) 미리보기: 날짜별로 기존(회색) · 새 일정(AI) · 지워질 일정(취소선), 영업시간 주의
//  3) 적용: 날짜별 또는 전체. 적용하면 일정 탭에 [되돌리기] 띠 (이 기기, 24시간)
//  - 권한·한도: AI 추천과 같은 권한, 하루 한도 같이 씀, 여행당 3번 (관리자 무제한)
// =====================================================================
import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { openSheet, closeSheet, toast, ask } from '../components/ui.js';
import { ic, faIc } from '../lib/icon-html.js';
import { dotDate } from '../lib/format.js';
import { rpc, errorText } from '../lib/supabase.js';
import { streamFunction, progressTicker } from '../lib/ai-stream.js';
import { startGoogleLogin } from '../components/account.js';
import { groupCategories } from '../lib/place-filter.js';
import { dayStays, segColor, HOTEL_COLOR } from '../lib/route-plan.js';
import { tripLastDate } from './tabs/schedule.js';
import { DENSITY, MAX_TEXT, tooManyLiked, buildPlanRequest, validatePlan, dayCounts, applyPlan, saveUndo, loadUndo, shortHM } from '../lib/ai-plan.js';

const lastPlan = new Map();   // tripId → { plan, ctx, applied:Set, batch } (시트를 닫았다 열어도 미리보기 유지)

/**
 * @param dates  일정 탭의 날짜 목록
 * @param day    지금 보고 있는 날짜 (기본 선택에 씀)
 * @param onApplied  적용 후 일정 탭 다시 그리기
 */
export async function openAiPlan(store, { dates, day = null, onApplied = () => {} } = {}) {
  if (!navigator.onLine) { toast('온라인 상태에서만 쓸 수 있어요.', 'error'); return; }
  if (!dates.length) { toast('먼저 여행 날짜를 정해 주세요.', 'error'); return; }
  let access;
  try { access = await rpc('ai_plan_status', { p_trip: store.tripId }); } catch (e) { toast(errorText(e), 'error'); return; }

  const itemsOn = (d) => store.list('itinerary_items').filter((it) => it.day_date === d);
  const empty = dates.filter((d) => !itemsOn(d).length);
  const likes = new Map([...store.likeMap()].map(([id, ids]) => [id, ids.length]));
  const state = {
    dates: new Set(empty.length ? empty : day ? [day] : []),
    mode: 'keep',
    keep: null,             // 지우고 새로 짜기에서 남길 일정 id (처음 바꿀 때 장소 없는 일정으로 채움)
    density: 'normal',
    likeMode: likes.size ? 'prefer' : 'off',
    text: '',
    start: '09:00', end: '21:00',
    skipVisited: true,
    // 후보 카테고리: 기본은 숙소 · 교통 종류를 뺀 전부
    cats: new Set(store.categories().filter((c) => !['lodging', 'transit'].includes(c.kind)).map((c) => c.id)),
    mapDay: null,           // 미리보기에서 지도를 펼친 날짜
    busy: false,
    view: lastPlan.has(store.tripId) ? 'preview' : 'form',
  };

  openSheet(html`
    <div class="flex items-center justify-between mb-3 gap-2">
      <h3 class="text-headline font-semibold text-text flex items-center gap-1.5 flex-shrink-0">${ic('wand', 20, 'text-ai-text')}AI 일정 짜기</h3>
      <span id="ap-quota" class="text-caption1 text-text-2 text-right"></span>
    </div>
    <div id="ap-body"></div>`, (el) => {
    const tripLeft = () => (access.trip_limit == null ? null : Math.max(0, access.trip_limit - (access.trip_used || 0)));
    const dayLeft = () => (access.daily_limit == null ? null : Math.max(0, access.daily_limit - (access.used_today || 0)));
    const canRun = () => access.allowed && (access.admin || (tripLeft() > 0 && dayLeft() > 0));

    function quotaText() {
      if (access.admin) return '관리자 · 무제한';
      if (!access.allowed) return '';
      return `이 여행 ${tripLeft()}/${access.trip_limit}번 남음 · 오늘 ${dayLeft()}번 남음`;
    }

    function render() {
      $('#ap-quota', el).textContent = quotaText();
      if (!access.allowed) return setHTML($('#ap-body', el), lockedHtml());
      previewMap?.remove(); previewMap = null;
      if (state.view === 'preview' && lastPlan.has(store.tripId)) {
        const lp = lastPlan.get(store.tripId);
        setHTML($('#ap-body', el), previewHtml(lp));
        const day = lp.plan.days.find((d) => d.date === state.mapDay);
        if (day) drawPreviewMap(day);
        return;
      }
      setHTML($('#ap-body', el), formHtml());
    }

    function lockedHtml() {
      return html`
        <div class="rounded-16 border border-line-3 p-4 text-label1 text-text-2 space-y-3 break-keep">
          <p>AI 일정 짜기는 AI 추천과 같이, 관리자가 허용한 사람만 쓸 수 있어요.</p>
          ${!access.google ? html`<button data-action="google" class="btn btn-l btn-fill">${ic('google', 16)}Google 로그인</button>`
            : access.requested ? html`<p class="flex gap-1.5 text-caution-text">${ic('clock', 16, 'mt-0.5')}<span>사용을 요청했어요. 관리자가 승인하면 바로 쓸 수 있어요.</span></p>`
            : html`<button data-action="request" class="btn btn-l btn-brand">사용 요청하기</button>`}
        </div>`;
    }

    // ---------- 1) 조건 ----------
    function formHtml() {
      const seg = (name, key, label, cur) => html`<button data-action="${name}" data-v="${key}" aria-pressed="${cur === key}" class="touch-area flex-1 min-w-0 h-9 rounded-8 text-label2 whitespace-nowrap ${cur === key ? 'bg-surface text-text font-semibold' : 'text-text-2'}">${label}</button>`;
      const segBox = (buttons) => html`<div class="flex p-1 gap-1 rounded-12 bg-fill">${buttons}</div>`;
      const chosen = dates.filter((d) => state.dates.has(d));
      const existing = chosen.flatMap((d) => itemsOn(d));
      if (state.mode === 'replace' && !state.keep) state.keep = new Set(existing.filter((it) => !it.place_id).map((it) => it.id));
      const removeN = state.mode === 'replace' ? existing.filter((it) => !state.keep.has(it.id)).length : 0;
      const placeN = store.list('places').length;
      return html`
        <div class="space-y-5 text-label1">
          <div>
            <p class="label">채울 날짜 <span class="text-text-3 font-normal">· 일정 없는 날이 먼저 골라져 있어요</span></p>
            <div class="flex flex-wrap gap-x-2 gap-y-3 pt-1">
              ${dates.map((d) => { const n = itemsOn(d).length; const on = state.dates.has(d); return html`
                <button data-action="date" data-d="${d}" aria-pressed="${on}" class="touch-area ${on ? 'chip-active' : 'chip'}">${dotDate(d)}${n ? html`<span class="font-normal"> · ${n}개</span>` : ''}</button>`; })}
            </div>
          </div>
          ${existing.length ? html`
            <div>
              <p class="label">고른 날의 기존 일정 ${existing.length}개</p>
              ${segBox([seg('mode', 'keep', '유지하고 채우기', state.mode), seg('mode', 'replace', '지우고 새로 짜기', state.mode)])}
              ${state.mode === 'replace' ? html`
                <div class="mt-2 p-3 rounded-12 border border-line-3">
                  <p class="text-label2 text-text-2 break-keep">체크한 일정만 남겨요. 장소 없는 일정(비행기·체크인 등)은 미리 체크해 뒀어요.</p>
                  ${chosen.map((d) => itemsOn(d).length ? html`
                    <p class="text-caption1 text-text-3 pt-2">${dotDate(d)}</p>
                    ${itemsOn(d).map((it) => html`
                      <label class="flex items-center gap-2 min-h-11">
                        <input type="checkbox" data-keep="${it.id}" ${state.keep.has(it.id) ? 'checked' : ''} class="accent-brand-check w-5 h-5 flex-shrink-0">
                        <span class="tabular-nums text-text-2 w-11 flex-shrink-0">${shortHM(it.start_time) || '--:--'}</span>
                        <span class="truncate ${state.keep.has(it.id) ? 'text-text' : 'text-text-3 line-through'}">${it.title}</span>
                      </label>`)}` : '')}
                  <p class="text-label2 text-negative-text pt-2 break-keep">${removeN}개를 지우고 새로 짜요. 적용 뒤에도 되돌릴 수 있어요.</p>
                </div>` : ''}
            </div>` : ''}
          ${candidateHtml()}
          <div>
            <p class="label">하루 밀도</p>
            ${segBox(Object.entries(DENSITY).map(([k, v]) => seg('density', k, `${v.label} ${v.min}~${v.max}곳`, state.density)))}
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div class="min-w-0"><p class="label">하루 시작</p><input type="time" id="ap-start" class="input" value="${state.start}"></div>
            <div class="min-w-0"><p class="label">하루 끝</p><input type="time" id="ap-end" class="input" value="${state.end}"></div>
          </div>
          <div>
            <p class="label">찜 반영 <span class="text-text-3 font-normal">· 찜한 곳 ${likes.size}곳</span></p>
            ${segBox([seg('like', 'must', '꼭 넣기', state.likeMode), seg('like', 'prefer', '우선', state.likeMode), seg('like', 'off', '반영 안 함', state.likeMode)])}
            ${state.likeMode === 'must' && tooManyLiked(likes.size, chosen.length, state.density) ? html`
              <p class="mt-1.5 flex gap-1.5 text-label2 text-caution-text break-keep">${ic('warn', 16, 'mt-0.5')}<span>찜한 곳(${likes.size})이 ${chosen.length}일 × 하루 최대 ${DENSITY[state.density].max}곳보다 많아요. 다 못 넣을 수 있어요. 날짜를 늘리거나 밀도를 올려 보세요.</span></p>` : ''}
          </div>
          <label class="flex items-center gap-2 min-h-11 text-text"><input type="checkbox" id="ap-skip-visited" ${state.skipVisited ? 'checked' : ''} class="accent-brand-check w-5 h-5 flex-shrink-0"><span>다녀온 곳은 빼기 <span class="text-text-3">(찜한 곳은 남김)</span></span></label>
          <div>
            <p class="label">요청 <span class="text-text-3 font-normal">(선택)</span></p>
            <textarea id="ap-text" class="input" rows="2" maxlength="${MAX_TEXT}" placeholder="예: 화요일은 USJ, 마지막 날은 공항 가기 전 쇼핑">${state.text}</textarea>
            <p class="text-right text-caption2 text-text-3"><span id="ap-count">${state.text.length}</span>/${MAX_TEXT}</p>
          </div>
          <p class="text-caption1 text-text-3 break-keep">이 여행의 장소 ${placeN}곳 안에서만 골라요. 새 장소가 필요하면 먼저 AI 추천으로 장소를 추가하세요.</p>
          <div id="ap-progress" class="hidden text-label2 text-text-2"></div>
          <button data-action="run" class="btn btn-l btn-brand" ${!chosen.length || !placeN || !canRun() || state.busy ? 'disabled' : ''}>
            ${ic('wand', 20)}${chosen.length ? `${chosen.length}일 일정 짜기` : '날짜를 골라 주세요'}${access.admin ? '' : ' · 1회 사용'}</button>
          ${!access.admin && !canRun() ? html`<p class="text-label2 text-caution-text text-center">${tripLeft() <= 0 ? '이 여행의 AI 일정 짜기 횟수를 모두 썼어요.' : '오늘 AI 사용 한도를 모두 썼어요.'}</p>` : ''}
        </div>`;
    }

    // 후보 장소: 종류별로 묶은 카테고리 칩 (여러 개), [전체]
    function candidateHtml() {
      const places = store.list('places');
      const { groups } = groupCategories(store.categories(), places);
      const allIds = groups.flatMap((g) => g.cats.map((c) => c.id));
      const all = allIds.every((id) => state.cats.has(id));
      const n = places.filter((p) => !p.is_anchor && state.cats.has(p.category_id) && (!state.skipVisited || !p.visited_at || likes.has(p.id))).length;
      return html`
        <div>
          <div class="flex items-center justify-between">
            <p class="label">후보 장소 <span class="text-text-3 font-normal">· ${n}곳</span></p>
            <button data-action="cat-all" class="touch-area text-label2 font-semibold text-brand-text">${all ? '모두 끄기' : '전체'}</button>
          </div>
          <div class="space-y-3 pt-1">
            ${groups.map((g) => html`
              <div class="flex gap-2">
                <span class="text-caption1 text-text-3 w-8 pt-1.5 flex-shrink-0">${g.label}</span>
                <div class="flex flex-wrap gap-x-1.5 gap-y-3 min-w-0">${g.cats.map((c) => html`<button data-action="cat" data-id="${c.id}" aria-pressed="${state.cats.has(c.id)}" class="touch-area ${state.cats.has(c.id) ? 'chip-active' : 'chip'}">${c.name} <span class="font-normal">${c.count}</span></button>`)}</div>
              </div>`)}
          </div>
          ${state.likeMode === 'must' ? html`<p class="text-caption1 text-text-3 mt-2 break-keep">찜 꼭 넣기: 고른 카테고리 밖이라도 찜한 곳은 후보에 넣어요.</p>` : ''}
        </div>`;
    }

    // ---------- 미리보기 지도: 그날 순서대로 번호 (기존 회색 · AI 순서 색), 지울 일정은 안 보임 ----------
    let previewMap = null;
    async function drawPreviewMap(day) {
      previewMap?.remove(); previewMap = null;
      const box = $('#ap-map', el);
      if (!box) return;
      const { loadMapLib } = await import('./tabs/places.js');
      let lib;
      try { lib = await loadMapLib(); } catch { box.textContent = '지도를 불러오지 못했어요.'; return; }
      if (!el.isConnected || !$('#ap-map', el)) return;
      const live = (id) => { const p = store.get('places', id); return !!p && !p.deleted_at; };
      const st = dayStays(store.list('itinerary_days'), day.date, live, { lastDate: tripLastDate(store) });
      const pts = [];
      day.rows.forEach((r) => {
        const pid = r.kind === 'fixed' ? store.get('itinerary_items', r.itemId)?.place_id : r.placeId;
        const p = pid && store.get('places', pid);
        if (p?.lat != null && p.id !== st.start && p.id !== st.end) pts.push({ p, ai: r.kind === 'new' });   // 숙소는 번호 없이 사각형으로만
      });
      box.textContent = '';
      if (!pts.length) { box.textContent = '위치가 있는 장소가 없어요.'; return; }
      // 일정 탭 동선 지도와 같은 규칙: 순서 색 선 + 방향 화살표, 기존 일정은 회색 핀 · AI 일정은 순서 색 핀,
      // 그날 숙소는 주황 사각형 + 이름, 줌 단계에 따라 핀 크기
      const hotels = [...new Set([st.start, st.end].filter(Boolean))].map((id) => store.get('places', id)).filter((h) => h?.lat != null);
      previewMap = lib.createMap(box, { zoom: 14 });
      const layer = lib.L.layerGroup().addTo(previewMap);
      const ll = (p) => [p.lat, p.lng];
      const draw = () => {
        layer.clearLayers();
        const z = previewMap.getZoom();
        const n = pts.length;
        for (let k = 1; k < n; k++) {
          const a = ll(pts[k - 1].p); const b = ll(pts[k].p); const c = segColor(k - 1, n - 1);
          lib.L.polyline([a, b], { color: c, weight: 4, opacity: 0.9, interactive: false }).addTo(layer);
          lib.L.marker([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], { icon: lib.arrowIcon(previewMap, a, b, c), interactive: false, keyboard: false }).addTo(layer);
        }
        pts.forEach((x, k) => {
          const size = lib.routePinSize(z);
          lib.L.marker(ll(x.p), { icon: lib.pinIcon({ color: x.ai ? segColor(k, n) : '#64748b', size, label: k + 1 }), zIndexOffset: 100 + k })
            .bindTooltip(lib.esc(x.p.name), { direction: 'top', offset: [0, -size / 2] }).addTo(layer);
        });
        hotels.forEach((h) => {
          const size = lib.routePinSize(z, { hotel: true });
          lib.L.marker(ll(h), { icon: lib.pinIcon({ color: HOTEL_COLOR, icon: 'fa-hotel', size, shape: 'square' }), zIndexOffset: 50 })
            .bindTooltip(lib.esc(h.name), { direction: 'top', offset: [0, -size / 2] }).addTo(layer);
        });
      };
      const all = [...pts.map((x) => ll(x.p)), ...hotels.map(ll)];
      if (all.length > 1) previewMap.fitBounds(lib.L.latLngBounds(all), { padding: [28, 28], maxZoom: 16 });
      else previewMap.setView(all[0], 16);
      draw();
      let band = lib.routeZoomBand(previewMap.getZoom());
      previewMap.on('zoomend', () => { const b = lib.routeZoomBand(previewMap.getZoom()); if (b !== band) { band = b; draw(); } });
      setTimeout(() => previewMap?.invalidateSize(), 50);
    }

    // ---------- 2) 미리보기 ----------
    function previewHtml(lp) {
      const { plan, applied } = lp;
      const placeName = (id) => store.get('places', id)?.name || '';
      const todo = plan.days.filter((d) => !applied.has(d.date) && (dayCounts(d).add || dayCounts(d).remove));
      const sum = todo.reduce((a, d) => { const c = dayCounts(d); return { add: a.add + c.add, remove: a.remove + c.remove }; }, { add: 0, remove: 0 });
      const countText = (c) => [c.remove ? `${c.remove}개 지우고` : '', `${c.add}개 추가`].filter(Boolean).join(' ');
      const when = (t, cls = 'text-text-2') => html`<span class="tabular-nums w-11 flex-shrink-0 ${cls}">${t || '--:--'}</span>`;
      const note = (text, cls) => html`<p class="flex gap-2 text-label2 break-keep ${cls}"><span class="w-11 flex-shrink-0"></span><span class="flex gap-1 min-w-0">${text}</span></p>`;
      return html`
        <div class="space-y-3">
          ${plan.comment ? html`<p class="flex gap-2 text-label1 text-text-2 p-3 rounded-12 bg-fill break-keep">${ic('route', 16, 'mt-0.5')}<span>${plan.comment}</span></p>` : ''}
          ${plan.missingLiked.length ? html`<p class="flex gap-2 text-label2 text-caution-text p-3 rounded-12 bg-caution-soft break-keep">
            ${ic('heart', 16, 'mt-0.5')}<span>찜한 곳 중 빠진 곳: ${plan.missingLiked.map(placeName).join(', ')}</span></p>` : ''}
          ${plan.days.map((d) => {
            const c = dayCounts(d);
            const done = applied.has(d.date);
            return html`
            <section class="rounded-16 border border-line-3 p-3 ${done ? 'opacity-60' : ''}">
              <div class="flex items-center gap-2 mb-2">
                <h4 class="text-body2 font-semibold text-text">${dotDate(d.date)}</h4>
                ${done ? html`<span class="flex items-center gap-1 text-label2 text-positive-text">${ic('check', 16)}적용함</span>`
                  : c.add || c.remove ? '' : html`<span class="text-label2 text-text-3">바뀌는 것 없음</span>`}
                <button data-action="day-map" data-d="${d.date}" aria-pressed="${state.mapDay === d.date}" class="ml-auto btn btn-s ${state.mapDay === d.date ? 'bg-brand-soft text-brand-text' : 'btn-fill'}">${ic('map', 16)}지도</button>
              </div>
              ${state.mapDay === d.date ? html`<div id="ap-map" class="h-48 rounded-12 overflow-hidden mb-2 z-10 relative flex items-center justify-center text-label2 text-text-3">지도 불러오는 중…</div>` : ''}
              <div class="space-y-1">
                ${d.rows.map((r) => r.kind === 'fixed' ? (() => { const it = store.get('itinerary_items', r.itemId); return it ? html`
                  <div class="flex items-center gap-2 text-label1 text-text-2 px-2 py-1">
                    ${when(shortHM(it.start_time), 'text-text-3')}
                    <span class="truncate">${it.title}</span><span class="ml-auto text-caption2 text-text-3 flex-shrink-0">기존</span></div>` : ''; })() : html`
                  <div class="px-2 py-2 rounded-8 bg-fill">
                    <div class="flex items-center gap-2 text-label1">
                      ${when(r.time)}
                      ${faIc(r.icon, 16, 'text-text-2')}
                      <span class="font-semibold text-text truncate">${r.title}</span>
                      <span class="ml-auto text-caption2 font-semibold px-1.5 rounded-4 bg-ai-soft text-ai-text flex-shrink-0">AI</span>
                    </div>
                    ${r.placeId && r.title !== placeName(r.placeId) ? note(html`<span class="truncate">${placeName(r.placeId)}</span>`, 'text-text-3') : ''}
                    ${r.note ? note(r.note, 'text-text-2') : ''}
                    ${r.issue ? note(html`${ic('warn', 16)}<span>${r.issue}</span>`, 'text-negative-text') : ''}
                    ${r.order ? note(html`${ic('clock', 16)}<span>${r.order}</span>`, 'text-caution-text') : ''}
                  </div>`)}
                ${d.removed.map((id) => { const it = store.get('itinerary_items', id); return it ? html`
                  <div class="flex items-center gap-2 text-label1 text-negative-text px-2 py-1">
                    <span class="tabular-nums w-11 flex-shrink-0 line-through">${shortHM(it.start_time) || '--:--'}</span>
                    <span class="truncate line-through">${it.title}</span><span class="ml-auto text-caption2 flex-shrink-0">지움</span></div>` : ''; })}
                ${d.warnings.map((w) => html`<p class="text-label2 text-caution-text px-2 break-keep">${w}</p>`)}
              </div>
              ${!done && (c.add || c.remove) ? html`<button data-action="apply-day" data-d="${d.date}" class="btn btn-m btn-line w-full mt-3">이 날만 적용 · ${countText(c)}</button>` : ''}
            </section>`;
          })}
          ${todo.length ? html`<button data-action="apply-all" class="btn btn-l btn-brand">전체 적용 · ${countText(sum)}</button>` : html`<p class="text-center text-label1 text-positive-text">모두 적용했어요.</p>`}
          <div class="grid grid-cols-2 gap-2">
            <button data-action="back" class="btn btn-l btn-fill">${ic('filter', 16)}조건 바꿔 다시</button>
            <button data-action="discard" class="btn btn-l btn-fill">미리보기 버리기</button>
          </div>
          <p class="text-caption1 text-text-3 text-center">${lp.meta || ''}</p>
        </div>`;
    }

    // ---------- 실행 ----------
    async function run() {
      if (state.busy || !canRun()) return;
      const chosen = dates.filter((d) => state.dates.has(d));
      if (!chosen.length) return;
      state.text = ($('#ap-text', el)?.value || '').trim().slice(0, MAX_TEXT);
      const { body, ctx } = buildPlanRequest({
        trip: store.trip, places: store.list('places'), items: store.list('itinerary_items'),
        dayHeaders: store.list('itinerary_days'), categoryOf: (id) => store.category(id),
        dates: chosen, mode: state.mode, keepIds: state.keep || new Set(),
        density: state.density, likeMode: state.likeMode, likes, text: state.text,
        start: state.start, end: state.end, skipVisited: state.skipVisited, cats: state.cats, tripLast: tripLastDate(store),
        transports: store.list('trip_transports'),
      });
      if (!body.places.some((p) => !p.anchor)) { toast('후보 장소가 없어요. 후보 카테고리를 골라 주세요.', 'error'); return; }
      state.busy = true;
      render();
      const prog = $('#ap-progress', el);
      prog.classList.remove('hidden');
      const ticker = progressTicker((text, done) => {
        setHTML(prog, html`<span class="flex items-start gap-1.5">${ic('refresh', 16, 'animate-spin mt-0.5')}<span>${text}${done.length ? html` <span class="text-text-3">(${done.join(' · ')})</span>` : ''}</span></span>`);
      });
      try {
        const r = await streamFunction('plan-itinerary', { tripId: store.tripId, request: body }, ticker.onEvent);
        if (!access.admin) { access.used_today = (access.used_today || 0) + 1; access.trip_used = (access.trip_used || 0) + 1; }
        const plan = validatePlan(r, ctx, {
          getPlace: (id) => store.get('places', id), getItem: (id) => store.get('itinerary_items', id), categoryOf: (id) => store.category(id),
        });
        if (!plan.added) { toast('AI가 넣을 만한 일정을 찾지 못했어요. 조건을 바꿔 보세요.', 'error'); return; }
        const sec = r.timings?.total ? `${(r.timings.total / 1000).toFixed(1)}초` : '';
        lastPlan.set(store.tripId, {
          plan, applied: new Set(), batch: crypto.randomUUID(),
          meta: [sec, r.usage?.total ? `토큰 ${Math.round(r.usage.total / 100) / 10}k` : ''].filter(Boolean).join(' · '),
        });
        state.view = 'preview';
      } catch (e) {
        toast(e.message, 'error');
        if (['AI_NOT_ALLOWED', 'GOOGLE_REQUIRED', 'AI_PLAN_LIMIT', 'AI_LIMIT'].includes(e.code)) {
          try { access = await rpc('ai_plan_status', { p_trip: store.tripId }); } catch { /* 그대로 */ }
        }
      } finally {
        ticker.stop();
        state.busy = false;
        render();
      }
    }

    // ---------- 적용 ----------
    function apply(datesToApply) {
      const lp = lastPlan.get(store.tripId);
      if (!lp) return;
      const ds = datesToApply.filter((d) => !lp.applied.has(d));
      if (!ds.length) return;
      const rec = applyPlan(store, lp.plan, ds, lp.batch);
      ds.forEach((d) => lp.applied.add(d));
      // 같은 실행에서 날짜를 나눠 적용하면 되돌리기 기록을 합침
      const prev = loadUndo(store.tripId);
      const merged = prev?.batch === lp.batch
        ? { ...prev, inserted: [...prev.inserted, ...rec.inserted], removed: [...prev.removed, ...rec.removed], dates: [...prev.dates, ...rec.dates] }
        : rec;
      saveUndo(merged);
      toast(`일정을 적용했어요. ${rec.inserted.length}개 추가${rec.removed.length ? `, ${rec.removed.length}개 지움` : ''} · 일정 탭에서 되돌릴 수 있어요.`);
      onApplied(ds[0]);
      if (lp.plan.days.every((d) => lp.applied.has(d.date) || !(dayCounts(d).add || dayCounts(d).remove))) {
        lastPlan.delete(store.tripId);
        closeSheet();
        return;
      }
      render();
    }

    const off = delegate(el, {
      date: (b) => { const d = b.dataset.d; if (state.dates.has(d)) state.dates.delete(d); else state.dates.add(d); state.keep = null; render(); },
      mode: (b) => { state.mode = b.dataset.v; render(); },
      density: (b) => { state.density = b.dataset.v; render(); },
      cat: (b) => { state.text = $('#ap-text', el)?.value ?? state.text; const id = b.dataset.id; if (state.cats.has(id)) state.cats.delete(id); else state.cats.add(id); render(); },
      'cat-all': () => {
        const ids = groupCategories(store.categories(), store.list('places')).groups.flatMap((g) => g.cats.map((c) => c.id));
        const all = ids.every((id) => state.cats.has(id));
        state.cats = all ? new Set() : new Set(ids);
        render();
      },
      'day-map': (b) => { state.mapDay = state.mapDay === b.dataset.d ? null : b.dataset.d; render(); },
      like: (b) => { state.likeMode = b.dataset.v; render(); },
      run: () => run(),
      'apply-day': (b) => apply([b.dataset.d]),
      'apply-all': () => apply(lastPlan.get(store.tripId)?.plan.days.map((d) => d.date) || []),
      back: () => { state.view = 'form'; render(); },
      discard: async () => {
        const lp = lastPlan.get(store.tripId);
        if (lp && !lp.applied.size && !await ask({ title: '이 미리보기를 버릴까요?', desc: '다시 보려면 1회를 더 써야 해요.', ok: '버리기', danger: true })) return;
        lastPlan.delete(store.tripId);
        state.view = 'form';
        render();
      },
      request: async () => {
        try {
          await rpc('request_ai_access', { p_message: null });
          access = await rpc('ai_plan_status', { p_trip: store.tripId });
          render();
          toast('사용을 요청했어요. 관리자가 승인하면 쓸 수 있어요.');
        } catch (e) { toast(errorText(e), 'error'); }
      },
      google: () => startGoogleLogin({ hasLocalTrips: true }),
    });
    // 입력 중에는 다시 그리지 않음 (글자 수만)
    const onInput = (e) => {
      if (e.target.id === 'ap-text') { state.text = e.target.value; const c = $('#ap-count', el); if (c) c.textContent = String(e.target.value.length); }
    };
    const onChange = (e) => {
      if (e.target.id === 'ap-start') { state.start = e.target.value || '09:00'; return; }
      if (e.target.id === 'ap-end') { state.end = e.target.value || '21:00'; return; }
      if (e.target.id === 'ap-skip-visited') { state.skipVisited = e.target.checked; state.text = $('#ap-text', el)?.value ?? state.text; render(); return; }
      const id = e.target.dataset?.keep;
      if (!id) return;
      if (e.target.checked) state.keep.add(id); else state.keep.delete(id);
      state.text = $('#ap-text', el)?.value ?? state.text;
      render();
    };
    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);
    render();
    return () => { off(); previewMap?.remove(); el.removeEventListener('input', onInput); el.removeEventListener('change', onChange); };
  });
}
