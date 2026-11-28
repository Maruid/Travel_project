import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedFields } from '../src/lib/patch.js';
import { poolBalances, owedOf, settleTransfers } from '../src/lib/settle.js';
import { chargeRate, walletRates, homeConverters } from '../src/lib/fx-settle.js';
import { findFee, buildParts, tripReport, spendingPins, FEE_NAME } from '../src/lib/ledger.js';

const M = ['a', 'b'];
const amt = (e) => Number(e.amount);
const sum = (r, f) => r.reduce((s, x) => s + f(x), 0);
const near = (a, b, d = 0.001) => assert.ok(Math.abs(a - b) < d, `${a} != ${b}`);

test('바뀐 칸만: 빈 값 · 시각 초 · 숫자 문자열 · 배열 순서는 같음', () => {
  const before = { title: 'x', note: null, start_time: '09:30:00', amount: 10, split_with: ['b', 'a'], pinned: false, other: 1 };
  assert.deepEqual(changedFields(before, { title: 'x', note: '', start_time: '09:30', amount: '10', split_with: ['a', 'b'], pinned: false }), {});
  assert.deepEqual(changedFields(before, { title: 'y', note: null, split_with: null }), { title: 'y', split_with: null });
  assert.deepEqual(changedFields({ lat: 0 }, { lat: null }), { lat: null });
});

test('나눠 적기: 몫 계산과 정산', () => {
  const e = { amount: 10000, paid_by: 'a', parts: { shared: 6000, own: { b: 4000 } } };
  assert.deepEqual([...owedOf(e, M, 10000)], [['a', 3000], ['b', 7000]]);
  assert.deepEqual([...owedOf({ ...e, amount: 12000 }, M, 12000)], [['a', 6000], ['b', 6000]]);   // 합이 안 맞으면 무시
  assert.deepEqual(buildParts(10000, { a: '', b: 4000 }), { parts: { shared: 6000, own: { b: 4000 } }, split_with: null });
  assert.deepEqual(buildParts(10000, { b: 10000 }), { parts: null, split_with: ['b'] });
  assert.ok(buildParts(100, { a: 101 }).error);
});

test('정산 내역: 합 = 차액, 공금 개인 사용 · 사전 결제 · 정산 끝남 · 송금', () => {
  const wallets = [{ id: 'card', holder: 'a' }];
  const topups = [{ kind: 'charge', wallet_id: 'card', amount: 20000 }];
  const ex = [
    { wallet_id: 'card', amount: 5000, parts: { shared: 3000, own: { b: 2000 } } },
    { paid_by: 'b', amount: 1000 },
    { paid_by: 'a', amount: 8000, prepaid: true },
    { paid_by: 'b', amount: 99999, prepaid: true, settled_at: '2026-11-01' },
  ];
  const r = poolBalances({ expenses: ex, topups, wallets, memberIds: M, toAmount: amt, transfers: [{ from_member: 'b', to_member: 'a', amount: 500 }] });
  for (const x of r) near(sum(Object.values(x.parts), (v) => v), x.net);
  near(sum(r, (x) => x.net), 0);
  const b = r.find((x) => x.id === 'b');
  assert.equal(b.parts.poolOwn, -2000);
  assert.equal(b.parts.prepaid, -4000);
  assert.equal(b.parts.advance, 500);
  assert.equal(b.sent, 500);
});

test('환전 환율: 입력 실수 · 미입력 · 인출 · 모자란 만큼 메우는 지갑', () => {
  assert.equal(chargeRate({ amount: 30000, home_amount: 870 }, 8.7).status, 'odd');
  assert.equal(chargeRate({ amount: 30000 }, 8.7).status, 'missing');
  assert.equal(chargeRate({ amount: 10000, home_amount: 90000 }, 8.7).rate, 9);
  const wallets = [{ id: 'card', cover_wallet: 'mine' }, { id: 'cash' }, { id: 'mine', personal: true, holder: 'a' }];
  const topups = [
    { kind: 'charge', wallet_id: 'card', amount: 10000, home_amount: 90000 },
    { kind: 'withdraw', from_wallet: 'card', wallet_id: 'cash', amount: 4000 },
    { kind: 'charge', wallet_id: 'mine', amount: 10000, home_amount: 100000 },
  ];
  const expenses = [{ wallet_id: 'card', amount: 8000 }];
  const r = walletRates({ wallets, topups, expenses, localOf: amt, fallback: 8.7 });
  near(r.get('card'), (90000 + 2000 * 10) / 12000);
  near(r.get('cash'), r.get('card'));
});

test('원화 정산도 합은 0, 모자란 공금은 메운 환율로 들고 있는 사람에게', () => {
  const wallets = [{ id: 'card', holder: 'a', cover_wallet: 'mine' }, { id: 'cash', holder: 'b' }, { id: 'mine', personal: true, holder: 'a' }];
  const topups = [
    { kind: 'charge', wallet_id: 'card', amount: 10000, home_amount: 90000 },
    { kind: 'withdraw', from_wallet: 'card', wallet_id: 'cash', amount: 4000 },
    { kind: 'charge', wallet_id: 'mine', amount: 10000, home_amount: 100000 },
  ];
  const expenses = [{ wallet_id: 'card', amount: 8000 }, { wallet_id: 'cash', amount: 1000 }, { paid_by: 'b', amount: 50000, currency: 'KRW' }];
  const budget = { rate: 8.7, local_currency: 'JPY', home_currency: 'KRW' };
  const localOf = (e) => (e.currency === 'KRW' ? e.amount / 8.7 : e.amount);
  const c = homeConverters({ budget, wallets, topups, expenses, localOf });
  const r = poolBalances({ expenses, topups, wallets, memberIds: M, toAmount: c.toAmount, topupValue: c.topupValue });
  near(sum(r, (x) => x.net), 0);
  near(r.find((x) => x.id === 'a').held, -2000 * 10);   // 카드 -2000엔은 용돈 환율 10원
  assert.equal(settleTransfers(r, 'KRW').length, 1);
});

test('수수료 찾기 · 결산 · 지도 핀', () => {
  const move = { id: 'm', topup_date: 'd', from_wallet: 'card' };
  const fee = { place_name: FEE_NAME, spent_date: 'd', wallet_id: 'card' };
  assert.equal(findFee([fee], move), fee);
  assert.equal(findFee([fee, { ...fee }], move), null);
  const linked = { ...fee, move_id: 'm' };
  assert.equal(findFee([fee, linked], move), linked);
  const ex = [{ amount: 100, category: '음식', spent_date: '1', place_id: 'p' }, { amount: 300, category: '교통', spent_date: '2', prepaid: true, split_with: ['a'] }];
  const rep = tripReport({ expenses: ex, memberIds: M, toAmount: amt });
  assert.deepEqual([rep.total, rep.personal, rep.prepaid, rep.byDay.length], [400, 300, 300, 1]);
  assert.equal(tripReport({ expenses: ex, memberIds: M, toAmount: amt, includePrepaid: false }).total, 100);
  const pins = spendingPins([...ex, { amount: 5, lat: 1, lng: 2 }], () => ({ lat: 1, lng: 2, name: '가게' }), amt);
  assert.deepEqual([pins.length, pins[0].total], [1, 105]);
});

test('순서 옮기기 · 장소 길찾기 칸', async () => {
  const { reorder } = await import('../src/lib/reorder.js');
  const { placeLinkFields } = await import('../src/lib/patch.js');
  assert.deepEqual(reorder([{ id: 'a', sort_order: 10 }, { id: 'b', sort_order: 20 }], 1, -1), [['b', 10], ['a', 20]]);
  // 순서 값이 같아도 바뀜: b 가 앞, a 는 그 뒤
  assert.deepEqual(reorder([{ id: 'a', sort_order: 10 }, { id: 'b', sort_order: 10 }], 1, -1), [['a', 11]]);
  assert.equal(reorder([{ id: 'a' }], 0, 1), null);
  const before = { maps_url: 'https://maps/old', map_query: '예전' };
  const f = (o) => placeLinkFields({ before, link: before.maps_url, ...o });
  assert.deepEqual(f({}), before);
  assert.deepEqual(f({ pinMovedM: 500 }), { maps_url: null, map_query: null });
  assert.deepEqual(f({ link: '' }), { maps_url: null, map_query: null });
  assert.equal(f({ link: 'https://maps/new', pinMovedM: 500 }).maps_url, 'https://maps/new');
  assert.equal(f({ googleFetched: true, googleUrl: 'https://maps/g' }).maps_url, 'https://maps/g');
  assert.deepEqual(placeLinkFields({ before: { map_query: 'q' }, pinMovedM: Infinity }), { maps_url: null, map_query: null });
});
