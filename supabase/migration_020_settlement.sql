-- =====================================================================
-- migration_020: 가계부 정산 개선 · 지출 위치 · 동행자 이름
--  - expenses.parts: 나눠 적기 {"shared": 함께 쓴 금액, "own": {member_id: 개인 금액}}
--  - expenses.settled_at: 정산 끝남 표시 (개인 돈 지출 · 사전 결제)
--  - expenses.move_id: 인출 수수료 ↔ 인출 기록 연결
--  - expenses.lat · lng · loc_name: 지출 위치
--  - budget_topups.kind = 'settle' + from_member · to_member: 주고받은 돈(송금 기록)
--  - trip_wallets.cover_wallet: 이 지갑이 모자라면 메우는 지갑 (원화 정산 환율)
--  - trip_budgets.rate_mode: 정산 환율 (charged 환전한 환율 | fixed 설정 환율)
--  - rename_placeholder_member: 연결 안 된 동행자 이름 고치기
-- 앞선 migration (018) 을 먼저 실행하세요. 다시 실행해도 안전합니다.
-- =====================================================================
begin;

alter table public.trip_budgets add column if not exists rate_mode text not null default 'charged';
do $$ begin
  alter table public.trip_budgets add constraint trip_budgets_rate_mode check (rate_mode in ('charged', 'fixed'));
exception when duplicate_object then null; end $$;

alter table public.trip_wallets
  add column if not exists cover_wallet uuid references public.trip_wallets(id) on delete set null;

alter table public.budget_topups
  add column if not exists from_member uuid references public.trip_members(id) on delete set null,
  add column if not exists to_member uuid references public.trip_members(id) on delete set null;
alter table public.budget_topups drop constraint if exists budget_topups_kind;
alter table public.budget_topups
  add constraint budget_topups_kind check (kind in ('budget', 'charge', 'withdraw', 'settle'));

alter table public.expenses
  add column if not exists parts jsonb,
  add column if not exists settled_at timestamptz,
  add column if not exists move_id uuid references public.budget_topups(id) on delete set null,
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists loc_name text;
do $$ begin
  alter table public.expenses add constraint expenses_parts check (
    parts is null or (jsonb_typeof(parts) = 'object' and pg_column_size(parts) < 4000));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.expenses add constraint expenses_latlng check (
    (lat is null and lng is null) or (lat between -90 and 90 and lng between -180 and 180));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.expenses add constraint expenses_loc_name check (loc_name is null or char_length(loc_name) <= 100);
exception when duplicate_object then null; end $$;

create or replace function public.rename_placeholder_member(p_member uuid, p_display_name text)
returns void language plpgsql security definer set search_path = public as $$
declare v_trip uuid;
begin
  select trip_id into v_trip from trip_members where id = p_member and user_id is null and removed_at is null;
  if v_trip is null or not public.is_trip_member(v_trip) then raise exception 'FORBIDDEN'; end if;
  update trip_members set display_name = trim(p_display_name) where id = p_member;
end $$;
revoke all on function public.rename_placeholder_member(uuid, text) from public, anon;
grant execute on function public.rename_placeholder_member(uuid, text) to authenticated;

commit;
