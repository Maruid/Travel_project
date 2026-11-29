// =====================================================================
// 원화 정산: 환전할 때 실제로 낸 원화를 기준으로 환산 (순수 함수)
//  - 충전 한 건의 환율 = 빠져나간 원 ÷ 받은 현지 금액
//      원화를 안 적었으면 설정 환율(missing), 설정 환율과 2배 넘게 다르면 입력 실수로 보고 설정 환율(odd)
//  - 지갑 환율 = 그 지갑에 들어온 돈의 가중 평균. 인출은 뺀 지갑의 환율을 그대로 가져감
//    (용돈 → 공금 옮기기도 같음: 용돈 지갑 환율로 공금에 들어옴)
//  - 지갑 없이 개인 돈으로 낸 현지 지출은 설정 환율
// =====================================================================
export const ODD_RATIO = 2;

export function chargeRate(t, fallback) {
  const a = Number(t.amount); const h = Number(t.home_amount);
  if (!(a > 0) || !(h > 0)) return { rate: fallback, status: 'missing' };
  const r = h / a;
  if (fallback > 0 && (r > fallback * ODD_RATIO || r < fallback / ODD_RATIO)) return { rate: fallback, status: 'odd' };
  return { rate: r, status: 'ok' };
}

// localOf(e): 지출을 현지 통화로
export function walletRates({ wallets, topups, fallback }) {
  let rates = new Map(wallets.map((w) => [w.id, fallback]));
  // 인출 · 옮기기가 이어질 수 있어 몇 번 반복해서 맞춤
  for (let pass = 0; pass < 4; pass++) {
    const next = new Map();
    for (const w of wallets) {
      let inL = 0; let inH = 0;
      for (const t of topups) {
        const a = Number(t.amount) || 0;
        if (t.kind === 'charge' && t.wallet_id === w.id) { inL += a; inH += a * chargeRate(t, fallback).rate; }
        if (t.kind === 'withdraw' && t.wallet_id === w.id) { inL += a; inH += a * (rates.get(t.from_wallet) ?? fallback); }
      }
      next.set(w.id, inL > 0 ? inH / inL : fallback);
    }
    rates = next;
  }
  return rates;
}

// 원화 정산에 쓸 환산 함수 묶음
//  mode: 'charged'(환전한 환율) | 'fixed'(설정 환율 하나)
export function homeConverters({ budget, wallets = [], topups = [], localOf, mode = 'charged' }) {
  const fallback = Number(budget?.rate) > 0 ? Number(budget.rate) : 1;
  const same = budget?.local_currency === budget?.home_currency;
  const fixed = mode === 'fixed' || same;
  const rates = fixed ? new Map() : walletRates({ wallets, topups, fallback });
  const rateOf = (walletId) => (fixed ? fallback : rates.get(walletId) ?? fallback);
  const toAmount = (e) => {
    if (e.currency && e.currency === budget?.home_currency && !same) return Number(e.amount) || 0;
    return (localOf(e) || 0) * (e.wallet_id ? rateOf(e.wallet_id) : fallback);
  };
  const topupValue = (t) => {
    const a = Number(t.amount) || 0;
    if (fixed) return a * fallback;
    if (t.kind === 'withdraw') return a * rateOf(t.from_wallet);
    return a * chargeRate(t, fallback).rate;
  };
  const transferValue = (t) => (Number(t.home_amount) > 0 ? Number(t.home_amount) : (Number(t.amount) || 0) * fallback);
  // 받은 환급액: 내 통화로 받았으면 그대로, 지출과 같은 통화면 그 지출과 같은 환율
  const refundValue = (e) => {
    const got = Number(e.refund_got) || 0;
    if (!(got > 0) || !e.refund_to) return 0;
    const cur = e.refund_currency || e.currency;
    if (cur === budget?.home_currency && !same) return got;
    if (cur === e.currency && Number(e.amount) > 0) return (got * toAmount(e)) / Number(e.amount);
    return got * fallback;
  };
  const charges = topups.filter((t) => t.kind === 'charge');
  const issues = fixed ? { missing: [], odd: [] } : {
    missing: charges.filter((t) => chargeRate(t, fallback).status === 'missing'),
    odd: charges.filter((t) => chargeRate(t, fallback).status === 'odd'),
  };
  return { toAmount, topupValue, transferValue, refundValue, rateOf, fallback, issues };
}
