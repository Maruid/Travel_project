// 앱 UI 색은 styles/tokens.css · brand.css (+ 여행 전용 theme.css) 에서 관리: 팔레트 이름이나 정의 안 된 색 이름이 다시 들어오지 않게
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const walk = (dir) => readdirSync(join(root, dir), { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? walk(`${dir}/${d.name}`) : [`${dir}/${d.name}`]));
const read = (path) => readFileSync(join(root, path), 'utf8');

const theme = read('src/theme.css') + read('src/styles/tailwind-theme.css');
const tokens = new Set([...theme.matchAll(/--color-([a-z0-9-]+):/g)].map((m) => m[1]));
const files = [...walk('src').filter((f) => /\.(js|css)$/.test(f) && f !== 'src/theme.css' && !f.startsWith('src/styles/') && f !== 'src/lib/icons.js'), 'index.html'];

const UTIL = '(?:text|bg|border(?:-[trblxy])?|divide|accent|ring|from|via|to|fill|stroke|outline|decoration|placeholder|caret|shadow)';
const PALETTE = new RegExp(`(?<![\\w-])${UTIL}-(?:white|black|transparent-black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3}|night-\\d{3}|neon-[a-z]+)(?![\\w-])`, 'g');

const hits = (rx) => files.flatMap((f) => read(f).split('\n').flatMap((line, i) => [...line.matchAll(rx)].map((m) => `${f}:${i + 1} ${m[0]}`)));

test('화면에서 팔레트 색 이름을 직접 쓰지 않음', () => {
  assert.deepEqual(hits(PALETTE), []);
});

test('쓰는 역할 색 이름과 var(--color-…) 는 모두 theme.css 에 있음', () => {
  // 역할 이름으로 보이는 클래스만 검사 (text-xs 같은 크기 클래스는 제외)
  const families = [...new Set([...tokens].map((t) => t.replace(/-\d+$/, '')))];
  const role = new RegExp(`(?<![\\w-])${UTIL}-((?:${families.join('|')})(?:-[a-z0-9]+)*)(?![\\w-])`, 'g');
  const unknown = files.flatMap((f) => [...read(f).matchAll(role)].map((m) => m[1]).filter((n) => !tokens.has(n)).map((n) => `${f} ${n}`));
  const vars = files.flatMap((f) => [...read(f).matchAll(/var\(--color-([a-z0-9-]+)\)/g)].map((m) => m[1]).filter((n) => !tokens.has(n)).map((n) => `${f} ${n}`));
  assert.deepEqual([...unknown, ...vars], []);
});

test('styles.css 에는 직접 색값이 없음 (그림자의 검정, 아이콘 마스크는 예외)', () => {
  const left = read('src/styles.css').split('\n')
    .filter((l) => !l.includes('data:image'))
    .map((l) => l.replace(/box-shadow:[^;]*rgba\(0,\s*0,\s*0,[^)]*\)[^;]*;/g, ''))
    .filter((l) => /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(/.test(l));
  assert.deepEqual(left, []);
});
