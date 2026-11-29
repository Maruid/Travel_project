// =====================================================================
// 지도 이미지 배치 (순수 함수): 범위 맞추기 · 원 묶기 · 먼 곳 나누기
//  좌표는 MapLibre 기준 (확대 0 = 512px). 화면 좌표는 지도 칸 왼쪽 위가 (0, 0)
//  규칙: 먼 곳은 본 지도에서 빼고 작은 지도(전체 범위)에 보여줌. 번호는 어느 한쪽에 반드시 나옴
// =====================================================================
const TILE = 512;
export const MAX_ZOOM = 17;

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

const FAR_GAIN = 1.6;      // 빼면 이만큼 더 확대되는 곳이 "먼 곳"
const FAR_MAX = 4;
const FAR_MIN_KM = 1.5;    // 걸어 다닐 만한 거리는 확대가 커져도 본 지도에 둠
const KM_PER_DEG = 111.2;

// 몇 곳만 멀리 떨어져 있으면(공항 등) 본 지도는 몰린 곳에 맞춤 → { core, far }
export function splitFar(points, width, height, pad = 48) {
  let core = [...points]; const far = [];
  const mid = (k) => { const v = points.map((p) => p[k]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
  const center = { lat: mid('lat'), lng: mid('lng') };
  const dist = (p) => Math.hypot(p.lat - center.lat, (p.lng - center.lng) * Math.cos((center.lat * Math.PI) / 180));
  // 남는 곳들에서 뺄 곳까지가 충분히 멀어야 함 (남는 곳들이 퍼진 크기 이상)
  const gapKm = (a, b) => KM_PER_DEG * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((center.lat * Math.PI) / 180));
  const apart = (out, rest) => {
    const span = Math.max(0, ...rest.flatMap((a) => rest.map((b) => gapKm(a, b))));
    return out.every((p) => rest.every((q) => gapKm(p, q) >= Math.max(FAR_MIN_KM, span)));
  };
  while (core.length > 2) {
    const zoom = fitView(core, width, height, pad).zoom;
    const order = [...core].sort((a, b) => dist(b) - dist(a));
    const room = Math.min(FAR_MAX - far.length, core.length - 2);
    let take = 0;
    for (let k = 1; k <= room; k++) {
      const rest = order.slice(k);
      if (fitView(rest, width, height, pad).zoom >= zoom + FAR_GAIN && apart(order.slice(0, k), rest)) { take = k; break; }
    }
    if (!take) break;
    far.push(...order.slice(0, take));
    core = core.filter((p) => !far.includes(p));
  }
  return { core, far };
}
