// =====================================================================
// 택스리펀 (순수 함수): 나라별 추천 세율 · 예상 환급액 · 받은 금액 나누기
//  금액은 세금 포함 가격 기준 → 환급 예상 = 대상 금액 × 세율 / (100 + 세율)
//  추천값은 표준 세율. 수수료 때문에 실제 환급은 이보다 적을 수 있음 (2026-11 확인)
// =====================================================================
import { roundFor } from './settle.js';

export const REFUND_COUNTRIES = [
  { code: 'JP', name: '일본', currency: 'JPY', rates: [10, 8], note: '식품 · 음료 등은 8%' },
  { code: 'KR', name: '한국', currency: 'KRW', rates: [10], note: '수수료를 빼면 실제 환급은 더 적어요' },
  { code: 'TW', name: '대만', currency: 'TWD', rates: [5] },
  { code: 'TH', name: '태국', currency: 'THB', rates: [7] },
  { code: 'SG', name: '싱가포르', currency: 'SGD', rates: [9] },
  { code: 'AU', name: '호주', currency: 'AUD', rates: [10] },
  { code: 'AE', name: '아랍에미리트', currency: 'AED', rates: [5] },
  { code: 'CH', name: '스위스', currency: 'CHF', rates: [8.1] },
  { code: 'FR', name: '프랑스', currency: 'EUR', rates: [20], note: '수수료를 빼면 실제 환급은 훨씬 적어요' },
  { code: 'DE', name: '독일', currency: 'EUR', rates: [19], note: '수수료를 빼면 실제 환급은 훨씬 적어요' },
  { code: 'IT', name: '이탈리아', currency: 'EUR', rates: [22], note: '수수료를 빼면 실제 환급은 훨씬 적어요' },
  { code: 'ES', name: '스페인', currency: 'EUR', rates: [21], note: '수수료를 빼면 실제 환급은 훨씬 적어요' },
];

// 통화로 나라가 하나로 정해질 때만 (유로는 나라를 직접 골라야 함)
export function countryOf(currency) {
  const list = REFUND_COUNTRIES.filter((c) => c.currency === currency);
  return list.length === 1 ? list[0] : null;
}

export const isRefundTarget = (e) => Number(e?.refund_rate) > 0;
export const refundReceived = (e) => Number(e?.refund_got) > 0 && !!e.refund_to;
export const refundPending = (e) => isRefundTarget(e) && !refundReceived(e);

export function refundBase(e) {
  const a = Number(e.amount) || 0;
  const b = Number(e.refund_base);
  return b > 0 ? Math.min(b, a) : a;
}

// 예상 환급액 (지출 통화). 정수 통화는 내림
export function expectedRefund(e) {
  if (!isRefundTarget(e)) return 0;
  const r = Number(e.refund_rate);
  const v = (refundBase(e) * r) / (100 + r);
  const round = roundFor(e.currency);
  return round(0.4) === 0 ? Math.floor(v + 1e-9) : round(v);
}

// 받은 합계를 항목의 예상액 비율대로 나눔 (합이 정확히 맞게)
export function allocateRefund(items, total, currency) {
  const round = roundFor(currency);
  const sum = items.reduce((s, x) => s + x.weight, 0);
  let left = total; let w = sum;
  return items.map((x, i) => {
    const v = i === items.length - 1 || !(w > 0) ? round(left) : round((left * x.weight) / w);
    left -= v; w -= x.weight;
    return [x.id, v];
  });
}
