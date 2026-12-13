// =====================================================================
// 충전 · 환전 / 현금 인출 (공금 · 개인 지갑)
//  충전: 지갑에 현지 돈이 들어옴. 빠져나간 원 또는 환율 중 편한 쪽으로 입력 (원화 정산에 씀)
//  인출: 카드 → 현금. 수수료는 "ATM 인출 수수료" 지출로 연결해 같이 수정 · 삭제
//  옮기기(transfer): 용돈(개인 지갑) → 공금. 저장은 kind withdraw, 주인이 공금을 더 낸 것으로 정산
// =====================================================================
import { html, setHTML, delegate, formValues, $ } from '../lib/dom.js';
import { openSheet, closeSheet, toast, ask, removeWithUndo } from '../components/ui.js';
import { money, todayIn, dotDate } from '../lib/format.js';
import { unitOf, CURRENCY_MONEY } from '../lib/currency.js';
import { color } from '../lib/safe.js';
import { ic } from '../lib/icon-html.js';
import { roundFor } from '../lib/settle.js';
import { chargeRate } from '../lib/fx-settle.js';
import { findFee, FEE_NAME } from '../lib/ledger.js';
import { changedFields } from '../lib/patch.js';
import { walletsOf, hasV20, hasV21 } from '../lib/ledger-data.js';

const unitText = (c) => unitOf(c) ?? c;
const chipCls = (on) => `${on ? 'chip-active' : 'chip'} touch-area whitespace-nowrap`;

// prefill: 새로 만들 때 채울 값 (공금 부족 안내에서 열 때)
export function openMoveEditor(store, kind, id = null, prefill = {}) {
  const b = store.budget || {};
  const L = b.local_currency; const H = b.home_currency;
  const base = CURRENCY_MONEY[L]?.base || 1;
  const wallets = walletsOf(store);
  const isMine = (wid) => !!wallets.find((w) => w.id === wid)?.personal;
  const t = id ? store.get('budget_topups', id)
    : { kind: kind === 'transfer' ? 'withdraw' : kind, topup_date: todayIn(store.trip.timezone), ...prefill };
  if (!t) return;
  const own = wallets.filter((w) => w.personal && w.holder);
  const poolW = wallets.filter((w) => !w.personal);
  const transfer = id ? t.kind === 'withdraw' && isMine(t.from_wallet) && !isMine(t.wallet_id) : kind === 'transfer';
  const cards = wallets.filter((w) => w.kind === 'card');
  const cashes = wallets.filter((w) => w.kind === 'cash');
  const members = store.activeMembers();
  const charge = !transfer && t.kind === 'charge';
  const withdraw = !transfer && !charge;
  const title = charge ? '충전 · 환전' : transfer ? '용돈 → 공금 옮기기' : '현금 인출';
  if (transfer && !id && (!own.length || !poolW.length)) {
    toast(own.length ? '공금 지갑이 없어요.' : '경비 설정 → 지갑 추가에서 "개인" 지갑을 만들고 환전 금액을 먼저 적어 주세요.', 'error'); return;
  }
  // 옮기기 기본값: 받는 지갑을 들고 있는 사람의 용돈
  const toDefault = t.wallet_id || poolW[0]?.id;
  const ownDefault = t.from_wallet || own.find((w) => w.holder === wallets.find((x) => x.id === toDefault)?.holder)?.id || own[0]?.id;
  if (charge && !wallets.length) { toast('설정에서 공금 지갑을 먼저 만들어 주세요.', 'error'); return; }
  if (withdraw && !id && (!cards.length || !cashes.length)) { toast('카드와 현금 지갑이 있어야 인출을 기록할 수 있어요.', 'error'); return; }
  const fee = withdraw && id ? findFee(store.list('expenses'), t) : null;
  const wOpt = (list, sel) => list.map((w) => html`<option value="${w.id}" ${w.id === sel ? 'selected' : ''}>${w.name}${w.personal ? ' (개인)' : ''}</option>`);
  // 이미 저장된 지갑이 목록 조건(카드 · 현금)에서 벗어나도 선택이 바뀌지 않게
  const withCurrent = (list, wid) => (wid && !list.some((w) => w.id === wid) ? [...list, ...wallets.filter((w) => w.id === wid)] : list);

  let walletId = t.wallet_id || wallets[0]?.id;
  let custom = !!(t.shares && Object.keys(t.shares).length);
  const v21 = hasV21(store);
  let fromFund = !!t.from_fund;      // 모은 여행비로 환전 · 충전 (migration_021)
  let rateMode = 'home';   // home: 빠져나간 원 | rate: 환율
  const shares = new Map(members.map((m) => [m.id, Number(t.shares?.[m.id]) || 0]));
  const walletNow = () => wallets.find((w) => w.id === walletId);
  const nameOf = (mid) => store.member(mid)?.display_name || '?';

  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-3">${title}${id ? ' 수정' : ''}</h3>
    <form id="move-form" class="space-y-3">
      ${charge ? html`<div><span class="label">어느 지갑에 넣었나</span><div id="m-wallets" class="flex flex-wrap gap-2"></div></div>` : transfer ? html`
        <div class="grid grid-cols-2 gap-2">
          <div><label class="label">어느 용돈에서</label><select name="from_wallet" class="input">${wOpt(own, ownDefault)}</select></div>
          <div><label class="label">어느 공금으로</label><select name="wallet_id" class="input">${wOpt(poolW, toDefault)}</select></div>
        </div>
        <p id="m-own" class="text-label2 text-text-2 break-keep"></p>` : html`
        <div class="grid grid-cols-2 gap-2">
          <div><label class="label">빼는 곳</label><select name="from_wallet" class="input">${wOpt(withCurrent(cards, t.from_wallet), t.from_wallet || cards[0]?.id)}</select></div>
          <div><label class="label">넣는 곳</label><select name="wallet_id" class="input">${wOpt(withCurrent(cashes, t.wallet_id), t.wallet_id || cashes[0]?.id)}</select></div>
        </div>`}
      <div><label class="label">${charge ? '받은 금액' : transfer ? '공금으로 쓴 금액' : '뽑은 금액'} (${unitText(L)}) *</label>
        <input name="amount" type="number" min="0" step="any" inputmode="decimal" class="input !text-title3 font-bold tabular-nums" required value="${t.amount ?? ''}"></div>
      ${charge && L !== H ? html`<div>
        <div class="flex gap-2 mb-2">
          <button type="button" data-rm="home">빠져나간 ${unitText(H)}</button>
          <button type="button" data-rm="rate">환율로 입력</button></div>
        <input name="home_amount" type="number" min="0" step="any" inputmode="decimal" class="input tabular-nums" value="${t.home_amount != null ? Number(t.home_amount) : ''}" placeholder="실제로 낸 원화 (원화 정산에 써요)">
        <input name="rate_in" type="number" min="0" step="any" inputmode="decimal" class="input tabular-nums hidden" placeholder="${base.toLocaleString('ko-KR')}${unitText(L)} = ?${unitText(H)}">
        <p id="m-rate" class="text-label2 mt-1 break-keep"></p></div>` : ''}
      ${withdraw ? html`<div><label class="label">ATM 수수료 (${unitText(L)}, 선택)</label>
        <input name="fee" type="number" min="0" step="any" inputmode="decimal" class="input tabular-nums" value="${fee ? Number(fee.amount) : ''}"></div>` : ''}
      ${charge && members.length > 1 ? html`<div id="share-box"></div>` : ''}
      <details ${id || t.note ? 'open' : ''}><summary class="label cursor-pointer min-h-11 flex items-center gap-1 !mb-0">날짜 · 메모 <span class="tabular-nums text-text">${dotDate(t.topup_date)}</span> ${ic('chevD', 16)}</summary>
        <div class="space-y-2 pt-1"><input type="date" name="topup_date" class="input" value="${t.topup_date}">
        <input name="note" class="input" maxlength="100" placeholder="메모" value="${t.note || ''}"></div></details>
      <button class="btn-primary">${id ? '수정 저장' : '저장'}</button>
      ${id ? html`<button type="button" data-action="delete" class="btn btn-l btn-fill !text-negative-text">삭제</button>` : ''}
    </form>`, (el) => {
    const form = $('#move-form', el);
    const amountNow = () => Number(form.elements.amount.value) || 0;
    const homeNow = () => {
      if (!form.elements.home_amount) return null;
      if (rateMode === 'rate') {
        const r = Number(form.elements.rate_in.value);
        return r > 0 && amountNow() > 0 ? roundFor(H)((amountNow() * r) / base) : null;
      }
      const h = Number(form.elements.home_amount.value);
      return h > 0 ? h : null;
    };
    function drawWallets() {
      const box = $('#m-wallets', el);
      if (box) setHTML(box, html`${wallets.map((w) => html`<button type="button" data-w="${w.id}" class="${chipCls(w.id === walletId)}">${w.name}${w.personal ? ` · ${nameOf(w.holder)} 개인` : ''}</button>`)}`);
    }
    function drawRate() {
      const n = $('#m-rate', el);
      if (!n) return;
      el.querySelectorAll('[data-rm]').forEach((x) => { x.className = chipCls(x.dataset.rm === rateMode); });
      form.elements.home_amount.classList.toggle('hidden', rateMode !== 'home');
      form.elements.rate_in.classList.toggle('hidden', rateMode !== 'rate');
      const h = homeNow();
      const setting = `설정 환율 ${money((Number(b.rate) || 0) * base, H)}`;
      if (!h || !amountNow()) { n.className = 'text-label2 mt-1 text-text-2 break-keep'; n.textContent = `${setting} · 비워 두면 이 값으로 정산해요.`; return; }
      const odd = chargeRate({ amount: amountNow(), home_amount: h }, Number(b.rate)).status === 'odd';
      n.className = `text-label2 mt-1 break-keep ${odd ? 'text-caution-text font-semibold' : 'text-positive-text'}`;
      n.textContent = `${base.toLocaleString('ko-KR')}${unitText(L)} = ${money((h / amountNow()) * base, H)}${rateMode === 'rate' ? ` · 원화 ${money(h, H)}` : ''}${odd ? ` · ${setting}과 크게 달라요. 금액을 확인해 주세요.` : ''}`;
    }
    function drawShares() {
      const box = $('#share-box', el);
      if (!box) return;
      const w = walletNow();
      if (w?.personal) {
        setHTML(box, html`<p class="text-label2 text-text-2 break-keep">개인 지갑은 ${nameOf(w.holder)} 돈이라 나눠 적지 않아요. 같이 낸 돈이면 위에서 공금 지갑을 골라 주세요.</p>`);
        return;
      }
      const fundBox = v21 ? html`<label class="flex items-start gap-2 min-h-11 py-1 mb-2 text-label1 text-text">
        <input type="checkbox" data-fund ${fromFund ? 'checked' : ''} class="w-5 h-5 flex-shrink-0 accent-brand"><span>모은 여행비에서 환전 · 충전했어요
        <span class="block text-label2 text-text-2 break-keep">누가 더 낸 것으로 치지 않아요. 위에 실제로 낸 원화를 적어 주세요.</span></span></label>` : '';
      if (v21 && fromFund) { setHTML(box, html`${fundBox}`); return; }
      setHTML(box, html`${fundBox}<div class="flex items-center justify-between"><span class="label">누가 얼마 넣었나</span>
          <span class="flex gap-2"><button type="button" data-mode="equal" class="${chipCls(!custom)}">똑같이</button><button type="button" data-mode="custom" class="${chipCls(custom)}">직접</button></span></div>
        ${custom ? html`<div class="space-y-2 mt-2">${members.map((m) => html`<div class="flex items-center gap-2">
            <span class="w-20 flex-shrink-0 text-label2 truncate" data-ink style="--ink:${color(m.color, 'var(--color-member-fallback)')}">${m.display_name}</span>
            <input data-share-id="${m.id}" type="number" min="0" step="any" inputmode="decimal" class="input min-w-0 tabular-nums" value="${shares.get(m.id) || ''}"></div>`)}</div>
          <p id="share-sum" class="text-label2 mt-1"></p>`
          : html`<p class="text-label2 text-text-2 mt-2">${members.length}명이 ${money(amountNow() / members.length, L)}씩</p>`}`);
      sumNote();
    }
    function sumNote() {
      const n = $('#share-sum', el);
      if (!n) return;
      const diff = amountNow() - [...shares.values()].reduce((a, v) => a + v, 0);
      const ok = Math.abs(diff) < 1;
      n.className = `text-label2 mt-1 ${ok ? 'text-positive-text' : 'text-caution-text'}`;
      n.textContent = ok ? '받은 금액과 합이 맞아요.' : `받은 금액과 ${money(diff, L)} 차이`;
    }
    const onClick = (ev) => {
      const w = ev.target.closest('[data-w]');
      if (w) { walletId = w.dataset.w; drawWallets(); drawShares(); return; }
      const r = ev.target.closest('[data-rm]');
      if (r) { rateMode = r.dataset.rm; drawRate(); return; }
      const m = ev.target.closest('[data-mode]');
      if (!m) return;
      custom = m.dataset.mode === 'custom';
      if (custom && ![...shares.values()].some((v) => v > 0)) {
        const half = Math.floor(amountNow() / members.length);
        members.forEach((x, i) => shares.set(x.id, i ? half : roundFor(L)(amountNow() - half * (members.length - 1))));
      }
      drawShares();
    };
    const onInput = (ev) => {
      const sid = ev.target.dataset.shareId;
      if (sid) {
        shares.set(sid, Number(ev.target.value) || 0);
        if (members.length === 2) {          // 두 명이면 한쪽만 적어도 나머지를 채움
          const other = members.find((x) => x.id !== sid);
          const rest = Math.max(0, roundFor(L)(amountNow() - shares.get(sid)));
          shares.set(other.id, rest);
          el.querySelector(`[data-share-id="${other.id}"]`).value = rest || '';
        }
        sumNote();
      } else if (ev.target.name === 'amount') { if (custom) sumNote(); else drawShares(); drawRate(); }
      else if (ev.target.name === 'home_amount' || ev.target.name === 'rate_in') drawRate();
    };
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    const onFund = (ev) => { if (ev.target.matches?.('[data-fund]')) { fromFund = ev.target.checked; drawShares(); } };
    el.addEventListener('change', onFund);
    function drawOwn() {
      const n = $('#m-own', el);
      if (!n) return;
      const w = wallets.find((x) => x.id === form.elements.from_wallet.value);
      n.textContent = `${nameOf(w?.holder)}이(가) 공금에 더 낸 걸로 정산해요. 환율은 용돈 환전 환율(없으면 설정 환율)이에요.`;
    }
    form.elements.from_wallet?.addEventListener('change', drawOwn);
    drawOwn();
    drawWallets(); drawShares(); drawRate();

    const offActions = delegate(el, {
      delete: () => {
        closeSheet();
        removeWithUndo(store, 'budget_topups', id, fee ? '인출과 수수료 지출을 삭제했어요.' : `${charge ? '충전' : transfer ? '옮기기' : '인출'} 기록을 삭제했어요.`,
          fee ? [['expenses', fee.id]] : []);
      },
    });

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const v = formValues(form);
      const amount = Number(v.amount);
      if (!(amount > 0)) { toast('금액을 입력해 주세요.', 'error'); return; }
      const home = charge && L !== H ? homeNow() : null;
      if (home && chargeRate({ amount, home_amount: home }, Number(b.rate)).status === 'odd') {
        document.activeElement?.blur();   // 확인 창이 떠 있는 동안 Enter 로 다시 저장되지 않게
        if (!(await ask({ title: `${money(amount, L)}에 ${money(home, H)}이 맞나요?`, desc: '설정 환율과 크게 달라요.', ok: '그대로 저장', cancel: '다시 확인' }))) return;
        await new Promise((r) => setTimeout(r, 120));   // 확인 창이 닫히며 생기는 뒤로가기를 기다림
      }
      const data = {
        kind: charge ? 'charge' : 'withdraw', amount, topup_date: v.topup_date || todayIn(store.trip.timezone), note: v.note || null,
        wallet_id: (charge ? walletId : v.wallet_id) || null, from_wallet: charge ? null : v.from_wallet || null,
        home_amount: charge ? home : null, shares: null,
        ...(v21 ? { from_fund: charge && fromFund && !walletNow()?.personal ? true : null } : {}),
      };
      const toW = wallets.find((x) => x.id === data.wallet_id);
      const fromW = wallets.find((x) => x.id === data.from_wallet);
      if (transfer && (!fromW?.personal || !fromW.holder || !toW || toW.personal)) { toast('주인이 있는 용돈 지갑과 공금 지갑을 골라 주세요.', 'error'); return; }
      if (withdraw && (data.wallet_id === data.from_wallet || !!toW?.personal !== !!fromW?.personal || (toW?.personal && toW.holder !== fromW.holder))) {
        toast('공금은 공금끼리, 개인 지갑은 같은 사람 지갑끼리만 옮길 수 있어요.', 'error'); return;
      }
      if (charge && custom && !data.from_fund && members.length > 1 && !toW?.personal) {
        const sum = [...shares.values()].reduce((a, x) => a + x, 0);
        if (Math.abs(sum - amount) >= 1) { toast('사람별 금액의 합이 받은 금액과 같아야 해요.', 'error'); return; }
        data.shares = Object.fromEntries([...shares].filter(([, x]) => x > 0));
      }
      let moveId = id;
      if (id) {
        const patch = changedFields(t, data);
        if (Object.keys(patch).length) store.update('budget_topups', id, patch);
      } else {
        moveId = crypto.randomUUID();
        store.insert('budget_topups', { ...data, id: moveId });
      }
      if (withdraw) saveFee(Number(v.fee) || 0, data, fromW, moveId);
      closeSheet();
      toast(id ? '수정했어요.' : charge ? '충전을 기록했어요.' : transfer ? '용돈에서 공금으로 옮겼어요.' : '인출을 기록했어요.');
    });

    function saveFee(value, data, fromW, moveId) {
      const row = {
        spent_date: data.topup_date, amount: value, wallet_id: data.from_wallet,
        // 개인 지갑에서 뽑았으면 주인 몫
        paid_by: fromW?.personal ? fromW.holder || null : null, split_with: fromW?.personal && fromW.holder ? [fromW.holder] : null,
        ...(hasV20(store) ? { move_id: moveId } : {}),
      };
      if (fee && value > 0) {
        const patch = changedFields(fee, row);
        if (Object.keys(patch).length) store.update('expenses', fee.id, patch);
      } else if (fee) store.remove('expenses', fee.id);
      else if (value > 0) {
        store.insert('expenses', { ...row, spent_time: null, place_name: FEE_NAME, place_id: null, currency: L, category: '기타', method: 'card', note: null });
      }
    }

    return () => { offActions(); el.removeEventListener('change', onFund); el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); };
  });
}
