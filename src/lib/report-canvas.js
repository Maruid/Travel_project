// =====================================================================
// 결산 · 지도 이미지 공통 도구 (Canvas). 논리 폭 540px 를 2배로 → 1080px PNG
//  블록을 { h, draw(ctx, y) } 로 모아 높이를 먼저 더한 뒤 그림 (잘리는 부분이 없게)
// =====================================================================
export const WIDTH = 540;
const SCALE = 2;
const MAX_SIDE = 16000;      // 휴대폰 캔버스 한계: 긴 이미지는 배율을 낮춤
const MAX_AREA = 16e6;
export const font = (size, weight = 500) => `${weight} ${size}px 'Noto Sans KR', Outfit, sans-serif`;

export function box(ctx, x, y, w, h, r, fill) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
}
export function text(ctx, str, x, y, { size = 13, weight = 500, color = '#000', align = 'left', max = 0 } = {}) {
  ctx.font = font(size, weight); ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  let s = String(str ?? '');
  if (max && ctx.measureText(s).width > max) {
    while (s.length > 1 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1);
    s = `${s}…`;
  }
  ctx.fillText(s, x, y);
  return ctx.measureText(s).width;
}

export const scaleFor = (height) => Math.min(SCALE, MAX_SIDE / height, Math.sqrt(MAX_AREA / (WIDTH * height)));

export async function renderBlocks(blocks, { background = '#fff' } = {}) {
  try { await document.fonts?.ready; } catch { /* 기본 글꼴 */ }
  const height = blocks.reduce((s, b) => s + b.h, 0);
  const scale = scaleFor(height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(WIDTH * scale); canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = background; ctx.fillRect(0, 0, WIDTH, height);
  let y = 0;
  for (const b of blocks) { b.draw(ctx, y); y += b.h; }
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('IMAGE_FAILED');
  return blob;
}
