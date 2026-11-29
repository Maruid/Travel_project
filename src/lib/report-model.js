// =====================================================================
// 여행 결산 내용: 결산 화면과 결산 이미지가 같이 씀 (순수 함수, node 테스트)
//  계산(ledger.tripReport)과 보여줄 글자까지 여기에서 정함 → 화면과 이미지의 숫자 · 말이 같음
//  hideAmounts: 금액 대신 비율 · 건수 · 일수, hideMembers: 이름과 사람별 몫을 뺌
//  색은 이름만 정함: theme.css 의 --color-report-cat-<catKey>
// =====================================================================
import { tripReport } from './ledger.js';
import { money, approxMoney, dayLabel, dateRange, todayIn } from './format.js';

export const CAT_KEY = { 음식: 'food', 교통: 'transit', 쇼핑: 'shopping', 카페: 'cafe', 관광: 'sight', 숙박: 'stay', 기타: 'etc' };
export const MAX_COLUMNS = 7;      // 날짜가 이보다 많으면 세로 막대 대신 가로 줄

export function percent(v, all) {
  if (!(all > 0)) return '0%';
  const x = (v / all) * 100;
  if (v > 0 && x < 0.05) return '<0.1%';
  return `${Math.round(x * 10) / 10}%`;
}
const ratio = (v, all) => (all > 0 ? Math.max(0, Math.min(1, v / all)) : 0);
const brief = (v, currency) => approxMoney(v, currency).replace(/^약 /, '');

const parts = (date) => date.split('-').map(Number);
export function periodText(trip) {
  const s = trip?.start_date; const e = trip?.end_date || s;
  if (!s) return [];
  const [y, m, d] = parts(s); const [y2, m2, d2] = parts(e);
  const from = `${y}. ${m}. ${d}`;
  if (s === e) return [from, '당일'];
  const days = dateRange(s, e).length;
  return [`${from} – ${y === y2 ? '' : `${y2}. `}${m2}. ${d2}`, days > 1 ? `${days - 1}박 ${days}일` : ''].filter(Boolean);
}

export function buildReport({ trip, members, expenses, toAmount, refundOf = () => 0, currency,
  includePrepaid = true, hideAmounts = false, hideMembers = false, today }) {
  const r = tripReport({ expenses, memberIds: members.map((m) => m.id), toAmount, includePrepaid });
  const rows = expenses.filter((e) => includePrepaid || !e.prepaid);
  const refunded = rows.reduce((s, e) => s + (refundOf(e) || 0), 0);
  const local = r.total - r.prepaid;
  const now = today || todayIn(trip?.timezone);

  // 지난 여행 날짜는 지출이 없어도 막대 자리를 둠 (아직 안 온 날은 뺌)
  const dayTotals = new Map(r.byDay.map((x) => [x.key, x.total]));
  const tripDays = dateRange(trip?.start_date, trip?.end_date).filter((k) => k <= now);
  if (dayTotals.size) for (const k of tripDays) if (!dayTotals.has(k)) dayTotals.set(k, 0);
  const dayList = [...dayTotals].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const peakTotal = Math.max(0, ...dayList.map(([, v]) => v));
  const spentDays = dayList.filter(([, v]) => v > 0).length;
  const days = dayList.map(([key, total]) => ({
    key, label: dayLabel(key).replace(/[()]/g, ''), ratio: ratio(total, peakTotal), peak: peakTotal > 0 && total === peakTotal,
    value: total > 0 ? (hideAmounts ? percent(total, local) : brief(total, currency)) : '–',
  }));
  const peak = peakTotal > 0 ? dayList.find(([, v]) => v === peakTotal) : null;
  const dayCount = tripDays.length || r.byDay.length;

  const cats = r.byCat.filter((x) => x.total > 0).map((x) => ({
    key: x.key, catKey: CAT_KEY[x.key] || 'etc', ratio: ratio(x.total, r.total), percent: percent(x.total, r.total),
    amount: hideAmounts ? '' : money(x.total, currency),
  }));

  const share = (v) => (hideAmounts ? percent(v, r.total) : money(v, currency));
  const people = !hideMembers && members.length > 1 ? r.byMember.map((x) => {
    const m = members.find((v) => v.id === x.id);
    return { id: x.id, name: m?.name || '?', color: m?.color, value: share(x.total), ratio: ratio(x.total, r.total) };
  }) : [];
  const split = hideAmounts ? `함께 쓴 돈 ${percent(r.shared, r.total)} · 개인 ${percent(r.personal, r.total)}`
    : `함께 쓴 돈 ${approxMoney(r.shared, currency)} · 개인 ${approxMoney(r.personal, currency)}`;

  const kpi = (label, value, sub = '') => ({ label, value, sub });
  const peakKpi = () => kpi('가장 많이 쓴 날', peak ? dayLabel(peak[0]) : '–',
    !peak ? '' : hideAmounts ? `현지 지출의 ${percent(peak[1], local)}` : approxMoney(peak[1], currency));
  const dailyKpi = (label) => (hideAmounts ? kpi('여행 일수', dayCount ? `${dayCount}일` : '–', `지출 ${r.count}건`)
    : kpi(label, dayCount ? approxMoney(local / dayCount, currency) : '–', dayCount ? `${dayCount}일 기준` : ''));
  const kpis = includePrepaid && r.prepaid > 0 ? [
    kpi('사전 결제', hideAmounts ? percent(r.prepaid, r.total) : approxMoney(r.prepaid, currency), hideAmounts ? '전체 중' : `전체의 ${percent(r.prepaid, r.total)}`),
    kpi('현지 지출', hideAmounts ? percent(local, r.total) : approxMoney(local, currency), hideAmounts ? '전체 중' : `전체의 ${percent(local, r.total)}`),
    dailyKpi('현지 하루 평균'),
  ] : [
    kpi('지출', `${r.count}건`, hideAmounts || !r.count ? '' : `한 건 ${approxMoney(r.total / r.count, currency)}`),
    dailyKpi('하루 평균'),
    peakKpi(),
  ];

  const top = r.top.map((e) => ({
    id: e.id, name: e.place_name || '(이름 없음)', category: e.category || '기타', catKey: CAT_KEY[e.category] || 'etc',
    note: `${e.category || '기타'}${e.prepaid ? ' · 사전' : ''}`, amount: hideAmounts ? '' : money(toAmount(e) || 0, currency),
  }));

  const note = [`${r.count}건`];
  if (refunded >= 1) note.push(hideAmounts ? '받은 택스리펀을 뺀 기준' : `받은 택스리펀 ${money(refunded, currency)}을 뺀 금액`);

  const dayTitle = includePrepaid && r.prepaid > 0 ? '언제 썼나 (현지 지출)' : '언제 썼나';
  const sections = [
    cats.length && { id: 'cats', title: '어디에 썼나' },
    peak && { id: 'days', title: dayTitle },
    people.length && r.total > 0 && { id: 'people', title: '함께 · 각자' },
    top.length && { id: 'top', title: top.length > 1 ? `큰 지출 TOP ${top.length}` : '큰 지출' },
  ].filter(Boolean).map((s, i) => ({ ...s, no: String(i + 1).padStart(2, '0') }));

  return {
    count: r.count,
    header: {
      kicker: 'TRAVEL REPORT',
      title: `${trip?.title || '여행'} 결산`,
      sub: [...periodText(trip), hideMembers ? '' : members.map((m) => m.name).join(', '), includePrepaid ? '사전 결제 포함' : '사전 결제 제외'].filter(Boolean),
    },
    hero: hideAmounts
      ? { label: '총 지출', value: `${r.count}건`, note: ['금액은 숨기고 비율로 보여줘요', ...note.slice(1)].join(' · ') }
      : { label: includePrepaid ? '총 여행 비용' : '현지에서 쓴 돈', value: money(r.total, currency), note: note.join(' · ') },
    kpis, sections,
    cats, topCat: cats[0] ? { name: cats[0].key, percent: cats[0].percent } : null,
    days, callout: peak && spentDays > 1 ? { day: dayLabel(peak[0]), percent: percent(peak[1], local) } : null,
    people, split, top,
  };
}

// store · settleData 에서 바로 만들기 (화면 · 이미지 공통)
export const reportOf = (store, d, opts) => buildReport({
  trip: store.trip,
  members: d.members.map((m) => ({ id: m.id, name: m.display_name, color: m.color })),
  expenses: d.expenses, toAmount: d.netAmount, refundOf: (e) => d.conv.refundValue(e),
  currency: d.budget.home_currency, ...opts,
});
