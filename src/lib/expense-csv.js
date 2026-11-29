// =====================================================================
// 지출 내역 CSV (순수 함수). 엑셀에서 한글이 깨지지 않게 BOM + CRLF
//  사전 결제까지 모두 넣음 (열로 구분). 원화(내 통화) 값은 정산 환율 기준
// =====================================================================
import { owedOf, isFundExpense, isSettled } from './settle.js';
import { refundPending, expectedRefund } from './refund.js';

const METHOD = { card: '카드', cash: '현금', other: '기타' };

// 따옴표 처리 + 글자 칸이 수식으로 실행되지 않게 (= + - @ 로 시작하면 앞에 ')
export function csvCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows) => `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

// d: settleData 결과. placeOf(id) → 장소 | null, nameOf(memberId) → 이름
export function expenseRows(d, { placeOf, nameOf }) {
  const H = d.budget.home_currency;
  const members = d.members;
  const ids = members.map((m) => m.id);
  const round = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const source = (e) => {
    if (e.wallet_id) return d.wallets.find((w) => w.id === e.wallet_id)?.name || '지갑';
    if (isFundExpense(e)) return '모은 여행비';
    return `개인 ${METHOD[e.method] || e.method || ''}`.trim();
  };
  const head = ['날짜', '시간', '사용처', '항목', '금액', '통화', `환산 금액(${H})`, `받은 환급(${H})`, `실제 비용(${H})`,
    '낸 곳', '낸 사람', '누구 몫', ...members.map((m) => `${m.display_name} 몫(${H})`),
    '사전 결제', '정산 끝남', '환급 대기 예상(지출 통화)', '연결한 장소', '위도', '경도', '메모'];
  const rows = [...d.expenses]
    .sort((a, b) => `${a.spent_date || ''} ${a.spent_time || ''}`.localeCompare(`${b.spent_date || ''} ${b.spent_time || ''}`))
    .map((e) => {
      const gross = d.conv.toAmount(e) || 0; const back = d.conv.refundValue(e) || 0;
      const owed = owedOf(e, ids, gross - back);
      const found = e.place_id ? placeOf(e.place_id) : null;
      const pl = found && !found.deleted_at ? found : null;
      const split = e.split_with?.length ? e.split_with : ids;
      const who = [...owed.keys()];
      return [e.spent_date || '', String(e.spent_time || '').slice(0, 5), e.place_name || '', e.category || '기타',
        Number(e.amount) || 0, e.currency || '', round(gross), round(back), round(gross - back),
        source(e), e.paid_by ? nameOf(e.paid_by) : '', (who.length ? who : split).map(nameOf).join(' · '),
        ...ids.map((id) => round(owed.get(id) || 0)),
        e.prepaid ? 'Y' : '', isSettled(e) ? 'Y' : '', refundPending(e) ? expectedRefund(e) : '',
        pl?.name || '', e.lat ?? pl?.lat ?? '', e.lng ?? pl?.lng ?? '', e.note || ''];
    });
  return [head, ...rows];
}
