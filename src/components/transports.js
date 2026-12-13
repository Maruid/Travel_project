// =====================================================================
// 이동편 (항공편 · 기차 · 배 · 버스) — 일정 탭에 보이는 카드 + 등록 · 수정 창
//   카드: 출발하거나 도착하는 날에 보임 (보통 첫날 · 마지막 날)
//   첫날에 가는 편이 없으면 / 마지막 날에 오는 편이 없으면 [등록] 한 줄
// =====================================================================
import { html, delegate, formValues, $ } from '../lib/dom.js';
import { openSheet, closeSheet, toast, removeWithUndo } from './ui.js';
import { changedFields } from '../lib/patch.js';
import { MODES, DIRECTIONS, modeOf, transportsOn, routeText, titleText } from '../lib/transport.js';
import { openPicker } from './picker.js';
import { AIRPORTS } from '../lib/airports.js';
import { money } from '../lib/format.js';
import { ic, faIc } from '../lib/icon-html.js';

const shortT = (t) => (t ? String(t).slice(0, 5) : '');

export function transportCardsHtml(store, date, { readOnly = false, firstDay = null, lastDay = null } = {}) {
  const all = store.list('trip_transports');
  const rows = transportsOn(all, date);
  const needOut = !readOnly && date === firstDay && !all.some((t) => t.direction === 'out');
  const needBack = !readOnly && date === lastDay && !all.some((t) => t.direction === 'back');
  if (!rows.length && !needOut && !needBack) return '';
  const addBtn = (dir, label) => html`
    <button data-action="transport-add" data-dir="${dir}" class="btn btn-line w-full">${ic('plane', 16)}${label}</button>`;
  return html`
    ${needOut ? addBtn('out', '가는 편 (항공편 등) 등록') : ''}
    ${rows.map((t) => html`
      <div data-action="${readOnly ? 'none' : 'transport'}" data-id="${t.id}" class="p-4 rounded-16 border border-line-2 bg-surface flex items-start gap-3 ${readOnly ? '' : 'cursor-pointer'}">
        <div class="w-10 h-10 rounded-12 bg-info-soft text-info-text flex items-center justify-center flex-shrink-0">${faIc(modeOf(t).icon, 20)}</div>
        <div class="flex-1 min-w-0">
          <p class="text-caption1 font-semibold text-info-text">${titleText(t)}</p>
          <p class="text-body2 font-semibold text-text break-keep">${routeText(t)}</p>
          ${t.note ? html`<p class="text-label2 text-text-2 mt-0.5 whitespace-pre-line">${t.note}</p>` : ''}
        </div>
        ${readOnly ? '' : html`<span class="edit-btn">${ic('edit', 16)}</span>`}
      </div>`)}
    ${needBack ? addBtn('back', '오는 편 (항공편 등) 등록') : ''}`;
}

// 등록 · 수정
export function openTransportEditor(store, id, { direction = 'out' } = {}) {
  if (store.missing?.has('trip_transports')) {
    toast('서버 업데이트가 필요해요. 관리자에게 migration_015 적용을 요청해 주세요.', 'error');
    return;
  }
  const trip = store.trip || {};
  const t = id ? store.get('trip_transports', id) : {
    direction, mode: 'flight',
    dep_date: direction === 'back' ? trip.end_date : trip.start_date,
    arr_date: direction === 'back' ? trip.end_date : trip.start_date,
  };
  if (!t) return;
  const paid = id ? store.list('expenses').find((e) => e.transport_id === id) : null;   // 경비 사전 결제
  const radio = (name, value, label, cur) => html`
    <label class="flex-1"><input type="radio" name="${name}" value="${value}" class="peer sr-only" ${cur === value ? 'checked' : ''}>
      <span class="flex items-center justify-center h-11 rounded-full text-label1 bg-fill text-text-2 peer-checked:bg-brand-soft peer-checked:text-brand-text peer-checked:font-semibold">${label}</span></label>`;
  const side = (key, label) => html`
    <div class="p-3 rounded-16 border border-line-2 space-y-2 min-w-0">
      <span class="text-label1 font-semibold text-text">${label}</span>
      <div class="flex gap-1.5 min-w-0">
        <input name="${key}_name" class="input min-w-0 flex-1" maxlength="60" autocomplete="off"
              value="${t[`${key}_name`] || ''}" placeholder="${key === 'dep' ? '예: 인천 ICN' : '예: 간사이 KIX'}">
        <button type="button" data-action="pick-airport" data-key="${key}"
                class="btn btn-fill self-center">${ic('search', 16)}찾기</button>
      </div>
      <div class="grid grid-cols-2 gap-1.5 min-w-0">
        <input type="date" name="${key}_date" class="input min-w-0 w-full appearance-none" value="${t[`${key}_date`] || ''}">
        <input type="time" name="${key}_time" class="input min-w-0 w-full appearance-none" value="${shortT(t[`${key}_time`])}">
      </div>
      <input name="${key}_terminal" class="input" maxlength="20" value="${t[`${key}_terminal`] || ''}" placeholder="터미널 (선택)">
    </div>`;
  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-4">${id ? '이동편 수정' : '이동편 등록'}</h3>
    <form id="tr-form" class="space-y-4">
      <div class="flex gap-1.5">${Object.entries(DIRECTIONS).map(([k, v]) => radio('direction', k, v, t.direction))}</div>
      <div class="flex gap-1.5">${Object.entries(MODES).map(([k, v]) => radio('mode', k, v.label, t.mode))}</div>
      <div class="grid grid-cols-2 gap-2">
        <div><label class="label">편명</label><input name="code" class="input" maxlength="20" value="${t.code || ''}" placeholder="예: KE723"></div>
        <div><label class="label">항공사 · 회사</label><input name="carrier" class="input" maxlength="40" value="${t.carrier || ''}" placeholder="예: 대한항공"></div>
      </div>
      ${side('dep', '출발 (현지 시각)')}
      ${side('arr', '도착 (현지 시각)')}
      <div><label class="label">메모</label><textarea name="note" class="input" rows="2" maxlength="300" placeholder="예약 번호 · 수하물 · 좌석">${t.note || ''}</textarea></div>
      <p class="text-label2 text-text-2">도착 · 출발 시각을 넣으면 AI 일정 짜기가 첫날 · 마지막 날 일정을 그 시간에 맞춰요.</p>
      ${id && 'money_mode' in (store.budget || {}) ? html`
        <button type="button" data-action="tr-pay" class="w-full p-3 rounded-12 border border-line text-label1 text-text flex items-center gap-2">
          ${ic('doc', 20, 'text-text-2')}
          <span class="flex-1 text-left">${paid ? html`결제 금액 <b class="tabular-nums">${money(paid.amount, paid.currency)}</b> · 경비 사전 결제` : '결제 금액 넣기 (경비 사전 결제)'}</span>
          ${ic('chevR', 20, 'text-text-3')}
        </button>` : ''}
      <button class="btn-primary">${id ? '수정 저장' : '등록'}</button>
      ${id ? html`<button type="button" data-action="delete" class="btn btn-l text-negative-text">삭제</button>` : ''}
    </form>`, (el) => {
    const form = $('#tr-form', el);
    // 출발 날짜를 바꾸면 도착 날짜가 비었거나 더 이르면 따라감
    form.elements.dep_date.addEventListener('change', () => {
      const d = form.elements.dep_date.value; const a = form.elements.arr_date;
      if (d && (!a.value || a.value < d)) a.value = d;
    });
    const off = delegate(el, {
      delete: () => {
        closeSheet();
        removeWithUndo(store, 'trip_transports', id, paid ? '이동편을 삭제했어요. 결제 기록은 경비에 남아 있어요.' : '이동편을 삭제했어요.');
      },
      // 이 이동편의 항공권 값 → 경비 사전 결제 (있으면 그 기록을 엶)
      'tr-pay': async () => {
        if (!save()) return;   // 고치던 내용을 먼저 저장한 뒤 결제 창으로
        const { openExpenseEditor } = await import('../views/tabs/budget.js');
        if (paid) { openExpenseEditor(store, paid.id); return; }
        openExpenseEditor(store, null, { prepaid: true, prefill: {
          place_name: [titleText(t), routeText(t)].filter(Boolean).join(' ').slice(0, 100), category: '교통', transport_id: id,
        } });
      },
      'pick-airport': (b) => {
        const key = b.dataset.key;
        const mode = form.elements.mode.value;
        if (mode !== 'flight') { toast('항공편일 때만 공항을 고를 수 있어요. 직접 입력해 주세요.'); return; }
        const typed = form.elements[`${key}_name`].value.trim();
        openPicker({
          title: key === 'dep' ? '출발 공항' : '도착 공항',
          // 입력칸 글이 목록의 공항과 같으면 그 항목 표시, 아니면 검색어로 채움
          selected: AIRPORTS.find((a) => a.value === typed)?.value,
          query: AIRPORTS.some((a) => a.value === typed) ? '' : typed,
          placeholder: '공항 · 도시 · 코드 (예: 오사카, KIX)',
          sections: [{ items: AIRPORTS.map((a) => ({
            id: a.value, title: a.value, sub: a.label.split(' · ')[1], icon: 'fa-plane',
            place: { name: a.value, zone: a.label, signature: '' },
          })) }],
          emptyText: '없는 공항은 입력칸에 직접 써 주세요.',
          onPick: (v) => { form.elements[`${key}_name`].value = v; },
        });
      },
    });
    function save() {
      const v = formValues(form);
      if (!v.dep_name && !v.arr_name && !v.code) { toast('편명이나 출발 · 도착지를 넣어 주세요.', 'error'); return false; }
      if (v.dep_date && v.arr_date && v.arr_date < v.dep_date) { toast('도착 날짜가 출발 날짜보다 빨라요.', 'error'); return false; }
      if (id) {
        const patch = changedFields(t, v);
        if (Object.keys(patch).length) store.update('trip_transports', id, patch);
      } else store.insert('trip_transports', { ...v, sort_order: store.nextSortOrder('trip_transports') });
      return true;
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!save()) return;
      closeSheet();
      toast(id ? '수정했어요.' : '등록했어요.');
    });
    return off;
  });
}
