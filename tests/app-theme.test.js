import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP_THEMES, normalizeChoice, resolveTheme, choiceLabel } from '../src/lib/app-theme.js';

test('테마 고르기: 모르는 값 · 예전 테마는 폰 설정 따르기', () => {
  for (const old of [null, 'x', 'neon', 'pastel', 'note']) assert.equal(normalizeChoice(old), 'system');
  assert.deepEqual(APP_THEMES.map((t) => t.id), ['light', 'dark']);
  assert.equal(resolveTheme('system', true).id, 'light');
  assert.equal(resolveTheme('system', false).id, 'dark');
  assert.equal(resolveTheme('dark', true).scheme, 'dark');
  assert.equal(choiceLabel('system'), '폰 설정 따르기');
});

// 토큰 사본은 docs/design 과 같아야 함 (값은 거기서만 고침)
test('src/styles 의 토큰은 docs/design 과 같음', () => {
  for (const f of ['tokens.css', 'tailwind-theme.css', 'brand.css']) {
    const read = (dir) => readFileSync(new URL(`../${dir}/${f}`, import.meta.url), 'utf8');
    assert.equal(read('src/styles'), read('docs/design'), f);
  }
});
