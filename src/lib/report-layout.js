// =====================================================================
// 지도 이미지 배치 (순수 함수): 범위 맞추기 · 원 묶기 · 확대 지도 나누기
//  좌표는 MapLibre 기준 (확대 0 = 512px). 화면 좌표는 지도 칸 왼쪽 위가 (0, 0)
//  규칙: 모든 위치는 원 여백까지 칸 안에 들어오고, 번호는 어느 한 칸에 반드시 나옴
// =====================================================================
const TILE = 512;
export const MAX_ZOOM = 17;
export const MAX_PANELS = 6;     // 전체 + 확대 5
const LINK = 46;                 // 이 거리(px) 안이면 겹치는 지역
const GAIN = 1.2;                // 이만큼 더 확대할 수 있어야 확대 칸을 만듦
const LETTERS = 'ABCDEFGH';

export function worldPx(lat, lng, zoom) {
  const s = TILE * 2 ** zoom;
  const sin = Math.min(0.9999, Math.max(-0.9999, Math.sin((lat * Math.PI) / 180)));
  return { x: ((lng + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
}
function unproject(x, y, zoom) {
  const s = TILE * 2 ** zoom;
  const n = Math.PI * (1 - (2 * y) / s);
  return { lat: (Math.atan(Math.sinh(n)) * 180) / Math.PI, lng: (x / s) * 360 - 180 };
}

// 모든 핀이 가장자리에서 pad 이상 떨어지는 가장 큰 확대
export function fitView(pins, width, height, pad = 48) {
  const pts = pins.map((p) => worldPx(p.lat, p.lng, 0));
  const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const zx = x1 > x0 ? Math.log2((width - pad * 2) / (x1 - x0)) : MAX_ZOOM;
  const zy = y1 > y0 ? Math.log2((height - pad * 2) / (y1 - y0)) : MAX_ZOOM;
  const zoom = Math.max(0, Math.min(MAX_ZOOM, zx, zy, pins.length === 1 ? 15.5 : MAX_ZOOM));
  return { ...unproject((x0 + x1) / 2, (y0 + y1) / 2, 0), zoom };
}

export function toScreen(p, view, width, height) {
  const a = worldPx(p.lat, p.lng, view.zoom); const c = worldPx(view.lat, view.lng, view.zoom);
  return { x: a.x - c.x + width / 2, y: a.y - c.y + height / 2 };
}

// 서로 가까운 것끼리 이어진 덩어리
function components(items, link) {
  const left = new Set(items); const out = [];
  for (const first of items) {
    if (!left.delete(first)) continue;
    const group = [first];
    for (let i = 0; i < group.length; i++) {
      for (const q of left) {
        if (Math.hypot(group[i].x - q.x, group[i].y - q.y) <= link) { left.delete(q); group.push(q); }
      }
    }
    out.push(group);
  }
  return out;
}

// 원 안의 번호: 한 줄에 3개 (아주 많으면 6개)
export function numberLines(pins, perLine = pins.length > 18 ? 6 : 3) {
  const nos = pins.map((p) => p.no).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < nos.length; i += perLine) out.push(nos.slice(i, i + perLine).join('·'));
  return out;
}

// 원(여러 곳이면 알약 모양)이 차지하는 크기 (넉넉히 잡은 값)
export function markerBox(pins) {
  if (pins.length === 1) return { w: 40, h: 40 };
  const lines = numberLines(pins);
  return { w: Math.max(40, Math.max(...lines.map((l) => l.length)) * 7.4 + 16), h: Math.max(40, lines.length * 14 + 12) };
}
const SLACK = 6;   // 이만큼 겹치는 것은 번호가 안 가려짐
export const overlaps = (a, b) => {
  const p = markerBox(a.pins); const q = markerBox(b.pins);
  return Math.abs(a.x - b.x) < (p.w + q.w) / 2 - SLACK && Math.abs(a.y - b.y) < (p.h + q.h) / 2 - SLACK;
};

// 번호가 붙은 핀(금액 큰 순)을 한 칸의 원으로 묶음. 묶여서 커진 원이 다른 번호를 가리면 그것도 묶음
//  size: 주면 커진 원이 칸 밖으로 나가지 않게 안쪽으로 옮김
export function mergeMarkers(items, radius = 34, size = null) {
  const out = [];
  for (const it of [...items].sort((a, b) => a.pin.no - b.pin.no)) {
    const hit = out.find((m) => Math.hypot(m.x - it.x, m.y - it.y) <= radius);
    if (hit) { hit.pins.push(it.pin); hit.total += it.pin.total; }
    else out.push({ x: it.x, y: it.y, pins: [it.pin], total: it.pin.total });
  }
  const keepInside = (m) => {
    if (!size) return;
    const { w, h } = markerBox(m.pins);
    m.x = Math.max(w / 2 + 3, Math.min(size.width - w / 2 - 3, m.x));
    m.y = Math.max(h / 2 + 3, Math.min(size.height - h / 2 - 16, m.y));   // 아래는 지도 출처 자리
  };
  out.forEach(keepInside);
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < out.length && !changed; i++) {
      for (let j = i + 1; j < out.length; j++) {
        if (!overlaps(out[i], out[j])) continue;
        out[i].pins.push(...out[j].pins); out[i].total += out[j].total;
        out.splice(j, 1);
        keepInside(out[i]);
        changed = true;
        break;
      }
    }
  }
  return out;
}

const itemsAt = (pins, view, width, height) => pins.map((pin) => ({ pin, ...toScreen(pin, view, width, height) }));
// 더 확대하면 풀리는 겹친 지역들
const denseIn = (items, zoom, width, height) => components(items, LINK)
  .filter((g) => g.length > 1 && fitView(g.map((x) => x.pin), width, height).zoom >= zoom + GAIN)
  .sort((a, b) => b.length - a.length);

// 한 지역을 확대했더니 다시 상자만 남으면(원이 하나도 없으면) 그 칸은 건너뛰고 안쪽 지역들을 바로 씀
function splitArea(pins, width, height) {
  const view = fitView(pins, width, height);
  const inner = denseIn(itemsAt(pins, view, width, height), view.zoom, width, height);
  if (inner.length < 2 || inner.reduce((s, g) => s + g.length, 0) < pins.length) return [pins];
  return inner.flatMap((g) => splitArea(g.map((x) => x.pin), width, height));
}

// pins: spendingPins 결과(금액 큰 순) → { pins(번호 · area 붙음), panels: [{ letter, view, markers, boxes }] }
//  boxes: 아래 확대 칸으로 넘긴 지역 (점선 상자, letters: 이어지는 칸들). markers: 이 칸에서 번호를 보여주는 원
export function planPanels(input, width, height) {
  const pins = input.map((p, i) => ({ ...p, no: i + 1, area: null }));
  const panels = [];
  if (!pins.length) return { pins, panels };
  const queue = [{ letter: null, pins }];
  let used = 1;
  while (queue.length) {
    const cur = queue.shift();
    const view = fitView(cur.pins, width, height);
    const items = itemsAt(cur.pins, view, width, height);
    const boxes = []; const moved = new Set();
    for (const g of denseIn(items, view.zoom, width, height)) {
      if (used >= MAX_PANELS) break;
      let areas = splitArea(g.map((x) => x.pin), width, height);
      if (used + areas.length > MAX_PANELS) areas = [g.map((x) => x.pin)];
      const letters = areas.map((area) => {
        const letter = LETTERS[used - 1];
        used++;
        queue.push({ letter, pins: area });
        return letter;
      });
      g.forEach((x) => moved.add(x.pin));
      const xs = g.map((x) => x.x); const ys = g.map((x) => x.y);
      boxes.push({ letters, count: g.length, x: Math.min(...xs) - 18, y: Math.min(...ys) - 18,
        w: Math.max(...xs) - Math.min(...xs) + 36, h: Math.max(...ys) - Math.min(...ys) + 36 });
    }
    const markers = mergeMarkers(items.filter((x) => !moved.has(x.pin)), 34, { width, height });
    for (const m of markers) for (const p of m.pins) p.area = cur.letter;
    panels.push({ letter: cur.letter, view, boxes, markers, count: cur.pins.length });
  }
  return { pins, panels };
}
