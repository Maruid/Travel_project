import test from 'node:test';
import assert from 'node:assert/strict';
import { uiScaleInfo, viewportContent } from '../src/lib/ui-scale.js';

test('화면 크기: 모르는 값은 기본', () => {
  assert.equal(uiScaleInfo(null).id, 'normal');
  assert.equal(uiScaleInfo('huge').id, 'normal');
  assert.equal(uiScaleInfo('smaller').scale, 0.82);
});

test('뷰포트: 작게 할수록 폭이 넓어지고, 기본은 기기 폭 그대로', () => {
  assert.equal(viewportContent(1, 338), 'width=device-width, initial-scale=1.0, viewport-fit=cover');
  assert.equal(viewportContent(0.9, 338), 'width=376, initial-scale=0.9, viewport-fit=cover');
  assert.equal(viewportContent(0.82, 338), 'width=412, initial-scale=0.82, viewport-fit=cover');
});
