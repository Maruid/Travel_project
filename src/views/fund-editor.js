// =====================================================================
// 모은 여행비 설정: 처음 모은 돈 · 남은 돈 (둘 다 선택) + 여행비로 낸 기록 고르기
//  금액은 내 통화. 이미 적은 사전 결제 · 환전을 여기서 골라 "모은 여행비"로 바꿀 수 있음
// =====================================================================
import { html, setHTML, formValues, $ } from '../lib/dom.js';
import { openSheet, closeSheet, toast } from '../components/ui.js';
import { money, dotDate } from '../lib/format.js';
import { unitOf } from '../lib/currency.js';
import { color } from '../lib/safe.js';
import { settleData } from '../lib/ledger-data.js';
import { isFundExpense } from '../lib/settle.js';
import { changedFields } from '../lib/patch.js';

export function openFundEditor(store) {
  const d = settleData(store);
  const b = d.budget; const H = b.home_currency; const L = b.local_currency;
  const members = d.members;
  const nameOf = (id) => store.member(id)?.display_name || '?';
  const personal = new Set(d.wallets.filter((w) => w.personal).map((w) => w.id));
  // 고를 수 있는 기록: 사람이 낸 것으로 적힌 사전 결제 · 정산 끝남, 공금 지갑 충전 · 환전
  const exps = d.expenses.filter((e) => !e.wallet_id && e.paid_by && (e.prepaid || e.settled_at));
  const charges = d.topups.filter((t) => t.kind === 'charge' && !t.from_fund && !personal.has(t.wallet_id));
  const done = d.expenses.filter(isFundExpense).length + d.topups.filter((t) => t.from_fund).length;
  const shares = b.fund_shares || null;
  let unequal = !!shares && Object.keys(shares).length > 0;
  const val = (v) => (v === null || v === undefined ? '' : Number(v));
  const row = (type, id, label, amount, on) => html`<label class="flex items-center gap-2 min-h-11 py-2 border-t border-line-3 text-label1">
    <input type="checkbox" data-${type}="${id}" ${on ? 'checked' : ''} class="w-5 h-5 flex-shrink-0 accent-brand">
    <span class="flex-1 min-w-0 truncate text-text">${label}</span><b class="font-semibold tabular-nums whitespace-nowrap">${amount}</b></label>`;

  openSheet(html`<h3 class="text-headline font-semibold text-text mb-1">모은 여행비</h3>
    <p class="text-label2 text-text-2 mb-3 break-keep">여행 전에 같이 모은 돈이에요. 똑같이 모았다면 금액을 몰라도 정산 결과는 같아요.</p>
    <form id="fund-form" class="space-y-3">
      <div><label class="label">처음 모은 돈 (${unitOf(H) ?? H}, 선택)</label>
        <input name="fund_total" type="number" min="0" step="any" inputmode="decimal" class="input !text-title3 font-bold tabular-nums placeholder:text-body1 placeholder:font-normal" value="${val(b.fund_total)}" placeholder="모르면 비워 두세요"></div>
      <label class="flex items-center gap-2 min-h-11 text-label1 text-text"><input type="checkbox" id="f-unequal" ${unequal ? 'checked' : ''} class="w-5 h-5 accent-brand">서로 다른 금액을 모았어요</label>
      <div id="f-shares"></div>
      <div class="space-y-3">
        <div><label class="label">남은 여행비 (선택)</label><input name="fund_left" type="number" min="0" step="any" inputmode="decimal" class="input tabular-nums" value="${val(b.fund_left)}" placeholder="안 쓴 돈"></div>
        <div><label class="label">남은 돈 갖고 있는 사람</label><select name="fund_holder" class="input"><option value="">고르기</option>
          ${members.map((m) => html`<option value="${m.id}" ${m.id === b.fund_holder ? 'selected' : ''}>${m.display_name}</option>`)}</select></div>
      </div>
      <p class="text-label2 text-text-2">남은 여행비는 아직 환전하거나 쓰지 않은 돈이에요.${H !== L ? ' 지갑에 남은 현지 돈은 기록으로 따로 계산하니 넣지 마세요.' : ''}</p>
      ${exps.length || charges.length ? html`<div>
        <p class="label">모은 여행비로 낸 것 고르기</p>
        <p class="text-label2 text-text-2">체크하면 개인이 낸 것으로 치지 않아요. "정산 끝남"은 풀려요.</p>
        ${exps.map((e) => row('exp', e.id, `${e.prepaid ? '[사전] ' : ''}${e.place_name} · ${nameOf(e.paid_by)}${e.settled_at ? ' · 정산 끝남' : ''}`, money(e.amount, e.currency), false))}
        ${charges.map((t) => row('chg', t.id, `${dotDate(t.topup_date)} 충전 · 환전${t.home_amount ? ` (${money(t.home_amount, H)})` : ' · 원화 미입력'}`, money(t.amount, L), false))}
      </div>` : ''}
      ${done ? html`<p class="text-label2 text-text-2">이미 모은 여행비로 표시한 기록 ${done}건. 풀려면 그 지출 · 충전을 열어 바꿔 주세요.</p>` : ''}
      <button class="btn-primary">저장</button>
    </form>`, (el) => {
    const form = $('#fund-form', el);
    const draft = new Map(members.map((m) => [m.id, shares?.[m.id] ?? '']));
    function drawShares() {
      setHTML($('#f-shares', el), unequal ? html`<div class="space-y-2">${members.map((m) => html`<div class="flex items-center gap-2">
        <span class="w-20 flex-shrink-0 text-label2 truncate" data-ink style="--ink:${color(m.color, 'var(--color-member-fallback)')}">${m.display_name}</span>
        <input data-fshare="${m.id}" type="number" min="0" step="any" inputmode="decimal" class="input min-w-0 tabular-nums" value="${draft.get(m.id)}"></div>`)}
        <p class="text-label2 text-text-2">처음 모은 돈은 이 금액들의 합으로 저장해요.</p></div>` : html``);
    }
    drawShares();
    const sumShares = () => [...draft.values()].reduce((s, v) => s + (Number(v) || 0), 0);
    const onInput = (ev) => {
      const id = ev.target.dataset.fshare;
      if (!id) return;
      draft.set(id, ev.target.value);
      form.elements.fund_total.value = sumShares() || '';
    };
    const onChange = (ev) => {
      if (ev.target.id !== 'f-unequal') return;
      unequal = ev.target.checked;
      form.elements.fund_total.readOnly = unequal;
      if (unequal && sumShares()) form.elements.fund_total.value = sumShares();
      drawShares();
    };
    form.elements.fund_total.readOnly = unequal;
    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = formValues(form);
      const num = (x) => (String(x ?? '').trim() === '' ? null : Number(x));
      const total = unequal ? (sumShares() || null) : num(v.fund_total);
      const left = num(v.fund_left);
      if ((total ?? 0) < 0 || (left ?? 0) < 0) { toast('금액은 0 이상이어야 해요.', 'error'); return; }
      if (left > 0 && !v.fund_holder) { toast('남은 돈을 갖고 있는 사람을 골라 주세요.', 'error'); return; }
      const next = { fund_total: total, fund_left: left, fund_holder: v.fund_holder || null,
        fund_shares: unequal && total ? Object.fromEntries([...draft].map(([id, x]) => [id, Number(x) || 0]).filter(([, x]) => x > 0)) : null };
      const patch = changedFields(b, next);
      if (Object.keys(patch).length) store.updateBudget(patch);
      const checked = (type) => [...el.querySelectorAll(`[data-${type}]:checked`)].map((x) => x.getAttribute(`data-${type}`));
      const eIds = checked('exp'); const cIds = checked('chg');
      eIds.forEach((id) => store.update('expenses', id, { from_fund: true, paid_by: null, settled_at: null }));
      cIds.forEach((id) => store.update('budget_topups', id, { from_fund: true, shares: null }));
      closeSheet();
      toast(eIds.length + cIds.length ? `저장했어요. ${eIds.length + cIds.length}건을 모은 여행비로 바꿨어요.` : '저장했어요.');
    });
    return () => { el.removeEventListener('input', onInput); el.removeEventListener('change', onChange); };
  });
}
