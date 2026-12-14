import { setHTML, html } from '../lib/dom.js';
import { ic } from '../lib/icon-html.js';
import { pickerOpened, pickerClosedByApp, sheetOpened, sheetClosedByApp, sheetClosedByRoute, sheetIsOpen } from '../lib/back-nav.js';

// ---------- 토스트 ----------
let toastTimer;
// action: { label, onClick } → 알림 오른쪽 버튼 (되돌리기 · 지출 기록 등). 누르면 알림을 닫고 실행
export function toast(msg, kind = 'info', { action = null } = {}) {
  const el = document.getElementById('toast');
  setHTML(el, html`<span class="flex items-start gap-2">${kind === 'error' ? ic('alert', 20, 'text-negative') : ic('circleCheck', 20, 'text-brand-text')}<span class="min-w-0 break-keep">${msg}</span>${action ? html`
    <button data-toast-action class="touch-area self-center flex-shrink-0 ml-1 text-brand-text font-semibold whitespace-nowrap">${action.label}</button>` : ''}</span>`);
  el.onclick = action ? (e) => {
    if (!e.target.closest('[data-toast-action]')) return;
    el.classList.add('hidden');
    el.onclick = null;
    action.onClick();
  } : null;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  // 긴 안내 문구는 더 오래 보여줌. 버튼이 있으면 누를 시간을 더 줌
  toastTimer = setTimeout(() => el.classList.add('hidden'), Math.min(7000, 2200 + String(msg).length * 45 + (action ? 2500 : 0)));
}

// ---------- 바텀시트 ----------
let sheetCleanup = null;

export function openSheet(content, onMount) {
  const sheet = document.getElementById('sheet');
  sheetOpened(hideSheet);   // 뒤로가기 = 시트 닫기
  const backdrop = document.getElementById('sheet-backdrop');
  closeSheetSync();
  setHTML(document.getElementById('sheet-content'), html`
    ${content}
    <button data-sheet-close class="btn btn-l btn-fill mt-4">닫기</button>
  `);
  backdrop.classList.remove('hidden');
  requestAnimationFrame(() => sheet.classList.remove('translate-y-full'));
  sheetCleanup = onMount?.(document.getElementById('sheet-content')) || null;
}

function closeSheetSync() {
  if (typeof sheetCleanup === 'function') sheetCleanup();
  sheetCleanup = null;
}

export function closeSheet() {
  sheetClosedByApp();
  hideSheet();
}

// 기록은 건드리지 않고 닫기 (뒤로가기로 닫힌 경우 · 화면 이동)
function hideSheet() {
  closeSheetSync();
  document.getElementById('sheet').classList.add('translate-y-full');
  setTimeout(() => {
    document.getElementById('sheet-backdrop').classList.add('hidden');
    setHTML(document.getElementById('sheet-content'), html``);
  }, 250);
}

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-sheet-close]') || e.target.id === 'sheet-backdrop') closeSheet();
});
// 다른 화면으로 이동하면 열려 있던 시트를 닫음 (router.js 가 보냄)
window.addEventListener('app:route', () => {
  if (!sheetIsOpen()) return;
  sheetClosedByRoute();
  hideSheet();
});

// ---------- 지우기 + 되돌리기 ----------
export function removeWithUndo(store, table, id, msg = '삭제했어요.', also = []) {
  const rows = [[table, id], ...also];
  rows.forEach(([t, i]) => store.remove(t, i));
  toast(msg, 'info', { action: { label: '되돌리기', onClick: () => rows.forEach(([t, i]) => store.update(t, i, { deleted_at: null })) } });
}

// ---------- 확인 ----------
export function confirmAction(message) {
  return window.confirm(message);
}

// 확인 창 (규칙 4장): 열려 있는 시트 위에 한 겹. 바깥 터치 · 뒤로가기 = 안 함. → Promise<boolean>
// input: { value, placeholder, maxlength } 을 주면 입력 칸이 생기고, [ok] 를 누르면 입력한 글을 돌려줌 (빈 칸이면 그대로)
export function ask({ title, desc = '', ok, cancel = '그대로 두기', danger = false, input = null }) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'win-wrap fixed inset-0 z-[80] flex items-end justify-center bg-scrim';
    setHTML(el, html`
      <div role="alertdialog" aria-modal="true" class="win-box w-full app-col bg-surface rounded-t-24 p-5 shadow-float" style="padding-bottom:calc(var(--sp-20) + var(--sab))">
        <h3 class="text-headline font-semibold text-text break-keep">${title}</h3>
        ${desc ? html`<p class="text-body2 text-text-2 mt-1 break-keep">${desc}</p>` : ''}
        ${input ? html`<input data-input class="input mt-3" value="${input.value || ''}" placeholder="${input.placeholder || ''}" maxlength="${input.maxlength || 80}" aria-label="${title}" autocomplete="off">` : ''}
        <div class="grid grid-cols-2 gap-2 mt-5">
          <button data-no class="btn btn-l btn-fill">${cancel}</button>
          <button data-yes class="btn btn-l ${danger ? 'btn-fill !text-negative-text' : 'btn-brand'}">${ok}</button>
        </div>
      </div>`);
    let done = false;
    const finish = (value, byApp = true) => {
      if (done) return;
      done = true;
      window.removeEventListener('app:route', onRoute);
      el.remove();
      if (byApp) pickerClosedByApp();
      resolve(value);
    };
    const onRoute = () => finish(false, false);
    const field = () => el.querySelector('[data-input]');
    const accept = () => {
      if (!input) { finish(true); return; }
      const text = field().value.trim();
      if (text) finish(text); else field().focus();
    };
    el.addEventListener('keydown', (e) => { if (input && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); accept(); } });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target.closest('[data-yes]')) accept();
      else if (e.target === el || e.target.closest('[data-no]')) finish(false);
    });
    window.addEventListener('app:route', onRoute);
    document.body.appendChild(el);
    field()?.focus();
    pickerOpened(() => finish(false, false));
  });
}

// ---------- 공통 조각 ----------
// 둘 중 하나 고르기: 나란한 두 버튼. 폼 값은 name 으로 읽음
export const segment = (name, options, cur) => html`<div class="flex p-1 gap-1 rounded-12 bg-fill">${options.map(([v, label]) => html`
  <label class="flex-1 min-w-0"><input type="radio" name="${name}" value="${v}" ${v === cur ? 'checked' : ''} class="sr-only peer">
    <span class="flex h-9 items-center justify-center rounded-8 text-label2 text-text-2 cursor-pointer peer-checked:bg-surface peer-checked:text-text peer-checked:font-semibold peer-focus-visible:outline peer-focus-visible:outline-brand">${label}</span></label>`)}</div>`;

export const spinner = (text = '불러오는 중…') => html`
  <div class="p-10 text-center text-text-2 text-label1 flex flex-col items-center gap-3">
    ${ic('refresh', 24, 'animate-spin text-brand-text')}<span>${text}</span>
  </div>`;

export const emptyCard = (text) => html`
  <div class="p-6 text-center text-text-2 text-label1 rounded-16 border border-line-3 break-keep">${text}</div>`;

export async function copyText(text, label = '텍스트') {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${label}가 복사되었습니다.`);
  } catch {
    toast('복사에 실패했습니다. 길게 눌러 직접 복사해 주세요.', 'error');
  }
}
