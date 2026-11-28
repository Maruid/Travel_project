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
import { currencyOptions, unitOf } from '../lib/currency.js';
import { validParts } from '../lib/settle.js';
import { buildParts, splitPayment } from '../lib/ledger.js';
import { changedFields, sameValue } from '../lib/patch.js';
import { isPool, walletsOf, hasV20 } from '../lib/ledger-data.js';

const METHODS = { card: '카드', cash: '현금', other: '기타' };
const WALLET_ICON = { card: 'fa-credit-card', cash: 'fa-money-bill-wave' };
const chipCls = (on) => `h-8 px-2.5 rounded-lg border text-[11px] font-bold whitespace-nowrap flex items-center gap-1 ${on
  ? 'bg-neon-cyan/15 text-neon-cyan border-neon-cyan/50' : 'bg-slate-800 text-slate-300 border-white/10'}`;
const chips = (name, list, cur) => html`<div class="flex flex-wrap gap-1.5">${list.map(([v, label, ic]) => html`
  <button type="button" data-chip="${name}" data-v="${v}" class="${chipCls(v === cur)}">${ic ? html`<i class="fa-solid ${ic} text-[10px]"></i>` : ''}${label}</button>`)}</div>`;

// opts.prepaid: 사전 결제로 새로 (내 통화 · 개인 돈) · opts.prefill: 이동편 · 숙소에서 열 때 채울 값
export function openExpenseEditor(store, id, { prepaid = false, prefill = {} } = {}) {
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

  const st = {
    prepaid: !!e.prepaid,
    category: e.category || '기타',
    source: id ? (e.wallet_id || 'me') : (getPrefStr(lastKey) || (wallets[0]?.id ?? 'me')),
    method: e.method || 'card',
    paidBy: e.paid_by || store.me?.id || ids[0],
    split: new Set(e.split_with?.length ? e.split_with : ids),
    multi: false, pays: {},   // 여러 지갑으로 낸 경우: source → 금액
    parts: !!oldParts,
    own: Object.fromEntries(oldParts?.own || []),
    loc: { place_id: e.place_id || null, lat: e.lat ?? null, lng: e.lng ?? null, loc_name: e.loc_name || null, touched: false },
  };
  if (st.source !== 'me' && !wallets.some((w) => w.id === st.source)) st.source = wallets[0]?.id ?? 'me';

  const nameOf = (mid) => members.find((m) => m.id === mid)?.display_name || '?';
  const sources = [
    ...wallets.map((w) => [w.id, w.personal && w.holder && w.holder !== store.me?.id ? `${w.name} (${nameOf(w.holder)})` : w.name,
      w.personal ? 'fa-user-tag' : WALLET_ICON[w.kind]]),
    ['me', '개인 돈', 'fa-user'],
  ];
  const cats = EXPENSE_CATS.includes(st.category) ? EXPENSE_CATS : [...EXPENSE_CATS, st.category];

  openSheet(html`
    <h3 class="text-base font-black text-white mb-2">${id ? (st.prepaid ? '사전 결제 수정' : '지출 수정') : st.prepaid ? '사전 결제' : '새 지출'}</h3>
    <form id="exp-form" class="space-y-2.5">
      <div class="flex gap-2">
        <input name="amount" type="number" min="0" step="any" inputmode="decimal" class="input flex-1 !text-2xl font-black font-mono" required placeholder="금액" value="${e.amount ?? ''}">
        <select name="currency" class="input !w-28">${currencyOptions(e.currency, [b.local_currency, b.home_currency], b.local_currency)
          .map((o) => html`<option value="${o.code}" ${o.selected ? 'selected' : ''}>${o.short}</option>`)}</select>
      </div>
      <div><input name="place_name" class="input" required maxlength="100" list="place-names" placeholder="사용처 *" value="${e.place_name || ''}">
        <datalist id="place-names">${places.map((p) => html`<option value="${p.name}">`)}</datalist></div>
      <div id="x-cat"></div>
      <div id="x-src-box"><span class="label">어디서 냈나</span><div id="x-src"></div></div>
      <div id="x-payer"></div>
      <div id="x-share"></div>

      <details ${id ? 'open' : ''}><summary class="label cursor-pointer">날짜 · 시간 <span class="font-mono text-slate-200">${dayLabel(e.spent_date)} ${shortTime(e.spent_time)}</span> <i class="fa-solid fa-chevron-down text-[9px] ml-1"></i></summary>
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
          <button type="button" data-action="loc-clear" class="btn-ghost !py-1 text-slate-400" title="위치 지우기"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div id="x-link-box" class="hidden flex gap-1.5 mt-1.5"><input id="x-link" class="input" placeholder="구글 맵 링크 붙여넣기"><button type="button" data-action="loc-link-go" class="btn-ghost flex-shrink-0">확인</button></div>
        <div id="x-map" class="hidden relative z-0 isolate h-48 mt-1.5 rounded-xl overflow-hidden border border-white/10"></div>
      </div>` : ''}
      <details ${e.note ? 'open' : ''}><summary class="label cursor-pointer">메모 <i class="fa-solid fa-chevron-down text-[9px] ml-1"></i></summary>
        <input name="note" class="input mt-1" maxlength="200" value="${e.note || ''}"></details>
      ${ready ? html`<label class="flex items-center gap-2 text-[11px] text-violet-200">
        <input type="checkbox" name="prepaid" ${st.prepaid ? 'checked' : ''} class="accent-violet-400">사전 결제 (여행 전에 낸 돈)</label>` : ''}
      ${v20 && id ? html`<label id="x-settled-box" class="flex items-center gap-2 text-[11px] text-emerald-200">
        <input type="checkbox" name="settled" ${e.settled_at ? 'checked' : ''} class="accent-emerald-400">정산 끝남 (정산 계산에서 빼요)</label>` : ''}

      <div class="sticky bottom-0 z-10 py-1"><button class="btn-primary">${id ? '수정 저장' : '저장'}</button></div>
      ${id ? html`<button type="button" data-action="delete" class="w-full py-2.5 rounded-xl bg-rose-500/10 text-rose-300 border border-rose-500/30 text-xs font-bold">삭제</button>` : ''}
    </form>`, (el) => {
    const form = $('#exp-form', el);
    const total = () => Number(form.elements.amount.value) || 0;
    const unit = () => unitOf(form.elements.currency.value) ?? form.elements.currency.value;
    const isMulti = () => pool && !st.prepaid && st.multi;
    const usingWallet = () => pool && !st.prepaid && !st.multi && st.source !== 'me';
    // 개인 돈이 섞였는지 (결제자 · 수단 칸을 보여줄지)
    const needsPayer = () => (isMulti() ? Number(st.pays.me) > 0 : !usingWallet());
    // "나만" 판단 기준: 개인 돈이면 결제자, 개인 지갑이면 주인
    const draw = {
      cat: () => setHTML($('#x-cat', el), chips('category', cats.map((c) => [c, c, CAT_ICON[c]]), st.category)),
      src: () => {
        $('#x-src-box', el).classList.toggle('hidden', !pool || st.prepaid);
        setHTML($('#x-src', el), html`${st.multi ? html`<div class="p-2.5 rounded-xl bg-night-950/60 border border-white/10 space-y-1.5">
            ${sources.map(([v, label]) => html`<div class="flex items-center gap-2">
              <span class="w-24 text-[11px] truncate text-slate-200">${label}</span>
              <input data-pay="${v}" type="number" min="0" step="any" inputmode="decimal" class="input font-mono !py-1.5" value="${st.pays[v] ?? ''}">
              <button type="button" data-rest="${v}" class="btn-ghost !py-1 flex-shrink-0">나머지</button></div>`)}
            <p id="x-pay-note" class="text-[11px]"></p>
            <p class="text-[10px] text-slate-500">저장하면 지갑마다 지출이 한 건씩 생겨요. 고칠 때는 각각 고쳐요.</p></div>`
          : chips('source', sources, st.source)}
          <button type="button" data-multi class="mt-1.5 text-[11px] text-neon-cyan">${st.multi ? '한 곳에서 냈어요' : '+ 여러 지갑으로 나눠 냈어요'}</button>`);
        $('#x-settled-box', el)?.classList.toggle('hidden', usingWallet() || isMulti());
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
            ${members.map((m) => html`<button type="button" data-share="${m.id}" class="${chipCls(!st.parts && !all && st.split.has(m.id))}" style="${!st.parts && !all && st.split.has(m.id) ? '' : `color:${color(m.color, '#cbd5e1')}`}">${m.display_name}</button>`)}
            ${v20 ? html`<button type="button" data-share="parts" class="${chipCls(st.parts)}"><i class="fa-solid fa-scissors text-[10px]"></i>나눠 적기</button>` : ''}
          </div>
          ${st.parts ? html`<div class="mt-2 p-2.5 rounded-xl bg-night-950/60 border border-white/10 space-y-1.5">
            <p class="text-[10px] text-slate-400">개인 몫만 적으면 남는 금액은 함께 쓴 돈이에요.</p>
            ${members.map((m) => html`<div class="flex items-center gap-2">
              <span class="w-20 text-[11px] truncate" style="color:${color(m.color, '#e2e8f0')}">${m.display_name} 개인</span>
              <input data-own="${m.id}" type="number" min="0" step="any" inputmode="decimal" class="input font-mono !py-1.5" value="${st.own[m.id] ?? ''}"></div>`)}
            <p id="x-parts-note" class="text-[11px]"></p></div>`
            : st.split.size < ids.length && st.split.size > 1 ? html`<p class="text-[10px] text-slate-500 mt-1">${[...st.split].map(nameOf).join(' · ')} 이 나눠요.</p>` : ''}`);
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
      n.className = `text-[11px] ${r.error ? 'text-amber-300' : 'text-emerald-300'}`;
      n.textContent = r.error || '결제 금액과 합이 맞아요.';
    }
    function partsNote() {
      const n = $('#x-parts-note', el);
      if (!n) return;
      const r = buildParts(total(), st.own);
      const used = Object.values(st.own).reduce((s, v) => s + (Number(v) || 0), 0);
      n.className = `text-[11px] ${r.error ? 'text-amber-300' : 'text-emerald-300'}`;
      n.textContent = r.error || `함께 쓴 돈 ${(total() - used).toLocaleString('ko-KR')}${unit()}`;
    }
    Object.values(draw).forEach((f) => f());

    let miniMap = null; let pin = null;
    async function showMap() {
      const box = $('#x-map', el);
      box.classList.remove('hidden');
      if (miniMap) return;
      const { createMap, draggablePin } = await import('../components/map.js');
      if (!box.isConnected) return;
      const pl = st.loc.place_id ? store.get('places', st.loc.place_id) : null;
      const near = st.loc.lat != null ? st.loc : pl?.lat != null ? pl : places.find((p) => p.is_anchor && p.lat != null) || places.find((p) => p.lat != null);
      miniMap = createMap(box, { center: near ? [near.lat, near.lng] : [35.68, 139.76], zoom: near ? 15 : 4 });
      const put = (lat, lng) => {
        if (!pin) pin = draggablePin(miniMap, [lat, lng], (ll) => setLoc({ lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), loc_name: null }));
        else pin.setLatLng([lat, lng]);
      };
      if (st.loc.lat != null) put(st.loc.lat, st.loc.lng);
      miniMap.on('click', (ev) => { const lat = +ev.latlng.lat.toFixed(6); const lng = +ev.latlng.lng.toFixed(6); put(lat, lng); setLoc({ lat, lng, loc_name: null }); });
      setTimeout(() => miniMap?.invalidateSize(), 300);
    }
    function setLoc(next) { Object.assign(st.loc, next, { touched: true }); draw.loc(); }

    const onClick = (ev) => {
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
      if (ev.target.dataset.pay) {
        const had = needsPayer();
        st.pays[ev.target.dataset.pay] = ev.target.value;
        payNote();
        if (had !== needsPayer()) draw.payer();
      } else if (ev.target.dataset.own) { st.own[ev.target.dataset.own] = ev.target.value; partsNote(); }
      else if (ev.target.name === 'amount' || ev.target.name === 'currency') { partsNote(); payNote(); }
    };
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    form.elements.prepaid?.addEventListener('change', () => { st.prepaid = form.elements.prepaid.checked; draw.src(); draw.payer(); });

    const offActions = delegate(el, {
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
      if (!(amount > 0)) { toast('금액을 입력해 주세요.', 'error'); return; }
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
      let pays = [{ source: usingWallet() ? st.source : 'me', amount }];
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
      const rows = pays.map((p) => {
        const wallet = p.source !== 'me' ? wallets.find((w) => w.id === p.source) : null;
        const split = 'split_with' in p && parts ? p.split_with : split_with;
        const rowParts = isMulti() && parts ? p.parts : parts;
        return {
          ...base, amount: p.amount,
          // 공금 지갑에서 낸 지출: 낸 사람 없음, 수단은 지갑 종류. 개인 지갑(용돈)은 주인이 낸 것
          method: wallet ? wallet.kind : st.method, paid_by: wallet ? (wallet.personal ? wallet.holder || null : null) : st.paidBy,
          ...(pool || e.wallet_id ? { wallet_id: wallet ? wallet.id : null } : {}),
          split_with: split, ...(v20 ? { parts: rowParts } : {}),
        };
      });
      const data = rows[0];
      let unsettled = false;
      if (v20 && id) {
        const checked = !data.wallet_id && !isMulti() && !!form.elements.settled?.checked;
        // 정산 끝난 항목의 금액 · 몫 · 낸 사람이 바뀌면 다시 확인하게 표시를 풂
        const moneyChanged = rows.length > 1 || ['amount', 'currency', 'split_with', 'parts', 'paid_by'].some((k) => !sameValue(e[k], data[k]));
        if (e.settled_at && moneyChanged) { data.settled_at = null; unsettled = true; }
        else if (checked !== !!e.settled_at) data.settled_at = checked ? new Date().toISOString() : null;
      }
      if (pool && !id && !st.prepaid && !isMulti()) setPrefStr(lastKey, st.source);
      if (id) {
        const patch = changedFields(e, data);
        if (Object.keys(patch).length) store.update('expenses', id, patch);
      } else store.insert('expenses', data);
      rows.slice(1).forEach((row) => store.insert('expenses', { ...row, ...(ready ? { transport_id: null } : {}) }));
      closeSheet();
      if (unsettled) toast('금액이나 몫이 바뀌어 "정산 끝남"을 풀었어요.');
      else if (rows.length > 1) toast(`지갑 ${rows.length}곳으로 나눠 적었어요.`);
      else toast(id ? '수정했습니다.' : st.prepaid ? '사전 결제를 적었어요.' : `${money(amount, v.currency)} 지출을 적었어요.`);
    });

    return () => { offActions(); el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); miniMap?.remove(); miniMap = null; };
  });
}
