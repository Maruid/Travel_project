import { html, setHTML, delegate, formValues, $ } from '../../lib/dom.js';
import { openSheet, closeSheet, toast, copyText, ask } from '../../components/ui.js';
import { rpc, supabase, errorText } from '../../lib/supabase.js';
import { changedFields } from '../../lib/patch.js';
import { getUser, isAnonymous, linkGoogle } from '../../lib/auth.js';
import { APP_URL } from '../../config.js';
import { navigate } from '../../router.js';
import { color, icon } from '../../lib/safe.js';
import { openDeviceCodeIssue } from '../../components/account.js';
import { downloadTripMap } from '../../lib/offline-map.js';
import { getPref, setPref, PREF_ANCHOR_NEAR_SORT } from '../../lib/prefs.js';
import { mapSettings, settingsSummary } from '../../lib/map-theme.js';
import { openMapSettings } from '../map-settings.js';
import { openThemeSettings } from '../theme-settings.js';
import { themeChoice, choiceLabel } from '../../lib/app-theme.js';
import { openPlaceImport, openShareCodes } from '../place-import.js';
import { canShare, shareContent } from '../../lib/native.js';
import { appSectionHtml, appSectionActions } from '../../components/app-settings.js';
import { openHowTo } from '../../components/how-to.js';
import { dotDate } from '../../lib/format.js';
import { ic, faIc, faName } from '../../lib/icon-html.js';

const CAT_KINDS = { food: '식당', cafe: '카페', bar: '술집', spot: '명소', shop: '쇼핑', lodging: '숙소', transit: '교통', etc: '기타' };
const CAT_COLORS = ['#f43f5e', '#ec4899', '#c084fc', '#3b82f6', '#06b6d4', '#0d9488', '#10b981', '#84cc16', '#eab308', '#f59e0b', '#f97316', '#94a3b8'];
// 새 아이콘으로 그림이 겹치지 않는 12개 (6개씩 두 줄). 예전에 저장한 다른 이름은 같은 그림 자리에 선택돼 보임
const CAT_ICONS = ['fa-utensils', 'fa-mug-saucer', 'fa-wine-glass', 'fa-bag-shopping', 'fa-landmark', 'fa-tree',
  'fa-ticket', 'fa-camera', 'fa-hotel', 'fa-train-subway', 'fa-bus', 'fa-star'];

// ---------- 설정 화면 공통 모양: 묶음 제목 + 한 줄 행 (아이콘 · 제목 · 설명 · 오른쪽 값) ----------
const CHEVRON = ic('chevR', 18, 'text-text-3 flex-shrink-0');
const groupTitle = (text) => html`<h2 class="text-label1 font-semibold text-text-2 px-1 pt-3">${text}</h2>`;
const group = (body) => html`<section class="rounded-16 border border-line-3 bg-surface divide-y divide-line-3 overflow-hidden">${body}</section>`;
const ROW = 'w-full min-h-14 flex items-center gap-3 px-4 py-2.5 text-left';

// action 이 없으면 누를 수 없는 줄, nested 면 안에 버튼이 있어서 <div role="button"> 으로 그림
function row({ action, nested, icon: name, title, sub, warn = false, right = CHEVRON, dim = false }) {
  const inner = html`
    ${ic(name, 22, 'text-text-2 flex-shrink-0')}
    <span class="flex-1 min-w-0"><span class="block text-body1 font-medium text-text">${title}</span>${sub ? html`<span class="block text-label2 break-keep ${warn ? 'text-caution-text' : 'text-text-2'}">${sub}</span>` : ''}</span>
    ${right}`;
  const cls = `${ROW}${dim ? ' opacity-50' : ''}`;
  if (!action) return html`<div class="${cls}">${inner}</div>`;
  if (nested) return html`<div role="button" tabindex="0" data-action="${action}" class="${cls} cursor-pointer active:bg-fill-2">${inner}</div>`;
  return html`<button data-action="${action}" class="${cls} active:bg-fill-2">${inner}</button>`;
}

export function mount(root, store) {
  let anonymous = true;
  getUser().then((u) => { anonymous = isAnonymous(u); update(); });

  const inviteUrl = () => (store.invite ? `${APP_URL}#/join/${store.invite.token}` : null);
  const viewUrl = () => (store.viewLink?.token ? `${APP_URL}#/view/${store.viewLink.token}` : null);

  function update() {
    const owner = store.isOwner;
    const me = store.me;
    const t = store.trip;
    const members = store.activeMembers();
    const customCats = store.list('categories');
    const allowCats = !!t.allow_custom_categories;
    const anchorNear = getPref(PREF_ANCHOR_NEAR_SORT);
    const withCoords = store.list('places').filter((p) => p.lat != null).length;
    const geoReviewCount = store.list('places').filter((p) => p.geo_review?.type === 'review').length;
    const geoAutoCount = store.list('places').filter((p) => p.geo_review?.type === 'auto').length;
    const viewOn = !!store.viewLink?.enabled;

    const when = t.start_date ? `${dotDate(t.start_date)}${t.end_date && t.end_date !== t.start_date ? ` ~ ${dotDate(t.end_date)}` : ''}` : '';

    setHTML(root, html`
      <div id="more-wrap" class="p-4 space-y-3">
        <section class="set-all rounded-16 border border-line-3 bg-surface p-4 flex items-center gap-3">
          <span class="text-title2 flex-shrink-0">${t.cover_emoji || '✈️'}</span>
          <div class="flex-1 min-w-0">
            <p class="text-headline font-semibold text-text truncate">${t.title}</p>
            <p class="text-label2 text-text-2 break-keep tabular-nums">${[t.destination, when, `멤버 ${members.length}명`].filter(Boolean).join(' · ')}</p>
          </div>
          ${owner ? html`<button data-action="edit-trip" class="edit-btn" aria-label="여행 정보 수정">${ic('edit', 16)}</button>` : ''}
        </section>

        <div class="set-block space-y-3">
        ${groupTitle('함께하기')}
        ${group(html`
          ${row({ action: 'invite', nested: true, icon: 'link', title: '초대 링크', sub: '받은 사람은 누구나 참여해서 편집할 수 있어요',
            right: html`<span class="flex gap-1 flex-shrink-0">
              <button data-action="copy-invite" class="btn btn-s btn-fill">복사</button>
              ${canShare() ? html`<button data-action="share-invite" class="btn btn-s btn-fill">공유</button>` : ''}</span>` })}
          ${row({ action: 'view-link', icon: 'globe', title: '보기 전용 링크', sub: '로그인 없이 일정 · 장소 · 가이드만 봐요',
            right: html`<span class="text-label2 flex-shrink-0 ${viewOn ? 'font-semibold text-brand-text' : 'text-text-3'}">${viewOn ? '켜짐' : '꺼짐'}</span>${CHEVRON}` })}
        `)}
        ${group(html`
          <div class="${ROW}">
            ${ic('person', 22, 'text-text-2 flex-shrink-0')}
            <span class="flex-1 text-body1 font-medium text-text">멤버 ${members.length}명</span>
            <button data-action="add-placeholder" class="btn btn-s btn-fill">${ic('plus', 16)}동행자 추가</button>
          </div>
          ${members.map((m) => {
            const n = store.deviceCount(m.id);
            const meta = [m.id === me?.id ? '나' : '', m.role === 'owner' ? '방장' : '', n === 0 ? '미연결' : n > 1 ? `${n}대` : ''].filter(Boolean).join(' · ');
            const rename = m.id === me?.id ? 'rename' : !m.user_id && 'rate_mode' in (store.budget || {}) ? 'rename-other' : '';
            return html`
            <div class="flex items-center gap-3 pl-4 pr-2 min-h-12">
              <span class="w-2.5 h-2.5 mx-1.5 rounded-full flex-shrink-0" style="background:${color(m.color, '#64748b')}"></span>
              <span class="flex-1 min-w-0 truncate text-body2 text-text">${m.display_name}${meta ? html`<span class="text-label2 text-text-3"> · ${meta}</span>` : ''}</span>
              ${rename ? html`<button data-action="${rename}" data-id="${m.id}" class="icon-btn" aria-label="${m.display_name} 이름 변경">${ic('edit', 18)}</button>` : ''}
              ${owner && m.role !== 'owner' ? html`<button data-action="member-menu" data-id="${m.id}" class="icon-btn" aria-label="${m.display_name} 관리">${ic('more', 20)}</button>` : ''}
            </div>`;
          })}
        `)}

        </div>

        <div class="set-block space-y-3">
        ${groupTitle('장소')}
        ${group(html`
          ${row({ action: 'categories', icon: 'tag', title: '카테고리',
            sub: !allowCats ? '직접 만들기 꺼짐' : customCats.length ? `기본 + 직접 만든 ${customCats.length}개` : '기본 카테고리만 쓰는 중' })}
          ${row({ action: 'place-import', icon: 'download', title: '장소 가져오기', sub: '내 다른 여행이나 공유 코드에서 골라 복사해요' })}
          ${owner ? row({ action: 'share-codes', icon: 'ext', title: '장소 공유 코드', sub: '다른 여행에서 이 장소들을 가져가요' }) : ''}
          ${row({ action: 'geo', icon: 'location', title: '위치 검토', dim: !(geoReviewCount + geoAutoCount), warn: geoReviewCount > 0,
            sub: geoReviewCount + geoAutoCount ? `확인 필요 ${geoReviewCount}곳 · 자동으로 바뀜 ${geoAutoCount}곳` : '검토할 장소가 없어요' })}
          ${owner ? row({ action: 'google-bulk', icon: 'google', title: '구글 정보 일괄 채우기', sub: '구글 정보가 없는 장소에 영업시간 · 평점 · 좌표를 채워요' }) : ''}
        `)}

        </div>

        <div class="set-block space-y-3">
        ${groupTitle('이 기기')}
        ${group(html`
          ${row({ icon: 'download', title: '오프라인 지도', sub: `장소 ${withCoords}곳 주변 · 출발 전 와이파이에서`,
            right: html`<button data-action="offline-map" class="btn btn-s btn-fill">저장</button>` })}
          ${row({ action: 'theme-settings', icon: 'moon', title: '화면 테마', sub: choiceLabel(themeChoice()) })}
          ${row({ action: 'map-settings', icon: 'map', title: '지도 설정', sub: settingsSummary(mapSettings()) })}
          <label class="${ROW} cursor-pointer">
            ${ic('filter', 22, 'text-text-2 flex-shrink-0')}
            <span class="flex-1 min-w-0"><span class="block text-body1 font-medium text-text">기준점 가까운 순</span>
              <span class="block text-label2 text-text-2 break-keep">기준점 목록을 지도 중심 가까운 순으로</span></span>
            <input type="checkbox" data-action="anchor-near" ${anchorNear ? 'checked' : ''} class="accent-brand w-5 h-5 flex-shrink-0">
          </label>
        `)}
        <section class="rounded-16 border border-line-3 bg-surface p-4 space-y-3">
          ${appSectionHtml()}
        </section>

        </div>

        <div class="set-block space-y-3">
        ${groupTitle('계정')}
        ${group(html`
          ${anonymous
            ? row({ action: 'link-google', icon: 'google', title: 'Google 계정 연결',
                sub: owner ? '방장은 연결을 권장해요. 기기를 바꿔도 이어서 써요' : `다른 기기에서도 "${me?.display_name || '나'}"(으)로 쓸 수 있어요` })
            : row({ icon: 'google', title: 'Google 계정 연결됨', sub: '다른 기기에서도 같은 계정으로 로그인하면 돼요',
                right: ic('check', 20, 'text-positive-text flex-shrink-0') })}
          ${row({ action: 'device-code', icon: 'lock', title: '기기 추가 코드', sub: '로그인 없이 쓸 때, 새 기기를 코드로 연결해요' })}
          ${row({ action: 'how-to', icon: 'book', title: '사용 방법', sub: '장소 · 일정 · 가이드 · 경비 · 할 일 · 오프라인' })}
        `)}

        </div>

        <div class="set-all pt-3">
          ${owner
            ? html`<button data-action="delete-trip" class="btn btn-l btn-fill !text-negative-text">여행 삭제</button>`
            : html`<button data-action="leave" class="btn btn-l btn-line !text-negative-text">이 여행에서 나가기</button>`}
        </div>
      </div>`);
  }

  // 보기 전용 링크 켜기 · 끄기 · 다시 만들기 (owner, migration_011)
  async function setViewLink(enabled, regenerate, checkbox = null) {
    try {
      store.viewLink = await rpc('set_view_link', { p_trip: store.tripId, p_enabled: enabled, p_regenerate: regenerate });
      store.saveCache();
      toast(regenerate ? '새 링크를 만들었어요.' : enabled ? '보기 전용 링크를 켰어요.' : '보기 전용 링크를 껐어요. 이제 링크로 열 수 없어요.');
      update();
    } catch (e) {
      if (checkbox) checkbox.checked = !enabled;
      toast(errorText(e), 'error');
    }
  }

  async function run(fn, okMsg) {
    // 성공하면 true: 실패했는데 입력 창이 닫히지 않게
    try { await fn(); if (okMsg) toast(okMsg); await store.sync(); return true; }
    catch (e) { toast(errorText(e), 'error'); return false; }
  }

  // 시트 하나를 draw() 로 다시 그릴 수 있게 열기 (링크 재발급 · 켜기처럼 시트 안에서 값이 바뀌는 경우)
  function openLiveSheet(body, actions) {
    openSheet(html`<div data-live></div>`, (el) => {
      const box = el.querySelector('[data-live]');
      const draw = () => setHTML(box, body());
      draw();
      return delegate(el, actions(draw));
    });
  }

  const linkBox = (url, copy, share) => html`
    <div class="flex gap-2">
      <input readonly class="input min-w-0 !text-label2" value="${url || '불러오는 중…'}" aria-label="링크">
      <button data-action="${copy}" class="btn btn-l btn-fill !w-auto">복사</button>
      ${canShare() ? html`<button data-action="${share}" class="btn btn-l btn-fill !w-auto">공유</button>` : ''}
    </div>`;
  const sheetTitle = (text) => html`<h3 class="text-headline font-semibold text-text">${text}</h3>`;
  const sheetDesc = (text) => html`<p class="text-label1 text-text-2 mt-1 mb-3 break-keep">${text}</p>`;
  const toggle = (action, on, title, sub = '') => html`
    <label class="flex items-center gap-3 min-h-12 cursor-pointer">
      <span class="flex-1 min-w-0"><span class="block text-body1 font-medium text-text">${title}</span>${sub ? html`<span class="block text-label2 text-text-2">${sub}</span>` : ''}</span>
      <input type="checkbox" data-action="${action}" ${on ? 'checked' : ''} class="accent-brand w-5 h-5 flex-shrink-0">
    </label>`;

  const openInviteSheet = () => openLiveSheet(() => html`
    ${sheetTitle('초대 링크')}
    ${sheetDesc('이 링크를 받은 사람은 누구나 참여해서 편집할 수 있어요.')}
    ${linkBox(inviteUrl(), 'copy-invite', 'share-invite')}
    ${store.isOwner ? html`<button data-action="regen" class="btn btn-l btn-line mt-3">링크 재발급</button>
      <p class="text-label2 text-text-2 mt-1 break-keep">재발급하면 기존 링크는 더 이상 동작하지 않아요.</p>` : ''}`,
  (draw) => ({
    'copy-invite': () => inviteUrl() && copyText(inviteUrl(), '초대 링크'),
    'share-invite': () => shareContent({ title: store.trip.title, url: inviteUrl() }),
    regen: async () => {
      if (!await ask({ title: '초대 링크를 재발급할까요?', desc: '기존 링크로는 더 이상 참여할 수 없어요.', ok: '재발급' })) return;
      await run(() => rpc('regenerate_invite', { p_trip: store.tripId }), '새 링크를 발급했어요.');
      draw();
    },
  }));

  const openViewLinkSheet = () => openLiveSheet(() => {
    const on = !!store.viewLink?.enabled;
    return html`
      ${sheetTitle('보기 전용 링크')}
      ${sheetDesc('로그인 없이 일정 · 장소 · 가이드만 볼 수 있어요. 경비 · 할 일 · 멤버는 보이지 않고, 고칠 수 없어요. 부모님께 일정 공유할 때 좋아요.')}
      ${store.isOwner ? toggle('view-toggle', on, '링크 켜기') : html`<p class="text-label1 mb-2 ${on ? 'font-semibold text-brand-text' : 'text-text-3'}">${on ? '켜짐' : '꺼짐'}</p>`}
      ${on ? html`<div class="mt-2">${linkBox(viewUrl(), 'copy-view', 'share-view')}</div>
        ${store.isOwner ? html`<button data-action="view-regen" class="btn btn-l btn-line mt-3">링크 다시 만들기</button>
          <p class="text-label2 text-text-2 mt-1 break-keep">다시 만들면 기존 링크는 더 이상 열리지 않아요.</p>` : ''}`
        : store.isOwner ? '' : html`<p class="text-label2 text-text-2">방장이 켤 수 있어요.</p>`}`;
  }, (draw) => ({
    'copy-view': () => viewUrl() && copyText(viewUrl(), '보기 전용 링크'),
    'share-view': () => shareContent({ title: `${store.trip.title} 일정`, url: viewUrl() }),
    'view-toggle': (el) => setViewLink(el.checked, false, el).then(draw),
    'view-regen': async () => {
      if (!await ask({ title: '링크를 다시 만들까요?', desc: '지금 링크로는 더 이상 볼 수 없어요.', ok: '다시 만들기' })) return;
      await setViewLink(true, true);
      draw();
    },
  }));

  // 카테고리: 직접 만든 카테고리 목록 + (owner) 직접 만들기 허용 켜기 · 끄기
  const openCategories = () => openLiveSheet(() => {
    const allow = !!store.trip.allow_custom_categories;
    const cats = store.list('categories');
    return html`
      ${sheetTitle('카테고리')}
      ${sheetDesc('기본 카테고리(식당 · 카페 · 명소 등)에 더해 이 여행에서 쓸 카테고리를 만들어요.')}
      ${allow ? html`
        <div class="flex flex-wrap gap-2">
          ${cats.map((c) => html`
            <button data-action="edit-cat" data-id="${c.id}" class="chip touch-area flex items-center gap-1.5">
              <span class="flex" data-ink style="--ink:${color(c.color)}">${faIc(c.icon, 16)}</span>${c.name}</button>`)}
          <button data-action="add-cat" class="btn btn-s btn-line">${ic('plus', 16)}추가</button>
        </div>` : html`<p class="text-label1 text-text-2">${store.isOwner ? '직접 만들기가 꺼져 있어요.' : '방장이 직접 만들기를 꺼 두었어요.'}</p>`}
      ${store.isOwner ? html`<div class="mt-3 pt-3 border-t border-line-3">
        ${toggle('allow-cats', allow, '카테고리 직접 만들기 허용', '끄면 모든 멤버가 기본 카테고리만 써요.')}</div>` : ''}`;
  }, (draw) => ({
    'add-cat': () => openCategoryEditor(store, null),
    'edit-cat': (el) => openCategoryEditor(store, el.dataset.id),
    'allow-cats': (el) => run(async () => {
      const { error } = await supabase.from('trips').update({ allow_custom_categories: el.checked }).eq('id', store.tripId);
      if (error) throw error;
    }, el.checked ? '카테고리 직접 만들기를 켰어요.' : '카테고리 직접 만들기를 껐어요.').then(draw),
  }));

  // 위치 검토: 한 종류만 있으면 바로 열고, 둘 다 있으면 고르기
  async function openGeo() {
    const places = store.list('places');
    const review = places.filter((p) => p.geo_review?.type === 'review').length;
    const auto = places.filter((p) => p.geo_review?.type === 'auto').length;
    if (!review && !auto) { toast('검토할 장소가 없어요.'); return; }
    const { openGeoReview } = await import('./places.js');
    const go = (type) => openGeoReview(store, type, { onDone: () => closeSheet() });
    if (!review || !auto) { go(review ? 'review' : 'auto'); return; }
    openSheet(html`
      <h3 class="text-headline font-semibold text-text mb-3">위치 검토</h3>
      <div class="grid grid-cols-2 gap-2">
        <button data-action="go" data-type="review" class="btn btn-m btn-fill !text-caution-text">확인 필요 ${review}곳</button>
        <button data-action="go" data-type="auto" class="btn btn-m btn-fill">자동으로 바뀜 ${auto}곳</button>
      </div>
      <p class="text-label2 text-text-2 mt-2 break-keep">자동으로 바뀐 곳은 구글 좌표가 기존 핀과 300m 이내라 바로 반영한 곳이에요. 비교해 보고 되돌릴 수 있어요.</p>`,
    (el) => delegate(el, { go: (b) => go(b.dataset.type) }));
  }

  const off = delegate(root, {
    'copy-invite': () => inviteUrl() && copyText(inviteUrl(), '초대 링크'),
    ...appSectionActions(() => update()),
    'share-invite': () => shareContent({ title: store.trip.title, url: inviteUrl() }),
    invite: () => openInviteSheet(),
    'view-link': () => openViewLinkSheet(),
    categories: () => openCategories(),
    geo: () => openGeo(),
    'how-to': () => openHowTo(),
    'rename-other': async (el) => {
      const m = store.member(el.dataset.id);
      const name = await ask({ title: '동행자 이름 변경', ok: '저장', cancel: '그대로 두기', input: { value: m?.display_name, maxlength: 20 } });
      if (name && name !== m?.display_name) run(() => rpc('rename_placeholder_member', { p_member: el.dataset.id, p_display_name: name }), '이름을 바꿨어요.');
    },
    rename: async () => {
      const name = await ask({ title: '내 이름 변경', ok: '저장', input: { value: store.me?.display_name, maxlength: 20 } });
      if (name && name !== store.me?.display_name) run(() => rpc('update_my_name', { p_trip: store.tripId, p_display_name: name }), '이름을 바꿨어요.');
    },
    'add-placeholder': async () => {
      const name = await ask({ title: '동행자 추가', desc: '앱을 쓰지 않는 사람도 결제자로 지정할 수 있어요.', ok: '추가', cancel: '닫기', input: { placeholder: '이름', maxlength: 20 } });
      if (name) run(() => rpc('add_placeholder_member', { p_trip: store.tripId, p_display_name: name }), '추가했어요.');
    },
    'member-menu': (el) => openMemberMenu(store, el.dataset.id, run),
    'edit-trip': () => openTripEditor(store, run),
    'google-bulk': () => openGoogleBulk(store),
    'delete-trip': async () => {
      const typed = await ask({ title: '여행을 삭제할까요?', desc: `'${store.trip.title}' 여행과 모든 데이터가 삭제되고 되돌릴 수 없어요. 확인을 위해 여행 이름을 입력해 주세요.`, ok: '삭제', danger: true, input: { placeholder: store.trip.title } });
      if (!typed) return;
      if (typed !== store.trip.title.trim()) { toast('이름이 일치하지 않아요.', 'error'); return; }
      // 사진 파일을 먼저 지움 (여행 행이 지워지면 권한 확인이 안 되므로). 남은 건 서버 정리가 지움
      const { removeTripFiles } = await import('../../lib/images.js');
      await removeTripFiles(store.tripId, store.list('trip_images', { includeDeleted: true }));
      const { error } = await supabase.from('trips').delete().eq('id', store.tripId);
      if (error) { toast(errorText(error), 'error'); return; }
      localStorage.removeItem(store.cacheKey); localStorage.removeItem(store.outboxKey);
      toast('삭제했어요.'); navigate('/');
    },
    'link-google': () => linkGoogle().catch((e) => toast(errorText(e), 'error')),
    'device-code': () => openDeviceCodeIssue(store.tripId),
    'place-import': () => openPlaceImport(store),
    'share-codes': () => openShareCodes(store),
    'theme-settings': () => openThemeSettings({ onChange: () => update() }),
    'map-settings': () => openMapSettings(store, { onChange: () => update() }),
    'anchor-near': (el) => {
      setPref(PREF_ANCHOR_NEAR_SORT, el.checked);
      toast(el.checked ? '장소 탭의 기준점 목록을 지도 중심에서 가까운 순으로 보여줘요.' : '기준점 목록을 등록 순서로 보여줘요.');
    },
    'offline-map': async (btn) => {
      if (btn.dataset.busy) return;
      if (!navigator.onLine) { toast('온라인 상태에서 받아주세요.', 'error'); return; }
      const points = store.list('places').filter((p) => p.lat != null);
      if (!points.length) { toast('위치가 등록된 장소가 없어요.', 'error'); return; }
      if (!await ask({ title: '오프라인 지도를 저장할까요?', desc: `등록한 장소 ${points.length}곳 주변 지도를 받아요. 와이파이를 권장해요.`, ok: '저장', cancel: '닫기' })) return;
      if (btn.dataset.busy) return;
      btn.dataset.busy = '1';
      const label = btn.innerHTML;
      try {
        const r = await downloadTripMap(points, (done, total) => { btn.textContent = `저장 중... ${Math.floor((done / total) * 100)}%`; });
        toast(`지도 ${r.total - r.failed}장을 저장했어요.${r.failed ? ` (${r.failed}장은 저장하지 못했어요)` : ''}`);
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        delete btn.dataset.busy;
        btn.innerHTML = label;
      }
    },
    leave: async () => {
      if (!await ask({ title: '이 여행에서 나갈까요?', ok: '나가기', danger: true })) return;
      run(async () => { await rpc('leave_trip', { p_trip: store.tripId }); navigate('/'); }, '여행에서 나왔어요.');
    },
  });

  // 앱 버전 · 새 APK 확인 결과가 오면 다시 그림
  window.addEventListener('app:update-info', update);
  update();
  return { update, destroy: () => { off(); window.removeEventListener('app:update-info', update); } };
}

function openMemberMenu(store, memberId, run) {
  const m = store.member(memberId);
  const item = (action, title, desc, cls = 'text-text') => html`
    <button data-action="${action}" class="w-full py-3 text-left">
      <span class="block text-body1 font-medium ${cls}">${title}</span>
      <span class="block text-label2 text-text-2 break-keep">${desc}</span></button>`;
  openSheet(html`
    <h3 class="text-headline font-semibold text-text">${m.display_name}</h3>
    <p class="text-label2 text-text-2 mb-1">방장만 쓸 수 있는 기능이에요</p>
    <div class="divide-y divide-line-3">
      ${store.deviceCount(memberId) > 0 ? html`
        ${item('unlink', '연결 해제', '브라우저를 초기화해 접근을 잃은 경우. 이 이름에 연결된 모든 기기가 끊기고, 같은 링크로 들어와 이 이름을 다시 선택할 수 있게 돼요.')}
        ${item('transfer', '방장 넘기기', '나는 일반 멤버가 돼요.')}` : ''}
      ${item('kick', '강퇴 + 링크 재발급', '지출 기록은 남고, 기존 링크로는 재참여할 수 없게 돼요.', 'text-negative-text')}
    </div>`, (el) => {
    const act = async (confirm, fn, okMsg) => {
      if (!await ask(confirm)) return;
      if (await run(fn, okMsg)) closeSheet();
    };
    return delegate(el, {
      unlink: () => act({ title: '연결을 해제할까요?', desc: `${m.display_name}의 모든 기기 연결이 끊겨요.`, ok: '해제' },
        () => rpc('unlink_member', { p_member: memberId }), '연결을 해제했어요.'),
      transfer: () => act({ title: `${m.display_name}에게 방장을 넘길까요?`, desc: '나는 일반 멤버가 돼요.', ok: '넘기기' },
        () => rpc('transfer_owner', { p_member: memberId }), '방장을 넘겼어요.'),
      kick: () => act({ title: `'${m.display_name}' 멤버를 강퇴할까요?`, desc: '초대 링크도 재발급돼요. 지출 기록은 남아요.', ok: '강퇴', danger: true },
        async () => {
          await rpc('kick_member', { p_member: memberId });
          await rpc('regenerate_invite', { p_trip: store.tripId });
        }, '강퇴하고 새 링크를 발급했어요. 남은 멤버에게 새 링크를 공유해 주세요.'),
    });
  });
}

function openTripEditor(store, run) {
  const t = store.trip;
  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-3">여행 정보</h3>
    <form id="trip-form" class="space-y-2.5">
      <div class="grid grid-cols-[1fr_auto] gap-2">
        <div><label class="label">이름</label><input name="title" class="input" required maxlength="80" value="${t.title}"></div>
        <div><label class="label">이모지</label><input name="cover_emoji" class="input !w-16 text-center" maxlength="4" value="${t.cover_emoji || ''}"></div>
      </div>
      <div><label class="label">여행지</label><input name="destination" class="input" maxlength="80" value="${t.destination || ''}"></div>
      <div class="grid grid-cols-2 gap-2">
        <div><label class="label">시작일</label><input type="date" name="start_date" class="input" value="${t.start_date || ''}"></div>
        <div><label class="label">종료일</label><input type="date" name="end_date" class="input" value="${t.end_date || ''}"></div>
      </div>
      <div><label class="label">현지 시간대</label><input name="timezone" class="input" value="${t.timezone}"></div>
      <button class="btn btn-l btn-brand">저장</button>
    </form>`, (el) => {
    $('#trip-form', el).addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formValues(e.target);
      if (v.start_date && v.end_date && v.end_date < v.start_date) { toast('종료일이 시작일보다 빨라요.', 'error'); return; }
      try { new Intl.DateTimeFormat('en-US', { timeZone: v.timezone || 'x' }); }
      catch { toast('시간대는 Asia/Tokyo 처럼 적어 주세요.', 'error'); return; }
      if (!navigator.onLine) { toast('여행 정보는 인터넷에 연결된 상태에서 저장할 수 있어요. 입력한 내용은 그대로 둘게요.', 'error'); return; }
      const patch = changedFields(t, v);
      if (!Object.keys(patch).length) { closeSheet(); return; }
      const btn = e.target.querySelector('button.btn-brand');
      btn.disabled = true;
      run(async () => {
        const { error } = await supabase.from('trips').update(patch).eq('id', store.tripId);
        if (error) throw error;
      }, '저장했어요.').then((ok) => { if (ok) closeSheet(); else btn.disabled = false; });
    });
  });
}

function openCategoryEditor(store, id) {
  const c = id ? store.get('categories', id) : { name: '', kind: 'food', color: CAT_COLORS[0], icon: CAT_ICONS[0] };
  const icons = CAT_ICONS.map((x) => (faName(x) === faName(c.icon) ? icon(c.icon) : x));
  const ICON_ON = ['bg-brand', 'text-on-brand'];
  const ICON_OFF = ['bg-fill', 'text-text-2'];
  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-3">${id ? '카테고리 수정' : '새 카테고리'}</h3>
    <form id="cat-form" class="space-y-3">
      <div class="grid grid-cols-2 gap-2">
        <div><label class="label">이름 *</label><input name="name" class="input" required maxlength="20" value="${c.name}"></div>
        <div><label class="label">종류</label><select name="kind" class="input">
          ${Object.entries(CAT_KINDS).map(([k, t]) => html`<option value="${k}" ${k === c.kind ? 'selected' : ''}>${t}</option>`)}</select></div>
      </div>
      <div><label class="label">색상</label><div class="grid grid-cols-6 gap-3 justify-items-center">
        ${CAT_COLORS.map((x, i) => html`<button type="button" data-action="pick-color" data-v="${x}" aria-label="색 ${i + 1}" class="touch-area w-8 h-8 rounded-full border-2 ${x === c.color ? 'border-text' : 'border-transparent'}" style="background:${x}"></button>`)}
      </div><input type="hidden" name="color" value="${color(c.color)}"></div>
      <div><label class="label">아이콘</label><div class="grid grid-cols-6 gap-2 justify-items-center">
        ${icons.map((x) => html`<button type="button" data-action="pick-icon" data-v="${x}" aria-label="아이콘 ${faName(x)}" class="w-11 h-11 flex items-center justify-center rounded-12 ${(x === icon(c.icon) ? ICON_ON : ICON_OFF).join(' ')}">${faIc(x, 20)}</button>`)}
      </div><input type="hidden" name="icon" value="${icon(c.icon)}"></div>
      <button class="btn btn-l btn-brand">${id ? '저장' : '추가'}</button>
      ${id ? html`<button type="button" data-action="delete" class="btn btn-l btn-fill !text-negative-text">삭제</button>` : ''}
    </form>`, (el) => {
    const form = $('#cat-form', el);
    const pick = (attr, cls) => (b) => {
      form.elements[attr].value = b.dataset.v;
      el.querySelectorAll(`[data-action="pick-${attr}"]`).forEach((x) => {
        const on = x === b;
        cls.on.forEach((k) => x.classList.toggle(k, on));
        cls.off.forEach((k) => x.classList.toggle(k, !on));
      });
    };
    const off = delegate(el, {
      'pick-color': pick('color', { on: ['border-text'], off: ['border-transparent'] }),
      'pick-icon': pick('icon', { on: ICON_ON, off: ICON_OFF }),
      delete: async () => {
        if (!await ask({ title: '카테고리를 삭제할까요?', desc: '이 카테고리의 장소는 "카테고리 없음"으로 표시돼요.', ok: '삭제', danger: true })) return;
        store.remove('categories', id);
        setTimeout(closeSheet, 120);   // 확인 창의 뒤로가기 처리가 끝난 뒤 시트 닫기
      },
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formValues(form);
      if (id) store.update('categories', id, v);
      else store.insert('categories', { ...v, sort_order: store.nextSortOrder('categories') });
      closeSheet();
    });
    return off;
  });
}

// =====================================================================
// 등록된 장소에 구글 정보 일괄 반영 (owner)
//  - 아직 구글 정보가 없는 장소만 대상 (장소당 검색 1건 + 상세 1건)
//  - 이름·소개처럼 직접 쓴 내용은 유지, 빈 칸과 구글 전용 칸만 채움
//  - 좌표가 기존 핀과 멀면 바꾸지 않고 "확인 필요" 목록에 표시
// =====================================================================
async function openGoogleBulk(store) {
  // 장소 탭 모듈은 지도 라이브러리를 포함해 크므로 필요할 때만 불러옴
  const { refreshFromGoogle, openPlaceDetail, openGeoReview } = await import('./places.js');
  const targets = store.list('places').filter((p) => !p.google_place_id);
  if (!targets.length) { toast('모든 장소에 이미 구글 정보가 있어요.'); return; }
  if (!navigator.onLine) { toast('온라인 상태에서 실행해 주세요.', 'error'); return; }

  let quota = null;
  try { quota = await rpc('places_quota_status'); } catch {}
  const left = quota ? Math.max(0, quota.limit - Math.max(quota.details, quota.search)) : null;
  const need = targets.length;

  openSheet(html`
    <h3 class="text-headline font-semibold text-text mb-2">구글 정보 일괄 채우기</h3>
    <div class="text-label1 text-text-2 space-y-1 mb-3 break-keep">
      <p>구글 정보가 없는 장소 <b class="text-text">${need}곳</b>에 영업시간, 평점, 폐업 여부, 정확한 좌표 등을 채워요.</p>
      <p>이름·소개·메뉴처럼 직접 쓴 내용은 그대로 두고, 빈 칸만 채워요.</p>
      <p>구글 분당 한도 때문에 장소당 약 3초씩 걸려요. (${need}곳 ≈ ${Math.ceil(need * 3.5 / 60)}분)</p>
      ${left != null ? html`<p>이번 달 남은 조회: <b class="${left < need ? 'text-caution-text' : 'text-text'}">${left}건</b> / ${quota.limit}건 (장소당 2건)</p>` : ''}
      ${left != null && left < need ? html`<p class="text-caution-text">남은 한도만큼만 처리하고 멈춰요.</p>` : ''}
    </div>
    <div id="bulk-progress" class="hidden mb-3">
      <div class="w-full h-2 rounded-full bg-fill overflow-hidden"><div id="bulk-bar" class="h-full bg-brand transition-all" style="width:0%"></div></div>
      <p id="bulk-text" class="text-label2 text-text-2 mt-1"></p>
    </div>
    <div id="bulk-result" class="space-y-1.5"></div>
    <button data-action="start" class="btn btn-l btn-brand mt-2">시작하기</button>
  `, (el) => {
    let stopped = false;
    const off = delegate(el, {
      start: async (b) => {
        b.disabled = true; b.textContent = '진행 중... (창을 닫으면 멈춰요)';
        $('#bulk-progress', el).classList.remove('hidden');
        const result = { ok: 0, auto: 0, review: [], notFound: [], failed: [] };
        let i = 0;
        for (const p of targets) {
          if (stopped) break;
          i++;
          $('#bulk-text', el).textContent = `${i} / ${need} · ${p.name}`;
          $('#bulk-bar', el).style.width = `${Math.round((i / need) * 100)}%`;
          let stop = false;
          for (let attempt = 1; attempt <= 3 && !stopped; attempt++) {
            try {
              const r = await refreshFromGoogle(store, store.get('places', p.id) || p);
              if (store.get('places', p.id)?.geo_review?.type === 'auto') result.auto++;
              if (r.review) result.review.push({ id: p.id, name: p.name, distance: r.review.distance, gName: r.place.name });
              else result.ok++;
              break;
            } catch (e) {
              // 구글 분당 한도: 1분 기다렸다가 같은 장소를 다시 시도
              if (e.code === 'PLACES_RATE' && attempt < 3) {
                for (let sec = 60; sec > 0 && !stopped; sec--) {
                  $('#bulk-text', el).textContent = `${i} / ${need} · 구글 분당 한도로 잠시 대기 중 (${sec}초)`;
                  await new Promise((r) => setTimeout(r, 1000));
                }
                continue;
              }
              if (e.code === 'PLACES_LIMIT') { result.failed.push({ name: '이번 달 한도 도달로 중단', id: null }); stop = true; }
              else if (e.code === 'NOT_FOUND') result.notFound.push({ id: p.id, name: p.name });
              else result.failed.push({ id: p.id, name: p.name, msg: e.message });
              if (e.code === 'OFFLINE') stop = true;
              break;
            }
          }
          if (stop) break;
          // 장소당 검색 1건 + 상세 1건 → 3초 간격이면 분당 각 20건 (구글 분당 한도 30 안쪽)
          await new Promise((r) => setTimeout(r, 3000));
        }
        const row = (x, note) => html`
          <button data-action="open" data-id="${x.id || ''}" class="w-full min-h-11 text-left text-label1 px-3 py-2 rounded-8 bg-fill text-text">
            ${x.name}${note ? html` <span class="text-text-2">· ${note}</span>` : ''}</button>`;
        setHTML($('#bulk-result', el), html`
          <p class="text-label1 text-positive-text font-semibold">완료 ${result.ok}곳</p>
          ${result.review.length ? html`<p class="text-label1 text-caution-text font-semibold mt-2">확인 필요 ${result.review.length}곳 (구글 위치가 기존 핀과 멀어 좌표를 바꾸지 않음)</p>
            <button data-action="review-now" data-type="review" class="btn btn-l btn-fill">지도에서 비교하며 검토하기</button>
            <p class="text-label2 text-text-2">나중에 장소 탭 위 배너나 설정 → 위치 검토에서도 이어서 볼 수 있어요.</p>` : ''}
          ${result.auto ? html`<p class="text-label1 text-text-2 mt-2">구글 좌표로 자동 조정 ${result.auto}곳 · <button data-action="review-now" data-type="auto" class="touch-area text-brand-text underline">확인하기</button></p>` : ''}
          ${result.notFound.length ? html`<p class="text-label1 text-text font-semibold mt-2">구글에서 찾지 못함 ${result.notFound.length}곳</p>
            ${result.notFound.map((x) => row(x, '장소 수정에서 링크를 넣어 다시 시도'))}` : ''}
          ${result.failed.length ? html`<p class="text-label1 text-negative-text font-semibold mt-2">가져오지 못함 ${result.failed.length}건</p>
            ${result.failed.map((x) => row(x, x.msg || ''))}` : ''}`);
        b.textContent = '완료';
        $('#bulk-text', el).textContent = `${i} / ${need} 처리`;
      },
      open: (x) => { if (x.dataset.id) openPlaceDetail(store, x.dataset.id, null); },
      'review-now': (x) => openGeoReview(store, x.dataset.type),
    });
    return () => { stopped = true; off(); };
  });
}

