import { html, setHTML, delegate, formValues, $ } from '../../lib/dom.js';
import { openSheet, closeSheet, toast, emptyCard, removeWithUndo } from '../../components/ui.js';
import { changedFields } from '../../lib/patch.js';
import { reorder } from '../../lib/reorder.js';
import { renderMarkdown, GUIDE_TEMPLATES } from '../../lib/markdown.js';
import { dateRange, dotDate } from '../../lib/format.js';
import { ic, faIc } from '../../lib/icon-html.js';
import { color, icon } from '../../lib/safe.js';
import { applyFormat } from '../../lib/md-edit.js';
import { photoThumbsHtml, hydratePhotos, openPhotoViewer, mountPhotoEditor } from '../../components/photos.js';

export const GUIDE_FOCUS_KEY = 'guide:focus';   // 장소 상세 → 가이드 탭에서 이 장소로 스크롤

const FORMAT_BUTTONS = [
  { kind: 'bold', icon: 'bold', label: '굵게', title: '굵게 (**글자**)' },
  { kind: 'bullet', icon: 'list', label: '목록', title: '목록 (- )' },
  { kind: 'number', icon: 'listOrdered', label: '번호', title: '번호 목록 (1. )' },
  { kind: 'heading', icon: 'heading', label: '제목', title: '소제목 (### )' },
  { kind: 'code', icon: 'globe', label: '쇼잉 카드', title: '복사 버튼이 붙은 쇼잉 카드 (```)' },
];
import { addBarHtml, mountAddFab } from '../../components/add-actions.js';

const CARD_ICONS = ['fa-lightbulb', 'fa-cloud-sun', 'fa-train-subway', 'fa-plane', 'fa-hotel', 'fa-utensils', 'fa-bag-shopping', 'fa-landmark',
  'fa-language', 'fa-yen-sign', 'fa-ticket', 'fa-suitcase', 'fa-phone', 'fa-triangle-exclamation', 'fa-map', 'fa-camera'];

const COLORS = ['#00f2fe', '#f43f5e', '#f59e0b', '#10b981', '#38bdf8', '#c084fc', '#fbbf24', '#94a3b8'];

// opts.readOnly: 읽기 전용 공유 화면 (추가·수정 버튼 없음)
export function mount(root, store, { readOnly = false } = {}) {
  let fab = null;
  function update() {
    const places = store.list('places');
    const guides = store.list('guides').sort((a, b) => (b.pinned - a.pinned) || (a.sort_order - b.sort_order));
    setHTML(root, html`
      <div class="px-5 py-4 space-y-4 ${readOnly ? '' : 'pb-20'}">
        ${readOnly
          ? html`<h2 class="text-headline font-semibold text-text">가이드 카드</h2>`
          : addBarHtml({ title: '가이드 카드', aiAction: 'ai-guide', aiLabel: 'AI 가이드', addLabel: '카드 추가' })}
        ${guides.length ? guides.map((g) => html`
          <article class="bg-surface border border-line-2 p-4 rounded-16">
            <div class="flex items-start justify-between mb-2 gap-2">
              <h3 class="text-body2 font-semibold text-text flex items-center gap-1.5 min-w-0">
                <span class="flex" data-ink style="--ink:${color(g.color)}">${faIc(icon(g.icon, 'fa-lightbulb'), 20)}</span><span class="truncate">${g.title}</span>
                ${g.ai_guide ? html`<span class="flex-shrink-0 text-caption2 px-1.5 rounded-4 bg-ai-soft text-ai-text font-semibold">AI</span>` : ''}
              </h3>
              <div class="flex items-center gap-2 flex-shrink-0">
                ${g.pinned ? html`<span class="flex text-text-3" role="img" aria-label="상단 고정">${ic('pin', 16)}</span>` : ''}
                ${g.day_date ? html`<span class="text-caption1 tabular-nums text-text-2">${dotDate(g.day_date)}</span>` : ''}
                ${readOnly ? '' : html`<button data-action="edit" data-id="${g.id}" class="edit-btn -my-0.5" aria-label="카드 수정">${ic('edit', 16)}</button>`}
              </div>
            </div>
            <div class="md">${renderMarkdown(g.body_md, { places, placeLinks: !readOnly })}</div>
            ${photoThumbsHtml(store, 'guide', g.id, { size: 'w-14 h-14' })}
          </article>`) : emptyCard(readOnly ? '아직 가이드 카드가 없어요' : '아직 가이드 카드가 없어요 · 날씨, 교통, 현지어 쇼잉 카드 등을 만들어 보세요')}
      </div>`);
    hydratePhotos(root, store);
    focusPlace();
    fab?.refresh();
  }

  // 장소 상세의 [가이드에서 보기]: 그 장소 제목으로 스크롤하고 잠깐 강조
  function focusPlace() {
    let id = null;
    try { id = sessionStorage.getItem(GUIDE_FOCUS_KEY); sessionStorage.removeItem(GUIDE_FOCUS_KEY); } catch {}
    if (!id) return;
    requestAnimationFrame(() => {
      const el = root.querySelector(`.md-place[data-id="${id}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.remove('md-focus'); void el.offsetWidth; el.classList.add('md-focus');
    });
  }
  const onFocus = () => focusPlace();
  window.addEventListener('app:guide-focus', onFocus);

  const openAi = async () => (await import('../ai-guide.js')).openAiGuide(store);
  const offActions = readOnly ? () => {} : delegate(root, {
    add: () => pickTemplate(store),
    'ai-guide': openAi,
    edit: (el) => openGuideEditor(store, el.dataset.id),
    photo: (el) => openPhotoViewer(store, el.dataset.img),
    place: async (el) => (await import('./places.js')).openPlaceDetail(store, el.dataset.id, null),
  });
  const off = () => { offActions(); fab?.destroy(); window.removeEventListener('app:guide-focus', onFocus); };
  fab = readOnly ? null : mountAddFab(root, { addLabel: '카드 추가', aiLabel: 'AI 가이드', onAdd: () => pickTemplate(store), onAi: openAi });
  update();
  return { update, destroy: off };
}

function pickTemplate(store) {
  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-3">어떤 카드를 만들까요?</h3>
    <div class="grid grid-cols-2 gap-2">
      ${GUIDE_TEMPLATES.map((t) => html`
        <button data-action="tpl" data-key="${t.key}" class="bg-surface border border-line-2 p-3 rounded-16 text-left">
          <span class="flex" data-ink style="--ink:${t.color}">${faIc(t.icon, 24)}</span>
          <span class="block text-label1 font-semibold text-text mt-1">${t.label}</span>
        </button>`)}
    </div>`, (el) => delegate(el, {
    tpl: (b) => openGuideEditor(store, null, GUIDE_TEMPLATES.find((t) => t.key === b.dataset.key)),
  }));
}

function openGuideEditor(store, id, tpl = null) {
  const newId = id || crypto.randomUUID();   // 새 카드도 저장 전에 사진을 붙일 수 있게 미리 정함
  const g = id ? store.get('guides', id) : {
    title: tpl?.title || '', body_md: tpl?.body || '', color: tpl?.color || COLORS[0], icon: tpl?.icon || 'fa-lightbulb',
  };
  // 여행 기간 + 일정에 추가한 날짜 + 이 카드에 이미 있는 날짜 (목록에 없어서 지워지지 않게)
  const days = [...new Set([...dateRange(store.trip.start_date, store.trip.end_date),
    ...store.list('itinerary_days').map((d) => d.day_date), ...store.list('itinerary_items').map((d) => d.day_date), g.day_date].filter(Boolean))].sort();
  const curIcon = icon(g.icon, 'fa-lightbulb');
  const icons = CARD_ICONS.includes(curIcon) ? CARD_ICONS : [curIcon, ...CARD_ICONS];

  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-3">${id ? '카드 수정' : '새 카드'}</h3>
    <form id="guide-form" class="space-y-4">
      <div><label class="label">제목 *</label><input name="title" class="input" required maxlength="80" value="${g.title}"></div>
      <div>
        <div class="flex items-center justify-between mb-1.5">
          <label class="label !mb-0">내용</label>
          <div class="flex rounded-12 bg-fill p-0.5 text-label2 font-semibold">
            <button type="button" data-action="mode" data-mode="edit" class="touch-area h-8 px-3 rounded-8 bg-surface text-text">편집</button>
            <button type="button" data-action="mode" data-mode="preview" class="touch-area h-8 px-3 rounded-8 text-text-2">미리보기</button>
          </div>
        </div>
        <div id="md-edit">
          <div class="flex gap-1.5 py-1 mb-1 overflow-x-auto no-scrollbar">
            ${FORMAT_BUTTONS.map((b) => html`
              <button type="button" data-fmt="${b.kind}" title="${b.title}" class="btn btn-s btn-fill">${ic(b.icon, 16)}${b.label}</button>`)}
          </div>
          <textarea name="body_md" class="input" rows="9" maxlength="20000">${g.body_md}</textarea>
          <p class="text-caption1 text-text-3 mt-1 break-keep">글자를 고른 뒤 버튼을 눌러 주세요. 쇼잉 카드는 [복사] 버튼이 붙은 상자가 돼요.</p>
        </div>
        <div id="md-preview" class="hidden md border border-line-2 p-3 rounded-12 min-h-48 max-h-96 overflow-y-auto"></div>
      </div>
      <div>
        <label class="label">일정 탭에도 표시할 날짜</label>
        <select name="day_date" class="input"><option value="">표시 안 함</option>
          ${days.map((d) => html`<option value="${d}" ${d === g.day_date ? 'selected' : ''}>${dotDate(d)}</option>`)}</select>
        <label class="flex items-center gap-2 min-h-11 text-label1 text-text-2"><input type="checkbox" name="pinned" ${g.pinned ? 'checked' : ''} class="w-5 h-5 accent-brand flex-shrink-0">상단 고정</label>
      </div>
      <div><label class="label">색상</label>
        <div class="grid grid-cols-4">${COLORS.map((c) => html`
          <button type="button" data-action="color" data-color="${c}" aria-label="색상 ${c}" aria-pressed="${c === g.color ? 'true' : 'false'}" class="group h-11 flex items-center justify-center">
            <span class="w-8 h-8 rounded-full border-2 border-transparent ring-offset-2 ring-offset-surface ring-text group-aria-pressed:ring-2" style="background:${c}"></span></button>`)}</div>
        <input type="hidden" name="color" value="${color(g.color)}"></div>
      <details><summary class="touch-area label !mb-0 cursor-pointer">아이콘 바꾸기</summary>
        <div class="grid grid-cols-6 gap-1.5 pt-2">${icons.map((x) => html`<button type="button" data-action="card-icon" data-icon="${x}" aria-label="아이콘 ${x.replace('fa-', '')}" aria-pressed="${x === curIcon ? 'true' : 'false'}" class="h-11 rounded-12 flex items-center justify-center bg-fill text-text-2 aria-pressed:bg-brand aria-pressed:text-on-brand">${faIc(x, 20)}</button>`)}</div></details>
      <input type="hidden" name="icon" value="${curIcon}">
      ${id ? html`<div class="flex items-center gap-2"><span class="label !mb-0 flex-1">카드 순서</span>
        <button type="button" data-action="move-card" data-dir="-1" class="btn btn-s btn-fill">${ic('arrowU', 16)}위로</button>
        <button type="button" data-action="move-card" data-dir="1" class="btn btn-s btn-fill">${ic('arrowD', 16)}아래로</button></div>` : ''}
      <div data-photos></div>
      <button class="btn-primary">${id ? '수정 저장' : '카드 추가'}</button>
      ${id ? html`<button type="button" data-action="delete" class="btn btn-l btn-fill !text-negative-text">삭제</button>` : ''}
    </form>`, (el) => {
    const form = $('#guide-form', el);
    const ta = form.elements.body_md;
    // 서식 버튼: 누를 때 입력칸의 선택이 풀리지 않도록 mousedown 기본 동작을 막음
    const toolbar = $('#md-edit', el);
    const keepFocus = (e) => { if (e.target.closest('[data-fmt]')) e.preventDefault(); };
    toolbar.addEventListener('mousedown', keepFocus);
    toolbar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fmt]');
      if (!b) return;
      const r = applyFormat(b.dataset.fmt, ta.value, ta.selectionStart, ta.selectionEnd);
      if (r.value.length > 20000) { toast('내용이 너무 길어요.'); return; }
      ta.value = r.value;
      ta.focus();
      ta.setSelectionRange(r.start, r.end);
    });
    const offPhotos = mountPhotoEditor($('[data-photos]', el), store, 'guide', newId);
    const off = delegate(el, {
      // 편집 ↔ 미리보기: 미리보기는 누를 때만 한 번 그림 (입력 중에는 그리지 않아 가벼움)
      mode: (b) => {
        const preview = b.dataset.mode === 'preview';
        if (preview) setHTML($('#md-preview', el), ta.value.trim() ? renderMarkdown(ta.value, { placeLinks: false }) : html`<p class="text-text-3">내용이 없어요.</p>`);
        $('#md-preview', el).classList.toggle('hidden', !preview);
        $('#md-edit', el).classList.toggle('hidden', preview);
        el.querySelectorAll('[data-action="mode"]').forEach((x) => {
          const on = x === b;
          x.classList.toggle('bg-surface', on); x.classList.toggle('text-text', on); x.classList.toggle('text-text-2', !on);
        });
      },
      color: (b) => {
        form.elements.color.value = b.dataset.color;
        el.querySelectorAll('[data-action="color"]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      },
      delete: () => { closeSheet(); removeWithUndo(store, 'guides', id, '카드를 삭제했어요.'); },
      'card-icon': (b) => {
        form.elements.icon.value = b.dataset.icon;
        el.querySelectorAll('[data-action="card-icon"]').forEach((x) => {
          x.setAttribute('aria-pressed', String(x === b));
        });
      },
      // 같은 묶음(고정 / 일반) 안에서 한 칸 이동
      'move-card': (b) => {
        const cur = store.get('guides', id);
        const list = store.list('guides').filter((x) => !!x.pinned === !!cur.pinned).sort((a, z) => a.sort_order - z.sort_order);
        const moved = reorder(list, list.findIndex((x) => x.id === id), Number(b.dataset.dir));
        if (!moved) { toast('더 옮길 수 없어요.'); return; }
        moved.forEach(([rowId, sort_order]) => store.update('guides', rowId, { sort_order }));
        toast('순서를 바꿨어요.');
      },
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formValues(form);
      const data = {
        title: v.title, body_md: form.elements.body_md.value, color: v.color, icon: icon(v.icon, 'fa-lightbulb'),
        day_date: v.day_date, pinned: !!form.elements.pinned.checked,
      };
      if (id) {
        const patch = changedFields(g, data);
        if (Object.keys(patch).length) store.update('guides', id, patch);
      } else store.insert('guides', { ...data, id: newId, sort_order: store.nextSortOrder('guides') });
      closeSheet();
    });
    return () => { off(); offPhotos(); };
  });
}
