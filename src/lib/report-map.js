// =====================================================================
// 지도 이미지 그리기 (보고서 모양). 내용은 map-report.js, 색은 theme.css 의 --color-report-*
//  전체 요약 1쪽 + 날짜별 1쪽씩. 쪽 = 블록 목록 { h, draw(ctx, y) }
//  지도 배경(bg)은 snapshotMap 결과 | null(눈금만)
// =====================================================================
import { text, box, font } from './report-canvas.js';
import { header, heading, kpis, measure, SIDE, INNER } from './report-paper.js';
import { fitView, toScreen, splitFar, mergeMarkers, markerBox } from './report-layout.js';
import { sizeOf } from './map-cluster.js';
import { stationKey } from './map-style.js';

export const MAP_W = INNER;
export const DAY_H = 400;
export const OVERVIEW_H = 440;
export const INSET_W = 156;
export const INSET_H = 128;
const ATTR = 'OpenFreeMap © OpenMapTiles · Data from OpenStreetMap';
const RADIUS = { 40: 14, 46: 17, 52: 20, 60: 24 };
// 24x24 선 모양
const ICON = {
  food: 'M6 3v5a2.5 2.5 0 0 0 5 0V3M8.5 3v18M17.5 21V3c-2.5 1.5-3.5 4-3.5 8.5h3.5',
  shopping: 'M5 8h14l-1 13H6zM9 10V6.5a3 3 0 0 1 6 0V10',
  cafe: 'M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h2a2.5 2.5 0 0 1 0 5h-2M8 3v3M12 3v3',
  transit: 'M7 4h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 11h14M8.5 20l1.5-3M15.5 20L14 17M8.5 14h.1M15.5 14h.1',
  sight: 'M3 9l9-5 9 5zM6 11v7M10 11v7M14 11v7M18 11v7M4 21h16',
  stay: 'M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6M7 12h.1',
  etc: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  home: 'M4 12l8-8 8 8M7 11v9h10v-9',
};

function glyph(ctx, key, x, y, size, stroke) {
  ctx.save(); ctx.translate(x - size / 2, y - size / 2); ctx.scale(size / 24, size / 24);
  ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = stroke; ctx.stroke(new Path2D(ICON[key] || ICON.etc));
  ctx.restore();
}
function circle(ctx, x, y, r, fill, stroke, width = 2.5, shadow = true) {
  ctx.save();
  if (shadow) { ctx.shadowColor = 'rgba(15,23,42,.38)'; ctx.shadowBlur = 9; ctx.shadowOffsetY = 3; }
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.lineWidth = width; ctx.strokeStyle = stroke; ctx.stroke();
}
const catColor = (P, key) => P[`cat-${key || 'etc'}`];

function homeMark(ctx, P, x, y, size = 26) {
  ctx.save(); ctx.shadowColor = 'rgba(15,23,42,.38)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
  box(ctx, x - size / 2, y - size / 2, size, size, 7, P.ink);
  ctx.restore();
  ctx.beginPath(); ctx.roundRect(x - size / 2, y - size / 2, size, size, 7); ctx.lineWidth = 2; ctx.strokeStyle = P.paper; ctx.stroke();
  glyph(ctx, 'home', x, y, size * 0.68, P.paper);
}

// 흰 테두리를 두른 선. dotted: 숙소 연결(가정)
function line(ctx, P, pts, { dotted = false, width = 3.2 } = {}) {
  if (pts.length < 2) return;
  for (const [w, c] of [[width + 3.8, P.paper], [width, P.accent]]) {
    ctx.beginPath(); ctx.setLineDash(dotted && c === P.accent ? [2, 7] : []);
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = c; ctx.stroke();
  }
  ctx.setLineDash([]);
}
function arrows(ctx, P, pts) {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]; const b = pts[i];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 52) continue;
    ctx.save(); ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2); ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    ctx.beginPath(); ctx.moveTo(-5, -6); ctx.lineTo(7, 0); ctx.lineTo(-5, 6); ctx.closePath();
    ctx.lineWidth = 2; ctx.strokeStyle = P.paper; ctx.stroke(); ctx.fillStyle = P.accent; ctx.fill(); ctx.restore();
  }
}

const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const around = (x, y, r) => ({ x: x - r, y: y - r, w: r * 2, h: r * 2 });

// 이름표: 저장한 장소(테두리 상자) 먼저, 그다음 역 이름(회색 글자). 표시 · 다른 이름표와 안 겹치는 자리에만
function drawLabels(ctx, P, plan, taken, { landmarks, stations }) {
  const inMap = (s) => s.x > 6 && s.x < MAP_W - 6 && s.y > 6 && s.y < plan.h - 18;
  const place = (s, w, h) => {
    const spot = [[s.x - w / 2, s.y - h - 8], [s.x - w / 2, s.y + 8], [s.x + 9, s.y - h / 2], [s.x - w - 9, s.y - h / 2]]
      .map(([x, y]) => ({ x, y, w, h }))
      .find((b) => b.x > 3 && b.x + b.w < MAP_W - 3 && b.y > 3 && b.y + b.h < plan.h - 17 && !taken.some((t) => hit(b, t)));
    if (spot) taken.push(spot, around(s.x, s.y, 4));
    return spot;
  };
  const used = [];
  let n = 0;
  for (const l of landmarks) {
    const s = { ...l, ...toScreen(l, plan.view, MAP_W, plan.h) };
    if (n >= 6 || !inMap(s) || taken.some((t) => hit(around(s.x, s.y, 4), t))) continue;
    const w = Math.min(120, measure(ctx, l.name, 11, 700)) + 12;
    const b = place(s, w, 18);
    if (!b) continue;
    n++; used.push(stationKey(l.name));
    circle(ctx, s.x, s.y, 3.5, l.anchor ? '#ea580c' : P.ink, P.paper, 1.5, false);
    box(ctx, b.x, b.y, b.w, b.h, 5, P.paper);
    ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 5); ctx.lineWidth = 1; ctx.strokeStyle = P.ink; ctx.stroke();
    text(ctx, l.name, b.x + b.w / 2, b.y + 9.5, { size: 11, weight: 700, color: P.ink, align: 'center', max: 120 });
  }
  const mid = { x: MAP_W / 2, y: plan.h / 2 };
  const near = stations.map((l) => ({ ...l, ...toScreen(l, plan.view, MAP_W, plan.h) }))
    .filter((s) => inMap(s) && !used.some((k) => k === s.key || k.startsWith(s.key)))
    .sort((a, b) => Math.hypot(a.x - mid.x, a.y - mid.y) - Math.hypot(b.x - mid.x, b.y - mid.y));
  let m = 0;
  for (const s of near) {
    if (m >= 8 || taken.some((t) => hit(around(s.x, s.y, 3), t))) continue;
    const w = Math.min(96, measure(ctx, s.name, 10, 700)) + 6;
    const b = place(s, w, 14);
    if (!b) continue;
    m++;
    circle(ctx, s.x, s.y, 2.5, P.sub, P.paper, 1.2, false);
    ctx.font = font(10, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5; ctx.strokeStyle = P.paper; ctx.strokeText(s.name, b.x + b.w / 2, b.y + 7.5, 96);
    ctx.fillStyle = P.sub; ctx.fillText(s.name, b.x + b.w / 2, b.y + 7.5, 96);
  }
}

// ---------------------------------------------------------- 지도 칸 배치
// points: 화면에 보여줄 지점(위치 있음), extra: 숙소처럼 범위에 넣을 곳
export function planMap(points, extra, h) {
  const all = [...points, ...extra];
  const { core, far } = splitFar(all, MAP_W, h);
  return { h, all, core, far, view: fitView(core, MAP_W, h), wide: far.length ? fitView(all, INSET_W, INSET_H, 20) : null };
}

function frame(ctx, P, x, y, w, h, bg) {
  ctx.fillStyle = P.track; ctx.fillRect(x, y, w, h);
  if (bg) { ctx.drawImage(bg.canvas, x, y, w, h); return; }
  ctx.strokeStyle = P.line; ctx.lineWidth = 1;
  for (let gx = 40; gx < w; gx += 40) { ctx.beginPath(); ctx.moveTo(x + gx, y); ctx.lineTo(x + gx, y + h); ctx.stroke(); }
  for (let gy = 40; gy < h; gy += 40) { ctx.beginPath(); ctx.moveTo(x, y + gy); ctx.lineTo(x + w, y + gy); ctx.stroke(); }
}

// 작은 지도 자리: 표시를 가장 적게 가리는 구석
function insetSpot(plan, taken) {
  const m = 8;
  const spots = [[MAP_W - INSET_W - m, m], [m, m], [m, plan.h - INSET_H - 20], [MAP_W - INSET_W - m, plan.h - INSET_H - 20]]
    .map(([x, y]) => ({ x, y, w: INSET_W, h: INSET_H }));
  const cost = (b) => taken.filter((t) => hit(b, t)).length;
  return spots.reduce((best, s) => (cost(s) < cost(best) ? s : best), spots[0]);
}

function drawInset(ctx, P, plan, at, bg, draw) {
  ctx.save();
  ctx.shadowColor = 'rgba(15,23,42,.35)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
  box(ctx, at.x, at.y, at.w, at.h, 8, P.paper);
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(at.x, at.y, at.w, at.h, 8); ctx.clip();
  frame(ctx, P, at.x, at.y, at.w, at.h, bg);
  ctx.translate(at.x, at.y);
  const project = (p) => toScreen(p, plan.wide, INSET_W, INSET_H);
  // 본 지도가 보여주는 범위
  const c = project(plan.view);
  const k = 2 ** (plan.wide.zoom - plan.view.zoom);
  const w = Math.max(10, MAP_W * k); const h = Math.max(10, plan.h * k);
  ctx.fillStyle = 'rgba(31,79,216,.12)'; ctx.fillRect(c.x - w / 2, c.y - h / 2, w, h);
  ctx.lineWidth = 1.5; ctx.strokeStyle = P.accent; ctx.strokeRect(c.x - w / 2, c.y - h / 2, w, h);
  draw(project);
  box(ctx, 0, 0, 62, 16, [0, 0, 6, 0], P.ink);
  text(ctx, '먼 곳 포함', 31, 8.5, { size: 9, weight: 700, color: P.onInk, align: 'center' });
  ctx.restore();
  ctx.beginPath(); ctx.roundRect(at.x, at.y, at.w, at.h, 8); ctx.lineWidth = 1.5; ctx.strokeStyle = P.ink; ctx.stroke();
}

function mapShell(P, plan, bgs, paint) {
  return { h: plan.h + 8, draw(ctx, y) {
    ctx.save();
    ctx.beginPath(); ctx.roundRect(SIDE, y, MAP_W, plan.h, 10); ctx.clip();
    ctx.translate(SIDE, y);
    frame(ctx, P, 0, 0, MAP_W, plan.h, bgs.main);
    paint(ctx);
    if (bgs.main) {
      ctx.font = font(8);
      const w = ctx.measureText(ATTR).width + 8;
      box(ctx, MAP_W - w - 3, plan.h - 15, w, 12, 3, 'rgba(255,255,255,.85)');
      text(ctx, ATTR, MAP_W - 7, plan.h - 9, { size: 8, color: '#334155', align: 'right' });
    }
    ctx.restore();
    ctx.beginPath(); ctx.roundRect(SIDE + 0.5, y + 0.5, MAP_W - 1, plan.h - 1, 10); ctx.lineWidth = 1; ctx.strokeStyle = P.line; ctx.stroke();
  } };
}

// ---------------------------------------------------------- 날짜별 지도
function numberMarker(ctx, P, m, rows) {
  const items = m.pins.map((p) => rows.get(p.no));
  const spent = items.filter((r) => r.kind === 'expense');
  if (items.length === 1) {
    const r = items[0];
    circle(ctx, m.x, m.y, 13, spent.length ? catColor(P, r.catKey) : P.paper, spent.length ? P.paper : P.ink, 2.8);
    text(ctx, r.no, m.x, m.y + 0.5, { size: 13, weight: 900, color: spent.length ? P.onInk : P.ink, align: 'center' });
    return;
  }
  const { w, h } = markerBox(m.pins);
  ctx.save(); ctx.shadowColor = 'rgba(15,23,42,.38)'; ctx.shadowBlur = 9; ctx.shadowOffsetY = 3;
  box(ctx, m.x - w / 2 + 3, m.y - h / 2 + 6, w - 6, h - 12, (h - 12) / 2, spent.length ? P.ink : P.paper);
  ctx.restore();
  ctx.beginPath(); ctx.roundRect(m.x - w / 2 + 3, m.y - h / 2 + 6, w - 6, h - 12, (h - 12) / 2);
  ctx.lineWidth = 2.5; ctx.strokeStyle = spent.length ? P.paper : P.ink; ctx.stroke();
  const nos = m.pins.map((p) => p.no).sort((a, b) => a - b);
  const lines = []; for (let i = 0; i < nos.length; i += 3) lines.push(nos.slice(i, i + 3).join('·'));
  lines.forEach((l, i) => text(ctx, l, m.x, m.y - ((lines.length - 1) * 13) / 2 + i * 13 + 0.5, { size: 12, weight: 900, color: spent.length ? P.onInk : P.ink, align: 'center' }));
}

function dayMap(P, day, plan, bgs, labels) {
  const rows = new Map(day.rows.filter((r) => r.no).map((r) => [r.no, r]));
  const stays = [day.start, day.end].filter((s, i, all) => s && all.findIndex((q) => q?.placeId === s.placeId) === i);
  return mapShell(P, plan, bgs, (ctx) => {
    const project = (p) => toScreen(p, plan.view, MAP_W, plan.h);
    const route = [...rows.values()].filter((r) => r.timed);
    const links = (to) => {
      const pts = route.map(to);
      if (pts.length) {
        if (day.start) line(ctx, P, [to(day.start), pts[0]], { dotted: true });
        if (day.end) line(ctx, P, [pts.at(-1), to(day.end)], { dotted: true });
      }
      line(ctx, P, pts);
      return pts;
    };
    arrows(ctx, P, links(project));
    const items = [...rows.values()].filter((r) => !plan.far.some((f) => f.no === r.no)).map((r) => ({ pin: { no: r.no, total: 0 }, ...project(r) }));
    const markers = mergeMarkers(items, 24, { width: MAP_W, height: plan.h });
    const homes = stays.filter((s) => !plan.far.some((f) => f.placeId === s.placeId)).map(project);
    const taken = [...markers.map((m) => { const s = markerBox(m.pins); return { x: m.x - s.w / 2 + 3, y: m.y - s.h / 2 + 4, w: s.w - 6, h: s.h - 8 }; }), ...homes.map((p) => around(p.x, p.y, 15))];
    const inset = plan.wide ? insetSpot(plan, taken) : null;
    if (inset) taken.push(inset);
    drawLabels(ctx, P, plan, taken, labels);
    homes.forEach((p) => homeMark(ctx, P, p.x, p.y));
    markers.forEach((m) => numberMarker(ctx, P, m, rows));
    if (inset) {
      drawInset(ctx, P, plan, inset, bgs.wide, (to) => {
        const pts = route.map(to);
        line(ctx, P, pts, { width: 1.8 });
        for (const p of plan.far) {
          const s = to(p);
          if (!p.no) { homeMark(ctx, P, s.x, s.y, 16); continue; }
          const r = rows.get(p.no);
          circle(ctx, s.x, s.y, 9, r.kind === 'expense' ? catColor(P, r.catKey) : P.paper, r.kind === 'expense' ? P.paper : P.ink, 1.8, false);
          text(ctx, p.no, s.x, s.y + 0.5, { size: 10, weight: 900, color: r.kind === 'expense' ? P.onInk : P.ink, align: 'center' });
        }
      });
    }
  });
}

// ---------------------------------------------------------- 전체 요약 지도
function rankedMarker(ctx, P, s) {
  ctx.beginPath(); ctx.arc(s.x, s.y, s.r + 8, 0, Math.PI * 2); ctx.fillStyle = `${catColor(P, s.catKey)}2e`; ctx.fill();
  circle(ctx, s.x, s.y, s.r, catColor(P, s.catKey), P.paper);
  glyph(ctx, s.catKey, s.x, s.y, s.r * 1.2, P.onInk);
  const bx = s.x + s.r * 0.78; const by = s.y - s.r * 0.78;
  circle(ctx, bx, by, 9, P.paper, P.ink, 1.5, false);
  text(ctx, s.rank, bx, by + 0.5, { size: 11, weight: 900, color: P.ink, align: 'center' });
}

// 겹치는 상위 지점은 하나로: 곳 수 + 순위
export function groupRanked(items) {
  const out = [];
  for (const it of items) {
    const near = out.find((g) => Math.hypot(g.x - it.x, g.y - it.y) < g.r + it.r - 6);
    if (near) { near.items.push(it); near.r = Math.max(near.r, it.r); }
    else out.push({ x: it.x, y: it.y, r: it.r, items: [it] });
  }
  return out;
}

function overviewMap(P, overview, plan, bgs, labels) {
  const max = Math.max(0, ...overview.spots.map((s) => s.amount));
  return mapShell(P, plan, bgs, (ctx) => {
    const near = overview.spots.filter((s) => !plan.far.includes(s)).map((s) => ({ ...s, ...toScreen(s, plan.view, MAP_W, plan.h) }));
    const groups = groupRanked(near.filter((s) => s.rank).sort((a, b) => a.rank - b.rank).map((s) => ({ ...s, r: RADIUS[sizeOf(s.amount, max)] })));
    const small = near.filter((s) => !s.rank);
    const taken = [...groups.map((g) => around(g.x, g.y, g.r + 7)), ...small.map((s) => around(s.x, s.y, 6))];
    const inset = plan.wide ? insetSpot(plan, taken) : null;
    if (inset) taken.push(inset);
    drawLabels(ctx, P, plan, taken, labels);
    for (const s of small) circle(ctx, s.x, s.y, s.catKey ? 6 : 5, s.catKey ? catColor(P, s.catKey) : P.paper, s.catKey ? P.paper : P.ink, 1.8, false);
    for (const g of [...groups].reverse()) {
      if (g.items.length === 1) { rankedMarker(ctx, P, { ...g.items[0], x: g.x, y: g.y }); continue; }
      circle(ctx, g.x, g.y, g.r + 3, P.ink, P.paper);
      text(ctx, `${g.items.length}곳`, g.x, g.y + 0.5, { size: 12, weight: 900, color: P.onInk, align: 'center' });
      const ranks = `${g.items.map((i) => i.rank).join('·')}위`;
      const w = measure(ctx, ranks, 10, 900) + 10;
      const by = g.y - g.r - 12;
      box(ctx, g.x - w / 2, by, w, 15, 7.5, P.paper);
      ctx.beginPath(); ctx.roundRect(g.x - w / 2, by, w, 15, 7.5); ctx.lineWidth = 1.2; ctx.strokeStyle = P.ink; ctx.stroke();
      text(ctx, ranks, g.x, by + 8, { size: 10, weight: 900, color: P.ink, align: 'center' });
    }
    if (inset) {
      drawInset(ctx, P, plan, inset, bgs.wide, (to) => {
        for (const spot of plan.far) {
          const s = to(spot);
          circle(ctx, s.x, s.y, spot.rank ? 9 : 5, spot.catKey ? catColor(P, spot.catKey) : P.paper, spot.catKey ? P.paper : P.ink, 1.8, false);
          if (spot.rank) text(ctx, spot.rank, s.x, s.y + 0.5, { size: 10, weight: 900, color: P.onInk, align: 'center' });
        }
      });
    }
  });
}

// ---------------------------------------------------------- 목록 · 범례
// 범례: 폭에 맞춰 여러 줄
function legend(P, items) {
  const ctx = document.createElement('canvas').getContext('2d');
  let x = 0; let rows = 1;
  const placed = items.map((it) => {
    const w = 18 + measure(ctx, it.label, 11, 500);
    if (x && x + w > INNER) { x = 0; rows++; }
    const at = { ...it, x, row: rows - 1 };
    x += w + 14;
    return at;
  });
  return { h: rows * 20 + 14, draw(c, y) {
    for (const it of placed) {
      const cx = SIDE + it.x; const mid = y + 8 + it.row * 20;
      it.mark(c, cx + 6, mid);
      text(c, it.label, cx + 18, mid + 0.5, { size: 11, color: P.sub });
    }
  } };
}
const dot = (fill, stroke) => (c, x, y) => circle(c, x, y, 5.5, fill, stroke || fill, 1.8, false);
const stroke = (P, dotted) => (c, x, y) => {
  c.beginPath(); c.setLineDash(dotted ? [2, 4] : []); c.moveTo(x - 6, y); c.lineTo(x + 7, y); c.lineWidth = 3; c.lineCap = 'round'; c.strokeStyle = P.accent; c.stroke(); c.setLineDash([]);
};

const rule = (ctx, P, y) => { ctx.fillStyle = P.line; ctx.fillRect(SIDE, y, INNER, 1); };

function timeline(P, day) {
  const rows = [
    ...(day.start ? [{ home: true, time: '출발', name: day.start.name }] : []),
    ...day.rows,
    ...(day.end ? [{ home: true, time: '도착', name: day.end.name }] : []),
  ];
  return { h: rows.length * 34, draw(ctx, y) {
    rows.forEach((r, i) => {
      const top = y - 14 + i * 34; const mid = top + 17;
      if (r.home) {
        homeMark(ctx, P, SIDE + 11, mid, 22);
      } else if (r.no) {
        const spent = r.kind === 'expense';
        circle(ctx, SIDE + 11, mid, spent ? 11 : 10, spent ? catColor(P, r.catKey) : P.paper, spent ? catColor(P, r.catKey) : P.ink, 2, false);
        text(ctx, r.no, SIDE + 11, mid + 0.5, { size: 11, weight: 900, color: spent ? P.onInk : P.ink, align: 'center' });
      } else text(ctx, '·', SIDE + 11, mid, { size: 16, weight: 900, color: P.sub, align: 'center' });
      text(ctx, r.time, SIDE + 32, mid, { size: 12, color: P.sub });
      const aw = r.amount ? text(ctx, r.amount, SIDE + INNER, mid, { size: 12, weight: 700, color: P.ink, align: 'right' }) : 0;
      const typeX = SIDE + INNER - Math.max(80, aw + 10) - 84;
      text(ctx, r.name, SIDE + 76, r.note ? mid - 6 : mid, { size: 12, weight: 700, color: P.ink, max: typeX - SIDE - 82 });
      if (r.note) text(ctx, r.note, SIDE + 76, mid + 8, { size: 9, color: P.sub });
      if (r.home) text(ctx, '숙소 (가정)', typeX, mid, { size: 11, color: P.sub, max: 76 });
      else {
        if (r.catKey) glyph(ctx, r.catKey, typeX + 6, mid, 13, catColor(P, r.catKey));
        text(ctx, r.type, typeX + (r.catKey ? 17 : 0), mid + 0.5, { size: 11, color: P.sub, max: 64 });
      }
      rule(ctx, P, top + 33);
    });
  } };
}

const dayBars = (P, days) => ({ h: days.length * 31, draw(ctx, y) {
  days.forEach((d, i) => {
    const top = y - 12 + i * 31; const mid = top + 15;
    text(ctx, d.label, SIDE, mid, { size: 11, weight: 900, color: P.accent, max: 46 });
    text(ctx, d.date, SIDE + 52, mid, { size: 12, color: P.ink });
    const vw = Math.max(76, measure(ctx, d.value, 12, 700));
    const track = INNER - 130 - vw - 10;
    box(ctx, SIDE + 122, mid - 4, track, 8, 4, P.track);
    if (d.ratio > 0) box(ctx, SIDE + 122, mid - 4, Math.max(5, track * d.ratio), 8, 4, P.accent);
    text(ctx, d.value, SIDE + INNER, mid, { size: 12, weight: 700, color: P.ink, align: 'right' });
    rule(ctx, P, top + 30);
  });
} });

const topSpots = (P, rows) => ({ h: rows.length * 40, draw(ctx, y) {
  rows.forEach((r, i) => {
    const top = y - 12 + i * 40; const mid = top + 20;
    circle(ctx, SIDE + 13, mid + 1, 13, catColor(P, r.catKey), catColor(P, r.catKey), 1, false);
    glyph(ctx, r.catKey, SIDE + 13, mid + 1, 16, P.onInk);
    circle(ctx, SIDE + 25, mid - 9, 8, P.paper, P.ink, 1.4, false);
    text(ctx, r.rank, SIDE + 25, mid - 8.5, { size: 10, weight: 900, color: P.ink, align: 'center' });
    const aw = r.amount ? text(ctx, r.amount, SIDE + INNER, mid, { size: 12, weight: 700, color: P.ink, align: 'right' }) : 0;
    const typeX = SIDE + INNER - Math.max(90, aw + 12) - 76;
    text(ctx, r.name, SIDE + 44, mid, { size: 12, weight: 700, color: P.ink, max: typeX - SIDE - 52 });
    text(ctx, r.type, typeX, mid, { size: 11, color: P.sub, max: 70 });
    rule(ctx, P, top + 39);
  });
} });

const para = (P, str, { tint = false } = {}) => ({ h: tint ? 44 : 22, draw(ctx, y) {
  if (tint) box(ctx, SIDE, y, INNER, 34, 8, P.tint);
  text(ctx, str, SIDE + (tint ? 12 : 0), y + (tint ? 17 : 10), { size: tint ? 12 : 11, color: tint ? P.ink : P.sub, max: INNER - (tint ? 24 : 0) });
} });
const space = (h) => ({ h, draw() {} });
const CAT_NAME = { food: '음식', transit: '교통', shopping: '쇼핑', cafe: '카페', sight: '관광', stay: '숙박', etc: '기타' };
const usedCats = (list) => Object.keys(CAT_NAME).filter((k) => list.some((x) => x.catKey === k));

// ---------------------------------------------------------- 쪽
export function overviewPage(P, overview, plan, bgs, labels) {
  const cats = usedCats(overview.top);
  return [
    header({ header: overview.header }, P),
    ...(plan ? [
      para(P, '원이 클수록 많이 쓴 곳이에요. 모양은 카테고리, 번호는 금액 순위예요.', { tint: true }),
      overviewMap(P, overview, plan, bgs, labels),
      legend(P, [
        ...cats.map((k) => ({ label: CAT_NAME[k], mark: (c, x, y) => { circle(c, x, y, 8, catColor(P, k), catColor(P, k), 1, false); glyph(c, k, x, y, 11, P.onInk); } })),
        ...(overview.spots.some((s) => !s.rank && s.catKey) ? [{ label: '작은 점은 그 밖의 지출', mark: dot(P.sub) }] : []),
        ...(overview.spots.some((s) => !s.catKey) ? [{ label: '다녀온 곳', mark: dot(P.paper, P.ink) }] : []),
      ]),
    ] : []),
    heading({ no: '01', title: '날짜별 흐름' }, P), dayBars(P, overview.days), space(18),
    ...(overview.top.length ? [heading({ no: '02', title: '많이 쓴 곳' }, P), topSpots(P, overview.top)] : []),
    space(24),
  ];
}

export function dayPage(P, day, plan, bgs, labels) {
  const cats = usedCats(day.rows.filter((r) => r.no));
  const notes = [
    day.rows.some((r) => !r.timed) && '시간이 없는 기록은 목록 끝에 두고 선으로 잇지 않았어요.',
    day.rows.some((r) => !r.no) && '위치가 없는 기록은 목록에만 있어요.',
  ].filter(Boolean);
  return [
    header({ header: day.header }, P),
    kpis({ kpis: day.kpis }, P),
    ...(plan ? [
      dayMap(P, day, plan, bgs, labels),
      legend(P, [
        ...cats.map((k) => ({ label: CAT_NAME[k], mark: dot(catColor(P, k)) })),
        ...(day.rows.some((r) => r.kind === 'visit') ? [{ label: '다녀옴', mark: dot(P.paper, P.ink) }] : []),
        ...(day.rows.filter((r) => r.timed && r.no).length > 1 ? [{ label: '시간순 연결', mark: stroke(P, false) }] : []),
        ...((day.start || day.end) && day.rows.some((r) => r.timed && r.no) ? [{ label: '숙소 연결(가정)', mark: stroke(P, true) }] : []),
      ]),
    ] : [para(P, '이 날은 위치가 있는 기록이 없어요.', { tint: true })]),
    heading({ no: '01', title: '시간순 기록' }, P), timeline(P, day), space(8),
    ...notes.map((n) => para(P, n)),
    space(18),
  ];
}
