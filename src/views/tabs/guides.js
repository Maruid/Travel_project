import { html, setHTML, delegate, formValues, $ } from '../../lib/dom.js';
import { openSheet, closeSheet, toast, emptyCard, removeWithUndo } from '../../components/ui.js';
import { changedFields } from '../../lib/patch.js';
import { reorder } from '../../lib/reorder.js';
import { renderMarkdown, GUIDE_TEMPLATES } from '../../lib/markdown.js';
import { dateRange, dayLabel } from '../../lib/format.js';
import { color, icon } from '../../lib/safe.js';
import { applyFormat } from '../../lib/md-edit.js';
import { photoThumbsHtml, hydratePhotos, openPhotoViewer, mountPhotoEditor } from '../../components/photos.js';

export const GUIDE_FOCUS_KEY = 'guide:focus';   // 장소 상세 → 가이드 탭에서 이 장소로 스크롤

const FORMAT_BUTTONS = [
  { kind: 'bold', icon: 'fa-bold', label: '굵게', title: '굵게 (**글자**)' },
  { kind: 'bullet', icon: 'fa-list-ul', label: '목록', title: '목록 (- )' },
  { kind: 'number', icon: 'fa-list-ol', label: '번호', title: '번호 목록 (1. )' },
  { kind: 'heading', icon: 'fa-heading', label: '제목', title: '소제목 (### )' },
  { kind: 'code', icon: 'fa-language', label: '쇼잉 카드', title: '복사 버튼이 붙은 쇼잉 카드 (```)' },
];

const CARD_ICONS = ['fa-lightbulb', 'fa-cloud-sun', 'fa-train-subway', 'fa-plane', 'fa-hotel', 'fa-utensils', 'fa-bag-shopping', 'fa-landmark',
  'fa-language', 'fa-yen-sign', 'fa-ticket', 'fa-suitcase', 'fa-phone', 'fa-triangle-exclamation', 'fa-map', 'fa-camera'];

const COLORS = ['#00f2fe', '#f43f5e', '#f59e0b', '#10b981', '#38bdf8', '#c084fc', '#fbbf24', '#94a3b8'];

// opts.readOnly: 읽기 전용 공유 화면 (추가·수정 버튼 없음)
export function mount(root, store, { readOnly = false } = {}) {
  function update() {
    const places = store.list('places');
    const guides = store.list('guides').sort((a, b) => (b.pinned - a.pinned) || (a.sort_order - b.sort_order));
    setHTML(root, html`
      <div class="p-4 space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-xs font-bold text-white"><i class="fa-solid fa-lightbulb text-neon-cyan mr-1"></i>가이드 카드</h2>
          ${readOnly ? '' : html`<div class="flex gap-1.5">
            <button data-action="ai-guide" class="px-3 py-1.5 rounded-xl bg-purple-500/20 border border-purple-400/50 text-purple-100 font-bold text-xs"><i class="fa-solid fa-wand-magic-sparkles"></i> AI 가이드</button>
            <button data-action="add" class="px-3 py-1.5 rounded-xl bg-neon-cyan text-night-950 font-black text-xs"><i class="fa-solid fa-plus"></i> 카드 추가</button>
          </div>`}
        </div>
        ${guides.length ? guides.map((g) => html`
          <article class="glass-card p-4 rounded-2xl border-l-4" style="border-left-color:${color(g.color)}">
            <div class="flex items-center justify-between mb-1.5 gap-2">
              <h3 class="text-xs font-bold flex items-center gap-1.5 min-w-0" style="color:${color(g.color)}">
                <i class="fa-solid ${icon(g.icon, 'fa-lightbulb')}"></i><span class="truncate">${g.title}</span>
                ${g.ai_guide ? html`<span class="flex-shrink-0 text-[8px] px-1 rounded bg-purple-500/25 text-purple-200 font-bold">AI</span>` : ''}
              </h3>
              <div class="flex items-center gap-1 flex-shrink-0">
                ${g.pinned ? html`<i class="fa-solid fa-thumbtack text-[10px] text-amber-300"></i>` : ''}
                ${g.day_date ? html`<span class="text-[10px] font-mono text-slate-400">${dayLabel(g.day_date)}</span>` : ''}
                ${readOnly ? '' : html`<button data-action="edit" data-id="${g.id}" class="w-6 h-6 rounded-lg bg-slate-800 text-slate-400 text-[10px]"><i class="fa-solid fa-pen"></i></button>`}
              </div>
            </div>
            <div class="md">${renderMarkdown(g.body_md, { places, placeLinks: !readOnly })}</div>
            ${photoThumbsHtml(store, 'guide', g.id, { size: 'w-14 h-14' })}
          </article>`) : emptyCard(readOnly ? '가이드 카드가 없습니다.' : '가이드 카드가 없습니다. 날씨, 교통, 현지어 쇼잉 카드 등을 만들어 보세요.')}
      </div>`);
    hydratePhotos(root, store);
    focusPlace();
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

  const offActions = readOnly ? () => {} : delegate(root, {
    add: () => pickTemplate(store),
    'ai-guide': async () => (await import('../ai-guide.js')).openAiGuide(store),
    edit: (el) => openGuideEditor(store, el.dataset.id),
    photo: (el) => openPhotoViewer(store, el.dataset.img),
    place: async (el) => (await import('./places.js')).openPlaceDetail(store, el.dataset.id, null),
  });
  const off = () => { offActions(); window.removeEventListener('app:guide-focus', onFocus); };
  update();
  return { update, destroy: off };
}

function pickTemplate(store) {
  openSheet(html`
    <h3 class="text-base font-black text-white mb-3">어떤 카드를 만들까요?</h3>
    <div class="grid grid-cols-2 gap-2">
      ${GUIDE_TEMPLATES.map((t) => html`
        <button data-action="tpl" data-key="${t.key}" class="glass-card p-3 rounded-2xl text-left">
          <i class="fa-solid ${t.icon}" style="color:${t.color}"></i>
          <span class="block text-xs font-bold text-white mt-1">${t.label}</span>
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
    <h3 class="text-base font-black text-white mb-3">${id ? '카드 수정' : '새 카드'}</h3>
    <form id="guide-form" class="space-y-2.5">
      <div><label class="label">제목 *</label><input name="title" class="input" required maxlength="80" value="${g.title}"></div>
      <div>
        <div class="flex items-center justify-between mb-1">
          <label class="label !mb-0">내용</label>
          <div class="flex rounded-lg bg-slate-800 border border-white/10 p-0.5 text-[10px] font-bold">
            <button type="button" data-action="mode" data-mode="edit" class="px-2.5 py-0.5 rounded-md bg-neon-cyan text-night-950">편집</button>
            <button type="button" data-action="mode" data-mode="preview" class="px-2.5 py-0.5 rounded-md text-slate-400">미리보기</button>
          </div>
        </div>
        <div id="md-edit">
          <div class="flex gap-1 mb-1.5 overflow-x-auto no-scrollbar">
            ${FORMAT_BUTTONS.map((b) => html`
              <button type="button" data-fmt="${b.kind}" title="${b.title}" class="flex-shrink-0 h-8 px-2.5 rounded-lg bg-slate-800 border border-white/10 text-[11px] text-slate-200 font-bold flex items-center gap-1">
                <i class="fa-solid ${b.icon} text-[10px]"></i>${b.label}</button>`)}
          </div>
          <textarea name="body_md" class="input font-mono" rows="9" maxlength="20000">${g.body_md}</textarea>
          <p class="text-[10px] text-slate-500 mt-1">글자를 고른 뒤 버튼을 누르세요. 쇼잉 카드는 "복사" 버튼이 붙은 상자가 돼요.</p>
        </div>
        <div id="md-preview" class="hidden md glass-card p-3 rounded-xl min-h-[12rem] max-h-[50vh] overflow-y-auto"></div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div><label class="label">일정 탭에도 표시할 날짜</label>
          <select name="day_date" class="input"><option value="">표시 안 함</option>
            ${days.map((d) => html`<option value="${d}" ${d === g.day_date ? 'selected' : ''}>${dayLabel(d)}</option>`)}</select></div>
        <label class="flex items-end gap-2 text-xs text-slate-300 pb-2"><input type="checkbox" name="pinned" ${g.pinned ? 'checked' : ''} class="accent-cyan-400"> 상단 고정</label>
      </div>
      <div><label class="label">색상</label>
        <div class="flex gap-1.5">${COLORS.map((c) => html`
          <button type="button" data-action="color" data-color="${c}" class="w-7 h-7 rounded-full border-2 ${c === g.color ? 'border-white' : 'border-transparent'}" style="background:${c}"></button>`)}</div>
        <input type="hidden" name="color" value="${color(g.color)}"></div>
      <details><summary class="label cursor-pointer">아이콘 바꾸기</summary>
        <div class="flex flex-wrap gap-1.5 pt-1">${icons.map((x) => html`<button type="button" data-action="card-icon" data-icon="${x}" class="w-8 h-8 rounded-lg ${x === curIcon ? 'bg-neon-cyan text-night-950' : 'bg-slate-800 text-slate-300'}"><i class="fa-solid ${x} text-xs"></i></button>`)}</div></details>
      <input type="hidden" name="icon" value="${curIcon}">
      ${id ? html`<div class="flex items-center gap-2"><span class="label !mb-0 flex-1">카드 순서</span>
        <button type="button" data-action="move-card" data-dir="-1" class="btn-ghost"><i class="fa-solid fa-arrow-up mr-1"></i>위로</button>
        <button type="button" data-action="move-card" data-dir="1" class="btn-ghost"><i class="fa-solid fa-arrow-down mr-1"></i>아래로</button></div>` : ''}
      <div data-photos></div>
      <button class="btn-primary">${id ? '수정 저장' : '카드 추가'}</button>
      ${id ? html`<button type="button" data-action="delete" class="w-full py-2.5 rounded-xl bg-rose-500/10 text-rose-300 border border-rose-500/30 text-xs font-bold">삭제</button>` : ''}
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
        if (preview) setHTML($('#md-preview', el), ta.value.trim() ? renderMarkdown(ta.value, { placeLinks: false }) : html`<p class="text-slate-500">내용이 없어요.</p>`);
        $('#md-preview', el).classList.toggle('hidden', !preview);
        $('#md-edit', el).classList.toggle('hidden', preview);
        el.querySelectorAll('[data-action="mode"]').forEach((x) => {
          const on = x === b;
          x.classList.toggle('bg-neon-cyan', on); x.classList.toggle('text-night-950', on); x.classList.toggle('text-slate-400', !on);
        });
      },
      color: (b) => {
        form.elements.color.value = b.dataset.color;
        el.querySelectorAll('[data-action="color"]').forEach((x) => x.classList.toggle('border-white', x === b));
        el.querySelectorAll('[data-action="color"]').forEach((x) => x.classList.toggle('border-transparent', x !== b));
      },
      delete: () => { closeSheet(); removeWithUndo(store, 'guides', id, '카드를 지웠어요.'); },
      'card-icon': (b) => {
        form.elements.icon.value = b.dataset.icon;
        el.querySelectorAll('[data-action="card-icon"]').forEach((x) => {
          x.className = `w-8 h-8 rounded-lg ${x === b ? 'bg-neon-cyan text-night-950' : 'bg-slate-800 text-slate-300'}`;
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
