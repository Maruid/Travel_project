// 경비 화면들이 같이 쓰는 데이터 읽기 (store → 정산 계산)
import { poolBalances, settleTransfers } from './settle.js';
import { homeConverters } from './fx-settle.js';

export const kindOf = (t) => t.kind || 'budget';
export const moneyMode = (store) => store.budget?.money_mode || 'personal';
export const isPool = (store) => moneyMode(store) !== 'personal';
export const hasV20 = (store) => 'rate_mode' in (store.budget || {});   // migration_020 적용 여부
export const hasV21 = (store) => 'fund_total' in (store.budget || {});  // migration_021 (택스리펀 · 모은 여행비)
export const fundOf = (budget) => ({ total: budget?.fund_total ?? null, shares: budget?.fund_shares || null,
  left: budget?.fund_left ?? null, holder: budget?.fund_holder || null });

// 금액을 현지통화 기준으로 (다른 통화로 쓴 지출은 home 통화를 거쳐 환산)
export function toLocal(store, amount, currency) {
  const b = store.budget || {};
  if (!currency || currency === b.local_currency) return Number(amount) || 0;
  if (currency === b.home_currency && Number(b.rate) > 0) return (Number(amount) || 0) / Number(b.rate);
  return Number(amount) || 0;   // 그 외 통화는 환산하지 않음
}

// 공금 먼저 → 개인, 그 안에서 카드 → 현금
export const walletsOf = (store) => store.list('trip_wallets').sort((a, b) => (!!a.personal - !!b.personal)
  || (a.kind === b.kind ? 0 : a.kind === 'card' ? -1 : 1) || (a.sort_order ?? 0) - (b.sort_order ?? 0));

// 원화(내 통화) 기준 정산
export function settleData(store) {
  const budget = store.budget || { local_currency: 'KRW', home_currency: 'KRW', rate: 1 };
  const members = store.activeMembers();
  const pool = isPool(store);
  const wallets = pool ? walletsOf(store) : [];
  const allTopups = store.list('budget_topups');
  const topups = pool ? allTopups.filter((t) => kindOf(t) === 'charge' || kindOf(t) === 'withdraw') : [];
  const sentRows = allTopups.filter((t) => kindOf(t) === 'settle');
  const expenses = store.list('expenses');
  const localOf = (e) => toLocal(store, e.amount, e.currency);
  const mode = budget.rate_mode || 'charged';
  const conv = homeConverters({ budget, wallets, topups, expenses, localOf, mode });
  const balances = poolBalances({ expenses, topups, wallets, memberIds: members.map((m) => m.id), toAmount: conv.toAmount,
    topupValue: conv.topupValue, transfers: sentRows, transferValue: conv.transferValue,
    fund: fundOf(budget), refundValue: conv.refundValue });
  // 환급을 뺀 실제 비용 (결산 · 지도)
  const netAmount = (e) => (conv.toAmount(e) || 0) - conv.refundValue(e);
  const transfers = settleTransfers(balances, budget.home_currency);
  return { budget, members, pool, wallets, topups, sentRows, expenses, localOf, mode, conv, balances, flow: balances.flow, transfers, netAmount };
}
