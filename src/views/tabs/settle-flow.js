// 정산 화면 위쪽: 여행 돈의 전체 흐름 (모은 돈 + 추가로 낸 돈 = 함께 쓴 돈 + 남은 돈 …)
import { html } from '../../lib/dom.js';
import { money, dotDate } from '../../lib/format.js';
import { color } from '../../lib/safe.js';
import { ic } from '../../lib/icon-html.js';
import { validParts, isSettled, isFundExpense, owedParts, chargeShares } from '../../lib/settle.js';

// 사람별 "추가로 낸 돈"의 내역: 용돈 → 공금 옮기기 · 직접 넣은 충전 · 개인 돈(용돈)으로 낸 함께 쓴 결제
function addedItems(d) {
  const personal = new Map(d.wallets.filter((w) => w.personal).map((w) => [w.id, w.holder || null]));
  const pool = new Set(d.wallets.filter((w) => !w.personal).map((w) => w.id));
  const ids = d.members.map((m) => m.id);
  const out = new Map();
  const push = (id, item) => { if (!out.has(id)) out.set(id, []); out.get(id).push(item); };
  for (const t of d.topups) {
    if (t.kind === 'withdraw' && personal.has(t.from_wallet) && pool.has(t.wallet_id)) {
      const owner = personal.get(t.from_wallet);
      if (owner) push(owner, { date: t.topup_date, label: '용돈 → 공금 옮기기', value: d.conv.topupValue(t), move: t.id });
    } else if (t.kind === 'charge' && !t.from_fund && !personal.has(t.wallet_id)) {
      for (const [id, v] of chargeShares(t, ids, d.conv.topupValue(t))) push(id, { date: t.topup_date, label: '공금 충전 · 환전', value: v, move: t.id });
    }
  }
  for (const e of d.expenses) {
    if (isSettled(e) || isFundExpense(e) || pool.has(e.wallet_id)) continue;
    const payer = e.wallet_id ? personal.get(e.wallet_id) : e.paid_by;
    const amt = d.conv.toAmount(e);
    if (!payer || !amt) continue;
    const v = [...owedParts(e, ids, amt).shared.values()].reduce((s, x) => s + x, 0);
    if (v > 0) push(payer, { date: e.spent_date, label: `${e.prepaid ? '[사전] ' : ''}${e.place_name}${validParts(e) ? ' (함께 쓴 부분)' : ''}`, value: v, expense: e.id });
  }
  for (const list of out.values()) list.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return out;
}

const warnLine = (text) => html`<p class="flex items-start gap-1.5 text-label2 text-caution-text break-keep">${ic('warn', 16)}<span>${text}</span></p>`;

// 모은 여행비 때문에 정산이 틀릴 수 있는 것 (화면 맨 위에 보여줌)
export function flowWarnings(d) {
  const f = d.flow; const fund = f.fund; const H = d.budget.home_currency;
  if (!fund) return [];
  return [
    fund.totalKnown && !fund.leftKnown && fund.computed < -1 ? warnLine(`모은 돈보다 ${money(-fund.computed, H)} 더 썼다고 적혀 있어요. 초과분은 실제로 낸 지갑 · 사람으로 바꿔 주세요.`) : null,
    Math.abs(fund.left) >= 1 && !fund.holder ? warnLine('남은 여행비를 누가 갖고 있는지 [모은 여행비]에서 골라 주세요. 지금은 똑같이 갖고 있는 것으로 계산해요.') : null,
  ].filter(Boolean);
}

export function flowHtml(store, d, { open }) {
  const f = d.flow;
  const H = d.budget.home_currency;
  const nm = (id) => store.member(id)?.display_name || '(알 수 없음)';
  const cl = (id) => color(store.member(id)?.color, 'var(--color-member-fallback)');
  const fund = f.fund;
  const addedTotal = [...f.added.values()].reduce((s, v) => s + v, 0);
  const lentTotal = [...f.lent.values()].reduce((s, v) => s + v, 0);
  const items = addedItems(d);
  const shortTotal = [...f.short.values()].reduce((s, v) => s + v, 0);   // 1원 미만은 계산 오차
  const line = (label, value, { sub = '', strong = false, sign = '' } = {}) => html`<div class="flex justify-between gap-2 py-2 border-t border-line-3">
    <div class="min-w-0"><span class="${strong ? 'text-text font-semibold' : 'text-text'}">${label}</span>
      ${sub ? html`<span class="block text-caption1 text-text-2 break-keep">${sub}</span>` : ''}</div>
    <b class="tabular-nums whitespace-nowrap ${strong ? 'font-bold text-body2' : 'font-semibold'} text-text">${sign}${money(value, H)}</b></div>`;
  const addedLabel = fund ? '추가로 낸 돈' : '각자 낸 함께 쓸 돈';
  const wallets = d.wallets.filter((w) => !w.personal);
  const leftSub = [
    fund && Math.abs(fund.left) >= 1 ? `남은 여행비 ${money(fund.left, H)}${fund.holder ? ` (${nm(fund.holder)} 보관)` : ''}` : '',
    wallets.length && Math.abs(f.walletLeft) >= 1 ? `공금 지갑 ${money(f.walletLeft, H)}` : '',
  ].filter(Boolean).join(' · ') || (fund && !fund.leftKnown && !fund.totalKnown ? '남은 여행비는 0으로 봤어요' : '');

  return html`<section class="py-4 text-label1">
    <div class="flex items-center justify-between mb-2"><span class="text-body2 font-semibold text-text">돈의 흐름</span>
      <button data-action="st-fund" class="btn btn-s btn-fill">${ic('coins', 16)}모은 여행비 ${fund ? '수정' : '입력'}</button></div>
    ${fund ? line(fund.totalKnown ? '처음 모은 돈' : '모은 여행비 (확인된 돈)', fund.total, {
      sub: `${fund.shares.map(([id, v]) => `${nm(id)} ${money(v, H)}`).join(' · ')}${fund.totalKnown ? '' : ' · 쓴 돈 + 남은 돈, 똑같이 모은 것으로 계산'}` }) : ''}
    <details data-keep="added" ${open ? 'open' : ''} class="border-t border-line-3">
      <summary class="flex justify-between gap-2 py-2 cursor-pointer">
        <span class="min-w-0 text-text"><span class="flex items-center gap-1">${addedLabel}${ic('chevD', 16, 'text-text-3')}</span>
          <span class="block text-caption1 text-text-2">${d.members.map((m) => `${m.display_name} ${money(f.added.get(m.id) || 0, H)}`).join(' · ')}</span></span>
        <b class="font-semibold tabular-nums whitespace-nowrap text-text">${fund ? '+' : ''}${money(addedTotal, H)}</b></summary>
      <div class="pb-2 space-y-1 text-label2">${d.members.map((m) => (items.get(m.id)?.length || f.short.get(m.id) >= 1 ? html`<div>
        <p class="font-semibold pt-1" data-ink style="--ink:${cl(m.id)}">${m.display_name}</p>
        ${(items.get(m.id) || []).map((x) => html`<button data-action="${x.move ? 'st-move' : 'st-expense'}" data-id="${x.move || x.expense}" class="w-full min-h-11 flex items-center justify-between gap-2 pl-2 text-left text-text-2">
          <span class="truncate">${dotDate(x.date)} ${x.label}</span><span class="tabular-nums whitespace-nowrap">${money(x.value, H)}</span></button>`)}
        ${f.short.get(m.id) >= 1 ? html`<p class="flex justify-between gap-2 pl-2 py-1 text-caution-text"><span>공금이 모자란 만큼 (낸 것으로 계산)</span><span class="tabular-nums whitespace-nowrap">${money(f.short.get(m.id), H)}</span></p>` : ''}</div>` : ''))}
        ${addedTotal < 1 ? html`<p class="text-text-2">추가로 낸 돈이 없어요.</p>` : ''}</div></details>
    ${line('남은 공금', f.left, { sub: leftSub })}
    ${fund && fund.holder && fund.left >= 1 ? html`<p class="text-label2 text-text-2 pb-2 break-keep">${nm(fund.holder)}이(가) 갖고 있는 것으로 계산해서 위 보낼 금액에 이미 반영했어요. 남은 돈을 따로 나눠 보내지 마세요.</p>` : ''}
    ${line('함께 쓴 돈', f.shared, { strong: true, sub: d.members.length ? `1인당 ${money(f.shared / d.members.length, H)} (나눌 사람을 고른 지출은 그대로 계산)` : '' })}
    ${f.poolOwn >= 1 ? line('공금에서 개인으로 쓴 돈', f.poolOwn, { sub: '쓴 사람이 따로 부담해요' }) : ''}
    ${fund && Math.abs(fund.gap) >= 1 ? line(fund.gap > 0 ? '기록에 없는 돈' : '기록보다 더 남은 돈', Math.abs(fund.gap), {
      sub: `남은 여행비가 기록(${money(fund.computed, H)})보다 ${fund.gap > 0 ? '적어요. 빠진 지출 · 수수료를 확인해 주세요' : '많아요'}. 지금은 똑같이 나눠요` }) : ''}
    ${fund && Math.abs(fund.fx) >= 1 ? line('환전 환율 차이', Math.abs(fund.fx), { sub: '설정 환율 하나로 계산해서 생긴 차이예요. 똑같이 나눠요' }) : ''}
    <p class="text-caption1 text-text-2 pt-2 border-t border-line-3 break-keep">${fund ? `${fund.totalKnown ? '처음 모은 돈' : '모은 여행비'} + 추가로 낸 돈` : addedLabel} = 남은 공금 + 함께 쓴 돈${f.poolOwn >= 1 ? ' + 공금에서 개인으로 쓴 돈' : ''}${fund && (Math.abs(fund.gap) >= 1 || Math.abs(fund.fx) >= 1) ? ' (± 차이)' : ''}${f.refund.total >= 1
      ? ` · 받은 환급 ${money(f.refund.total, H)} → 함께 쓴 돈은 실제 ${money(f.shared - f.refund.shared, H)}` : ''}${lentTotal >= 1 ? ` · 서로 대신 낸 개인 물건 ${money(lentTotal, H)}은 따로 정산해요` : ''}</p>
    ${shortTotal >= 1 ? html`<div class="mt-2">${warnLine(`'${addedLabel}'에는 공금이 모자라서 낸 것으로 계산한 ${money(shortTotal, H)}이 들어 있어요. 실제로 낸 지갑과 다르면 고쳐 주세요.`)}</div>` : ''}
  </section>`;
}
