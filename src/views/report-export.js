// =====================================================================
// 여행 결산 내보내기: 결산 이미지 · 지도 이미지 · 지출 내역(CSV)
//  이미지는 미리 본 뒤 저장. 그리는 코드는 누를 때 불러옴
// =====================================================================
import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { openSheet, toast } from '../components/ui.js';
import { settleData } from '../lib/ledger-data.js';
import { saveBlob, saveFile } from '../lib/images.js';
import { todayIn, dotDate } from '../lib/format.js';
import { ic } from '../lib/icon-html.js';
import { reportOf } from '../lib/report-model.js';
import { REPORT_THEMES, reportTheme, setReportTheme } from '../lib/report-theme.js';
import { reportPaperHtml } from './report-view.js';
import { isApp, APK_URL, openExternal } from '../lib/native.js';

export function openReportExport(store, { includePrepaid, onTheme }) {
  const st = { hideAmounts: false, hideMembers: false, busy: false, status: '', result: null, needApk: false,
    mapOpen: false, withOverview: true, split: false, includeVisits: true, info: null };
  let dead = false; let token = 0;
  const drop = () => { st.result?.images.forEach((i) => URL.revokeObjectURL(i.url)); st.result = null; };
  const stamp = () => todayIn(store.trip.timezone).replaceAll('-', '');
  const btn = (action, icon, title, desc) => html`<button data-action="${action}" ${st.busy ? 'disabled' : ''} class="w-full min-h-11 flex items-center gap-3 py-2.5 text-left disabled:opacity-50">
    ${ic(icon, 20, 'text-brand-text')}
    <span class="flex-1 min-w-0"><span class="block text-body2 text-text">${title}</span><span class="block text-caption1 text-text-2">${desc}</span></span>${ic('chevR', 16, 'text-text-3')}</button>`;
  const check = (key, label) => html`<label class="flex items-center gap-2 min-h-11 text-label1 text-text"><input type="checkbox" data-opt="${key}" ${st[key] ? 'checked' : ''} ${st.busy ? 'disabled' : ''} class="w-5 h-5 flex-shrink-0 accent-brand">${label}</label>`;

  const seg = (key, options) => html`<div class="flex gap-1 p-1 rounded-12 bg-fill">${options.map(([value, label]) => html`<button data-action="rx-seg" data-k="${key}" data-v="${value ? '1' : ''}" ${st.busy ? 'disabled' : ''} aria-pressed="${st[key] === value ? 'true' : 'false'}"
    class="touch-area flex-1 min-h-9 rounded-8 text-label2 ${st[key] === value ? 'bg-surface text-text font-semibold' : 'text-text-2'}">${label}</button>`)}</div>`;
  // 테마 고르기: 이 여행의 보고서를 작게 그려 예시로 보여줌
  const themes = () => {
    const model = reportOf(store, settleData(store), { includePrepaid, hideAmounts: st.hideAmounts, hideMembers: st.hideMembers });
    const cur = reportTheme();
    return html`<div class="grid grid-cols-3 gap-2 mb-2">${REPORT_THEMES.map(([k, label]) => html`<div class="relative min-w-0">
      <div class="h-40 overflow-hidden rounded-8 border-2 ${cur === k ? 'border-brand' : 'border-line-2'}" aria-hidden="true">
        <div class="pointer-events-none origin-top-left" style="width:300%;transform:scale(.3333)" inert>${reportPaperHtml(model, k)}</div></div>
      <p class="text-center text-label2 mt-1 ${cur === k ? 'text-brand-text font-semibold' : 'text-text-2'}">${label}</p>
      <button data-action="rx-theme" data-v="${k}" ${st.busy ? 'disabled' : ''} aria-label="${label} 테마" aria-pressed="${cur === k ? 'true' : 'false'}" class="absolute inset-0"></button></div>`)}</div>`;
  };
  // 지도 이미지 선택
  const mapOptions = () => {
    const info = st.info;
    const total = info ? info.dayCount + (st.withOverview ? 1 : 0) : 0;
    return html`<div class="py-3 space-y-2">
      <p class="label !mb-0">구성</p>${seg('withOverview', [[false, '날짜별만'], [true, '전체 요약 + 날짜별']])}
      <p class="label !mb-0">저장 방식</p>${seg('split', [[false, '긴 이미지 1장'], [true, '여러 장']])}
      ${info && st.split && total ? html`<p class="text-label2 text-text-2">${st.withOverview ? `전체 요약 1장 + 날짜별 ${info.dayCount}장 = ` : '날짜별 '}모두 ${total}장</p>` : ''}
      ${check('includeVisits', '다녀온 곳 포함 (지출이 없는 곳도 동선에 넣어요)')}
      <p class="text-label2 text-text-2">사전 결제는 빼요. 금액 숨기기는 위 선택을 따라요.</p>
      ${info?.excluded.length ? html`<details class="text-label2 text-caution-text">
        <summary class="cursor-pointer min-h-11 py-2">다녀온 시각이 여행 기간 밖인 곳 ${info.excluded.length}개는 빠져요. <b class="underline">보기</b></summary>
        <ul class="space-y-0.5 text-text-2">${info.excluded.map((x) => html`<li>${x.name} · ${dotDate(x.date)} ${x.time}</li>`)}</ul>
        <p class="mt-1">장소 상세의 [시각 수정]에서 고칠 수 있어요.</p></details>` : ''}
      <button data-action="rx-map-make" ${st.busy ? 'disabled' : ''} class="btn-primary">지도 이미지 만들기</button>
    </div>`;
  };

  // 날짜 수와 빠지는 곳은 만들기 전에 알려 줌
  async function refreshInfo() {
    const [{ collectMap }, { mapInput }] = await Promise.all([import('../lib/map-report.js'), import('../lib/report-image.js')]);
    const data = collectMap(mapInput(store, settleData(store), { includeVisits: st.includeVisits }));
    st.info = { dayCount: data.days.length, excluded: data.excluded };
    if (!dead) draw();
  }
  let draw = () => {};

  openSheet(html`<div id="rx-body"></div>`, (el) => {
    const body = $('#rx-body', el);
    draw = () => setHTML(body, html`
      <h3 class="text-headline font-semibold text-text mb-1">결산 내보내기</h3>
      <p class="text-label2 text-text-2 mb-2">결산 이미지는 사전 결제 ${includePrepaid ? '포함이에요' : '제외예요'}. CSV에는 모두 담겨요.</p>
      <p class="label">보고서 테마</p>
      ${themes()}
      <div class="flex flex-wrap gap-x-4">${check('hideAmounts', '금액 숨기기')}${check('hideMembers', '사람별 몫 빼기')}</div>
      <div class="divide-y divide-line-3">
        ${btn('rx-summary', 'image', '결산 이미지', '보고서 모양 · 총액, 항목 그래프, 날짜별, 큰 지출')}
        ${btn('rx-map', 'map', '지도 이미지', '많이 쓴 곳과 날짜별 동선')}
        ${st.mapOpen ? mapOptions() : ''}
        ${btn('rx-csv', 'doc', '지출 내역 CSV', '엑셀용. 금액 숨기기 · 몫 빼기는 적용되지 않아요')}
      </div>
      ${st.needApk ? html`<div class="mt-2 p-3 rounded-12 bg-fill-2 text-label2 text-caution-text">
        CSV 저장은 새 안드로이드 앱이 필요해요. 새 앱을 설치한 뒤 다시 눌러 주세요.
        <button data-action="rx-apk" class="btn btn-m btn-fill w-full mt-2">${ic('download', 16)}새 앱 받기</button></div>` : ''}
      ${st.status ? html`<p class="mt-2 text-label2 text-text-2" role="status">${st.status}</p>` : ''}
      ${st.result ? html`<div class="mt-2">
        ${st.result.notice ? html`<p class="mb-2 text-label2 text-caution-text">${st.result.notice}</p>` : ''}
        <button data-action="rx-save" class="btn-primary">이미지 저장${st.result.images.length > 1 ? ` (${st.result.images.length}장)` : ''}</button>
        ${st.result.images.map((i, n) => html`<img src="${i.url}" alt="만든 이미지 미리 보기 ${n + 1}" class="w-full mt-2 rounded-12 border border-line-2">`)}
      </div>` : ''}`);

    async function make(kind) {
      if (st.busy) return;
      const mine = ++token;
      drop();
      st.busy = true; st.needApk = false; st.status = '이미지를 만드는 중이에요…'; draw();
      try {
        const R = await import('../lib/report-image.js');
        const d = settleData(store);
        const opts = { includePrepaid, hideAmounts: st.hideAmounts, hideMembers: st.hideMembers };
        let out;
        if (kind === 'map') {
          const { snapshotMap } = await import('../components/map.js');
          out = await R.mapImages(store, d, { ...opts, withOverview: st.withOverview, split: st.split, includeVisits: st.includeVisits },
            { snapshot: snapshotMap, onStep: (i, n) => { if (!dead) { st.status = `지도를 그리는 중이에요… (${i}/${n})`; draw(); } } });
        } else {
          const one = await R.summaryImage(store, d, opts);
          out = { images: [{ blob: one.blob }], notice: one.notice };
        }
        if (dead || mine !== token) return;
        const base = `trip-${kind === 'map' ? 'map' : 'report'}-${stamp()}`;
        st.result = { notice: out.notice, images: out.images.map((i, n) => ({ blob: i.blob, url: URL.createObjectURL(i.blob),
          name: `${base}${out.images.length > 1 ? `-${n + 1}` : ''}.png` })) };
        st.status = '';
      } catch (err) {
        st.status = err.message === 'NO_PINS' ? '위치가 있는 지출이 없어요. 지출에 장소나 위치를 넣으면 지도를 만들 수 있어요.' : '이미지를 만들지 못했어요. 잠시 후 다시 해 주세요.';
        if (err.message !== 'NO_PINS') console.error(err);
      } finally {
        st.busy = false;
        if (!dead) draw();
      }
    }

    // files: [{ blob, name }]. 여러 장은 하나씩 (브라우저가 연속 내려받기를 막지 않게 간격을 둠)
    async function save(files, done, saver = saveBlob) {
      try {
        let where = null;
        for (const [i, f] of files.entries()) {
          if (i) await new Promise((r) => setTimeout(r, 400));
          where = await saver(f.blob, f.name);
        }
        toast(typeof done === 'function' ? done(where) : done);
      } catch (err) {
        if (err.message === 'APP_UPDATE_NEEDED') { st.needApk = true; draw(); return; }
        toast('저장하지 못했어요. 잠시 후 다시 해 주세요.', 'error');
        console.error(err);
      }
    }

    const onChange = (ev) => {
      const k = ev.target.dataset.opt;
      if (!k) return;
      st[k] = ev.target.checked;
      drop();                       // 옵션이 바뀌면 만든 이미지는 다시 만들어야 함
      draw();
      if (k === 'includeVisits') refreshInfo();
    };
    el.addEventListener('change', onChange);
    const off = delegate(el, {
      'rx-summary': () => make('summary'),
      'rx-map': () => { st.mapOpen = !st.mapOpen; draw(); if (st.mapOpen) refreshInfo(); },
      'rx-seg': (b) => { st[b.dataset.k] = !!b.dataset.v; drop(); draw(); },
      'rx-map-make': () => make('map'),
      'rx-theme': (b) => { setReportTheme(b.dataset.v); drop(); draw(); onTheme?.(); },
      'rx-save': () => {
        if (!st.result) return;
        const n = st.result.images.length;
        const count = n > 1 ? `${n}장을 ` : '';
        save(st.result.images, isApp() ? `사진 앨범(여행 폴더)에 ${count}저장했어요.` : `이미지 ${count}내려받았어요.`);
      },
      'rx-csv': async () => {
        const { expenseRows, toCsv } = await import('../lib/expense-csv.js');
        const d = settleData(store);
        if (!d.expenses.length) { toast('아직 지출이 없어요.', 'error'); return; }
        const csv = toCsv(expenseRows(d, { placeOf: (id) => store.get('places', id), nameOf: (id) => store.member(id)?.display_name || '(알 수 없음)' }));
        await save([{ blob: new Blob([csv], { type: 'text/csv;charset=utf-8' }), name: `trip-expenses-${stamp()}.csv` }],
          (where) => (where ? `${where}에 저장했어요.` : 'CSV 를 내려받았어요.'), saveFile);
      },
      'rx-apk': () => openExternal(APK_URL),
    });
    draw();
    return () => { dead = true; drop(); off(); el.removeEventListener('change', onChange); };
  });
}
