// =====================================================================
// 일정 · 가이드 탭의 추가 버튼
//   - 상단 줄: 제목 + [AI] [추가]
//   - 상단 줄이 화면 위로 사라지면 오른쪽 아래 둥근 [+] → 직접 추가 / AI 선택
//     아래로 내리는 동안은 숨기고, 올리거나 멈추면 다시 보여줌 (카드를 덜 가리게)
// =====================================================================
import { html, setHTML, delegate } from '../lib/dom.js';
import { openSheet } from './ui.js';
import { fabVisible } from '../lib/fab.js';

export function addBarHtml({ icon, title, aiAction, aiLabel, addLabel }) {
  return html`
    <div data-add-bar class="flex items-center justify-between gap-2">
      <h2 class="min-w-0 truncate text-xs font-bold text-strong"><i class="fa-solid ${icon} text-brand mr-1"></i>${title}</h2>
      <div class="flex gap-1.5 flex-shrink-0">
        <button data-action="${aiAction}" class="px-3 py-1.5 rounded-xl bg-ai-500/20 border border-ai-400/50 text-ai-100 font-bold text-xs"><i class="fa-solid fa-wand-magic-sparkles"></i> ${aiLabel}</button>
        <button data-action="add" class="px-3 py-1.5 rounded-xl bg-brand text-on-brand font-black text-xs"><i class="fa-solid fa-plus"></i> ${addLabel}</button>
      </div>
    </div>`;
}

const IDLE_MS = 600;

// root 안의 [data-add-bar] 를 지켜봄. 탭이 다시 그려져도 매번 새로 찾음
export function mountAddFab(root, { addLabel, aiLabel, onAdd, onAi }) {
  const box = document.createElement('div');
  box.className = 'add-fab-box';
  setHTML(box, html`<button type="button" class="add-fab is-hidden" aria-label="${addLabel}" title="${addLabel}"><i class="fa-solid fa-plus"></i></button>`);
  document.body.appendChild(box);
  const btn = box.firstElementChild;

  let lastY = window.scrollY;
  let down = false;
  let timer = null;
  function refresh() {
    const bar = root.querySelector('[data-add-bar]');
    const top = document.querySelector('#app header')?.getBoundingClientRect().bottom || 0;
    const show = fabVisible({ barBottom: bar ? bar.getBoundingClientRect().bottom : null, top, scrollingDown: down });
    btn.classList.toggle('is-hidden', !show);
  }
  const onScroll = () => {
    const y = window.scrollY;
    if (y !== lastY) down = y > lastY;
    lastY = y;
    refresh();
    clearTimeout(timer);
    timer = setTimeout(() => { down = false; refresh(); }, IDLE_MS);
  };
  window.addEventListener('scroll', onScroll, { passive: true });

  btn.addEventListener('click', () => openSheet(html`
    <h3 class="text-base font-black text-strong mb-3">${addLabel}</h3>
    <div class="grid grid-cols-2 gap-2">
      <button data-action="fab-add" class="glass-card p-4 rounded-2xl text-xs font-bold text-strong flex flex-col items-center gap-1.5"><i class="fa-solid fa-plus text-brand text-base"></i>직접 추가</button>
      <button data-action="fab-ai" class="p-4 rounded-2xl bg-ai-500/20 border border-ai-400/50 text-ai-100 text-xs font-bold flex flex-col items-center gap-1.5"><i class="fa-solid fa-wand-magic-sparkles text-base"></i>${aiLabel}</button>
    </div>`, (el) => delegate(el, { 'fab-add': () => onAdd(), 'fab-ai': () => onAi() })));

  return {
    refresh,
    destroy: () => { clearTimeout(timer); window.removeEventListener('scroll', onScroll); box.remove(); },
  };
}
