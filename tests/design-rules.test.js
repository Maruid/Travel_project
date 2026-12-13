// 새 디자인으로 바꾼 파일 검사 (docs/design/DESIGN_RULES.md). 화면을 바꿀 때마다 목록에 더함
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const DONE = [
  'src/views/admin.js', 'src/views/tabs/admin-info.js',
  'src/views/recommend.js', 'src/views/ai-plan.js', 'src/views/ai-guide.js',
  'src/components/photos.js', 'src/lib/pwa.js',
  'src/views/tabs/schedule.js', 'src/views/tabs/places.js', 'src/views/tabs/guides.js', 'src/views/tabs/todos.js', 'src/lib/todo-view.js', 'src/views/trip.js', 'src/views/theme-settings.js',
  'src/components/add-actions.js', 'src/components/transports.js', 'src/components/ui.js', 'src/components/picker.js', 'src/views/expense-editor.js', 'src/components/keypad.js',
  'src/views/tabs/budget.js', 'src/views/move-editor.js', 'src/views/fund-editor.js',
  'src/views/tabs/settle.js', 'src/views/tabs/settle-flow.js', 'src/views/tabs/settle-refund.js', 'src/views/refund-receive.js',
  'src/views/report-view.js', 'src/views/report-export.js', 'src/views/spend-map.js', 'src/components/fx-calc.js',
  'src/views/home.js', 'src/components/app-settings.js', 'src/lib/install.js',
  'src/views/tabs/more.js', 'src/components/account.js', 'src/components/how-to.js', 'src/views/map-settings.js',
  'src/views/place-import.js', 'src/views/create.js', 'src/views/join.js', 'src/views/view.js', 'src/lib/native.js',
];
const BAD = {
  '임의 값 [..]': /(?<![\w-])(?:text|bg|border|rounded|w|h|p|m|gap|top|left)-\[[^\]]+\](?!\s*=)/g,
  '직접 색값': /#[0-9a-fA-F]{6}\b/g,
  'Font Awesome 태그': /fa-solid|fa-brands/g,
  '아이콘 대신 쓴 이모지': /[\u{1F300}-\u{1FAFF}✓★▶↻❤]/gu,
};

test('바꾼 화면에는 임의 값 · Font Awesome · 이모지가 없음', () => {
  const hits = [];
  for (const f of DONE) {
    readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').split('\n').forEach((line, i) => {
      for (const [label, rx] of Object.entries(BAD)) {
        // 고르기 창의 데이터 색 기본값은 데이터 구분 색 (규칙 8장)
        if (label === '직접 색값' && line.includes("'#94a3b8'")) continue;
        if (label === '직접 색값' && (line.startsWith('const COLORS') || line.startsWith('const CAT_COLORS'))) continue;   // 사용자가 고르는 카드 색
        if (label === '직접 색값' && line.includes("'#64748b'")) continue;
        for (const m of line.matchAll(rx)) hits.push(`${f}:${i + 1} ${label} ${m[0]}`);
      }
    });
  }
  assert.deepEqual(hits, []);
});
