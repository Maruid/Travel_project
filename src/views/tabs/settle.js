// =====================================================================
// 정산 · 결산 화면 (경비에서 [정산 · 결산])
//  정산: 보낼 돈(원화) → 사람별 어디서 생긴 금액인지 → 송금 기록 · 정산 끝남 표시 · 환율
//  결산: 총액 · 사람별 · 항목별 · 날짜별 · 큰 지출 · 지출 지도 (받은 환급은 뺀 금액)
// =====================================================================
import { html, setHTML, delegate, formValues, $ } from '../../lib/dom.js';
import { openSheet, closeSheet, toast, emptyCard, copyText, removeWithUndo } from '../../components/ui.js';
import { money, approxMoney, dayLabel, todayIn, rateText } from '../../lib/format.js';
import { CAT_ICON, CAT_COLOR } from '../../lib/expense-view.js';
import { color } from '../../lib/safe.js';
import { roundFor, isSettled } from '../../lib/settle.js';
import { tripReport, spendingPins } from '../../lib/ledger.js';
import { settleData, hasV20, hasV21 } from '../../lib/ledger-data.js';
import { refundCardHtml } from './settle-refund.js';
import { refundPending } from '../../lib/refund.js';
import { flowHtml } from './settle-flow.js';
import { openFundEditor } from '../fund-editor.js';
import { openRefundReceive, openRefundAssign } from '../refund-receive.js';
import { createSpendMap } from '../spend-map.js';
import { CURRENCY_MONEY, unitOf } from '../../lib/currency.js';
import { navigate } from '../../router.js';
import { openMoveEditor } from '../move-editor.js';
import { openExpenseEditor } from '../expense-editor.js';

const VIEW_KEY = 'settle:view';
const chipCls = (on) => `flex-1 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap ${on ? 'bg-slate-700 text-white' : 'text-slate-400'}`;

// 남은 공금을 들고 있는 사람: 그대로 갖고, 그중 남의 몫은 보낼 · 받을 돈에 이미 들어 있음
function heldNote(x, H) {
  const others = -(x.parts.pool + x.parts.poolOwn);
  return html`<p class="p-2 rounded-lg bg-night-950/60 border border-white/10 text-slate-300"><i class="fa-solid fa-wallet mr-1 text-slate-400"></i>보관 중인 공금 <b class="font-mono">${money(x.held, H)}</b>은 그대로 갖고 있으면 돼요.${others >= 1 && others <= x.held + 1
    ? ` 그중 ${money(others, H)}은 상대 몫이라 위 금액에 이미 반영했어요.` : ' 위 금액에 이미 반영했어요.'} 따로 나눠 보내지 마세요.</p>`;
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

  setHTML(root, html`<div class="p-3 space-y-2.5">
    <div class="flex items-center gap-2">
      <button data-action="st-back" class="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex-shrink-0" title="경비로"><i class="fa-solid fa-arrow-left text-xs"></i></button>
      <div id="st-tabs" class="flex-1 flex p-0.5 rounded-xl bg-slate-800/70 border border-white/5"></div>
    </div>
    <div id="st-body" class="space-y-2.5"></div>
    <div id="st-map-box" class="hidden glass-card rounded-2xl overflow-hidden"></div>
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
    const cl = (id) => color(store.member(id)?.color, '#e2e8f0');
    const v20 = hasV20(store);
    const base = CURRENCY_MONEY[L]?.base || 1;
    const signed = (v) => html`<b class="font-mono whitespace-nowrap ${v >= 0 ? 'text-emerald-300' : 'text-rose-300'}">${v >= 0 ? '+' : '−'}${money(Math.abs(v), H)}</b>`;
    const line = (label, v) => (Math.abs(v) >= 1 ? html`<div class="flex justify-between gap-2"><span class="text-slate-400">${label}</span>${signed(v)}</div>` : '');
    // 공금 지갑 잔액이 마이너스: 누구 돈으로 냈는지 기록이 빠짐 → 지금은 들고 있는 사람이 낸 것으로 계산됨
    const shortWallets = d.pool ? d.wallets.filter((w) => !w.personal).map((w) => ({ w, left: walletLeft(d, w) })).filter((x) => x.left < -0.5) : [];

    const candidates = d.expenses.filter((e) => !e.wallet_id && e.paid_by && (showAll || e.prepaid || e.settled_at))
      .sort((a, z) => Number(!!a.settled_at) - Number(!!z.settled_at) || String(z.spent_date).localeCompare(String(a.spent_date)));
    for (const id of [...picked]) if (!candidates.some((e) => e.id === id && !e.settled_at)) picked.delete(id);

    const v21 = hasV21(store);
    return html`
      ${v21 ? flowHtml(store, d, { open: flowOpen }) : ''}
      ${conv.issues.odd.map((t) => html`<button data-action="st-move" data-id="${t.id}" class="w-full text-left p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/40 text-[11px] text-amber-100">
        <i class="fa-solid fa-triangle-exclamation mr-1"></i>${dayLabel(t.topup_date)} 충전 ${money(t.amount, L)} = ${money(t.home_amount, H)} 은 환율이 이상해서 설정 환율로 계산했어요. 눌러서 고치기</button>`)}
      ${conv.issues.missing.length ? html`<div class="p-2.5 rounded-xl bg-slate-800/70 text-[11px] text-slate-300">원화를 안 적은 충전 ${conv.issues.missing.length}건은 설정 환율로 계산했어요.
        <span class="flex flex-wrap gap-1 mt-1">${conv.issues.missing.map((t) => html`<button data-action="st-move" data-id="${t.id}" class="btn-ghost !py-1">${dayLabel(t.topup_date)} ${money(t.amount, L)}</button>`)}</span></div>` : ''}
      ${shortWallets.map(({ w, left }) => html`<div class="p-3 rounded-2xl bg-amber-500/10 border border-amber-400/50 text-[11px] text-amber-100 space-y-1.5">
        <p class="font-bold"><i class="fa-solid fa-triangle-exclamation mr-1"></i>${w.name}: ${money(-left, L)} 모자라요</p>
        <p>지금은 모자란 돈을 ${w.holder ? `${nm(w.holder)}이(가) 낸 것으로` : '모두가 똑같이 낸 것으로'} 계산해요. 실제와 다르면 정산 금액이 틀려요.</p>
        <button data-action="st-own" data-id="${w.id}" data-amount="${Math.round(-left * 100) / 100}" class="btn-ghost w-full">같은 카드 · 지갑의 용돈분을 썼어요 (옮기기)</button>
        <button data-action="st-fix" data-id="${w.id}" class="btn-ghost w-full">다른 지갑으로 낸 지출이 있어요 (고치기)</button>
      </div>`)}

      ${v21 ? refundCardHtml(store, d) : ''}

      <div class="glass-card p-3 rounded-2xl">
        <div class="flex items-center justify-between mb-1.5">
          <span class="text-xs font-bold text-slate-200">이렇게 보내면 끝나요</span>
          <button data-action="st-copy" class="text-[11px] text-neon-cyan">복사</button></div>
        ${d.transfers.length ? d.transfers.map((t) => html`<div class="flex items-center gap-1.5 text-xs p-2.5 rounded-xl bg-night-950/60 border border-white/5 mb-1">
            <b class="truncate" style="color:${cl(t.from)}">${nm(t.from)}</b><i class="fa-solid fa-arrow-right text-[9px] text-slate-500"></i><b class="truncate" style="color:${cl(t.to)}">${nm(t.to)}</b>
            <span class="ml-auto text-right"><b class="font-mono text-base text-white">${money(t.amount, H)}</b>
              ${H !== L && Number(b.rate) > 0 ? html`<span class="block text-[9px] text-slate-500">설정 환율로 약 ${money(roundFor(L)(t.amount / Number(b.rate)), L)}</span>` : ''}</span></div>`)
          : html`<p class="text-[11px] text-emerald-300"><i class="fa-solid fa-check mr-1"></i>주고받을 돈이 없어요.</p>`}
        ${v20 ? html`<button data-action="st-sent-add" class="btn-ghost w-full mt-1"><i class="fa-solid fa-paper-plane mr-1"></i>송금 기록 (일부만 보낸 것도)</button>` : html`<p class="text-[10px] text-amber-200 mt-1">송금 기록 · 정산 끝남 표시는 migration_020 SQL 적용 뒤에 쓸 수 있어요.</p>`}
      </div>

      ${members.map((m) => {
        const x = byId.get(m.id) || { net: 0, paid: 0, owed: 0, held: 0, parts: { pool: 0, poolOwn: 0, advance: 0, prepaid: 0, sent: 0 } };
        return html`<div class="glass-card p-3 rounded-2xl text-[11px] space-y-1">
          <div class="flex justify-between items-center"><b class="text-xs" style="color:${cl(m.id)}">${m.display_name}</b>
            ${Math.abs(x.net) < 1 ? html`<b class="text-emerald-300">주고받을 돈 없음 ✓</b>`
              : html`<b class="${x.net > 0 ? 'text-emerald-400' : 'text-rose-400'}">${x.net > 0 ? '받을 돈' : '보낼 돈'} <span class="font-mono">${money(Math.abs(x.net), H)}</span></b>`}</div>
          ${d.pool && Math.abs(x.parts.pool) < 1 ? html`<p class="text-slate-500">함께 쓴 공금: 모은 돈으로 해결 ✓</p>` : line(x.held >= 1 ? '공금 정리 (보관 중인 돈 반영)' : x.parts.pool < 0 ? '함께 쓴 공금에서 채울 돈' : '공금에서 돌려받을 돈', x.parts.pool)}
          ${line('공금에서 개인으로 쓴 돈', x.parts.poolOwn)}
          ${line('개인 돈 · 용돈으로 낸 것 정리', x.parts.advance)}
          ${line('사전 결제 (안 끝난 것)', x.parts.prepaid)}
          ${line('택스리펀 정리', x.parts.refund || 0)}
          ${line('이미 주고받은 돈', x.parts.sent)}
          ${x.held >= 1 ? heldNote(x, H) : ''}
          <details class="text-[10px] text-slate-500"><summary class="cursor-pointer">전체 금액 보기</summary>
            넣은 돈 · 낸 돈 ${money(x.paid, H)} · 쓴 몫 ${money(x.owed, H)}${d.pool ? ` · 들고 있는 공금 ${money(x.held, H)}` : ''}</details>
        </div>`;
      })}
      <p class="text-[10px] text-slate-500 px-1">+ 는 받을 돈, − 는 보낼 돈이에요. 줄을 모두 더하면 위 금액이 돼요.</p>

      ${d.sentRows.length ? html`<div class="glass-card p-3 rounded-2xl"><p class="text-xs font-bold text-slate-200 mb-1">송금 기록</p>
        ${d.sentRows.map((t) => html`<div class="flex items-center gap-2 text-[11px] py-1">
          <span class="flex-1 truncate">${dayLabel(t.topup_date)} · ${nm(t.from_member)} → ${nm(t.to_member)}${t.note ? ` · ${t.note}` : ''}</span>
          <b class="font-mono">${money(conv.transferValue(t), H)}</b>
          <button data-action="st-sent-del" data-id="${t.id}" class="text-rose-300 px-1" title="삭제"><i class="fa-solid fa-xmark"></i></button></div>`)}</div>` : ''}

      ${v20 ? html`<details class="glass-card p-3 rounded-2xl" data-keep="done" ${doneOpen ? 'open' : ''}>
        <summary class="text-xs font-bold text-slate-200 cursor-pointer">이미 정산한 항목 표시 <span class="font-normal text-slate-400">끝남 ${d.expenses.filter(isSettled).length}건</span></summary>
        <p class="text-[10px] text-slate-500 my-1">따로 이미 정산한 결제는 골라서 빼요. 위 송금 기록에 넣은 돈은 여기서 또 표시하지 마세요(두 번 빠져요).</p>
        <label class="flex items-center gap-1.5 text-[11px] text-slate-300 mb-1"><input type="checkbox" data-action="st-show-all" ${showAll ? 'checked' : ''} class="accent-cyan-400">개인 돈 현지 지출도 보기</label>
        ${candidates.length ? candidates.map((e) => html`<div class="flex items-center gap-2 py-1.5 border-t border-white/5 text-[11px]">
          ${e.settled_at ? html`<button data-action="st-unsettle" data-id="${e.id}" class="text-emerald-300 whitespace-nowrap"><i class="fa-solid fa-circle-check mr-1"></i>끝남 · 풀기</button>`
            : html`<input type="checkbox" data-action="st-pick" data-id="${e.id}" ${picked.has(e.id) ? 'checked' : ''} class="accent-emerald-400 w-4 h-4">`}
          <button data-action="st-expense" data-id="${e.id}" class="flex-1 min-w-0 text-left truncate ${e.settled_at ? 'text-slate-500' : 'text-slate-200'}">${e.prepaid ? '[사전] ' : ''}${e.place_name} · ${nm(e.paid_by)}</button>
          <b class="font-mono whitespace-nowrap">${money(e.amount, e.currency)}</b></div>`) : html`<p class="text-[11px] text-slate-500">표시할 항목이 없어요.</p>`}
        <button data-action="st-settle-picked" class="btn-primary mt-2">선택한 항목 정산 끝남</button>
      </details>` : ''}

      ${H !== L ? html`<div class="glass-card p-3 rounded-2xl text-[11px] space-y-1.5">
        <p class="text-xs font-bold text-slate-200">정산 환율</p>
        ${v20 ? html`<div class="flex p-0.5 rounded-xl bg-slate-800/70">
          <button data-action="st-rate" data-v="charged" class="${chipCls(d.mode === 'charged')}">환전할 때 환율</button>
          <button data-action="st-rate" data-v="fixed" class="${chipCls(d.mode === 'fixed')}">설정 환율 하나</button></div>` : ''}
        ${d.mode === 'charged' && d.pool ? d.wallets.map((w) => html`<div class="flex justify-between text-slate-400"><span class="truncate">${w.name}</span>
          <span class="font-mono">${base.toLocaleString('ko-KR')}${unitOf(L) ?? L} = ${money(conv.rateOf(w.id) * base, H)}</span></div>`) : ''}
        <p class="text-[10px] text-slate-500">${d.mode === 'charged' ? `지갑마다 실제로 낸 원화의 평균이에요. 개인 현금 · 카드로 낸 ${unitOf(L) ?? L}는 설정 환율(${rateText(b)})이에요.` : `모든 금액을 ${rateText(b)} 로 계산해요.`} 원화로 낸 돈은 그대로예요.</p>
      </div>` : ''}`;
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
    const { budget: b, members, conv } = d;
    const H = b.home_currency;
    const r = tripReport({ expenses: d.expenses, memberIds: members.map((m) => m.id), toAmount: d.netAmount, includePrepaid });
    const refunded = d.expenses.filter((e) => includePrepaid || !e.prepaid).reduce((s, e) => s + conv.refundValue(e), 0);
    if (!r.count && !d.expenses.length) return emptyCard('아직 지출이 없어요.');
    const maxCat = Math.max(1, ...r.byCat.map((x) => x.total));
    const maxDay = Math.max(1, ...r.byDay.map((x) => x.total));
    const bar = (label, v, max, clr, ic) => html`<div class="text-[11px]"><div class="flex justify-between gap-2"><span class="truncate text-slate-200">${ic ? html`<i class="fa-solid ${ic} w-4" style="color:${clr}"></i> ` : ''}${label}</span><b class="font-mono whitespace-nowrap">${money(v, H)}</b></div>
      <div class="h-1.5 rounded-full bg-slate-800 overflow-hidden mt-0.5"><div class="h-full" style="width:${((v / max) * 100).toFixed(1)}%;background:${clr}"></div></div></div>`;
    const card = (title, body) => html`<div class="glass-card p-3 rounded-2xl space-y-1.5"><p class="text-xs font-bold text-slate-200">${title}</p>${body}</div>`;
    const pins = spendingPins(d.expenses.filter((e) => includePrepaid || !e.prepaid), (pid) => store.get('places', pid), d.netAmount);
    return html`
      <button data-action="st-export" class="btn-ghost w-full py-2.5"><i class="fa-solid fa-file-export mr-1"></i>내보내기 (이미지 · CSV)</button>
      <div class="glass-card p-3 rounded-2xl">
        <label class="flex items-center gap-1.5 text-[11px] text-slate-300 float-right"><input type="checkbox" data-action="st-prepaid" ${includePrepaid ? 'checked' : ''} class="accent-violet-400">사전 결제 포함</label>
        <p class="text-[10px] text-slate-400">여행에서 쓴 돈</p>
        <p class="text-2xl font-black font-mono text-white">${money(r.total, H)}</p>
        <p class="text-[11px] text-slate-400">${r.count}건 · 함께 ${approxMoney(r.shared, H)} · 개인 ${approxMoney(r.personal, H)}</p>
        ${refunded >= 1 ? html`<p class="text-[11px] text-amber-200">받은 택스리펀 ${money(refunded, H)}을 뺀 금액이에요.</p>` : ''}
      </div>
      ${card('사람별 쓴 몫', r.byMember.map((x) => bar(store.member(x.id)?.display_name || '?', x.total, Math.max(1, r.total), color(store.member(x.id)?.color, '#38bdf8'))))}
      ${card('항목별', r.byCat.map((x) => bar(x.key, x.total, maxCat, color(CAT_COLOR[x.key], '#94a3b8'), CAT_ICON[x.key])))}
      ${r.byDay.length ? card(`날짜별${r.prepaid ? ' (사전 결제 제외)' : ''}`, r.byDay.map((x) => bar(dayLabel(x.key), x.total, maxDay, '#38bdf8'))) : ''}
      ${card('큰 지출', r.top.map((e) => html`<button data-action="st-expense" data-id="${e.id}" class="w-full flex justify-between gap-2 text-[11px] text-left"><span class="truncate text-slate-200">${e.place_name}</span><b class="font-mono whitespace-nowrap">${money(d.netAmount(e), H)}</b></button>`))}
      <button data-action="st-map" class="btn-ghost w-full py-2.5"><i class="fa-solid fa-map-location-dot mr-1"></i>${mapOpen ? '지도 접기' : `지출 지도 보기 (${pins.length}곳)`}</button>`;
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
    openSheet(html`<h3 class="text-base font-black text-white mb-1">${store.get('trip_wallets', walletId)?.name || '지갑'} 지출</h3>
      <p class="text-[11px] text-slate-400 mb-2">실제로 다른 지갑에서 낸 지출을 눌러 "어디서 냈나"를 바꿔 주세요. 한 결제를 나눠 냈으면 [+ 여러 지갑으로 나눠 냈어요]를 쓰세요.</p>
      ${rows.length ? rows.map((e) => html`<button data-action="pick" data-id="${e.id}" class="w-full flex justify-between gap-2 py-2.5 border-t border-white/5 text-xs text-left">
        <span class="truncate text-slate-200">${dayLabel(e.spent_date)} ${e.place_name}</span><b class="font-mono whitespace-nowrap">${money(e.amount, e.currency)}</b></button>`)
        : html`<p class="text-[11px] text-slate-500">이 지갑으로 적은 지출이 없어요. 인출 · 옮기기 기록을 확인해 주세요.</p>`}`,
    (el) => delegate(el, { pick: (btn) => openExpenseEditor(store, btn.dataset.id) }));
  }

  function openSentEditor() {
    const d = settleData(store);
    const H = d.budget.home_currency; const rate = Number(d.budget.rate) || 1;
    const first = d.transfers[0];
    const opts = (sel) => d.members.map((m) => html`<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${m.display_name}</option>`);
    openSheet(html`<h3 class="text-base font-black text-white mb-3">송금 기록</h3>
      <form id="sent-form" class="space-y-2.5">
        <div class="grid grid-cols-2 gap-2"><div><label class="label">보낸 사람</label><select name="from_member" class="input">${opts(first?.from)}</select></div>
          <div><label class="label">받은 사람</label><select name="to_member" class="input">${opts(first?.to ?? d.members[1]?.id)}</select></div></div>
        <div><label class="label">보낸 금액 (${unitOf(H) ?? H})</label><input name="home_amount" type="number" min="0" step="any" inputmode="decimal" class="input !text-2xl font-black font-mono" required value="${first ? first.amount : ''}"></div>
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
      openReportExport(store, { includePrepaid });
    },
    'st-copy': () => copyText(transferText(store, settleData(store)), '정산 목록'),
    'st-own': (el) => openMoveEditor(store, 'transfer', null, { wallet_id: el.dataset.id, amount: Number(el.dataset.amount) }),
    'st-fix': (el) => openWalletExpenses(el.dataset.id),
    'st-move': (el) => { const t = store.get('budget_topups', el.dataset.id); if (t) openMoveEditor(store, t.kind, t.id); },
    'st-expense': (el) => openExpenseEditor(store, el.dataset.id),
    'st-sent-add': openSentEditor,
    'st-sent-del': (el) => removeWithUndo(store, 'budget_topups', el.dataset.id, '송금 기록을 지웠어요.'),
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
  };
  root.addEventListener('toggle', onToggle, true);
  update();
  return { update, destroy: () => { off(); root.removeEventListener('change', onChange); root.removeEventListener('toggle', onToggle, true); spendMap?.destroy(); spendMap = null; } };
}
