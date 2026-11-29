-- =====================================================================
-- migration_021: 택스리펀 · 모은 여행비
--  - expenses.refund_rate: 환급 대상이면 세율(%). null 이면 대상 아님
--  - expenses.refund_base: 대상 금액(세금 포함, 지출 통화). null 이면 결제액 전부
--  - expenses.refund_got · refund_currency · refund_to · refund_date: 실제로 받은 금액 · 통화 · 받은 사람 · 날짜
--  - expenses.from_fund · budget_topups.from_fund: "모은 여행비"로 낸 지출 · 환전 (낸 사람 · 지갑 없음)
--  - trip_budgets.fund_total · fund_shares: 처음 모은 돈(내 통화, 선택) · 사람별 금액(다르게 냈을 때만)
--  - trip_budgets.fund_left · fund_holder: 아직 안 쓴 여행비(내 통화, 선택) · 갖고 있는 사람
-- 앞선 migration (020) 을 먼저 실행하세요. 다시 실행해도 안전합니다.
-- =====================================================================
begin;

alter table public.expenses
  add column if not exists refund_rate numeric(5,2),
  add column if not exists refund_base numeric(14,2),
  add column if not exists refund_got numeric(14,2),
  add column if not exists refund_currency text,
  add column if not exists refund_to uuid references public.trip_members(id) on delete set null,
  add column if not exists refund_date date,
  add column if not exists from_fund boolean;
do $$ begin
  alter table public.expenses add constraint expenses_refund check (
    (refund_rate is null or (refund_rate > 0 and refund_rate <= 50))
    and (refund_base is null or refund_base > 0)
    and (refund_got is null or refund_got > 0)
    and (refund_currency is null or refund_currency ~ '^[A-Z]{3}$'));
exception when duplicate_object then null; end $$;

alter table public.budget_topups add column if not exists from_fund boolean;

alter table public.trip_budgets
  add column if not exists fund_total numeric(14,2),
  add column if not exists fund_shares jsonb,
  add column if not exists fund_left numeric(14,2),
  add column if not exists fund_holder uuid references public.trip_members(id) on delete set null;
do $$ begin
  alter table public.trip_budgets add constraint trip_budgets_fund check (
    (fund_total is null or fund_total >= 0)
    and (fund_left is null or fund_left >= 0)
    and (fund_shares is null or (jsonb_typeof(fund_shares) = 'object' and pg_column_size(fund_shares) < 4000)));
exception when duplicate_object then null; end $$;

commit;
