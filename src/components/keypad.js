// 앱 안 숫자 키패드 (환율 계산기 · 지출 금액 입력 공용). 오른쪽 열은 ⌫ − + =
import { html } from '../lib/dom.js';
import { ic } from '../lib/icon-html.js';

const OP_LABEL = { '-': '−', '+': '+', '=': '=' };

export function keypadHtml(profile) {
  const bottom = profile.dec ? ['.', '0', '00'] : ['00', '0', '000'];
  const keys = ['7', '8', '9', 'back', '4', '5', '6', '-', '1', '2', '3', '+', ...bottom, '='];
  const cls = (k) => (k === '=' ? 'bg-brand-soft text-brand-text' : k in OP_LABEL ? 'bg-fill text-brand-text' : k === 'back' ? 'bg-fill text-text-2' : 'bg-surface border border-line-3 text-text');
  return html`<div class="grid grid-cols-4 gap-1.5 select-none">
    ${keys.map((k) => html`<button type="button" data-pad-key="${k}" class="h-12 rounded-12 ${cls(k)} flex items-center justify-center text-headline font-semibold tabular-nums active:bg-fill touch-manipulation">
      ${k === 'back' ? ic('backspace', 20) : OP_LABEL[k] || k}</button>`)}
  </div>`;
}

// el 안의 [data-pad-key] 를 누르면 onKey(key). ⌫ 길게 누르면 계속 지움. 반환값은 정리 함수
export function bindKeypad(el, onKey) {
  let timer = null;
  const stop = () => { clearTimeout(timer); clearInterval(timer); timer = null; };
  const down = (e) => {
    const btn = e.target.closest('[data-pad-key]');
    if (!btn) return;
    e.preventDefault();   // 입력 칸의 포커스를 유지
    stop();
    const k = btn.dataset.padKey;
    onKey(k);
    if (k === 'back') timer = setTimeout(() => { timer = setInterval(() => onKey('back'), 80); }, 400);
  };
  const ends = ['pointerup', 'pointercancel', 'pointerleave'];
  el.addEventListener('pointerdown', down);
  ends.forEach((t) => el.addEventListener(t, stop));
  return () => { stop(); el.removeEventListener('pointerdown', down); ends.forEach((t) => el.removeEventListener(t, stop)); };
}
