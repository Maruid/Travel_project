// 정산 화면의 환급 대기 카드: 받을 사람별 예상액과, 다 들어온 뒤의 예상 송금
import { html } from '../../lib/dom.js';
import { money, approxMoney } from '../../lib/format.js';
import { color } from '../../lib/safe.js';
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

  return html`<div class="p-3 rounded-2xl bg-warn-500/10 border border-warn-400/40 text-[11px] text-warn-100 space-y-2">
    <p class="font-bold"><i class="fa-solid fa-receipt mr-1"></i>환급 대기 ${f.items.length}건 · 예상 ${byCurrency(f.items)}${home(f.items)}</p>
    <div class="space-y-1">${d.members.map((m) => {
      const mine = f.items.filter((x) => x.to === m.id);
      return mine.length ? html`<div class="flex items-center gap-2">
        <span class="flex-1 min-w-0"><b data-ink style="--ink:${cl(m.id)}">${m.display_name}</b> 받을 예정 ${mine.length}건
          <span class="block text-warn-100/80">${byCurrency(mine)}${home(mine)}</span></span>
        <button data-action="st-refund" data-to="${m.id}" class="btn-ghost !py-1.5 whitespace-nowrap">받음 입력</button></div>` : '';
    })}
      ${unset.length ? html`<p class="text-warn-100/80">받을 사람 미정 ${unset.length}건 · ${byCurrency(unset)}${home(unset)}</p>` : ''}</div>
    <div class="flex gap-2">
      <button data-action="st-refund-assign" class="btn-ghost flex-1"><i class="fa-solid fa-user-check mr-1"></i>받을 사람 정하기</button>
      ${unset.length ? html`<button data-action="st-refund" class="btn-ghost flex-1">받은 금액 입력</button>` : ''}</div>
    <div class="p-2 rounded-xl bg-page/60 border border-line/10 space-y-1">
      <p class="font-bold">환급이 다 들어오면 (수수료 빼기 전 예상)</p>
      <p>돌아갈 몫: ${d.members.map((m) => `${m.display_name} ${approxMoney(f.shares.get(m.id) || 0, H)}`).join(' · ')}</p>
      ${f.transfers ? html`<p class="text-warn-100/70">지금 정산: ${sendText(d.transfers)}</p>
        <p class="font-bold text-strong">환급까지 합치면: 약 ${sendText(f.transfers)}</p>`
        : html`<p class="text-warn-100/70">받을 사람을 모두 정하면 환급까지 합친 송금액이 보여요.</p>`}
    </div>
    <p class="text-warn-100/70">아래 "이렇게 보내면 끝나요"에는 받은 환급만 들어가요. 한 번에 끝내려면 환급이 다 들어온 뒤에 보내세요.</p>
  </div>`;
}
