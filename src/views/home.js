import { html, setHTML, delegate } from '../lib/dom.js';
import { ensureUser, getUser } from '../lib/auth.js';
import { accountChip, startGoogleLogin, openAccountMenu, openDeviceCodeEntry } from '../components/account.js';
import { rpc, errorText } from '../lib/supabase.js';
import { spinner, emptyCard, toast, openSheet } from '../components/ui.js';
import { navigate } from '../router.js';
import { ic } from '../lib/icon-html.js';
import { dotDate } from '../lib/format.js';
import { markFromHome } from '../lib/back-nav.js';
import { loadTripList, saveTripList, tripsFromCaches, readSyncIndex, hasCache, agoText } from '../lib/offline.js';
import { onConnectionChange } from '../lib/net.js';
import { schedulePrefetch } from '../lib/prefetch.js';
import { isApp } from '../lib/native.js';
import { openAppSettings } from '../components/app-settings.js';
import { parseAppLink } from '../lib/app-link.js';
import { howToButtonHtml, openHowTo } from '../components/how-to.js';

const WELCOME_KEY = 'app:welcomedAt';
const welcomed = () => { try { return !!localStorage.getItem(WELCOME_KEY); } catch { return true; } };
import { installBannerHtml, promptInstall, dismissBanner } from '../lib/install.js';

export async function render(app) {
  // 1) 기기에 저장된 목록부터 바로 그림 (오프라인이면 서버에 묻지 않음 · 온라인이면 받는 동안 보여줌)
  setHTML(app, spinner());
  let user = await getUser();   // 오프라인이면 즉시, 온라인이면 최대 3초
  const saved = user ? loadTripList(user.id) : null;
  let trips = saved?.trips ?? (user ? tripsFromCaches(user.id) : []);
  let listAt = saved?.at ?? null;
  let fresh = false;        // 이번에 서버에서 받은 목록인지
  let failed = false;       // 온라인인데 서버에 못 닿음
  let refreshing = null;
  let retryTimer = null;    // 약한 신호: 연결 표시는 그대로인데 서버 확인이 안 될 때 20초마다 조용히 재시도

  setHTML(app, html`
    <header class="px-4 sticky top-0 z-40 bg-bg border-b border-line-3 flex items-center justify-between" style="height:calc(var(--h-header) + var(--sat)); padding-top:var(--sat)">
      <h1 class="flex-shrink-0 whitespace-nowrap text-title2 font-bold text-text">내 여행</h1>
      <div class="flex items-center justify-end gap-1 min-w-0 pl-2">
        <span id="chip-slot" class="flex min-w-0"></span>
        <button data-action="admin" class="touch-area flex-shrink-0 whitespace-nowrap px-2 text-label2 text-text-3">관리자</button>
        <button data-action="app-settings" aria-label="앱 설정" class="icon-btn -mr-2.5">${ic('setting', 22)}</button>
      </div>
    </header>

    <!-- 빈 안내 칸(empty:hidden)은 간격을 차지하지 않음 -->
    <main id="home-wrap" class="flex-1 px-4 pt-4 pb-6 space-y-3">
      <div id="net-slot" class="empty:hidden"></div>
      <div id="welcome-slot" class="empty:hidden"></div>
      <div id="install-slot" class="empty:hidden">${installBannerHtml()}</div>
      <div id="list-slot" class="empty:hidden"></div>

      <button data-action="create" class="btn btn-l btn-brand">${ic('plus', 20)}생성 코드로 새 여행 만들기</button>

      <div id="login-slot" class="empty:hidden"></div>

      ${howToButtonHtml()}
    </main>
  `);

  let alive = true;
  const slot = (id) => app.querySelector(id);

  function drawNet() {
    const offline = !navigator.onLine;
    const when = agoText(listAt);
    let body = '';
    if (offline) {
      body = html`<div class="rounded-12 bg-caution-soft px-3 py-2.5 flex items-center gap-2 text-caution-text">
        ${ic('plane', 18)}
        <span class="flex-1 text-label1 break-keep">오프라인 · ${when ? `${when} 받은 내용이에요` : '이 기기에 저장된 내용이에요'}</span></div>`;
    } else if (failed && !fresh) {
      body = html`<div class="rounded-12 bg-caution-soft px-3 py-1.5 flex items-center gap-2 text-caution-text">
        ${ic('warn', 18)}
        <span class="flex-1 text-label1 break-keep">서버에 연결하지 못했어요${when ? ` · ${when} 받은 목록` : ''}</span>
        <button data-action="retry" class="btn btn-s btn-fill">다시 시도</button></div>`;
    }
    setHTML(slot('#net-slot'), body || html``);
  }

  function drawChip() { setHTML(slot('#chip-slot'), accountChip(user)); }

  function drawList() {
    const el = slot('#list-slot');
    if (!trips.length) {
      setHTML(el, navigator.onLine && !fresh && !failed ? spinner() : emptyCard(navigator.onLine
        ? html`아직 참여 중인 여행이 없어요<span class="block">초대 링크로 들어오거나 생성 코드로 새 여행을 만들어 주세요</span>`
        : '이 기기에 저장된 여행이 없어요. 인터넷에 연결된 뒤 다시 열어 주세요.'));
      return;
    }
    const showSaved = !navigator.onLine || !fresh;   // 최신 목록이 아닐 때만 "언제 받은 내용"을 보여줌
    const idx = readSyncIndex();
    setHTML(el, html`<ul class="rounded-16 border border-line-3 bg-surface divide-y divide-line-3 overflow-hidden">${trips.map((t) => {
      const cached = hasCache(t.trip_id);
      const locked = !navigator.onLine && !cached;
      const at = idx[t.trip_id]?.at;
      const note = !showSaved ? '' : cached ? (at ? `저장됨 · ${agoText(at)}` : '저장됨') : '이 기기에 아직 저장되지 않았어요';
      const when = t.start_date ? `${dotDate(t.start_date)}${t.end_date && t.end_date !== t.start_date ? ` ~ ${dotDate(t.end_date)}` : ''}` : '';
      const who = [t.member_count != null ? `${t.member_count}명` : '', t.my_role === 'owner' ? '방장' : ''].filter(Boolean).join(' · ');
      return html`<li>
        <button data-action="${locked ? 'open-locked' : 'open'}" data-id="${t.trip_id}" class="w-full text-left px-4 py-3 flex items-center gap-3 active:bg-fill-2 ${locked ? 'opacity-50' : ''}">
          <span class="text-title2 flex-shrink-0">${t.cover_emoji || '✈️'}</span>
          <span class="flex-1 min-w-0">
            <span class="flex items-baseline gap-2">
              <span class="flex-1 min-w-0 truncate text-body1 font-semibold text-text">${t.title}</span>
              <span class="flex-shrink-0 text-caption1 text-text-3">${who}</span>
            </span>
            <span class="block truncate text-label2 text-text-2 tabular-nums">${[t.destination, when].filter(Boolean).join(' · ')}</span>
            ${note ? html`<span class="block text-caption1 ${cached ? 'text-text-3' : 'text-caution-text'}">${note}</span>` : ''}
          </span>
          ${ic('chevR', 18, 'text-text-3 flex-shrink-0')}
        </button></li>`;
    })}</ul>`);
  }

  // 오프라인에서는 로그인 안내를 숨김 (눌러도 Google 로 갈 수 없음)
  function drawLogin() {
    setHTML(slot('#login-slot'), navigator.onLine && !user?.offline ? html`
      <div class="p-4 rounded-16 border border-line-3 bg-surface space-y-2">
        <p class="text-body2 font-semibold text-text break-keep">다른 기기에서 쓰던 여행이 안 보이나요?</p>
        <p class="text-label2 text-text-2 break-keep">Google 로 쓰고 있었다면 오른쪽 위 로그인을, 로그인 없이 쓰고 있었다면 기존 기기에서 받은 기기 추가 코드를 입력해 주세요.</p>
        <div class="grid grid-cols-2 gap-2 pt-1">
          <button data-action="account-login" class="btn btn-fill">${ic('google', 18)}Google 로그인</button>
          <button data-action="device-code" class="btn btn-fill">${ic('lock', 18)}기기 추가 코드</button>
          ${isApp() ? html`<button data-action="paste-link" class="btn btn-fill col-span-2">${ic('link', 18)}초대 링크로 참여</button>` : ''}
        </div>
      </div>` : html``);
  }

  // 안드로이드 앱 처음 실행: 앱은 크롬과 저장소가 따로라 "새 기기"로 보임 → 옮겨 오는 방법 안내
  function drawWelcome() {
    const show = isApp() && !welcomed() && navigator.onLine;
    setHTML(slot('#welcome-slot'), show ? html`
      <div class="p-4 rounded-16 bg-brand-soft space-y-2">
        <div class="flex items-center gap-2">
          <p class="flex-1 text-body2 font-semibold text-text">앱에 오신 걸 환영해요</p>
          <button data-action="welcome-close" class="touch-area text-text-2" aria-label="닫기">${ic('close', 18)}</button>
        </div>
        <p class="text-label2 text-text-2 break-keep">앱은 크롬과 저장 공간이 따로라, 크롬에서 쓰던 여행은 아래 방법으로 이어서 쓸 수 있어요.</p>
        <ul class="text-label2 text-text-2 space-y-1 break-keep">
          <li><b class="block text-text">Google 로 쓰고 있었다면</b>Google 로그인</li>
          <li><b class="block text-text">로그인 없이 쓰고 있었다면</b>크롬에서 설정 탭 › 기기 추가 코드를 눌러 코드를 받고, 여기 <span class="whitespace-nowrap">[기기 코드]에</span> 입력</li>
          <li><b class="block text-text">처음이라면</b>받은 초대 링크를 붙여 넣기</li>
        </ul>
        <div class="grid grid-cols-3 gap-1.5 pt-1">
          <button data-action="account-login" class="btn btn-s btn-fill">로그인</button>
          <button data-action="device-code" class="btn btn-s btn-fill">기기 코드</button>
          <button data-action="paste-link" class="btn btn-s btn-fill">초대 링크</button>
        </div>
      </div>` : html``);
  }

  const drawAll = () => { if (!alive || !slot('#list-slot')) return; drawNet(); drawWelcome(); drawChip(); drawList(); drawLogin(); };

  // 2) 서버에서 최신 목록 받기 (로그인 확인이 된 경우에만: 확인 전에 물으면 빈 목록이 와서 저장된 목록을 지움)
  async function refresh({ quiet = false, recheck = true } = {}) {
    if (refreshing) return refreshing;
    clearTimeout(retryTimer);
    if (!navigator.onLine) { drawAll(); return; }
    refreshing = (async () => {
      try {
        // 방금 확인에 실패했으면(첫 화면) 3초를 또 기다리지 않음
        if (!recheck && user?.offline) throw new Error('OFFLINE');
        user = await ensureUser();
        if (user.offline) throw new Error('OFFLINE');
        const rows = await rpc('my_trips');
        trips = rows || []; listAt = Date.now(); fresh = true; failed = false;
        saveTripList(user.id, trips, listAt);
        schedulePrefetch();
      } catch (e) {
        failed = true;
        if (!trips.length && !quiet && navigator.onLine && e?.message !== 'OFFLINE') toast(errorText(e), 'error');
        if (navigator.onLine && app.isConnected) retryTimer = setTimeout(() => refresh({ quiet: true }), 20000);
      }
    })().finally(() => { refreshing = null; drawAll(); });
    if (alive) drawList();
    return refreshing;
  }

  drawAll();
  refresh({ recheck: false });

  const off = delegate(app, {
    open: (el) => { markFromHome(); navigate(`/trip/${el.dataset.id}/places`); },
    'open-locked': () => toast('이 여행은 이 기기에 아직 저장되지 않았어요. 인터넷에 연결된 뒤 한 번 열어 주세요.'),
    retry: () => refresh(),
    install: async () => {
      const r = await promptInstall();
      if (r === 'accepted') toast('설치했어요. 홈 화면의 앱 아이콘으로 열어 주세요.');
      refreshInstall();
    },
    'install-dismiss': () => { dismissBanner(); refreshInstall(); },
    create: () => navigate('/create'),
    admin: () => navigate('/admin'),
    'how-to': () => openHowTo(),
    'account-login': () => startGoogleLogin({ hasLocalTrips: trips.length > 0 }),
    'account-menu': async () => openAccountMenu(await getUser()),
    'account-offline': () => toast(navigator.onLine ? '로그인 상태를 확인하는 중이에요. 잠시 후 다시 눌러 주세요.' : '오프라인이에요. 계정 메뉴는 인터넷에 연결된 뒤 쓸 수 있어요.'),
    'device-code': () => openDeviceCodeEntry(),
    'paste-link': () => openLinkEntry(),
    // 앱 받기 · 업데이트 · 화면 켜두기 · 화면 정보 (여행이 있는 사람만 앱 받기)
    'app-settings': () => openAppSettings({ hasTrips: trips.length > 0 }),
    'welcome-close': () => {
      try { localStorage.setItem(WELCOME_KEY, String(Date.now())); } catch {}
      drawWelcome();
    },
  });
  // 설치 가능 신호가 늦게 오거나 설치가 끝나면 띠만 다시 그림
  function refreshInstall() {
    const el = app.querySelector('#install-slot');
    if (el) setHTML(el, installBannerHtml());
  }
  // 연결이 바뀌면(흔들림 걸러서) 표시를 바꾸고, 다시 연결되면 목록 · 계정 자동 갱신 (열린 입력 창은 건드리지 않음)
  const offNet = onConnectionChange((online) => {
    if (online) { fresh = false; refresh({ quiet: true }); }
    else { getUser().then((u) => { user = u || user; drawAll(); }); }
  });
  // 미리 받기가 끝나면 "저장됨 · n분 전" 갱신
  const onSynced = () => { if (alive) drawList(); };
  // 앱으로 돌아왔을 때 목록이 5분 넘게 지났으면 조용히 새로 받음
  const onVisible = () => {
    if (document.visibilityState === 'visible' && navigator.onLine && (!listAt || Date.now() - listAt > 5 * 60 * 1000)) refresh({ quiet: true });
  };
  window.addEventListener('app:installable', refreshInstall);
  window.addEventListener('app:trips-synced', onSynced);
  document.addEventListener('visibilitychange', onVisible);
  return { cleanup: () => {
    alive = false;
    off(); offNet(); clearTimeout(retryTimer);
    window.removeEventListener('app:installable', refreshInstall);
    window.removeEventListener('app:trips-synced', onSynced);
    document.removeEventListener('visibilitychange', onVisible);
  } };
}

// 앱에서 초대 · 보기 전용 링크 붙여넣기 → 그 화면으로 (앱은 링크를 눌러도 크롬이 열리므로)
function openLinkEntry() {
  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-1">초대 링크로 참여</h3>
    <p class="text-label1 text-text-2 mb-3 break-keep">받은 초대 링크(또는 보기 전용 링크)를 통째로 붙여 넣어 주세요. 메시지 글과 섞여 있어도 돼요.</p>
    <form id="link-form" class="space-y-3">
      <textarea name="link" rows="3" class="input" placeholder="https://maruid.github.io/Travel_project/#/join/…" required></textarea>
      <button class="btn btn-l btn-brand">열기</button>
    </form>`, (el) => {
    const form = el.querySelector('#link-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const path = parseAppLink(form.elements.link.value);
      if (!path) { toast('초대 링크를 찾지 못했어요. 링크 전체를 붙여 넣어 주세요.', 'error'); return; }
      navigate(path);   // 시트는 화면 이동과 함께 닫힘 (closeSheet 를 먼저 부르면 뒤로가기가 이동을 되돌림)
    });
  });
}
