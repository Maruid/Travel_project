// 저장한 시각(UTC ISO) ↔ 여행지 시간의 날짜 · 시각 (순수 함수, node 테스트)
//  시간대를 모르거나 잘못되면 UTC 로 봄 (format.todayIn 과 같음)
const partsIn = (ms, timezone) => {
  const opts = { timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  let fmt;
  try { fmt = new Intl.DateTimeFormat('en-US', opts); } catch { fmt = new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }); }
  return Object.fromEntries(fmt.formatToParts(ms).map((p) => [p.type, p.value]));
};

// → { date: 'YYYY-MM-DD', time: 'HH:MM' } | null
export function toZoned(iso, timezone) {
  const ms = Date.parse(iso || '');
  if (Number.isNaN(ms)) return null;
  const p = partsIn(ms, timezone);
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

// 여행지의 날짜 · 시각 → UTC ISO | null
export function fromZoned(date, time, timezone) {
  const wall = Date.parse(`${date}T${String(time || '').slice(0, 5)}:00Z`);
  if (Number.isNaN(wall)) return null;
  const offset = (ms) => { const z = toZoned(new Date(ms).toISOString(), timezone); return Date.parse(`${z.date}T${z.time}:00Z`) - ms; };
  // 서머타임 경계에서도 맞도록 두 번 맞춤
  const first = wall - offset(wall);
  return new Date(wall - offset(first)).toISOString();
}
