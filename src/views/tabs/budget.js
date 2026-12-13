import { html, setHTML, delegate, formValues, $ } from '../../lib/dom.js';
import { openSheet, closeSheet, toast, emptyCard, confirmAction, removeWithUndo } from '../../components/ui.js';
import { money, todayIn, shortTime, dayLabel, dotDate } from '../../lib/format.js';
import { ic, faIc } from '../../lib/icon-html.js';
import { openPicker } from '../../components/picker.js';
import { EXPENSE_CATS, CAT_ICON, CAT_COLOR, EMPTY_EXPENSE_FILTER, parseExpenseFilter, expenseFilterCount, filterExpenses, groupExpenses, locState } from '../../lib/expense-view.js';
import { attachSlideSheet } from '../../components/slide-sheet.js';
import { sheetMaxOff } from '../../lib/sheet-scroll.js';
import { getPrefStr, setPrefStr } from '../../lib/prefs.js';
import { walletBalances, chargedRate, validParts, isSettled, isFundExpense } from '../../lib/settle.js';
import { chargeRate } from '../../lib/fx-settle.js';
import { changedFields } from '../../lib/patch.js';
import { toLocal, kindOf, moneyMode, isPool, walletsOf } from '../../lib/ledger-data.js';
import { openExpenseEditor } from '../expense-editor.js';
import { openMoveEditor } from '../move-editor.js';
import { navigate } from '../../router.js';
import { color } from '../../lib/safe.js';
import { currencyOptions, unitOf, CURRENCY_MONEY } from '../../lib/currency.js';
import { fetchRate } from '../../lib/fx.js';
import { refundReceived, isRefundTarget } from '../../lib/refund.js';
const unitText = (c) => unitOf(c) ?? c;

export { openExpenseEditor };   // 이동편 · 장소 · 할 일에서 이 이름으로 불러 씀

const curOpts = (selected, extra, fallback) => currencyOptions(selected, extra, fallback)
  .map((o) => html`<option value="${o.code}" ${o.selected ? 'selected' : ''}>${o.label}</option>`);

const METHOD_TEXT = { cash: '현금', card: '카드', other: '기타' };

// ---------- 돈 쓰는 방식 · 공금 지갑 (migration_018) ----------
//  personal: 각자 내고 정산 (기본 환전금 · 추가 환전은 예산 숫자) · pool_cash: 공금 현금 · pool_card: 공금 카드 + 현금
export const MONEY_MODES = [
  ['personal', '각자 내고 정산', '공금 없이 낸 사람만 기록해요'],
  ['pool_cash', '공금 현금', '같이 환전한 현금을 함께 써요'],
  ['pool_card', '공금 카드 + 현금', '트래블월렛 같은 충전식 카드를 함께 써요'],
];
const WALLET_ICON = { card: 'fa-credit-card', cash: 'fa-money-bill-wave' };
const WALLET_COLOR = { card: '#38bdf8', cash: '#fbbf24' };
// 평균 환율은 이상한 기록(설정과 2배 넘게 차이)을 빼고 계산
const saneCharges = (topups, rate) => topups.filter((t) => chargeRate(t, Number(rate)).status !== 'odd');

// 화면: 위에 요약 판(남은 잔액 · 지출 합계 · 예산), 그 위로 손가락을 따라 올라오는 목록 판
//   판이 다 올라오면 요약은 한 줄(남은 잔액 · 지출)만 보임. 판 안: [현지 | 사전] · [정산 · 결산] · 정렬 · 필터 · 목록
const COMPACT_PX = 64;          // 판이 다 올라왔을 때 남는 요약 높이 (위 여백 + 한 줄)
const PREF_SORT = 'budget:sort';
const filterKey = (tripId) => `budget:filter:${tripId}`;
const SORTS = [['date', '날짜순'], ['amount', '금액순'], ['cat', '카테고리별']];

export function mount(root, store) {
  const state = {
    view: 'list',                                    // list(현지 지출) | prepaid(사전 결제). 정산 · 결산은 별도 화면
    sort: SORTS.some(([k]) => k === getPrefStr(PREF_SORT)) ? getPrefStr(PREF_SORT) : 'date',
    filter: parseExpenseFilter(getPrefStr(filterKey(store.tripId))),
  };

  // ---------- 높이 고정 + 겹쳐 놓기 (장소 탭과 같은 방식) ----------
  const prevStyle = { height: root.style.height, paddingBottom: root.style.paddingBottom, flex: root.style.flex, position: root.style.position, overflow: root.style.overflow };
  const fitHeight = () => {
    const headerH = document.querySelector('header')?.offsetHeight || 44;
    const navH = document.querySelector('nav')?.offsetHeight || 56;
    root.style.height = `calc(100dvh - ${headerH}px - ${navH}px)`;
    root.style.paddingBottom = '0';
    root.style.flex = 'none';
    root.style.position = 'relative';
    root.style.overflow = 'hidden';
  };
  fitHeight();

  setHTML(root, html`
    <div id="bd-top" class="absolute inset-x-0 top-0 z-0 px-5 pt-3"></div>
    <div id="bd-sheet" class="absolute inset-x-0 z-10 flex flex-col bg-bg rounded-t-24 border-t border-line-2 shadow-float will-change-transform">
      <div id="bd-grip" class="h-5 flex-shrink-0 flex items-center justify-center cursor-pointer"><span class="w-10 h-1 rounded-full bg-line"></span></div>
      <div id="bd-head" class="flex-shrink-0 px-5"></div>
      <div id="bd-scroll" class="relative flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-5 pt-1 pb-4"></div>
    </div>`);
  const top = $('#bd-top', root);
  const sheetEl = $('#bd-sheet', root);
  const scroller = $('#bd-scroll', root);
  const rootH = () => root.clientHeight || 1;
  const topH = () => Math.max(COMPACT_PX, top.offsetHeight);
  const headH = () => $('#bd-grip', root).offsetHeight + $('#bd-head', root).offsetHeight;
  const slide = attachSlideSheet({
    sheet: sheetEl, scroller,
    maxOff: () => sheetMaxOff({ mapPx: topH(), compact: COMPACT_PX, rootH: rootH(), headerH: headH(), contentH: scroller.firstElementChild?.offsetHeight + 20 || 0 }),
    skip: (t) => !!t.closest('#bd-grip'),
  });
  function layout() {
    sheetEl.style.top = `${topH()}px`;
    sheetEl.style.height = `${rootH() - COMPACT_PX}px`;
    slide.setOff(slide.off());
  }
  const onGrip = () => slide.setOff(slide.off() > 0 ? 0 : 1e6, true);
  $('#bd-grip', root).addEventListener('click', onGrip);

  // ---------- 데이터 ----------
  //  all: 모든 지출 (정산) · expenses: 현지 지출 (목록 · 합계 · 지갑) · prepaid: 사전 결제 (항공 · 숙소)
  function data() {
    const b = store.budget || { local_currency: 'KRW', home_currency: 'KRW', rate: 1, base_amount: 0 };
    const members = store.activeMembers();
    const all = store.list('expenses');
    const expenses = all.filter((e) => !e.prepaid);
    const prepaid = all.filter((e) => e.prepaid);
    const memberOf = (id) => store.member(id);
    const wallets = walletsOf(store);
    const walletOf = (id) => wallets.find((w) => w.id === id) || store.get('trip_wallets', id) || null;
    return { b, members, all, expenses, prepaid, memberOf, wallets, walletOf, pool: isPool(store), topups: store.list('budget_topups') };
  }

  function drawTop(d) {
    if (d.pool) { drawPoolTop(d); return; }
    const { b, expenses } = d;
    const topups = d.topups.filter((t) => kindOf(t) === 'budget');
    const L = b.local_currency; const H = b.home_currency; const rate = Number(b.rate) || 1;
    const homeOf = (v) => money(v * rate, H);
    const totalBudget = Number(b.base_amount || 0) + topups.reduce((s, t) => s + Number(t.amount), 0);
    const totalSpent = expenses.reduce((s, e) => s + toLocal(store, e.amount, e.currency), 0);
    const remain = totalBudget - totalSpent;
    setHTML(top, html`
      ${headline('남은 잔액', remain, L, H !== L ? homeOf(remain) : '', totalSpent, '예산 · 환율 관리')}
      <div class="pb-3 space-y-1">
        <p class="text-label2 text-text-2">예산 <span class="tabular-nums whitespace-nowrap">${money(totalBudget, L)}</span></p>
        ${prepaidLine(d, totalSpent)}
      </div>`);
  }

  // 요약 첫 줄: 목록을 다 올려도 이 줄은 남음 (남은 돈 · 지출 · 설정)
  function headline(label, left, L, converted, spent, settingsLabel, extra = '') {
    return html`<div class="h-12 flex items-center gap-2">
      <div class="flex-1 min-w-0">
        <p class="text-caption1 text-text-2 whitespace-nowrap">${label}${converted ? html` · <span class="tabular-nums">${converted}</span>` : ''}${extra}</p>
        <b class="block text-title3 font-bold tabular-nums whitespace-nowrap ${left < 0 ? 'text-negative-text' : 'text-text'}">${money(left, L)}</b>
      </div>
      <div class="text-right flex-shrink-0">
        <p class="text-caption1 text-text-2">지출</p>
        <b class="text-body2 font-semibold tabular-nums whitespace-nowrap text-text">${money(spent, L)}</b>
      </div>
      <button data-action="settings" title="${settingsLabel}" aria-label="${settingsLabel}" class="icon-btn -mr-3 text-text-2">${ic('setting', 20)}</button>
    </div>`;
  }

  // 공금 방식: 지갑마다 남은 돈 · 들고 있는 사람 · [충전] [인출]
  function drawPoolTop(d) {
    const { b, expenses, wallets } = d;
    const L = b.local_currency; const H = b.home_currency; const rate = Number(b.rate) || 1;
    const toL = (e) => toLocal(store, e.amount, e.currency);
    const wb = walletBalances(wallets, d.topups, expenses, toL);
    const bal = (w) => wb.get(w.id) || 0;
    // 공금 지갑 + 내 개인 지갑만 (다른 사람 용돈은 위에 안 보임)
    const poolW = wallets.filter((w) => !w.personal);
    const myW = wallets.filter((w) => w.personal && w.holder && w.holder === store.me?.id);
    const poolLeft = poolW.reduce((s, w) => s + bal(w), 0);
    const myLeft = myW.reduce((s, w) => s + bal(w), 0);
    const totalSpent = expenses.reduce((s, e) => s + toL(e), 0);
    const odd = d.topups.filter((t) => kindOf(t) === 'charge' && chargeRate(t, rate).status === 'odd');
    const hasCard = wallets.some((w) => w.kind === 'card') && wallets.some((w) => w.kind === 'cash');
    const walletRow = (w) => html`
      <div class="flex items-center gap-2 text-label2 min-w-0">
        <span class="flex" data-ink style="--ink:${WALLET_COLOR[w.kind]}">${faIc(WALLET_ICON[w.kind], 16)}</span>
        <span class="flex-1 min-w-0 truncate text-text">${w.name}${!w.personal && w.holder ? html` <span class="text-text-2">· ${d.memberOf(w.holder)?.display_name || ''}</span>` : ''}</span>
        <b class="tabular-nums whitespace-nowrap ${bal(w) < 0 ? 'text-negative-text' : 'text-text'}">${money(bal(w), L)}</b>
        ${H !== L ? html`<span class="tabular-nums text-caption1 text-text-2 whitespace-nowrap min-w-20 text-right">${money(bal(w) * rate, H)}</span>` : ''}
      </div>`;
    const canTransfer = wallets.some((w) => w.personal && w.holder) && poolW.length > 0;
    setHTML(top, html`
      ${headline('남은 공금', poolLeft, L, H !== L && poolW.length ? money(poolLeft * rate, H) : '', totalSpent, '예산 · 환율 · 지갑',
        myW.length ? html` · 내 지갑 <span class="tabular-nums">${money(myLeft, L)}</span>` : '')}
      <div class="pt-2 pb-3 space-y-2">
        ${poolW.length ? '' : html`<p class="text-label2 text-text-2">설정에서 공금 지갑을 만들어 주세요</p>`}
        ${poolW.map(walletRow)}
        ${myW.length ? html`<p class="text-caption1 text-text-2 pt-1">내 지갑 (정산과 무관)</p>${myW.map(walletRow)}` : ''}
        <div class="flex gap-2 pt-1">
          <button data-action="move-charge" class="btn btn-s btn-fill flex-1">${ic('plus', 16)}충전 · 환전</button>
          ${hasCard || canTransfer ? html`<button data-action="move-more" class="btn btn-s btn-fill" title="더보기" aria-label="더보기">${ic('more', 16)}</button>` : ''}
        </div>
        ${odd.map((t) => html`<button data-action="move-edit" data-id="${t.id}" class="w-full min-h-11 text-left flex items-center gap-1.5 text-label2 text-caution-text">${ic('warn', 16)}${dayLabel(t.topup_date)} 충전의 원화 금액을 확인해 주세요 (눌러서 수정)</button>`)}
        ${prepaidLine(d, totalSpent)}
      </div>`);
  }

  // 사전 결제가 있으면: 사전 결제 + 현지 지출 = 여행 총비용 (내 통화)
  function prepaidLine(d, localSpent) {
    if (!d.prepaid.length) return '';
    const H = d.b.home_currency; const rate = Number(d.b.rate) || 1;
    const pre = d.prepaid.reduce((s, e) => s + toLocal(store, e.amount, e.currency), 0) * rate;
    return html`<p class="text-label2 text-text-2">사전 결제 <span class="tabular-nums whitespace-nowrap">${money(pre, H)}</span> · 여행 총비용 <b class="tabular-nums whitespace-nowrap text-text">${money(pre + localSpent * rate, H)}</b></p>`;
  }

  function shareText(e, d) {
    const p = validParts(e);
    if (p) return `나눠 적음 · ${p.own.map(([id, v]) => `${d.memberOf(id)?.display_name || '?'} ${money(v, e.currency)}`).join(' · ')}`;
    // 모두 나누는 게 기본이라 적지 않음
    if (!e.split_with?.length || e.split_with.length >= d.members.length) return null;
    const names = e.split_with.map((id) => d.memberOf(id)?.display_name || '?');
    if (names.length === 1) return `${names[0]} 개인`;
    return names.length > 2 ? `${names.slice(0, 2).join('·')} 외 ${names.length - 2}` : names.join('·');
  }

  function drawHead(d) {
    const n = expenseFilterCount(state.filter);
    const tabBtn = (k, t) => html`<button data-action="bd-view" data-v="${k}" class="touch-area flex-1 h-7 rounded-8 text-label2 whitespace-nowrap ${state.view === k ? 'bg-surface text-text font-semibold' : 'text-text-2'}">${t}</button>`;
    const chip = 'touch-area flex items-center gap-1';
    const f = state.filter;
    const fchips = [
      ...f.method.map((v) => ['method', v, sourceLabel(v, d)]),
      ...f.payer.map((v) => ['payer', v, `${d.memberOf(v)?.display_name || '?'} 결제`]),
      ...f.share.map((v) => ['share', v, `${d.memberOf(v)?.display_name || '?'} 몫`]),
      ...f.cat.map((v) => ['cat', v, v]),
      ...f.link.map((v) => ['link', v, v === 'pin' ? '위치만 있음' : '위치 없음']),
    ];
    const over = store.trip.end_date && todayIn(store.trip.timezone) > store.trip.end_date;
    setHTML($('#bd-head', root), html`
      <div class="flex items-center gap-2 py-1.5">
        <div class="flex-1 min-w-0 flex p-0.5 rounded-12 bg-fill">
          ${tabBtn('list', `현지${d.expenses.length ? ` ${d.expenses.length}` : ''}`)}${tabBtn('prepaid', `사전${d.prepaid.length ? ` ${d.prepaid.length}` : ''}`)}
        </div>
        <button data-action="bd-settle" class="flex-shrink-0 btn btn-s ${over ? 'bg-brand-soft text-brand-text' : 'btn-fill'}">${over ? '여행 정산하기' : '정산 · 결산'}</button>
        <button data-action="${state.view === 'prepaid' ? 'add-prepaid' : 'add'}" class="flex-shrink-0 btn btn-s btn-brand">${ic('plus', 16)}${state.view === 'prepaid' ? '추가' : '지출'}</button>
      </div>
      ${state.view === 'list' && d.expenses.length ? html`
        <div class="flex items-center gap-2 py-1.5 overflow-x-auto no-scrollbar">
          <button data-action="bd-filter" class="${n ? 'chip-active' : 'chip'} ${chip}">${ic('filter', 16)}필터${n ? ` ${n}` : ''}</button>
          ${SORTS.map(([k, t]) => html`<button data-action="bd-sort" data-k="${k}" class="${state.sort === k ? 'chip-active' : 'chip !bg-transparent'} ${chip}">${t}</button>`)}
        </div>
        ${fchips.length ? html`<div class="flex items-center gap-2 py-1.5 overflow-x-auto no-scrollbar">
          ${fchips.map(([k, v, t]) => html`<button data-action="bd-filter-off" data-k="${k}" data-v="${v}" class="chip ${chip}">${t}${ic('close', 16)}</button>`)}
          <button data-action="bd-filter-clear" class="touch-area flex-shrink-0 text-label2 text-text-2 px-1.5">모두 지우기</button>
        </div>` : ''}` : ''}`);
  }

  function rowHtml(e, d, { showDate }) {
    if (e.move) return moveRowHtml(e, d);
    const L = d.b.local_currency; const rate = Number(d.b.rate) || 1;
    const wallet = e.wallet_id ? d.walletOf(e.wallet_id) : null;
    const fund = isFundExpense(e);
    const payer = wallet || fund ? null : d.memberOf(e.paid_by);
    const share = shareText(e, d);
    const cat = e.category || '기타';
    // 부가 정보는 글자 한 줄. 챙겨야 하는 것(환급 대기)만 이름 옆 뱃지로
    const waiting = isRefundTarget(e) && !refundReceived(e);
    const meta = [
      showDate ? dotDate(e.spent_date) : shortTime(e.spent_time),
      wallet ? wallet.name : fund ? '모은 여행비' : `${d.pool ? '개인 ' : ''}${METHOD_TEXT[e.method] || ''}`,
      // 낸 사람 본인의 개인 지출은 이름을 두 번 쓰지 않음
      payer && share === `${payer.display_name} 개인` ? null : payer?.display_name,
      share,
      isSettled(e) ? '정산 끝남' : null,
      isRefundTarget(e) && refundReceived(e) ? '환급 받음' : null,
    ].filter(Boolean).join(' · ');
    return html`
      <div data-action="edit" data-id="${e.id}" class="py-3 flex items-start gap-3 cursor-pointer">
        <span class="flex pt-0.5" data-ink style="--ink:${color(CAT_COLOR[cat], '#94a3b8')}">${faIc(CAT_ICON[cat] || 'fa-receipt', 20)}</span>
        <div class="flex-1 min-w-0">
          <p class="flex items-center gap-1.5">
            <span class="text-body2 font-medium text-text truncate">${e.place_name}</span>
            ${waiting ? html`<span class="inline-flex items-center h-5 px-2 rounded-full bg-caution-soft text-caution-text text-caption1 font-semibold leading-none whitespace-nowrap flex-shrink-0">환급 대기</span>` : ''}
          </p>
          <p class="text-caption1 text-text-2 truncate">${meta}</p>
        </div>
        <div class="text-right flex-shrink-0">
          <b class="text-body2 font-semibold tabular-nums whitespace-nowrap text-text block">${money(e.amount, e.currency)}</b>
          ${e.currency === L && d.b.home_currency !== L ? html`<span class="text-caption1 text-text-2 tabular-nums whitespace-nowrap">${money(Number(e.amount) * rate, d.b.home_currency)}</span>` : ''}
        </div>
      </div>`;
  }

  function moveRowHtml(t, d) {
    const L = d.b.local_currency;
    const to = d.walletOf(t.wallet_id); const from = d.walletOf(t.from_wallet);
    const label = t.kind === 'withdraw' ? `${from?.name || '?'} → ${to?.name || '?'} ${from?.personal && !to?.personal ? '옮김' : '인출'}` : `${to?.name || '공금'} 충전`;
    const who = t.kind !== 'charge' ? ''
      : t.from_fund ? '모은 여행비에서'
      : to?.personal ? `${d.memberOf(to.holder)?.display_name || '?'} 개인 돈`
      : t.shares && Object.keys(t.shares).length
        ? Object.entries(t.shares).map(([id, v]) => `${d.memberOf(id)?.display_name || '?'} ${money(v, L)}`).join(' · ') : '모두 같은 금액';
    return html`
      <div data-action="move-edit" data-id="${t.id}" class="py-3 flex items-center gap-3 cursor-pointer">
        <span class="flex text-text-3">${ic(t.kind === 'withdraw' ? 'swap' : 'circlePlus', 20)}</span>
        <div class="flex-1 min-w-0">
          <p class="text-label2 text-text-2">${label}</p>
          ${who || t.note ? html`<p class="text-caption1 text-text-2 truncate">${[who, t.note].filter(Boolean).join(' · ')}</p>` : ''}
        </div>
        <span class="text-label2 tabular-nums whitespace-nowrap text-text-2">${t.kind === 'withdraw' ? '' : '+'}${money(t.amount, L)}</span>
      </div>`;
  }

  function listHtml(d) {
    if (!d.expenses.length) return html`<div class="pt-2">${emptyCard('아직 지출이 없어요 · [지출]로 적어 보세요')}</div>`;
    const L = d.b.local_currency;
    const toL = (e) => toLocal(store, e.amount, e.currency);
    const rows = filterExpenses(d.expenses, state.filter, d.members.map((m) => m.id), (e) => linkedPlace(store, e));
    const groups = groupExpenses(rows, state.sort, toL);
    // 날짜순 · 필터 없음: 충전 · 인출도 그날 끝에 회색 줄로 (합계에는 안 들어감)
    if (d.pool && state.sort === 'date' && !expenseFilterCount(state.filter)) {
      for (const t of d.topups.filter((x) => kindOf(x) === 'charge' || kindOf(x) === 'withdraw')) {
        let g = groups.find((x) => x.key === t.topup_date);
        if (!g) { g = { key: t.topup_date, total: 0, pct: 0, rows: [] }; groups.push(g); }
        g.rows.push({ ...t, move: true });
      }
      groups.sort((a, b) => String(b.key).localeCompare(String(a.key)));
    }
    const filtered = expenseFilterCount(state.filter) > 0;
    return html`<div>
      ${filtered ? html`<p class="text-label2 text-text-2 py-1">걸린 지출 ${rows.length}건 · 합계 <b class="tabular-nums text-text">${money(rows.reduce((s, e) => s + toL(e), 0), L)}</b></p>` : ''}
      ${!rows.length ? emptyCard('조건에 맞는 지출이 없어요.') : groups.map((g) => html`
        ${g.key != null ? html`
          <div class="pt-4 pb-1 flex items-center gap-2 border-b border-line-2">
            ${state.sort === 'cat'
              ? html`<span class="flex" data-ink style="--ink:${color(CAT_COLOR[g.key], '#94a3b8')}">${faIc(CAT_ICON[g.key] || 'fa-receipt', 16)}</span>
                     <span class="text-label2 font-semibold text-text">${g.key}</span>
                     <span class="flex-1 h-1 rounded-full bg-fill overflow-hidden"><span class="block h-full" style="width:${(g.pct * 100).toFixed(1)}%;background:${color(CAT_COLOR[g.key], '#94a3b8')}"></span></span>
                     <span class="text-caption1 text-text-2">${Math.round(g.pct * 100)}%</span>`
              : html`<span class="text-label2 font-semibold text-text flex-1">${dotDate(g.key)}</span>`}
            <b class="text-label2 tabular-nums whitespace-nowrap text-text-2">${money(g.total, L)}</b>
          </div>` : ''}
        <div class="divide-y divide-line-3">${g.rows.map((e) => rowHtml(e, d, { showDate: state.sort !== 'date' }))}</div>`)}
    </div>`;
  }

  // 사전 결제: 항공 · 숙소처럼 여행 전에 낸 돈 (정산에는 포함, 현지 지출 · 지갑 잔액과는 따로)
  function prepaidHtml(d) {
    const H = d.b.home_currency; const rate = Number(d.b.rate) || 1;
    if (!d.prepaid.length) {
      return html`<div class="pt-2 space-y-2">
        ${emptyCard('항공권 · 숙소처럼 여행 전에 낸 돈을 적어 두면 정산과 여행 총비용에 같이 들어가요.')}
        <p class="text-label2 text-text-2">일정 탭의 이동편이나 숙소 장소 상세에서도 [결제 금액]으로 바로 넣을 수 있어요.</p>
      </div>`;
    }
    const rows = [...d.prepaid].sort((a, b) => String(b.spent_date).localeCompare(String(a.spent_date)));
    const total = rows.reduce((s, e) => s + toLocal(store, e.amount, e.currency), 0) * rate;
    return html`<div>
      <p class="text-label2 text-text-2 py-1">${rows.length}건 · 합계 <b class="tabular-nums text-text">${money(total, H)}</b></p>
      <div class="divide-y divide-line-3">${rows.map((e) => rowHtml(e, d, { showDate: true }))}</div>
    </div>`;
  }

  function update() {
    const d = data();
    drawTop(d);
    drawHead(d);
    setHTML(scroller, state.view === 'prepaid' ? prepaidHtml(d) : listHtml(d));
    layout();
  }
  const saveFilter = () => setPrefStr(filterKey(store.tripId), JSON.stringify(state.filter));
  const toTop = () => { scroller.scrollTop = 0; };

  const off = delegate(root, {
    add: () => openExpenseEditor(store, null),
    'add-prepaid': () => openExpenseEditor(store, null, { prepaid: true }),
    edit: (el) => openExpenseEditor(store, el.dataset.id),
    settings: () => openBudgetSettings(store),
    'bd-settle': () => {
      try { sessionStorage.setItem('settle:from', '1'); } catch { /* 무시 */ }
      navigate(`/${location.hash.includes('/admin/') ? 'admin/' : ''}trip/${store.tripId}/settle`);
    },
    'bd-view': (el) => { state.view = el.dataset.v; toTop(); update(); },
    'bd-sort': (el) => { state.sort = el.dataset.k; setPrefStr(PREF_SORT, state.sort); toTop(); update(); },
    'bd-filter': () => openExpenseFilter(state.filter, data(), (e) => linkedPlace(store, e), (f) => { state.filter = f; saveFilter(); toTop(); update(); }),
    'bd-filter-off': (el) => {
      const k = el.dataset.k;
      state.filter = { ...state.filter, [k]: state.filter[k].filter((x) => x !== el.dataset.v) };
      saveFilter(); update();
    },
    'bd-filter-clear': () => { state.filter = { ...EMPTY_EXPENSE_FILTER }; saveFilter(); update(); },
    'move-charge': () => openMoveEditor(store, 'charge'),
    'move-more': () => {
      const { wallets } = data();
      const hasCard = wallets.some((w) => w.kind === 'card') && wallets.some((w) => w.kind === 'cash');
      const canTransfer = wallets.some((w) => w.personal && w.holder) && wallets.some((w) => !w.personal);
      openPicker({
        title: '더보기',
        top: [
          ...(hasCard ? [{ id: 'withdraw', title: '현금 인출', icon: 'fa-money-bill-wave' }] : []),
          ...(canTransfer ? [{ id: 'transfer', title: '용돈 → 공금 옮기기', icon: 'fa-right-left' }] : []),
        ],
        // 고르기 창의 history.back 이 끝난 뒤에 시트를 엶
        onPick: (kind) => setTimeout(() => openMoveEditor(store, kind), 120),
      });
    },
    'move-edit': (el) => { const t = store.get('budget_topups', el.dataset.id); if (t) openMoveEditor(store, t.kind, t.id); },
  });
  const onResize = () => { fitHeight(); layout(); };
  window.addEventListener('resize', onResize);
  update();
  return {
    update,
    destroy: () => {
      off(); slide.destroy();
      window.removeEventListener('resize', onResize);
      $('#bd-grip', root)?.removeEventListener('click', onGrip);
      Object.assign(root.style, prevStyle);
    },
  };
}

// 지출에 연결한 장소가 아직 있는지 (지운 장소는 연결 안 된 것으로)
function linkedPlace(store, e) {
  const p = e.place_id ? store.get('places', e.place_id) : null;
  return !!p && !p.deleted_at;
}

function sourceLabel(v, d) {
  if (v.startsWith('w:')) return d.walletOf(v.slice(2))?.name || '지갑';
  if (v === 'fund') return '모은 여행비';
  return `${d.pool ? '개인 ' : ''}${METHOD_TEXT[v] || v}`;
}

const fundOpt = (d) => (d.expenses.some(isFundExpense) ? [['fund', '모은 여행비']] : []);

// 필터: 결제 수단 · 낸 사람 · 누구 몫 · 카테고리 (누르면 바로 적용)
function openExpenseFilter(current, d, hasPlace, onChange) {
  let f = { ...current, method: [...current.method], payer: [...current.payer], share: [...current.share], cat: [...current.cat], link: [...current.link] };
  const locCount = (k) => d.expenses.filter((e) => locState(e, hasPlace) === k).length;
  const usedCats = EXPENSE_CATS.filter((c) => d.expenses.some((e) => (e.category || '기타') === c));
  const draw = (el) => setHTML(el, html`
    <h3 class="text-headline font-semibold text-text mb-3">지출 필터</h3>
    ${[
      ['method', d.pool ? '어디서 냈나' : '결제 수단', d.pool
        ? [...d.wallets.map((w) => [`w:${w.id}`, w.name]), ...Object.keys(METHOD_TEXT).map((k) => [k, sourceLabel(k, d)]), ...fundOpt(d)]
        : [...Object.entries(METHOD_TEXT), ...fundOpt(d)]],
      ['payer', '낸 사람', d.members.map((m) => [m.id, m.display_name])],
      ['share', '누구 몫', d.members.map((m) => [m.id, m.display_name])],
      ['cat', '카테고리', usedCats.map((c) => [c, c])],
      ['link', '위치', [['none', `위치 없음 ${locCount('none')}`], ['pin', `위치만 있음 ${locCount('pin')}`]]],
    ].map(([k, title, opts]) => html`
      <p class="label mt-4 first:mt-0">${title}</p>
      <div class="flex flex-wrap gap-2">${opts.map(([v, t]) => html`
        <button data-fk="${k}" data-fv="${v}" class="${f[k].includes(v) ? 'chip-active' : 'chip'} touch-area">${t}</button>`)}</div>`)}
    <p class="text-label2 text-text-2 mt-4">"위치만 있음"은 지도 · 링크 · 현재 위치로 넣어 장소 목록에는 연결 안 된 지출이에요.</p>
    <p class="text-label2 text-text-2 mt-1">"누구 몫"은 그 사람이 나눠 내는 지출이에요. 나눌 사람을 안 고른 지출은 모두의 몫이에요.</p>
    <button data-fclear class="btn btn-l btn-fill w-full mt-4">모두 지우기</button>`);
  openSheet(html`<div id="bd-filter-body"></div>`, (el) => {
    const body = $('#bd-filter-body', el);
    draw(body);
    const onClick = (e) => {
      const b = e.target.closest('[data-fk]');
      if (b) {
        const { fk, fv } = b.dataset;
        f = { ...f, [fk]: f[fk].includes(fv) ? f[fk].filter((x) => x !== fv) : [...f[fk], fv] };
      } else if (e.target.closest('[data-fclear]')) {
        f = { ...EMPTY_EXPENSE_FILTER };
      } else return;
      draw(body);
      onChange(f);
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  });
}

// 환율은 통화의 기준 단위로 보여주고 입력받음 ("100엔 = 870원"). 저장은 지금처럼 1단위 기준
//  표에 없는 통화는 1단위로 입력
const baseOf = (code) => CURRENCY_MONEY[code]?.base || 1;
function baseLabel(from, to) {
  return `${baseOf(from).toLocaleString('ko-KR')}${unitText(from)} = ?${unitText(to)}`;
}
export const rateInBase = (rate, code) => (Number(rate) > 0 ? Number((Number(rate) * baseOf(code)).toPrecision(6)) : '');
export const rateFromBase = (v, code) => (Number(v) > 0 ? Number(v) / baseOf(code) : 0);

// 첫 화면에서 옮겨 온 참고 숫자: 현금 / 카드 지출 · 충전 평균 환율
function spentNote(store, b, pool) {
  const L = b.local_currency; const H = b.home_currency; const rate = Number(b.rate) || 1;
  if (pool) {
    const real = chargedRate(saneCharges(store.list('budget_topups'), rate));
    return real ? html`<p class="text-label2 text-text-2">충전 평균 <span class="tabular-nums">${money(real * baseOf(L), H)}/${baseOf(L).toLocaleString('ko-KR')}${unitText(L)}</span></p>` : '';
  }
  const local = store.list('expenses').filter((e) => !e.prepaid);
  const sum = (list) => list.reduce((s, e) => s + toLocal(store, e.amount, e.currency), 0);
  const cash = sum(local.filter((e) => e.method === 'cash'));
  return html`<p class="text-label2 text-text-2">현금 지출 <span class="tabular-nums">${money(cash, L)}</span> · 카드 등 <span class="tabular-nums">${money(sum(local) - cash, L)}</span></p>`;
}

function openBudgetSettings(store) {
  const b = store.budget || {};
  const topups = store.list('budget_topups').filter((t) => kindOf(t) === 'budget');
  const mode = moneyMode(store);
  const ready = 'money_mode' in b;   // migration_018 적용 여부
  const pool = mode !== 'personal';
  const wallets = walletsOf(store);
  const nameOf = (id) => store.member(id)?.display_name || '정하지 않음';
  openSheet(html`
    <h3 class="text-base font-black text-strong mb-3">예산 · 환율 · 공금</h3>
    <div class="glass-card p-3 rounded-2xl mb-3">
      <span class="label">돈 쓰는 방식</span>
      ${ready ? html`
        <div class="space-y-1.5">${MONEY_MODES.map(([k, t, desc]) => html`
          <button type="button" data-action="set-mode" data-mode="${k}" class="w-full p-2.5 rounded-xl border text-left flex items-center gap-2 ${mode === k ? 'bg-brand/10 border-brand/50' : 'bg-page/60 border-line-2'}">
            <i class="fa-solid ${mode === k ? 'fa-circle-dot text-brand' : 'fa-circle text-ghost'} text-xs"></i>
            <span class="flex-1 min-w-0"><span class="block text-xs font-bold ${mode === k ? 'text-strong' : 'text-soft'}">${t}</span>
              <span class="block text-[10px] text-faint">${desc}</span></span>
          </button>`)}</div>
        ${pool ? html`
          <div class="mt-3 space-y-1.5">
            <span class="label">공금 지갑</span>
            ${wallets.map((w) => html`
              <button type="button" data-action="wallet-edit" data-id="${w.id}" class="w-full p-2.5 rounded-xl bg-page/60 border border-line-2 flex items-center gap-2 text-left">
                <i class="fa-solid ${WALLET_ICON[w.kind]} w-4 text-center text-xs" data-ink style="--ink:${WALLET_COLOR[w.kind]}"></i>
                <span class="flex-1 min-w-0 text-xs text-strong truncate">${w.name}</span>
                <span class="text-[10px] ${w.personal ? 'text-info-300' : 'text-muted'}">${w.personal ? `개인 · ${nameOf(w.holder)}` : `들고 있는 사람 · ${nameOf(w.holder)}`}</span>
                <i class="fa-solid fa-pen text-[10px] text-faint"></i>
              </button>`)}
            <button type="button" data-action="wallet-add" class="btn-ghost w-full py-2 text-xs"><i class="fa-solid fa-plus mr-1"></i>지갑 추가</button>
            <p class="text-[10px] text-faint leading-relaxed">카드 이름은 쓰는 카드로 바꿔 주세요 (트래블월렛 · 트래블로그 등). 들고 있는 사람이 남은 공금을 나눠 돌려주는 것으로 정산해요. 내 용돈 카드 · 현금은 [지갑 추가]에서 "개인"으로 만들면 잔액만 따로 보고 정산에는 내가 낸 돈으로 들어가요.</p>
          </div>` : ''}`
        : html`<p class="text-[11px] text-warn-200">공금 기능을 쓰려면 Supabase 에서 <b>migration_018_wallets.sql</b> 을 먼저 실행해 주세요.</p>`}
    </div>
    <form id="budget-form" class="glass-card p-3 rounded-2xl space-y-2.5 mb-3">
      <div class="grid grid-cols-2 gap-2">
        <div class="col-span-2"><label class="label">현지 통화</label><select name="local_currency" class="input">${curOpts(b.local_currency, [], 'JPY')}</select></div>
        <div class="col-span-2"><label class="label">내 통화</label><select name="home_currency" class="input">${curOpts(b.home_currency, [], 'KRW')}</select></div>
      </div>
      <div>
        <div class="flex items-center justify-between">
          <label class="label">환율 (<span id="rate-unit">${baseLabel(b.local_currency, b.home_currency)}</span>)</label>
          <button type="button" data-action="fetch-rate" class="text-[10px] text-brand font-bold"><i class="fa-solid fa-rotate mr-0.5"></i>최신 환율로</button>
        </div>
        <input name="rate" type="number" step="any" min="0" inputmode="decimal" class="input font-mono" value="${rateInBase(b.rate, b.local_currency)}">
        <p id="rate-note" class="text-[10px] text-faint mt-1">환율은 바꿀 때만 적용돼요. 이미 적은 지출의 환산액도 새 환율로 다시 계산돼요.</p>
      </div>
      ${spentNote(store, b, pool)}
      ${pool ? '' : html`<div><label class="label">기본 환전금 (현지 통화)</label><input name="base_amount" type="number" step="any" min="0" class="input font-mono" value="${b.base_amount}"></div>`}
      ${pool && chargedRate(saneCharges(store.list('budget_topups'), b.rate)) ? html`<button type="button" data-action="use-charged-rate" class="text-[10px] text-ok-300 font-bold"><i class="fa-solid fa-equals mr-0.5"></i>충전 기록의 평균 환율로 맞추기</button>` : ''}
      <button class="btn-primary">저장</button>
    </form>
    ${pool ? '' : html`<div class="glass-card p-3 rounded-2xl">
      <span class="text-xs font-bold text-soft block mb-2">추가 환전 / 카드 충전</span>
      <div class="space-y-1.5 mb-2">
        ${topups.length ? topups.map((t) => html`
          <details class="p-2 rounded-xl bg-page/60 text-xs">
            <summary class="flex items-center justify-between cursor-pointer">
              <span><b class="text-brand font-mono">+${money(t.amount, b.local_currency)}</b>
                <span class="text-[10px] text-muted block">${t.note || ''} (${t.topup_date})</span></span>
              <i class="fa-solid fa-pen text-[10px] text-faint"></i></summary>
            <div class="grid grid-cols-2 gap-1.5 pt-2" data-topup="${t.id}">
              <input data-f="amount" type="number" step="any" min="0" class="input font-mono" value="${t.amount}">
              <input data-f="topup_date" type="date" class="input" value="${t.topup_date}">
              <input data-f="note" class="input col-span-2" maxlength="100" placeholder="메모" value="${t.note || ''}">
              <button type="button" data-action="save-topup" data-id="${t.id}" class="btn-ghost">수정 저장</button>
              <button type="button" data-action="del-topup" data-id="${t.id}" class="btn-ghost text-danger-300">삭제</button>
            </div>
          </details>`) : html`<p class="text-[11px] text-faint">내역이 없어요.</p>`}
      </div>
      <form id="topup-form" class="grid grid-cols-[1fr_1fr_auto] gap-1.5">
        <input name="amount" type="number" step="any" min="0" class="input font-mono" placeholder="금액" required>
        <input name="note" class="input" maxlength="100" placeholder="메모">
        <button class="btn-ghost">추가</button>
      </form>
    </div>`}`, (el) => {
    // 환율 자동 채우기: 통화를 바꾸거나 [최신 환율로]를 누를 때만 (자동 갱신 없음)
    const form = $('#budget-form', el);
    let seq = 0;
    async function fillRate() {
      const from = form.elements.local_currency.value;
      const to = form.elements.home_currency.value;
      $('#rate-unit', el).textContent = baseLabel(from, to);
      const note = $('#rate-note', el);
      const my = ++seq;
      note.className = 'text-[10px] text-muted mt-1';
      note.textContent = '환율 가져오는 중...';
      try {
        const r = await fetchRate(from, to);
        if (my !== seq) return;   // 그 사이 통화를 또 바꿨으면 무시
        form.elements.rate.value = rateInBase(r.rate, from);
        $('#rate-unit', el).textContent = baseLabel(from, to);
        note.className = 'text-[10px] text-ok-300 mt-1';
        setHTML(note, r.source === 'same' ? html`같은 통화예요.`
          : html`자동 · ${r.date || '오늘'} 기준${r.attribution ? html` · <a href="${r.attribution}" target="_blank" rel="noopener" class="underline">Rates By Exchange Rate API</a>` : ''} (저장해야 적용돼요)`);
      } catch (err) {
        if (my !== seq) return;
        note.className = 'text-[10px] text-warn-300 mt-1';
        note.textContent = err.message;
      }
    }
    form.addEventListener('change', (e) => { if (e.target.name === 'local_currency' || e.target.name === 'home_currency') fillRate(); });
    form.elements.rate.addEventListener('input', () => {
      seq++;
      const note = $('#rate-note', el);
      note.className = 'text-[10px] text-muted mt-1';
      note.textContent = '직접 입력 (저장해야 적용돼요)';
    });

    $('#budget-form', el).addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formValues(e.target);
      // 환율 칸은 100엔 단위로 보여줘서, 안 고쳤으면 저장하지 않음 (반올림으로 값이 바뀌지 않게)
      const rateTouched = String(v.rate) !== String(rateInBase(b.rate, b.local_currency)) || v.local_currency !== b.local_currency;
      const patch = changedFields(b, { local_currency: v.local_currency, home_currency: v.home_currency,
        ...(rateTouched ? { rate: rateFromBase(Number(v.rate), v.local_currency) || 1 } : {}),
        ...(v.base_amount != null ? { base_amount: Number(v.base_amount) || 0 } : {}) });
      if (Object.keys(patch).length) store.updateBudget(patch);
      toast('저장했어요.');
      closeSheet();
    });
    $('#topup-form', el)?.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formValues(e.target);
      if (!(Number(v.amount) > 0)) return;
      store.insert('budget_topups', { amount: Number(v.amount), note: v.note, topup_date: todayIn(store.trip.timezone), ...(ready ? { kind: 'budget' } : {}) });
      openBudgetSettings(store);
    });
    return delegate(el, {
      'set-mode': (btn) => setMoneyMode(store, btn.dataset.mode),
      'wallet-add': () => openWalletEditor(store, null),
      'wallet-edit': (btn) => openWalletEditor(store, btn.dataset.id),
      'use-charged-rate': () => {
        const r = chargedRate(saneCharges(store.list('budget_topups'), b.rate));
        if (!r) return;
        form.elements.rate.value = rateInBase(r, form.elements.local_currency.value);
        const note = $('#rate-note', el);
        note.className = 'text-[10px] text-ok-300 mt-1';
        note.textContent = '충전 기록의 평균 환율이에요 (저장해야 적용돼요)';
      },
      'fetch-rate': () => fillRate(),
      'save-topup': (btn) => {
        const box = el.querySelector(`[data-topup="${btn.dataset.id}"]`);
        const val = (f) => box.querySelector(`[data-f="${f}"]`).value.trim();
        const next = { amount: Number(val('amount')), topup_date: val('topup_date'), note: val('note') || null };
        if (!(next.amount > 0) || !next.topup_date) { toast('금액과 날짜를 확인해 주세요.', 'error'); return; }
        const patch = changedFields(store.get('budget_topups', btn.dataset.id), next);
        if (Object.keys(patch).length) store.update('budget_topups', btn.dataset.id, patch);
        toast('수정했어요.');
        openBudgetSettings(store);
      },
      'del-topup': (btn) => { closeSheet(); removeWithUndo(store, 'budget_topups', btn.dataset.id, '환전 기록을 지웠어요.'); },
    });
  });
}

// 돈 쓰는 방식 바꾸기. 공금으로 바꾸면 기본 지갑을 만들어 둠 (이름 · 들고 있는 사람은 바꿀 수 있음)
function setMoneyMode(store, mode) {
  const cur = moneyMode(store);
  if (mode === cur) return;
  if (mode === 'personal') {
    const used = store.list('expenses').some((e) => e.wallet_id) || store.list('budget_topups').some((t) => kindOf(t) !== 'budget');
    if (used) { toast('공금 지출 · 충전 기록이 있어서 바꿀 수 없어요. 기록을 지운 뒤 바꿔 주세요.', 'error'); return; }
  }
  const wallets = walletsOf(store);
  const me = store.me?.id || null;
  const ensure = (kind, name) => {
    if (!wallets.some((w) => w.kind === kind)) store.insert('trip_wallets', { kind, name, holder: me, sort_order: kind === 'card' ? 0 : 10 });
  };
  if (mode === 'pool_cash' || mode === 'pool_card') ensure('cash', '공금 현금');
  if (mode === 'pool_card') ensure('card', '공금 카드');
  store.updateBudget({ money_mode: mode });
  toast(mode === 'personal' ? '각자 내고 정산하는 방식으로 바꿨어요.' : '공금 지갑을 만들었어요. 이름과 들고 있는 사람을 확인해 주세요.');
  openBudgetSettings(store);
}

function openWalletEditor(store, id) {
  const w = id ? store.get('trip_wallets', id) : { kind: 'card', name: '', holder: store.me?.id, personal: false };
  if (!w) return;
  const members = store.activeMembers();
  const used = id && (store.list('expenses').some((e) => e.wallet_id === id)
    || store.list('budget_topups').some((t) => t.wallet_id === id || t.from_wallet === id));
  openSheet(html`
    <h3 class="text-base font-black text-strong mb-3">${id ? '지갑 수정' : '지갑 추가'}</h3>
    <form id="wallet-form" class="space-y-2.5">
      <div><label class="label">종류</label>
        <div class="grid grid-cols-2 gap-2">
          <select name="personal" class="input"><option value="">공금 (함께 씀)</option><option value="1" ${w.personal ? 'selected' : ''}>개인 (내 용돈)</option></select>
          <select name="kind" class="input"><option value="card">충전식 카드</option><option value="cash" ${w.kind === 'cash' ? 'selected' : ''}>현금</option></select>
        </div>
        <p class="text-[10px] text-faint mt-1">${id ? '바꾸면 이 지갑의 충전 · 지출 기록도 새 기준으로 다시 정산돼요.' : '개인 지갑은 잔액만 따로 보고, 그 지갑으로 낸 돈은 주인이 낸 것으로 정산해요.'}</p></div>
      <div><label class="label">이름 *</label><input name="name" class="input" required maxlength="20" value="${w.name || ''}" placeholder="예: 트래블월렛"></div>
      <div><label class="label">${w.personal ? '주인' : '들고 있는 사람 (개인 지갑은 주인)'}</label><select name="holder" class="input">
        ${w.personal ? '' : html`<option value="">정하지 않음 (모두 같이)</option>`}
        ${members.map((m) => html`<option value="${m.id}" ${m.id === w.holder ? 'selected' : ''}>${m.display_name}</option>`)}</select></div>
      <button class="btn-primary">${id ? '수정 저장' : '추가'}</button>
      ${id ? html`<button type="button" data-action="delete" ${used ? 'disabled' : ''} class="w-full py-2.5 rounded-xl bg-danger-500/10 text-danger-300 border border-danger-500/30 text-xs font-bold disabled:opacity-40">삭제</button>
        ${used ? html`<p class="text-[10px] text-faint">이 지갑을 쓴 기록이 있어서 지울 수 없어요.</p>` : ''}` : ''}
    </form>`, (el) => {
    const off = delegate(el, {
      delete: () => {
        if (used || !confirmAction('이 지갑을 지울까요?')) return;
        store.remove('trip_wallets', id); openBudgetSettings(store);
      },
    });
    $('#wallet-form', el).addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = formValues(ev.target);
      const data = { name: v.name.trim(), holder: v.holder || null };
      if (!data.name) return;
      const personal = v.personal === '1';
      if (personal && !data.holder) { toast('개인 지갑은 주인을 골라 주세요.', 'error'); return; }
      const kind = v.kind === 'cash' ? 'cash' : 'card';
      if (id) {
        const patch = changedFields(w, { ...data, personal, kind });
        if (Object.keys(patch).length) store.update('trip_wallets', id, patch);
        // 지갑으로 낸 지출의 결제 수단 · 낸 사람도 새 기준에 맞춤
        for (const x of store.list('expenses').filter((e) => e.wallet_id === id)) {
          const fix = changedFields(x, { method: kind, paid_by: personal ? data.holder : null });
          if (Object.keys(fix).length) store.update('expenses', x.id, fix);
        }
      } else {
        store.insert('trip_wallets', { ...data, kind, sort_order: (personal ? 100 : 0) + (kind === 'cash' ? 10 : 0), ...(personal ? { personal: true } : {}) });
      }
      openBudgetSettings(store);
    });
    return off;
  });
}
