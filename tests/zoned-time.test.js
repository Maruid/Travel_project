import test from 'node:test';
import assert from 'node:assert/strict';
import { toZoned, fromZoned } from '../src/lib/zoned-time.js';

test('여행지 시간으로 보여주고 다시 저장', () => {
  assert.deepEqual(toZoned('2026-11-29T16:35:16.372Z', 'Asia/Tokyo'), { date: '2026-11-30', time: '01:35' });
  assert.equal(fromZoned('2026-11-27', '14:00', 'Asia/Tokyo'), '2026-11-27T05:00:00.000Z');
  assert.equal(fromZoned('2026-11-27', '00:10:00', 'Asia/Tokyo'), '2026-11-26T15:10:00.000Z');
});

test('서머타임이 있는 시간대도 왕복이 같음', () => {
  for (const date of ['2026-03-07', '2026-03-08', '2026-11-01', '2026-11-02']) {
    assert.deepEqual(toZoned(fromZoned(date, '12:30', 'America/New_York'), 'America/New_York'), { date, time: '12:30' });
  }
});

test('빈 값 · 잘못된 값 · 모르는 시간대', () => {
  assert.equal(toZoned(null, 'Asia/Tokyo'), null);
  assert.equal(fromZoned('', '10:00', 'Asia/Tokyo'), null);
  assert.equal(fromZoned('2026-11-27', '', 'Asia/Tokyo'), null);
  assert.deepEqual(toZoned('2026-11-27T05:00:00Z', 'No/Where'), { date: '2026-11-27', time: '05:00' });
});
