// =====================================================================
// 정산 · 결산 화면 (경비에서 [정산 · 결산])
//  정산: 보낼 돈(원화) → 사람별 어디서 생긴 금액인지 → 송금 기록 · 정산 끝남 표시 · 환율
//  결산: 총액 · 사람별 · 항목별 · 날짜별 · 큰 지출 · 지출 지도 (받은 환급은 뺀 금액)
// =====================================================================
import { html, setHTML, delegate, formValues, $ } from '../../lib/dom.js';
import { openSheet, closeSheet, toast, emptyCard, copyText, removeWithUndo } from '../../components/ui.js';
import { money, dotDate, todayIn, rateText } from '../../lib/format.js';
import { color } from '../../lib/safe.js';
import { roundFor, isSettled } from '../../lib/settle.js';
import { spendingPins } from '../../lib/ledger.js';
import { reportOf } from '../../lib/report-model.js';
import { reportPaperHtml } from '../report-view.js';
import { reportTheme } from '../../lib/report-theme.js';
import { settleData, hasV20, hasV21 } from '../../lib/ledger-data.js';
import { refundCardHtml } from './settle-refund.js';
import { refundPending } from '../../lib/refund.js';
import { flowHtml, flowWarnings } from './settle-flow.js';
import { ic } from '../../lib/icon-html.js';
import { openFundEditor } from '../fund-editor.js';
import { openRefundReceive, openRefundAssign } from '../refund-receive.js';
import { createSpendMap } from '../spend-map.js';
import { CURRENCY_MONEY, unitOf } from '../../lib/currency.js';
import { navigate } from '../../router.js';
import { openMoveEditor } from '../move-editor.js';
import { openExpenseEditor } from '../expense-editor.js';

const VIEW_KEY = 'settle:view';
const chipCls = (on) => `touch-area flex-1 h-7 rounded-8 text-label2 whitespace-nowrap ${on ? 'bg-surface text-text font-semibold' : 'text-text-2'}`;
const HEAD = 'text-body2 font-semibold text-text';
const WARN = 'flex items-start gap-1.5 text-label2 text-caution-text break-keep';

// 남은 공금을 들고 있는 사람: 그대로 갖고, 그중 남의 몫은 보낼 · 받을 돈에 이미 들어 있음
function heldNote(x, H) {
  const others = -(x.parts.pool + x.parts.poolOwn);
  return html`<p class="text-label2 text-text-2 break-keep">보관 중인 공금 <b class="font-semibold tabular-nums text-text">${money(x.held, H)}</b>은 그대로 두세요. ${others >= 1 && others <= x.held + 1 ? '상대 몫은 ' : ''}위 금액에 반영했으니 따로 보내지 마세요.</p>`;
}

function transferText(store, d) {
  const H = d.budget.home_currency;
  const nm = (id) => store.member(id)?.display_name || '?';
  const lines = d.transfers.map((t) => `${nm(t.from)} → ${nm(t.to)}: ${money(t.amount, H)}`);
  return [`[${store.trip?.title || '여행'} 정산]`, ...(lines.length ? lines : ['주고받을 돈이 없어요.'])].join('\n');
}

export function mount(root, store) {
  let view = 'settle';
  let doneOpen = false;       // "이미 정산한 항목" 펼침 상태 (다시 그려도 유지)
  try { view = sessionStorage.getItem(VIEW_KEY) === 'report' ? 'report' : 'settle'; } catch {}
  let includePrepaid = true;
  let showAll = false;          // 정산 끝남 목록에 개인 돈 지출도
  const picked = new Set();
  let mapOpen = false; let spendMap = null;
  let flowOpen = false;
  const openMembers = new Set();   // 펼쳐 둔 사람별 내역

  setHTML(root, html`<div class="px-5 pt-2 pb-6">
    <div class="flex items-center gap-2 mb-1">
      <button data-action="st-back" class="icon-btn -ml-3" title="경비로" aria-label="경비로">${ic('chevL', 24)}</button>
      <div id="st-tabs" class="flex-1 flex p-1 gap-1 rounded-12 bg-fill"></div>
    </div>
    <div id="st-body" class="divide-y divide-line-3"></div>
    <div id="st-map-box" class="hidden mt-3 rounded-16 border border-line-3 overflow-hidden"></div>
  </div>`);

  function update() {
    const d = settleData(store);
    setHTML($('#st-tabs', root), html`<button data-action="st-view" data-v="settle" class="${chipCls(view === 'settle')}">정산</button>
      <button data-action="st-view" data-v="report" class="${chipCls(view === 'report')}">여행 결산</button>`);
    setHTML($('#st-body', root), view === 'settle' ? settleHtml(d) : reportHtml(d));
    drawMap(d);
  }

  function settleHtml(d) {
    const { budget: b, members, conv } = d;
    const H = b.home_currency; const L = b.local_currency;
    if (members.length < 2) return emptyCard('함께 가는 멤버가 있으면 누가 누구에게 얼마를 보내면 되는지 계산해 드려요.');
    const byId = new Map(d.balances.map((x) => [x.id, x]));
    const nm = (id) => store.member(id)?.display_name || '(알 수 없음)';
    const cl = (id) => color(store.member(id)?.color, 'var(--color-member-fallback)');
    const v20 = hasV20(store);
    const base = CURRENCY_MONEY[L]?.base || 1;
    const signed = (v) => html`<b class="font-semibold tabular-nums whitespace-nowrap ${v >= 0 ? 'text-positive-text' : 'text-negative-text'}">${v >= 0 ? '+' : '−'}${money(Math.abs(v), H)}</b>`;
    const line = (label, v) => (Math.abs(v) >= 1 ? html`<div class="flex justify-between gap-2"><span class="text-text-2">${label}</span>${signed(v)}</div>` : '');
    // 공금 지갑 잔액이 마이너스: 누구 돈으로 냈는지 기록이 빠짐 → 지금은 들고 있는 사람이 낸 것으로 계산됨
    const shortWallets = d.pool ? d.wallets.filter((w) => !w.personal).map((w) => ({ w, left: walletLeft(d, w) })).filter((x) => x.left < -0.5) : [];

    const candidates = d.expenses.filter((e) => !e.wallet_id && e.paid_by && (showAll || e.prepaid || e.settled_at))
      .sort((a, z) => Number(!!a.settled_at) - Number(!!z.settled_at) || String(z.spent_date).localeCompare(String(a.spent_date)));
    for (const id of [...picked]) if (!candidates.some((e) => e.id === id && !e.settled_at)) picked.delete(id);

    const v21 = hasV21(store);
    // 계산이 틀릴 수 있는 것은 답보다 위에
    const warns = [
      ...conv.issues.odd.map((t) => html`<button data-action="st-move" data-id="${t.id}" class="w-full min-h-11 text-left ${WARN}">${ic('warn', 16)}<span>${dotDate(t.topup_date)} 충전 ${money(t.amount, L)} = ${money(t.home_amount, H)} 은 환율이 이상해서 설정 환율로 계산했어요. 눌러서 고치기</span></button>`),
      ...(conv.issues.missing.length ? [html`<div><p class="text-label2 text-text-2">원화를 안 적은 충전 ${conv.issues.missing.length}건은 설정 환율로 계산했어요.</p>
        <div class="flex flex-wrap gap-2 mt-2">${conv.issues.missing.map((t) => html`<button data-action="st-move" data-id="${t.id}" class="btn btn-s btn-fill">${dotDate(t.topup_date)} ${money(t.amount, L)}</button>`)}</div></div>`] : []),
      ...shortWallets.map(({ w, left }) => html`<div class="space-y-2">
        <p class="${WARN} font-semibold">${ic('warn', 16)}${w.name}: ${money(-left, L)} 모자라요</p>
        <p class="text-label2 text-text-2 break-keep">지금은 ${w.holder ? `${nm(w.holder)}이(가)` : '모두가 똑같이'} 낸 것으로 계산해요. 실제와 다르면 고쳐 주세요.</p>
        <button data-action="st-own" data-id="${w.id}" data-amount="${Math.round(-left * 100) / 100}" class="btn btn-m btn-fill w-full">용돈을 같이 썼어요 (옮기기)</button>
        <button data-action="st-fix" data-id="${w.id}" class="btn btn-m btn-fill w-full">다른 지갑으로 낸 지출이 있어요 (고치기)</button>
      </div>`),
      ...(v21 ? flowWarnings(d) : []),
    ];

    return html`<div id="st-cols" class="divide-y divide-line-3"><div class="divide-y divide-line-3">
      ${warns.length ? html`<section class="py-3 space-y-3">${warns}</section>` : ''}

      <section class="py-4">
        <div class="flex items-center justify-between mb-1">
          <span class="${HEAD}">이렇게 보내면 끝나요</span>
          <button data-action="st-copy" class="touch-area flex items-center gap-1 text-label2 font-semibold text-brand-text">${ic('copy', 16)}복사</button></div>
        ${d.transfers.length ? html`<div class="divide-y divide-line-3">${d.transfers.map((t) => html`<div class="flex items-center gap-1.5 py-3">
            <b class="text-body2 font-semibold truncate" data-ink style="--ink:${cl(t.from)}">${nm(t.from)}</b>${ic('arrowR', 16, 'text-text-3')}<b class="text-body2 font-semibold truncate" data-ink style="--ink:${cl(t.to)}">${nm(t.to)}</b>
            <span class="ml-auto text-right"><b class="block text-title3 font-bold tabular-nums whitespace-nowrap text-text">${money(t.amount, H)}</b>
              ${H !== L && Number(b.rate) > 0 ? html`<span class="block text-caption1 text-text-2 tabular-nums">설정 환율로 약 ${money(roundFor(L)(t.amount / Number(b.rate)), L)}</span>` : ''}</span></div>`)}</div>`
          : html`<p class="flex items-center gap-1.5 py-2 text-label1 text-positive-text">${ic('check', 16)}주고받을 돈이 없어요.</p>`}
        ${v20 ? html`<button data-action="st-sent-add" class="btn btn-m btn-fill w-full mt-2">${ic('plus', 16)}송금 기록 (일부만 보낸 것도)</button>` : html`<p class="text-label2 text-caution-text mt-2">송금 기록 · 정산 끝남 표시는 migration_020 SQL 적용 뒤에 쓸 수 있어요.</p>`}
      </section>

      ${v21 ? refundCardHtml(store, d) : ''}
      </div><div class="divide-y divide-line-3">

      <section class="py-2">
        <div class="divide-y divide-line-3">${members.map((m) => {
          const x = byId.get(m.id) || { net: 0, paid: 0, owed: 0, held: 0, parts: { pool: 0, poolOwn: 0, advance: 0, prepaid: 0, sent: 0 } };
          return html`<details data-keep="m:${m.id}" ${openMembers.has(m.id) ? 'open' : ''}>
            <summary class="flex items-center gap-2 min-h-11 py-2 cursor-pointer">
              <b class="text-body2 font-semibold truncate" data-ink style="--ink:${cl(m.id)}">${m.display_name}</b>
              <span class="ml-auto flex items-center gap-1.5 text-label1 whitespace-nowrap">${Math.abs(x.net) < 1 ? html`<span class="text-text-2">주고받을 돈 없음</span>`
                : html`<span class="text-text-2">${x.net > 0 ? '받을 돈' : '보낼 돈'}</span> <b class="font-bold tabular-nums ${x.net > 0 ? 'text-positive-text' : 'text-negative-text'}">${money(Math.abs(x.net), H)}</b>`}</span>
              ${ic('chevD', 16, 'text-text-3')}</summary>
            <div class="pb-3 space-y-1.5 text-label2">
              ${d.pool && Math.abs(x.parts.pool) < 1 ? html`<p class="text-text-2">함께 쓴 공금: 모은 돈으로 해결</p>` : line(x.held >= 1 ? '공금 정리 (보관 중인 돈 반영)' : x.parts.pool < 0 ? '함께 쓴 공금에서 채울 돈' : '공금에서 돌려받을 돈', x.parts.pool)}
              ${line('공금에서 개인으로 쓴 돈', x.parts.poolOwn)}
              ${line('개인 돈 · 용돈으로 낸 것 정리', x.parts.advance)}
              ${line('사전 결제 (안 끝난 것)', x.parts.prepaid)}
              ${line('택스리펀 정리', x.parts.refund || 0)}
              ${line('이미 주고받은 돈', x.parts.sent)}
              ${x.held >= 1 ? heldNote(x, H) : ''}
              <p class="text-caption1 text-text-2">넣은 돈 · 낸 돈 ${money(x.paid, H)} · 쓴 몫 ${money(x.owed, H)}${d.pool ? ` · 들고 있는 공금 ${money(x.held, H)}` : ''}</p>
            </div>
          </details>`;
        })}</div>
        <p class="text-caption1 text-text-2 pt-1">+ 는 받을 돈, − 는 보낼 돈이에요. 줄을 모두 더하면 위 금액이 돼요.</p>
      </section>

      ${v21 ? flowHtml(store, d, { open: flowOpen }) : ''}

      ${d.sentRows.length ? html`<section class="py-4"><p class="${HEAD} mb-1">송금 기록</p>
        <div class="divide-y divide-line-3">${d.sentRows.map((t) => html`<div class="flex items-center gap-2 text-label2">
          <span class="flex-1 min-w-0 truncate py-2 text-text">${dotDate(t.topup_date)} · ${nm(t.from_member)} → ${nm(t.to_member)}${t.note ? ` · ${t.note}` : ''}</span>
          <b class="font-semibold tabular-nums">${money(conv.transferValue(t), H)}</b>
          <button data-action="st-sent-del" data-id="${t.id}" class="icon-btn -mr-3" title="삭제" aria-label="삭제">${ic('trash', 16)}</button></div>`)}</div></section>` : ''}

      ${v20 ? html`<details class="py-2" data-keep="done" ${doneOpen ? 'open' : ''}>
        <summary class="flex items-center gap-2 min-h-11 cursor-pointer"><span class="${HEAD}">이미 정산한 항목 표시</span><span class="ml-auto text-label2 text-text-2">끝남 ${d.expenses.filter(isSettled).length}건</span>${ic('chevD', 16, 'text-text-3')}</summary>
        <p class="text-label2 text-text-2 mb-1 break-keep">따로 이미 정산한 결제는 골라서 빼요. 위 송금 기록에 넣은 돈은 여기서 또 표시하지 마세요(두 번 빠져요).</p>
        <label class="flex items-center gap-2 min-h-11 text-label1 text-text"><input type="checkbox" data-action="st-show-all" ${showAll ? 'checked' : ''} class="w-5 h-5 accent-brand">개인 돈 현지 지출도 보기</label>
        ${candidates.length ? candidates.map((e) => html`<div class="flex items-center gap-2 min-h-11 border-t border-line-3 text-label2">
          ${e.settled_at ? html`<button data-action="st-unsettle" data-id="${e.id}" class="btn btn-s btn-fill">끝남 · 풀기</button>`
            : html`<input type="checkbox" data-action="st-pick" data-id="${e.id}" ${picked.has(e.id) ? 'checked' : ''} class="w-5 h-5 flex-shrink-0 accent-brand">`}
          <button data-action="st-expense" data-id="${e.id}" class="flex-1 min-w-0 min-h-11 text-left truncate ${e.settled_at ? 'text-text-2' : 'text-text'}">${e.prepaid ? '[사전] ' : ''}${e.place_name} · ${nm(e.paid_by)}</button>
          <b class="font-semibold tabular-nums whitespace-nowrap">${money(e.amount, e.currency)}</b></div>`) : html`<p class="text-label2 text-text-2 py-2">표시할 항목이 없어요.</p>`}
        <button data-action="st-settle-picked" class="btn-primary mt-2">선택한 항목 정산 끝남</button>
      </details>` : ''}

      ${H !== L ? html`<section class="py-4 space-y-2">
        <p class="${HEAD}">정산 환율</p>
        ${v20 ? html`<div class="flex p-1 gap-1 rounded-12 bg-fill">
          <button data-action="st-rate" data-v="charged" class="${chipCls(d.mode === 'charged')}">환전할 때 환율</button>
          <button data-action="st-rate" data-v="fixed" class="${chipCls(d.mode === 'fixed')}">설정 환율 하나</button></div>` : ''}
        ${d.mode === 'charged' && d.pool ? d.wallets.map((w) => html`<div class="flex justify-between gap-2 text-label2 text-text-2"><span class="truncate">${w.name}</span>
          <span class="tabular-nums whitespace-nowrap">${base.toLocaleString('ko-KR')}${unitOf(L) ?? L} = ${money(conv.rateOf(w.id) * base, H)}</span></div>`) : ''}
        <p class="text-label2 text-text-2 break-keep">${d.mode === 'charged' ? `지갑마다 실제로 낸 원화의 평균이에요. 개인 현금 · 카드로 낸 ${unitOf(L) ?? L}는 설정 환율(${rateText(b)})이에요.` : `모든 금액을 ${rateText(b)} 로 계산해요.`} 원화로 낸 돈은 그대로예요.</p>
      </section>` : ''}
      </div></div>`;
  }

  function walletLeft(d, w) {
    let v = 0;
    for (const t of d.topups) {
      if (t.wallet_id === w.id) v += Number(t.amount) || 0;
      if (t.from_wallet === w.id) v -= Number(t.amount) || 0;
    }
    for (const e of d.expenses) if (e.wallet_id === w.id) v -= d.localOf(e);
    return v;
  }

  function reportHtml(d) {
    if (!d.expenses.length) return emptyCard('아직 지출이 없어요.');
    const pins = spendingPins(d.expenses.filter((e) => includePrepaid || !e.prepaid), (pid) => store.get('places', pid), d.netAmount);
    return html`
      <div class="flex items-center gap-2 py-2">
        <label class="flex items-center gap-2 min-h-11 text-label1 text-text mr-auto"><input type="checkbox" data-action="st-prepaid" ${includePrepaid ? 'checked' : ''} class="w-5 h-5 accent-brand">사전 결제 포함</label>
        <button data-action="st-export" class="btn btn-s btn-fill">${ic('download', 16)}내보내기 (이미지 · CSV)</button>
      </div>
      ${reportPaperHtml(reportOf(store, d, { includePrepaid }), reportTheme())}
      <div class="pt-3"><button data-action="st-map" class="btn btn-m btn-fill w-full">${ic('map', 16)}${mapOpen ? '지도 접기' : `지출 지도 보기 (${pins.length}곳)`}</button></div>`;
  }

  // 지출 지도: 저장한 위치 또는 연결한 장소 (views/spend-map.js)
  function drawMap(d) {
    const box = $('#st-map-box', root);
    const show = view === 'report' && mapOpen;
    box.classList.toggle('hidden', !show);
    if (!show) return;
    spendMap ||= createSpendMap(box, { store, onExpense: (id) => openExpenseEditor(store, id) });
    spendMap.update({ rows: d.expenses.filter((e) => includePrepaid || !e.prepaid), value: d.netAmount, currency: d.budget.home_currency });
  }

  // 이 지갑으로 적은 지출 (최근 것부터). 눌러서 "어디서 냈나"를 바꾸거나 나눠 적음
  function openWalletExpenses(walletId) {
    const rows = store.list('expenses').filter((e) => e.wallet_id === walletId)
      .sort((a, b) => `${b.spent_date} ${b.spent_time || ''}`.localeCompare(`${a.spent_date} ${a.spent_time || ''}`));
    openSheet(html`<h3 class="text-headline font-semibold text-text mb-1">${store.get('trip_wallets', walletId)?.name || '지갑'} 지출</h3>
      <p class="text-label2 text-text-2 mb-2 break-keep">실제로 다른 지갑에서 낸 지출을 눌러 "어디서 냈나"를 바꿔 주세요. 한 결제를 나눠 냈으면 [+ 여러 지갑으로 나눠 냈어요]를 쓰세요.</p>
      ${rows.length ? rows.map((e) => html`<button data-action="pick" data-id="${e.id}" class="w-full min-h-11 flex items-center justify-between gap-2 py-2 border-t border-line-3 text-label1 text-left">
        <span class="truncate text-text">${dotDate(e.spent_date)} ${e.place_name}</span><b class="font-semibold tabular-nums whitespace-nowrap">${money(e.amount, e.currency)}</b></button>`)
        : html`<p class="text-label2 text-text-2">이 지갑으로 적은 지출이 없어요. 인출 · 옮기기 기록을 확인해 주세요.</p>`}`,
    (el) => delegate(el, { pick: (btn) => openExpenseEditor(store, btn.dataset.id) }));
  }

  function openSentEditor() {
    const d = settleData(store);
    const H = d.budget.home_currency; const rate = Number(d.budget.rate) || 1;
    const first = d.transfers[0];
    const opts = (sel) => d.members.map((m) => html`<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${m.display_name}</option>`);
    openSheet(html`<h3 class="text-headline font-semibold text-text mb-3">송금 기록</h3>
      <form id="sent-form" class="space-y-3">
        <div class="grid grid-cols-2 gap-2"><div><label class="label">보낸 사람</label><select name="from_member" class="input">${opts(first?.from)}</select></div>
          <div><label class="label">받은 사람</label><select name="to_member" class="input">${opts(first?.to ?? d.members[1]?.id)}</select></div></div>
        <div><label class="label">보낸 금액 (${unitOf(H) ?? H})</label><input name="home_amount" type="number" min="0" step="any" inputmode="decimal" class="input !text-title3 font-bold tabular-nums" required value="${first ? first.amount : ''}"></div>
        <input type="date" name="topup_date" class="input" value="${todayIn(store.trip.timezone)}">
        <input name="note" class="input" maxlength="100" placeholder="메모">
        <button class="btn-primary">기록</button></form>`, (el) => {
      $('#sent-form', el).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const v = formValues(ev.target);
        const home = Number(v.home_amount);
        if (!(home > 0)) { toast('금액을 입력해 주세요.', 'error'); return; }
        if (v.from_member === v.to_member) { toast('보낸 사람과 받은 사람이 같아요.', 'error'); return; }
        store.insert('budget_topups', { kind: 'settle', from_member: v.from_member, to_member: v.to_member, home_amount: home,
          amount: Math.max(0.01, Math.round((home / rate) * 100) / 100), topup_date: v.topup_date || todayIn(store.trip.timezone), note: v.note });
        closeSheet();
        toast('송금을 기록했어요.');
      });
    });
  }

  const off = delegate(root, {
    // 경비에서 들어왔으면 기록을 되돌려서(휴대폰 뒤로가기와 같게), 주소로 바로 열었으면 경비로 바꿔치기
    'st-back': () => {
      let from = false;
      try { from = sessionStorage.getItem('settle:from') === '1'; sessionStorage.removeItem('settle:from'); } catch { /* 무시 */ }
      if (from && history.length > 1) history.back();
      else navigate(`/${location.hash.includes('/admin/') ? 'admin/' : ''}trip/${store.tripId}/budget`, { replace: true });
    },
    'st-view': (el) => { view = el.dataset.v; try { sessionStorage.setItem(VIEW_KEY, view); } catch {} update(); },
    'st-export': async () => {
      const { openReportExport } = await import('../report-export.js');
      openReportExport(store, { includePrepaid, onTheme: update });
    },
    'st-copy': () => copyText(transferText(store, settleData(store)), '정산 목록'),
    'st-own': (el) => openMoveEditor(store, 'transfer', null, { wallet_id: el.dataset.id, amount: Number(el.dataset.amount) }),
    'st-fix': (el) => openWalletExpenses(el.dataset.id),
    'st-move': (el) => { const t = store.get('budget_topups', el.dataset.id); if (t) openMoveEditor(store, t.kind, t.id); },
    'st-expense': (el) => openExpenseEditor(store, el.dataset.id),
    'st-sent-add': openSentEditor,
    'st-sent-del': (el) => removeWithUndo(store, 'budget_topups', el.dataset.id, '송금 기록을 삭제했어요.'),
    'st-unsettle': (el) => store.update('expenses', el.dataset.id, { settled_at: null }),
    'st-settle-picked': () => {
      if (!picked.size) { toast('항목을 먼저 골라 주세요.'); return; }
      const at = new Date().toISOString();
      const list = [...picked];
      picked.clear();
      list.forEach((id) => store.update('expenses', id, { settled_at: at }));
      toast(`${list.length}건을 정산 끝남으로 표시했어요.`, 'info', { action: { label: '되돌리기', onClick: () => list.forEach((id) => store.update('expenses', id, { settled_at: null })) } });
    },
    'st-rate': (el) => store.updateBudget({ rate_mode: el.dataset.v }),
    'st-map': () => { mapOpen = !mapOpen; if (!mapOpen) spendMap?.hide(); update(); },
    'st-fund': () => openFundEditor(store),
    'st-refund': (btn) => openRefundReceive(store, btn.dataset.to ? store.list('expenses').filter((e) => refundPending(e) && e.refund_to === btn.dataset.to).map((e) => e.id) : []),
    'st-refund-assign': () => openRefundAssign(store),
  });
  // 체크박스는 click 위임(기본 동작 막음) 대신 change 로
  const onChange = (ev) => {
    const t = ev.target;
    if (t.dataset.action === 'st-pick') { if (t.checked) picked.add(t.dataset.id); else picked.delete(t.dataset.id); }
    else if (t.dataset.action === 'st-show-all') { showAll = t.checked; update(); }
    else if (t.dataset.action === 'st-prepaid') { includePrepaid = t.checked; update(); }
  };
  root.addEventListener('change', onChange);
  const onToggle = (ev) => {
    if (ev.target.dataset?.keep === 'done') doneOpen = ev.target.open;
    else if (ev.target.dataset?.keep === 'added') flowOpen = ev.target.open;
    else if (ev.target.dataset?.keep?.startsWith('m:')) {
      const id = ev.target.dataset.keep.slice(2);
      if (ev.target.open) openMembers.add(id); else openMembers.delete(id);
    }
  };
  root.addEventListener('toggle', onToggle, true);
  update();
  return { update, destroy: () => { off(); root.removeEventListener('change', onChange); root.removeEventListener('toggle', onToggle, true); spendMap?.destroy(); spendMap = null; } };
}
