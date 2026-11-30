// 앱 안 숫자 키패드 (환율 계산기 · 지출 금액 입력 공용). 오른쪽 열은 ⌫ − + =
import { html } from '../lib/dom.js';

const OP_LABEL = { '-': '−', '+': '+', '=': '=' };

export function keypadHtml(profile) {
  const bottom = profile.dec ? ['.', '0', '00'] : ['00', '0', '000'];
  const keys = ['7', '8', '9', 'back', '4', '5', '6', '-', '1', '2', '3', '+', ...bottom, '='];
  const cls = (k) => (k === 'back' ? 'bg-raised text-body' : k === '=' ? 'bg-brand/15 text-brand' : k in OP_LABEL ? 'bg-raised text-brand' : 'bg-field text-strong');
  return html`<div class="grid grid-cols-4 gap-1.5 select-none">
    ${keys.map((k) => html`<button type="button" data-pad-key="${k}" class="h-12 rounded-xl ${cls(k)} text-lg font-bold font-mono active:bg-raised-2 touch-manipulation">
      ${k === 'back' ? html`<i class="fa-solid fa-delete-left"></i>` : OP_LABEL[k] || k}</button>`)}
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
