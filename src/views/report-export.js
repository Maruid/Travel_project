// =====================================================================
// 여행 결산 내보내기: 결산 이미지 · 지도 이미지 · 지출 내역(CSV)
//  이미지는 미리 본 뒤 저장. 그리는 코드는 누를 때 불러옴
// =====================================================================
import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { openSheet, toast } from '../components/ui.js';
import { settleData } from '../lib/ledger-data.js';
import { saveBlob, saveFile } from '../lib/images.js';
import { todayIn, dayLabel } from '../lib/format.js';
import { isApp, APK_URL, openExternal } from '../lib/native.js';

export function openReportExport(store, { includePrepaid }) {
  const st = { hideAmounts: false, hideMembers: false, busy: false, status: '', result: null, needApk: false,
    mapOpen: false, withOverview: true, split: false, includeVisits: true, info: null };
  let dead = false; let token = 0;
  const drop = () => { st.result?.images.forEach((i) => URL.revokeObjectURL(i.url)); st.result = null; };
  const stamp = () => todayIn(store.trip.timezone).replaceAll('-', '');
  const btn = (action, icon, title, desc) => html`<button data-action="${action}" ${st.busy ? 'disabled' : ''} class="w-full flex items-center gap-2.5 p-3 rounded-2xl bg-field/80 border border-line/10 text-left disabled:opacity-50">
    <i class="fa-solid ${icon} text-brand w-5 text-center"></i>
    <span class="min-w-0"><span class="block text-xs font-bold text-strong">${title}</span><span class="block text-[10px] text-muted">${desc}</span></span></button>`;
  const check = (key, label) => html`<label class="flex items-center gap-1.5 text-[11px] text-body"><input type="checkbox" data-opt="${key}" ${st[key] ? 'checked' : ''} ${st.busy ? 'disabled' : ''} class="accent-brand-check">${label}</label>`;

  const seg = (key, options) => html`<div class="flex gap-1 p-1 rounded-xl bg-page/60">${options.map(([value, label]) => html`<button data-action="rx-seg" data-k="${key}" data-v="${value ? '1' : ''}" ${st.busy ? 'disabled' : ''} aria-pressed="${st[key] === value ? 'true' : 'false'}"
    class="flex-1 min-h-10 rounded-lg text-xs font-bold ${st[key] === value ? 'bg-brand text-on-brand' : 'text-muted'}">${label}</button>`)}</div>`;
  // 지도 이미지 선택
  const mapOptions = () => {
    const info = st.info;
    const total = info ? info.dayCount + (st.withOverview ? 1 : 0) : 0;
    return html`<div class="mt-2 p-3 rounded-2xl bg-field/50 border border-line/10 space-y-2">
      <p class="text-[11px] font-bold text-soft">구성</p>${seg('withOverview', [[false, '날짜별만'], [true, '전체 요약 + 날짜별']])}
      <p class="text-[11px] font-bold text-soft">저장 방식</p>${seg('split', [[false, '긴 이미지 1장'], [true, '여러 장']])}
      ${info && st.split && total ? html`<p class="text-[10px] text-muted">${st.withOverview ? `전체 요약 1장 + 날짜별 ${info.dayCount}장 = ` : '날짜별 '}모두 ${total}장</p>` : ''}
      ${check('includeVisits', '다녀온 곳 포함 (지출이 없는 곳도 동선에 넣어요)')}
      <p class="text-[10px] text-faint">사전 결제는 빼요. 금액 숨기기는 위 선택을 따라요.</p>
      ${info?.excluded.length ? html`<details class="p-2 rounded-xl bg-warn-500/10 border border-warn-400/40 text-[11px] text-warn-100">
        <summary class="cursor-pointer">다녀온 시각이 여행 기간 밖인 곳 ${info.excluded.length}개는 빠져요. <b class="underline">보기</b></summary>
        <ul class="mt-1 space-y-0.5">${info.excluded.map((x) => html`<li>${x.name} · ${dayLabel(x.date)} ${x.time}</li>`)}</ul>
        <p class="mt-1">장소 상세의 [시각 수정]에서 고칠 수 있어요.</p></details>` : ''}
      <button data-action="rx-map-make" ${st.busy ? 'disabled' : ''} class="btn-primary disabled:opacity-50">지도 이미지 만들기</button>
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
      <h3 class="text-base font-black text-strong mb-1">결산 내보내기</h3>
      <p class="text-[11px] text-muted mb-2">결산 이미지: ${includePrepaid ? '사전 결제 포함' : '사전 결제 제외'} (결산 화면의 선택을 따라요. CSV 는 모두 담아요.)</p>
      <div class="flex gap-4 mb-2">${check('hideAmounts', '금액 숨기기')}${check('hideMembers', '사람별 몫 빼기')}</div>
      <div class="space-y-1.5">
        ${btn('rx-summary', 'fa-chart-simple', '결산 이미지', '보고서 모양 · 총액, 항목 그래프, 날짜별, 큰 지출')}
        ${btn('rx-map', 'fa-map-location-dot', '지도 이미지', '많이 쓴 곳과 날짜별 동선')}
        ${st.mapOpen ? mapOptions() : ''}
        ${btn('rx-csv', 'fa-file-csv', '지출 내역 CSV', '엑셀용. 금액 숨기기 · 몫 빼기는 적용되지 않아요')}
      </div>
      ${st.needApk ? html`<div class="mt-2 p-3 rounded-2xl bg-warn-500/10 border border-warn-400/40 text-[11px] text-warn-100">
        CSV 저장은 새 안드로이드 앱이 필요해요. 새 앱을 설치한 뒤 다시 눌러 주세요.
        <button data-action="rx-apk" class="btn-ghost w-full mt-1.5"><i class="fa-solid fa-download mr-1"></i>새 앱 받기</button></div>` : ''}
      ${st.status ? html`<p class="mt-2 text-[11px] text-soft" role="status">${st.status}</p>` : ''}
      ${st.result ? html`<div class="mt-2">
        ${st.result.notice ? html`<p class="mb-1.5 text-[11px] text-warn-200">${st.result.notice}</p>` : ''}
        <button data-action="rx-save" class="btn-primary">이미지 저장${st.result.images.length > 1 ? ` (${st.result.images.length}장)` : ''}</button>
        ${st.result.images.map((i, n) => html`<img src="${i.url}" alt="만든 이미지 미리 보기 ${n + 1}" class="w-full mt-2 rounded-xl border border-line/10">`)}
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
