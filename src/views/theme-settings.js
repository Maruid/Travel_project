// =====================================================================
// 설정 탭 [화면 테마]: 밝게 · 어둡게 · 폰 설정 따르기. 고르면 앱 전체가 바로 바뀜
// =====================================================================
import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { openSheet } from '../components/ui.js';
import { ic } from '../lib/icon-html.js';
import { APP_THEMES, SYSTEM_THEME, themeChoice, saveThemeChoice } from '../lib/app-theme.js';

export function openThemeSettings({ onChange } = {}) {
  const body = () => {
    const choice = themeChoice();
    return html`
      <h3 class="text-headline font-semibold text-text mb-3">화면 테마</h3>
      <div role="radiogroup" class="divide-y divide-line-3">
        ${[SYSTEM_THEME, ...APP_THEMES].map((t) => { const on = choice === t.id; return html`
          <button data-action="app-theme" data-id="${t.id}" role="radio" aria-checked="${on ? 'true' : 'false'}" class="w-full flex items-center gap-3 py-3 text-left">
            <span class="flex-1 min-w-0">
              <span class="block text-body2 font-medium ${on ? 'text-brand-text' : 'text-text'}">${t.label}</span>
              <span class="block text-label2 text-text-2">${t.desc}</span>
            </span>
            ${on ? ic('check', 20, 'text-brand-text') : ''}
          </button>`; })}
      </div>`;
  };
  openSheet(html`<div id="theme-body">${body()}</div>`, (el) => {
    const render = () => setHTML($('#theme-body', el), body());
    return delegate(el, {
      'app-theme': (b) => { saveThemeChoice(b.dataset.id); render(); onChange?.(); },
    });
  });
}
