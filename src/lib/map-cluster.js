// =====================================================================
// 지출 지도 (순수 함수): 화면에서 가까운 핀 묶기 · 크기 · 색 · 짧은 금액
// =====================================================================
const TILE = 256;
export function project(lat, lng, zoom) {
  const s = TILE * 2 ** zoom;
  const sin = Math.min(0.9999, Math.max(-0.9999, Math.sin((lat * Math.PI) / 180)));
  return { x: ((lng + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
}

// pins: spendingPins 결과. 큰 금액부터 자리를 잡고, radius(px) 안의 핀은 거기에 붙음
export function clusterPins(pins, zoom, radius = 52) {
  const out = [];
  for (const p of [...pins].sort((a, b) => b.total - a.total)) {
    const q = project(p.lat, p.lng, zoom);
    const hit = out.find((c) => Math.hypot(c.x - q.x, c.y - q.y) <= radius);
    if (hit) { hit.pins.push(p); hit.total += p.total; hit.rows.push(...p.rows); }
    else out.push({ x: q.x, y: q.y, lat: p.lat, lng: p.lng, name: p.name, total: p.total, rows: [...p.rows], pins: [p] });
  }
  return out;
}

// 금액이 클수록 큰 원 (4단계)
export function sizeOf(total, max) {
  const r = max > 0 ? Math.sqrt(Math.max(0, total) / max) : 0;
  return r > 0.75 ? 60 : r > 0.5 ? 52 : r > 0.28 ? 46 : 40;
}

// 가장 많이 쓴 항목
export function topCategory(rows, valueOf) {
  const sum = new Map();
  for (const e of rows) sum.set(e.category || '기타', (sum.get(e.category || '기타') || 0) + (valueOf(e) || 0));
  return [...sum].sort((a, b) => b[1] - a[1])[0]?.[0] || '기타';
}

// 원 안에 넣을 짧은 금액
export function shortAmount(v, currency) {
  const n = Math.round(v);
  const cut = (x) => (x >= 100 ? String(Math.round(x)) : String(Math.round(x * 10) / 10));
  if (currency === 'KRW' || currency === 'JPY') return Math.abs(n) >= 10000 ? `${cut(n / 10000)}만` : n.toLocaleString('ko-KR');
  return Math.abs(n) >= 1000 ? `${cut(n / 1000)}k` : String(n);
}

// 이름표가 서로 덮지 않게 고름 (화면 좌표). items 는 중요한 것부터. 반환: 이름을 보여줄 것의 인덱스
export function pickLabels(items, { width = 104, height = 34 } = {}) {
  const taken = []; const out = new Set();
  items.forEach((p, i) => {
    if (taken.some((q) => Math.abs(p.x - q.x) < width && Math.abs(p.y - q.y) < height)) return;
    taken.push(p); out.add(i);
  });
  return out;
}
