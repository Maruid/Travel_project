// =====================================================================
// 택스리펀 받은 금액 입력: 한 번에 들어온 금액을 고른 지출들에 예상액 비율대로 나눠 적음
//  받은 사람 이름만 고름 → 그 사람이 환급금을 갖고 있는 것으로 정산
//  받기 전의 refund_to 는 "받을 예정인 사람" (refund_got 이 없으면 정산에 넣지 않음)
// =====================================================================
import { html, setHTML, delegate, formValues, $ } from '../lib/dom.js';
import { openSheet, closeSheet, toast } from '../components/ui.js';
import { money, todayIn, dayLabel } from '../lib/format.js';
import { color } from '../lib/safe.js';
import { settleData } from '../lib/ledger-data.js';
import { isRefundTarget, refundReceived, refundPending, expectedRefund, refundBase, allocateRefund } from '../lib/refund.js';

const chipCls = (on) => `h-8 px-2.5 rounded-lg border text-[11px] font-bold whitespace-nowrap ${on
  ? 'bg-brand/15 text-brand border-brand/50' : 'bg-field text-soft border-line/10'}`;

export function openRefundReceive(store, ids = []) {
  const targets = store.list('expenses').filter(isRefundTarget);
  const first = targets.find((e) => ids.includes(e.id));
  // 이미 받은 것을 고치러 왔으면 그 항목만, 아니면 대기 중인 것들 (통화가 같은 것끼리)
  const editing = !!first && refundReceived(first);
  const currency = (first || targets.find(refundPending))?.currency;
  const rows = (editing ? targets.filter((e) => ids.includes(e.id)) : targets.filter((e) => refundPending(e) && e.currency === currency))
    .sort((a, b) => `${a.spent_date}`.localeCompare(`${b.spent_date}`));
  if (!rows.length) { toast('받음을 입력할 환급 항목이 없어요.'); return; }
  const d = settleData(store);
  const H = d.budget.home_currency;
  const members = store.activeMembers();
  const picked = new Set(rows.filter((e) => !ids.length || ids.includes(e.id)).map((e) => e.id));
  const st = {
    to: first?.refund_to || store.me?.id || members[0]?.id,
    cur: (editing && first.refund_currency) || currency,
    got: editing ? String(Math.round(rows.reduce((s, e) => s + Number(e.refund_got || 0), 0) * 100) / 100) : '',
  };
  // 받을 사람을 미리 정해 뒀으면, 사람을 고를 때 그 사람 항목만 체크 (직접 체크를 바꾼 뒤에는 그대로 둠)
  let touched = false;
  const pickPlanned = () => {
    const mine = rows.filter((e) => e.refund_to === st.to);
    if (editing || touched || !mine.length) return false;
    picked.clear(); mine.forEach((e) => picked.add(e.id));
    return true;
  };
  if (!ids.length) pickPlanned();
  const nameOf = (id) => members.find((m) => m.id === id)?.display_name;
  const sel = () => rows.filter((e) => picked.has(e.id));
  const expected = () => sel().reduce((s, e) => s + expectedRefund(e), 0);
  // 내 통화로 받았을 때의 예상액: 지출과 같은 환율로
  const expectedIn = (cur) => (cur === currency ? expected()
    : sel().reduce((s, e) => s + (expectedRefund(e) * d.conv.toAmount(e)) / (Number(e.amount) || 1), 0));
  const curs = [...new Set([currency, H, ...(editing ? [st.cur] : [])])];

  openSheet(html`<h3 class="text-base font-black text-strong mb-2">택스리펀 받음</h3>
    <form id="ref-form" class="space-y-2.5">
      <div id="r-list" class="max-h-48 overflow-y-auto"></div>
      <div><span class="label">받은 금액 (실제 들어온 돈)</span>
        <div class="flex gap-2"><input name="got" type="number" min="0" step="any" inputmode="decimal" class="input flex-1 !text-2xl font-black font-mono" value="${st.got}" placeholder="금액">
          <div id="r-cur" class="flex gap-1 items-center"></div></div></div>
      <p id="r-note" class="text-[11px]"></p>
      <div><span class="label">누가 받았나</span><div id="r-to" class="flex flex-wrap gap-1.5"></div>
        <p class="text-[10px] text-faint mt-1">그 사람이 환급금을 갖고 있는 것으로 정산해요. 공금 카드로 들어왔으면 카드를 가진 사람을 고르세요. 앱의 공금 잔액은 늘지 않아서 실제 카드 잔액과 그만큼 다를 수 있어요.</p></div>
      ${!editing && rows.length > 1 ? html`<p class="text-[10px] text-muted">따로 들어왔으면 한 사람 것만 체크해서 저장하고, 다음 사람 것을 다시 입력하세요.</p>` : ''}
      <input type="date" name="refund_date" class="input" value="${(editing && first.refund_date) || todayIn(store.trip.timezone)}">
      <button class="btn-primary">${editing ? '수정 저장' : '받음 저장'}</button>
      ${editing ? html`<button type="button" data-action="r-cancel" class="w-full py-2.5 rounded-xl bg-danger-500/10 text-danger-300 border border-danger-500/30 text-xs font-bold">받음 취소 (대기로 되돌리기)</button>` : ''}
    </form>`, (el) => {
    const form = $('#ref-form', el);
    function drawList() {
      setHTML($('#r-list', el), html`${rows.map((e) => html`<label class="flex items-center gap-2 py-1.5 border-b border-line/5 text-[11px]">
        ${editing ? '' : html`<input type="checkbox" data-pick="${e.id}" ${picked.has(e.id) ? 'checked' : ''} class="accent-warn-400 w-4 h-4">`}
        <span class="flex-1 min-w-0 truncate text-body">${dayLabel(e.spent_date)} ${e.place_name}${!editing && nameOf(e.refund_to) ? html` <span class="text-[10px] text-faint">· ${nameOf(e.refund_to)} 예정</span>` : ''}</span>
        <span class="font-mono whitespace-nowrap text-muted">예상 ${money(expectedRefund(e), e.currency)}</span></label>`)}`);
    }
    function drawChips() {
      setHTML($('#r-cur', el), html`${curs.map((c) => html`<button type="button" data-cur="${c}" class="${chipCls(c === st.cur)}">${c}</button>`)}`);
      setHTML($('#r-to', el), html`${members.map((m) => html`<button type="button" data-to="${m.id}" class="${chipCls(m.id === st.to)}" ${m.id === st.to ? '' : 'data-ink'} style="${m.id === st.to ? '' : `--ink:${color(m.color, 'var(--color-member-chip-fallback)')}`}">${m.display_name}</button>`)}`);
    }
    function note() {
      const n = $('#r-note', el);
      const want = expectedIn(st.cur);
      const got = Number(form.elements.got.value);
      if (!(got > 0)) { n.className = 'text-[11px] text-muted'; n.textContent = `${picked.size}건 예상 ${money(want, st.cur)}`; return; }
      const base = sel().reduce((s, e) => s + refundBase(e), 0);
      const baseIn = base * (expected() > 0 ? want / expected() : 1);
      const diff = want - got;
      n.className = `text-[11px] ${got > want * 1.1 ? 'text-warn-300 font-bold' : 'text-ok-300'}`;
      n.textContent = `실질 환급률 ${baseIn > 0 ? ((got / baseIn) * 100).toFixed(1) : 0}% · 예상 ${money(want, st.cur)}${Math.abs(diff) >= 1
        ? diff > 0 ? ` · 수수료 등 차액 ${money(diff, st.cur)}` : ` · 예상보다 ${money(-diff, st.cur)} 많아요` : ''}${st.cur !== currency ? ' (환율 차이 포함)' : ''}${got > want * 1.1 ? ' · 금액과 통화를 확인해 주세요.' : ''}`;
    }
    drawList(); drawChips(); note();
    const onClick = (ev) => {
      const c = ev.target.closest('[data-cur]');
      if (c) { st.cur = c.dataset.cur; drawChips(); note(); return; }
      const t = ev.target.closest('[data-to]');
      if (t) { st.to = t.dataset.to; drawChips(); if (pickPlanned()) { drawList(); note(); } }
    };
    const onChange = (ev) => {
      const id = ev.target.dataset.pick;
      if (!id) return;
      touched = true;
      if (ev.target.checked) picked.add(id); else picked.delete(id);
      note();
    };
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    form.elements.got.addEventListener('input', note);
    const off = delegate(el, {
      'r-cancel': () => {
        rows.forEach((e) => store.update('expenses', e.id, { refund_got: null, refund_currency: null, refund_date: null }));   // 받을 사람은 남김
        closeSheet();
        toast('환급 대기로 되돌렸어요.');
      },
    });
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = formValues(form);
      const got = Number(v.got);
      if (!picked.size) { toast('항목을 골라 주세요.', 'error'); return; }
      if (!(got > 0)) { toast('받은 금액을 입력해 주세요.', 'error'); return; }
      const parts = allocateRefund(sel().map((e) => ({ id: e.id, weight: expectedRefund(e) })), got, st.cur);
      if (parts.some(([, x]) => !(x > 0))) { toast('받은 금액이 너무 작아 나눠 적을 수 없어요. 항목을 줄여 주세요.', 'error'); return; }
      for (const [id, x] of parts) {
        store.update('expenses', id, { refund_got: x, refund_currency: st.cur, refund_to: st.to, refund_date: v.refund_date || todayIn(store.trip.timezone) });
      }
      closeSheet();
      toast(`환급 ${money(got, st.cur)}을 적었어요.`);
    });
    return () => { off(); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); };
  });
}

// 받기 전에 항목마다 누가 받을지 정함 (누르면 바로 저장, 다시 누르면 해제)
export function openRefundAssign(store) {
  const members = store.activeMembers();
  const pending = () => store.list('expenses').filter(refundPending)
    .sort((a, b) => `${a.spent_date}`.localeCompare(`${b.spent_date}`));
  openSheet(html`<h3 class="text-base font-black text-strong mb-1">환급 받을 사람</h3>
    <p class="text-[11px] text-muted mb-2">면세 절차를 한 사람처럼, 환급이 들어올 사람을 골라 주세요. 누르면 바로 저장돼요.</p>
    <div id="ra-list" class="max-h-[55vh] overflow-y-auto"></div>
    <button type="button" data-action="ra-done" class="btn-primary mt-3">완료</button>`, (el) => {
    function draw() {
      setHTML($('#ra-list', el), html`${pending().map((e) => html`<div class="py-2 border-t border-line/5 text-[11px] space-y-1.5">
        <div class="flex justify-between gap-2"><span class="min-w-0 truncate text-body">${dayLabel(e.spent_date)} ${e.place_name}</span>
          <span class="font-mono whitespace-nowrap text-muted">예상 ${money(expectedRefund(e), e.currency)}</span></div>
        <div class="flex flex-wrap gap-1.5">${members.map((m) => html`<button type="button" data-action="ra-pick" data-id="${e.id}" data-to="${m.id}" class="${chipCls(m.id === e.refund_to)}" ${m.id === e.refund_to ? '' : 'data-ink'} style="${m.id === e.refund_to ? '' : `--ink:${color(m.color, 'var(--color-member-chip-fallback)')}`}">${m.display_name}</button>`)}</div></div>`)}`);
    }
    draw();
    return delegate(el, {
      'ra-pick': (btn) => {
        const e = store.get('expenses', btn.dataset.id);
        if (!e) return;
        store.update('expenses', e.id, { refund_to: e.refund_to === btn.dataset.to ? null : btn.dataset.to });
        draw();
      },
      'ra-done': () => closeSheet(),
    });
  });
}
