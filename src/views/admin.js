import { html, setHTML, delegate, formValues, $ } from '../lib/dom.js';
import { getUser, isAnonymous, signInWithGoogle, signOut } from '../lib/auth.js';
import { rpc, supabase, errorText } from '../lib/supabase.js';
import { spinner, toast, copyText, ask, emptyCard, openSheet, closeSheet } from '../components/ui.js';
import { ic } from '../lib/icon-html.js';
import { navigate } from '../router.js';
import { todayIn, shortDateRange, dotDate } from '../lib/format.js';

const TAB_KEY = 'admin:tab';   // sessionStorage: 마지막으로 본 관리자 탭
const SORTS = [['active', '최근 활동'], ['created', '만든 날'], ['date', '여행 날짜']];
const FROM_ADMIN = 'nav:fromAdmin';   // trip.js 와 같은 키: 관리자 보기 [←] 가 관리자 화면으로 돌아오게

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const LEVEL_TEXT = { ok: '정상', warn: '70% 넘음 · 경고', thumbs: '85% 넘음 · 썸네일과 문서만', blocked: '한도 도달 · 사진 받기 막힘' };
const LEVEL_CLS = { ok: 'text-positive-text', warn: 'text-caution-text', thumbs: 'text-caution-text', blocked: 'text-negative-text' };
const bar = (v, max, cls = 'bg-brand') => html`<div class="w-full h-1.5 rounded-full bg-fill overflow-hidden">
  <div class="h-full ${cls}" style="width:${Math.min(100, max ? (v / max) * 100 : 0).toFixed(1)}%"></div></div>`;
const meter = (label, value, v, max, cls) => html`<div>
  <div class="flex justify-between gap-2 text-label2 text-text-2 mb-1"><span class="min-w-0">${label}</span><span class="tabular-nums text-right whitespace-nowrap">${value}</span></div>
  ${bar(v, max, cls)}</div>`;
const md = (d) => (d ? `${Number(String(d).slice(5, 7))}.${Number(String(d).slice(8, 10))}` : '-');

// 사진 저장공간 · 이번 주기 전송량(추정) · 설정 (migration_017)
function imageSection(st) {
  if (!st) return html`<section class="rounded-16 border border-line-3 p-4 space-y-3"><h3 class="text-label1 font-semibold text-text">사진</h3>
    <p class="text-label2 text-text-3 break-keep">migration_017 을 적용하면 사진 저장공간 · 전송량이 여기에 보여요.</p></section>`;
  const sLim = st.storage_limit_mb * 1048576; const eLim = st.egress_limit_mb * 1048576;
  const ePct = eLim ? st.period_bytes / eLim : 0;
  const field = (label, name, value, extra) => html`<label class="flex flex-col justify-end text-caption1 text-text-2">${label}<input name="${name}" type="number" ${extra} class="input mt-1" value="${value}"></label>`;
  return html`
    <section class="rounded-16 border border-line-3 p-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-label1 font-semibold text-text">사진</h3>
        <span class="text-caption1 font-semibold ${LEVEL_CLS[st.level] || ''}">${LEVEL_TEXT[st.level] || st.level}</span>
      </div>
      ${meter('저장공간', `${mb(st.storage_bytes)} / ${st.storage_limit_mb} MB · ${st.objects}개 파일`, st.storage_bytes, sLim, st.storage_bytes >= sLim * 0.9 ? 'bg-negative' : 'bg-brand')}
      <div>
        ${meter(`사진 받기 (추정 · ${md(st.period)}~${md(st.next_period)})`, `${mb(st.period_bytes)} / ${st.egress_limit_mb} MB`, st.period_bytes, eLim, ePct >= 0.85 ? 'bg-negative' : ePct >= 0.7 ? 'bg-caution' : 'bg-positive')}
        <p class="text-caption1 text-text-3 mt-1 break-keep">기기에 없어서 실제로 받은 사진만 셈 (${st.period_files}번). 일정 동기화 등 데이터 전송은 빠져 있어요. 정확한 값은 Supabase 대시보드 Usage 에서 확인하세요.</p>
      </div>
      <p class="text-caption1 text-text-2 break-keep">7일 안에 보관 기간이 끝나 삭제될 사진: ${mb(st.expiring_7d_bytes)} · 마지막 정리 ${st.last_gc_at ? ago(st.last_gc_at) : '없음'}</p>
      ${st.trips?.length ? html`
        <details>
          <summary class="min-h-11 flex items-center gap-1 text-label1 text-text-2 cursor-pointer">여행별 사용량 (상위 ${st.trips.length})${ic('chevD', 16)}</summary>
          <div class="divide-y divide-line-3">${st.trips.map((t) => html`
            <div class="flex items-center justify-between py-2 text-label2 gap-2">
              <span class="truncate text-text">${t.title}</span>
              <span class="flex-shrink-0 tabular-nums text-text-2">${t.images}장 · ${mb(t.bytes)} · ${md(t.purge_date)} 삭제</span>
            </div>`)}</div>
        </details>` : ''}
      <details>
        <summary class="min-h-11 flex items-center gap-1 text-label1 text-text-2 cursor-pointer">한도 설정${ic('chevD', 16)}</summary>
        <form id="image-form" class="grid grid-cols-2 gap-2 mt-2">
          ${field('월 받기 한도 (MB)', 'egress', st.egress_limit_mb, html`min="100"`)}
          ${field('저장공간 한도 (MB)', 'storage', st.storage_limit_mb, html`min="50"`)}
          ${field('결제 주기 시작일 (1~28)', 'cycle', st.cycle_day, html`min="1" max="28"`)}
          ${field('여행 종료 후 보관 (일)', 'keep', st.keep_days, html`min="1" max="365"`)}
          <p class="col-span-2 text-caption1 text-text-3 break-keep">무료 플랜 기준: 전송 5GB · 저장 1GB. 데이터 전송 몫을 남기려고 받기 한도는 실제의 80% 정도로 두세요. 70% 경고 · 85% 썸네일과 문서만 · 100% 막음.</p>
          <button class="btn btn-l btn-brand col-span-2">저장</button>
        </form>
      </details>
    </section>`;
}
const kTok = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0));
const dot = (ts) => (ts ? dotDate(String(ts).slice(0, 10)) : '');

// AI 권한 상태 글 (카드 · 권한 창에서 같이 씀)
function aiStatus(u) {
  if (u.is_admin) return html`<span class="text-text-2">관리자 · 무제한</span>`;
  if (u.active) return html`<span class="text-positive-text">허용 · ${u.expires_at ? `${dot(u.expires_at)}까지` : '영구'}</span>`;
  if (u.revoked_at) return html`<span class="text-text-3">꺼짐 (${dot(u.revoked_at)})</span>`;
  if (u.daily_limit != null && u.expires_at) return html`<span class="text-text-3">만료 (${dot(u.expires_at)})</span>`;
  return html`<span class="text-text-3">권한 없음</span>`;
}

// AI 추천 권한 섹션 (migration_009 이전이면 users 가 null → 섹션 숨김)
function aiSection(users, summary) {
  if (!users) return '';
  const s = summary || {};
  const line = (k, label) => (s[k] ? `${label} ${s[k].calls}회${s[k].failed ? `(실패 ${s[k].failed})` : ''} · 토큰 ${kTok(s[k].tokens)}${s[k].avg_ms ? ` · 평균 ${(s[k].avg_ms / 1000).toFixed(1)}초` : ''}` : `${label} 0회`);
  const requests = users.filter((u) => u.requested_at && !u.active);
  const row = (u) => html`
    <div class="rounded-16 border p-3 space-y-2 ${u.requested_at && !u.active ? 'border-caution' : 'border-line-3'}">
      <div>
        <p class="text-body2 font-semibold text-text truncate">${u.email || '(이메일 없음)'}</p>
        <p class="text-caption1 text-text-3 truncate">${u.trips || '참여 여행 없음'} · 최근 ${ago(u.last_seen)}</p>
        <p class="text-label2 mt-1">${aiStatus(u)}</p>
      </div>
      ${u.requested_at && !u.active ? html`<p class="text-label2 text-caution-text break-keep">사용 요청 · ${ago(u.requested_at)}${u.request_message ? ` · ${u.request_message}` : ''}</p>` : ''}
      <p class="text-caption1 text-text-2 break-keep">오늘 추천·일정·가이드 ${u.used_today}${u.active && !u.is_admin ? `/${u.daily_limit}` : ''}회 · 7일: 추천 ${u.recommend_7d}회(토큰 ${kTok(u.recommend_tokens_7d)})${u.plan_7d ? ` · 일정 짜기 ${u.plan_7d}회(토큰 ${kTok(u.plan_tokens_7d)})` : ''}${u.guide_7d ? ` · 가이드 ${u.guide_7d}회(토큰 ${kTok(u.guide_tokens_7d)})` : ''} · 정보 채우기 ${u.enrich_7d}회(토큰 ${kTok(u.enrich_tokens_7d)})</p>
      ${u.is_admin ? '' : html`<button data-action="ai-menu" data-user="${u.user_id}" class="btn btn-m btn-fill w-full">권한 바꾸기</button>`}
    </div>`;
  return html`
    <section class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-label1 font-semibold text-text">AI 추천 권한</h3>
        ${requests.length ? html`<span class="inline-flex items-center h-5 px-2 rounded-full bg-caution-soft text-caption1 font-semibold text-caution-text">요청 ${requests.length}건</span>` : ''}
      </div>
      <p class="text-caption1 text-text-2 break-keep">최근 7일: ${line('recommend', '추천')} / ${line('plan', '일정 짜기')} / ${line('enrich', '정보 채우기')}</p>
      <p class="text-caption1 text-text-3 break-keep">Google 로그인 사용자만 표시돼요. 새로 허용하면 하루 10회로 시작하고, [권한 바꾸기]에서 사람마다 바꿀 수 있어요.</p>
      <div class="space-y-2">${users.length ? users.map(row) : emptyCard('Google 로그인 사용자가 없어요.')}</div>
    </section>`;
}

// 사람 한 명의 권한 창
function aiMenuHtml(u) {
  const grant = (days, label) => html`<button data-action="ai-grant" data-user="${u.user_id}" data-days="${days}" class="btn btn-m btn-fill">${label}</button>`;
  return html`
    <h3 class="text-headline font-semibold text-text truncate">${u.email || '(이메일 없음)'}</h3>
    <p class="text-label1 mt-1 mb-4">${aiStatus(u)}</p>
    <div class="space-y-4">
      <div>
        <p class="label">허용 기간</p>
        <div class="grid grid-cols-3 gap-2">${grant('7', '7일')}${grant('30', '30일')}${grant('perm', '영구')}</div>
        <div class="flex gap-2 mt-2">
          <input type="date" id="ai-date-${u.user_id}" class="input min-w-0" aria-label="허용 마지막 날">
          ${grant('date', '날짜까지')}
        </div>
      </div>
      ${u.daily_limit != null ? html`
        <div>
          <p class="label">하루 한도 (회)</p>
          <div class="flex gap-2">
            <input type="number" min="0" max="1000" id="ai-limit-${u.user_id}" value="${u.daily_limit}" class="input min-w-0" aria-label="하루 한도">
            <button data-action="ai-limit" data-user="${u.user_id}" class="btn btn-m btn-fill">저장</button>
          </div>
        </div>` : ''}
      ${u.active ? html`<button data-action="ai-off" data-user="${u.user_id}" class="btn btn-l btn-fill !text-negative-text">권한 끄기</button>` : ''}
      ${u.requested_at && !u.active ? html`<button data-action="ai-dismiss" data-user="${u.user_id}" class="btn btn-l btn-fill">요청 지우기</button>` : ''}
    </div>`;
}
const ago = (ts) => {
  if (!ts) return '-';
  const d = (Date.now() - new Date(ts).getTime()) / 86400000;
  return d < 1 ? '오늘' : `${Math.floor(d)}일 전`;
};

export async function render(app) {
  setHTML(app, spinner());
  const user = await getUser();

  const header = html`
    <header class="px-2 glass-nav sticky top-0 z-40 flex items-center justify-between gap-2" style="padding-top:var(--sat)">
      <div class="flex items-center">
        <button data-action="home" class="icon-btn !text-text" aria-label="뒤로">${ic('chevL', 24)}</button>
        <h1 class="text-headline font-semibold text-text">관리자</h1>
      </div>
      ${user && !isAnonymous(user) ? html`<button data-action="logout" class="touch-area min-w-0 truncate text-caption1 text-text-2 pr-2 py-3">${user.email} · 로그아웃</button>` : ''}
    </header>`;

  const actions = {
    home: () => navigate('/'),
    login: () => signInWithGoogle().catch((e) => toast(errorText(e), 'error')),
    logout: async () => { await signOut(); navigate('/'); },
  };

  // 오프라인(또는 로그인 확인 전)이면 로그인을 요구하지 않고 안내만 — 관리자 화면은 서버 데이터만 다룸
  if (!navigator.onLine || user?.offline) {
    setHTML(app, html`${header}
      <main class="p-6 flex flex-col items-center text-center gap-3 mt-10 break-keep">
        ${ic('plane', 24, 'text-text-3')}
        <p class="text-body2 text-text">관리자 화면은 인터넷에 연결된 상태에서만 쓸 수 있어요.</p>
        <p class="text-label2 text-text-2">${navigator.onLine ? '로그인 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.' : '연결된 뒤 다시 시도해 주세요.'}</p>
        <button data-action="retry" class="btn btn-m btn-fill">다시 시도</button>
      </main>`);
    return { cleanup: delegate(app, { ...actions, retry: () => location.reload() }) };
  }

  // 익명 세션이면 Google 로그인 요구
  if (!user || isAnonymous(user)) {
    setHTML(app, html`${header}
      <main class="p-6 flex flex-col items-center text-center gap-3 mt-10 break-keep">
        ${ic('lock', 24, 'text-text-3')}
        <p class="text-body2 text-text">관리자 계정(Google)으로 로그인하세요.</p>
        <p class="text-label2 text-text-2">현재 브라우저의 임시 계정은 로그아웃돼요. 참여 중인 여행은 링크로 다시 들어오면 돼요.</p>
        <button data-action="login" class="btn btn-l btn-fill">${ic('google', 16)}Google 로그인</button>
      </main>`);
    return { cleanup: delegate(app, actions) };
  }

  let isAdmin = false;
  try { isAdmin = await rpc('is_admin'); } catch {}
  if (!isAdmin) {
    setHTML(app, html`${header}
      <main class="p-6 flex flex-col items-center text-center gap-3 mt-10">
        <p class="text-body2 text-text">관리자 권한이 없는 계정이에요.</p>
        <p class="text-caption1 text-text-3 break-all">uid: ${user.id}</p>
        <p class="text-label2 text-text-2 break-keep">SQL Editor 에서 admins 테이블에 위 uid 를 등록하세요.</p>
        <button data-action="copy-uid" class="btn btn-m btn-fill">uid 복사</button>
      </main>`);
    return { cleanup: delegate(app, { ...actions, 'copy-uid': () => copyText(user.id, 'uid') }) };
  }

  let tab = 'trips';
  try { tab = sessionStorage.getItem(TAB_KEY) || 'trips'; } catch { /* 무시 */ }
  let q = '';
  let sort = 'active';
  let trips = [];
  let aiList = [];

  // 여행 상태: 여행 중 / D-n / 지남 (여행지 시간대는 목록에 없으므로 이 기기 날짜 기준)
  const tripState = (t) => {
    const today = todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (!t.start_date) return null;
    const badge = (cls, text) => html`<span class="flex-shrink-0 inline-flex items-center h-5 px-2 rounded-full text-caption1 font-semibold ${cls}">${text}</span>`;
    if (today < t.start_date) {
      const d = Math.round((new Date(t.start_date) - new Date(today)) / 86400000);
      return badge('bg-brand-soft text-brand-text', `D-${d}`);
    }
    if (!t.end_date || today <= t.end_date) return badge('bg-positive-soft text-positive-text', '여행 중');
    return badge('bg-fill text-text-2', '지남');
  };

  function renderTrips() {
    const box = $('#trip-list', app);
    if (!box) return;
    const needle = q.trim().toLowerCase();
    const list = trips.filter((t) => !needle || [t.title, t.destination, t.owner_name, t.creation_code]
      .some((v) => String(v || '').toLowerCase().includes(needle)));
    const key = { active: 'last_active_at', created: 'created_at', date: 'start_date' }[sort];
    list.sort((a, b) => String(b[key] || '').localeCompare(String(a[key] || '')));
    setHTML(box, list.length ? html`
      <p class="text-caption1 text-text-3 break-keep">${needle ? `${list.length}개 찾음 / ` : ''}전체 ${trips.length}개 · 누르면 관리자 보기(읽기 전용)로 열려요</p>
      <section class="divide-y divide-line-3">
        ${list.map((t) => html`
          <div role="button" tabindex="0" data-action="open-trip" data-id="${t.trip_id}" class="flex items-center gap-1 py-3 cursor-pointer active:bg-fill-2">
            <span class="flex-1 min-w-0">
              <span class="flex items-center gap-1.5 min-w-0"><span class="truncate text-body2 font-semibold text-text">${t.title}</span>${tripState(t)}</span>
              <span class="block truncate text-label2 text-text-2">${[t.destination, shortDateRange(t.start_date, t.end_date), t.owner_name || '방장 없음'].filter(Boolean).join(' · ')}</span>
              <span class="block truncate text-caption1 text-text-3">${t.member_count}명 · 항목 ${t.item_count} · 최근 활동 ${t.last_active_at ? ago(t.last_active_at) : "없음"}${t.creation_code ? ` · ${t.creation_code}` : ''}</span>
            </span>
            <button data-action="trip-menu" data-id="${t.trip_id}" data-title="${t.title}" class="icon-btn -mr-3" aria-label="${t.title} 메뉴">${ic('more', 20)}</button>
          </div>`)}
      </section>` : emptyCard(needle ? '검색 결과가 없어요.' : '여행이 없어요.'));
  }

  function openTrip(id) {
    try { sessionStorage.setItem(FROM_ADMIN, '1'); } catch { /* 무시 */ }
    navigate(`/admin/trip/${id}/places`);
  }

  async function deleteTrip(id, title) {
    const typed = await ask({ title: '여행을 삭제할까요?', desc: `'${title}' 여행과 모든 데이터가 삭제되고 되돌릴 수 없어요. 확인을 위해 여행 이름을 입력해 주세요.`, ok: '삭제', danger: true, input: { placeholder: title } });
    if (!typed) return;
    if (typed !== title.trim()) { toast('이름이 일치하지 않아요.', 'error'); return; }
    const { removeTripFiles } = await import('../lib/images.js');
    await removeTripFiles(id);
    const { error } = await supabase.from('trips').delete().eq('id', id);
    if (error) toast(errorText(error), 'error'); else { toast('삭제했어요.'); load(); }
  }

  async function load() {
    let stats, codes, places, aiUsers, aiSummary, images;
    [stats, trips, codes, places, aiUsers, aiSummary, images] = await Promise.all([
      rpc('admin_stats'),
      rpc('admin_list_trips'),
      supabase.from('creation_codes').select('*').order('created_at', { ascending: false }).then((r) => {
        if (r.error) throw r.error; return r.data;
      }),
      rpc('places_quota_status').catch(() => null),   // migration_003 이전이면 없음
      rpc('admin_ai_users').catch(() => null),        // migration_009 이전이면 없음
      rpc('admin_ai_summary').catch(() => null),
      rpc('admin_image_stats').catch(() => null),     // migration_017 이전이면 없음
    ]);

    // 생성 코드: 사용 가능 / 지난 코드(만료·소진·폐기)
    const now = new Date();
    const usable = (c) => !c.revoked && (!c.expires_at || new Date(c.expires_at) > now) && (c.max_uses == null || c.used_count < c.max_uses);
    const live = codes.filter(usable);
    const ended = codes.filter((c) => !usable(c));
    const daysLeft = (c) => {
      const t = c.ended_at || c.expires_at;
      return t ? Math.max(0, 90 - Math.floor((now - new Date(t)) / 86400000)) : null;
    };
    const codeRow = (c, ok) => html`<div class="flex items-center justify-between gap-2 py-2">
      <div class="min-w-0">
        <button data-action="copy-code" data-code="${c.code}" aria-label="${c.code} 복사" class="touch-area flex items-center gap-1 text-body2 font-semibold tabular-nums ${ok ? 'text-brand-text' : 'text-text-3 line-through'}">${c.code}${ic('copy', 16)}</button>
        <span class="text-caption1 text-text-3 block break-keep">${c.type === 'one_time' ? '일회성' : '영구'} · ${c.used_count}/${c.max_uses ?? '∞'}회 ${c.expires_at ? `· ~${md(c.expires_at)}` : ''} ${c.note ? `· ${c.note}` : ''}${!ok && daysLeft(c) != null ? ` · ${daysLeft(c)}일 뒤 자동 삭제` : ''}</span>
      </div>
      ${ok ? html`<button data-action="revoke" data-id="${c.id}" class="btn btn-s btn-fill !text-negative-text">폐기</button>`
        : html`<button data-action="delete-code" data-id="${c.id}" data-code="${c.code}" class="btn btn-s btn-fill !text-negative-text">삭제</button>`}
    </div>`;

    const requests = (aiUsers || []).filter((u) => u.requested_at && !u.active).length;
    const dbPct = Math.min(100, (stats.db_size_bytes / (500 * 1024 * 1024)) * 100);
    aiList = aiUsers || [];
    const tabBtn = (key, label, badge) => html`
      <button data-action="admin-tab" data-tab="${key}" aria-pressed="${tab === key}" class="admin-tab touch-area flex-1 h-9 rounded-8 text-label2 whitespace-nowrap ${tab === key ? 'bg-surface text-text font-semibold' : 'text-text-2'}">
        ${label}${badge ? html` <span class="text-caution-text font-semibold">${badge}</span>` : ''}</button>`;
    const panel = (key, body) => html`<div data-panel="${key}" class="space-y-4 ${tab === key ? '' : 'hidden'}">${body}</div>`;
    const stat = (k, v) => html`<div class="min-w-0"><span class="block text-headline font-semibold tabular-nums text-text">${v}</span><span class="block text-caption1 text-text-2">${k}</span></div>`;

    setHTML(app, html`${header}
      <main id="admin-wrap" class="p-4 space-y-4 pb-10">
        <section class="rounded-16 border border-line-3 p-4 space-y-3">
          <div class="grid grid-cols-3 gap-2 text-center">
            ${[['여행', stats.trips], ['7일 활성', stats.active_7d], ['DB', mb(stats.db_size_bytes)]].map(([k, v]) => stat(k, v))}
          </div>
          ${bar(stats.db_size_bytes, 500 * 1024 * 1024, dbPct >= 80 ? 'bg-negative' : 'bg-brand')}
          <p class="text-caption1 text-text-3 text-right">DB 무료 한도 500MB 대비 ${dbPct.toFixed(1)}%</p>
        </section>

        <nav class="flex gap-1 p-1 rounded-12 bg-fill sticky z-30" style="top:calc(var(--touch) + var(--sat) + var(--sp-8))">
          ${tabBtn('trips', '여행')}${tabBtn('codes', '생성 코드')}${tabBtn('ai', 'AI 권한', requests)}${tabBtn('usage', '사용량')}
        </nav>

        ${panel('trips', html`
          <input id="trip-q" class="input" placeholder="이름 · 여행지 · 방장 · 코드 검색" value="${q}">
          <div class="flex gap-1.5">
            ${SORTS.map(([k, label]) => html`<button data-action="trip-sort" data-sort="${k}" class="touch-area ${sort === k ? 'chip-active' : 'chip'}">${label}</button>`)}
          </div>
          <div id="trip-list"></div>`)}

        ${panel('codes', html`
          <section class="rounded-16 border border-line-3 p-4 space-y-3">
            <h3 class="text-label1 font-semibold text-text">새 코드 발급</h3>
            <form id="code-form" class="grid grid-cols-2 gap-2">
              <select name="type" class="input col-span-2" aria-label="코드 종류"><option value="one_time">일회성</option><option value="permanent">영구</option></select>
              <label class="col-span-2 flex items-center gap-2 text-label2 text-text-2 min-w-0"><span class="flex-shrink-0">만료일 (선택)</span><input name="expires" type="date" class="input min-w-0"></label>
              <input name="max_uses" type="number" min="1" class="input col-span-2" placeholder="최대 사용 (영구, 비우면 무제한)">
              <input name="code" class="input col-span-2 uppercase" placeholder="코드 직접 지정 (선택)">
              <input name="note" class="input col-span-2" maxlength="200" placeholder="메모 (누구에게 줬는지 등)">
              <button class="btn btn-l btn-brand col-span-2">코드 발급</button>
            </form>
          </section>
          <section>
            <h3 class="text-label1 font-semibold text-text">사용 가능한 코드 ${live.length}개</h3>
            <div class="divide-y divide-line-3">
              ${live.length ? live.map((c) => codeRow(c, true)) : emptyCard('사용 가능한 코드가 없어요.')}
            </div>
            ${ended.length ? html`
            <details class="pt-2">
              <summary class="min-h-11 flex items-center gap-1 text-label1 text-text-2 cursor-pointer break-keep">지난 코드 ${ended.length}개 (만료·소진·폐기 · 90일 뒤 자동 삭제)${ic('chevD', 16)}</summary>
              <div class="divide-y divide-line-3">
                ${ended.map((c) => codeRow(c, false))}
              </div>
              <button data-action="delete-ended" class="btn btn-l btn-fill !text-negative-text mt-2">지난 코드 모두 삭제</button>
            </details>` : ''}
          </section>`)}

        ${panel('ai', aiUsers ? aiSection(aiUsers, aiSummary) : html`<p class="text-label2 text-text-3 text-center py-6">migration_009 를 적용하면 AI 권한이 여기에 보여요.</p>`)}

        ${panel('usage', html`
          <section class="grid grid-cols-3 gap-2">
            ${[['여행', stats.trips], ['오늘 활성', stats.active_1d], ['7일 활성', stats.active_7d],
               ['30일 활성', stats.active_30d], ['연결된 멤버', stats.members], ['DB 용량', mb(stats.db_size_bytes)]]
              .map(([k, v]) => html`<div class="rounded-12 bg-fill p-3">${stat(k, v)}</div>`)}
          </section>
          ${places ? html`
          <section class="rounded-16 border border-line-3 p-4 space-y-3">
            <h3 class="text-label1 font-semibold text-text">구글 장소 조회 (이번 달)</h3>
            ${[['상세 조회', places.details], ['검색', places.search]].map(([k, v]) => meter(k, `${v} / ${places.limit}`, v, places.limit, v >= places.limit * 0.9 ? 'bg-negative' : 'bg-brand'))}
          </section>` : ''}
          ${imageSection(images)}`)}
      </main>`);

    renderTrips();
    $('#trip-q', app).addEventListener('input', (e) => { q = e.target.value; renderTrips(); });

    $('#image-form', app)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = formValues(e.target);
      try {
        await rpc('admin_set_image_settings', {
          p_egress_mb: Number(v.egress), p_storage_mb: Number(v.storage), p_cycle_day: Number(v.cycle), p_keep_days: Number(v.keep),
        });
        toast('저장했어요.'); load();
      } catch (err) { toast(errorText(err), 'error'); }
    });

    $('#code-form', app).addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = formValues(e.target);
      try {
        const code = await rpc('admin_create_code', {
          p_type: v.type,
          p_max_uses: v.max_uses ? Number(v.max_uses) : null,
          p_expires_at: v.expires ? new Date(`${v.expires}T23:59:59`).toISOString() : null,
          p_note: v.note,
          p_code: v.code ? v.code.toUpperCase() : null,
        });
        await copyText(code, `코드 ${code}`);
        load();
      } catch (err) { toast(errorText(err), 'error'); }
    });
  }

  try { await load(); } catch (e) { toast(errorText(e), 'error'); }

  const handlers = {
      'copy-code': (el) => copyText(el.dataset.code, '코드'),
      revoke: async (el) => {
        if (!await ask({ title: '이 코드를 폐기할까요?', desc: '폐기한 코드로는 여행을 만들 수 없어요.', ok: '폐기', danger: true })) return;
        const { error } = await supabase.from('creation_codes').update({ revoked: true }).eq('id', el.dataset.id);
        if (error) toast(errorText(error), 'error'); else load();
      },
      'delete-code': async (el) => {
        if (!await ask({ title: `코드 ${el.dataset.code}를 삭제할까요?`, desc: '완전히 삭제돼요. 이 코드로 만든 여행은 그대로 남아요.', ok: '삭제', danger: true })) return;
        try { await rpc('admin_delete_codes', { p_id: el.dataset.id }); toast('삭제했어요.'); load(); }
        catch (e) { toast(errorText(e), 'error'); }
      },
      'delete-ended': async () => {
        if (!await ask({ title: '지난 코드를 모두 삭제할까요?', desc: '만료·소진·폐기한 코드가 삭제돼요. 이 코드들로 만든 여행은 그대로 남아요.', ok: '삭제', danger: true })) return;
        try { const n = await rpc('admin_delete_codes', { p_id: null }); toast(`${n}개를 삭제했어요.`); load(); }
        catch (e) { toast(errorText(e), 'error'); }
      },
      'ai-menu': (el) => {
        const u = aiList.find((x) => x.user_id === el.dataset.user);
        if (u) openSheet(aiMenuHtml(u), (box) => delegate(box, {
          'ai-grant': handlers['ai-grant'], 'ai-off': handlers['ai-off'], 'ai-limit': handlers['ai-limit'], 'ai-dismiss': handlers['ai-dismiss'],
        }));
      },
      'ai-grant': async (el) => {
        const id = el.dataset.user;
        let expires = null;
        if (el.dataset.days === 'date') {
          const v = document.getElementById(`ai-date-${id}`)?.value;
          if (!v) { toast('날짜를 먼저 골라 주세요.', 'error'); return; }
          expires = new Date(`${v}T23:59:59`).toISOString();
        } else if (el.dataset.days !== 'perm') {
          expires = new Date(Date.now() + Number(el.dataset.days) * 86400000).toISOString();
        }
        try {
          await rpc('admin_set_ai_grant', { p_user: id, p_enabled: true, p_expires_at: expires, p_daily_limit: null });
          closeSheet();
          toast(expires ? `${dot(expires)}까지 허용했어요.` : '영구로 허용했어요.');
          load();
        } catch (e) { toast(errorText(e), 'error'); }
      },
      'ai-off': async (el) => {
        if (!await ask({ title: '이 사람의 AI 추천 권한을 끌까요?', ok: '끄기', danger: true })) return;
        await new Promise((r) => setTimeout(r, 120));   // 확인 창이 닫히며 생기는 뒤로가기를 기다림
        try { await rpc('admin_set_ai_grant', { p_user: el.dataset.user, p_enabled: false }); closeSheet(); toast('껐어요.'); load(); }
        catch (e) { toast(errorText(e), 'error'); }
      },
      'ai-limit': async (el) => {
        const v = Number(document.getElementById(`ai-limit-${el.dataset.user}`)?.value);
        if (!Number.isInteger(v) || v < 0 || v > 1000) { toast('0~1000 사이 숫자를 넣어 주세요.', 'error'); return; }
        try { await rpc('admin_set_ai_limit', { p_user: el.dataset.user, p_daily_limit: v }); closeSheet(); toast(`하루 ${v}회로 바꿨어요.`); load(); }
        catch (e) { toast(errorText(e), 'error'); }
      },
      'ai-dismiss': async (el) => {
        try { await rpc('admin_dismiss_ai_request', { p_user: el.dataset.user }); closeSheet(); load(); }
        catch (e) { toast(errorText(e), 'error'); }
      },
      'delete-trip': (el) => deleteTrip(el.dataset.id, el.dataset.title),
      'open-trip': (el) => openTrip(el.dataset.id),
      'trip-sort': (el) => {
        sort = el.dataset.sort;
        app.querySelectorAll('[data-action="trip-sort"]').forEach((b) => { b.className = `touch-area ${b.dataset.sort === sort ? 'chip-active' : 'chip'}`; });
        renderTrips();
      },
      'admin-tab': (el) => {
        tab = el.dataset.tab;
        try { sessionStorage.setItem(TAB_KEY, tab); } catch { /* 무시 */ }
        app.querySelectorAll('.admin-tab').forEach((b) => {
          const on = b.dataset.tab === tab;
          b.setAttribute('aria-pressed', on);
          ['bg-surface', 'text-text', 'font-semibold'].forEach((c) => b.classList.toggle(c, on));
          b.classList.toggle('text-text-2', !on);
        });
        app.querySelectorAll('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== tab));
        window.scrollTo(0, 0);
      },
      'trip-menu': (el) => {
        const { id, title } = el.dataset;
        const item = (action, icon, label, cls = 'text-text') => html`<button data-action="${action}" class="w-full flex items-center gap-3 min-h-12 text-left text-body2 ${cls}">${ic(icon, 20)}${label}</button>`;
        openSheet(html`
          <h3 class="text-headline font-semibold text-text mb-2 truncate">${title}</h3>
          <div class="divide-y divide-line-3">
            ${item('m-open', 'lock', '관리자 보기로 열기 (읽기 전용)')}
            ${item('m-copy', 'copy', '여행 id 복사')}
            ${item('m-delete', 'trash', '여행 삭제', 'text-negative-text')}
          </div>`, (box) => delegate(box, {
          'm-open': () => openTrip(id),
          'm-copy': () => copyText(id, '여행 id'),
          'm-delete': () => { closeSheet(); setTimeout(() => deleteTrip(id, title), 120); },   // 시트의 뒤로가기 처리가 끝난 뒤 확인 창
        }));
      },
  };
  return { cleanup: delegate(app, { ...actions, ...handlers }) };
}
