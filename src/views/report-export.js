// =====================================================================
// 여행 결산 내보내기: 결산 이미지 · 지도 이미지 · 지출 내역(CSV)
//  이미지는 미리 본 뒤 저장. 그리는 코드는 누를 때 불러옴
// =====================================================================
import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { openSheet, toast } from '../components/ui.js';
import { settleData } from '../lib/ledger-data.js';
import { saveBlob, saveFile } from '../lib/images.js';
import { todayIn } from '../lib/format.js';
import { isApp, APK_URL, openExternal } from '../lib/native.js';

export function openReportExport(store, { includePrepaid }) {
  const st = { hideAmounts: false, hideMembers: false, busy: false, status: '', result: null, needApk: false };
  let url = null; let dead = false; let token = 0;
  const drop = () => { if (url) URL.revokeObjectURL(url); url = null; st.result = null; };
  const stamp = () => todayIn(store.trip.timezone).replaceAll('-', '');
  const btn = (action, icon, title, desc) => html`<button data-action="${action}" ${st.busy ? 'disabled' : ''} class="w-full flex items-center gap-2.5 p-3 rounded-2xl bg-slate-800/80 border border-white/10 text-left disabled:opacity-50">
    <i class="fa-solid ${icon} text-neon-cyan w-5 text-center"></i>
    <span class="min-w-0"><span class="block text-xs font-bold text-white">${title}</span><span class="block text-[10px] text-slate-400">${desc}</span></span></button>`;
  const check = (key, label) => html`<label class="flex items-center gap-1.5 text-[11px] text-slate-200"><input type="checkbox" data-opt="${key}" ${st[key] ? 'checked' : ''} ${st.busy ? 'disabled' : ''} class="accent-cyan-400">${label}</label>`;

  openSheet(html`<div id="rx-body"></div>`, (el) => {
    const body = $('#rx-body', el);
    const draw = () => setHTML(body, html`
      <h3 class="text-base font-black text-white mb-1">결산 내보내기</h3>
      <p class="text-[11px] text-slate-400 mb-2">${includePrepaid ? '사전 결제 포함' : '사전 결제 제외'} (결산 화면의 선택을 따라요. CSV 는 모두 담아요.)</p>
      <div class="flex gap-4 mb-2">${check('hideAmounts', '금액 숨기기')}${check('hideMembers', '사람별 몫 빼기')}</div>
      <div class="space-y-1.5">
        ${btn('rx-summary', 'fa-chart-simple', '결산 이미지', '총액 · 사람별 · 항목별 · 날짜별 · 큰 지출')}
        ${btn('rx-map', 'fa-map-location-dot', '지도 이미지', '전체 + 확대 지도, 번호별 목록')}
        ${btn('rx-csv', 'fa-file-csv', '지출 내역 CSV', '엑셀용. 금액 숨기기 · 몫 빼기는 적용되지 않아요')}
      </div>
      ${st.needApk ? html`<div class="mt-2 p-3 rounded-2xl bg-amber-500/10 border border-amber-400/40 text-[11px] text-amber-100">
        CSV 저장은 새 안드로이드 앱이 필요해요. 새 앱을 설치한 뒤 다시 눌러 주세요.
        <button data-action="rx-apk" class="btn-ghost w-full mt-1.5"><i class="fa-solid fa-download mr-1"></i>새 앱 받기</button></div>` : ''}
      ${st.status ? html`<p class="mt-2 text-[11px] text-slate-300" role="status">${st.status}</p>` : ''}
      ${st.result ? html`<div class="mt-2">
        ${st.result.notice ? html`<p class="mb-1.5 text-[11px] text-amber-200">${st.result.notice}</p>` : ''}
        <button data-action="rx-save" class="btn-primary">이미지 저장</button>
        <img src="${url}" alt="만든 이미지 미리 보기" class="w-full mt-2 rounded-xl border border-white/10">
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
          out = await R.mapImage(store, d, opts, { snapshot: snapshotMap, onStep: (i, n) => { if (!dead) { st.status = `지도를 그리는 중이에요… (${i}/${n})`; draw(); } } });
        } else out = await R.summaryImage(store, d, opts);
        if (dead || mine !== token) return;
        url = URL.createObjectURL(out.blob);
        st.result = { ...out, name: `trip-${kind === 'map' ? 'map' : 'report'}-${stamp()}.png` };
        st.status = '';
      } catch (err) {
        st.status = err.message === 'NO_PINS' ? '위치가 있는 지출이 없어요. 지출에 장소나 위치를 넣으면 지도를 만들 수 있어요.' : '이미지를 만들지 못했어요. 잠시 후 다시 해 주세요.';
        if (err.message !== 'NO_PINS') console.error(err);
      } finally {
        st.busy = false;
        if (!dead) draw();
      }
    }

    async function save(blob, name, done, saver = saveBlob) {
      try {
        const where = await saver(blob, name);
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
    };
    el.addEventListener('change', onChange);
    const off = delegate(el, {
      'rx-summary': () => make('summary'),
      'rx-map': () => make('map'),
      'rx-save': () => st.result && save(st.result.blob, st.result.name, isApp() ? '사진 앨범(여행 폴더)에 저장했어요.' : '이미지를 내려받았어요.'),
      'rx-csv': async () => {
        const { expenseRows, toCsv } = await import('../lib/expense-csv.js');
        const d = settleData(store);
        if (!d.expenses.length) { toast('아직 지출이 없어요.', 'error'); return; }
        const csv = toCsv(expenseRows(d, { placeOf: (id) => store.get('places', id), nameOf: (id) => store.member(id)?.display_name || '(알 수 없음)' }));
        await save(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `trip-expenses-${stamp()}.csv`,
          (where) => (where ? `${where}에 저장했어요.` : 'CSV 를 내려받았어요.'), saveFile);
      },
      'rx-apk': () => openExternal(APK_URL),
    });
    draw();
    return () => { dead = true; drop(); off(); el.removeEventListener('change', onChange); };
  });
}
