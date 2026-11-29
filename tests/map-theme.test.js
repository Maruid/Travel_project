import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { MAP_OPTIONS, normalizeSettings, settingsSummary, styleUrlFor, fallbackUrl, parseColor, darkColor, darkStyle, labelText, themeStyle, densestSpot, resolveTone } from '../src/lib/map-theme.js';

// OpenFreeMap dark · liberty 의 이름 표기
const NAME = ['case', ['has', 'name:nonlatin'], ['concat', ['get', 'name:latin'], '\n', ['get', 'name:nonlatin']], ['coalesce', ['get', 'name_en'], ['get', 'name']]];
const STYLE = {
  version: 8,
  glyphs: 'https://x/{fontstack}/{range}.pbf',
  sources: { s: { type: 'vector', url: 'https://x/tiles' }, r: { type: 'raster', url: 'https://x/r' } },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#f8f4f0' } },
    { id: 'shade', type: 'raster', source: 'r' },
    { id: 'road_casing', type: 'line', source: 's', 'source-layer': 'transportation', paint: { 'line-color': { stops: [[10, '#e9ac77'], [16, 'hsl(28,76%,67%)']] } } },
    { id: 'road', type: 'line', source: 's', 'source-layer': 'transportation', paint: { 'line-color': ['interpolate', ['linear'], ['zoom'], 10, '#fff', 16, 'white'], 'line-width': 3 } },
    { id: 'place', type: 'symbol', source: 's', 'source-layer': 'place', layout: { 'text-field': NAME }, paint: { 'text-color': '#333', 'text-halo-color': 'rgba(255,255,255,0.8)' } },
    { id: 'shield', type: 'symbol', source: 's', 'source-layer': 'transportation_name', layout: { 'text-field': ['to-string', ['get', 'ref']] } },
  ],
};

test('지도 설정: 처음 값은 앱 따라가기 · 단순히 · 기본, 모르는 값은 처음 값', () => {
  const base = { tone: 'auto', level: 'simple', label: 'orig' };
  assert.deepEqual(normalizeSettings(null), base);
  assert.deepEqual(normalizeSettings({ tone: 'x', level: 'detail' }), { ...base, level: 'detail' });
  assert.equal(settingsSummary(base), '앱 따라가기 · 단순히 · 지명 기본');
  assert.equal(resolveTone(base, 'light').tone, 'light');
  assert.equal(resolveTone(base, 'dark').tone, 'dark');
  assert.equal(resolveTone({ ...base, tone: 'light' }, 'dark').tone, 'light');   // 직접 고른 값은 그대로
});

test('지도 모양 주소와 대신 쓸 모양', () => {
  assert.match(styleUrlFor({ tone: 'dark', level: 'simple' }), /dark$/);
  assert.match(styleUrlFor({ tone: 'light', level: 'simple' }), /positron$/);
  for (const tone of ['dark', 'light']) {
    const url = styleUrlFor({ tone, level: 'detail' });
    assert.match(url, /liberty$/);
    assert.notEqual(fallbackUrl(url), url);
  }
});

test('색 읽기와 어둡게 바꾸기', () => {
  assert.deepEqual(parseColor('#fff'), [255, 255, 255, 1]);
  assert.deepEqual(parseColor('rgba(10, 20, 30, 0.5)'), [10, 20, 30, 0.5]);
  assert.deepEqual(parseColor('hsl(0, 100%, 50%)').map(Math.round), [255, 0, 0, 1]);
  assert.equal(parseColor('motorway'), null);
  assert.equal(darkColor('motorway', 'road'), 'motorway');
  const light = (c) => Number(c.match(/hsla\(\d+, \d+%, (\d+)%/)[1]);
  assert.ok(light(darkColor('#ffffff', 'road')) > light(darkColor('#f8f4f0', 'area')));   // 길이 땅보다 밝음
  assert.ok(light(darkColor('#333333', 'text')) > 60);
  const dark = darkStyle(STYLE);
  assert.ok(!dark.layers.some((l) => l.type === 'raster'));
  assert.ok(!/#fff|white|rgba\(|#e9ac77/.test(JSON.stringify(dark.layers.map((l) => l.paint))));
  assert.equal(STYLE.layers[0].paint['background-color'], '#f8f4f0');   // 원본은 그대로
});

test('지명 표기: 한글 이름이 있는 곳만, 이름이 아닌 글자는 그대로', () => {
  assert.equal(labelText(NAME, 'orig'), null);
  assert.deepEqual(labelText(NAME, 'ko'), ['case', ['has', 'name:ko'], ['get', 'name:ko'], NAME]);
  assert.ok(JSON.stringify(labelText(NAME, 'both')).includes('"\\n"'));
  assert.ok(!JSON.stringify(labelText(NAME, 'both', true)[2]).includes('"\\n"'));
  assert.equal(labelText(['to-string', ['get', 'ref']], 'ko'), null);
  assert.equal(labelText(undefined, 'both'), null);
  for (const old of ['{name_en}', { stops: [[6, '{name:latin}']] }, ['step', ['zoom'], ['get', 'name'], 10, ['get', 'name_en']]]) {
    const next = JSON.stringify(labelText(old, 'both'));
    assert.ok(!next.includes('zoom') && !next.includes('{name'));
  }
});

test('설정의 모든 조합이 올바른 지도 모양', () => {
  const combos = MAP_OPTIONS.reduce((all, { key, items }) => all.flatMap((c) => items.map(([id]) => ({ ...c, [key]: id }))), [{}]);
  assert.equal(combos.length, 18);
  for (const c of combos) assert.deepEqual(validateStyleMin(themeStyle(STYLE, resolveTone(c, 'dark'))).map((e) => e.message), [], settingsSummary(c));
});

test('미리보기 위치: 장소가 가장 많이 모인 곳', () => {
  const spot = densestSpot([
    { lat: 34.70, lng: 135.49 },
    { lat: 34.6680, lng: 135.5010 }, { lat: 34.6690, lng: 135.5020 }, { lat: 34.6670, lng: 135.5030 },
    { lat: null, lng: null },
  ]);
  assert.equal(spot.count, 3);
  assert.ok(Math.abs(spot.lat - 34.668) < 0.001);
  assert.equal(densestSpot([]), null);
});
