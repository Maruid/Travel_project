import test from 'node:test';
import assert from 'node:assert/strict';
import { placeLinkFields, fitMapsUrl, isLongMapsUrl } from '../src/lib/patch.js';
import { filterExpenses, parseExpenseFilter, expenseFilterCount, EMPTY_EXPENSE_FILTER } from '../src/lib/expense-view.js';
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

test('경비 필터: 장소를 연결하지 않은 지출만 (지운 장소 연결도 포함)', () => {
  const rows = [{ id: 1, place_id: null, lat: 34, category: '음식' }, { id: 2, place_id: 'p1' }, { id: 3, place_id: 'gone' }];
  const f = { ...EMPTY_EXPENSE_FILTER, link: ['none'] };
  assert.deepEqual(filterExpenses(rows, f, [], (e) => e.place_id === 'p1').map((e) => e.id), [1, 3]);
  assert.deepEqual(filterExpenses(rows, { ...f, cat: ['음식'] }, []).map((e) => e.id), [1]);
  assert.equal(expenseFilterCount(f), 1);
  assert.deepEqual(parseExpenseFilter('{"cat":["음식"]}').link, []);      // 예전에 저장한 필터
});

test('지도 이름표: 겹치는 것은 먼저 온 것만', () => {
  const pts = [{ x: 0, y: 0 }, { x: 50, y: 10 }, { x: 200, y: 0 }, { x: 0, y: 60 }];
  assert.deepEqual([...pickLabels(pts)], [0, 2, 3]);
});
