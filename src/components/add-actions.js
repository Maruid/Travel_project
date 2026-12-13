// =====================================================================
// 일정 · 가이드 탭의 추가 버튼
//   - 상단 줄: 제목 + [AI] [추가]
//   - 상단 줄이 화면 위로 사라지면 오른쪽 아래 둥근 [+] → 직접 추가 / AI 선택
//     상단 줄이 안 보이는 동안은 스크롤 중에도 계속 표시
// =====================================================================
import { html, setHTML, delegate } from '../lib/dom.js';
import { openSheet } from './ui.js';
import { ic } from '../lib/icon-html.js';
import { fabVisible } from '../lib/fab.js';

export function addBarHtml({ title, aiAction, aiLabel, addLabel }) {
  return html`
    <div data-add-bar class="flex items-center justify-between gap-2">
      <h2 class="min-w-0 break-keep text-heading font-semibold text-text">${title}</h2>
      <div class="flex gap-2 flex-shrink-0">
        <button data-action="${aiAction}" class="btn btn-s btn-fill">${ic('wand', 16, 'text-ai-text')}${aiLabel}</button>
        <button data-action="add" class="btn btn-s btn-brand">${ic('plus', 16)}${addLabel}</button>
      </div>
    </div>`;
}

// root 안의 [data-add-bar] 를 지켜봄. 탭이 다시 그려져도 매번 새로 찾음
export function mountAddFab(root, { addLabel, aiLabel, onAdd, onAi }) {
  const box = document.createElement('div');
  box.className = 'add-fab-box';
  setHTML(box, html`<button type="button" class="add-fab is-hidden" aria-label="${addLabel}" title="${addLabel}">${ic('plus', 24)}</button>`);
  document.body.appendChild(box);
  const btn = box.firstElementChild;

  function refresh() {
    const bar = root.querySelector('[data-add-bar]');
    const top = document.querySelector('#app header')?.getBoundingClientRect().bottom || 0;
    const show = fabVisible({ barBottom: bar ? bar.getBoundingClientRect().bottom : null, top });
    btn.classList.toggle('is-hidden', !show);
  }
  window.addEventListener('scroll', refresh, { passive: true });

  btn.addEventListener('click', () => openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-4">${addLabel}</h3>
    <div class="grid grid-cols-2 gap-2">
      <button data-action="fab-add" class="p-4 rounded-16 bg-fill text-label1 font-semibold text-text flex flex-col items-center gap-2">${ic('plus', 24)}직접 추가</button>
      <button data-action="fab-ai" class="p-4 rounded-16 bg-ai-soft text-label1 font-semibold text-ai-text flex flex-col items-center gap-2">${ic('wand', 24)}${aiLabel}</button>
    </div>`, (el) => delegate(el, { 'fab-add': () => onAdd(), 'fab-ai': () => onAi() })));

  return {
    refresh,
    destroy: () => { window.removeEventListener('scroll', refresh); box.remove(); },
  };
}
