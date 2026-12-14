// =====================================================================
// 관리자 보기의 "관리" 탭 (설정 탭 자리, 읽기 전용)
//   여행 정보 · 멤버 · 데이터 양 · 여행 삭제(관리자). 고치는 기능은 없음
// =====================================================================
import { html, setHTML, delegate } from '../../lib/dom.js';
import { toast, ask } from '../../components/ui.js';
import { ic } from '../../lib/icon-html.js';
import { supabase, errorText } from '../../lib/supabase.js';
import { navigate } from '../../router.js';
import { color } from '../../lib/safe.js';
import { shortDateRange, dotDate } from '../../lib/format.js';

const ago = (ts) => {
  if (!ts) return '없음';
  const m = Math.round((Date.now() - new Date(ts)) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 1440) return `${Math.round(m / 60)}시간 전`;
  return `${Math.round(m / 1440)}일 전`;
};

export function mount(root, store) {
  function update() {
    const t = store.trip;
    const members = store.activeMembers();
    const lastSeen = members.map((m) => m.last_seen_at).filter(Boolean).sort().pop();
    const counts = [
      ['장소', store.list('places').length], ['일정', store.list('itinerary_items').length],
      ['가이드', store.list('guides').length], ['지출', store.list('expenses').length],
      ['할 일', store.list('todos').length], ['사진', store.list('trip_images').length],
    ];
    setHTML(root, html`
      <div id="admin-info-wrap" class="p-4 space-y-5">
        <section class="flex items-center gap-3">
          <span class="text-title2 flex-shrink-0">${t.cover_emoji || '✈️'}</span>
          <div class="flex-1 min-w-0">
            <p class="text-headline font-semibold text-text truncate">${t.title}</p>
            <p class="text-label2 text-text-2 truncate">${[t.destination, shortDateRange(t.start_date, t.end_date), t.timezone].filter(Boolean).join(' · ')}</p>
          </div>
        </section>
        <p class="flex gap-2 p-3 rounded-12 bg-fill text-label2 text-text-2 break-keep">${ic('lock', 16, 'mt-0.5')}<span>관리자 보기는 읽기 전용이에요. 고치려면 초대 링크로 참여해야 해요. 열어 봐도 최근 활동은 바뀌지 않아요.</span></p>

        <section>
          <h2 class="text-label1 font-semibold text-text-2 mb-2">데이터</h2>
          <div class="rounded-16 border border-line-3 p-3 grid grid-cols-3 gap-2">
            ${counts.map(([k, v]) => html`<div class="text-center py-1">
              <span class="block text-headline font-semibold tabular-nums text-text">${v}</span>
              <span class="block text-caption1 text-text-2">${k}</span></div>`)}
          </div>
          <p class="text-caption1 text-text-3 mt-2">만든 날 ${t.created_at ? dotDate(String(t.created_at).slice(0, 10)) : '-'} · 최근 활동 ${ago(lastSeen)}</p>
        </section>

        <section>
          <h2 class="text-label1 font-semibold text-text-2">멤버 ${members.length}명</h2>
          <div class="divide-y divide-line-3">
            ${members.map((m) => html`
              <div class="flex items-center justify-between gap-2 min-h-12">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2 h-2 rounded-full flex-shrink-0" style="background:${color(m.color, '#64748b')}"></span>
                  <span class="text-body2 text-text truncate">${m.display_name}</span>
                  ${m.role === 'owner' ? html`<span class="flex-shrink-0 inline-flex items-center h-5 px-2 rounded-full bg-fill text-caption1 font-semibold text-text-2">방장</span>` : ''}
                  ${store.deviceCount(m.id) === 0 ? html`<span class="flex-shrink-0 text-caption1 text-text-3">미연결</span>` : ''}
                </div>
                <span class="text-caption1 text-text-3 flex-shrink-0">${ago(m.last_seen_at)}</span>
              </div>`)}
          </div>
        </section>

        <button data-action="admin-delete" class="btn btn-l btn-fill !text-negative-text">여행 삭제 (관리자)</button>
      </div>`);
  }

  const off = delegate(root, {
    'admin-delete': async () => {
      const title = store.trip.title;
      const typed = await ask({ title: '여행을 삭제할까요?', desc: `'${title}' 여행과 모든 데이터가 삭제되고 되돌릴 수 없어요. 확인을 위해 여행 이름을 입력해 주세요.`, ok: '삭제', danger: true, input: { placeholder: title } });
      if (!typed) return;
      if (typed !== title.trim()) { toast('이름이 일치하지 않아요.', 'error'); return; }
      const { removeTripFiles } = await import('../../lib/images.js');
      await removeTripFiles(store.tripId, store.list('trip_images', { includeDeleted: true }));
      const { error } = await supabase.from('trips').delete().eq('id', store.tripId);
      if (error) { toast(errorText(error), 'error'); return; }
      toast('삭제했어요.');
      navigate('/admin', { replace: true });
    },
  });

  update();
  return { update, destroy: off };
}
