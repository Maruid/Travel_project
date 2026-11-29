// =====================================================================
// 결산 · 지도 이미지 그리기 (Canvas). 논리 폭 540px 를 2배로 → 1080px PNG
//  블록을 { h, draw(ctx, y) } 로 모아 높이를 먼저 더한 뒤 그림 (잘리는 부분이 없게)
// =====================================================================
import { toScreen, numberLines, markerBox } from './report-layout.js';
import { pickLabels } from './map-cluster.js';

export const WIDTH = 540;
export const PAD = 12;
export const MAP_W = WIDTH - PAD * 2;
export const MAP_H = 400;
const SCALE = 2;
const BG = '#0b1020'; const CARD = '#141b2e'; const TEXT = '#f1f5f9'; const SUB = '#94a3b8';
const font = (size, weight = 500) => `${weight} ${size}px 'Noto Sans KR', Outfit, sans-serif`;
const ATTR = 'OpenFreeMap © OpenMapTiles · Data from OpenStreetMap';

function box(ctx, x, y, w, h, r, fill) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
}
function text(ctx, str, x, y, { size = 13, weight = 500, color = TEXT, align = 'left', max = 0 } = {}) {
  ctx.font = font(size, weight); ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  let s = String(str ?? '');
  if (max && ctx.measureText(s).width > max) {
    while (s.length > 1 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1);
    s = `${s}…`;
  }
  ctx.fillText(s, x, y);
  return ctx.measureText(s).width;
}

// ---------------------------------------------------------- 공통 블록
export const header = ({ title, kicker, sub }) => ({ h: 84, draw(ctx, y) {
  text(ctx, kicker, PAD, y + 18, { size: 12, weight: 700, color: '#22d3ee' });
  text(ctx, title, PAD, y + 42, { size: 22, weight: 900, max: MAP_W });
  text(ctx, sub, PAD, y + 63, { size: 12, color: SUB, max: MAP_W });
} });

export const note = (str, color = SUB) => ({ h: 22, draw(ctx, y) { text(ctx, str, PAD, y + 11, { size: 11, color, max: MAP_W }); } });
export const gap = (h = 10) => ({ h, draw() {} });

export const totalCard = ({ label, value, lines }) => ({ h: 68 + lines.length * 19, draw(ctx, y) {
  box(ctx, PAD, y, MAP_W, this.h, 14, CARD);
  text(ctx, label, PAD + 14, y + 18, { size: 11, color: SUB });
  text(ctx, value, PAD + 14, y + 42, { size: 26, weight: 900, max: MAP_W - 28 });
  lines.forEach((l, i) => text(ctx, l, PAD + 14, y + 72 + i * 19, { size: 12, color: SUB, max: MAP_W - 28 }));
} });

// rows: [{ label, value(오른쪽 글자), ratio(0~1), color }]
export const bars = (title, rows) => ({ h: 38 + rows.length * 34 + 6, draw(ctx, y) {
  box(ctx, PAD, y, MAP_W, this.h, 14, CARD);
  text(ctx, title, PAD + 14, y + 20, { size: 13, weight: 700 });
  rows.forEach((r, i) => {
    const top = y + 38 + i * 34;
    const vw = text(ctx, r.value, PAD + MAP_W - 14, top + 9, { size: 12, weight: 700, align: 'right' });
    text(ctx, r.label, PAD + 14, top + 9, { size: 12, max: MAP_W - 40 - vw });
    box(ctx, PAD + 14, top + 21, MAP_W - 28, 6, 3, '#26314d');
    const w = (MAP_W - 28) * Math.max(0, Math.min(1, r.ratio || 0));
    if (w > 0) box(ctx, PAD + 14, top + 21, Math.max(3, w), 6, 3, r.color);
  });
} });

export const topList = (title, rows) => ({ h: 38 + rows.length * 28 + 6, draw(ctx, y) {
  box(ctx, PAD, y, MAP_W, this.h, 14, CARD);
  text(ctx, title, PAD + 14, y + 20, { size: 13, weight: 700 });
  rows.forEach((r, i) => {
    const mid = y + 48 + i * 28;
    const vw = r.value ? text(ctx, r.value, PAD + MAP_W - 14, mid, { size: 12, weight: 700, align: 'right' }) : 0;
    text(ctx, `${i + 1}. ${r.label}`, PAD + 14, mid, { size: 12, max: MAP_W - 40 - vw });
  });
} });

// ---------------------------------------------------------- 지도 블록
const sizeOfMarker = (total, max) => {
  const r = max > 0 ? Math.sqrt(Math.max(0, total) / max) : 0;
  return r > 0.75 ? 40 : r > 0.5 ? 35 : r > 0.28 ? 31 : 28;
};

function drawMarker(ctx, m, x, y, size, color) {
  const lines = numberLines(m.pins);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (m.pins.length === 1) ctx.arc(x, y, size / 2, 0, Math.PI * 2);
  else {
    ctx.font = font(12, 900);
    const w = Math.max(size, ...lines.map((l) => ctx.measureText(l).width + 14));
    const h = Math.max(size, lines.length * 14 + 10);
    ctx.roundRect(x - w / 2, y - h / 2, w, h, Math.min(16, h / 2));
  }
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.restore();
  lines.forEach((l, i) => text(ctx, l, x, y + (i - (lines.length - 1) / 2) * 14 + 0.5,
    { size: lines.length === 1 && m.pins.length === 1 ? 15 : 12, weight: 900, color: '#0b1020', align: 'center' }));
}

// panel: planPanels 의 한 칸. bg: snapshotMap 결과 | null. landmarks: [{ name, lat, lng, anchor }]
export function mapBlock(panel, { bg, colorOf, maxTotal, landmarks = [] }) {
  const title = panel.letter ? `확대 ${panel.letter} · ${panel.count}곳` : `전체 · ${panel.count}곳`;
  return { h: 28 + MAP_H + 12, draw(ctx, y) {
    text(ctx, title, PAD, y + 13, { size: 13, weight: 800, color: panel.letter ? '#fde047' : TEXT });
    const top = y + 28;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(PAD, top, MAP_W, MAP_H, 12); ctx.clip();
    ctx.fillStyle = '#18213a'; ctx.fillRect(PAD, top, MAP_W, MAP_H);
    if (bg) ctx.drawImage(bg.canvas, PAD, top, MAP_W, MAP_H);
    else {                       // 배경 없이: 눈금만
      ctx.strokeStyle = 'rgba(148,163,184,.14)'; ctx.lineWidth = 1;
      for (let gx = 40; gx < MAP_W; gx += 40) { ctx.beginPath(); ctx.moveTo(PAD + gx, top); ctx.lineTo(PAD + gx, top + MAP_H); ctx.stroke(); }
      for (let gy = 40; gy < MAP_H; gy += 40) { ctx.beginPath(); ctx.moveTo(PAD, top + gy); ctx.lineTo(PAD + MAP_W, top + gy); ctx.stroke(); }
    }
    // 참고 이름표: 지출 원 · 확대 상자와 겹치지 않는 것만 (기준점 먼저)
    const covered = (s) => panel.markers.some((m) => Math.abs(m.x - s.x) < 62 && Math.abs(m.y - s.y) < 34)
      || panel.boxes.some((b) => s.x > b.x - 50 && s.x < b.x + b.w + 50 && s.y > b.y - 24 && s.y < b.y + b.h + 12);
    const marks = [...landmarks].sort((a, b) => Number(!!b.anchor) - Number(!!a.anchor))
      .map((l) => ({ l, ...toScreen(l, panel.view, MAP_W, MAP_H) }))
      .filter((s) => s.x > 50 && s.x < MAP_W - 50 && s.y > 14 && s.y < MAP_H - 36 && !covered(s));
    const named = pickLabels(marks, { width: 110, height: 36 });
    marks.filter((_, i) => named.has(i)).slice(0, 8).forEach(({ l, x, y: my }) => {
      const clr = l.anchor ? '#fb923c' : '#c084fc';
      box(ctx, PAD + x - 4, top + my - 4, 8, 8, l.anchor ? 2 : 4, clr);
      ctx.font = font(10, 700);
      const w = Math.min(104, ctx.measureText(l.name).width) + 10;
      box(ctx, PAD + x - w / 2, top + my + 7, w, 16, 5, 'rgba(6,9,17,.85)');
      text(ctx, l.name, PAD + x, top + my + 15.5, { size: 10, weight: 700, align: 'center', max: 104 });
    });
    for (const b of panel.boxes) {
      ctx.save();
      ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.strokeStyle = '#fde047'; ctx.fillStyle = 'rgba(253,224,71,.1)';
      ctx.beginPath(); ctx.roundRect(PAD + b.x, top + b.y, b.w, b.h, 8); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // 큰 원을 먼저 그려 작은 원이 위에
    for (const m of [...panel.markers].sort((a, b) => b.total - a.total)) {
      const lead = m.pins.reduce((a, p) => (p.total > a.total ? p : a), m.pins[0]);
      drawMarker(ctx, m, PAD + m.x, top + m.y, sizeOfMarker(m.total, maxTotal), colorOf(lead));
    }
    const taken = panel.markers.map((m) => { const s = markerBox(m.pins); return { x: m.x - s.w / 2, y: m.y - s.h / 2, w: s.w, h: s.h }; });
    for (const b of panel.boxes) {     // 이름표는 원 위에
      const label = `${b.letters.join('·')} · ${b.count}곳`;
      ctx.font = font(12, 900);
      const w = ctx.measureText(label).width + 14;
      const clampX = (x) => Math.max(4, Math.min(MAP_W - w - 4, x));
      const mid = clampX(b.x + b.w / 2 - w / 2);
      // 위 → 아래 → 오른쪽 → 왼쪽 → 상자 안 순서로, 원과 다른 이름표를 가리지 않는 첫 자리
      const spots = [[mid, b.y - 21], [mid, b.y + b.h + 3], [b.x + b.w + 3, b.y], [b.x - w - 3, b.y], [mid, b.y + 3], [mid, b.y + b.h - 22]]
        .map(([x, y]) => [clampX(x), Math.max(4, Math.min(MAP_H - 36, y))]);
      const hits = ([x, y]) => taken.filter((t) => x < t.x + t.w && x + w > t.x && y < t.y + t.h && y + 19 > t.y).length;
      const [lx, ly] = spots.reduce((best, sp) => (hits(sp) < hits(best) ? sp : best), spots[0]);
      taken.push({ x: lx, y: ly, w, h: 19 });
      box(ctx, PAD + lx, top + ly, w, 19, 6, '#fde047');
      text(ctx, label, PAD + lx + w / 2, top + ly + 10, { size: 12, weight: 900, color: '#1c1917', align: 'center' });
    }
    if (bg) {
      ctx.font = font(8);
      const w = ctx.measureText(ATTR).width + 8;
      box(ctx, PAD + MAP_W - w - 3, top + MAP_H - 15, w, 12, 3, 'rgba(6,9,17,.75)');
      text(ctx, ATTR, PAD + MAP_W - 7, top + MAP_H - 9, { size: 8, color: '#cbd5e1', align: 'right' });
    }
    ctx.restore();
  } };
}

// 번호 목록: [{ no, name, sub, value, color }]
export const numberList = (title, rows) => ({ h: 34 + rows.length * 38 + 8, draw(ctx, y) {
  box(ctx, PAD, y, MAP_W, this.h, 14, CARD);
  text(ctx, title, PAD + 14, y + 20, { size: 13, weight: 700 });
  rows.forEach((r, i) => {
    const mid = y + 52 + i * 38;
    ctx.beginPath(); ctx.arc(PAD + 26, mid, 12, 0, Math.PI * 2); ctx.fillStyle = r.color; ctx.fill();
    text(ctx, r.no, PAD + 26, mid + 0.5, { size: r.no > 99 ? 10 : 12, weight: 900, color: '#0b1020', align: 'center' });
    const vw = r.value ? text(ctx, r.value, PAD + MAP_W - 14, mid, { size: 13, weight: 800, align: 'right' }) : 0;
    const max = MAP_W - 78 - vw;
    text(ctx, r.name, PAD + 48, mid - 7, { size: 13, weight: 600, max });
    text(ctx, r.sub, PAD + 48, mid + 10, { size: 10, color: SUB, max });
  });
} });

export const legend = (items) => ({ h: Math.ceil(items.length / 5) * 20 + 4, draw(ctx, y) {
  items.forEach((it, i) => {
    const x = PAD + (i % 5) * (MAP_W / 5); const mid = y + 11 + Math.floor(i / 5) * 20;
    ctx.beginPath(); ctx.arc(x + 6, mid, 5, 0, Math.PI * 2); ctx.fillStyle = it.color; ctx.fill();
    text(ctx, it.label, x + 15, mid, { size: 11, color: SUB, max: MAP_W / 5 - 18 });
  });
} });

export async function renderBlocks(blocks) {
  try { await document.fonts?.ready; } catch { /* 기본 글꼴 */ }
  const height = blocks.reduce((s, b) => s + b.h, 0) + PAD * 2;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * SCALE; canvas.height = Math.ceil(height * SCALE);
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = BG; ctx.fillRect(0, 0, WIDTH, height);
  let y = PAD;
  for (const b of blocks) { b.draw(ctx, y); y += b.h; }
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('IMAGE_FAILED');
  return blob;
}
