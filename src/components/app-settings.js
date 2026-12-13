// "앱" 설정 칸: 여행 안 설정 탭과 홈의 ⚙ (앱 설정) 창에서 같이 씀
//  - 안드로이드 앱: 깔린 버전 · 업데이트 [받기] / 최신이어도 [다시 받기](확인 후), 화면 켜두기
//  - 안드로이드 크롬: [안드로이드 앱 받기] (showApk: 여행이 하나 이상 있는 사람만 홈에서 보임)
//  - 그 외: 웹 앱 설치 안내 · 공통: 화면 정보
import { UI_SCALES, canScaleUi, uiScaleChoice, saveUiScale, uiScaleNeedsUpdate } from '../lib/ui-scale.js';
import { html, setHTML, delegate } from '../lib/dom.js';
import { ic } from '../lib/icon-html.js';
import { openSheet, toast, copyText, ask } from './ui.js';
import { canInstall, promptInstall, isIOS, screenInfo, SCREEN_LABEL } from '../lib/install.js';
import { isStandalone } from '../lib/back-nav.js';
import { isApp, isAndroid, APK_URL, canKeepAwake, keepAwakeOn, setKeepAwake, appUpdateInfo, openExternal } from '../lib/native.js';
import { newFeatures } from '../lib/app-update.js';
import { bundleLog } from '../lib/native.js';

function appUpdateBlock() {
  const u = appUpdateInfo();
  const ver = `${u.version ? `앱 ${u.version}` : '앱'}${u.api ? ` · 기능 ${u.api}` : ''}`;
  if (u.state === 'required' || u.state === 'available') {
    const feats = newFeatures(u.api, u.latest || u.api);
    return html`
      <div class="flex items-center gap-3 p-3 rounded-12 ${u.state === 'required' ? 'bg-caution-soft' : 'bg-brand-soft'}">
        <span class="flex-1 min-w-0">
          <b class="block text-body2 font-semibold ${u.state === 'required' ? 'text-caution-text' : 'text-text'}">${u.state === 'required' ? '앱을 업데이트해 주세요' : '새 앱 버전이 있어요'}</b>
          <span class="block text-label2 text-text-2 break-keep">${feats.length ? `새로 쓸 수 있어요: ${feats.join(', ')}` : '받아서 설치하면 덮어써져요. 여행 데이터는 그대로예요.'}</span>
        </span>
        <button data-action="get-apk-app" class="btn btn-s btn-brand">받기</button>
      </div>
      <p class="text-caption1 text-text-3">${ver}</p>`;
  }
  // 최신(또는 확인 전)이어도 받기 버튼은 늘 보임 → 누르면 정말 받을지 확인
  return html`
    <div class="flex items-center gap-3">
      <span class="flex-1 min-w-0">
        <span class="block text-label1 text-text break-keep">안드로이드 앱으로 쓰고 있어요</span>
        <span class="block text-caption1 text-text-3 break-keep">${u.state === 'latest' ? '최신 버전 · ' : ''}${ver}</span>
        <span class="block text-caption1 text-text-3 break-keep">화면은 웹을 고치면 자동으로 받아요.</span>
      </span>
      <button data-action="get-apk-app" class="btn btn-s btn-fill">다시 받기</button>
    </div>`;
}

// 화면 크기 (휴대폰에서만)
function uiScaleBlock() {
  if (!canScaleUi()) return '';
  if (uiScaleNeedsUpdate()) return html`<div class="pb-3 border-b border-line-3">
    <p class="text-body1 font-medium text-text">화면 크기</p>
    <p class="text-label2 text-text-2 break-keep">앱을 업데이트하면 쓸 수 있어요.</p></div>`;
  const now = uiScaleChoice();
  return html`<div class="space-y-2 pb-3 border-b border-line-3">
    <div><p class="text-body1 font-medium text-text">화면 크기</p>
      <p class="text-label2 text-text-2 break-keep">작게 할수록 한 화면에 더 많이 보여요.<br>이 기기에만 적용돼요.</p></div>
    <div class="grid grid-cols-3 gap-1 p-1 rounded-12 bg-fill" role="group" aria-label="화면 크기">
      ${UI_SCALES.map((s) => html`<button data-action="ui-scale" data-id="${s.id}" aria-pressed="${s.id === now ? 'true' : 'false'}"
        class="touch-area h-9 rounded-8 text-label1 ${s.id === now ? 'bg-surface text-text font-semibold' : 'text-text-2'}">${s.label}</button>`)}
    </div>
  </div>`;
}

export function appSectionHtml({ showApk = true } = {}) {
  const note = (text) => html`<p class="text-label2 text-text-2 break-keep">${text}</p>`;
  return html`
    ${uiScaleBlock()}
    ${isApp() ? html`${appUpdateBlock()}
    ${(() => { const l = bundleLog(); return l ? html`<p class="text-caption1 text-text-3 break-all">화면 업데이트: ${l.step}${l.error ? ` · ${l.error}` : ''}<span class="block">서버 ${l.server || '-'}</span><span class="block">실행 ${l.running || l.current || '-'}</span></p>` : ''; })()}
        ${canKeepAwake() ? html`
          <label class="flex items-start gap-3 pt-3 border-t border-line-3 cursor-pointer">
            <span class="flex-1"><span class="block text-body1 font-medium text-text">화면 켜두기</span>
              <span class="block text-label2 text-text-2 break-keep">앱이 열려 있는 동안 화면이 꺼지지 않아요. 길 찾거나 일정 볼 때 편해요. 배터리를 더 써요. 이 기기에만 적용돼요.</span></span>
            <input type="checkbox" data-action="keep-awake" ${keepAwakeOn() ? 'checked' : ''} class="accent-brand mt-1 w-5 h-5 flex-shrink-0">
          </label>` : ''}`
      : isAndroid() ? html`${showApk ? html`<button data-action="get-apk" class="btn btn-l btn-brand">${ic('download', 20)}안드로이드 앱 받기 (APK)</button>
          ${note('스토어 없이 설치하는 앱이에요. 받은 뒤 알림을 눌러 설치하고, 처음 한 번 "출처를 알 수 없는 앱 설치"를 허용해 주세요. 앱은 크롬과 저장 공간이 따로라, 앱에서 Google 로그인 또는 기기 추가 코드로 이어서 쓰면 돼요.')}` : ''}
          ${isStandalone() ? note('지금은 설치형 웹 앱으로 쓰고 있어요.')
            : canInstall() ? html`<button data-action="install" class="btn btn-l btn-fill">웹 앱으로 설치</button>` : ''}`
      : isStandalone() ? note('설치된 앱으로 쓰고 있어요.')
      : canInstall() ? html`<button data-action="install" class="btn btn-l btn-brand">앱으로 설치</button>
          ${note('주소창 없이 넓게 쓰고, 홈 화면 아이콘으로 바로 열려요.')}`
      : isIOS() ? note('Safari 아래 공유 버튼 → "홈 화면에 추가"로 앱처럼 쓸 수 있어요.')
      : note('크롬 오른쪽 위 ⋮ → "앱 설치" 또는 "홈 화면에 추가 → 설치"로 앱처럼 쓸 수 있어요.')}
    <button data-action="screen-info" class="btn btn-l btn-line">화면 정보 (문제 신고용)</button>`;
}

// 위 칸의 버튼 동작. rerender: 상태가 바뀌면 칸을 다시 그림
export function appSectionActions(rerender) {
  return {
    'ui-scale': (el) => { saveUiScale(el.dataset.id); rerender(); },
    install: async () => {
      const r = await promptInstall();
      if (r === 'accepted') toast('설치했어요. 홈 화면의 앱 아이콘으로 열어 주세요.');
      rerender();
    },
    'get-apk': () => { location.href = APK_URL; },
    'get-apk-app': async () => {
      const u = appUpdateInfo();
      if (u.state === 'latest' && !await ask({ title: '앱을 다시 받을까요?', desc: `지금 최신 버전${u.version ? `(${u.version})` : ''}이라 업데이트가 필요하지 않아요.`, ok: '다시 받기', cancel: '닫기' })) return;
      if (u.state === 'unknown' && !await ask({ title: '앱을 받을까요?', desc: '최신 버전인지 아직 확인하지 못했어요.', ok: '받기', cancel: '닫기' })) return;
      openExternal(u.apk);
    },
    'keep-awake': async (el) => {
      const on = el.checked;
      const ok = await setKeepAwake(on);
      if (!ok) { setKeepAwake(!on); toast('이 앱 버전에서는 쓸 수 없어요. 앱을 업데이트해 주세요.', 'error'); }
      else toast(on ? '앱이 열려 있는 동안 화면이 켜져 있어요.' : '화면 켜두기를 껐어요.');
      rerender();
    },
    'screen-info': () => {
      const info = screenInfo();
      const text = Object.entries(info).map(([k, v]) => `${SCREEN_LABEL[k]}: ${v}`).join('\n');
      openSheet(html`
        <h3 class="text-headline font-semibold text-text mb-2">화면 정보</h3>
        <div class="p-3 rounded-12 bg-fill space-y-1.5 text-label2">
          ${Object.entries(info).map(([k, v]) => html`<div class="flex justify-between gap-3"><span class="text-text-2 flex-shrink-0">${SCREEN_LABEL[k]}</span><span class="tabular-nums text-text text-right">${v}</span></div>`)}
        </div>
        <button data-action="copy-info" class="btn btn-l btn-fill mt-3">${ic('copy', 18)}복사</button>
        <p class="text-label2 text-text-2 mt-2 break-keep">화면이 잘리거나 넘칠 때 이 화면을 캡처하거나 복사해서 보내 주세요.</p>`,
      (el) => delegate(el, { 'copy-info': () => copyText(text, '화면 정보') }));
    },
  };
}

// 홈의 ⚙: 앱 설정 창
export function openAppSettings({ hasTrips = false } = {}) {
  openSheet(html`<div id="app-settings"></div>`, (el) => {
    const box = el.querySelector('#app-settings');
    const draw = () => setHTML(box, html`
      <h3 class="text-headline font-semibold text-text mb-3">앱 설정</h3>
      <div class="space-y-3">${appSectionHtml({ showApk: hasTrips })}</div>`);
    draw();
    const off = delegate(el, appSectionActions(draw));
    window.addEventListener('app:update-info', draw);
    return () => { off(); window.removeEventListener('app:update-info', draw); };
  });
}
