import { html, setHTML, delegate, formValues, $ } from '../lib/dom.js';
import { openInAppHtml } from '../lib/native.js';
import { ensureUser } from '../lib/auth.js';
import { rpc, errorText } from '../lib/supabase.js';
import { spinner, toast, ask } from '../components/ui.js';
import { ic } from '../lib/icon-html.js';
import { dotDate } from '../lib/format.js';
import { navigate } from '../router.js';
import { startGoogleLogin, openDeviceCodeEntry } from '../components/account.js';

export async function render(app, { token }) {
  setHTML(app, spinner('초대 정보를 확인하는 중…'));

  let preview;
  try {
    await ensureUser();
    preview = await rpc('preview_invite', { p_token: token });
  } catch (e) {
    setHTML(app, html`
      <main class="p-6 text-center flex flex-col items-center gap-4" style="margin-top:calc(5rem + var(--sat))">
        ${ic('link', 32, 'text-text-3')}
        <p class="text-body2 text-text break-keep">${errorText(e)}</p>
        <button data-action="home" class="btn btn-m btn-fill">홈으로</button>
      </main>`);
    return { cleanup: delegate(app, { home: () => navigate('/') }) };
  }

  const { trip, already_member, claimable_members } = preview;
  if (already_member) {
    navigate(`/trip/${trip.id}/places`, { replace: true });
    return;
  }

  const when = trip.start_date ? `${dotDate(trip.start_date)}${trip.end_date && trip.end_date !== trip.start_date ? ` ~ ${dotDate(trip.end_date)}` : ''}` : '';
  setHTML(app, html`
    <main class="p-4 space-y-3" style="padding-top:calc(var(--sp-20) + var(--sat))">
      ${openInAppHtml(`/join/${token}`)}
      <div class="py-4 text-center">
        <div class="text-title2 mb-2">${trip.cover_emoji || '✈️'}</div>
        <p class="text-label2 font-semibold text-brand-text">초대받은 여행</p>
        <h1 class="text-title3 font-bold text-text mt-1 break-keep">${trip.title}</h1>
        <p class="text-label1 text-text-2 mt-1 tabular-nums">${[trip.destination, when].filter(Boolean).join(' · ')}</p>
      </div>

      <div class="p-3 rounded-12 bg-caution-soft">
        <p class="text-label1 text-caution-text break-keep"><b>다른 기기에서 이미 이 여행에 참여 중인가요?</b> 새 이름으로 참여하면 같은 사람이 두 명으로 나뉘어요.</p>
        <div class="grid grid-cols-2 gap-2 mt-2">
          <button data-action="google" class="btn btn-fill">${ic('google', 18)}Google 로그인</button>
          <button data-action="device-code" class="btn btn-fill">${ic('lock', 18)}기기 추가 코드</button>
        </div>
      </div>

      ${claimable_members.length ? html`
        <div class="p-4 rounded-16 border border-line-3 bg-surface">
          <p class="text-body2 font-semibold text-text break-keep">이미 등록된 이름 중에 내가 있나요?</p>
          <p class="text-label2 text-text-2 mb-3 break-keep">선택하면 그 이름으로 기록된 지출 · 일정과 연결돼요.</p>
          <div class="flex flex-wrap gap-2">
            ${claimable_members.map((m) => html`
              <button data-action="claim" data-id="${m.id}" data-name="${m.display_name}" class="btn btn-m btn-fill">
                ${ic('person', 18)}${m.display_name}
              </button>`)}
          </div>
        </div>` : ''}

      <form id="join-form" class="p-4 rounded-16 border border-line-3 bg-surface space-y-3">
        <p class="text-body2 font-semibold text-text">${claimable_members.length ? '새 이름으로 참여' : '이 여행에서 사용할 이름'}</p>
        <input name="name" class="input" maxlength="20" placeholder="예: 준" required aria-label="이름">
        <button class="btn btn-l btn-brand" type="submit">참여하기</button>
      </form>
    </main>
  `);

  async function join(name, claimId = null) {
    try {
      const tripId = await rpc('join_trip', { p_token: token, p_display_name: name, p_claim_member: claimId });
      toast('여행에 참여했어요.');
      navigate(`/trip/${tripId}/places`, { replace: true });
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }

  const off = delegate(app, {
    claim: async (el) => {
      if (await ask({ title: `'${el.dataset.name}' 이름으로 참여할까요?`, ok: '참여하기', cancel: '닫기' })) join(el.dataset.name, el.dataset.id);
    },
    google: () => startGoogleLogin({ hasLocalTrips: false }),
    'device-code': () => openDeviceCodeEntry(),
  });
  $('#join-form', app).addEventListener('submit', (e) => {
    e.preventDefault();
    const { name } = formValues(e.target);
    if (name) join(name);
  });
  return { cleanup: off };
}
