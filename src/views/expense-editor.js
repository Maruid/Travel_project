// =====================================================================
// 지출 입력 · 수정 창
//  - 자주 쓰는 것(금액 · 사용처 · 항목 · 어디서 · 누구 몫)만 펼치고, 날짜 · 위치 · 메모는 접어 둠
//  - 나눠 적기: 결제 1건 안에 사람별 개인 금액, 나머지는 함께 쓴 금액 (migration_020)
//  - 수정은 바뀐 칸만 저장 (lib/patch.js)
// =====================================================================
import { html, setHTML, delegate, formValues, $ } from '../lib/dom.js';
import { openSheet, closeSheet, toast, removeWithUndo } from '../components/ui.js';
import { openPicker, placeItem } from '../components/picker.js';
import { money, todayIn, shortTime, dayLabel } from '../lib/format.js';
import { EXPENSE_CATS, CAT_ICON } from '../lib/expense-view.js';
import { getPrefStr, setPrefStr } from '../lib/prefs.js';
import { color } from '../lib/safe.js';
import { currencyOptions, unitOf, moneyProfile } from '../lib/currency.js';
import { keypadHtml, bindKeypad } from '../components/keypad.js';
import { pressExpr, cleanExpr, evalExpr, hasOp, exprText, numToExpr, fmtNum } from '../lib/fx-keys.js';
import { validParts, isFundExpense } from '../lib/settle.js';
import { buildParts, splitPayment } from '../lib/ledger.js';
import { changedFields, sameValue } from '../lib/patch.js';
import { isPool, walletsOf, hasV20, hasV21 } from '../lib/ledger-data.js';
import { REFUND_COUNTRIES, countryOf, expectedRefund, refundReceived } from '../lib/refund.js';
import { openRefundReceive } from './refund-receive.js';

const METHODS = { card: '카드', cash: '현금', other: '기타' };
const WALLET_ICON = { card: 'fa-credit-card', cash: 'fa-money-bill-wave' };
const chipCls = (on) => `h-8 px-2.5 rounded-lg border text-[11px] font-bold whitespace-nowrap flex items-center gap-1 ${on
  ? 'bg-brand/15 text-brand border-brand/50' : 'bg-field text-soft border-line/10'}`;
const chips = (name, list, cur) => html`<div class="flex flex-wrap gap-1.5">${list.map(([v, label, ic]) => html`
  <button type="button" data-chip="${name}" data-v="${v}" class="${chipCls(v === cur)}">${ic ? html`<i class="fa-solid ${ic} text-[10px]"></i>` : ''}${label}</button>`)}</div>`;

// opts.prepaid: 사전 결제로 새로 (내 통화 · 개인 돈) · opts.prefill: 이동편 · 숙소에서 열 때 채울 값
// opts.fromPlace: 장소 상세의 [지금 경비 넣기] — 사용처를 고쳐 적어도 연결 유지, 저장하면 '다녀옴'
export function openExpenseEditor(store, id, { prepaid = false, prefill = {}, fromPlace = null } = {}) {
  const b = store.budget || {};
  const e = id ? store.get('expenses', id) : prepaid ? {
    spent_date: todayIn(store.trip.timezone), spent_time: null,
    currency: b.home_currency || b.local_currency, method: 'card', category: '교통',
    paid_by: store.me?.id, prepaid: true, ...prefill,
  } : {
    spent_date: todayIn(store.trip.timezone), spent_time: new Date().toTimeString().slice(0, 5),
    currency: b.local_currency, method: 'card', category: '음식', paid_by: store.me?.id, ...prefill,
  };
  if (!e) return;
  const ready = 'money_mode' in b;      // migration_018
  const v20 = hasV20(store);            // migration_020 (나눠 적기 · 정산 끝남 · 위치)
  const members = store.activeMembers();
  const ids = members.map((m) => m.id);
  const places = store.list('places');
  const pool = isPool(store);
  const wallets = pool ? walletsOf(store) : [];
  const lastKey = `budget:lastSource:${store.tripId}`;
  const oldParts = validParts(e);
  const v21 = hasV21(store);            // migration_021 (택스리펀 · 모은 여행비)
  const countryKey = `refund:country:${store.tripId}`;
  const savedCountry = REFUND_COUNTRIES.find((c) => c.code === getPrefStr(countryKey) && c.currency === e.currency);
  const startCountry = savedCountry || countryOf(e.currency)
    || REFUND_COUNTRIES.find((c) => c.currency === e.currency && c.rates.includes(Number(e.refund_rate))) || null;

  const st = {
    prepaid: !!e.prepaid,
    category: e.category || '기타',
    source: isFundExpense(e) ? 'fund' : id ? (e.wallet_id || 'me') : e.prepaid ? 'me' : (getPrefStr(lastKey) || (wallets[0]?.id ?? 'me')),
    refund: { on: Number(e.refund_rate) > 0, country: startCountry?.code || '', rate: e.refund_rate ? String(Number(e.refund_rate)) : '',
      base: e.refund_base ? String(Number(e.refund_base)) : '', to: e.refund_to || '' },
    method: e.method || 'card',
    paidBy: e.paid_by || store.me?.id || ids[0],
    split: new Set(e.split_with?.length ? e.split_with : ids),
    multi: false, pays: {},   // 여러 지갑으로 낸 경우: source → 금액
    // 금액 칸의 + − 계산식: 'amount' 또는 'own:멤버' → "1200+350" (저장은 합계만)
    exprs: { amount: numToExpr(e.amount), ...Object.fromEntries((oldParts?.own || []).map(([mid, v]) => [`own:${mid}`, numToExpr(v)])) },
    parts: !!oldParts,
    own: Object.fromEntries(oldParts?.own || []),
    loc: { place_id: e.place_id || null, lat: e.lat ?? null, lng: e.lng ?? null, loc_name: e.loc_name || null, touched: !!fromPlace },
  };
  if (st.source !== 'me' && !(v21 && st.source === 'fund') && !wallets.some((w) => w.id === st.source)) st.source = wallets[0]?.id ?? 'me';

  const nameOf = (mid) => members.find((m) => m.id === mid)?.display_name || '?';
  const walletSources = wallets.map((w) => [w.id, w.personal && w.holder && w.holder !== store.me?.id ? `${w.name} (${nameOf(w.holder)})` : w.name,
    w.personal ? 'fa-user-tag' : WALLET_ICON[w.kind]]);
  // 사전 결제는 지갑으로 내지 않음 (개인 돈 또는 모은 여행비)
  const sources = () => [...(st.prepaid ? [] : walletSources), ['me', '개인 돈', 'fa-user'],
    ...(v21 ? [['fund', '모은 여행비', 'fa-piggy-bank']] : [])];
  const srcShown = () => sources().length > 1;
  const cats = EXPENSE_CATS.includes(st.category) ? EXPENSE_CATS : [...EXPENSE_CATS, st.category];

  openSheet(html`
    <h3 class="text-base font-black text-strong mb-2">${id ? (st.prepaid ? '사전 결제 수정' : '지출 수정') : st.prepaid ? '사전 결제' : '새 지출'}</h3>
    <form id="exp-form" class="space-y-2.5">
      <div data-calc-box>
        <div class="flex gap-2">
          <input data-calc="amount" type="text" inputmode="none" autocomplete="off" class="input flex-1 min-w-0 !text-2xl font-black font-mono" placeholder="금액" value="${exprText(st.exprs.amount, false)}">
          <input type="hidden" name="amount" value="${e.amount ?? ''}">
          <select name="currency" class="input !w-28">${currencyOptions(e.currency, [b.local_currency, b.home_currency], b.local_currency)
            .map((o) => html`<option value="${o.code}" ${o.selected ? 'selected' : ''}>${o.short}</option>`)}</select>
        </div>
        <p data-calc-sum="amount" class="hidden text-right text-[13px] font-bold font-mono text-brand mt-1"></p>
      </div>
      <div><input name="place_name" class="input" required maxlength="100" list="place-names" placeholder="사용처 *" value="${e.place_name || ''}">
        <datalist id="place-names">${places.map((p) => html`<option value="${p.name}">`)}</datalist></div>
      <div id="x-cat"></div>
      <div id="x-src-box"><span class="label">어디서 냈나</span><div id="x-src"></div></div>
      <div id="x-payer"></div>
      <div id="x-share"></div>
      ${v21 ? html`<div id="x-refund"></div>` : ''}

      <details ${id ? 'open' : ''}><summary class="label cursor-pointer">날짜 · 시간 <span class="font-mono text-body">${dayLabel(e.spent_date)} ${shortTime(e.spent_time)}</span> <i class="fa-solid fa-chevron-down text-[9px] ml-1"></i></summary>
        <div class="grid grid-cols-2 gap-2 pt-1">
          <input type="date" name="spent_date" class="input" required value="${e.spent_date}">
          <input type="time" name="spent_time" class="input" value="${shortTime(e.spent_time)}">
        </div></details>
      ${v20 ? html`<div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="label !mb-0 w-full truncate"><i class="fa-solid fa-location-dot mr-1"></i><span id="x-loc-text"></span></span>
          <button type="button" data-action="loc-place" class="btn-ghost !py-1">장소</button>
          <button type="button" data-action="loc-link" class="btn-ghost !py-1">링크</button>
          <button type="button" data-action="loc-here" class="btn-ghost !py-1">현재</button>
          <button type="button" data-action="loc-map" class="btn-ghost !py-1">지도</button>
          <button type="button" data-action="loc-clear" class="btn-ghost !py-1 text-muted" title="위치 지우기"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div id="x-link-box" class="hidden flex gap-1.5 mt-1.5"><input id="x-link" class="input" placeholder="구글 맵 링크 붙여넣기"><button type="button" data-action="loc-link-go" class="btn-ghost flex-shrink-0">확인</button></div>
        <div id="x-map" class="hidden relative z-0 isolate h-64 mt-1.5 rounded-xl overflow-hidden border border-line/10"></div>
        <p id="x-map-note" class="hidden text-[10px] text-faint mt-1"></p>
      </div>` : ''}
      <details ${e.note ? 'open' : ''}><summary class="label cursor-pointer">메모 <i class="fa-solid fa-chevron-down text-[9px] ml-1"></i></summary>
        <input name="note" class="input mt-1" maxlength="200" value="${e.note || ''}"></details>
      ${ready ? html`<label class="flex items-center gap-2 text-[11px] text-prepaid-200">
        <input type="checkbox" name="prepaid" ${st.prepaid ? 'checked' : ''} class="accent-prepaid-400">사전 결제 (여행 전에 낸 돈)</label>` : ''}
      ${v20 && id ? html`<label id="x-settled-box" class="flex items-center gap-2 text-[11px] text-ok-200">
        <input type="checkbox" name="settled" ${e.settled_at ? 'checked' : ''} class="accent-ok-400">정산 끝남 (정산 계산에서 빼요)</label>` : ''}

      <div class="sticky bottom-0 z-10 py-1"><button class="btn-primary">${id ? '수정 저장' : '저장'}</button></div>
      ${id ? html`<button type="button" data-action="delete" class="w-full py-2.5 rounded-xl bg-danger-500/10 text-danger-300 border border-danger-500/30 text-xs font-bold">삭제</button>` : ''}
    </form>`, (el) => {
    const form = $('#exp-form', el);
    const total = () => Number(form.elements.amount.value) || 0;
    const unit = () => unitOf(form.elements.currency.value) ?? form.elements.currency.value;
    const isMulti = () => srcShown() && st.multi;
    const usingWallet = () => !st.prepaid && !st.multi && wallets.some((w) => w.id === st.source);
    const usingFund = () => v21 && !st.multi && st.source === 'fund';
    // 개인 돈이 섞였는지 (결제자 · 수단 칸을 보여줄지)
    const needsPayer = () => (isMulti() ? Number(st.pays.me) > 0 : !usingWallet() && !usingFund());
    // "나만" 판단 기준: 개인 돈이면 결제자, 개인 지갑이면 주인
    const draw = {
      cat: () => setHTML($('#x-cat', el), chips('category', cats.map((c) => [c, c, CAT_ICON[c]]), st.category)),
      src: () => {
        $('#x-src-box', el).classList.toggle('hidden', !srcShown());
        setHTML($('#x-src', el), html`${st.multi ? html`<div class="p-2.5 rounded-xl bg-page/60 border border-line/10 space-y-1.5">
            ${sources().map(([v, label]) => html`<div class="flex items-center gap-2">
              <span class="w-24 text-[11px] truncate text-body">${label}</span>
              <input data-pay="${v}" type="number" min="0" step="any" inputmode="decimal" class="input font-mono !py-1.5" value="${st.pays[v] ?? ''}">
              <button type="button" data-rest="${v}" class="btn-ghost !py-1 flex-shrink-0">나머지</button></div>`)}
            <p id="x-pay-note" class="text-[11px]"></p>
            <p class="text-[10px] text-faint">저장하면 지갑마다 지출이 한 건씩 생겨요. 고칠 때는 각각 고쳐요.</p></div>`
          : chips('source', sources(), st.source)}
          ${usingFund() ? html`<p class="text-[10px] text-info-200 mt-1">함께 모은 돈에서 낸 것으로 계산해요. 누가 따로 낸 것으로 치지 않아요.</p>` : ''}
          <button type="button" data-multi class="mt-1.5 text-[11px] text-brand">${st.multi ? '한 곳에서 냈어요' : '+ 여러 지갑으로 나눠 냈어요'}</button>`);
        $('#x-settled-box', el)?.classList.toggle('hidden', usingWallet() || usingFund() || isMulti());
        payNote();
      },
      payer: () => setHTML($('#x-payer', el), !needsPayer() ? html`` : html`<div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div><span class="label">결제자</span>${chips('paidBy', members.map((m) => [m.id, m.display_name]), st.paidBy)}</div>
        <div><span class="label">수단</span>${chips('method', Object.entries(METHODS), st.method)}</div></div>`),
      share: () => {
        if (members.length < 2) return setHTML($('#x-share', el), html``);
        const all = !st.parts && st.split.size === ids.length;
        setHTML($('#x-share', el), html`<span class="label">누구 몫</span>
          <div class="flex flex-wrap gap-1.5">
            <button type="button" data-share="all" class="${chipCls(all)}">모두</button>
            ${members.map((m) => html`<button type="button" data-share="${m.id}" class="${chipCls(!st.parts && !all && st.split.has(m.id))}" ${!st.parts && !all && st.split.has(m.id) ? '' : 'data-ink'} style="${!st.parts && !all && st.split.has(m.id) ? '' : `--ink:${color(m.color, 'var(--color-member-chip-fallback)')}`}">${m.display_name}</button>`)}
            ${v20 ? html`<button type="button" data-share="parts" class="${chipCls(st.parts)}"><i class="fa-solid fa-scissors text-[10px]"></i>나눠 적기</button>` : ''}
          </div>
          ${st.parts ? html`<div class="mt-2 p-2.5 rounded-xl bg-page/60 border border-line/10 space-y-1.5">
            <p class="text-[10px] text-muted">개인 몫만 적으면 남는 금액은 함께 쓴 돈이에요.</p>
            ${members.map((m) => html`<div data-calc-box><div class="flex items-center gap-2">
              <span class="w-20 flex-shrink-0 text-[11px] truncate" data-ink style="--ink:${color(m.color, 'var(--color-member-fallback)')}">${m.display_name} 개인</span>
              <input data-calc="own:${m.id}" type="text" inputmode="none" autocomplete="off" class="input min-w-0 font-mono !py-1.5" value="${exprText(st.exprs[`own:${m.id}`] || '', false)}"></div>
              <p data-calc-sum="own:${m.id}" class="hidden text-right text-[11px] font-bold font-mono text-brand mt-0.5"></p></div>`)}
            <p id="x-parts-note" class="text-[11px]"></p></div>`
            : st.split.size < ids.length && st.split.size > 1 ? html`<p class="text-[10px] text-faint mt-1">${[...st.split].map(nameOf).join(' · ')} 이 나눠요.</p>` : ''}`);
        ids.forEach((mid) => drawSum(`own:${mid}`));
        partsNote();
      },
      loc: () => {
        const t = $('#x-loc-text', el);
        if (!t) return;
        const pl = st.loc.place_id ? store.get('places', st.loc.place_id) : null;
        t.textContent = st.loc.lat != null ? st.loc.loc_name || '지정한 위치' : pl ? pl.name : '위치 없음';
      },
    };
    function payNote() {
      const n = $('#x-pay-note', el);
      if (!n) return;
      const r = splitPayment(total(), Object.entries(st.pays));
      n.className = `text-[11px] ${r.error ? 'text-warn-300' : 'text-ok-300'}`;
      n.textContent = r.error || '결제 금액과 합이 맞아요.';
    }
    function partsNote() {
      const n = $('#x-parts-note', el);
      if (!n) return;
      const r = buildParts(total(), st.own);
      const used = Object.values(st.own).reduce((s, v) => s + (Number(v) || 0), 0);
      n.className = `text-[11px] ${r.error ? 'text-warn-300' : 'text-ok-300'}`;
      n.textContent = r.error || `함께 쓴 돈 ${(total() - used).toLocaleString('ko-KR')}${unit()}`;
    }
    // ---------- 금액 키패드 (+ −) ----------
    //  금액 칸은 폰 키보드를 띄우지 않고(inputmode=none) 칸 아래 키패드를 씀. PC 키보드로 치거나 붙여넣는 것도 됨
    let pad = null;     // { key, node }
    const profile = () => moneyProfile(form.elements.currency.value, Number(b.rate) || 0);
    const calcInput = (key) => el.querySelector(`[data-calc="${key}"]`);
    function drawSum(key) {
      const n = el.querySelector(`[data-calc-sum="${key}"]`);
      if (!n) return;
      const x = st.exprs[key] || '';
      n.classList.toggle('hidden', !hasOp(x));
      n.textContent = hasOp(x) ? `= ${fmtNum(evalExpr(x))}${unit()}` : '';
    }
    function setExpr(key, x) {
      st.exprs[key] = x;
      const input = calcInput(key);
      if (input) {
        input.value = exprText(x, false);
        input.scrollLeft = input.scrollWidth;
      }
      const value = x ? String(evalExpr(x)) : '';
      drawSum(key);
      if (key === 'amount') {
        form.elements.amount.value = value;
        refundNote(); partsNote(); payNote();
      } else {
        st.own[key.slice(4)] = value;
        partsNote();
      }
    }
    function closePad() {
      pad?.node.remove();
      pad = null;
    }
    function drawPad() {
      if (pad) setHTML(pad.node, html`${keypadHtml(profile())}
        <button type="button" data-pad-done class="w-full mt-1.5 py-2 rounded-xl bg-field text-brand text-xs font-bold">입력 완료</button>`);
    }
    function openPad(input) {
      const key = input.dataset.calc;
      if (pad?.key === key && pad.node.isConnected) return;
      closePad();
      const node = document.createElement('div');
      node.className = 'mt-1.5 p-2 rounded-2xl bg-page/60 border border-line/10 touch-none scroll-mb-20';
      input.closest('[data-calc-box]').append(node);
      pad = { key, node };
      drawPad();
      node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    const offKeys = bindKeypad(el, (k) => {
      if (!pad) return;
      setExpr(pad.key, pressExpr(st.exprs[pad.key] || '', k, { dec: profile().dec }));
    });
    const onFocus = (ev) => {
      if (ev.target.dataset.calc) openPad(ev.target);
      else if (ev.target.matches('input, select, textarea')) closePad();
    };
    el.addEventListener('focusin', onFocus);

    // ---------- 택스리펀 ----------
    const draft = () => ({ amount: total(), currency: form.elements.currency.value, refund_rate: st.refund.rate, refund_base: st.refund.base });
    const isRecommended = () => !!REFUND_COUNTRIES.find((c) => c.code === st.refund.country)?.rates.includes(Number(st.refund.rate));
    function pickCountry(code) {
      st.refund.country = code;
      const c = REFUND_COUNTRIES.find((x) => x.code === code);
      if (c) st.refund.rate = String(c.rates[0]);
      drawRefund();
    }
    function refundNote() {
      const n = $('#x-ref-note', el);
      if (!n) return;
      $('#x-ref-badge', el).classList.toggle('hidden', !isRecommended());
      const v = expectedRefund(draft());
      const over = Number(st.refund.base) > total() && total() > 0;
      n.textContent = over ? '대상 금액이 결제액보다 커서 결제액으로 계산해요.' : v > 0 ? `예상 환급 약 ${money(v, form.elements.currency.value)}` : '금액과 세율을 넣으면 예상액이 보여요.';
    }
    function drawRefund() {
      const box = $('#x-refund', el);
      if (!box) return;
      const r = st.refund;
      const c = REFUND_COUNTRIES.find((x) => x.code === r.country);
      const got = refundReceived(e);
      setHTML(box, html`<label class="flex items-center gap-2 text-[11px] text-warn-200">
          <input type="checkbox" data-refund="on" ${r.on ? 'checked' : ''} class="accent-warn-400">택스리펀 대상</label>
        ${r.on ? html`<div class="mt-1.5 p-2.5 rounded-xl bg-page/60 border border-line/10 space-y-1.5">
          <div class="grid grid-cols-2 gap-2">
            <select data-refund="country" class="input !py-1.5"><option value="">나라 직접 입력</option>
              ${REFUND_COUNTRIES.map((x) => html`<option value="${x.code}" ${x.code === r.country ? 'selected' : ''}>${x.name}</option>`)}</select>
            <div class="flex items-center gap-1"><input data-refund="rate" type="number" min="0" max="50" step="any" inputmode="decimal" class="input font-mono !py-1.5" placeholder="세율" value="${r.rate}"><span class="text-xs text-soft">%</span>
              <span id="x-ref-badge" class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-warn-400/20 text-warn-200 whitespace-nowrap">추천값</span></div>
          </div>
          ${c && c.rates.length > 1 ? html`<div class="flex gap-1.5">${c.rates.map((v) => html`<button type="button" data-refund-rate="${v}" class="${chipCls(Number(r.rate) === v)}">${v}%</button>`)}</div>` : ''}
          <p class="text-[10px] text-faint">${c ? `${c.name} 표준 세율이에요${c.note ? ` · ${c.note}` : ''}. 가게 · 품목에 따라 다를 수 있어요.` : '나라를 고르면 추천 세율이 들어가요.'}</p>
          <input data-refund="base" type="number" min="0" step="any" inputmode="decimal" class="input font-mono !py-1.5" placeholder="대상 금액 (세금 포함, 비우면 결제액 전부)" value="${r.base}">
          <p id="x-ref-note" class="text-[11px] font-bold text-warn-200"></p>
          ${got ? html`<p class="text-[11px] text-ok-300">받음 ${money(e.refund_got, e.refund_currency || e.currency)} · ${nameOf(e.refund_to)}${e.refund_date ? ` · ${dayLabel(e.refund_date)}` : ''}</p>` : ''}
          ${got ? '' : html`<div class="flex flex-wrap items-center gap-1.5"><span class="text-[10px] text-muted">받을 사람</span>
            ${members.map((m) => html`<button type="button" data-refund-to="${m.id}" class="${chipCls(r.to === m.id)}">${m.display_name}</button>`)}</div>`}
          <button type="button" data-action="refund-receive" class="btn-ghost w-full">${got ? '받은 금액 고치기' : id ? '저장하고 받은 금액 입력' : '저장하고 바로 받음 입력'}</button>
        </div>` : ''}`);
      refundNote();
    }
    const onRefund = (ev) => {
      const k = ev.target.dataset.refund;
      if (!k) return;
      if (k === 'on') {
        st.refund.on = ev.target.checked;
        if (st.refund.on && !st.refund.rate) {
          const c = REFUND_COUNTRIES.find((x) => x.code === st.refund.country) || countryOf(form.elements.currency.value);
          if (c) { st.refund.country = c.code; st.refund.rate = String(c.rates[0]); }
        }
        drawRefund();
      } else if (k === 'country') pickCountry(ev.target.value);
    };
    el.addEventListener('change', onRefund);

    Object.values(draw).forEach((f) => f());
    drawSum('amount');
    drawRefund();
    let thenReceive = false;

    let miniMap = null; let pin = null;
    async function showMap() {
      const box = $('#x-map', el);
      box.classList.remove('hidden');
      if (miniMap) return;
      const { createMap, draggablePin, addLandmarks } = await import('../components/map.js');
      if (!box.isConnected) return;
      const pl = st.loc.place_id ? store.get('places', st.loc.place_id) : null;
      const near = st.loc.lat != null ? st.loc : pl?.lat != null ? pl : places.find((p) => p.is_anchor && p.lat != null) || places.find((p) => p.lat != null);
      miniMap = createMap(box, { center: near ? [near.lat, near.lng] : [35.68, 139.76], zoom: near ? 15 : 4 });
      const put = (lat, lng) => {
        if (!pin) pin = draggablePin(miniMap, [lat, lng], (ll) => setLoc({ lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), loc_name: null }));
        else pin.setLatLng([lat, lng]);
      };
      if (st.loc.lat != null) put(st.loc.lat, st.loc.lng);
      // 장소 탭에 저장한 명소 · 기준점 이름을 참고용으로 띄움
      const marks = places.filter((p) => p.lat != null && p.lng != null && (p.is_anchor || store.category(p.category_id)?.kind === 'spot'))
        .map((p) => ({ name: p.name, lat: p.lat, lng: p.lng, anchor: !!p.is_anchor }));
      if (marks.length) addLandmarks(miniMap, marks);
      const note = $('#x-map-note', el);
      note.textContent = marks.length ? '보라색은 저장한 명소, 주황색은 기준점이에요. 지도를 눌러 위치를 찍어요.'
        : '장소 탭에 명소 카테고리나 기준점을 저장하면 지도에 이름이 보여요.';
      note.classList.remove('hidden');
      miniMap.on('click', (ev) => { const lat = +ev.latlng.lat.toFixed(6); const lng = +ev.latlng.lng.toFixed(6); put(lat, lng); setLoc({ lat, lng, loc_name: null }); });
      setTimeout(() => miniMap?.invalidateSize(), 300);
    }
    function setLoc(next) { Object.assign(st.loc, next, { touched: true }); draw.loc(); }

    const onClick = (ev) => {
      // 금액 칸을 누르면 키패드, [입력 완료]나 다른 버튼을 누르면 닫음
      if (ev.target.dataset.calc) { openPad(ev.target); return; }
      if (ev.target.closest('[data-pad-done]')) { closePad(); document.activeElement?.blur(); return; }
      if (pad && !pad.node.contains(ev.target) && ev.target.isConnected && ev.target.closest('button, summary, label')) closePad();
      const rr = ev.target.closest('[data-refund-rate]');
      if (rr) { st.refund.rate = rr.dataset.refundRate; drawRefund(); return; }
      const rto = ev.target.closest('[data-refund-to]');
      if (rto) { st.refund.to = st.refund.to === rto.dataset.refundTo ? '' : rto.dataset.refundTo; drawRefund(); return; }
      if (ev.target.closest('[data-multi]')) {
        st.multi = !st.multi;
        if (st.multi && !Object.keys(st.pays).length && st.source) st.pays = { [st.source]: '' };
        draw.src(); draw.payer(); return;
      }
      const rest = ev.target.closest('[data-rest]');
      if (rest) {
        const key = rest.dataset.rest;
        const others = Object.entries(st.pays).reduce((s, [k, v]) => s + (k === key ? 0 : Number(v) || 0), 0);
        st.pays[key] = Math.max(0, Math.round((total() - others) * 100) / 100) || '';
        el.querySelector(`[data-pay="${key}"]`).value = st.pays[key];
        payNote(); draw.payer(); return;
      }
      const c = ev.target.closest('[data-chip]');
      if (c) {
        const k = c.dataset.chip;
        st[k] = c.dataset.v;
        if (k === 'category') draw.cat();
        else if (k === 'source') { draw.src(); draw.payer(); }
        else draw.payer();
        return;
      }
      const s = ev.target.closest('[data-share]');
      if (!s) return;
      const v = s.dataset.share;
      if (v === 'parts') st.parts = !st.parts;
      else {
        const wasParts = st.parts;
        st.parts = false;
        if (v === 'all') st.split = new Set(ids);
        else if (members.length === 2 || wasParts || st.split.size === ids.length) st.split = new Set([v]);
        else {                                    // 3명 이상: 눌러서 넣고 빼기 (한 명은 남김)
          if (st.split.has(v) && st.split.size > 1) st.split.delete(v); else st.split.add(v);
        }
      }
      draw.share();
    };
    const onInput = (ev) => {
      if (ev.target.dataset.calc) { setExpr(ev.target.dataset.calc, cleanExpr(ev.target.value)); return; }
      if (ev.target.name === 'currency') { drawPad(); drawSum('amount'); ids.forEach((mid) => drawSum(`own:${mid}`)); }
      const rk = ev.target.dataset.refund;
      if (rk === 'rate' || rk === 'base') { st.refund[rk] = ev.target.value; refundNote(); return; }
      if (ev.target.name === 'currency') refundNote();
      if (ev.target.dataset.pay) {
        const had = needsPayer();
        st.pays[ev.target.dataset.pay] = ev.target.value;
        payNote();
        if (had !== needsPayer()) draw.payer();
      } else if (ev.target.name === 'currency') { partsNote(); payNote(); }
    };
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    form.elements.prepaid?.addEventListener('change', () => {
      st.prepaid = form.elements.prepaid.checked;
      if (st.prepaid && wallets.some((w) => w.id === st.source)) st.source = 'me';
      if (st.prepaid) st.pays = Object.fromEntries(Object.entries(st.pays).filter(([k]) => k === 'me' || k === 'fund'));
      draw.src(); draw.payer();
    });

    const offActions = delegate(el, {
      'refund-receive': () => { thenReceive = true; form.requestSubmit(); thenReceive = false; },
      delete: () => { closeSheet(); removeWithUndo(store, 'expenses', id, '지출을 지웠어요.'); },
      'loc-place': () => openPicker({
        title: '어디서 썼나', selected: st.loc.place_id,
        sections: [{ items: places.map((p) => placeItem(store, p)) }], categories: store.categories(),
        emptyText: '등록한 장소가 없어요.',
        onPick: (pid) => {
          setLoc({ place_id: pid, lat: null, lng: null, loc_name: null });
          if (!form.elements.place_name.value.trim()) form.elements.place_name.value = store.get('places', pid)?.name || '';
        },
      }),
      'loc-link': () => { $('#x-link-box', el).classList.toggle('hidden'); },
      'loc-link-go': async (btn) => {
        const url = $('#x-link', el).value.trim();
        if (!url) return;
        btn.disabled = true;
        try {
          const { lookupMapsLink } = await import('../lib/place-lookup.js');
          const r = await lookupMapsLink(url);
          if (r.lat == null) { toast('링크에서 위치를 찾지 못했어요. [지도]에서 직접 찍어 주세요.', 'error'); return; }
          setLoc({ place_id: null, lat: r.lat, lng: r.lng, loc_name: r.name?.slice(0, 100) || null });
          if (r.name && !form.elements.place_name.value.trim()) form.elements.place_name.value = r.name.slice(0, 100);
          $('#x-link-box', el).classList.add('hidden');
        } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
      },
      'loc-here': async () => {
        try {
          const { currentPosition } = await import('../lib/place-lookup.js');
          const g = await currentPosition();
          setLoc({ lat: g.lat, lng: g.lng, loc_name: '현재 위치에서 기록' });
        } catch (err) { toast(err.message, 'error'); }
      },
      'loc-map': showMap,
      'loc-clear': () => { pin?.remove(); pin = null; setLoc({ place_id: null, lat: null, lng: null, loc_name: null }); },
    });

    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = formValues(form);
      const amount = Number(v.amount);
      if (!(amount > 0)) { toast(st.exprs.amount ? '금액의 합계가 0보다 커야 해요.' : '금액을 입력해 주세요.', 'error'); return; }
      let split_with = members.length < 2 ? e.split_with || null : st.split.size < ids.length ? [...st.split] : null;
      let parts = null;
      if (st.parts) {
        const r = buildParts(amount, st.own);
        if (r.error) { toast(r.error, 'error'); return; }
        ({ parts, split_with } = r);
      }
      // 장소 연결: 위치를 직접 골랐으면 그 값, 아니면 이름이 그대로일 때 기존 연결 유지, 바뀌었으면 같은 이름의 장소
      let placeId = st.loc.place_id;
      if (!st.loc.touched && v.place_name !== (e.place_name || '')) placeId = places.find((p) => p.name === v.place_name)?.id || null;
      else if (!st.loc.touched && !placeId) placeId = places.find((p) => p.name === v.place_name)?.id || null;
      // 낸 곳: 보통 한 곳. 여러 지갑이면 지갑마다 지출 한 건 (함께 · 개인 금액은 낸 비율대로)
      let pays = [{ source: usingWallet() || usingFund() ? st.source : 'me', amount }];
      if (isMulti()) {
        const r = splitPayment(amount, Object.entries(st.pays), parts ? parts.own : null);
        if (r.error) { toast(r.error, 'error'); return; }
        pays = r;
      }
      const base = {
        spent_date: v.spent_date, spent_time: v.spent_time, place_name: v.place_name, place_id: placeId,
        currency: v.currency, category: st.category, note: v.note,
        ...(ready ? { prepaid: st.prepaid, transport_id: st.prepaid ? e.transport_id || null : null } : {}),
        ...(v20 ? { lat: st.loc.lat, lng: st.loc.lng, loc_name: st.loc.loc_name } : {}),
      };
      const openReceive = thenReceive;
      if (v21 && st.refund.on && !(Number(st.refund.rate) > 0 && Number(st.refund.rate) <= 50)) { toast('환급 세율을 넣어 주세요. (0~50%)', 'error'); return; }
      if (st.refund.on && st.refund.country) setPrefStr(countryKey, st.refund.country);
      // 환급 칸: 대상이 아니면 모두 비움. 대상 금액은 낸 곳이 여러 개면 낸 비율대로
      const refundFields = (rowAmount) => {
        if (!v21) return {};
        if (!st.refund.on) return { refund_rate: null, refund_base: null, refund_got: null, refund_currency: null, refund_to: null, refund_date: null };
        const rb = Number(st.refund.base);
        return { refund_rate: Number(st.refund.rate), refund_to: st.refund.to || null, refund_base: rb > 0 && rb < amount ? Math.max(0.01, Math.round(rb * (rowAmount / amount) * 100) / 100) : null };
      };
      const rows = pays.map((p) => {
        const wallet = wallets.find((w) => w.id === p.source) || null;
        const fund = p.source === 'fund';
        const split = 'split_with' in p && parts ? p.split_with : split_with;
        const rowParts = isMulti() && parts ? p.parts : parts;
        return {
          ...base, amount: p.amount,
          // 공금 지갑에서 낸 지출: 낸 사람 없음, 수단은 지갑 종류. 개인 지갑(용돈)은 주인이 낸 것
          method: wallet ? wallet.kind : st.method, paid_by: wallet ? (wallet.personal ? wallet.holder || null : null) : fund ? null : st.paidBy,
          ...(pool || e.wallet_id ? { wallet_id: wallet ? wallet.id : null } : {}),
          ...(v21 ? { from_fund: fund ? true : null } : {}), ...refundFields(p.amount),
          split_with: split, ...(v20 ? { parts: rowParts } : {}),
        };
      });
      const data = rows[0];
      let unsettled = false;
      if (v20 && id) {
        const checked = !data.wallet_id && !data.from_fund && !isMulti() && !!form.elements.settled?.checked;
        // 정산 끝난 항목의 금액 · 몫 · 낸 사람이 바뀌면 다시 확인하게 표시를 풂
        const moneyChanged = rows.length > 1 || ['amount', 'currency', 'split_with', 'parts', 'paid_by'].some((k) => !sameValue(e[k], data[k]));
        if (e.settled_at && moneyChanged) { data.settled_at = null; unsettled = true; }
        else if (checked !== !!e.settled_at) data.settled_at = checked ? new Date().toISOString() : null;
      }
      if (pool && !id && !st.prepaid && !isMulti()) setPrefStr(lastKey, st.source);
      const savedIds = [id || crypto.randomUUID()];
      if (id) {
        const patch = changedFields(e, data);
        if (Object.keys(patch).length) store.update('expenses', id, patch);
      } else store.insert('expenses', { ...data, id: savedIds[0] });
      rows.slice(1).forEach((row) => {
        savedIds.push(crypto.randomUUID());
        // 새로 생기는 행에는 이미 받은 환급을 복사하지 않음
        store.insert('expenses', { ...row, id: savedIds.at(-1), ...(ready ? { transport_id: null } : {}) });
      });
      closeSheet();
      // 장소에서 연 지출: 그 장소 그대로이고 사전 결제가 아니면 다녀온 곳으로
      const visit = !id && fromPlace && !st.prepaid && placeId === fromPlace ? store.get('places', fromPlace) : null;
      const markedVisited = !!visit && !visit.visited_at;
      if (markedVisited) store.update('places', fromPlace, { visited_at: new Date().toISOString() });
      if (unsettled) toast('금액이나 몫이 바뀌어 "정산 끝남"을 풀었어요.');
      else if (rows.length > 1) toast(`지갑 ${rows.length}곳으로 나눠 적었어요.`);
      else toast(id ? '수정했습니다.' : st.prepaid ? '사전 결제를 적었어요.' : `${money(amount, v.currency)} 지출을 적었어요.${markedVisited ? ' 다녀온 곳으로 표시했어요.' : ''}`);
      if (openReceive) setTimeout(() => openRefundReceive(store, savedIds), 350);
    });

    return () => { offActions(); offKeys(); closePad(); el.removeEventListener('focusin', onFocus); el.removeEventListener('change', onRefund); el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); miniMap?.remove(); miniMap = null; };
  });
}
