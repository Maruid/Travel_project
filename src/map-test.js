// 임시 페이지: 결산 지도 배경을 실제 지도에서 비교 (확인이 끝나면 map-test.html 과 함께 삭제)
import 'maplibre-gl/dist/maplibre-gl.css';
import { setWorkerUrl, Map as GlMap } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setWorkerUrl(workerUrl);

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const W = 476; const H = 390;
const NAVY = '#14213d'; const BLUE = '#1f4fd8';
const COLOR = { food: '#c2410c', shop: '#be185d', cafe: '#7c5e3c' };
// 24x24 선 모양
const ICON = {
  food: 'M6 3v5a2.5 2.5 0 0 0 5 0V3M8.5 3v18M17.5 21V3c-2.5 1.5-3.5 4-3.5 8.5h3.5',
  shop: 'M5 8h14l-1 13H6zM9 10V6.5a3 3 0 0 1 6 0V10',
  cafe: 'M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h2a2.5 2.5 0 0 1 0 5h-2M8 3v3M12 3v3',
};
const VIEWS = {
  wide: { center: [135.508, 34.674], zoom: 11.6 },
  namba: { center: [135.5028, 34.6666], zoom: 14.3 },
  close: { center: [135.5022, 34.6677], zoom: 15.6 },
};
// 전체 요약 예시: rank 가 있으면 많이 쓴 곳 (모양 + 순위), 없으면 작은 점
const ALL = [
  { at: [135.5013, 34.6687], r: 28, cat: 'food', rank: 1 },
  { at: [135.5063, 34.6654], r: 22, cat: 'food', rank: 2 },
  { at: [135.5029, 34.6697], r: 20, cat: 'shop', rank: 3 },
  { at: [135.4959, 34.7025], r: 15, cat: 'food', rank: 4 },
  { at: [135.5063, 34.6525], r: 14, cat: 'shop', rank: 5 },
  { at: [135.5011, 34.6725], cat: 'cafe' }, { at: [135.4988, 34.6651], cat: 'shop' },
  { at: [135.5133, 34.6465], cat: 'food' }, { at: [135.5262, 34.6873], cat: 'food' },
];
// 날짜별 예시: 시간순. cat 이 없으면 지출 없이 다녀온 곳
const DAY = [
  { at: [135.5035, 34.6640], cat: 'cafe' }, { at: [135.5008, 34.6652], cat: 'food' },
  { at: [135.5064, 34.6652] }, { at: [135.5029, 34.6694], cat: 'shop' },
  { at: [135.5024, 34.6679] }, { at: [135.4996, 34.6686], cat: 'food' }, { at: [135.4985, 34.6630], cat: 'shop' },
];
const HOME = [135.5046, 34.6620];
const LANDMARKS = [
  ['난바역', [135.5010, 34.6664]], ['도톤보리', [135.5018, 34.6688]], ['구로몬 시장', [135.5070, 34.6662]],
  ['신사이바시', [135.5013, 34.6751]], ['우메다', [135.4959, 34.7025]], ['오사카성', [135.5262, 34.6873]], ['덴노지', [135.5140, 34.6465]],
];

const state = { bg: 'less', mode: 'all', view: 'namba' };
const status = document.getElementById('status');
const ctx = document.getElementById('overlay').getContext('2d');
let map = null; let styles = null;

// 정보 줄이기: 건물 · 도로 이름 · 경계선 · 작은 지명은 빼고, 전철역 이름만 추가
function lessStyle(style) {
  const dropSource = new Set(['building', 'boundary', 'transportation_name', 'aeroway']);
  const dropId = new Set(['label_other', 'waterway_line_label']);
  const layers = style.layers.filter((l) => !dropSource.has(l['source-layer']) && !dropId.has(l.id));
  const source = style.layers.find((l) => l['source-layer'] === 'water')?.source;
  if (source) {
    layers.push({
      id: 'report-station', type: 'symbol', source, 'source-layer': 'poi', minzoom: 13,
      filter: ['all', ['==', ['get', 'class'], 'railway'], ['match', ['get', 'subclass'], ['station', 'subway'], true, false]],
      layout: { 'text-field': ['coalesce', ['get', 'name:ko'], ['get', 'name:latin'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
      paint: { 'text-color': '#475569', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
    });
  }
  return { ...style, layers };
}

const project = ([lng, lat]) => { const p = map.project([lng, lat]); return [p.x, p.y]; };

function circle(x, y, r, fill, stroke, width = 2.5, shadow = true) {
  ctx.save();
  if (shadow) { ctx.shadowColor = 'rgba(15,23,42,.38)'; ctx.shadowBlur = 9; ctx.shadowOffsetY = 3; }
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.lineWidth = width; ctx.strokeStyle = stroke; ctx.stroke();
}
function label(text, x, y, size, color) {
  ctx.font = `900 ${size}px -apple-system, "Noto Sans KR", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = color; ctx.fillText(String(text), x, y + 0.5);
}
function glyph(cat, x, y, size) {
  ctx.save(); ctx.translate(x - size / 2, y - size / 2); ctx.scale(size / 24, size / 24);
  ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff'; ctx.stroke(new Path2D(ICON[cat]));
  ctx.restore();
}

// 겹치는 표시는 하나로 묶어 곳 수를 보여줌
function group(items) {
  const out = [];
  for (const it of items) {
    const hit = out.find((g) => Math.hypot(g.x - it.x, g.y - it.y) < g.r + it.r - 6);
    if (hit) hit.items.push(it); else out.push({ x: it.x, y: it.y, r: it.r, items: [it] });
  }
  return out;
}

function landmarks(taken) {
  ctx.font = '700 11px -apple-system, "Noto Sans KR", sans-serif';
  for (const [name, at] of LANDMARKS) {
    const [x, y] = project(at);
    const w = ctx.measureText(name).width + 12;
    const spot = [[x - w / 2, y - 26], [x - w / 2, y + 12], [x + 18, y - 9], [x - w - 18, y - 9]].find(([bx, by]) =>
      bx > 4 && bx + w < W - 4 && by > 4 && by + 18 < H - 20
      && !taken.some((t) => bx < t.x + t.w && bx + w > t.x && by < t.y + t.h && by + 18 > t.y));
    if (!spot) continue;
    taken.push({ x: spot[0], y: spot[1], w, h: 18 });
    ctx.beginPath(); ctx.roundRect(spot[0], spot[1], w, 18, 5); ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = NAVY; ctx.stroke();
    label(name, spot[0] + w / 2, spot[1] + 9, 11, NAVY);
  }
}

function route(points, dash) {
  for (const [width, color] of [[7, '#ffffff'], [3.2, BLUE]]) {
    ctx.beginPath(); ctx.setLineDash(dash && color === BLUE ? [2, 7] : []);
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = color; ctx.stroke();
  }
  ctx.setLineDash([]);
  if (dash) return;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]; const [bx, by] = points[i];
    if (Math.hypot(bx - ax, by - ay) < 44) continue;
    ctx.save(); ctx.translate((ax + bx) / 2, (ay + by) / 2); ctx.rotate(Math.atan2(by - ay, bx - ax));
    ctx.beginPath(); ctx.moveTo(-5, -6); ctx.lineTo(7, 0); ctx.lineTo(-5, 6); ctx.closePath();
    ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.fillStyle = BLUE; ctx.fill(); ctx.restore();
  }
}

function draw() {
  if (!map) return;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (state.bg === 'faded') { ctx.fillStyle = 'rgba(255,255,255,.38)'; ctx.fillRect(0, 0, W, H); }

  const items = (state.mode === 'all' ? ALL : DAY).map((p, i) => {
    const [x, y] = project(p.at);
    return { ...p, x, y, no: i + 1, r: state.mode === 'all' ? p.r || 6 : 13 };
  });
  const big = items.filter((p) => state.mode === 'day' || p.rank);
  const groups = group(big);
  const taken = groups.map((g) => ({ x: g.x - g.r - 4, y: g.y - g.r - 8, w: g.r * 2 + 12, h: g.r * 2 + 12 }));

  if (state.mode === 'day') {
    const pts = items.map((p) => [p.x, p.y]);
    const home = project(HOME);
    route([home, pts[0]], true); route([pts.at(-1), home], true);
    route(pts, false);
    taken.push({ x: home[0] - 16, y: home[1] - 16, w: 32, h: 32 });
  }
  landmarks(taken);
  if (state.mode === 'all') items.filter((p) => !p.rank).forEach((p) => circle(p.x, p.y, 6, COLOR[p.cat], '#fff', 1.8));

  for (const g of [...groups].reverse()) {
    const p = g.items[0];
    if (g.items.length > 1) { circle(g.x, g.y, g.r + 2, NAVY, '#fff'); label(`${g.items.length}곳`, g.x, g.y, 12, '#fff'); continue; }
    if (state.mode === 'day') {
      circle(p.x, p.y, 13, p.cat ? COLOR[p.cat] : '#fff', p.cat ? '#fff' : NAVY, 2.8);
      label(p.no, p.x, p.y, 13, p.cat ? '#fff' : NAVY);
    } else {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 9, 0, Math.PI * 2); ctx.fillStyle = `${COLOR[p.cat]}2e`; ctx.fill();
      circle(p.x, p.y, p.r, COLOR[p.cat], '#fff');
      glyph(p.cat, p.x, p.y, p.r * 1.2);
      const bx = p.x + p.r * 0.78; const by = p.y - p.r * 0.78;
      circle(bx, by, 9, '#fff', NAVY, 1.5, false); label(p.rank, bx, by, 11, NAVY);
    }
  }

  if (state.mode === 'day') {
    const [x, y] = project(HOME);
    ctx.save(); ctx.shadowColor = 'rgba(15,23,42,.38)'; ctx.shadowBlur = 9; ctx.shadowOffsetY = 3;
    ctx.beginPath(); ctx.roundRect(x - 14, y - 14, 28, 28, 7); ctx.fillStyle = NAVY; ctx.fill(); ctx.restore();
    ctx.beginPath(); ctx.roundRect(x - 14, y - 14, 28, 28, 7); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(`M${x - 7} ${y} L${x} ${y - 7} L${x + 7} ${y} M${x - 5} ${y - 1} V${y + 7} H${x + 5} V${y - 1}`));
  }

  ctx.font = '8px sans-serif';
  const credit = 'OpenFreeMap © OpenMapTiles · Data from OpenStreetMap';
  const cw = ctx.measureText(credit).width + 8;
  ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(W - cw - 3, H - 15, cw, 12);
  ctx.fillStyle = '#334155'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(credit, W - 7, H - 9);
}

function press() {
  document.querySelectorAll('.seg button').forEach((b) =>
    b.setAttribute('aria-pressed', String(state[b.parentElement.dataset.key] === b.value)));
}
document.addEventListener('click', (e) => {
  const button = e.target.closest('.seg button');
  if (!button) return;
  const key = button.parentElement.dataset.key;
  const before = state[key];
  state[key] = button.value;
  press();
  if (!map || before === button.value) return;
  if (key === 'view') map.jumpTo(VIEWS[state.view]);
  if (key === 'bg' && (before === 'plain') !== (state.bg === 'plain')) map.setStyle(styles[state.bg === 'plain' ? 'plain' : 'less'], { diff: false });
  draw();
});

function fit() {
  const width = document.getElementById('frame').clientWidth;
  const scale = width / 540;
  document.getElementById('sheet').style.transform = `scale(${scale})`;
  document.getElementById('frame').style.height = `${422 * scale}px`;
}
window.addEventListener('resize', fit);

async function start() {
  press(); fit();
  try {
    const res = await fetch(STYLE_URL);
    if (!res.ok) throw new Error(String(res.status));
    const plain = await res.json();
    styles = { plain, less: lessStyle(plain) };
    map = new GlMap({ container: 'map', style: styles[state.bg === 'plain' ? 'plain' : 'less'], ...VIEWS[state.view], interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 2 });
    map.on('render', draw);
    map.on('dataloading', () => { status.textContent = '지도를 불러오는 중…'; });
    map.on('idle', () => { status.textContent = ''; draw(); });
  } catch {
    status.textContent = '지도를 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.';
  }
}
start();
