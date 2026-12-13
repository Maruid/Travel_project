import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { openSheet, toast, emptyCard } from '../components/ui.js';
import { rpc, errorText } from '../lib/supabase.js';
import { streamFunction, progressTicker } from '../lib/ai-stream.js';
import { duplicateChecker } from '../lib/place-copy.js';
import { priceRange, priceInHome, dotDate } from '../lib/format.js';
import { ic } from '../lib/icon-html.js';
import { startGoogleLogin } from '../components/account.js';
import { fetchPlaceDetails, googleColumns } from '../lib/google-place.js';
import { fitMapsUrl } from '../lib/patch.js';
import { namesMatch, normPlaceName } from '../lib/name-match.js';
import { isCurrencyCode } from '../lib/currency.js';

// =====================================================================
// AI 장소 추천 (Edge Function recommend-places)
//  - 관리자: 무제한 / 그 외: 관리자가 허용한 Google 사용자만 (사람별 하루 한도)
//  - 권한이 없으면 [사용 요청] (Google 로그인 필요)
//  - 같은 여행·키워드·범위·개수는 24시간 저장된 결과 재사용, 여행 멤버끼리 "최근 추천" 공유
//  - [추가] (하나 또는 여러 곳 선택) → 편집기 없이 구글 지도에서 확인해서 바로 저장
//      이름이 일치하면 저장 / 다른 가게로 보이면 확인 / 못 찾으면 위치 없이 추가 또는 직접 편집
//  - 카테고리는 AI가 이 여행의 카테고리 목록에서 고름 (없으면 종류 기준 기본 카테고리)
// =====================================================================

const KEYWORD_MAX = 100;
const EXAMPLES = ['현지인 맛집', '꼭 가볼 명소', '야경 명소', '비 오는 날 갈 만한 곳', '기념품 쇼핑', '혼밥하기 좋은 곳'];

let accessCache = null;              // { admin, google, allowed, expires_at, daily_limit, used_today, requested }
const lastResult = new Map();        // tripId → 마지막으로 본 결과 (편집기에 다녀와도 유지)
const addedMap = new Map();          // tripId → Map(이름 키 → place id): 이번 접속 중 추천에서 추가한 곳
const itemKey = (it) => normPlaceName(it.local_name || it.name);

async function getAccess(force = false) {
  if (!accessCache || force) accessCache = await rpc('my_ai_access');
  return accessCache;
}

const fmtDate = (s) => (s ? dotDate(String(s).slice(0, 10)) : '');
const ago = (s) => {
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 1440) return `${Math.round(m / 60)}시간 전`;
  return `${Math.round(m / 1440)}일 전`;
};
const mapsSearch = (it, destination) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
  [it.local_name || it.name, it.zone, destination].filter(Boolean).join(' '))}`;

function anchorZone(store, anchor) {
  if (anchor?.lat == null) return '';
  const p = store.list('places').find((x) => x.name === anchor.name && x.lat === anchor.lat && x.lng === anchor.lng);
  return (p?.zone || '').slice(0, 40);
}

export async function openRecommend(store, { anchor = null } = {}) {
  if (!navigator.onLine) { toast('온라인 상태에서만 쓸 수 있어요.', 'error'); return; }
  let access;
  try { access = await getAccess(); } catch (e) { toast(errorText(e), 'error'); return; }

  const state = {
    keyword: '',
    scope: anchor ? 'anchor' : 'all',
    // 검색 지역: 가게 · 호텔 이름보다 동네 이름(난바)으로 찾아야 잘 나옴. 기준점의 지역으로 미리 채우고 고칠 수 있음
    area: anchorZone(store, anchor),
    count: 10,   // 5곳과 토큰 차이가 크지 않아 10곳으로 고정 (2026-11-15)
    busy: false,
    result: lastResult.get(store.tripId) || null,
    recent: null,
    selected: new Set(),   // 고른 카드 번호
    adding: null,          // 여러 곳 추가 중 진행 문구
  };

  openSheet(html`
    <div class="flex items-center justify-between mb-3 gap-2">
      <h3 class="text-headline font-semibold text-text flex items-center gap-1.5 flex-shrink-0">${ic('wand', 20, 'text-ai-text')}AI 장소 추천</h3>
      <span id="rc-quota" class="text-caption1 text-text-2 text-right"></span>
    </div>
    <div id="rc-body"></div>
  `, (el) => {
    function quotaText() {
      if (access.admin) return '관리자 · 무제한';
      if (!access.allowed) return '';
      const left = Math.max(0, (access.daily_limit ?? 0) - (access.used_today ?? 0));
      return `오늘 남은 횟수 ${left}/${access.daily_limit}${access.expires_at ? ` · ${fmtDate(access.expires_at)}까지` : ''}`;
    }

    function render() {
      $('#rc-quota', el).textContent = quotaText();
      setHTML($('#rc-body', el), html`
        ${access.allowed ? formHtml() : lockedHtml()}
        <div id="rc-progress" class="hidden mt-3 text-label2 text-text-2"></div>
        <div id="rc-result" class="mt-3">${state.result ? resultHtml(state.result) : ''}</div>
        <div id="rc-recent" class="mt-4">${recentHtml()}</div>`);
    }

    function lockedHtml() {
      return html`
        <div class="rounded-16 border border-line-3 p-4 text-label1 text-text-2 space-y-3 break-keep">
          <p>AI 추천은 관리자가 허용한 사람만 쓸 수 있어요.${!access.google ? html` <b>Google 로그인</b> 후 사용을 요청할 수 있어요.` : ''}</p>
          ${!access.google ? html`<button data-action="google" class="btn btn-l btn-fill">${ic('google', 16)}Google 로그인</button>`
            : access.requested ? html`<p class="flex gap-1.5 text-caution-text">${ic('clock', 16, 'mt-0.5')}<span>사용을 요청했어요. 관리자가 승인하면 바로 쓸 수 있어요.</span></p>`
            : html`<button data-action="request" class="btn btn-l btn-brand">사용 요청하기</button>`}
        </div>`;
    }

    function formHtml() {
      const radio = (v, label) => html`<label class="flex items-center gap-1.5 min-h-11 min-w-0"><input type="radio" name="rc-scope" value="${v}" ${state.scope === v ? 'checked' : ''} class="accent-brand-check w-5 h-5 flex-shrink-0"><span class="break-keep">${label}</span></label>`;
      return html`
        <div class="space-y-2">
          <div class="flex gap-2">
            <input id="rc-keyword" class="input min-w-0" maxlength="${KEYWORD_MAX}" placeholder="예: 현지인 야키니쿠 · 사진 찍기 좋은 명소" value="${state.keyword}">
            <button data-action="run" class="btn btn-brand !h-auto" ${state.busy ? 'disabled' : ''}>추천</button>
          </div>
          <div class="flex gap-1.5 overflow-x-auto no-scrollbar py-1.5">
            ${EXAMPLES.map((x) => html`<button data-action="example" data-text="${x}" class="btn btn-s btn-line !rounded-full">${x}</button>`)}
          </div>
          <div class="flex flex-wrap items-center gap-x-4 text-label1 text-text">
            ${anchor ? radio('anchor', `${anchor.name || '기준점'} 근처`) : ''}
            ${radio('all', `${store.trip.destination || '여행지'} 전체`)}
            <span class="flex-1"></span>
            <span class="text-caption1 text-text-3 whitespace-nowrap">10곳 추천</span>
          </div>
          ${anchor ? html`<label id="rc-area-box" class="${state.scope === 'anchor' ? 'flex' : 'hidden'} items-center gap-2 text-label1 text-text-2">
            <span class="flex-shrink-0">검색 지역</span>
            <input id="rc-area" class="input min-w-0" maxlength="40" placeholder="동네 · 역 이름 (예: 난바)" value="${state.area}"></label>` : ''}
        </div>`;
    }

    // 카드 상태(it._st): checking | added | dup | mismatch | notfound | skipped | error
    function isDupItem(it) {
      if (addedFor().has(itemKey(it))) return true;
      const isDup = duplicateChecker(store.list('places'));
      return isDup({ name: it.name }) || (it.local_name && isDup({ name: it.local_name }));
    }
    function addedFor() {
      if (!addedMap.has(store.tripId)) addedMap.set(store.tripId, new Map());
      return addedMap.get(store.tripId);
    }
    const selectable = (it) => !it._st && !isDupItem(it);

    function itemActions(it, i) {
      const st = it._st;
      const edit = html`<button data-action="edit" data-i="${i}" aria-label="직접 편집해서 추가" title="직접 편집해서 추가" class="btn btn-fill !w-11 !px-0 !h-11">${ic('edit', 20)}</button>`;
      const maps = html`<a href="${mapsSearch(it, store.trip.destination)}" target="_blank" rel="noopener" aria-label="구글 지도에서 보기" class="btn btn-fill !w-11 !px-0 !h-11">${ic('map', 20)}</a>`;
      const sub = (action, label, cls = 'btn-fill') => html`<button data-action="${action}" data-i="${i}" class="btn btn-s ${cls}">${label}</button>`;
      if (st?.state === 'checking') return html`<p class="flex items-center gap-1.5 text-label2 text-text-2 mt-2">${ic('refresh', 16, 'animate-spin')}구글 지도에서 확인 중…</p>`;
      if (st?.state === 'added') return html`<p class="flex items-center gap-1.5 text-label2 text-positive-text mt-2">${ic('circleCheck', 16)}추가됨${st.name && normPlaceName(st.name) !== normPlaceName(it.name) ? ` · ${st.name}` : ''}${st.noLocation ? ' · 위치 없음' : ''}</p>`;
      if (st?.state === 'skipped') return html`<p class="text-label2 text-text-3 mt-2">건너뜀 · <button data-action="add" data-i="${i}" class="touch-area underline">다시 확인</button></p>`;
      if (st?.state === 'mismatch') {
        const g = st.g;
        return html`
          <div class="mt-2 p-3 rounded-12 bg-caution-soft text-label2 text-text space-y-3 break-keep">
            <p class="flex gap-1.5">${ic('warn', 16, 'mt-0.5 text-caution-text')}<span><b>다른 곳일 수 있어요.</b> 구글에서 찾은 곳: <b>${g.name}</b>${g.zone ? ` · ${g.zone}` : ''}</span></p>
            <div class="flex flex-wrap gap-x-2 gap-y-3">
              ${sub('add-as', '이걸로 추가', 'btn-brand')}${sub('skip', '건너뛰기')}${sub('edit', '직접 편집')}
              ${g.mapsUrl ? html`<a href="${g.mapsUrl}" target="_blank" rel="noopener" class="btn btn-s btn-fill">구글에서 보기</a>` : ''}
            </div>
          </div>`;
      }
      if (st?.state === 'notfound' || st?.state === 'error') {
        return html`
          <div class="mt-2 p-3 rounded-12 bg-fill text-label2 text-text-2 space-y-3 break-keep">
            <p>${st.state === 'notfound' ? '구글 지도에서 찾지 못했어요.' : st.msg}</p>
            <div class="flex flex-wrap gap-x-2 gap-y-3">
              ${st.state === 'error' ? sub('add', '다시 시도', 'btn-line') : ''}${sub('add-noloc', '위치 없이 추가', 'btn-line')}${sub('edit', '직접 편집', 'btn-line')}
            </div>
          </div>`;
      }
      if (isDupItem(it)) return html`<div class="flex items-center gap-2 mt-2"><span class="flex-1 text-label2 text-text-3">이미 있음</span>${maps}</div>`;
      return html`
        <div class="flex gap-2 mt-2">
          <button data-action="add" data-i="${i}" class="btn btn-brand flex-1 !h-11">${ic('plus', 16)}추가</button>
          ${edit}${maps}
        </div>`;
    }

    function resultHtml(r) {
      const cands = (r.items || []).map((it, i) => ({ it, i })).filter(({ it }) => selectable(it));
      const nSel = cands.filter(({ i }) => state.selected.has(i)).length;
      return html`
        <div class="flex items-center justify-between gap-2 mb-2">
          <p class="text-label1 text-text-2 min-w-0"><b class="font-semibold text-text">"${r.keyword}"</b> · ${r.scope === 'anchor' && (r.area || r.anchor) ? `${r.area || r.anchor} 근처` : '여행지 전체'}</p>
          ${r.cached ? html`<span class="text-caption1 text-text-3 whitespace-nowrap">저장된 결과 · ${ago(r.created_at)}</span>` : ''}
        </div>
        ${cands.length > 1 ? html`
          <div class="flex items-center justify-between mb-3">
            <button data-action="sel-all" class="touch-area text-label1 font-semibold text-brand-text">${nSel === cands.length ? '선택 해제' : '전체 선택'}</button>
            <button data-action="add-selected" class="btn btn-s ${nSel ? 'btn-brand' : 'btn-fill'}" ${nSel && !state.adding ? '' : 'disabled'}>
              ${state.adding ? state.adding : `선택한 ${nSel}곳 추가`}</button>
          </div>` : ''}
        ${r.items?.length ? html`<div class="space-y-2">${r.items.map((it, i) => {
          const priced = { price_min: it.price_min, price_max: it.price_max, price_currency: it.currency };
          const price = priceRange(priced);
          const home = priceInHome(priced, store.budget);
          const cat = it.category_id ? store.category(it.category_id) : null;
          return html`
            <div class="rounded-16 border border-line-3 p-3">
              <div class="flex items-start gap-1">
                ${selectable(it) ? html`<label class="w-11 h-11 -ml-3 -mt-2.5 flex items-center justify-center flex-shrink-0"><input type="checkbox" data-sel="${i}" aria-label="${it.name} 선택" class="accent-brand-check w-5 h-5 flex-shrink-0" ${state.selected.has(i) ? 'checked' : ''}></label>` : ''}
                <div class="min-w-0 flex-1">
                  <p class="text-body2 font-semibold text-text truncate">${it.name}${it.local_name && it.local_name !== it.name ? html` <span class="text-label2 font-normal text-text-3">${it.local_name}</span>` : ''}</p>
                  <p class="text-label2 text-text-2 break-keep">${[cat ? cat.name : it.kind_text, it.zone].filter(Boolean).join(' · ')}${price ? html` · <span class="font-semibold text-text tabular-nums">${price}</span>` : ''}${home ? ` (${home})` : ''}</p>
                </div>
                ${it.warn ? html`<span class="flex-shrink-0 inline-flex items-center gap-1 h-5 px-2 rounded-full bg-negative-soft text-negative-text text-caption1 font-semibold">${ic('warn', 16)}${it.warn}</span>` : ''}
              </div>
              ${it.reason ? html`<p class="text-label1 text-text-2 mt-1 break-keep">${it.reason}</p>` : ''}
              ${itemActions(it, i)}
            </div>`;
        })}</div>` : emptyCard(r.no_search ? 'AI가 검색을 하지 못했어요. 검색 지역을 동네 · 역 이름(예: 난바)으로 바꿔 다시 시도해 주세요.' : '조건에 맞는 장소를 찾지 못했어요. 키워드를 바꿔 보세요.')}
        <div class="mt-3 p-3 rounded-12 bg-fill text-label2 space-y-1.5" id="rc-evidence"></div>
        ${r.cached && access.allowed ? html`<button data-action="rerun" class="btn btn-l btn-line mt-3">${ic('refresh', 16)}새로 추천받기 (횟수 사용)</button>` : ''}
        <p class="text-caption1 text-text-3 mt-2 break-keep">[추가]를 누르면 구글 지도에서 실제 장소를 확인해 바로 저장해요. 이름이 다르면 알려드려요.</p>`;
    }

    // 결과 부분만 다시 그림 (입력 중인 키워드는 건드리지 않음)
    function renderResult() {
      const box = $('#rc-result', el);
      if (!box || !state.result) return;
      setHTML(box, resultHtml(state.result));
      renderEvidence();
    }

    // ---- 추가: 구글 확인 → 이름 일치하면 저장 ----
    function buildRow(it, g) {
      const closed = g && (g.businessStatus === 'CLOSED_PERMANENTLY' || g.businessStatus === 'CLOSED_TEMPORARILY');
      const hasGPrice = g && (g.priceMin != null || g.priceMax != null);
      const pmin = hasGPrice ? g.priceMin : it.price_min;
      const pmax = hasGPrice ? g.priceMax : it.price_max;
      let cur = hasGPrice ? g.priceCurrency : it.currency;
      if (!isCurrencyCode(cur)) cur = isCurrencyCode(store.budget?.local_currency) ? store.budget.local_currency : null;
      const catId = (it.category_id && store.category(it.category_id) ? it.category_id : null)
        || store.globalCategories.find((c) => c.kind === (g?.kind || it.kind))?.id || null;
      return {
        name: g?.name || it.name,
        category_id: catId,
        zone: g?.zone || it.zone || null,
        description: it.reason || null,
        warn_badge: closed ? g.warnBadge : (it.warn || g?.warnBadge || null),
        price_min: pmin ?? null, price_max: pmax ?? null,
        price_currency: pmin != null || pmax != null ? cur : null,
        source: 'AI 추천',
        maps_url: fitMapsUrl(g?.mapsUrl),
        map_query: g ? null : [it.local_name || it.name, it.zone, store.trip.destination].filter(Boolean).join(' ').slice(0, 200),
        is_anchor: false,
        lat: g?.lat ?? null, lng: g?.lng ?? null,
        ...(g ? googleColumns(g) : {}),
      };
    }
    function save(it, g, extra = {}) {
      const id = store.insert('places', buildRow(it, g));
      addedFor().set(itemKey(it), id);
      it._st = { state: 'added', name: g?.name || it.name, ...extra };
      state.selected.delete(state.result.items.indexOf(it));
    }

    // 반환: 계속 진행해도 되는지 (구글 한도 등으로 멈춰야 하면 false)
    async function addItem(it, { force = null, noLocation = false } = {}) {
      if (noLocation) { save(it, null, { noLocation: true }); renderResult(); return true; }
      if (force) { save(it, force); renderResult(); return true; }
      it._st = { state: 'checking' };
      renderResult();
      let r;
      try {
        const bias = state.result.scope === 'anchor' && anchor?.lat != null ? { lat: anchor.lat, lng: anchor.lng } : {};
        r = await fetchPlaceDetails({
          tripId: store.tripId, name: it.local_name || it.name, zone: it.zone || null,
          destination: store.trip.destination || null, ...bias,
        });
      } catch (e) {
        it._st = e.code === 'NOT_FOUND' ? { state: 'notfound' } : { state: 'error', msg: e.message };
        renderResult();
        return !['PLACES_LIMIT', 'PLACES_RATE', 'OFFLINE', 'NO_API_KEY'].includes(e.code);
      }
      const g = r.place;
      // 구글 장소 ID 가 같은 곳이 이미 있으면 (이름이 달라도) 건너뜀
      if (g.placeId && store.list('places').some((p) => p.google_place_id === g.placeId)) {
        addedFor().set(itemKey(it), null);
        it._st = null;
      } else if (namesMatch([it.name, it.local_name], g.name)) {
        save(it, g);
      } else {
        it._st = { state: 'mismatch', g };
      }
      renderResult();
      return true;
    }

    async function addSelected() {
      const items = [...state.selected].sort((a, b) => a - b).map((i) => state.result.items[i]).filter((it) => it && selectable(it));
      if (!items.length || state.adding) return;
      let ok = 0;
      for (let k = 0; k < items.length; k++) {
        state.adding = `확인 중 ${k + 1}/${items.length}`;
        const go = await addItem(items[k]);
        if (items[k]._st?.state === 'added') ok++;
        if (!go) { toast(items[k]._st?.msg || '구글 조회를 멈췄어요.', 'error'); break; }
      }
      state.adding = null;
      state.selected.clear();
      renderResult();
      const warn = items.filter((it) => ['mismatch', 'notfound', 'error'].includes(it._st?.state)).length;
      toast(`${ok}곳을 추가했어요.${warn ? ` ${warn}곳은 확인이 필요해요.` : ''}`);
    }

    function recentHtml() {
      if (!state.recent) return '';
      const list = state.recent.filter((x) => x.key !== state.result?.key);
      if (!list.length) return '';
      return html`
        <p class="text-label1 font-semibold text-text-2 mb-1">최근 추천 (함께 보기)</p>
        <div class="divide-y divide-line-3">${list.map((x) => html`
          <button data-action="open-recent" data-key="${x.key}" class="w-full text-left py-2 min-h-11 flex items-center justify-between gap-2">
            <span class="min-w-0"><span class="block text-body2 text-text truncate">${x.keyword}</span>
              <span class="block text-caption1 text-text-3 truncate">${x.scope || ''} · ${x.count}곳 · ${x.created_by_name || '멤버'} · ${ago(x.created_at)}</span></span>
            ${ic('chevR', 16, 'text-text-3')}
          </button>`)}</div>`;
    }

    // 근거(검색한 말·참고 페이지·시간)는 장소 탭과 같은 표시를 씀
    async function renderEvidence() {
      const box = $('#rc-evidence', el);
      if (!box || !state.result) return;
      const { aiEvidence } = await import('./tabs/places.js');
      setHTML(box, aiEvidence(state.result));
      if (!box.textContent.trim()) box.classList.add('hidden');
    }

    function showResult(r) {
      state.result = r;
      state.selected = new Set();
      lastResult.set(store.tripId, r);
      render();
      renderEvidence();
    }

    async function run({ force = false } = {}) {
      if (state.busy) return;
      const input = $('#rc-keyword', el);
      const keyword = (input?.value || state.keyword).trim().slice(0, KEYWORD_MAX);
      if (!keyword) { toast('찾고 싶은 것을 입력해 주세요.', 'error'); return; }
      state.keyword = keyword;
      state.scope = el.querySelector('input[name="rc-scope"]:checked')?.value || state.scope;
      state.area = ($('#rc-area', el)?.value ?? state.area).trim();
      state.busy = true;
      const btn = el.querySelector('[data-action="run"]');
      if (btn) btn.disabled = true;
      const prog = $('#rc-progress', el);
      prog.classList.remove('hidden');
      const ticker = progressTicker((text, done) => {
        setHTML(prog, html`<span class="flex items-start gap-1.5">${ic('refresh', 16, 'animate-spin mt-0.5')}<span>${text}${done.length ? html` <span class="text-text-3">(${done.join(' · ')})</span>` : ''}</span></span>`);
      });
      try {
        const b = store.budget || {};
        const r = await streamFunction('recommend-places', {
          tripId: store.tripId,
          keyword,
          scope: state.scope,
          anchor: state.scope === 'anchor' && anchor ? { name: anchor.name || '기준점', lat: anchor.lat, lng: anchor.lng } : null,
          area: state.scope === 'anchor' ? state.area || null : null,
          count: state.count,
          destination: store.trip.destination || null,
          dates: store.trip.start_date ? `${store.trip.start_date}${store.trip.end_date ? ` ~ ${store.trip.end_date}` : ''}` : null,
          existing: store.list('places').map((p) => p.name).slice(0, 150),
          currency: b.local_currency || null,
          // AI가 이 중에서 카테고리를 고름 (커스텀 먼저)
          categories: store.categories().map((c) => ({ id: c.id, name: c.name, kind: c.kind })).slice(0, 40),
          force,
        }, ticker.onEvent);
        if (!r.cached && !r.no_search && access && !access.admin) access.used_today = (access.used_today || 0) + 1;
        if (!r.cached) state.recent = null;   // 새 결과가 생겼으니 최근 목록 다시 받기
        showResult(r);
        loadRecent();
        if (r.no_search) toast('AI가 검색하지 못했어요 · 횟수는 안 줄어요', 'error');
        else toast(r.cached ? '24시간 안에 받은 추천을 다시 보여드려요.' : `${r.items?.length || 0}곳을 추천받았어요.`);
      } catch (e) {
        toast(e.message, 'error');
        if (e.code === 'AI_NOT_ALLOWED' || e.code === 'GOOGLE_REQUIRED') { access = await getAccess(true); render(); }
      } finally {
        ticker.stop();
        state.busy = false;
        prog.classList.add('hidden');
        const b2 = el.querySelector('[data-action="run"]');
        if (b2) b2.disabled = false;
      }
    }

    async function loadRecent() {
      try {
        state.recent = await rpc('recent_recommendations', { p_trip: store.tripId });
        setHTML($('#rc-recent', el), recentHtml());
      } catch { /* 최근 목록은 없어도 됨 */ }
    }

    const off = delegate(el, {
      run: () => run(),
      rerun: () => run({ force: true }),
      example: (b) => { const i = $('#rc-keyword', el); if (i) { i.value = b.dataset.text; i.focus(); } },
      'open-recent': (b) => {
        const x = state.recent?.find((r) => r.key === b.dataset.key);
        if (x) showResult({ ...x.result, key: x.key, cached: true, created_at: x.created_at });
      },
      add: (b) => { const it = state.result?.items?.[Number(b.dataset.i)]; if (it) addItem(it); },
      'add-as': (b) => { const it = state.result?.items?.[Number(b.dataset.i)]; if (it?._st?.g) addItem(it, { force: it._st.g }); },
      'add-noloc': (b) => { const it = state.result?.items?.[Number(b.dataset.i)]; if (it) addItem(it, { noLocation: true }); },
      skip: (b) => { const it = state.result?.items?.[Number(b.dataset.i)]; if (it) { it._st = { state: 'skipped' }; renderResult(); } },
      edit: async (b) => {
        const it = state.result?.items?.[Number(b.dataset.i)];
        if (!it) return;
        const { openPlaceEditor } = await import('./tabs/places.js');
        openPlaceEditor(store, null, { near: anchor, prefill: it });
      },
      'sel-all': () => {
        const cands = state.result.items.map((it, i) => ({ it, i })).filter(({ it }) => selectable(it));
        const all = cands.every(({ i }) => state.selected.has(i));
        state.selected = all ? new Set() : new Set(cands.map(({ i }) => i));
        renderResult();
      },
      'add-selected': () => addSelected(),
      request: async () => {
        try {
          await rpc('request_ai_access', { p_message: null });
          access = await getAccess(true);
          render();
          toast('사용을 요청했어요. 관리자가 승인하면 쓸 수 있어요.');
        } catch (e) { toast(errorText(e), 'error'); }
      },
      google: () => startGoogleLogin({ hasLocalTrips: true }),
    });
    const onKey = (e) => { if (e.key === 'Enter' && e.target.id === 'rc-keyword') { e.preventDefault(); run(); } };
    el.addEventListener('keydown', onKey);
    const onSel = (e) => {
      const i = e.target.dataset?.sel;
      if (i == null) return;
      if (e.target.checked) state.selected.add(Number(i)); else state.selected.delete(Number(i));
      renderResult();
    };
    el.addEventListener('change', onSel);
    // 범위를 바꾸면 지역 칸 보이기 · 숨기기
    const onScope = (e) => {
      if (e.target.name !== 'rc-scope') return;
      state.scope = e.target.value;
      const box = $('#rc-area-box', el);
      box?.classList.toggle('hidden', state.scope !== 'anchor');
      box?.classList.toggle('flex', state.scope === 'anchor');
    };
    el.addEventListener('change', onScope);
    const onArea = (e) => { if (e.target.id === 'rc-area') state.area = e.target.value; };
    el.addEventListener('input', onArea);

    render();
    renderEvidence();
    loadRecent();
    // 장소에 지역이 없거나 "내 위치"면 좌표로 동네 이름을 찾아 채움 (이미 적었으면 건드리지 않음)
    let open = true;
    if (!state.area && anchor?.lat != null) {
      import('../lib/place-lookup.js').then((m) => m.reverseArea(anchor)).then((name) => {
        if (!open || !name || state.area) return;
        state.area = name;
        const i = $('#rc-area', el);
        if (i && !i.value) i.value = name;
      }).catch(() => { /* 비워 두면 기준점 이름으로 검색 */ });
    }
    return () => {
      open = false; off(); el.removeEventListener('keydown', onKey); el.removeEventListener('change', onSel);
      el.removeEventListener('change', onScope); el.removeEventListener('input', onArea);
    };
  });
}
