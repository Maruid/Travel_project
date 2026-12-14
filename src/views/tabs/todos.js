import { html, setHTML, delegate, formValues, $ } from '../../lib/dom.js';
import { isPcWidth } from '../../lib/screen.js';
import { openSheet, closeSheet, toast, emptyCard } from '../../components/ui.js';
import { photoThumbsHtml, hydratePhotos, openPhotoViewer, mountPhotoEditor } from '../../components/photos.js';
import { openPicker, placeItem } from '../../components/picker.js';
import { dateRange, dotDate } from '../../lib/format.js';
import { ic } from '../../lib/icon-html.js';
import { getPref, setPref, PREF_TODO_HIDE_DONE, PREF_TODO_MINE } from '../../lib/prefs.js';
import { KINDS, filterTodos, kindCounts, movedSortOrder, linkParts, noteIsLong, packTemplateState, todoPatch } from '../../lib/todo-view.js';

export { KINDS };
// 분류 아이콘 (todo-view.js 의 KINDS 와 같은 키). 일정 탭의 "이 날 할 일"에서도 씀
export const KIND_ICONS = { todo: 'flag', place: 'location', shop: 'shoppingBag', pack: 'bag' };

export function mount(root, store) {
  let filter = 'all';
  let hideDone = getPref(PREF_TODO_HIDE_DONE);
  let mineOnly = getPref(PREF_TODO_MINE);
  const expanded = new Set();   // 메모를 펼친 항목
  let openList = [];            // 지금 보이는 안 한 항목 (끌어서 옮기기 기준)
  let drag = null;

  function update() {
    if (drag) endDrag(false);
    const all = store.list('todos');
    const me = store.me?.id || null;
    const multi = store.activeMembers().length > 1;
    const mine = mineOnly && me && multi ? me : null;
    const counts = kindCounts(all, { mine });
    const { open, shown, hiddenDone } = filterTodos(all, { kind: filter, hideDone, mine });
    openList = open;
    const c = counts[filter] || counts.all;
    const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
    const canDrag = open.length > 1;
    setHTML(root, html`
      <div id="todos-wrap" class="px-5 py-4 space-y-3">
        <div class="flex items-center gap-3">
          <span class="text-label1 font-semibold text-text-2 whitespace-nowrap">${filter === 'all' ? '할 일' : KINDS[filter]}${mine ? ' · 내 담당' : ''} <span class="tabular-nums text-brand-text">${c.done}/${c.total}</span></span>
          <div class="flex-1 h-1 rounded-full bg-fill overflow-hidden">
            <div class="h-full bg-brand transition-all" style="width:${pct}%"></div>
          </div>
        </div>
        <div class="flex gap-1.5 py-1.5 overflow-x-auto no-scrollbar">
          ${[['all', '전체'], ...Object.entries(KINDS)].map(([k, t]) => html`
            <button data-action="filter" data-k="${k}" class="${filter === k ? 'chip-active' : 'chip'} touch-area flex items-center gap-1 whitespace-nowrap">${t}
              <span class="tabular-nums text-caption1">${counts[k].done}/${counts[k].total}</span></button>`)}
        </div>
        <div class="flex justify-end gap-2">
          <button data-action="more" class="btn btn-s btn-fill" title="더보기" aria-label="더보기">${ic('more', 16)}</button>
          <button data-action="add" class="btn btn-s btn-brand">${ic('plus', 16)}추가</button>
        </div>
        <div class="divide-y divide-line-3" id="todo-list">
          ${shown.length ? shown.map((t) => rowHtml(store, t, { open: !t.done, canDrag, expanded: expanded.has(t.id), multi, showKind: filter === 'all' })) : emptyCard(hiddenDone ? '남은 항목이 없어요. 다 했어요!' : '아직 항목이 없어요 · [추가]로 넣어 보세요')}
        </div>
        ${hiddenDone ? html`<button data-action="hide-done" class="w-full min-h-11 text-label2 text-text-2">완료 ${hiddenDone}개 숨김 · 보기</button>` : ''}
      </div>`);
    hydratePhotos(root, store);
  }

  // ------------------------------------------------ 끌어서 순서 바꾸기 (안 한 항목끼리, 손잡이로)
  function onDown(e) {
    const grip = e.target.closest('[data-grip]');
    if (!grip || drag) return;
    const rows = [...root.querySelectorAll('[data-open-row]')];
    const rowEl = grip.closest('[data-open-row]');
    const from = rows.indexOf(rowEl);
    if (from < 0 || rows.length !== openList.length) return;
    e.preventDefault();
    try { grip.setPointerCapture(e.pointerId); } catch {}
    const rects = rows.map((r) => r.getBoundingClientRect());
    const gap = rects.length > 1 ? Math.max(0, rects[1].top - rects[0].bottom) : 8;
    drag = { grip, rows, rowEl, from, to: from, rects, step: rects[from].height + gap, startX: e.clientX, startY: e.clientY, id: e.pointerId };
    rowEl.style.zIndex = '5';
    rowEl.style.position = 'relative';
    rowEl.classList.add('ring-2', 'ring-brand');
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { rows, rowEl, from, rects, step } = drag;
    const dy = e.clientY - drag.startY;
    if (isPcWidth()) { moveInGrid(e.clientX - drag.startX, dy); return; }
    rowEl.style.transform = `translateY(${dy}px)`;
    const center = rects[from].top + rects[from].height / 2 + dy;
    let to = from;
    rects.forEach((r, i) => {
      const mid = r.top + r.height / 2;
      if (i < from && center < mid) to = Math.min(to, i);
      if (i > from && center > mid) to = Math.max(to, i);
    });
    drag.to = to;
    rows.forEach((r, i) => {
      if (i === from) return;
      const s = from < to && i > from && i <= to ? -step : to < from && i >= to && i < from ? step : 0;
      r.style.transition = 'transform 120ms';
      r.style.transform = s ? `translateY(${s}px)` : '';
    });
  }
  // PC 는 카드가 여러 칸: 가장 가까운 자리로, 사이의 카드는 앞 · 뒤 자리로 한 칸씩
  function moveInGrid(dx, dy) {
    const { rows, rowEl, from, rects } = drag;
    rowEl.style.transform = `translate(${dx}px, ${dy}px)`;
    const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];
    const [cx, cy] = mid(rects[from]);
    const dist = (r) => Math.hypot(mid(r)[0] - cx - dx, mid(r)[1] - cy - dy);
    const to = rects.reduce((best, r, i) => (dist(r) < dist(rects[best]) ? i : best), from);
    drag.to = to;
    rows.forEach((r, i) => {
      if (i === from) return;
      const next = from < to && i > from && i <= to ? i - 1 : to < from && i >= to && i < from ? i + 1 : i;
      r.style.transition = 'transform 120ms';
      r.style.transform = next === i ? '' : `translate(${rects[next].left - rects[i].left}px, ${rects[next].top - rects[i].top}px)`;
    });
  }
  function endDrag(save) {
    const d = drag;
    drag = null;
    d.rows.forEach((r) => { r.style.transform = ''; r.style.transition = ''; r.style.zIndex = ''; r.style.position = ''; });
    d.rowEl.classList.remove('ring-2', 'ring-brand');
    if (!save) return;
    const order = movedSortOrder(openList, d.from, d.to);
    if (order != null) store.update('todos', openList[d.from].id, { sort_order: order });
  }
  const onUp = (e) => { if (drag && e.pointerId === drag.id) endDrag(e.type === 'pointerup'); };
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', onUp);

  const off = delegate(root, {
    filter: (el) => { filter = el.dataset.k; update(); },
    'hide-done': () => { hideDone = !hideDone; setPref(PREF_TODO_HIDE_DONE, hideDone); update(); },
    grip: () => {},
    toggle: (el) => toggleTodo(store, el.dataset.id),
    expand: (el) => {
      const id = el.dataset.id;
      if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
      update();
    },
    place: async (el) => (await import('./places.js')).openPlaceDetail(store, el.dataset.id, null),
    edit: (el) => openTodoEditor(store, el.dataset.id, filter),
    photo: (el) => openPhotoViewer(store, el.dataset.img),
    add: () => openTodoEditor(store, null, filter),
    more: () => {
      const me = store.me?.id && store.activeMembers().length > 1;
      openPicker({
        title: '더보기',
        top: [
          { id: 'hide', title: hideDone ? '완료한 항목 보기' : '완료한 항목 숨기기', icon: 'fa-eye-slash' },
          ...(me ? [{ id: 'mine', title: mineOnly ? '모두의 항목 보기' : '내 담당만 보기', icon: 'fa-user' }] : []),
          { id: 'pack', title: '준비물 목록에서 넣기', icon: 'fa-list' },
        ],
        onPick: (id) => {
          if (id === 'hide') { hideDone = !hideDone; setPref(PREF_TODO_HIDE_DONE, hideDone); update(); }
          else if (id === 'mine') { mineOnly = !mineOnly; setPref(PREF_TODO_MINE, mineOnly); update(); }
          // 고르기 창의 history.back 이 끝난 뒤에 시트를 엶
          else setTimeout(() => openPackTemplate(store, () => { filter = 'pack'; update(); }), 120);
        },
      });
    },
  });

  update();
  return {
    update,
    destroy: () => {
      off();
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onUp);
    },
  };
}

function rowHtml(store, t, { open, canDrag, expanded, multi, showKind }) {
  const place = t.place_id ? store.get('places', t.place_id) : null;
  const who = multi && t.assignee ? store.member(t.assignee) : null;
  const long = noteIsLong(t.note);
  // 부가 정보는 뱃지 대신 글자 한 줄 (DESIGN_RULES 2장)
  const meta = [showKind ? KINDS[t.kind] || KINDS.todo : null, t.day_date ? dotDate(t.day_date) : null, who?.display_name].filter(Boolean).join(' · ');
  return html`
    <div data-action="toggle" data-id="${t.id}" ${open ? html`data-open-row` : ''} class="bg-bg py-3 flex items-start gap-3 cursor-pointer">
      ${canDrag ? (open ? html`<span data-action="grip" data-grip class="touch-area -ml-1 -mr-1 w-6 self-stretch flex items-center justify-center text-text-3 cursor-grab" style="touch-action:none" title="끌어서 순서 바꾸기">${ic('handle', 20)}</span>` : html`<span class="-ml-1 -mr-1 w-6 flex-shrink-0"></span>`) : ''}
      <div role="checkbox" aria-checked="${t.done ? 'true' : 'false'}" aria-label="${t.title}" class="w-6 h-6 rounded-8 border-2 ${t.done ? 'bg-brand border-brand text-on-brand' : 'border-line'} flex items-center justify-center flex-shrink-0">
        ${t.done ? ic('check', 16) : ''}</div>
      <div class="flex-1 min-w-0 space-y-1">
        <h5 class="text-body2 font-medium ${expanded ? 'break-keep' : 'truncate'} ${t.done ? 'line-through text-text-3' : 'text-text'}">${t.title}</h5>
        ${meta || place ? html`<div class="flex items-center gap-1 text-caption1 text-text-2 whitespace-nowrap">
          ${meta ? html`<span>${meta}</span>` : ''}
          ${meta && place ? html`<span>·</span>` : ''}
          ${place ? html`<button data-action="place" data-id="${place.id}" class="touch-area min-w-0 flex items-center gap-1 text-brand-text font-semibold"><span class="truncate">${place.name}</span>${place.visited_at ? ic('check', 16) : ''}</button>` : ''}
        </div>` : ''}
        ${t.note ? html`<div class="flex items-start gap-1">
          <p class="flex-1 min-w-0 text-label2 ${expanded ? 'whitespace-pre-line break-all' : 'truncate'} ${t.done ? 'text-text-3' : 'text-text-2'}">${noteHtml(t.note)}</p>
          ${long ? html`<button data-action="expand" data-id="${t.id}" class="touch-area flex-shrink-0 px-1 text-text-3" title="${expanded ? '접기' : '펼치기'}" aria-label="${expanded ? '접기' : '펼치기'}">${ic(expanded ? 'chevU' : 'chevD', 16)}</button>` : ''}
        </div>` : ''}
        ${photoThumbsHtml(store, 'todo', t.id, { size: 'w-10 h-10' })}
      </div>
      <button data-action="edit" data-id="${t.id}" class="edit-btn" title="수정 · 사진" aria-label="수정 · 사진">${ic('edit', 16)}</button>
    </div>`;
}

// 메모: https 링크는 누르면 열림 (delegate 가 링크는 체크하지 않고 그대로 열어 줌)
function noteHtml(note) {
  return linkParts(note).map((p) => (p.url
    ? html`<a href="${p.url}" target="_blank" rel="noopener" class="text-brand-text underline">${p.url}</a>`
    : p.text));
}

// 체크 · 해제. 일정 탭의 "이 날 할 일"에서도 씀
//  갈 곳 + 연결 장소 → 장소도 다녀옴으로 · 살 것 → [지출 기록] 버튼
export function toggleTodo(store, id) {
  const t = store.get('todos', id);
  if (!t) return;
  const done = !t.done;
  store.update('todos', id, { done });
  if (!done) return;
  const p = t.place_id ? store.get('places', t.place_id) : null;
  if (t.kind === 'place' && p && !p.visited_at) {
    store.update('places', p.id, { visited_at: new Date().toISOString() });
    toast(`"${p.name}" 도 다녀온 곳으로 표시했어요.`);
  } else if (t.kind === 'shop') {
    toast('샀어요! 경비에도 적을까요?', 'info', { action: { label: '경비 넣기', onClick: () => openShopExpense(store, t, p) } });
  }
}

async function openShopExpense(store, t, p) {
  const { openExpenseEditor } = await import('./budget.js');
  openExpenseEditor(store, null, { prefill: { place_name: p?.name || t.title, category: '쇼핑', note: p ? t.title : null } });
}

function removeTodo(store, id) {
  store.remove('todos', id);
  toast('삭제했어요.', 'info', { action: { label: '되돌리기', onClick: () => store.update('todos', id, { deleted_at: null }) } });
}

// 연결할 장소 고르기: 찜 많은 순 → 이름순, 다녀옴 · 찜 표시
function pickPlace(store, selected, onPick) {
  const likes = store.likeMap();
  const places = store.list('places').sort((a, b) => (likes.get(b.id)?.length || 0) - (likes.get(a.id)?.length || 0)
    || String(a.name).localeCompare(String(b.name), 'ko'));
  const badgesOf = (p) => {
    const b = [];
    if (p.visited_at) b.push({ text: '다녀옴', cls: 'bg-positive-soft text-positive-text' });
    const n = likes.get(p.id)?.length;
    if (n) b.push({ text: `찜 ${n}`, cls: 'bg-negative-soft text-negative-text' });
    return b;
  };
  openPicker({
    title: '연결할 장소',
    selected: selected || '__none',
    top: [{ id: '__none', title: '연결 안 함', icon: 'fa-xmark' }],
    sections: [{ label: '찜 많은 순', items: places.map((p) => placeItem(store, p, { badges: badgesOf(p) })) }],
    categories: store.categories(),
    emptyText: '맞는 장소가 없어요.',
    onPick,
  });
}

// 추가 · 수정 (사진도 여기서). 새 항목도 저장 전에 사진을 붙일 수 있게 id 를 미리 정함
function openTodoEditor(store, id, filter) {
  const t = id ? store.get('todos', id) : { kind: KINDS[filter] ? filter : 'todo' };
  if (!t) return;
  const newId = id || crypto.randomUUID();
  const days = dateRange(store.trip.start_date, store.trip.end_date);
  if (t.day_date && !days.includes(t.day_date)) days.push(t.day_date);
  const members = store.activeMembers();
  const placeName = (pid) => store.get('places', pid)?.name || '';
  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-3">${id ? '항목 수정' : '새 항목'}</h3>
    <form id="todo-form" class="space-y-4">
      <div><label class="label">분류</label><select name="kind" class="input">
        ${Object.entries(KINDS).map(([k, v]) => html`<option value="${k}" ${k === t.kind ? 'selected' : ''}>${v}</option>`)}</select></div>
      <div><label class="label">항목 *</label><input name="title" class="input" required maxlength="100" value="${t.title || ''}"></div>
      <div><label class="label">메모 <span class="text-text-3 font-normal">(https 링크는 누르면 열려요)</span></label>
        <textarea name="note" class="input" rows="2" maxlength="300">${t.note || ''}</textarea></div>
      <div><label class="label">연결할 장소</label>
        <input type="hidden" name="place_id" value="${t.place_id || ''}">
        <button type="button" data-action="pick-place" id="todo-place-btn" class="input text-left flex items-center gap-2">
          ${ic('location', 20, 'text-brand-text')}
          <span class="flex-1 truncate ${t.place_id ? 'text-text' : 'text-text-3'}">${placeName(t.place_id) || '없음 · 눌러서 고르기'}</span>
          ${ic('chevD', 16, 'text-text-3')}
        </button></div>
      <div class="grid ${members.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
        <div><label class="label">날짜 <span class="text-text-3 font-normal">(일정에도 보여요)</span></label><select name="day_date" class="input">
          <option value="">날짜 없음</option>
          ${days.sort().map((d) => html`<option value="${d}" ${d === t.day_date ? 'selected' : ''}>${dotDate(d)}</option>`)}</select></div>
        ${members.length > 1 ? html`<div><label class="label">담당</label><select name="assignee" class="input">
          <option value="">담당 없음</option>
          ${members.map((m) => html`<option value="${m.id}" ${m.id === t.assignee ? 'selected' : ''}>${m.display_name}</option>`)}</select></div>` : ''}
      </div>
      <div data-photos></div>
      <button class="btn-primary">${id ? '수정 저장' : '추가'}</button>
      ${id ? html`<button type="button" data-action="delete" class="btn btn-l btn-fill !text-negative-text">삭제</button>` : ''}
    </form>`, (el) => {
    const form = $('#todo-form', el);
    const offPhotos = mountPhotoEditor($('[data-photos]', el), store, 'todo', newId);
    const off = delegate(el, {
      'pick-place': () => pickPlace(store, form.elements.place_id.value || null, (pid) => {
        const none = pid === '__none';
        form.elements.place_id.value = none ? '' : pid;
        const label = $('#todo-place-btn span.truncate', el);
        label.textContent = none ? '없음 · 눌러서 고르기' : placeName(pid);
        label.className = `flex-1 truncate ${none ? 'text-text-3' : 'text-text'}`;
        if (!none && !form.elements.title.value.trim()) form.elements.title.value = placeName(pid);
      }),
      delete: () => { closeSheet(); removeTodo(store, id); },
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formValues(form);
      if (id) {
        const patch = todoPatch(t, v);
        if (Object.keys(patch).length) store.update('todos', id, patch);
      } else {
        store.insert('todos', { ...todoPatch({}, v), id: newId, done: false, sort_order: store.nextSortOrder('todos') });
      }
      closeSheet();
    });
    return () => { off(); offPhotos(); };
  });
}

// 준비물 기본 목록 → 고른 것만 챙길 것으로 (이미 있는 제목은 빼 둠)
function openPackTemplate(store, onDone) {
  const items = packTemplateState(store.list('todos'));
  const groups = [...new Set(items.map((x) => x.group))];
  const fresh = items.filter((x) => !x.exists).length;
  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-1">준비물 기본 목록</h3>
    <p class="text-label2 text-text-2 mb-4 break-keep">고른 항목을 "챙길 것"으로 넣어요. 넣은 뒤에 고치거나 지울 수 있어요.</p>
    <form id="pack-form" class="space-y-4">
      ${groups.map((g) => html`<div>
        <p class="label">${g}</p>
        <div class="space-y-1">${items.map((x, i) => (x.group === g ? html`
          <label class="flex items-center gap-3 min-h-11 px-3 rounded-12 bg-fill-2 text-label1 ${x.exists ? 'text-text-3' : 'text-text'}">
            <input type="checkbox" name="pick" value="${i}" ${x.exists ? 'disabled' : 'checked'} class="w-5 h-5 accent-brand flex-shrink-0">
            <span class="flex-1 min-w-0 truncate">${x.title}</span>${x.exists ? html`<span class="text-caption1">이미 있음</span>` : ''}</label>` : ''))}</div>
      </div>`)}
      <button class="btn-primary" ${fresh ? '' : 'disabled'}>${fresh ? '고른 항목 넣기' : '모두 이미 있어요'}</button>
    </form>`, (el) => {
    const form = $('#pack-form', el);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const picked = [...form.querySelectorAll('input[name=pick]:checked')].map((x) => items[Number(x.value)]);
      if (!picked.length) { toast('넣을 항목을 골라 주세요.', 'error'); return; }
      picked.forEach((x) => store.insert('todos', { kind: 'pack', title: x.title, done: false, sort_order: store.nextSortOrder('todos') }));
      closeSheet();
      toast(`${picked.length}개를 넣었어요.`);
      onDone?.();
    });
  });
}
