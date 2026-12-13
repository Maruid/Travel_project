import { html, delegate, formValues, $ } from '../lib/dom.js';
import { openSheet, toast, ask } from './ui.js';
import { getUser, isAnonymous, signInWithGoogle, linkGoogle, signOut, pendingChanges } from '../lib/auth.js';
import { rpc, errorText } from '../lib/supabase.js';
import { ic } from '../lib/icon-html.js';
import { navigate } from '../router.js';

// =====================================================================
// 계정 관련 공통 UI
//  - 로그인은 선택: 익명으로도 쓸 수 있고, 여러 기기를 쓰고 싶은 사람만 Google 로그인
//  - 로그인 안 하는 사람은 "기기 추가 코드"로 다른 기기를 같은 멤버로 연결
// =====================================================================

// user: getUser() 결과 (offline: 서버 확인을 못 한 마지막 사용자)
export function accountChip(user) {
  if (user?.offline) {
    const label = navigator.onLine ? '연결 확인 중' : '오프라인';
    return html`<button data-action="account-offline" class="btn btn-s btn-fill max-w-40 min-w-0 shrink!">
      <span class="truncate">${user.email && !isAnonymous(user) ? `${user.email} · ` : ''}${label}</span></button>`;
  }
  if (!user || isAnonymous(user)) {
    return html`<button data-action="account-login" class="btn btn-s btn-fill">${ic('google', 16)}로그인</button>`;
  }
  return html`<button data-action="account-menu" class="btn btn-s btn-fill max-w-40 min-w-0 shrink!">${ic('person', 16)}<span class="truncate">${user.email || 'Google 계정'}</span></button>`;
}

// 익명 상태에서 Google 로그인을 누른 경우
//  - 이 기기에서 쓰던 기록이 없으면: 바로 로그인
//  - 기록이 있으면: "이 기기 기록을 Google 에 연결" vs "이미 쓰던 Google 계정으로 로그인" 선택
export async function startGoogleLogin({ hasLocalTrips = false } = {}) {
  if (!navigator.onLine) { toast('인터넷에 연결된 뒤 로그인할 수 있어요.'); return; }
  const user = await getUser();
  if (user?.offline) { toast('로그인 상태를 확인하는 중이에요. 잠시 후 다시 눌러 주세요.'); return; }
  if (!user || !isAnonymous(user) || !hasLocalTrips) {
    return signInWithGoogle().catch((e) => toast(errorText(e), 'error'));
  }
  openSheet(html`
    <h3 class="text-headline font-semibold text-text">Google 로그인</h3>
    <p class="text-label1 text-text-2 mt-1 mb-2 break-keep">이 기기에서 이미 참여 중인 여행이 있어요. 어떤 경우인가요?</p>
    <div class="divide-y divide-line-3">
      <button data-action="link" class="w-full text-left py-3">
        <span class="block text-body1 font-medium text-text">처음으로 Google 계정을 쓰는 경우</span>
        <span class="block text-label2 text-text-2 break-keep">지금 이 기기의 참여 기록을 Google 계정에 그대로 연결해요. 이후 다른 기기에서 같은 계정으로 로그인하면 돼요.</span>
      </button>
      <button data-action="login" class="w-full text-left py-3">
        <span class="block text-body1 font-medium text-text">이미 다른 기기에서 Google 로 쓰고 있는 경우</span>
        <span class="block text-label2 text-text-2 break-keep">그 계정으로 로그인해요. 이 기기에서 임시로 참여한 이름은 그 계정과 합쳐지지 않아요.</span>
      </button>
    </div>`, (el) => delegate(el, {
    link: () => linkGoogle().catch((e) => toast(errorText(e), 'error')),
    login: () => signInWithGoogle().catch((e) => toast(errorText(e), 'error')),
  }));
}

export function openAccountMenu(user) {
  openSheet(html`
    <h3 class="text-headline font-semibold text-text">내 계정</h3>
    <p class="text-label2 text-text-2 break-all">${user?.email || ''}</p>
    <p class="text-label1 text-text-2 my-3 break-keep">다른 기기에서도 같은 Google 계정으로 로그인하면 같은 사람으로 인식돼요.</p>
    <button data-action="logout" class="btn btn-l btn-fill !text-negative-text">로그아웃</button>
  `, (el) => delegate(el, {
    logout: async () => {
      const pending = pendingChanges();
      const desc = pending
        ? `아직 서버로 보내지 못한 변경이 ${pending}건 있어요. 로그아웃하면 사라져요.`
        : '이 기기에 저장된 여행 데이터도 함께 지워져요.';
      if (!await ask({ title: '로그아웃할까요?', desc, ok: '로그아웃', danger: true })) return;
      await signOut();
      toast('로그아웃했어요.');
      navigate('/', { replace: true });
    },
  }));
}

// 다른 기기에서 받은 코드 입력 → 같은 멤버로 연결
export function openDeviceCodeEntry() {
  openSheet(html`
    <h3 class="text-headline font-semibold text-text">기기 추가 코드 입력</h3>
    <p class="text-label1 text-text-2 mt-1 mb-3 break-keep">
      이미 쓰고 있는 기기에서 <b class="text-text">설정 탭 → 기기 추가 코드</b>를 누르면 8자리 코드가 나와요. (10분간 유효)</p>
    <form id="device-code-form" class="space-y-3">
      <input name="code" class="input text-center !text-title3 tracking-widest uppercase" maxlength="12" aria-label="기기 추가 코드"
             autocomplete="off" autocapitalize="characters" placeholder="ABCD2345" required>
      <button class="btn btn-l btn-brand">연결하기</button>
    </form>`, (el) => {
    const form = $('#device-code-form', el);
    form.elements.code.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { code } = formValues(form);
      const btn = form.querySelector('button');
      btn.disabled = true;
      try {
        const tripId = await rpc('redeem_device_code', { p_code: code });
        toast('이 기기를 연결했어요.');
        navigate(`/trip/${tripId}/places`);   // 시트는 이동과 함께 닫힘 (closeSheet 를 먼저 부르면 뒤로가기가 이동을 되돌림)
      } catch (err) {
        toast(errorText(err), 'error');
        btn.disabled = false;
      }
    });
  });
}

// 기존 기기에서 코드 발급
export async function openDeviceCodeIssue(tripId) {
  let res;
  try { res = await rpc('create_device_code', { p_trip: tripId }); } catch (e) { toast(errorText(e), 'error'); return; }
  const pretty = `${res.code.slice(0, 4)} ${res.code.slice(4)}`;
  const expires = new Date(res.expires_at).getTime();
  let timer;
  openSheet(html`
    <h3 class="text-headline font-semibold text-text">기기 추가 코드</h3>
    <p class="text-label1 text-text-2 mt-1 mb-3 break-keep">새 기기에서 이 사이트를 열고 <b class="text-text">홈 → 기기 추가 코드</b>(또는 초대 링크 화면)에 아래 코드를 입력해 주세요.</p>
    <div class="rounded-16 bg-fill p-5 text-center">
      <div class="text-title2 font-bold tabular-nums tracking-widest text-brand-text select-all">${pretty}</div>
      <div id="code-timer" class="text-label2 text-text-2 mt-2 tabular-nums"></div>
    </div>
    <p class="text-label2 text-text-2 mt-2 break-keep">한 번만 쓸 수 있어요. 코드를 다른 사람에게 보내면 그 사람도 내 이름으로 연결되니 주의해 주세요.</p>
  `, (el) => {
    const tick = () => {
      const left = Math.max(0, Math.round((expires - Date.now()) / 1000));
      const t = $('#code-timer', el);
      if (t) t.textContent = left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} 남음` : '만료됨 · 다시 발급해 주세요';
      if (!left) clearInterval(timer);
    };
    tick();
    timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  });
}
