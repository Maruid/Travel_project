import test from 'node:test';
import assert from 'node:assert/strict';
import { fitView, toScreen, planPanels, numberLines, overlaps, markerBox, MAX_PANELS, MAX_ZOOM } from '../src/lib/report-layout.js';
import { csvCell, toCsv, expenseRows } from '../src/lib/expense-csv.js';

const W = 516; const H = 400;
const pin = (lat, lng, total) => ({ lat, lng, total, name: `${lat},${lng}`, rows: [] });
const inside = (pins, view, pad = 47.9) => pins.every((p) => { const s = toScreen(p, view, W, H); return s.x >= pad && s.x <= W - pad && s.y >= pad && s.y <= H - pad; });
// 모든 번호가 정확히 한 번 나오고, 그 칸 안에 있는지
function check(plan) {
  const nos = plan.panels.flatMap((p) => p.markers.flatMap((m) => m.pins.map((x) => x.no))).sort((a, b) => a - b);
  assert.deepEqual(nos, plan.pins.map((p) => p.no));
  assert.ok(plan.panels.length <= MAX_PANELS);
  for (const panel of plan.panels) {
    for (const m of panel.markers) {
      const { w, h } = markerBox(m.pins);
      assert.ok(m.x - w / 2 >= 0 && m.x + w / 2 <= W && m.y - h / 2 >= 0 && m.y + h / 2 <= H, `원이 칸 밖: ${m.x},${m.y}`);
    }
    panel.markers.forEach((a, i) => panel.markers.slice(i + 1).forEach((b) => assert.ok(!overlaps(a, b), '번호가 서로 가림')));
    for (const b of panel.boxes) {
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= W && b.y + b.h <= H);
      for (const l of b.letters) assert.ok(plan.panels.some((p) => p.letter === l));
    }
  }
}

// 간사이공항 + 난바 몰림 + 우메다 몰림 + 교토
const OSAKA = [pin(34.4347, 135.2441, 900), pin(34.6659, 135.5013, 800), pin(34.6663, 135.5019, 700), pin(34.6687, 135.5022, 600),
  pin(34.6640, 135.5060, 500), pin(34.7025, 135.4959, 400), pin(34.7040, 135.4980, 300), pin(34.9949, 135.7850, 200), pin(34.6663, 135.50191, 100)];

test('지도 범위: 모든 위치가 여백 안', () => {
  assert.ok(inside(OSAKA, fitView(OSAKA, W, H)));
  assert.equal(fitView([OSAKA[0]], W, H).zoom, 15.5);
  assert.ok(fitView([OSAKA[1], { ...OSAKA[1] }], W, H).zoom <= MAX_ZOOM);
});

test('확대 지도: 먼 곳이 있으면 몰린 지역을 나누고, 번호는 빠짐없이', () => {
  const plan = planPanels(OSAKA, W, H);
  check(plan);
  assert.ok(plan.panels.length >= 2);
  assert.equal(plan.panels[0].letter, null);
  assert.ok(plan.panels[0].boxes.length >= 1);
  for (const p of plan.panels) assert.ok(p.markers.length > 0 || p.letter === null, `상자만 있는 확대 칸: ${p.letter}`);
});

test('확대 지도: 흩어져 있으면 한 칸, 0곳 · 1곳 · 같은 자리', () => {
  const far = [pin(34.43, 135.24, 3), pin(34.99, 135.78, 2), pin(34.68, 135.2, 1)];
  assert.equal(planPanels(far, W, H).panels.length, 1);
  assert.equal(planPanels([], W, H).panels.length, 0);
  check(planPanels([far[0]], W, H));
  const same = planPanels([pin(34.6, 135.5, 2), pin(34.6, 135.5, 1)], W, H);
  check(same);
  assert.equal(same.panels.length, 1);
  assert.equal(same.panels[0].markers.length, 1);
});

test('확대 지도: 무작위 위치 많이 넣어도 규칙 유지', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let t = 0; t < 40; t++) {
    const n = 1 + Math.floor(rnd() * 80);
    const hubs = [[34.43, 135.24], [34.66, 135.50], [34.70, 135.49], [35.00, 135.77]];
    const pins = Array.from({ length: n }, (_, i) => { const h = hubs[Math.floor(rnd() * 4)]; const s = rnd() < 0.5 ? 0.003 : 0.05; return pin(h[0] + rnd() * s, h[1] + rnd() * s, n - i); });
    check(planPanels(pins, W, H));
  }
});

test('원 안 번호는 3개씩 줄바꿈 (아주 많으면 6개씩)', () => {
  assert.equal(numberLines(Array.from({ length: 24 }, (_, i) => ({ no: i + 1 }))).length, 4);
  assert.deepEqual(numberLines([{ no: 9 }, { no: 2 }, { no: 11 }, { no: 4 }]), ['2·4·9', '11']);
});

test('CSV: 따옴표 · 줄바꿈 · 수식 막기 · BOM', () => {
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell('=1+1'), "'=1+1");
  assert.equal(csvCell('-메모'), "'-메모");
  assert.equal(csvCell(-3.5), '-3.5');
  assert.equal(csvCell(null), '');
  assert.equal(toCsv([['가', 1], ['x\ny', 2]]), '﻿가,1\r\n"x\ny",2\r\n');
});

test('CSV: 지출 행 — 환급을 뺀 몫, 지운 장소는 비움', () => {
  const d = {
    budget: { home_currency: 'KRW' }, wallets: [{ id: 'w1', name: '공금 카드' }],
    members: [{ id: 'a', display_name: '준' }, { id: 'b', display_name: '현' }],
    conv: { toAmount: (e) => e.amount * 10, refundValue: (e) => (e.id === 2 ? 100 : 0) },
    expenses: [
      { id: 2, spent_date: '2026-11-02', spent_time: '10:00:00', place_name: '드럭', amount: 200, currency: 'JPY', method: 'card', paid_by: 'a', place_id: 'gone', category: '쇼핑' },
      { id: 1, spent_date: '2026-11-01', spent_time: '09:30:00', place_name: '라멘', amount: 100, currency: 'JPY', wallet_id: 'w1', split_with: ['b'], place_id: 'p', prepaid: true },
    ],
  };
  const places = { p: { name: '이치란', lat: 34.1, lng: 135.1 }, gone: { name: '지운 곳', deleted_at: 'x', lat: 1, lng: 1 } };
  const [head, first, second] = expenseRows(d, { placeOf: (id) => places[id] || null, nameOf: (id) => (id === 'a' ? '준' : '현') });
  const row = (r) => Object.fromEntries(head.map((h, i) => [h, r[i]]));
  assert.equal(row(first)['사용처'], '라멘');
  assert.deepEqual([row(first)['낸 곳'], row(first)['누구 몫'], row(first)['준 몫(KRW)'], row(first)['현 몫(KRW)'], row(first)['사전 결제'], row(first)['연결한 장소']], ['공금 카드', '현', 0, 1000, 'Y', '이치란']);
  assert.deepEqual([row(second)['실제 비용(KRW)'], row(second)['준 몫(KRW)'], row(second)['낸 곳'], row(second)['연결한 장소'], row(second)['위도']], [1900, 950, '개인 카드', '', '']);
});
