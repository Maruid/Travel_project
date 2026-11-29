// 임시 페이지: 앱 지도 테마와 지명 표기를 실제 지도에서 비교 (결정 후 map-test.html 과 함께 삭제)
import 'maplibre-gl/dist/maplibre-gl.css';
import { setWorkerUrl, Map as GlMap, Marker, AttributionControl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setWorkerUrl(workerUrl);

const STYLES = 'https://tiles.openfreemap.org/styles/';
const VIEWS = {
  wide: { center: [135.508, 34.674], zoom: 11.6 },
  namba: { center: [135.5028, 34.6666], zoom: 14.3 },
  close: { center: [135.5022, 34.6677], zoom: 16.2 },
};
// 예시 핀 (앱의 장소 핀 모양과 비슷하게)
const PINS = [
  [[135.5013, 34.6687], '#f43f5e', '식'], [[135.5063, 34.6654], '#f43f5e', '식'], [[135.5029, 34.6697], '#c084fc', '쇼'],
  [[135.5035, 34.6640], '#fbbf24', '카'], [[135.5024, 34.6679], '#38bdf8', '관'], [[135.4996, 34.6686], '#34d399', '기'],
  [[135.4959, 34.7025], '#c084fc', '쇼'], [[135.5262, 34.6873], '#38bdf8', '관'], [[135.5046, 34.6620], '#fb923c', '숙', true],
];

// 밝기 × 정보 → 지도 모양. '어둡고 자세한' 모양은 없어서 자세한 지도의 색을 바꿔 만듦
const THEMES = {
  'dark-simple': { base: 'dark', note: '지금 앱에서 쓰는 지도예요.' },
  'light-simple': { base: 'positron', note: 'Positron 지도예요.' },
  'light-detail': { base: 'liberty', note: 'Liberty 지도예요.' },
  'dark-detail': { base: 'liberty', darken: true, note: 'Liberty 지도의 색을 어둡게 바꾼 거예요.' },
};

const canvas = document.createElement('canvas').getContext('2d');
// CSS 색 → [r, g, b, a]. 색이 아니면 null
function rgba(text) {
  if (!/^(#|rgb|hsl)|^(white|black)$/i.test(text)) return null;
  canvas.fillStyle = '#010203';
  canvas.fillStyle = text;
  const s = canvas.fillStyle;
  if (s === '#010203') return null;
  if (s[0] === '#') return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)).concat(1);
  const n = s.match(/[\d.]+/g).map(Number);
  return [n[0], n[1], n[2], n[3] ?? 1];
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
function darkColor(value, role) {
  if (typeof value === 'string') {
    const c = rgba(value);
    if (!c) return value;
    const [h, s, l] = toHsl(c);
    const keep = role === 'text' ? 0.7 : 0.4;
    return `hsla(${Math.round(h)}, ${Math.round(Math.min(s, 1) * keep * 100)}%, ${Math.round(DARKEN[role](l) * 100)}%, ${c[3]})`;
  }
  if (Array.isArray(value)) return value.map((v) => darkColor(v, role));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, darkColor(v, role)]));
  return value;
}
function darkStyle(style) {
  const layers = style.layers.filter((l) => l.type !== 'raster').map((layer) => {
    const paint = { ...layer.paint };
    for (const key of Object.keys(paint)) {
      if (!key.endsWith('-color')) continue;
      const role = key.includes('halo') ? 'halo' : key.startsWith('text') || key.startsWith('icon') ? 'text'
        : layer.type === 'line' ? (layer.id.includes('casing') ? 'casing' : 'road') : 'area';
      paint[key] = darkColor(paint[key], role);
    }
    return { ...layer, paint };
  });
  return { ...style, layers };
}

// 지명: 한글 이름(name:ko)이 있는 곳만 바꾸고, 없으면 원래 표기 그대로
const PLAIN = ['case', ['has', 'name:nonlatin'],
  ['concat', ['get', 'name:latin'], ' ', ['get', 'name:nonlatin']],
  ['coalesce', ['get', 'name_en'], ['get', 'name']]];
function labelled(style, mode) {
  if (mode === 'orig') return style;
  const layers = style.layers.map((layer) => {
    const original = layer.layout?.['text-field'];
    if (layer.type !== 'symbol' || !JSON.stringify(original ?? '').includes('name')) return layer;
    const keep = Array.isArray(original) && !JSON.stringify(original).includes('["zoom"]') ? original : PLAIN;
    const ko = ['get', 'name:ko'];
    const gap = String(layer.layout['symbol-placement'] || '').startsWith('line') ? ' ' : '\n';
    const named = mode === 'ko' ? ko
      : ['case', ['any', ['!', ['has', 'name']], ['==', ko, ['get', 'name']]], ko, ['concat', ko, gap, ['get', 'name']]];
    return { ...layer, layout: { ...layer.layout, 'text-field': ['case', ['has', 'name:ko'], named, keep] } };
  });
  return { ...style, layers };
}

const state = { tone: 'dark', level: 'simple', label: 'orig', view: 'namba' };
const status = document.getElementById('status');
const cache = new Map();
let map = null; let turn = 0;

async function baseStyle(name) {
  if (!cache.has(name)) {
    const res = await fetch(STYLES + name);
    if (!res.ok) throw new Error(String(res.status));
    cache.set(name, await res.json());
  }
  return cache.get(name);
}

async function show() {
  const mine = ++turn;
  const theme = THEMES[`${state.tone}-${state.level}`];
  document.getElementById('now').textContent = `${theme.note} 핀은 예시 위치이고, 내 여행 데이터는 읽지 않아요.`;
  status.textContent = '지도를 불러오는 중…';
  try {
    const raw = await baseStyle(theme.base);
    if (mine !== turn) return;   // 받는 사이에 다른 버튼을 누름
    const style = labelled(theme.darken ? darkStyle(raw) : structuredClone(raw), state.label);
    if (map) { map.setStyle(style, { diff: false }); return; }
    map = new GlMap({ container: 'map', style, ...VIEWS[state.view], attributionControl: false, dragRotate: false, pitchWithRotate: false });
    map.touchZoomRotate.disableRotation();
    map.addControl(new AttributionControl({ compact: true }), 'top-right');
    map.on('idle', () => { status.textContent = ''; });
    for (const [at, color, text, hotel] of PINS) {
      const el = document.createElement('div');
      el.className = hotel ? 'pin hotel' : 'pin';
      el.style.background = color;
      el.textContent = text;
      new Marker({ element: el }).setLngLat(at).addTo(map);
    }
  } catch {
    status.textContent = '지도를 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.';
  }
}

function press() {
  document.querySelectorAll('.seg button').forEach((b) =>
    b.setAttribute('aria-pressed', String(state[b.parentElement.dataset.key] === b.value)));
}
document.addEventListener('click', (e) => {
  const button = e.target.closest('.seg button');
  if (!button) return;
  const key = button.parentElement.dataset.key;
  if (key === 'view') map?.jumpTo(VIEWS[button.value]);   // 같은 버튼을 다시 눌러도 그 위치로
  if (state[key] === button.value) return;
  state[key] = button.value;
  press();
  if (key !== 'view') show();
});

press();
show();
