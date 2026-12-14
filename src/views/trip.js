import { html, setHTML, delegate, $ } from '../lib/dom.js';
import { ensureUser } from '../lib/auth.js';
import { rpc, errorText } from '../lib/supabase.js';
import { TripStore } from '../lib/store.js';
import { spinner, toast } from '../components/ui.js';
import { ic } from '../lib/icon-html.js';
import { navigate } from '../router.js';
import { tripProgress, todayIn } from '../lib/format.js';
import { backToHome } from '../lib/back-nav.js';
import { whenIdle, markOpen, markClosed } from '../lib/prefetch.js';
import { photoNoticeHtml, dismissPhotoNotice, saveAllPhotos, purgeExpiredCache } from '../components/photos.js';
import { refreshStatus, prefetchWindow, prefetchTripImages } from '../lib/images.js';

const TABS = [
  { key: 'places',   label: '장소',   icon: 'map', load: () => import('./tabs/places.js') },
  { key: 'schedule', label: '일정',   icon: 'calendar',     load: () => import('./tabs/schedule.js') },
  { key: 'guides',   label: '가이드', icon: 'bulb',        load: () => import('./tabs/guides.js') },
  { key: 'budget',   label: '경비', icon: 'pouch',           load: () => import('./tabs/budget.js') },
  // 아래 메뉴에는 없는 화면: 경비의 [정산 · 결산]
  { key: 'settle',   label: '정산',   hidden: true, parent: 'budget', load: () => import('./tabs/settle.js') },
  { key: 'todos',    label: '할 일',  icon: 'todo',       load: () => import('./tabs/todos.js') },
  { key: 'more',     label: '설정',   icon: 'setting',            load: () => import('./tabs/more.js') },
];
// 관리자 보기: 설정 탭 자리에 관리 정보 (읽기 전용)
const ADMIN_TABS = TABS.map((t) => (t.key === 'more'
  ? { key: 'more', label: '관리', icon: 'lock', load: () => import('./tabs/admin-info.js') } : t));
export const FROM_ADMIN = 'nav:fromAdmin';   // sessionStorage: 관리자 화면에서 열었는지 ([←] 동작)

// params.admin: #/admin/trip/:id — 멤버가 아니어도 서버에서 받아 보기만 (이 기기에 저장 · 내 여행 목록에 안 남음)
export async function render(app, params) {
  setHTML(app, spinner());
  const admin = !!params.admin;
  const tabs = admin ? ADMIN_TABS : TABS;
  const base = admin ? `/admin/trip/${params.id}` : `/trip/${params.id}`;

  let user;
  try { user = await ensureUser(); } catch (e) { toast(errorText(e), 'error'); }

  // 자동 미리 받기가 이 여행을 받는 중이면 끝날 때까지 기다림 (보낼 변경 목록을 두 곳에서 고치지 않게)
  markOpen(params.id);
  await whenIdle(params.id);
  const store = new TripStore(params.id, user?.id, { readOnly: admin });
  try {
    await store.start();
  } catch (e) {
    toast(errorText(e), 'error');
  }
  if (!store.trip) {
    // 오프라인 · 로그인 확인 전이면 "볼 수 없음"이 아니라 아직 못 받은 것
    const notYet = !navigator.onLine || store.status === 'offline';
    setHTML(app, html`<main class="px-5 text-center space-y-3" style="margin-top:calc(var(--sp-40) * 2 + var(--sat))">
      <p class="text-body2 text-text break-keep">${admin ? (notYet ? '관리자 보기는 인터넷에 연결된 상태에서만 열 수 있어요.' : '이 여행을 불러오지 못했어요. 관리자 계정인지 확인해 주세요.')
        : notYet ? '이 여행은 이 기기에 아직 저장되지 않았어요.' : '이 여행을 볼 수 없습니다. 초대 링크로 다시 참여해 주세요.'}</p>
      ${notYet && !admin ? html`<p class="text-label2 text-text-2">인터넷에 연결된 뒤 다시 열어 주세요.</p>` : ''}
      <button data-action="home" class="btn btn-fill">${admin ? '관리자 화면으로' : '홈으로'}</button></main>`);
    store.destroy(); markClosed(params.id);
    return { cleanup: delegate(app, { home: () => navigate(admin ? '/admin' : '/') }) };
  }

  // 관리자 보기는 "최근 활동"을 바꾸지 않음
  if (!admin) rpc('touch_trip', { p_trip: params.id }).catch(() => {});

  setHTML(app, html`
    <!-- 한 줄 헤더: ← 이름 · D-18      [환율] ● -->
    <header class="px-2 flex items-center glass-nav !border-t-0 !border-b !border-b-line-3 sticky top-0 z-40" style="height:calc(var(--h-topbar) + var(--sat)); padding-top:var(--sat)">
      <button data-action="home" class="to-menu icon-btn" aria-label="뒤로">${ic('chevL', 24)}</button>
      <h1 class="flex-1 min-w-0 truncate text-headline font-semibold text-text">
        ${admin ? html`<span class="mr-1 align-middle text-caption1 px-2 py-0.5 rounded-full bg-caution-soft text-caution-text font-semibold">관리자 보기</span>` : ''}
        <span id="trip-title"></span><span id="trip-sub" class="ml-1.5 text-label2 font-semibold text-brand-text tabular-nums"></span></h1>
      <button data-action="fx" id="btn-fx" class="to-menu hidden icon-btn" aria-label="환율 계산" title="환율 계산">${ic('calculator', 24)}</button>
      <button data-action="sync-info" id="sync-dot" class="to-menu h-11 min-w-11 px-1.5 flex items-center justify-center gap-1 flex-shrink-0" aria-label="동기화 상태" title="동기화 상태">
        <span class="js-sync-dot w-2.5 h-2.5 rounded-full"></span><span class="js-sync-count text-caption1 font-semibold text-caution-text tabular-nums"></span>
      </button>
    </header>
    <div id="photo-notice"></div>
    <section id="tab-root" class="flex-1 flex flex-col" style="padding-bottom:calc(var(--h-tabbar) + var(--sab))"></section>
    <nav class="side-nav glass-nav fixed bottom-0 left-0 right-0 app-col mx-auto flex items-stretch justify-around px-1 z-40" style="height:calc(var(--h-tabbar) + var(--sab)); padding-bottom:var(--sab)">
      <p class="side-only px-3 py-2 text-headline font-bold text-text">Trip Guide</p>
      <button data-action="home" class="side-only side-item mb-2 text-text-2">${ic('chevL', 24)}<span>${admin ? '관리자 화면' : '내 여행'}</span></button>
      ${tabs.filter((t) => !t.hidden).map((t) => html`
        <button data-action="tab" data-tab="${t.key}" class="tab-btn flex-1 flex flex-col items-center justify-center gap-0.5 text-text-3 transition">
          ${ic(t.icon, 24)}<span class="text-caption2">${t.label}</span>
        </button>`)}
      <span class="side-only flex-1"></span>
      <button data-action="fx" class="js-fx side-only side-item hidden text-text-2">${ic('calculator', 24)}<span>환율 계산</span></button>
      <button data-action="sync-info" class="side-only side-item text-text-2"><span class="w-6 flex justify-center"><span class="js-sync-dot w-2.5 h-2.5 rounded-full"></span></span><span>동기화 상태</span><span class="js-sync-count text-caption1 font-semibold text-caution-text tabular-nums"></span></button>
    </nav>
  `);

  const root = $('#tab-root', app);
  let active = null;   // { key, mod, instance }

  function renderHeader() {
    $('#trip-title', app).textContent = `${store.trip.cover_emoji || ''} ${store.trip.title}`.trim();
    const prog = tripProgress(store.trip, store.trip.timezone);
    $('#trip-sub', app).textContent = prog ? `· ${prog}` : '';
    const b = store.budget || {};
    const noFx = !(b.local_currency && b.home_currency && b.local_currency !== b.home_currency && Number(b.rate) > 0);
    app.querySelectorAll('#btn-fx, .js-fx').forEach((el) => el.classList.toggle('hidden', noFx));
    // 동기화: 점 하나 (초록 동기화됨 / 파랑 깜빡임 동기화 중 / 주황 오프라인 + 대기 건수 / 빨강 오류)
    const pending = store.pendingCount;
    const dot = { idle: 'bg-positive', syncing: 'bg-brand animate-pulse', offline: 'bg-caution', error: 'bg-negative' };
    app.querySelectorAll('.js-sync-dot').forEach((el) => { el.className = `js-sync-dot w-2.5 h-2.5 rounded-full ${dot[store.status] || dot.idle}`; });
    app.querySelectorAll('.js-sync-count').forEach((el) => { el.textContent = pending ? String(pending) : ''; });
    // 사진 보관 기간 안내 (삭제 7일 전부터)
    const notice = admin ? null : photoNoticeHtml(store);
    const box = $('#photo-notice', app);
    const sig = notice ? notice.s : '';
    if (box.dataset.sig !== sig) { box.dataset.sig = sig; setHTML(box, notice || html``); }
  }

  async function showTab(key) {
    const tab = tabs.find((t) => t.key === key) || tabs[0];
    app.querySelectorAll('.tab-btn').forEach((b) => {
      const on = b.dataset.tab === (tab.parent || tab.key);
      b.classList.toggle('text-brand-text', on);
      b.classList.toggle('font-semibold', on);
      b.classList.toggle('text-text-3', !on);
    });
    if (active?.key === tab.key) return;
    active?.instance?.destroy?.();
    root.replaceChildren();
    const mod = await tab.load();
    active = { key: tab.key, instance: mod.mount(root, store) };
    window.scrollTo(0, 0);
  }

  // 동기화 상태만 바뀐 알림(status)은 헤더만 갱신. 내용이 바뀐 경우에만 탭을 다시 그림
  const unsub = store.subscribe((_, kind) => {
    renderHeader();
    if (kind !== 'status') active?.instance?.update?.();
  });
  renderHeader();
  // 사진: 보관 일수 · 한도 단계 받아 두기, 기간이 지난 여행은 기기 캐시도 비움
  const onImageStatus = (e) => { if (e.detail?.tripId === params.id) renderHeader(); };
  window.addEventListener('app:image-status', onImageStatus);
  if (!admin) refreshStatus(params.id).finally(() => {
    purgeExpiredCache(store);
    // 출발 7일 전 ~ 여행 중이면 썸네일 · 문서 원본을 받아 둠 (오프라인 대비)
    const imgs = store.list('trip_images');
    if (imgs.length && prefetchWindow(store.trip, todayIn(store.trip.timezone))) prefetchTripImages(params.id, imgs).catch(() => {});
  });
  await showTab(params.tab || 'places');

  // 관리자 보기에서 고치려고 하면 (store 가 막고 알림) — 연달아 눌러도 한 번만
  let roAt = 0;
  const onReadOnly = () => {
    if (Date.now() - roAt < 1500) return;
    roAt = Date.now();
    toast('관리자 보기에서는 고칠 수 없어요. 읽기 전용이에요.', 'error');
  };
  if (admin) window.addEventListener('app:readonly', onReadOnly);

  const off = delegate(app, {
    home: () => {
      if (!admin) { backToHome(navigate); return; }
      let fromAdmin = false;
      try { fromAdmin = sessionStorage.getItem(FROM_ADMIN) === '1'; sessionStorage.removeItem(FROM_ADMIN); } catch { /* 무시 */ }
      if (fromAdmin && history.length > 1) history.back();
      else navigate('/admin', { replace: true });
    },
    'photo-save-all': () => saveAllPhotos(store),
    'photo-notice-close': () => { dismissPhotoNotice(store); renderHeader(); },
    fx: async () => { (await import('../components/fx-calc.js')).openFxCalc(store); },
    'sync-info': () => {
      const pending = store.pendingCount;
      const ago = store.lastSyncedAt ? Math.round((Date.now() - store.lastSyncedAt) / 60000) : null;
      const when = ago == null ? '' : ago < 1 ? ' · 방금' : ` · ${ago}분 전`;
      const text = {
        idle: `동기화됨${when}`,
        syncing: '동기화 중이에요.',
        offline: pending ? `오프라인 · 보낼 변경 ${pending}건. 온라인이 되면 자동으로 보내요.` : '오프라인이에요. 저장된 내용으로 볼 수 있어요.',
        error: '동기화 오류가 있어요. 잠시 후 다시 시도해요.',
      }[store.status] || '동기화됨';
      toast(text, store.status === 'error' ? 'error' : 'info');
      if (navigator.onLine) store.sync();
    },
    // 탭 전환은 기록을 쌓지 않음 → 뒤로가기 한 번이면 홈
    tab: (el) => navigate(`${base}/${el.dataset.tab}`, { replace: true }),
  });

  return {
    update: (p) => {
      if (p.id !== params.id) { location.reload(); return; }
      showTab(p.tab || 'places');
    },
    cleanup: () => {
      off(); unsub(); window.removeEventListener('app:image-status', onImageStatus);
      window.removeEventListener('app:readonly', onReadOnly);
      active?.instance?.destroy?.();
      store.destroy();
      markClosed(params.id);
    },
  };
}
