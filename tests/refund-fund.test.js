import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poolBalances, settleTransfers } from '../src/lib/settle.js';
import { homeConverters } from '../src/lib/fx-settle.js';
import { expectedRefund, allocateRefund, countryOf } from '../src/lib/refund.js';

const M = ['a', 'b'];
const amt = (e) => Number(e.amount);
const near = (a, b, d = 0.001) => assert.ok(Math.abs(a - b) < d, `${a} != ${b}`);
const send = (r) => settleTransfers(r, 'KRW');
// 내역 합 = 차액, 차액 합 = 0, 흐름의 들어온 돈 = 나간 돈 + 남은 돈
function check(r) {
  near(r.reduce((s, x) => s + x.net, 0), 0);
  for (const x of r) near(Object.values(x.parts).reduce((s, v) => s + v, 0), x.net);
  const f = r.flow;
  const added = [...f.added.values()].reduce((s, v) => s + v, 0);
  near((f.fund?.total || 0) + added, f.shared + f.poolOwn + f.left + (f.fund?.gap || 0) - (f.fund?.fx || 0));
}
const run = (o) => { const r = poolBalances({ memberIds: M, toAmount: amt, ...o }); check(r); return r; };

test('예상 환급액: 세금 포함 가격 기준, 엔은 내림 · 일부 대상', () => {
  assert.equal(expectedRefund({ amount: 11000, currency: 'JPY', refund_rate: 10 }), 1000);
  assert.equal(expectedRefund({ amount: 20000, currency: 'JPY', refund_rate: 8, refund_base: 10800 }), 800);
  assert.equal(expectedRefund({ amount: 5999, currency: 'JPY', refund_rate: 10 }), 545);
  assert.equal(expectedRefund({ amount: 120, currency: 'EUR', refund_rate: 20 }), 20);
  assert.equal(expectedRefund({ amount: 100, currency: 'JPY' }), 0);
  assert.equal(countryOf('JPY').code, 'JP');
  assert.equal(countryOf('EUR'), null);
  const a = allocateRefund([{ id: 1, weight: 1 }, { id: 2, weight: 1 }, { id: 3, weight: 1 }], 1000, 'JPY');
  assert.equal(a.reduce((s, [, v]) => s + v, 0), 1000);
});

// 설계 예시: 각 50만 모음, 함께 120만. 초과 20만을 누가 냈는지에 따라 이체가 달라짐
const trip = (extraA, extraB, fund) => run({ fund, expenses: [
  { from_fund: true, amount: 1000000 }, { paid_by: 'a', amount: extraA }, { paid_by: 'b', amount: extraB },
].filter((e) => e.amount) });

test('모은 여행비: 최초 금액을 몰라도 알아도 이체액은 같음', () => {
  for (const fund of [null, { total: 1000000 }, { left: 0 }, { total: 1000000, left: 0 }]) {
    assert.deepEqual(send(trip(200000, 0, fund)), [{ from: 'b', to: 'a', amount: 100000 }]);
    assert.deepEqual(send(trip(150000, 50000, fund)), [{ from: 'b', to: 'a', amount: 50000 }]);
    assert.deepEqual(send(trip(100000, 100000, fund)), []);
  }
});

test('남은 여행비: 갖고 있는 사람이 상대 몫을 보냄 · 다르게 모은 경우 · 기록 차이', () => {
  const spent = [{ from_fund: true, amount: 900000 }];
  assert.deepEqual(send(run({ expenses: spent, fund: { left: 100000, holder: 'a' } })), [{ from: 'a', to: 'b', amount: 50000 }]);
  assert.deepEqual(send(run({ expenses: spent, fund: { total: 1000000, holder: 'a' } })), [{ from: 'a', to: 'b', amount: 50000 }]);
  // a 60만 · b 40만 → 90만 함께 쓰고 10만은 a 보관: 각자 45만 부담 → a 는 60-45-10 = 5만 받음
  assert.deepEqual(send(run({ expenses: spent, fund: { total: 1000000, shares: { a: 600000, b: 400000 }, holder: 'a' } })),
    [{ from: 'b', to: 'a', amount: 50000 }]);
  const gap = run({ expenses: spent, fund: { total: 1000000, left: 90000, holder: 'a' } });
  assert.equal(gap.flow.fund.gap, 10000);
  assert.deepEqual(send(gap), [{ from: 'a', to: 'b', amount: 45000 }]);
});

test('모은 여행비로 환전 → 공금 지갑에서 사용 + 용돈 추가', () => {
  const wallets = [{ id: 'pool', holder: 'a' }, { id: 'ja', personal: true, holder: 'a' }];
  const topups = [
    { kind: 'charge', wallet_id: 'pool', amount: 50000, home_amount: 460000, from_fund: true },
    { kind: 'charge', wallet_id: 'ja', amount: 10000, home_amount: 92000 },
    { kind: 'withdraw', from_wallet: 'ja', wallet_id: 'pool', amount: 5000 },
  ];
  const expenses = [{ wallet_id: 'pool', amount: 55000 }, { from_fund: true, amount: 540000, currency: 'KRW', prepaid: true }];
  for (const mode of ['charged', 'fixed']) {
    const budget = { rate: 9.3, local_currency: 'JPY', home_currency: 'KRW' };
    const c = homeConverters({ budget, wallets, topups, localOf: amt, mode });
    const r = run({ expenses, topups, wallets, toAmount: c.toAmount, topupValue: c.topupValue, fund: { total: 1000000 } });
    if (mode === 'charged') assert.deepEqual(send(r), [{ from: 'b', to: 'a', amount: 23000 }]);
  }
});

test('흐름: 공금이 모자라면 남은 돈은 0, 모자란 만큼은 들고 있는 사람의 추가금', () => {
  const r = run({ expenses: [{ wallet_id: 'pool', amount: 130 }], wallets: [{ id: 'pool', holder: 'a' }],
    topups: [{ kind: 'charge', wallet_id: 'pool', amount: 100 }] });
  assert.deepEqual([r.flow.left, r.flow.short.get('a'), r.flow.added.get('a')], [0, 30, 80]);
});

test('택스리펀: 결제 · 받는 사람 조합 · 나눠 적기 · 정산 끝남', () => {
  const rv = (e) => Number(e.refund_got) || 0;
  const wallets = [{ id: 'pool', holder: 'a' }];
  const topups = [{ kind: 'charge', wallet_id: 'pool', amount: 22000 }];
  const net = (e, extra = {}) => run({ expenses: [e], refundValue: rv, ...extra }).find((x) => x.id === 'a').net;
  const base = net({ wallet_id: 'pool', amount: 11000 }, { wallets, topups });
  // 공금 결제, 카드 주인이 받음: 그 돈은 함께 쓸 돈이라 절반은 상대 몫
  near(net({ wallet_id: 'pool', amount: 11000, refund_got: 1000, refund_to: 'a' }, { wallets, topups }), base - 500);
  // 내가 낸 내 물건, 내가 받음: 정산 영향 없음
  near(net({ paid_by: 'a', amount: 11000, split_with: ['a'], refund_got: 1000, refund_to: 'a' }), 0);
  // 내가 낸 함께 쓴 물건: 비용이 1000 줄어 받을 돈도 500 줄어듦
  near(net({ paid_by: 'a', amount: 11000, refund_got: 1000, refund_to: 'a' }), 5000);
  // 나눠 적기: 환급도 몫 비율대로
  near(net({ paid_by: 'a', amount: 11000, parts: { shared: 5500, own: { b: 5500 } }, refund_got: 1000, refund_to: 'a' }), 8250 - 750);
  // 정산 끝난 지출도 나중에 받은 환급은 나눔
  near(net({ paid_by: 'a', amount: 11000, settled_at: 'x', refund_got: 1000, refund_to: 'a' }), -500);
});

test('지도 묶기: 가까우면 합치고 확대하면 나뉨 · 짧은 금액', async () => {
  const { clusterPins, shortAmount, sizeOf, topCategory } = await import('../src/lib/map-cluster.js');
  const pin = (lat, lng, total) => ({ lat, lng, total, name: `${total}`, rows: [{ amount: total }] });
  const pins = [pin(34.6687, 135.5012, 100), pin(34.6690, 135.5015, 300), pin(34.4347, 135.2440, 50)];
  const far = clusterPins(pins, 12);
  assert.equal(far.length, 2);
  assert.deepEqual([far[0].total, far[0].pins.length, far[0].name], [400, 2, '300']);
  assert.equal(clusterPins(pins, 19).length, 3);
  assert.equal(pins[1].rows.length, 1);   // 원본은 그대로
  assert.deepEqual([shortAmount(32400, 'KRW'), shortAmount(9800, 'KRW'), shortAmount(1234567, 'KRW'), shortAmount(1500, 'EUR')], ['3.2만', '9,800', '123만', '1.5k']);
  assert.ok(sizeOf(100, 100) > sizeOf(5, 100));
  assert.equal(topCategory([{ category: '음식', v: 1 }, { category: '쇼핑', v: 5 }], (e) => e.v), '쇼핑');
});

test('환급 미리 보기: 받을 사람만 정한 것은 정산에 넣지 않고, 다 들어온 뒤의 송금을 계산', async () => {
  const { settleData, refundForecast } = await import('../src/lib/ledger-data.js');
  const make = (to1, to2) => {
    const rows = {
      expenses: [
        { id: 'e1', amount: 11000, currency: 'KRW', paid_by: 'a', refund_rate: 10, refund_to: to1 },
        { id: 'e2', amount: 22000, currency: 'KRW', paid_by: 'b', refund_rate: 10, refund_to: to2 },
      ],
      budget_topups: [], trip_wallets: [],
    };
    return settleData({
      budget: { local_currency: 'KRW', home_currency: 'KRW', rate: 1, money_mode: 'personal', fund_total: null },
      activeMembers: () => [{ id: 'a' }, { id: 'b' }], list: (t) => rows[t] || [],
    });
  };
  const d = make('a', 'b');
  assert.deepEqual(d.transfers, [{ from: 'a', to: 'b', amount: 5500 }]);   // 아직 받기 전
  const f = refundForecast(d);
  assert.deepEqual(f.items.map((x) => [x.expected, x.to]), [[1000, 'a'], [2000, 'b']]);
  assert.deepEqual([...f.shares.values()], [1500, 1500]);
  // a 부담 15,000 (환급 후 30,000 의 절반) - a 가 낸 11,000 - a 가 받은 1,000 → b 에게 5,000
  assert.deepEqual(f.transfers, [{ from: 'a', to: 'b', amount: 5000 }]);
  assert.equal(d.expenses[0].refund_got, undefined);                        // 원본은 그대로

  const g = refundForecast(make('a', null));
  assert.equal(g.transfers, null);
  assert.deepEqual([...g.shares.values()], [1500, 1500]);
});
