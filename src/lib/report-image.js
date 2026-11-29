// =====================================================================
// 결산 이미지 · 지도 이미지 내용 조립 (settleData → 그리기 블록)
//  opts: { includePrepaid, hideAmounts, hideMembers }
// =====================================================================
import * as C from './report-canvas.js';
import { planPanels } from './report-layout.js';
import { tripReport, spendingPins } from './ledger.js';
import { CAT_COLOR, EXPENSE_CATS } from './expense-view.js';
import { topCategory } from './map-cluster.js';
import { money, approxMoney, dayLabel } from './format.js';
import { color } from './safe.js';

const catColor = (k) => CAT_COLOR[k] || '#94a3b8';
const periodOf = (trip) => (trip?.start_date ? `${dayLabel(trip.start_date)}${trip.end_date && trip.end_date !== trip.start_date ? ` ~ ${dayLabel(trip.end_date)}` : ''}` : '');
const rowsOf = (d, includePrepaid) => d.expenses.filter((e) => includePrepaid || !e.prepaid);
const head = (store, kicker, opts) => C.header({ kicker, title: store.trip?.title || '여행',
  sub: [periodOf(store.trip), opts.includePrepaid ? '사전 결제 포함' : '사전 결제 제외'].filter(Boolean).join(' · ') });
const percent = (v, all) => (all > 0 ? `${Math.round((v / all) * 100)}%` : '0%');

export async function summaryImage(store, d, opts) {
  const H = d.budget.home_currency;
  const r = tripReport({ expenses: d.expenses, memberIds: d.members.map((m) => m.id), toAmount: d.netAmount, includePrepaid: opts.includePrepaid });
  const refunded = rowsOf(d, opts.includePrepaid).reduce((s, e) => s + d.conv.refundValue(e), 0);
  const hide = !!opts.hideAmounts;
  const show = (v, all = r.total) => (hide ? percent(v, all) : money(v, H));
  const maxCat = Math.max(1, ...r.byCat.map((x) => x.total));
  const maxDay = Math.max(1, ...r.byDay.map((x) => x.total));
  const daySum = r.byDay.reduce((s, x) => s + x.total, 0);
  const lines = [hide ? `${r.count}건 · 함께 ${percent(r.shared, r.total)} · 개인 ${percent(r.personal, r.total)}`
    : `${r.count}건 · 함께 ${approxMoney(r.shared, H)} · 개인 ${approxMoney(r.personal, H)}`];
  if (refunded >= 1) lines.push(hide ? '받은 택스리펀을 뺀 기준이에요.' : `받은 택스리펀 ${money(refunded, H)}을 뺀 금액이에요.`);
  const blocks = [head(store, '여행 결산', opts),
    C.totalCard({ label: '여행에서 쓴 돈', value: hide ? '금액 숨김' : money(r.total, H), lines }), C.gap()];
  if (!opts.hideMembers && d.members.length > 1) {
    blocks.push(C.bars('사람별 쓴 몫', r.byMember.map((x) => ({ label: store.member(x.id)?.display_name || '?', value: show(x.total),
      ratio: x.total / Math.max(1, r.total), color: color(store.member(x.id)?.color, '#38bdf8') }))), C.gap());
  }
  blocks.push(C.bars('항목별', r.byCat.map((x) => ({ label: x.key, value: show(x.total), ratio: x.total / maxCat, color: catColor(x.key) }))), C.gap());
  if (r.byDay.length) {
    blocks.push(C.bars(`날짜별${r.prepaid ? ' (사전 결제 제외)' : ''}`, r.byDay.map((x) => ({ label: dayLabel(x.key), value: show(x.total, daySum),
      ratio: x.total / maxDay, color: '#38bdf8' }))), C.gap());
  }
  blocks.push(C.topList('큰 지출', r.top.map((e) => ({ label: e.place_name, value: hide ? '' : money(d.netAmount(e), H) }))));
  return { blob: await C.renderBlocks(blocks), notice: '' };
}

// snapshot(view, w, h) → { canvas, partial } | null. onStep(i, n)
export async function mapImage(store, d, opts, { snapshot, onStep }) {
  const H = d.budget.home_currency;
  const rows = rowsOf(d, opts.includePrepaid);
  const found = spendingPins(rows, (id) => store.get('places', id), d.netAmount);
  if (!found.length) throw new Error('NO_PINS');
  const { pins, panels } = planPanels(found, C.MAP_W, C.MAP_H);
  const onMap = new Set(found.flatMap((p) => p.rows));
  const missing = rows.filter((e) => !onMap.has(e));
  const hide = !!opts.hideAmounts;
  const colorOf = (p) => catColor(topCategory(p.rows, d.netAmount));
  const landmarks = store.list('places').filter((p) => p.lat != null && p.lng != null && (p.is_anchor || store.category(p.category_id)?.kind === 'spot'))
    .map((p) => ({ name: p.name, lat: p.lat, lng: p.lng, anchor: !!p.is_anchor }));
  const maxTotal = Math.max(...pins.map((p) => p.total));

  // 지도 배경은 한 칸씩. 첫 칸이 안 되면 나머지는 기다리지 않음
  const backgrounds = [];
  for (let i = 0; i < panels.length; i++) {
    onStep?.(i + 1, panels.length);
    const bg = i && !backgrounds[0] ? null : await snapshot(panels[i].view, C.MAP_W, C.MAP_H).catch(() => null);
    backgrounds.push(bg);
  }
  const total = found.reduce((s, p) => s + p.total, 0);
  const blocks = [head(store, '지출 지도', opts),
    C.note(`위치가 있는 지출 ${onMap.size}건 · ${pins.length}곳${hide ? '' : ` · ${money(total, H)}`}`, '#e2e8f0'),
    C.note('원이 클수록 많이 쓴 곳 · 색은 가장 많이 쓴 항목 · 번호는 금액이 큰 순서')];
  panels.forEach((panel, i) => blocks.push(C.mapBlock(panel, { bg: backgrounds[i], colorOf, maxTotal, landmarks })));
  const used = EXPENSE_CATS.filter((c) => pins.some((p) => topCategory(p.rows, d.netAmount) === c));
  blocks.push(C.legend(used.map((c) => ({ label: c, color: catColor(c) }))), C.gap(6));
  blocks.push(C.numberList('번호별 지출', pins.map((p) => ({
    no: p.no, name: p.name, color: colorOf(p), value: hide ? '' : money(p.total, H),
    sub: [p.area ? `확대 ${p.area}` : '전체 지도', topCategory(p.rows, d.netAmount), `${p.rows.length}건`].join(' · '),
  }))));
  if (missing.length) {
    blocks.push(C.gap(6), C.note(`위치 없는 지출 ${missing.length}건${hide ? '' : ` · ${money(missing.reduce((s, e) => s + d.netAmount(e), 0), H)}`}은 지도에 없어요.`));
  }
  const notice = backgrounds.every((b) => !b) ? '지도 배경을 받지 못해 위치와 목록만 그렸어요. 인터넷이 될 때 다시 만들어 보세요.'
    : backgrounds.some((b) => !b || b.partial) ? '지도 배경이 일부 비어 있을 수 있어요. 확인하고 저장해 주세요.' : '';
  return { blob: await C.renderBlocks(blocks), notice };
}
