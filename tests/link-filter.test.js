import test from 'node:test';
import assert from 'node:assert/strict';
import { placeLinkFields, fitMapsUrl, isLongMapsUrl } from '../src/lib/patch.js';
import { filterExpenses, parseExpenseFilter, expenseFilterCount, EMPTY_EXPENSE_FILTER, expenseCatOf } from '../src/lib/expense-view.js';
import { pickLabels } from '../src/lib/map-cluster.js';

const url = (n) => 'https://x.kr/'.padEnd(n, 'a');
const LONG = url(501);
const SHORT = 'https://maps.app.goo.gl/abc';
const GOOGLE = 'https://maps.google.com/?cid=1';

test('지도 링크: 500자까지만 저장', () => {
  assert.equal(fitMapsUrl(url(500)), url(500));
  assert.equal(fitMapsUrl(LONG), null);
  assert.equal(isLongMapsUrl(LONG), true);
  assert.equal(fitMapsUrl('http://x.kr'), null);
});

test('지도 링크: 긴 링크는 구글 링크로, 없으면 위치가 그대로일 때만 예전 링크 유지', () => {
  const before = { maps_url: SHORT, map_query: '난바' };
  assert.deepEqual(placeLinkFields({ before, link: LONG, googleFetched: true, googleUrl: GOOGLE }), { maps_url: GOOGLE, map_query: null });
  assert.deepEqual(placeLinkFields({ before, link: LONG }), { maps_url: SHORT, map_query: '난바' });
  assert.deepEqual(placeLinkFields({ before, link: LONG, pinMovedM: 100 }), { maps_url: null, map_query: null });
  assert.deepEqual(placeLinkFields({ before, link: LONG, googleFetched: true, googleUrl: LONG }), { maps_url: null, map_query: null });
  assert.deepEqual(placeLinkFields({ before: {}, link: LONG }), { maps_url: null, map_query: null });
  // 링크 칸을 안 건드렸을 때 구글 링크가 길면 예전 링크 유지
  assert.equal(placeLinkFields({ before, link: SHORT, googleFetched: true, googleUrl: LONG }).maps_url, SHORT);
});

test('경비 필터: 위치 없음 · 위치만 있음 (지운 장소 연결은 연결 안 된 것)', () => {
  const rows = [{ id: 1, place_id: null, lat: 34, lng: 135, category: '음식' }, { id: 2, place_id: 'p1' }, { id: 3, place_id: 'gone' }, { id: 4 }];
  const has = (e) => e.place_id === 'p1';
  const ids = (link) => filterExpenses(rows, { ...EMPTY_EXPENSE_FILTER, link }, [], has).map((e) => e.id);
  const f = { ...EMPTY_EXPENSE_FILTER, link: ['none'] };
  assert.deepEqual(ids(['none']), [3, 4]);
  assert.deepEqual(ids(['pin']), [1]);
  assert.deepEqual(ids(['none', 'pin']), [1, 3, 4]);
  assert.deepEqual(ids([]), [1, 2, 3, 4]);
  assert.deepEqual(filterExpenses(rows, { ...f, link: ['pin'], cat: ['음식'] }, []).map((e) => e.id), [1]);
  assert.equal(expenseFilterCount(f), 1);
  assert.deepEqual(parseExpenseFilter('{"cat":["음식"]}').link, []);      // 예전에 저장한 필터
});

test('지도 이름표: 겹치는 것은 먼저 온 것만', () => {
  const pts = [{ x: 0, y: 0 }, { x: 50, y: 10 }, { x: 200, y: 0 }, { x: 0, y: 60 }];
  assert.deepEqual([...pickLabels(pts)], [0, 2, 3]);
});

test('장소 종류에 맞는 지출 항목', () => {
  assert.deepEqual(['food', 'bar', 'cafe', 'spot', 'shop', 'lodging', 'transit', 'etc', undefined].map(expenseCatOf),
    ['음식', '음식', '카페', '관광', '쇼핑', '숙박', '교통', '기타', '기타']);
});
