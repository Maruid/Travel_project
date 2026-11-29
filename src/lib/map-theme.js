// =====================================================================
// 앱 안 지도 설정: 밝기 · 정보량 · 지명 표기 (순수 함수, node 테스트)
//  설정은 이 기기에만 저장. 결산 지도 이미지 배경은 따로(lib/map-style.js)
// =====================================================================
import { getPrefStr, setPrefStr, PREF_MAP_THEME } from './prefs.js';
import { distanceKm } from './format.js';

export const MAP_OPTIONS = [
  { key: 'tone', label: '밝기', items: [['auto', '앱 따라가기'], ['dark', '어둡게'], ['light', '밝게']] },
  { key: 'level', label: '정보', items: [['simple', '단순히'], ['detail', '자세히']] },
  { key: 'label', label: '지명', items: [['orig', '기본'], ['both', '한글+현지'], ['ko', '한글만']] },
];

// 모르는 값은 항목의 첫 번째(처음 설정: 앱 따라가기 · 단순히 · 기본)
export function normalizeSettings(value) {
  return Object.fromEntries(MAP_OPTIONS.map(({ key, items }) =>
    [key, items.some(([id]) => id === value?.[key]) ? value[key] : items[0][0]]));
}
export function mapSettings() {
  try { return normalizeSettings(JSON.parse(getPrefStr(PREF_MAP_THEME) || 'null')); } catch { return normalizeSettings(null); }
}
// '앱 따라가기'를 지금 앱 밝기('dark' | 'light')로 바꿈. 지도 모양을 고르기 전에 거침
export const resolveTone = (settings, scheme) => (settings.tone === 'auto' ? { ...settings, tone: scheme === 'light' ? 'light' : 'dark' } : settings);

export const saveMapSettings = (value) => setPrefStr(PREF_MAP_THEME, JSON.stringify(normalizeSettings(value)));

export function settingsSummary(settings) {
  const [tone, level, label] = MAP_OPTIONS.map(({ key, items }) => items.find(([id]) => id === settings[key])[1]);
  return `${tone} · ${level} · 지명 ${label}`;
}

// ---------- 지도 모양 ----------
const STYLES = 'https://tiles.openfreemap.org/styles/';
const URLS = { dark: `${STYLES}dark`, positron: `${STYLES}positron`, liberty: `${STYLES}liberty` };
export const ALL_STYLE_URLS = Object.values(URLS);

// '어둡고 자세한' 모양은 없어서 자세한 지도(liberty)의 색을 바꿔 만듦
export function styleUrlFor({ tone, level }) {
  if (level === 'detail') return URLS.liberty;
  return tone === 'light' ? URLS.positron : URLS.dark;
}
// 모양을 못 받았을 때 대신 쓸 것
export const fallbackUrl = (url) => (url === URLS.liberty ? URLS.positron : URLS.liberty);

// ---------- 색 어둡게 바꾸기 ----------
function hslToRgb(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}
// 색 글자 → [r, g, b, a]. 색이 아니면 null
export function parseColor(text) {
  const t = String(text).trim().toLowerCase();
  if (t === 'white') return [255, 255, 255, 1];
  if (t === 'black') return [0, 0, 0, 1];
  const hex = t.match(/^#([0-9a-f]{3,8})$/)?.[1];
  if (hex) {
    if (![3, 4, 6, 8].includes(hex.length)) return null;
    const full = hex.length < 6 ? [...hex].map((c) => c + c).join('') : hex;
    const [r, g, b, a = 255] = full.match(/../g).map((x) => parseInt(x, 16));
    return [r, g, b, a / 255];
  }
  const fn = t.match(/^(rgba?|hsla?)\(([^)]*)\)$/);
  if (!fn) return null;
  const n = fn[2].split(/[\s,/]+/).filter(Boolean).map((x) => parseFloat(x));
  if (n.length < 3 || n.some(Number.isNaN)) return null;
  const alpha = n[3] ?? 1;
  if (fn[1].startsWith('rgb')) return [n[0], n[1], n[2], alpha];
  return [...hslToRgb(((n[0] % 360) + 360) % 360, n[1] / 100, n[2] / 100), alpha];
}
function toHsl([r, g, b]) {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z); const min = Math.min(x, y, z); const d = max - min;
  const l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h * 60, s, l];
}
// 쓰임새별 밝기: 땅은 가장 어둡게, 길은 땅보다 밝게, 글자는 밝게
const DARKEN = {
  area: (l) => 0.07 + (1 - l) * 0.38,
  road: (l) => 0.18 + l * 0.18,
  casing: () => 0.1,
  text: (l) => Math.max(0.62, 0.92 - l * 0.45),
  halo: () => 0.08,
};
// 색 값 · 확대 단계식 · 조건식 안의 색 글자를 바꿈
export function darkColor(value, role) {
  if (typeof value === 'string') {
    const c = parseColor(value);
    if (!c) return value;
    const [h, s, l] = toHsl(c);
    const keep = role === 'text' ? 0.7 : 0.4;
    return `hsla(${Math.round(h)}, ${Math.round(Math.min(s, 1) * keep * 100)}%, ${Math.round(DARKEN[role](l) * 100)}%, ${+c[3].toFixed(3)})`;
  }
  if (Array.isArray(value)) return value.map((v) => darkColor(v, role));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, darkColor(v, role)]));
  return value;
}
function roleOf(key, layer) {
  if (key.includes('halo')) return 'halo';
  if (key.startsWith('text') || key.startsWith('icon')) return 'text';
  if (layer.type !== 'line') return 'area';
  return layer.id.includes('casing') ? 'casing' : 'road';
}
export function darkStyle(style) {
  // 바탕 음영 그림(raster)은 밝은 색이라 뺌
  const layers = style.layers.filter((l) => l.type !== 'raster').map((layer) => {
    if (!layer.paint) return layer;
    const paint = Object.fromEntries(Object.entries(layer.paint).map(([key, v]) =>
      [key, key.endsWith('-color') ? darkColor(v, roleOf(key, layer)) : v]));
    return { ...layer, paint };
  });
  return { ...style, layers };
}

// ---------- 지명 표기 ----------
// 지도 모양의 이름 표기가 문자열("{name_en}")이거나 확대 단계식이면 감쌀 수 없어서 대신 쓰는 표기
const PLAIN_NAME = ['case', ['has', 'name:nonlatin'],
  ['concat', ['get', 'name:latin'], ' ', ['get', 'name:nonlatin']],
  ['coalesce', ['get', 'name_en'], ['get', 'name']]];

// 글자 층의 표기 → 한글 이름이 있으면 한글(mode 'ko') 또는 한글 + 현지 표기('both'), 없으면 원래대로.
//  이름이 아닌 글자(도로 번호 등)는 null. onLine: 길을 따라 쓰는 글자는 줄을 바꾸지 않음
export function labelText(original, mode, onLine = false) {
  const text = JSON.stringify(original ?? '');
  if (mode === 'orig' || !text.includes('name')) return null;
  const keep = Array.isArray(original) && !text.includes('["zoom"]') ? original : PLAIN_NAME;
  const ko = ['get', 'name:ko'];
  const named = mode === 'ko' ? ko
    : ['case', ['any', ['!', ['has', 'name']], ['==', ko, ['get', 'name']]], ko, ['concat', ko, onLine ? ' ' : '\n', ['get', 'name']]];
  return ['case', ['has', 'name:ko'], named, keep];
}
function labelled(style, mode) {
  if (mode === 'orig') return style;
  const layers = style.layers.map((layer) => {
    if (layer.type !== 'symbol') return layer;
    const onLine = String(layer.layout?.['symbol-placement'] || '').startsWith('line');
    const next = labelText(layer.layout?.['text-field'], mode, onLine);
    return next ? { ...layer, layout: { ...layer.layout, 'text-field': next } } : layer;
  });
  return { ...style, layers };
}

// 받은 지도 모양 → 설정을 적용한 모양 (받은 것은 바꾸지 않음)
export function themeStyle(style, { tone, level, label }) {
  const toned = tone === 'dark' && level === 'detail' ? darkStyle(style) : style;
  return labelled(toned, label);
}

// ---------- 미리보기 위치 ----------
// 장소가 가장 많이 모인 곳의 가운데 (radiusKm 안의 이웃이 가장 많은 장소와 그 이웃의 평균). 좌표가 없으면 null
export function densestSpot(places, radiusKm = 1) {
  const pts = places.filter((p) => p.lat != null && p.lng != null);
  let best = [];
  for (const p of pts) {
    const near = pts.filter((q) => distanceKm(p, q) <= radiusKm);
    if (near.length > best.length) best = near;
  }
  if (!best.length) return null;
  const avg = (key) => best.reduce((s, p) => s + Number(p[key]), 0) / best.length;
  return { lat: avg('lat'), lng: avg('lng'), count: best.length };
}
