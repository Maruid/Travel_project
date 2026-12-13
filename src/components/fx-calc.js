import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { openSheet } from './ui.js';
import { ic } from '../lib/icon-html.js';
import { keypadHtml, bindKeypad } from './keypad.js';
import { money, approxMoney, rateText } from '../lib/format.js';
import { unitOf, moneyProfile } from '../lib/currency.js';
import { getPrefStr, setPrefStr } from '../lib/prefs.js';
import { pressExpr, addAmount, evalExpr, hasOp, exprText, numToExpr, trimExpr, addHistory, fmtNum } from '../lib/fx-keys.js';

// 빠른 환율 계산기: 경비의 환율(현지 1 = 내 통화 rate)로 바로 계산
//  - 기본은 현지 → 내 통화, [바꾸기]로 방향 바꾸기
//  - 시스템 키보드 대신 앱 안 숫자 키패드 (키보드 위 자동완성 줄·화면 가림 없음), + − 계산
//  - 지폐 칩 [+1,000] 은 누를 때마다 식에 더함 (− 를 누른 뒤면 뺌), [비우기]로 0
//  - 이력: = · 비우기 · 창 닫기 때 남김. 여행별 최근 30개, 이 기기에만 저장 (키패드 자리에 목록)
//  - 칩·키패드는 통화마다 다름 (currency.js CURRENCY_MONEY): 센트가 있는 통화는 "." 키

export function openFxCalc(store) {
  const b = store.budget || {};
  const L = b.local_currency; const H = b.home_currency; const rate = Number(b.rate) || 0;
  if (!L || !H || L === H || !(rate > 0)) return false;
  let reverse = false;     // false: 현지 → 내 통화
  let expr = '';           // "1200+350-100"
  let dirty = false;       // 아직 이력에 남기지 않은 입력
  let replace = false;     // = 나 이력 불러오기 직후: 숫자를 치면 새로 시작
  let showHistory = false;
  const historyKey = `fx:history:${store.tripId}`;
  let history = [];
  try { const saved = JSON.parse(getPrefStr(historyKey)); if (Array.isArray(saved)) history = saved; } catch {}

  openSheet(html`
    <div class="flex items-center gap-2 mb-3">
      <h3 class="text-headline font-semibold text-text">환율 계산</h3>
      <span class="text-caption1 text-text-2 ml-auto">${rateText(b)}</span>
      <button data-action="history" id="fx-hist-btn" class="btn btn-s btn-fill"></button>
    </div>
    <div id="fx-body"></div>
    <p class="text-caption1 text-text-2 mt-2">경비 설정의 환율로 계산해요.</p>
  `, (el) => {
    const from = () => (reverse ? H : L);
    const to = () => (reverse ? L : H);
    const prof = () => moneyProfile(from(), reverse ? 1 / rate : rate);
    const convert = (n) => (reverse ? n / rate : n * rate);

    function remember() {
      if (!dirty) return;
      const result = evalExpr(expr);
      const next = addHistory(history, { expr, from: from(), to: to(), result, out: convert(result), at: Date.now() });
      dirty = false;
      if (next === history) return;
      history = next;
      setPrefStr(historyKey, JSON.stringify(history));
      renderHistoryButton();
    }
    function renderHistoryButton() {
      setHTML($('#fx-hist-btn', el), showHistory
        ? html`키패드`
        : html`${ic('history', 16)}이력${history.length ? ` ${history.length}` : ''}`);
    }
    const timeText = (at) => new Date(at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

    const historyHtml = () => html`<div class="pt-1">
      ${history.length ? html`<div class="max-h-60 overflow-y-auto divide-y divide-line-3">
          ${history.map((h, i) => html`<button data-action="load" data-i="${i}" class="w-full text-right py-2">
            <p class="text-label2 tabular-nums text-text-2 break-all">${exprText(h.expr)} ${unitOf(h.from) || h.from}</p>
            <div class="flex items-baseline justify-between gap-2">
              <span class="text-caption1 text-text-2 flex-shrink-0">${timeText(h.at)}</span>
              <span class="text-body2 font-semibold tabular-nums text-text min-w-0 break-all">${hasOp(h.expr) ? `= ${fmtNum(h.result)} ` : ''}<span class="text-brand-text">→ ${money(h.out, h.to)}</span></span>
            </div></button>`)}
        </div>
        <button data-action="wipe" class="w-full min-h-11 text-label2 text-negative-text">전체 삭제</button>`
        : html`<p class="py-10 text-center text-label2 text-text-2 break-keep">아직 이력이 없어요. [=] 나 [비우기]를 누르거나 창을 닫으면 남아요.</p>`}
    </div>`;

    function render() {
      const p = prof();
      setHTML($('#fx-body', el), html`
        <div class="space-y-2">
          <div class="flex items-baseline justify-end gap-2">
            <span id="fx-in" class="min-w-0 text-right font-bold tabular-nums text-text break-all"></span>
            <span class="text-body2 text-text-2 flex-shrink-0">${unitOf(from()) || from()}</span>
          </div>
          <p id="fx-sum" class="text-right text-label1 text-text-2 tabular-nums min-h-5"></p>
          <div class="flex gap-2 overflow-x-auto no-scrollbar py-1">
            <button data-action="clear" class="btn btn-s btn-fill !text-negative-text">비우기</button>
            ${p.bills.map((q) => html`<button data-action="q" data-v="${q}" class="btn btn-s btn-fill tabular-nums">+${fmtNum(q)}</button>`)}
          </div>
          <div class="flex items-center justify-between gap-2 py-2 border-y border-line-3">
            <button data-action="swap" class="btn btn-s btn-line">${ic('swap', 16)}바꾸기</button>
            <div id="fx-out" class="text-right min-w-0"></div>
          </div>
          ${showHistory ? historyHtml() : html`<div class="pt-1">${keypadHtml(p)}</div>`}
        </div>`);
      renderHistoryButton();
      renderOut();
    }
    function renderOut() {
      const text = expr ? exprText(expr) : '0';
      const out = convert(evalExpr(expr));
      const input = $('#fx-in', el);
      input.textContent = text;
      input.classList.toggle('text-title2', text.length <= 18);
      input.classList.toggle('text-body1', text.length > 18);
      $('#fx-sum', el).textContent = hasOp(expr) ? `= ${fmtNum(evalExpr(expr))}` : '';
      setHTML($('#fx-out', el), html`
        <p class="text-title2 font-bold tabular-nums text-brand-text break-all">${money(out, to())}</p>
        ${to() === 'KRW' && out >= 10000 ? html`<p class="text-caption1 text-text-2">${approxMoney(out, 'KRW')}</p>` : ''}`);
    }

    function key(k) {
      if (k === '=') {
        if (!trimExpr(expr)) return;
        remember();
        expr = numToExpr(evalExpr(expr));
        replace = true;
      } else {
        const base = replace && /^[\d.]+$/.test(k) ? '' : expr;
        const next = pressExpr(base, k, { dec: prof().dec });
        replace = false;
        if (next !== expr) { expr = next; dirty = true; }
      }
      renderOut();
    }
    const offKeys = bindKeypad(el, key);

    const off = delegate(el, {
      q: (btn) => {
        expr = addAmount(expr, Number(btn.dataset.v));
        dirty = true; replace = false;
        renderOut();
      },
      clear: () => { remember(); expr = ''; dirty = false; replace = false; renderOut(); },
      swap: () => {
        const n = evalExpr(expr);
        const conv = convert(n);              // 바뀐 방향의 입력 통화로
        reverse = !reverse;
        const f = prof().dec ? 100 : 1;       // 소수점 없는 통화는 정수로
        expr = n ? numToExpr(Math.round(conv * f) / f) : '';
        replace = false;
        render();
      },
      history: () => { showHistory = !showHistory; render(); },
      load: (btn) => {
        const h = history[Number(btn.dataset.i)];
        if (!h || (h.from !== L && h.from !== H)) return;
        remember();
        reverse = h.from === H;
        expr = h.expr;
        dirty = false; replace = true; showHistory = false;
        render();
      },
      wipe: () => { history = []; dirty = false; setPrefStr(historyKey, '[]'); render(); },
    });
    render();
    return () => { remember(); off(); offKeys(); };
  });
  return true;
}
