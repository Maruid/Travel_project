// =====================================================================
// 경비 보조 (순수 함수): 인출 수수료 찾기 · 나눠 적기 만들기 · 결산
// =====================================================================
import { owedOf, validParts } from './settle.js';

export const FEE_NAME = 'ATM 인출 수수료';

// 인출 기록에 딸린 수수료 지출. move_id(migration_020)가 먼저, 없으면 날짜 · 지갑이 같은 것이 딱 하나일 때만
export function findFee(expenses, move) {
  if (!move?.id) return null;
  const linked = expenses.find((e) => e.move_id === move.id);
  if (linked) return linked;
  const same = expenses.filter((e) => !e.move_id && e.place_name === FEE_NAME
    && e.spent_date === move.topup_date && (e.wallet_id || null) === (move.from_wallet || null));
  return same.length === 1 ? same[0] : null;
}

// 나눠 적기 입력 → { parts, split_with } 또는 { error }
//  total: 결제 금액, own: { member: 개인 금액 }. 남는 금액이 함께 쓴 금액
export function buildParts(total, own) {
  const list = Object.entries(own).map(([id, v]) => [id, Number(v) || 0]);
  if (list.some(([, v]) => v < 0)) return { error: '금액은 0 이상이어야 해요.' };
  const used = list.reduce((s, [, v]) => s + v, 0);
  const shared = Math.round((Number(total) - used) * 100) / 100;
  if (shared < 0) return { error: '개인 금액의 합이 결제 금액보다 커요.' };
  const picked = list.filter(([, v]) => v > 0);
  if (!picked.length) return { parts: null, split_with: null };
  // 한 사람 개인 금액이 전부면 나눠 적기가 아니라 그 사람 몫
  if (!shared && picked.length === 1) return { parts: null, split_with: [picked[0][0]] };
  return { parts: { shared, own: Object.fromEntries(picked) }, split_with: null };
}

// 결제 한 건을 여러 지갑으로 낸 경우 → 지갑별 지출 행으로 나눔
//  pays: [[source, 금액]] (합 = 결제 금액), own: 나눠 적기의 개인 금액(없으면 {})
//  함께 · 개인 금액은 지갑마다 낸 비율대로 나누고, 행 합 · 사람별 합이 정확히 맞게 배분
//  → [{ source, amount, parts, split_with }]  (나눠 적기가 아니면 parts · split_with 는 undefined) 또는 { error }
export function splitPayment(total, pays, own = null) {
  const list = pays.map(([source, v]) => [source, Number(v) || 0]).filter(([, v]) => v !== 0);
  if (list.some(([, v]) => v < 0)) return { error: '금액은 0 이상이어야 해요.' };
  const sum = list.reduce((s, [, v]) => s + v, 0);
  if (Math.abs(sum - Number(total)) > 0.005) {
    const left = Math.round((Number(total) - sum) * 100) / 100;
    return { error: left > 0 ? `아직 ${left.toLocaleString('ko-KR')} 남았어요.` : `결제 금액보다 ${(-left).toLocaleString('ko-KR')} 많아요.` };
  }
  if (!own) return list.map(([source, amount]) => ({ source, amount }));
  const ownList = Object.entries(own).map(([id, v]) => [id, Number(v) || 0]).filter(([, v]) => v > 0);
  const all = [total, ...list.map(([, v]) => v), ...ownList.map(([, v]) => v)].map(Number);
  const k = all.every(Number.isInteger) ? 1 : 100;          // 정수 통화는 정수로
  const left = ownList.map(([, v]) => Math.round(v * k));
  left.unshift(Math.round(total * k) - left.reduce((s, v) => s + v, 0));   // [0] = 함께 쓴 금액
  if (left[0] < 0) return { error: '개인 금액의 합이 결제 금액보다 커요.' };
  let rest = Math.round(total * k);
  return list.map(([source, amount]) => {
    const need = Math.round(amount * k);
    const exact = left.map((q) => (rest ? (q * need) / rest : 0));
    const take = exact.map(Math.floor);
    let gap = need - take.reduce((s, v) => s + v, 0);
    for (const i of exact.map((v, i) => i).sort((a, b) => (exact[b] - take[b]) - (exact[a] - take[a]))) {
      if (gap <= 0) break;
      if (take[i] < left[i]) { take[i]++; gap--; }
    }
    take.forEach((v, i) => { left[i] -= v; });
    rest -= need;
    const built = buildParts(amount, Object.fromEntries(ownList.map(([id], i) => [id, take[i + 1] / k])));
    return { source, amount, ...built };
  });
}

// 지출이 "함께" / "개인" 에 얼마씩인지 (결산)
function personalAmount(e, memberIds, amt) {
  const p = validParts(e);
  if (p) return p.own.reduce((s, [, v]) => s + v, 0) * (amt / Number(e.amount));
  return e.split_with?.length === 1 && memberIds.length > 1 ? amt : 0;
}

// 결산: toAmount 로 환산한 합계. includePrepaid: 사전 결제 포함
export function tripReport({ expenses, memberIds, toAmount, includePrepaid = true }) {
  const rows = expenses.filter((e) => includePrepaid || !e.prepaid);
  const byMember = new Map(memberIds.map((id) => [id, 0]));
  const byCat = new Map(); const byDay = new Map();
  let total = 0; let personal = 0; let prepaid = 0;
  const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  for (const e of rows) {
    const amt = toAmount(e) || 0;
    total += amt;
    personal += personalAmount(e, memberIds, amt);
    for (const [id, v] of owedOf(e, memberIds, amt)) add(byMember, id, v);
    add(byCat, e.category || '기타', amt);
    if (e.prepaid) prepaid += amt; else add(byDay, e.spent_date, amt);
  }
  return {
    total, personal, shared: total - personal, prepaid, count: rows.length,
    byMember: [...byMember].map(([id, v]) => ({ id, total: v })),
    byCat: [...byCat].map(([key, v]) => ({ key, total: v })).sort((a, b) => b.total - a.total),
    byDay: [...byDay].map(([key, v]) => ({ key, total: v })).sort((a, b) => String(a.key).localeCompare(String(b.key))),
    top: [...rows].sort((a, b) => (toAmount(b) || 0) - (toAmount(a) || 0)).slice(0, 5),
  };
}

// 지도에 찍을 지출 위치: 지출에 저장한 좌표 → 연결한 장소 좌표. 같은 자리는 하나로 합침
export function spendingPins(expenses, placeOf, toAmount) {
  const pins = new Map();
  for (const e of expenses) {
    const pl = e.place_id ? placeOf(e.place_id) : null;
    const lat = e.lat ?? pl?.lat; const lng = e.lng ?? pl?.lng;
    if (lat == null || lng == null) continue;
    const key = `${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;
    const spot = e.loc_name === '현재 위치에서 기록' ? null : e.loc_name;   // 자동으로 붙은 말은 장소 이름이 아님
    const pin = pins.get(key) || { lat: Number(lat), lng: Number(lng), name: spot || pl?.name || e.place_name, total: 0, rows: [] };
    pin.total += toAmount(e) || 0;
    pin.rows.push(e);
    pins.set(key, pin);
  }
  return [...pins.values()].sort((a, b) => b.total - a.total);
}
