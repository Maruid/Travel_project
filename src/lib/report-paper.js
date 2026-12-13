// =====================================================================
// 결산 이미지 — 내용은 report-model.js, 색은 theme.css 의 --color-report-*, 모양은 report-theme.js 의 테마
//  P.flat: 밝게 · 어둡게 (머리띠 · 상자 · 번호 없이 구분선)
//  블록: { h, draw(ctx, y) }. 폭 540 (PNG 는 2배)
// =====================================================================
import { WIDTH, text, box, font, renderBlocks } from './report-canvas.js';
import { MAX_COLUMNS } from './report-model.js';
import { color } from './safe.js';
import { reportTheme } from './report-theme.js';

export const SIDE = 32;
export const INNER = WIDTH - SIDE * 2;
const GAP = 20;

// 화면(결산 탭)과 같은 값을 읽음
const NAMES = ['paper', 'ink', 'sub', 'line', 'track', 'tint', 'accent', 'accent-soft', 'on-ink', 'on-ink-sub', 'on-ink-kicker',
  ...['food', 'transit', 'shopping', 'cafe', 'sight', 'stay', 'etc'].map((k) => `cat-${k}`)];
export function palette(theme = reportTheme()) {
  const el = document.createElement('div');
  el.dataset.report = theme;
  document.body.appendChild(el);
  const css = getComputedStyle(el);
  const P = { flat: theme !== 'paper' };
  for (const n of NAMES) P[n.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = P[n] = css.getPropertyValue(`--color-report-${n}`).trim();
  el.remove();
  return P;
}
export const measure = (ctx, str, size, weight) => { ctx.font = font(size, weight); return ctx.measureText(str).width; };

// 조각들을 sep 로 이어서 폭에 맞게 여러 줄로
export function wrapParts(parts, sep, size, weight, width) {
  const ctx = document.createElement('canvas').getContext('2d');
  const lines = [];
  for (const p of parts) {
    const joined = lines.length ? `${lines.at(-1)}${sep}${p}` : p;
    if (lines.length && measure(ctx, joined, size, weight) <= width) lines[lines.length - 1] = joined;
    else lines.push(p);
  }
  return lines;
}

export const header = (m, P) => {
  const title = wrapParts(m.header.title.split(' '), ' ', 28, 900, INNER);
  if (title.length > 2) title.splice(1, title.length, title.slice(1).join(' '));     // 두 줄까지, 남으면 …
  const lines = wrapParts(m.header.sub, ' · ', 12, 500, INNER);
  const more = (title.length - 1) * 34;
  if (P.flat) {
    const fh = 68 + more + lines.length * 18;
    return { h: fh + GAP, draw(ctx, y) {
      title.forEach((l, i) => text(ctx, l, SIDE, y + 40 + i * 34, { size: 28, weight: 700, color: P.ink, max: INNER }));
      lines.forEach((l, i) => text(ctx, l, SIDE, y + 68 + more + i * 18, { size: 12, color: P.sub, max: INNER }));
    } };
  }
  const h = 92 + more + lines.length * 18;
  return { h: h + GAP, draw(ctx, y) {
    ctx.fillStyle = P.ink; ctx.fillRect(0, y, WIDTH, h);
    ctx.save();
    if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
    text(ctx, m.header.kicker, SIDE, y + 30, { size: 11, weight: 500, color: P.onInkKicker });
    ctx.restore();
    title.forEach((l, i) => text(ctx, l, SIDE, y + 58 + i * 34, { size: 28, weight: 900, color: P.onInk, max: INNER }));
    lines.forEach((l, i) => text(ctx, l, SIDE, y + 86 + more + i * 18, { size: 12, color: P.onInkSub, max: INNER }));
  } };
};

const hero = (m, P) => ({ h: 92 + GAP, draw(ctx, y) {
  text(ctx, m.hero.label, SIDE, y + 8, { size: 12, color: P.sub });
  text(ctx, m.hero.value, SIDE, y + 45, { size: 42, weight: 900, color: P.ink, max: INNER });
  text(ctx, m.hero.note, SIDE, y + 82, { size: 11, color: P.sub, max: INNER });
} });

export const kpis = (m, P) => ({ h: 72 + GAP, draw(ctx, y) {
  const w = (INNER - 16) / 3;
  if (P.flat) { ctx.fillStyle = P.line; ctx.fillRect(SIDE, y, INNER, 1); }   // 아래 선은 다음 제목이 그림
  m.kpis.forEach((k, i) => {
    const x = SIDE + i * (w + 8);
    if (!P.flat) { ctx.beginPath(); ctx.roundRect(x + 0.5, y + 0.5, w - 1, 71, 8); ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.stroke(); }
    text(ctx, k.label, x + (P.flat ? 0 : 12), y + 18, { size: 11, color: P.sub, max: w - 22 });
    text(ctx, k.value, x + (P.flat ? 0 : 12), y + 39, { size: 17, weight: 900, color: P.ink, max: w - 22 });
    text(ctx, k.sub, x + (P.flat ? 0 : 12), y + 58, { size: 11, color: P.sub, max: w - 22 });
  });
} });

export const heading = (s, P) => ({ h: 28 + 14, draw(ctx, y) {
  if (P.flat) {
    ctx.fillStyle = P.line; ctx.fillRect(SIDE, y, INNER, 1);
    text(ctx, s.title, SIDE, y + 22, { size: 15, weight: 700, color: P.ink, max: INNER });
    return;
  }
  const w = text(ctx, s.no, SIDE, y + 11, { size: 13, weight: 900, color: P.accent });
  text(ctx, s.title, SIDE + w + 10, y + 11, { size: 15, weight: 900, color: P.ink, max: INNER - w - 10 });
  ctx.fillStyle = P.ink; ctx.fillRect(SIDE, y + 26, INNER, 2);
} });

const donut = (m, P) => {
  const rowH = 24;
  const h = Math.max(150, m.cats.length * rowH);
  return { h: h + GAP, draw(ctx, y) {
    const cx = SIDE + 75; const cy = y + h / 2;
    ctx.lineWidth = 24;
    ctx.beginPath(); ctx.arc(cx, cy, 58, 0, Math.PI * 2); ctx.strokeStyle = P.track; ctx.stroke();
    let from = -Math.PI / 2;
    for (const c of m.cats) {
      const len = c.ratio * Math.PI * 2;
      const space = m.cats.length > 1 ? Math.min(0.022, len / 3) : 0;
      ctx.beginPath(); ctx.arc(cx, cy, 58, from, from + len - space); ctx.strokeStyle = P[`cat-${c.catKey}`]; ctx.stroke();
      from += len;
    }
    text(ctx, '가장 큰 항목', cx, cy - 10, { size: 10, color: P.sub, align: 'center' });
    text(ctx, `${m.topCat.name} ${m.topCat.percent}`, cx, cy + 9, { size: 15, weight: 900, color: P.ink, align: 'center', max: 88 });
    const left = SIDE + 168;
    const start = cy - (m.cats.length * rowH) / 2 + rowH / 2;
    m.cats.forEach((c, i) => {
      const mid = start + i * rowH;
      box(ctx, left, mid - 5, 10, 10, 3, P[`cat-${c.catKey}`]);
      text(ctx, c.key, left + 18, mid, { size: 12, weight: 700, color: P.ink, max: 50 });
      text(ctx, c.amount, WIDTH - SIDE - 60, mid, { size: 12, color: P.sub, align: 'right', max: 150 });
      text(ctx, c.percent, WIDTH - SIDE, mid, { size: 12, weight: 700, color: P.ink, align: 'right', max: 52 });
    });
  } };
};

const columns = (m, P) => ({ h: 146 + 12, draw(ctx, y) {
  const n = m.days.length;
  const slot = INNER / n;
  const w = Math.min(96, slot - (n > 4 ? 10 : 18));
  m.days.forEach((d, i) => {
    const cx = SIDE + slot * i + slot / 2;
    const bh = d.ratio > 0 ? Math.max(6, d.ratio * 100) : 2;
    const top = y + 122 - bh;
    text(ctx, d.value, cx, top - 11, { size: 12, weight: 700, color: P.ink, align: 'center', max: slot - 4 });
    ctx.beginPath(); ctx.roundRect(cx - w / 2, top, w, bh, bh > 6 ? [6, 6, 0, 0] : 1);
    ctx.fillStyle = d.peak ? P.accent : d.ratio > 0 ? P.accentSoft : P.line; ctx.fill();
    text(ctx, d.label, cx, y + 137, { size: 11, color: P.sub, align: 'center', max: slot - 4 });
  });
} });

const dayRows = (m, P) => ({ h: m.days.length * 22 + 12, draw(ctx, y) {
  m.days.forEach((d, i) => {
    const mid = y + 11 + i * 22;
    text(ctx, d.label, SIDE, mid, { size: 11, color: P.sub, max: 62 });
    const track = INNER - 160;
    box(ctx, SIDE + 70, mid - 5, track, 10, 5, P.track);
    if (d.ratio > 0) box(ctx, SIDE + 70, mid - 5, Math.max(6, track * d.ratio), 10, 5, d.peak ? P.accent : P.accentSoft);
    text(ctx, d.value, WIDTH - SIDE, mid, { size: 12, weight: 700, color: P.ink, align: 'right', max: 84 });
  });
} });

const callout = (m, P) => ({ h: 36, draw(ctx, y) {
  box(ctx, SIDE, y, INNER, 36, 8, P.tint);
  let x = SIDE + 12;
  for (const [str, weight] of [[`${m.callout.day}에 현지 지출의 `, 400], [m.callout.percent, 900], ['를 썼어요.', 400]]) {
    x += text(ctx, str, x, y + 18, { size: 12, weight, color: P.ink });
  }
} });

const people = (m, P) => {
  const perRow = Math.min(2, m.people.length);      // 금액이 잘리지 않게 한 줄에 두 명
  const nameRows = Math.ceil(m.people.length / perRow);
  const h = nameRows * 20 + 24 + 20;
  return { h: h + GAP, draw(ctx, y) {
    const cell = INNER / perRow;
    m.people.forEach((p, i) => {
      const col = i % perRow; const mid = y + 9 + Math.floor(i / perRow) * 20;
      const right = perRow > 1 && col === perRow - 1;
      const x = right ? WIDTH - SIDE : SIDE + cell * col;
      const nw = Math.min(cell * 0.4, measure(ctx, p.name, 12, 900));
      const vw = Math.min(cell - nw - 26, measure(ctx, p.value, 12, 400));
      const left = right ? x - (14 + nw + 6 + vw) : x;
      box(ctx, left, mid - 4, 8, 8, 4, color(p.color, '#38bdf8'));
      text(ctx, p.name, left + 14, mid, { size: 12, weight: 900, color: P.ink, max: cell * 0.4 });
      text(ctx, p.value, left + 20 + nw, mid, { size: 12, color: P.ink, max: cell - nw - 26 });
    });
    const top = y + nameRows * 20 + 4;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(SIDE, top, INNER, 16, 8); ctx.clip();
    ctx.fillStyle = P.track; ctx.fillRect(SIDE, top, INNER, 16);
    let x = SIDE;
    for (const p of m.people) {
      const w = INNER * p.ratio;
      ctx.fillStyle = color(p.color, '#38bdf8'); ctx.fillRect(x, top, Math.max(0, w - 2), 16);
      x += w;
    }
    ctx.restore();
    text(ctx, m.split, SIDE, top + 30, { size: 11, color: P.sub, max: INNER });
  } };
};

const topRows = (m, P) => ({ h: m.top.length * 34, draw(ctx, y) {
  m.top.forEach((r, i) => {
    const row = y - 14 + i * 34;       // 제목 줄 바로 아래에 붙임
    const mid = row + 17;
    text(ctx, i + 1, SIDE, mid, { size: 12, weight: 900, color: P.accent });
    const aw = r.amount ? text(ctx, r.amount, WIDTH - SIDE, mid, { size: 12, weight: 700, color: P.ink, align: 'right' }) : 0;
    const noteX = WIDTH - SIDE - Math.max(96, aw + 12) - 80;
    text(ctx, r.name, SIDE + 32, mid, { size: 12, weight: 700, color: P.ink, max: noteX - SIDE - 40 });
    text(ctx, r.note, noteX, mid, { size: 11, color: P.sub, max: 76 });
    ctx.fillStyle = P.line; ctx.fillRect(SIDE, row + 33, INNER, 1);
  });
} });

export function paperBlocks(model, P) {
  const blocks = [header(model, P), hero(model, P), kpis(model, P)];
  for (const s of model.sections) {
    blocks.push(heading(s, P));
    if (s.id === 'cats') blocks.push(donut(model, P));
    if (s.id === 'days') {
      blocks.push(model.days.length > MAX_COLUMNS ? dayRows(model, P) : columns(model, P));
      if (model.callout) blocks.push(callout(model, P), { h: GAP, draw() {} });
      else blocks.push({ h: GAP - 12, draw() {} });
    }
    if (s.id === 'people') blocks.push(people(model, P));
    if (s.id === 'top') blocks.push(topRows(model, P));
  }
  blocks.push({ h: 12, draw() {} });
  return blocks;
}

export function renderPaper(model) {
  const P = palette();
  return renderBlocks(paperBlocks(model, P), { background: P.paper });
}
