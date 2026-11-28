// =====================================================================
// 원화 정산: 환전할 때 실제로 낸 원화를 기준으로 환산 (순수 함수)
//  - 충전 한 건의 환율 = 빠져나간 원 ÷ 받은 현지 금액
//      원화를 안 적었으면 설정 환율(missing), 설정 환율과 2배 넘게 다르면 입력 실수로 보고 설정 환율(odd)
//  - 지갑 환율 = 그 지갑에 들어온 돈의 가중 평균. 인출은 뺀 지갑의 환율을 그대로 가져감
//  - 지갑이 모자라게 쓰였고 메우는 지갑(cover_wallet)이 있으면, 모자란 만큼은 그 지갑 환율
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
export function walletRates({ wallets, topups, expenses, localOf, fallback }) {
  let rates = new Map(wallets.map((w) => [w.id, fallback]));
  // 인출 · 메우는 지갑이 서로를 참조하므로 몇 번 반복해서 맞춤
  for (let pass = 0; pass < 4; pass++) {
    const next = new Map();
    for (const w of wallets) {
      let inL = 0; let inH = 0; let outL = 0;
      for (const t of topups) {
        const a = Number(t.amount) || 0;
        if (t.kind === 'charge' && t.wallet_id === w.id) { inL += a; inH += a * chargeRate(t, fallback).rate; }
        if (t.kind === 'withdraw' && t.wallet_id === w.id) { inL += a; inH += a * (rates.get(t.from_wallet) ?? fallback); }
        if (t.kind === 'withdraw' && t.from_wallet === w.id) outL += a;
      }
      for (const e of expenses) if (e.wallet_id === w.id) outL += localOf(e) || 0;
      const short = outL - inL;
      const cover = w.cover_wallet && w.cover_wallet !== w.id ? rates.get(w.cover_wallet) : null;
      let r = inL > 0 ? inH / inL : cover ?? fallback;
      if (short > 0.005 && cover != null) r = (inH + short * cover) / outL;
      next.set(w.id, r);
    }
    rates = next;
  }
  return rates;
}

// 원화 정산에 쓸 환산 함수 묶음
//  mode: 'charged'(환전한 환율) | 'fixed'(설정 환율 하나)
export function homeConverters({ budget, wallets = [], topups = [], expenses = [], localOf, mode = 'charged' }) {
  const fallback = Number(budget?.rate) > 0 ? Number(budget.rate) : 1;
  const same = budget?.local_currency === budget?.home_currency;
  const fixed = mode === 'fixed' || same;
  const rates = fixed ? new Map() : walletRates({ wallets, topups, expenses, localOf, fallback });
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
  const charges = topups.filter((t) => t.kind === 'charge');
  const issues = fixed ? { missing: [], odd: [] } : {
    missing: charges.filter((t) => chargeRate(t, fallback).status === 'missing'),
    odd: charges.filter((t) => chargeRate(t, fallback).status === 'odd'),
  };
  return { toAmount, topupValue, transferValue, rateOf, fallback, issues };
}
