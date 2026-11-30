import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fabVisible } from '../src/lib/fab.js';

test('상단 버튼이 보이면 [+] 는 숨김', () => {
  assert.equal(fabVisible({ barBottom: 90, top: 44 }), false);
});
test('상단 버튼이 헤더 위로 사라지면 보임', () => {
  assert.equal(fabVisible({ barBottom: 44, top: 44 }), true);
  assert.equal(fabVisible({ barBottom: -300, top: 44 }), true);
});
test('아래로 내리는 중이거나 상단 줄이 없으면 숨김', () => {
  assert.equal(fabVisible({ barBottom: -300, top: 44, scrollingDown: true }), false);
  assert.equal(fabVisible({ barBottom: null }), false);
});
