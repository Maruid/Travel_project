// =====================================================================
// 결산 이미지 · 지도 이미지 만들기 (settleData → 이미지)
//  결산: { includePrepaid, hideAmounts, hideMembers }
//  지도: { withOverview, split(여러 장), includeVisits, hideAmounts, hideMembers }
// =====================================================================
import { renderBlocks } from './report-canvas.js';
import { reportOf } from './report-model.js';
import { renderPaper, palette } from './report-paper.js';
import { buildMapReport } from './map-report.js';
import { planMap, overviewPage, dayPage, MAP_W, DAY_H, OVERVIEW_H, INSET_W, INSET_H } from './report-map.js';
import { reportStyle, stationsOf } from './map-style.js';

// 결산 이미지: 화면과 같은 내용(report-model.js)을 보고서 모양으로
export async function summaryImage(store, d, opts) {
  return { blob: await renderPaper(reportOf(store, d, opts)), notice: '' };
}

export const mapInput = (store, d, opts) => ({
  trip: store.trip, expenses: d.expenses, places: store.list('places'), dayRows: store.list('itinerary_days'),
  toAmount: d.netAmount, currency: d.budget.home_currency, members: d.members.map((m) => m.display_name),
  isLodging: (p) => store.category(p.category_id)?.kind === 'lodging', ...opts,
});

// snapshot(view, w, h, options) → { canvas, partial, extra } | null. onStep(i, n)
//  → { images: [{ blob }], notice }
export async function mapImages(store, d, opts, { snapshot, onStep }) {
  const model = buildMapReport(mapInput(store, d, opts));
  if (!model.hasMap) throw new Error('NO_PINS');
  const places = store.list('places');
  const marks = places.filter((p) => p.lat != null && p.lng != null && (p.is_anchor || store.category(p.category_id)?.kind === 'spot'))
    .map((p) => ({ id: p.id, name: p.name, lat: Number(p.lat), lng: Number(p.lng), anchor: !!p.is_anchor }))
    .sort((a, b) => Number(b.anchor) - Number(a.anchor));

  const pages = [];
  if (model.overview) {
    const spots = model.overview.spots;
    pages.push({ overview: model.overview, plan: spots.length ? planMap(spots, [], OVERVIEW_H) : null, shown: spots });
  }
  for (const day of model.days) {
    const points = day.rows.filter((r) => r.no);
    const stays = [day.start, day.end].filter((s, i, all) => s && all.findIndex((q) => q?.placeId === s.placeId) === i);
    pages.push({ day, plan: points.length ? planMap(points, stays, DAY_H) : null, shown: [...points, ...stays] });
  }

  // 지도 배경은 한 칸씩. 첫 칸이 안 되면 나머지는 기다리지 않음
  const style = await reportStyle();
  const jobs = pages.flatMap((p) => (p.plan ? [{ page: p, key: 'main', view: p.plan.view, w: MAP_W, h: p.plan.h },
    ...(p.plan.wide ? [{ page: p, key: 'wide', view: p.plan.wide, w: INSET_W, h: INSET_H }] : [])] : []));
  const shots = [];
  for (let i = 0; i < jobs.length; i++) {
    onStep?.(i + 1, jobs.length);
    const j = jobs[i];
    const bg = i && !shots[0] ? null : await snapshot(j.view, j.w, j.h, { style, collect: j.key === 'main' ? stationsOf : null }).catch(() => null);
    shots.push(bg);
    (j.page.bgs ||= {})[j.key] = bg;
  }

  const P = palette();
  const blocks = pages.map((p) => {
    // 이미 지점으로 표시한 곳은 이름표를 또 붙이지 않음
    const landmarks = marks.filter((m) => !p.shown.some((s) => s.placeId === m.id || s.name === m.name));
    const labels = { landmarks, stations: p.bgs?.main?.extra || [] };
    const bgs = p.bgs || {};
    return p.overview ? overviewPage(P, p.overview, p.plan, bgs, labels) : dayPage(P, p.day, p.plan, bgs, labels);
  });
  const groups = opts.split ? blocks : [blocks.flatMap((b, i) => (i ? [{ h: 10, draw(ctx, y) { ctx.fillStyle = P.track; ctx.fillRect(0, y, ctx.canvas.width, 10); } }, ...b] : b))];
  const images = [];
  for (const g of groups) images.push({ blob: await renderBlocks(g, { background: P.paper }) });

  const notice = shots.every((b) => !b) ? '지도 배경을 받지 못해 위치와 목록만 그렸어요. 인터넷이 될 때 다시 만들어 보세요.'
    : shots.some((b) => !b || b.partial) ? '지도 배경이 일부 비어 있을 수 있어요. 확인하고 저장해 주세요.' : '';
  return { images, notice };
}
