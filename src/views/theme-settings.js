// =====================================================================
// 설정 탭 [화면 테마]: 고르면 앱 전체가 바로 바뀜. 창 안의 예시 카드로 비교
// =====================================================================
import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { openSheet } from '../components/ui.js';
import { APP_THEMES, SYSTEM_THEME, themeChoice, saveThemeChoice } from '../lib/app-theme.js';

const swatch = (colors) => html`<span class="flex flex-shrink-0 rounded-md overflow-hidden border border-line/20">
  ${colors.map((c) => html`<span class="w-3 h-6" style="background:${c}"></span>`)}</span>`;

const sample = () => html`
  <div class="rounded-2xl bg-page border border-line/10 p-2.5 space-y-2" aria-hidden="true">
    <div class="glass-card rounded-xl p-3 space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <b class="text-xs text-strong">골목 라멘 (예시)</b>
        <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-ok-500/15 text-ok-300">도보 3분</span>
      </div>
      <p class="text-[11px] text-muted"><b class="text-warn-300">★ 4.5</b> · 1,000~1,500엔</p>
      <div class="flex gap-1">
        <span class="text-[10px] font-bold px-1.5 rounded border border-line/15" data-ink style="--ink:#fb923c">식당</span>
        <span class="text-[10px] font-bold px-1.5 rounded bg-danger-500/15 text-danger-300">화 휴무</span>
        <span class="text-[10px] font-bold px-1.5 rounded bg-warn-500/20 text-warn-300">기준점</span>
      </div>
    </div>
    <div class="flex items-center gap-1.5">
      <span class="chip-active">전체</span><span class="chip">공금</span>
      <span class="flex-1"></span><b class="text-sm text-strong">2,400엔</b>
    </div>
  </div>`;

export function openThemeSettings({ onChange } = {}) {
  const body = () => {
    const choice = themeChoice();
    const option = (t, extra) => { const on = choice === t.id; return html`
      <button data-action="app-theme" data-id="${t.id}" role="radio" aria-checked="${on ? 'true' : 'false'}" class="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left border ${on ? 'border-brand bg-brand/10' : 'border-line/10 bg-field'}">
        ${extra}
        <span class="flex-1 min-w-0"><span class="block text-xs font-bold text-strong">${t.label}</span><span class="block text-[10px] text-muted">${t.desc}</span></span>
        <i class="fa-solid fa-check text-xs text-brand ${on ? '' : 'invisible'}"></i>
      </button>`; };
    return html`
      ${sample()}
      <div class="mt-3 space-y-1.5" role="radiogroup" aria-label="화면 테마">
        ${option(SYSTEM_THEME, html`<span class="w-9 flex-shrink-0 text-center text-brand"><i class="fa-solid fa-mobile-screen-button"></i></span>`)}
        ${APP_THEMES.map((t) => option(t, swatch(t.colors)))}
      </div>`;
  };
  openSheet(html`
    <h3 class="text-base font-black text-strong mb-1"><i class="fa-solid fa-palette text-brand mr-1"></i>화면 테마</h3>
    <p class="text-[11px] text-muted mb-3">고르면 바로 바뀌고 이 기기에만 적용돼요. 결산 이미지는 바뀌지 않아요.</p>
    <div id="theme-body"></div>`, (el) => {
    const box = $('#theme-body', el);
    const render = () => setHTML(box, body());
    render();
    return delegate(el, {
      'app-theme': (b) => { saveThemeChoice(b.dataset.id); render(); onChange?.(); },
    });
  });
}
