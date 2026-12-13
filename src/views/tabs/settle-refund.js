// 정산 화면의 환급 대기 카드: 받을 사람별 예상액과, 다 들어온 뒤의 예상 송금
import { html } from '../../lib/dom.js';
import { money, approxMoney } from '../../lib/format.js';
import { color } from '../../lib/safe.js';
import { ic } from '../../lib/icon-html.js';
import { refundForecast } from '../../lib/ledger-data.js';

const byCurrency = (items) => {
  const m = new Map();
  for (const x of items) m.set(x.e.currency, (m.get(x.e.currency) || 0) + x.expected);
  return [...m].map(([c, v]) => money(v, c)).join(' + ');
};

export function refundCardHtml(store, d) {
  const f = refundForecast(d);
  if (!f.items.length) return '';
  const H = d.budget.home_currency;
  const foreign = f.items.some((x) => x.e.currency !== H);
  const home = (items) => (foreign ? ` (${approxMoney(items.reduce((s, x) => s + x.value, 0), H)})` : '');
  const nm = (id) => store.member(id)?.display_name || '(알 수 없음)';
  const cl = (id) => color(store.member(id)?.color, 'var(--color-member-fallback)');
  const unset = f.items.filter((x) => !x.to);
  const sendText = (list) => (list.length ? list.map((t) => `${nm(t.from)} → ${nm(t.to)} ${money(t.amount, H)}`).join(' · ') : '주고받을 돈 없음');

  return html`<section class="py-4 space-y-3 text-label2">
    <p class="text-body2 font-semibold text-caution-text break-keep">환급 대기 ${f.items.length}건 · 예상 ${byCurrency(f.items)}${home(f.items)}</p>
    <div class="space-y-2">${d.members.map((m) => {
      const mine = f.items.filter((x) => x.to === m.id);
      return mine.length ? html`<div class="flex items-center gap-2">
        <span class="flex-1 min-w-0 text-text"><b class="font-semibold" data-ink style="--ink:${cl(m.id)}">${m.display_name}</b> 받을 예정 ${mine.length}건
          <span class="block text-text-2">${byCurrency(mine)}${home(mine)}</span></span>
        <button data-action="st-refund" data-to="${m.id}" class="btn btn-s btn-fill">받음 입력</button></div>` : '';
    })}
      ${unset.length ? html`<p class="text-text-2">받을 사람 미정 ${unset.length}건 · ${byCurrency(unset)}${home(unset)}</p>` : ''}</div>
    <div class="flex gap-2">
      <button data-action="st-refund-assign" class="btn btn-m btn-fill flex-1">${ic('person', 16)}받을 사람 정하기</button>
      ${unset.length ? html`<button data-action="st-refund" class="btn btn-m btn-fill flex-1">받은 금액 입력</button>` : ''}</div>
    <div class="p-3 rounded-12 bg-fill-2 space-y-1">
      <p class="font-semibold text-text">환급이 다 들어오면 (수수료 빼기 전 예상)</p>
      <p class="text-text-2">돌아갈 몫: ${d.members.map((m) => `${m.display_name} ${approxMoney(f.shares.get(m.id) || 0, H)}`).join(' · ')}</p>
      ${f.transfers ? html`<p class="text-text-2">지금 정산: ${sendText(d.transfers)}</p>
        <p class="font-semibold text-text">환급까지 합치면: 약 ${sendText(f.transfers)}</p>`
        : html`<p class="text-text-2">받을 사람을 모두 정하면 환급까지 합친 송금액이 보여요.</p>`}
    </div>
    <p class="text-text-2 break-keep">위 송금액에는 받은 환급만 들어가요. 환급이 다 들어온 뒤 보내면 한 번에 끝나요.</p>
  </section>`;
}
