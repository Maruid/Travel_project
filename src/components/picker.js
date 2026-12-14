// 공용 "고르기" 창: 바텀시트 위에 한 겹 더 뜨는 창 (일정의 연결 장소, 기준점, 오늘 묵는 숙소 …)
//  - 위에 검색칸 + 카테고리 칩 (항목이 8개 이하면 숨김)
//  - top: 검색과 상관없이 늘 맨 위에 보이는 항목 (연결 안 함, 내 위치 등)
//  - sections: [{ label, items }]   item: { id, title, sub?, icon?, color?, badges?: [{text, cls}], catId?, place? }
//    place 가 있으면 이름 · 현지 이름 · 동네 · 대표 메뉴로 검색, 없으면 title 로
//  - 뒤로가기는 이 창만 닫음 (back-nav.js pickerOpened)
//  - 창이 열릴 때 키보드는 띄우지 않음 (검색칸을 누르면 그때)
//  - query: 처음 검색어 (검색칸에 채워 두고 바로 거름) · placeholder: 검색칸 안내 문구
import { html, setHTML, $ } from '../lib/dom.js';
import { color } from '../lib/safe.js';
import { ic, faIc } from '../lib/icon-html.js';
import { matchScore, normQuery } from '../lib/place-filter.js';
import { pickerOpened, pickerClosedByApp } from '../lib/back-nav.js';

const SEARCH_MIN = 8;
let current = null;   // { el, cleanup }

function hide() {
  if (!current) return;
  const { el, cleanup } = current;
  current = null;
  cleanup?.();
  el.classList.add('opacity-0');
  el.querySelector('[data-panel]')?.classList.add('translate-y-full');
  setTimeout(() => el.remove(), 200);
}
export function closePicker() {
  if (!current) return;
  pickerClosedByApp();
  hide();
}
window.addEventListener('app:route', () => { if (current) hide(); });

export function openPicker({ title, top = [], sections = [], categories = [], selected = null, onPick, emptyText = '맞는 항목이 없어요.',
  query = '', placeholder = '이름 · 동네 · 대표 메뉴 검색' }) {
  if (current) hide();
  const all = sections.flatMap((s) => s.items);
  const searchable = all.length > SEARCH_MIN;
  // 칩에는 실제로 쓰인 카테고리만
  const usedCats = categories.filter((c) => all.some((it) => it.catId === c.id));
  let q = searchable ? String(query || '').trim() : '';
  let cat = null;
  let timer = null;

  const el = document.createElement('div');
  el.className = 'win-wrap fixed inset-0 z-[70] flex items-end justify-center bg-scrim transition-opacity duration-200 opacity-0';
  el.innerHTML = `<div data-panel class="win-box w-full app-col bg-surface rounded-t-24 p-5 max-h-[85vh] flex flex-col transition-transform duration-200 translate-y-full"></div>`;
  document.body.appendChild(el);
  const panel = el.querySelector('[data-panel]');
  panel.style.paddingBottom = 'calc(var(--sp-16) + var(--sab))';

  setHTML(panel, html`
    <div class="flex items-center justify-between mb-2 flex-shrink-0">
      <h3 class="text-headline font-semibold text-text">${title}</h3>
      <button data-close class="icon-btn -mr-3" aria-label="닫기">${ic('close', 20)}</button>
    </div>
    ${searchable ? html`
      <div class="relative mb-3 flex-shrink-0">
        ${ic('search', 20, 'absolute left-3 top-3.5 text-text-3')}
        <input data-q type="search" class="input !pl-10" placeholder="${placeholder}" value="${q}" autocomplete="off" enterkeyhint="search">
      </div>
      ${usedCats.length > 1 ? html`<div data-cats class="flex gap-1.5 overflow-x-auto no-scrollbar py-1.5 flex-shrink-0"></div>` : ''}` : ''}
    <div data-list class="overflow-y-auto no-scrollbar ${sections.length ? 'min-h-[30vh]' : ''}"></div>`);

  const row = (it) => {
    const on = it.id === selected;
    return html`
      <button data-pick="${it.id}" aria-pressed="${on ? 'true' : 'false'}" class="w-full min-h-12 text-left px-2 py-2 flex items-center gap-3 border-b border-line-3 ${on ? 'bg-brand-soft rounded-12' : ''}">
        <span class="flex ${it.danger ? 'text-negative-text' : ''}" ${it.danger ? '' : html`data-ink style="--ink:${color(it.color, '#94a3b8')}"`}>${faIc(it.icon, 20)}</span>
        <span class="flex-1 min-w-0">
          <span class="block text-body2 font-medium truncate ${it.danger ? 'text-negative-text' : 'text-text'}">${it.title}</span>
          ${it.sub ? html`<span class="block text-label2 text-text-2 truncate">${it.sub}</span>` : ''}
        </span>
        ${(it.badges || []).map((b) => html`<span class="flex-shrink-0 text-caption1 px-2 py-0.5 rounded-full ${b.cls || 'bg-fill text-text-2'}">${b.text}</span>`)}
        ${on ? ic('check', 20, 'text-brand-text') : ''}
      </button>`;
  };

  function matches(it) {
    if (cat && it.catId !== cat) return false;
    if (!normQuery(q)) return true;
    return it.place ? matchScore(it.place, q) > 0 : normQuery(it.title).includes(normQuery(q));
  }

  function drawCats() {
    const box = panel.querySelector('[data-cats]');
    if (!box) return;
    const chip = (on) => `${on ? 'chip-active' : 'chip'} touch-area flex items-center gap-1 whitespace-nowrap`;
    setHTML(box, html`
      <button data-cat="" class="${chip(!cat)}">전체</button>
      ${usedCats.map((c) => html`<button data-cat="${c.id}" class="${chip(cat === c.id)}"><span class="flex" data-ink style="--ink:${cat === c.id ? 'inherit' : color(c.color)}">${faIc(c.icon, 16)}</span>${c.name}</button>`)}`);
  }

  function drawList() {
    const filtering = !!normQuery(q) || !!cat;
    const secs = sections.map((s) => ({ ...s, items: s.items.filter(matches) })).filter((s) => s.items.length);
    // 검색 중에는 점수 높은 순으로 한 목록
    let body;
    if (normQuery(q)) {
      const hits = secs.flatMap((s) => s.items)
        .map((it) => ({ it, s: it.place ? matchScore(it.place, q) : 1 }))
        .sort((a, b) => b.s - a.s).map((x) => x.it);
      body = hits.length ? html`${hits.map(row)}` : html`<p class="text-center text-label1 text-text-2 py-6">${emptyText}</p>`;
    } else {
      body = secs.length ? html`${secs.map((s) => html`
        ${s.label ? html`<p class="text-label2 font-semibold text-text-2 pt-3 pb-1 px-2">${s.label}</p>` : ''}
        ${s.items.map(row)}`)}` : sections.length ? html`<p class="text-center text-label1 text-text-2 py-6">${emptyText}</p>` : '';
    }
    setHTML(panel.querySelector('[data-list]'), html`${filtering ? '' : top.map(row)}${body}`);
  }

  drawCats();
  drawList();

  const onClick = (e) => {
    if (e.target === el || e.target.closest('[data-close]')) { closePicker(); return; }
    const c = e.target.closest('[data-cat]');
    if (c) { cat = c.dataset.cat || null; drawCats(); drawList(); return; }
    const b = e.target.closest('[data-pick]');
    if (b) {
      const id = b.dataset.pick;
      closePicker();
      onPick?.(id);
    }
  };
  const onInput = (e) => {
    if (!e.target.matches('[data-q]')) return;
    clearTimeout(timer);
    timer = setTimeout(() => { q = e.target.value; drawList(); }, 150);
  };
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);

  current = { el, cleanup: () => { clearTimeout(timer); el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); } };
  pickerOpened(hide);
  requestAnimationFrame(() => { el.classList.remove('opacity-0'); panel.classList.remove('translate-y-full'); });
}

// 장소 → 고르기 창 항목
export function placeItem(store, p, { sub = null, badges = [] } = {}) {
  const c = store.category(p.category_id);
  return {
    id: p.id, title: p.name, sub: sub ?? [c?.name, p.zone].filter(Boolean).join(' · '),
    icon: c?.icon || 'fa-location-dot', color: c?.color, catId: p.category_id, place: p, badges,
  };
}
