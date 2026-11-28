// 정산: 멤버별 (낸 돈 - 써야 할 몫) → 최소 송금 목록
//  큰 빚진 사람 → 큰 받을 사람 순으로 짝지음 (대부분 n-1번 이하)

const ZERO_DECIMAL = new Set(['KRW', 'JPY', 'VND', 'IDR', 'TWD', 'HUF', 'CLP', 'ISK']);

export function roundFor(currency) {
  const d = ZERO_DECIMAL.has(currency) ? 0 : 2;
  const f = 10 ** d;
  return (v) => Math.round(v * f) / f;
}

// nets: [{ id, net }]  net > 0 받을 돈, < 0 보낼 돈
export function settleTransfers(nets, currency) {
  const round = roundFor(currency);
  const eps = ZERO_DECIMAL.has(currency) ? 1 : 0.01;
  const pay = nets.filter((x) => x.net < -eps / 2).map((x) => ({ id: x.id, left: -x.net })).sort((a, b) => b.left - a.left);
  const get = nets.filter((x) => x.net > eps / 2).map((x) => ({ id: x.id, left: x.net })).sort((a, b) => b.left - a.left);
  const out = [];
  let i = 0; let j = 0;
  while (i < pay.length && j < get.length) {
    const amt = Math.min(pay[i].left, get[j].left);
    const r = round(amt);
    if (r >= eps) out.push({ from: pay[i].id, to: get[j].id, amount: r });
    pay[i].left -= amt; get[j].left -= amt;
    if (pay[i].left < eps / 2) i++;
    if (get[j].left < eps / 2) j++;
  }
  return out;
}

// ---------------------------------------------------------------------
// 나눠 적기 (migration_020, expenses.parts): 결제 한 건 = 함께 쓴 금액 + 사람별 개인 금액
//   parts = { shared: 금액, own: { member: 금액 } }  (지출 통화). shared 는 split_with(없으면 전원)가 똑같이 나눔
//   합이 지출 금액과 다르면(예전 앱에서 금액만 고친 경우) 쓰지 않고 split_with 로 나눔
// ---------------------------------------------------------------------
export function validParts(e) {
  const p = e?.parts;
  if (!p || typeof p !== 'object') return null;
  const own = Object.entries(p.own || {}).map(([id, v]) => [id, Number(v)]).filter(([, v]) => v > 0);
  const shared = Number(p.shared) || 0;
  const total = shared + own.reduce((s, [, v]) => s + v, 0);
  if (shared < 0 || !own.length || Math.abs(total - Number(e.amount)) > 0.011) return null;
  return { shared, own };
}

// 지출 한 건의 몫 → { shared: Map(함께 쓴 몫), own: Map(개인 몫) }. amt = 환산한 지출 금액
export function owedParts(e, memberIds, amt) {
  const shared = new Map(); const own = new Map();
  const split = e.split_with?.length ? e.split_with : memberIds;
  const p = validParts(e);
  if (p) {
    const k = amt / Number(e.amount);
    if (p.shared && split.length) split.forEach((id) => shared.set(id, (p.shared * k) / split.length));
    for (const [id, v] of p.own) own.set(id, v * k);
  } else if (split.length) {
    // 한 사람만 고른 지출은 그 사람 개인 몫
    const target = split.length === 1 && memberIds.length > 1 ? own : shared;
    split.forEach((id) => target.set(id, amt / split.length));
  }
  return { shared, own };
}

export function owedOf(e, memberIds, amt) {
  const { shared, own } = owedParts(e, memberIds, amt);
  const out = new Map(shared);
  for (const [id, v] of own) out.set(id, (out.get(id) || 0) + v);
  return out;
}

// "정산 끝남" 표시: 개인 돈 지출(사전 결제 포함)만. 지갑 지출은 잔액 계산과 맞아야 해서 해당 없음
export const isSettled = (e) => !!e.settled_at && !e.wallet_id;

// 지출 목록 → 멤버별 낸 돈 · 몫 · 차액
//  split_with 가 없으면 지금 멤버 전원 균등. toAmount(e) 는 기준 통화로 환산한 금액
export function balances(expenses, memberIds, toAmount) {
  const paid = new Map(); const owed = new Map();
  for (const e of expenses) {
    const amt = toAmount(e);
    if (!amt) continue;
    if (e.paid_by) paid.set(e.paid_by, (paid.get(e.paid_by) || 0) + amt);
    const split = e.split_with?.length ? e.split_with : memberIds;
    if (!split.length) continue;
    split.forEach((mid) => owed.set(mid, (owed.get(mid) || 0) + amt / split.length));
  }
  const ids = [...new Set([...memberIds, ...paid.keys(), ...owed.keys()])];
  return ids.map((id) => ({ id, paid: paid.get(id) || 0, owed: owed.get(id) || 0, net: (paid.get(id) || 0) - (owed.get(id) || 0) }));
}

// ---------------------------------------------------------------------
// 공금 지갑 (migration_018)
//   충전(charge): 지갑에 amount(현지 돈) 들어옴. shares {member: 금액} 이 넣은 사람, 없으면 그때 멤버 모두 같은 금액
//   인출(withdraw): from_wallet → wallet_id 로 옮김 (공금 카드 → 공금 현금)
//   지출: wallet_id 가 있으면 그 지갑에서 나감 (낸 사람 없음), 없으면 paid_by 개인 돈
// ---------------------------------------------------------------------
export function walletBalances(wallets, topups, expenses, toAmount, topupValue = (t) => Number(t.amount) || 0) {
  const bal = new Map(wallets.map((w) => [w.id, 0]));
  const add = (id, v) => { if (id && bal.has(id)) bal.set(id, bal.get(id) + v); };
  for (const t of topups) {
    const a = topupValue(t);
    if (t.kind === 'charge') add(t.wallet_id, a);
    else if (t.kind === 'withdraw') { add(t.from_wallet, -a); add(t.wallet_id, a); }
  }
  for (const e of expenses) if (e.wallet_id) add(e.wallet_id, -(toAmount(e) || 0));
  return bal;
}

// 충전 한 건을 누가 얼마 넣었나 → Map(member → 금액)
export function chargeShares(t, memberIds, value = Number(t.amount) || 0) {
  const out = new Map();
  const a = value;
  const k = Number(t.amount) > 0 ? value / Number(t.amount) : 1;
  const s = t.shares && typeof t.shares === 'object' ? Object.entries(t.shares).filter(([, v]) => Number(v) > 0) : [];
  if (s.length) for (const [id, v] of s) out.set(id, Number(v) * k);
  else if (memberIds.length) memberIds.forEach((id) => out.set(id, a / memberIds.length));
  return out;
}

// 용돈(개인 지갑) → 공금 지갑 옮기기. kind 는 withdraw 그대로 (DB 변경 없음)
const isOwnTransfer = (t, personal, poolIds) => t.kind === 'withdraw' && personal.has(t.from_wallet) && poolIds.has(t.wallet_id);

// 사람별: 낸 돈(충전 + 개인 돈 지출) · 쓴 몫 · 들고 있는 공금 · 이미 보낸 돈 · 차액
//   개인 지갑(personal, 주인 = holder): 충전은 주인 돈이라 정산과 무관, 그 지갑으로 낸 지출은 주인이 개인 돈으로 낸 것
//   차액 = 낸 돈 - 쓴 몫 - 들고 있는 공금 + 보낸 돈 - 받은 돈  (합은 0 → settleTransfers 로 송금 목록)
//   지갑에 들고 있는 사람이 없으면 남은 공금은 모두가 같이 들고 있는 것으로 침
//   toAmount(e) · topupValue(t): 계산할 통화로 환산 (원화 정산은 지갑 · 충전별 환율, lib/fx-settle.js)
//   parts: 차액을 나눈 내역 (합 = net)
//     pool 공금(넣은 돈 - 함께 쓴 몫 - 들고 있는 공금) · poolOwn 공금에서 개인 사용
//     advance 개인 돈 · 용돈으로 낸 것 · prepaid 사전 결제 · sent 이미 주고받은 돈
export function poolBalances({ expenses, topups = [], wallets = [], memberIds, toAmount,
  topupValue = (t) => Number(t.amount) || 0, transfers = [], transferValue = (t) => Number(t.amount) || 0 }) {
  const paid = new Map(); const owed = new Map(); const held = new Map(); const sent = new Map();
  const part = { pool: new Map(), poolOwn: new Map(), advance: new Map(), prepaid: new Map() };
  const plus = (m, id, v) => m.set(id, (m.get(id) || 0) + v);
  const personal = new Map(wallets.filter((w) => w.personal).map((w) => [w.id, w.holder || null]));
  const poolIds = new Set(wallets.filter((w) => !w.personal).map((w) => w.id));
  for (const t of topups) {
    if (isOwnTransfer(t, personal, poolIds)) {          // 용돈 → 공금: 주인이 공금을 더 낸 것
      const owner = personal.get(t.from_wallet); const v = topupValue(t);
      if (owner) { plus(paid, owner, v); plus(part.pool, owner, v); }
      continue;
    }
    if (t.kind !== 'charge' || personal.has(t.wallet_id)) continue;
    for (const [id, v] of chargeShares(t, memberIds, topupValue(t))) { plus(paid, id, v); plus(part.pool, id, v); }
  }
  for (const e of expenses) {
    const amt = toAmount(e);
    if (!amt || isSettled(e)) continue;
    const fromPool = poolIds.has(e.wallet_id);
    const bucket = e.prepaid ? part.prepaid : part.advance;
    let payer = null;
    if (!e.wallet_id && e.paid_by) payer = e.paid_by;
    else if (personal.has(e.wallet_id)) payer = personal.get(e.wallet_id);
    if (payer) { plus(paid, payer, amt); plus(bucket, payer, amt); }
    const o = owedParts(e, memberIds, amt);
    for (const [id, v] of o.shared) { plus(owed, id, v); plus(fromPool ? part.pool : bucket, id, -v); }
    for (const [id, v] of o.own) { plus(owed, id, v); plus(fromPool ? part.poolOwn : bucket, id, -v); }
  }
  const wb = walletBalances(wallets, topups, expenses, toAmount, topupValue);
  for (const w of wallets) {
    if (w.personal) continue;
    const b = wb.get(w.id) || 0;
    if (!b) continue;
    if (w.holder) { plus(held, w.holder, b); plus(part.pool, w.holder, -b); }
    else memberIds.forEach((id) => { plus(held, id, b / memberIds.length); plus(part.pool, id, -b / memberIds.length); });
  }
  for (const t of transfers) {
    const v = transferValue(t);
    if (!v || !t.from_member || !t.to_member) continue;
    plus(sent, t.from_member, v); plus(sent, t.to_member, -v);
  }
  const ids = [...new Set([...memberIds, ...paid.keys(), ...owed.keys(), ...held.keys(), ...sent.keys()])];
  return ids.map((id) => {
    const p = paid.get(id) || 0; const o = owed.get(id) || 0; const h = held.get(id) || 0; const x = sent.get(id) || 0;
    return { id, paid: p, owed: o, held: h, sent: x, net: p - o - h + x,
      parts: { ...Object.fromEntries(Object.entries(part).map(([k, m]) => [k, m.get(id) || 0])), sent: x } };
  });
}

// 충전 기록으로 낸 실제 환율 (현지 1 = 원화 ?) — 원화를 적은 충전만
export function chargedRate(topups) {
  let local = 0; let home = 0;
  for (const t of topups) {
    if (t.kind === 'charge' && Number(t.home_amount) > 0 && Number(t.amount) > 0) { local += Number(t.amount); home += Number(t.home_amount); }
  }
  return local > 0 ? home / local : null;
}
