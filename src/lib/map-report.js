// =====================================================================
// 지도 이미지 내용 (순수 함수, node 테스트): 날짜별 지점 · 순서 · 중복 · 숙소 · 전체 요약
//  - 지점 = 지출(사전 결제 제외) + 다녀온 곳(places.visited_at, 여행지 시간). 그릴 때만 합치고 기록은 만들지 않음
//  - 같은 날 같은 장소의 지출은 한 지점. 장소 연결이 없으면 이름이 같고 50m 안일 때만 합침
//  - 지출한 곳은 다녀온 곳으로 또 넣지 않음. 숙소는 숙소로만
//  - 순서: 시각이 있는 것(시간순) → 없는 것(선에서 뺌). 위치가 없으면 목록에만
// =====================================================================
import { dateRange, distanceKm, dayLabel, money } from './format.js';
import { toZoned } from './zoned-time.js';
import { dayStays } from './route-plan.js';
import { topCategory } from './map-cluster.js';
import { CAT_KEY, percent, periodText } from './report-model.js';

export const NEAR_KM = 0.05;
export const TOP_SPOTS = 5;
const AUTO_LOC = '현재 위치에서 기록';       // 자동으로 붙은 말은 장소 이름이 아님
const norm = (s) => String(s || '').normalize('NFKC').replace(/\s/g, '').toLowerCase();
const located = (p) => p.lat != null && p.lng != null;
const sameSpot = (a, b) => {
  if (a.placeId && b.placeId) return a.placeId === b.placeId;
  return located(a) && located(b) && norm(a.name) === norm(b.name) && distanceKm(a, b) <= NEAR_KM;
};

function spotOf(e, place) {
  const lat = e.lat ?? place?.lat ?? null; const lng = e.lng ?? place?.lng ?? null;
  const own = e.loc_name === AUTO_LOC ? null : e.loc_name;
  return { placeId: place?.id || null, name: place?.name || own || e.place_name || '(이름 없음)',
    lat: lat == null ? null : Number(lat), lng: lng == null ? null : Number(lng) };
}

// 시각이 있는 것 먼저(시간순), 없는 것은 뒤(큰 금액부터)
const byTime = (a, b) => (a.time && b.time ? a.time.localeCompare(b.time) : a.time ? -1 : b.time ? 1 : b.amount - a.amount);

export function collectMap({ trip, expenses, places, dayRows = [], toAmount, isLodging = () => false, includeVisits = true }) {
  const placeById = new Map(places.map((p) => [p.id, p]));
  const tripDays = dateRange(trip?.start_date, trip?.end_date);
  const stayIds = new Set(dayRows.map((d) => d.stay_place_id).filter(Boolean));
  const lodging = (p) => stayIds.has(p.id) || isLodging(p);
  const days = new Map();
  const dayOf = (date) => { if (!days.has(date)) days.set(date, []); return days.get(date); };
  const spentAt = new Set();

  for (const e of expenses) {
    if (e.prepaid) continue;
    const spot = spotOf(e, e.place_id ? placeById.get(e.place_id) : null);
    if (spot.placeId) spentAt.add(spot.placeId);
    const list = dayOf(e.spent_date);
    let point = list.find((p) => sameSpot(p, spot));
    if (!point) { point = { ...spot, kind: 'expense', rows: [], amount: 0, time: null }; list.push(point); }
    else if (!located(point) && located(spot)) Object.assign(point, { lat: spot.lat, lng: spot.lng });
    point.rows.push(e);
    point.amount += toAmount(e) || 0;
    const time = e.spent_time ? String(e.spent_time).slice(0, 5) : null;
    if (time && (!point.time || time < point.time)) point.time = time;
  }

  const excluded = [];
  if (includeVisits) {
    for (const p of places) {
      const at = toZoned(p.visited_at, trip?.timezone);
      if (!at || lodging(p)) continue;
      const spot = { placeId: p.id, name: p.name, lat: p.lat == null ? null : Number(p.lat), lng: p.lng == null ? null : Number(p.lng) };
      if (tripDays.length && !tripDays.includes(at.date)) {
        if (!spentAt.has(p.id)) excluded.push({ id: p.id, name: p.name, date: at.date, time: at.time });
        continue;
      }
      const list = dayOf(at.date);
      // 지출에 장소 연결이 없어도 같은 자리 · 같은 이름이면 지출한 곳
      if (list.some((q) => sameSpot(q, spot) || (!q.placeId && sameSpot(q, { ...spot, placeId: null })))) continue;
      list.push({ ...spot, kind: 'visit', rows: [], amount: 0, time: at.time });
    }
  }

  const stayPoint = (id) => {
    const p = id ? placeById.get(id) : null;
    return p && located(p) ? { placeId: p.id, name: p.name, lat: Number(p.lat), lng: Number(p.lng) } : null;
  };
  const out = [...days].sort(([a], [b]) => String(a).localeCompare(String(b))).map(([date, list]) => {
    const points = list.sort(byTime);
    let no = 0;
    for (const p of points) {
      p.no = located(p) ? ++no : null;
      p.category = p.kind === 'expense' ? topCategory(p.rows, toAmount) : null;
    }
    const index = tripDays.indexOf(date);
    const stays = index >= 0 ? dayStays(dayRows, date, (id) => placeById.has(id), { lastDate: trip.end_date }) : { start: null, end: null };
    return { date, dayNo: index >= 0 ? index + 1 : null, points, start: stayPoint(stays.start), end: stayPoint(stays.end) };
  });
  return { days: out, excluded: excluded.sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)), tripDayCount: tripDays.length };
}

// 여러 날의 같은 자리를 하나로. 지출이 많은 순으로 TOP_SPOTS 곳에 순위
export function overviewSpots(days, toAmount) {
  const spots = [];
  for (const d of days) {
    for (const p of d.points.filter(located)) {
      let s = spots.find((x) => sameSpot(x, p));
      if (!s) { s = { placeId: p.placeId, name: p.name, lat: p.lat, lng: p.lng, amount: 0, rows: [] }; spots.push(s); }
      s.amount += p.amount;
      s.rows.push(...p.rows);
    }
  }
  spots.sort((a, b) => b.amount - a.amount);
  spots.forEach((s, i) => {
    s.category = s.rows.length ? topCategory(s.rows, toAmount) : null;
    s.rank = s.rows.length && i < TOP_SPOTS ? i + 1 : null;
  });
  return spots;
}

// 글자까지 정한 지도 이미지 내용
//  opts: { withOverview, includeVisits, hideAmounts, hideMembers }
export function buildMapReport(input) {
  const { trip, currency, toAmount, members = [], hideAmounts = false, hideMembers = false, withOverview = true } = input;
  const data = collectMap(input);
  const tripName = trip?.title || '여행';
  const sum = (list) => list.reduce((s, p) => s + p.amount, 0);
  const cash = (v) => (hideAmounts ? '' : money(v, currency));
  const shortDay = (date) => dayLabel(date).replace(' (', '(');
  const row = (p) => ({
    no: p.no, kind: p.kind, name: p.name, time: p.time || '–', lat: p.lat, lng: p.lng, timed: !!p.time,
    catKey: p.category ? CAT_KEY[p.category] || 'etc' : null,
    type: p.kind === 'visit' ? '다녀옴' : `${p.category}${p.rows.length > 1 ? ` ${p.rows.length}건` : ''}`,
    note: p.no ? '' : '위치 없음', amount: p.kind === 'visit' ? '' : cash(p.amount),
  });

  const days = data.days.map((d) => {
    const spent = d.points.filter((p) => p.kind === 'expense');
    const count = spent.reduce((s, p) => s + p.rows.length, 0);
    const visits = d.points.length - spent.length;
    const biggest = spent.reduce((a, p) => (!a || p.amount > a.amount ? p : a), null);
    const total = sum(spent);
    return {
      date: d.date, total, start: d.start, end: d.end,
      header: {
        kicker: d.dayNo ? `DAY ${d.dayNo} / ${data.tripDayCount}` : 'DAY LOG',
        title: `${shortDay(d.date)} 하루 동선`,
        sub: [tripName, hideMembers ? '' : members.join(', '), '사전 결제 제외'].filter(Boolean),
      },
      kpis: [
        { label: '들른 곳', value: `${d.points.length}곳`, sub: visits ? `다녀옴 ${visits}곳 포함` : '' },
        hideAmounts ? { label: '지출', value: `${count}건`, sub: '' } : { label: '하루 지출', value: money(total, currency), sub: `${count}건` },
        !biggest ? { label: '가장 큰 지출', value: '–', sub: '' }
          : hideAmounts ? { label: '가장 큰 지출', value: biggest.name, sub: biggest.category }
            : { label: '가장 큰 지출', value: money(biggest.amount, currency), sub: biggest.name },
      ],
      rows: d.points.map(row),
    };
  });

  let overview = null;
  if (withOverview && data.days.length) {
    const spots = overviewSpots(data.days, toAmount);
    const total = days.reduce((s, d) => s + d.total, 0);
    const max = Math.max(0, ...days.map((d) => d.total));
    overview = {
      header: {
        kicker: 'SPENDING MAP', title: '어디에서 많이 썼나',
        sub: [tripName, ...periodText(trip).slice(0, 1), '사전 결제 제외'].filter(Boolean),
      },
      spots: spots.map((s) => ({ lat: s.lat, lng: s.lng, name: s.name, amount: s.amount, rank: s.rank,
        catKey: s.category ? CAT_KEY[s.category] || 'etc' : null })),
      days: data.days.map((d, i) => ({
        label: d.dayNo ? `DAY ${d.dayNo}` : '그 밖', date: shortDay(d.date), ratio: max > 0 ? days[i].total / max : 0,
        value: hideAmounts ? percent(days[i].total, total) : money(days[i].total, currency),
      })),
      top: spots.filter((s) => s.rank).map((s) => ({
        rank: s.rank, name: s.name, catKey: CAT_KEY[s.category] || 'etc', type: `${s.category} ${s.rows.length}건`, amount: cash(s.amount),
      })),
    };
  }

  const noPlace = data.days.flatMap((d) => d.points).filter((p) => !p.no);
  return {
    overview, days, excluded: data.excluded,
    hasMap: data.days.some((d) => d.points.some(located)),
    noLocation: noPlace.length,
  };
}
