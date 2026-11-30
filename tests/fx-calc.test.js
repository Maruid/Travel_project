import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moneyProfile } from '../src/lib/currency.js';
import { rateText } from '../src/lib/format.js';

// fx-calc.js 는 화면 코드(ui.js)를 불러오므로 키 입력 규칙만 같은 방식으로 확인
test('통화별 기준 단위 · 칩 · 소수점', () => {
  assert.equal(moneyProfile('JPY').base, 100);
  assert.equal(moneyProfile('THB').base, 100);
  assert.equal(moneyProfile('VND').big, true);
  assert.equal(moneyProfile('USD').dec, true);
  assert.deepEqual(moneyProfile('KRW').bills, [1000, 5000, 10000, 50000]);
  // 표에 없는 통화: 환율로 자동
  const x = moneyProfile('XAF', 2.3);
  assert.equal(x.base, 100);
  assert.deepEqual(x.bills, [100, 500, 1000, 5000, 10000]);
});

test('환율 표시는 기준 단위로', () => {
  assert.equal(rateText({ local_currency: 'THB', home_currency: 'KRW', rate: 40 }), '100바트 = 4,000원');
  assert.equal(rateText({ local_currency: 'VND', home_currency: 'KRW', rate: 0.0548 }), '10,000동 = 548원');
  assert.equal(rateText({ local_currency: 'EUR', home_currency: 'KRW', rate: 1500 }), '1유로 = 1,500원');
});

test('키패드: 00 · 000 · 소수점 2자리 · 지우기', async () => {
  const { pressKey } = await import('../src/lib/fx-keys.js');
  let s = '';
  for (const k of ['0', '00', '1', '2', '000']) s = pressKey(s, k);
  assert.equal(s, '12000');
  assert.equal(pressKey(s, 'back'), '1200');
  assert.equal(pressKey('12', '.'), '12');                    // 소수점 없는 통화
  let d = '';
  for (const k of ['.', '5', '0', '1']) d = pressKey(d, k, { dec: true });
  assert.equal(d, '0.50');                                   // 셋째 자리는 무시
});

test('계산식: + − · = · 지우기 · 소수 오차', async () => {
  const { pressExpr, evalExpr, hasOp, exprText } = await import('../src/lib/fx-keys.js');
  const type = (keys, from = '', o) => keys.reduce((e, k) => pressExpr(e, k, o), from);
  const e = type(['1', '2', '00', '+', '3', '5', '0', '-', '1', '00']);
  assert.equal(e, '1200+350-100');
  assert.equal(evalExpr(e), 1450);
  assert.equal(pressExpr(e, '='), '1450');
  assert.equal(exprText(e), '1,200 + 350 − 100');
  assert.equal(exprText(e, false), '1,200+350−100');
  assert.equal(type(['+', '-']), '');                         // 처음에는 연산자 없음
  assert.equal(type(['5', '+', '-']), '5-');                  // 연산자는 마지막 것
  assert.equal(evalExpr('5-'), 5);                            // 끝의 연산자는 무시
  assert.equal(evalExpr('0.1+0.2'), 0.3);
  assert.equal(type(['5', '-', '9', '=']), '-4');
  assert.equal(type(['+', '1', '0'], '-4'), '-4+10');
  assert.equal(type(['back'], '-4'), '');
  assert.equal(type(['.', '5'], '1+', { dec: true }), '1+0.5');
  assert.equal(hasOp('-4'), false);
  assert.equal(hasOp('4+'), true);
});

test('지폐 칩 · 직접 입력 정리', async () => {
  const { addAmount, cleanExpr } = await import('../src/lib/fx-keys.js');
  assert.equal(addAmount('', 1000), '1000');
  assert.equal(addAmount('500', 1000), '500+1000');
  assert.equal(addAmount('5000-', 1000), '5000-1000');
  assert.equal(cleanExpr('1,200 + 350 − 100원'), '1200+350-100');
  assert.equal(cleanExpr('12.345'), '12.34');
  assert.equal(cleanExpr('1,20'), '120');
});

test('계산 이력: 빈 값 · 바로 이어진 같은 기록은 빼고 30개까지', async () => {
  const { addHistory, HISTORY_MAX } = await import('../src/lib/fx-keys.js');
  const row = (expr, out = 1) => ({ expr, from: 'JPY', to: 'KRW', result: 0, out, at: 0 });
  assert.deepEqual(addHistory([], row('')), []);
  assert.deepEqual(addHistory([], row('0')), []);
  let h = addHistory([], row('100+'));
  assert.equal(h[0].expr, '100');
  assert.equal(addHistory(h, row('100')).length, 1);
  assert.equal(addHistory(h, row('100', 2)).length, 2);       // 환율이 달라지면 새 기록
  for (let i = 1; i <= 40; i++) h = addHistory(h, row(String(i)));
  assert.equal(h.length, HISTORY_MAX);
  assert.equal(h[0].expr, '40');
});
