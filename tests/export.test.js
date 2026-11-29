import test from 'node:test';
import assert from 'node:assert/strict';
import { fitView, toScreen, splitFar, mergeMarkers, numberLines, overlaps, markerBox, MAX_ZOOM } from '../src/lib/report-layout.js';
import { csvCell, toCsv, expenseRows } from '../src/lib/expense-csv.js';

const W = 516; const H = 400;
const pin = (lat, lng, total) => ({ lat, lng, total, name: `${lat},${lng}`, rows: [] });
const inside = (pins, view, pad = 47.9) => pins.every((p) => { const s = toScreen(p, view, W, H); return s.x >= pad && s.x <= W - pad && s.y >= pad && s.y <= H - pad; });
// 간사이공항 + 난바 몰림 + 우메다 몰림 + 교토
const OSAKA = [pin(34.4347, 135.2441, 900), pin(34.6659, 135.5013, 800), pin(34.6663, 135.5019, 700), pin(34.6687, 135.5022, 600),
  pin(34.6640, 135.5060, 500), pin(34.7025, 135.4959, 400), pin(34.7040, 135.4980, 300), pin(34.9949, 135.7850, 200), pin(34.6663, 135.50191, 100)];

test('지도 범위: 모든 위치가 여백 안', () => {
  assert.ok(inside(OSAKA, fitView(OSAKA, W, H)));
  assert.equal(fitView([OSAKA[0]], W, H).zoom, 15.5);
  assert.ok(fitView([OSAKA[1], { ...OSAKA[1] }], W, H).zoom <= MAX_ZOOM);
});

test('먼 곳 나누기: 공항 · 교토처럼 몇 곳만 멀면 본 지도에서 빼고, 흩어져 있으면 그대로', () => {
  const { core, far } = splitFar(OSAKA, W, H);
  assert.ok(far.includes(OSAKA[0]) && far.includes(OSAKA[7]));
  assert.equal(core.length + far.length, OSAKA.length);
  assert.ok(inside(core, fitView(core, W, H)));
  const spread = [pin(34.43, 135.24, 3), pin(34.99, 135.78, 2), pin(34.68, 135.2, 1)];
  assert.deepEqual(splitFar(spread, W, H).far, []);
  assert.deepEqual(splitFar([], W, H), { core: [], far: [] });
  assert.deepEqual(splitFar([spread[0], spread[1]], W, H).far, []);
});

test('먼 곳 나누기: 걸어갈 거리의 곳은 확대가 커져도 본 지도에 둠', () => {
  // 우메다 두 곳(약 100m) + 600m 떨어진 전망대 + 4km 떨어진 숙소
  const [a, b] = [pin(34.7025, 135.4959, 3), pin(34.7033, 135.4962, 2)];
  const sky = pin(34.7053, 135.4896, 1); const hotel = pin(34.6659, 135.5013, 1);
  const { far } = splitFar([a, b, sky, hotel], W, H);
  assert.deepEqual(far, [hotel]);
  assert.deepEqual(splitFar([a, b, sky], W, H).far, []);
});

test('겹치는 번호는 한 원으로: 무작위 위치를 많이 넣어도 번호가 빠지거나 가리지 않음', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let t = 0; t < 60; t++) {
    const n = 1 + Math.floor(rnd() * 40);
    const items = Array.from({ length: n }, (_, i) => ({ pin: { no: i + 1, total: 1 }, x: rnd() * W, y: rnd() * (t % 2 ? H : 60) }));
    const markers = mergeMarkers(items, 24, { width: W, height: H });
    assert.deepEqual(markers.flatMap((m) => m.pins.map((p) => p.no)).sort((a, b) => a - b), items.map((x) => x.pin.no));
    markers.forEach((a, i) => {
      const { w, h } = markerBox(a.pins);
      assert.ok(a.x - w / 2 >= 0 && a.x + w / 2 <= W && a.y - h / 2 >= 0 && a.y + h / 2 <= H);
      markers.slice(i + 1).forEach((b) => assert.ok(!overlaps(a, b), '번호가 서로 가림'));
    });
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
