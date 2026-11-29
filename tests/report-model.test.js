// 결산 화면 · 이미지가 같이 쓰는 내용 (lib/report-model.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildReport, percent, periodText, CAT_KEY } from '../src/lib/report-model.js';
import { EXPENSE_CATS } from '../src/lib/expense-view.js';

const trip = { title: '오사카 여행', start_date: '2026-11-26', end_date: '2026-11-29' };
const members = [{ id: 'a', name: '준', color: '#38bdf8' }, { id: 'b', name: '현', color: '#f472b6' }];
const e = (id, amount, category, spent_date, extra = {}) => ({ id, amount, category, spent_date, place_name: `곳 ${id}`, ...extra });
const expenses = [
  e('1', 400000, '교통', '2026-10-01', { prepaid: true }),
  e('2', 100000, '음식', '2026-11-26'),
  e('3', 300000, '음식', '2026-11-27'),
  e('4', 200000, '쇼핑', '2026-11-27'),
];
const build = (opts = {}) => buildReport({ trip, members, expenses, toAmount: (x) => x.amount, currency: 'KRW', today: '2026-12-01', ...opts });
const allText = (m) => JSON.stringify([m.header, m.hero, m.kpis, m.cats.map((c) => [c.amount, c.percent]), m.days.map((d) => d.value), m.callout, m.people.map((p) => p.value), m.split, m.top.map((t) => [t.note, t.amount])]);

test('총액 · 핵심 수치 · 날짜별 (사전 결제 포함)', () => {
  const m = build();
  assert.equal(m.hero.value, '1,000,000원');
  assert.deepEqual(m.kpis.map((k) => k.label), ['사전 결제', '현지 지출', '현지 하루 평균']);
  assert.deepEqual(m.kpis.map((k) => k.value), ['약 40만원', '약 60만원', '약 15만원']);
  assert.deepEqual(m.days.map((d) => d.label), ['11/26 목', '11/27 금', '11/28 토', '11/29 일']);
  assert.deepEqual(m.days.map((d) => d.value), ['10만원', '50만원', '–', '–']);
  assert.deepEqual(m.callout, { day: '11/27 (금)', percent: '83.3%' });
  assert.deepEqual(m.cats.map((c) => [c.key, c.percent]), [['교통', '40%'], ['음식', '40%'], ['쇼핑', '20%']]);
  assert.deepEqual(m.sections.map((s) => `${s.no} ${s.id}`), ['01 cats', '02 days', '03 people', '04 top']);
  assert.equal(m.header.sub.join(' · '), '2026. 11. 26 – 11. 29 · 3박 4일 · 준, 현 · 사전 결제 포함');
});

test('사전 결제를 빼면 현지 지출 기준의 다른 핵심 수치', () => {
  const m = build({ includePrepaid: false });
  assert.equal(m.hero.value, '600,000원');
  assert.deepEqual(m.kpis.map((k) => k.label), ['지출', '하루 평균', '가장 많이 쓴 날']);
  assert.equal(m.kpis[2].value, '11/27 (금)');
});

test('여행 중에는 지난 날짜까지만 평균을 냄', () => {
  const m = build({ today: '2026-11-27' });
  assert.equal(m.kpis[2].value, '약 30만원');
  assert.equal(m.days.length, 2);
});

test('금액 숨기기: 어느 글자에도 금액이 없음', () => {
  for (const includePrepaid of [true, false]) {
    const m = build({ hideAmounts: true, includePrepaid, refundOf: () => 1000 });
    assert.doesNotMatch(allText(m), /\d원|만원|약 /);
    assert.equal(m.hero.value, `${m.count}건`);
  }
});

test('사람별 몫 빼기: 이름도 빠지고 번호가 이어짐', () => {
  const m = build({ hideMembers: true });
  assert.deepEqual(m.people, []);
  assert.ok(!m.header.sub.join().includes('준'));
  assert.deepEqual(m.sections.map((s) => s.no), ['01', '02', '03']);
});

test('지출이 없거나 날짜가 없는 여행도 깨지지 않음', () => {
  const empty = build({ expenses: [] });
  assert.deepEqual([empty.sections, empty.callout, empty.topCat], [[], null, null]);
  const noDates = build({ trip: { title: '여행' } });
  assert.equal(noDates.days.length, 2);
  assert.equal(noDates.header.sub[0], '준, 현');
});

test('비율 · 기간 글자', () => {
  assert.equal(percent(1, 3), '33.3%');
  assert.equal(percent(1, 100000), '<0.1%');
  assert.equal(percent(0, 0), '0%');
  assert.deepEqual(periodText({ start_date: '2026-12-31', end_date: '2027-01-01' }), ['2026. 12. 31 – 2027. 1. 1', '1박 2일']);
  assert.deepEqual(periodText({ start_date: '2026-11-26' }), ['2026. 11. 26', '당일']);
});

test('항목마다 보고서 색이 theme.css 에 있음', () => {
  const theme = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8');
  for (const c of EXPENSE_CATS) assert.ok(theme.includes(`--color-report-cat-${CAT_KEY[c]}:`), c);
});
