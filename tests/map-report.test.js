// 지도 이미지 내용 (lib/map-report.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { collectMap, buildMapReport, overviewSpots } from '../src/lib/map-report.js';

const trip = { title: '오사카 여행', start_date: '2026-11-26', end_date: '2026-11-29', timezone: 'Asia/Tokyo' };
const place = (id, name, lat, lng, extra = {}) => ({ id, name, lat, lng, visited_at: null, ...extra });
const places = [
  place('hotel', '호텔', 34.6620, 135.5040, { visited_at: '2026-11-27T01:00:00Z' }),
  place('ramen', '라멘집', 34.6687, 135.5012, { visited_at: '2026-11-27T04:00:00Z' }),
  place('sign', '글리코 간판', 34.6689, 135.5030, { visited_at: '2026-11-27T05:00:00Z' }),
  place('late', '나중에 체크', 34.6700, 135.5000, { visited_at: '2026-11-30T05:00:00Z' }),
];
const dayRows = [{ day_date: '2026-11-26', stay_place_id: 'hotel' }];
let n = 0;
const ex = (name, amount, time, extra = {}) => ({ id: `e${++n}`, place_name: name, amount, category: '음식', spent_date: '2026-11-27', spent_time: time, place_id: null, lat: null, lng: null, loc_name: null, ...extra });
const expenses = [
  ex('라멘', 2000, '12:30:00', { place_id: 'ramen' }),
  ex('교자', 800, '12:10:00', { place_id: 'ramen' }),
  ex('시간 없는 가게', 500, null, { lat: 34.66, lng: 135.50 }),
  ex('위치 없는 지출', 100, '09:00:00'),
  ex('타코야키', 600, '15:00:00', { lat: 34.6650, lng: 135.5010 }),
  ex('타코야키', 600, '15:20:00', { lat: 34.66501, lng: 135.50101 }),
  ex('타코야키', 600, '18:00:00', { lat: 34.6750, lng: 135.5010 }),
  ex('항공권', 300000, null, { prepaid: true, lat: 34.43, lng: 135.24 }),
];
const input = (extra = {}) => ({ trip, expenses, places, dayRows, toAmount: (e) => e.amount, isLodging: () => false, currency: 'KRW', members: ['준', '현'], ...extra });

test('같은 장소 · 같은 이름의 가까운 지출은 합치고, 시간순 → 시간 없는 것 순서', () => {
  const day = collectMap(input()).days[0];
  assert.deepEqual(day.points.map((p) => [p.name, p.no, p.time, p.amount]), [
    ['위치 없는 지출', null, '09:00', 100],
    ['라멘집', 1, '12:10', 2800],
    ['글리코 간판', 2, '14:00', 0],
    ['타코야키', 3, '15:00', 1200],
    ['타코야키', 4, '18:00', 600],
    ['시간 없는 가게', 5, null, 500],
  ]);
});

test('지출한 곳 · 숙소는 다녀온 곳으로 또 넣지 않고, 기간 밖 방문은 따로 알림', () => {
  const r = collectMap(input());
  assert.deepEqual(r.days[0].points.filter((p) => p.kind === 'visit').map((p) => p.name), ['글리코 간판']);
  assert.deepEqual(r.excluded.map((x) => x.name), ['나중에 체크']);
  assert.equal(r.days[0].start.name, '호텔');
  assert.equal(r.days[0].end.name, '호텔');
});

test('다녀온 곳을 끄면 지출만, 사전 결제는 늘 뺌', () => {
  const r = collectMap(input({ includeVisits: false }));
  assert.ok(r.days[0].points.every((p) => p.kind === 'expense'));
  assert.deepEqual(r.excluded, []);
  assert.ok(!r.days.flatMap((d) => d.points).some((p) => p.name === '항공권'));
});

test('전체 요약: 날이 달라도 같은 장소는 한 곳, 금액 순위', () => {
  const two = [...expenses, ex('라멘 또', 1000, '10:00:00', { place_id: 'ramen', spent_date: '2026-11-28' })];
  const spots = overviewSpots(collectMap(input({ expenses: two })).days, (e) => e.amount);
  assert.equal(spots[0].name, '라멘집');
  assert.equal(spots[0].amount, 3800);
  assert.deepEqual(spots.filter((s) => s.rank).map((s) => s.rank), [1, 2, 3, 4]);
  assert.equal(spots.find((s) => s.name === '글리코 간판').rank, null);
});

test('금액 숨기기: 어느 글자에도 금액이 없고, 사람 빼기는 이름을 뺌', () => {
  const m = buildMapReport(input({ hideAmounts: true, hideMembers: true }));
  const words = JSON.stringify([m.overview.days.map((d) => d.value), m.overview.top, m.days.map((d) => [d.header, d.kpis, d.rows.map((x) => x.amount)])]);
  assert.doesNotMatch(words, /\d원|준, 현/);
  assert.equal(m.overview.days[0].value, '100%');
});

test('구성 · 빈 여행', () => {
  assert.equal(buildMapReport(input({ withOverview: false })).overview, null);
  const empty = buildMapReport(input({ expenses: [], places: [] }));
  assert.deepEqual([empty.days, empty.overview, empty.hasMap], [[], null, false]);
  assert.equal(buildMapReport(input()).days[0].header.kicker, 'DAY 2 / 4');
});
