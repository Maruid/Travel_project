import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { APP_THEMES, normalizeChoice, resolveTheme, choiceLabel } from '../src/lib/app-theme.js';

const css = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// 선택자가 정확히 같은 블록의 --color-* 값
function block(selector) {
  const out = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() !== selector) continue;
    for (const [, k, v] of m[2].matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/g)) out[k] = v.trim();
  }
  return out;
}
const tokensOf = (t) => ({ ...block('@theme static'), ...(t.scheme === 'light' ? block(':root[data-scheme="light"]') : {}), ...block(`:root[data-theme="${t.id}"]`) });

const rgb = (hex) => {
  const h = hex.slice(1); const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  assert.match(full, /^[0-9a-f]{6}$/i, hex);
  return full.match(/../g).map((x) => parseInt(x, 16));
};
const lum = (c) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (top, alpha, under) => top.map((v, i) => v * alpha + under[i] * (1 - alpha));

test('테마 고르기: 모르는 값은 네온, 폰 설정 따르기는 밝게 · 어둡게', () => {
  assert.equal(normalizeChoice(null), 'neon');
  assert.equal(normalizeChoice('x'), 'neon');
  assert.equal(resolveTheme('system', true).id, 'light');
  assert.equal(resolveTheme('system', false).id, 'dark');
  assert.equal(resolveTheme('note', false).scheme, 'light');
  assert.equal(choiceLabel('system'), '폰 설정 따르기');
});

test('네온 말고 모든 테마는 theme.css 에 색이 있고, 색 견본이 같은 값', () => {
  for (const t of APP_THEMES.filter((x) => x.id !== 'neon')) {
    const own = block(`:root[data-theme="${t.id}"]`);
    assert.deepEqual([own.page, own.card, own.brand], t.colors, t.id);
  }
});

test('새 테마의 글자 대비 (본문 4.5:1, 흐린 글자 3:1)', () => {
  const low = [];
  for (const t of APP_THEMES.filter((x) => x.id !== 'neon')) {
    const c = tokensOf(t);
    const need = (fg, bg, min, label) => { const r = ratio(fg, bg); if (r < min) low.push(`${t.id} ${label} ${r.toFixed(2)}`); };
    for (const bg of ['page', 'bar', 'card', 'field']) {
      for (const fg of ['strong', 'title', 'body', 'soft', 'muted']) need(rgb(c[fg]), rgb(c[bg]), 4.5, `${fg}/${bg}`);
    }
    for (const bg of ['page', 'card']) need(rgb(c.faint), rgb(c[bg]), 3, `faint/${bg}`);
    need(rgb(c.brand), rgb(c.card), 4.5, 'brand/card');
    need(rgb(c.brand), mix(rgb(c.brand), 0.15, rgb(c.card)), 4.5, 'brand/brand 15%');
    need(rgb(c['on-brand']), rgb(c.brand), 4.5, 'on-brand/brand');
  }
  assert.deepEqual(low, []);
});

test('밝은 테마의 상태색 글자는 카드와 옅은 상태색 칸에서 읽힘', () => {
  const low = [];
  for (const t of APP_THEMES.filter((x) => x.scheme === 'light')) {
    const c = tokensOf(t);
    for (const fam of ['warn', 'danger', 'ok', 'info', 'ai', 'prepaid', 'task', 'own', 'thumb']) {
      for (const n of [100, 200, 300, 400]) {
        const hex = c[`${fam}-${n}`];
        if (!hex?.startsWith('#')) continue;   // 밝은 테마에서 쓰지 않는 번호
        const tint = c[`${fam}-500`] ? mix(rgb(c[`${fam}-500`]), 0.2, rgb(c.card)) : rgb(c.card);
        for (const [bg, name] of [[rgb(c.card), 'card'], [rgb(c.page), 'page'], [tint, 'tint']]) {
          const r = ratio(rgb(hex), bg);
          if (r < 4.5) low.push(`${t.id} ${fam}-${n}/${name} ${r.toFixed(2)}`);
        }
      }
    }
    for (const fam of ['warn', 'danger']) assert.ok(ratio(rgb(c['on-brand']), rgb(c[`${fam}-500`])) >= 4.5, `${t.id} ${fam}-500 채움`);
  }
  assert.deepEqual(low, []);
});

test('화면에서 쓰는 상태색 번호는 밝은 테마에도 모두 있음', () => {
  const light = block(':root[data-scheme="light"]');
  const used = new Set();
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(new URL(`${d.name}/`, dir)) : [new URL(d.name, dir)]));
  for (const f of walk(new URL('../src/', import.meta.url)).filter((u) => u.pathname.endsWith('.js'))) {
    for (const [, name] of readFileSync(f, 'utf8').matchAll(/(?<![\w-])(?:text|bg|border(?:-[trblxy])?|ring|accent)-((?:warn|danger|ok|info|ai|prepaid|task|own|thumb)-\d{3})/g)) used.add(name);
  }
  assert.deepEqual([...used].filter((n) => !light[n]).sort(), []);
});
