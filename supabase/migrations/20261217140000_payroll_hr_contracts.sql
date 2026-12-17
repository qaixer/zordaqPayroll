-- HR phase 1: employment contracts (permanent / fixed-term / intern), probation and LHDN
-- CP22 / CP22A filing records. Admin only (public.is_admin()), anon revoked.
-- New tables and functions only. No existing table, function, trigger or policy is changed.
-- payroll_employees.date_joined / date_left are NOT written here (the workshop reads them for
-- leave limits). Renewing a contract never touches date_joined.

-- 1. Contracts ---------------------------------------------------------------------------------
create table if not exists public.payroll_hr_contracts (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id) on delete restrict,
  contract_type text not null check (contract_type in ('permanent', 'fixed_term', 'intern')),
  start_date date not null,
  end_date date,                                   -- null = no end date (permanent)
  fixed_term_reason text,                          -- why the job is fixed-term (required for fixed_term)
  probation_end date,                              -- permanent only, optional
  probation_confirmed_on date,                     -- date the confirmation letter took effect
  notice_days integer check (notice_days is null or (notice_days >= 0 and notice_days <= 365)),
  monthly_pay numeric(12,2) check (monthly_pay is null or monthly_pay >= 0), -- basic (or intern allowance) on the contract, record only
  previous_contract_id uuid references public.payroll_hr_contracts(id) on delete restrict, -- renewal chain
  status text not null default 'active' check (status in ('active', 'renewed', 'ended', 'terminated')),
  renewal_decision text check (renewal_decision in ('renew', 'not_renew', 'convert_permanent')),
  decision_reason text check (decision_reason is null or char_length(decision_reason) between 1 and 1000),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  ended_on date,                                   -- actual last day for 'ended' / 'terminated'
  notes text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  check (end_date is null or end_date >= start_date),
  check (contract_type = 'permanent' or end_date is not null),
  check (contract_type <> 'fixed_term' or char_length(trim(coalesce(fixed_term_reason, ''))) > 0),
  check (probation_end is null or (contract_type = 'permanent' and probation_end >= start_date)),
  check (probation_confirmed_on is null or probation_end is not null),
  check ((renewal_decision is null) = (decided_at is null)),
  check (renewal_decision is null or decision_reason is not null),
  check (status not in ('ended', 'terminated') or ended_on is not null),
  check (ended_on is null or ended_on >= start_date)
);

create index if not exists payroll_hr_contracts_staff_idx on public.payroll_hr_contracts (staff_id, start_date desc);
create unique index if not exists payroll_hr_contracts_one_renewal on public.payroll_hr_contracts (previous_contract_id) where previous_contract_id is not null;

alter table public.payroll_hr_contracts enable row level security;
revoke all on public.payroll_hr_contracts from anon;

drop policy if exists "payroll hr contracts admin only" on public.payroll_hr_contracts;
create policy "payroll hr contracts admin only" on public.payroll_hr_contracts for all to authenticated
using (public.is_admin()) with check (public.is_admin());

-- 2. LHDN filings (CP22 new employee, CP22A employee leaving) -------------------------------------
create table if not exists public.payroll_hr_filings (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id) on delete restrict,
  form text not null check (form in ('CP22', 'CP22A')),
  filed_on date not null,
  reference text check (reference is null or char_length(reference) <= 200), -- e.g. MyTax acknowledgement no.
  notes text check (notes is null or char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles(id)
);

create index if not exists payroll_hr_filings_staff_idx on public.payroll_hr_filings (staff_id, form, filed_on desc);

alter table public.payroll_hr_filings enable row level security;
revoke all on public.payroll_hr_filings from anon;

drop policy if exists "payroll hr filings admin only" on public.payroll_hr_filings;
create policy "payroll hr filings admin only" on public.payroll_hr_filings for all to authenticated
using (public.is_admin()) with check (public.is_admin());

-- 3. Audit (written by triggers only; admin reads) ------------------------------------------------
create table if not exists public.payroll_hr_audit (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id uuid not null,
  staff_id uuid,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data jsonb,
  new_data jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);

create index if not exists payroll_hr_audit_row_idx on public.payroll_hr_audit (table_name, row_id, changed_at desc);

alter table public.payroll_hr_audit enable row level security;
revoke all on public.payroll_hr_audit from anon;

drop policy if exists "payroll hr audit admin read" on public.payroll_hr_audit;
create policy "payroll hr audit admin read" on public.payroll_hr_audit for select to authenticated
using (public.is_admin());

create or replace function public.payroll_hr_audit_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.payroll_hr_audit (table_name, row_id, staff_id, action, old_data, new_data, changed_by)
  values (
    tg_table_name,
    coalesce(new.id, old.id),
    coalesce(new.staff_id, old.staff_id),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    auth.uid()
  );
  return null;
end;
$$;

revoke all on function public.payroll_hr_audit_row() from public, anon, authenticated;

drop trigger if exists payroll_hr_contracts_audit on public.payroll_hr_contracts;
create trigger payroll_hr_contracts_audit
after insert or update or delete on public.payroll_hr_contracts
for each row execute function public.payroll_hr_audit_row();

drop trigger if exists payroll_hr_filings_audit on public.payroll_hr_filings;
create trigger payroll_hr_filings_audit
after insert or update or delete on public.payroll_hr_filings
for each row execute function public.payroll_hr_audit_row();

-- 4. Contract guard: stamps, fixed columns, no overlapping contracts -------------------------------
create or replace function public.payroll_hr_contracts_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();

  if tg_op = 'UPDATE' then
    if new.staff_id is distinct from old.staff_id or new.previous_contract_id is distinct from old.previous_contract_id then
      raise exception 'HR_CONTRACT_LOCKED: staff and renewal chain cannot be changed';
    end if;
    -- Once recorded, the decision, its reason and who/when are fixed (clearing it is refused too).
    if old.renewal_decision is not null then
      if new.renewal_decision is distinct from old.renewal_decision or new.decision_reason is distinct from old.decision_reason then
        raise exception 'HR_DECISION_LOCKED: the renewal decision is already recorded';
      end if;
      new.decided_by := old.decided_by;
      new.decided_at := old.decided_at;
    end if;
  end if;

  if new.renewal_decision is not null and (tg_op = 'INSERT' or old.renewal_decision is null) then
    new.decided_by := auth.uid();
    new.decided_at := now();
  end if;

  if new.previous_contract_id is not null and not exists (
    select 1 from public.payroll_hr_contracts p where p.id = new.previous_contract_id and p.staff_id = new.staff_id
  ) then
    raise exception 'HR_CHAIN_STAFF: the previous contract belongs to another staff member';
  end if;

  -- Two contracts of the same staff member may not cover the same day.
  -- A finished contract counts up to ended_on; an open permanent contract runs with no end.
  if exists (
    select 1 from public.payroll_hr_contracts c
    where c.staff_id = new.staff_id and c.id <> new.id
      and daterange(c.start_date, coalesce(case when c.status in ('ended', 'terminated') then c.ended_on end, c.end_date), '[]')
       && daterange(new.start_date, coalesce(case when new.status in ('ended', 'terminated') then new.ended_on end, new.end_date), '[]')
  ) then
    raise exception 'HR_CONTRACT_OVERLAP: this staff member already has a contract covering these dates';
  end if;

  return new;
end;
$$;

revoke all on function public.payroll_hr_contracts_guard() from public, anon, authenticated;

drop trigger if exists payroll_hr_contracts_guard on public.payroll_hr_contracts;
create trigger payroll_hr_contracts_guard
before insert or update on public.payroll_hr_contracts
for each row execute function public.payroll_hr_contracts_guard();

-- 5. Renew in one step: new contract starts the day after the old one ends (no gap), old one
--    becomes 'renewed'. Security invoker: RLS (is_admin) still applies.
create or replace function public.payroll_hr_renew_contract(
  p_contract_id uuid,
  p_contract_type text,
  p_end_date date,
  p_fixed_term_reason text,
  p_monthly_pay numeric,
  p_notice_days integer,
  p_probation_end date,
  p_decision_reason text
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  old_row public.payroll_hr_contracts;
  new_id uuid;
begin
  if not public.is_admin() then
    raise exception 'HR_ADMIN_ONLY';
  end if;

  select * into old_row from public.payroll_hr_contracts where id = p_contract_id for update;
  if not found then raise exception 'HR_CONTRACT_NOT_FOUND'; end if;
  if old_row.status <> 'active' then raise exception 'HR_CONTRACT_NOT_ACTIVE'; end if;
  if old_row.end_date is null then raise exception 'HR_CONTRACT_NO_END: an open-ended contract cannot be renewed'; end if;

  update public.payroll_hr_contracts
     set renewal_decision = case when p_contract_type = 'permanent' and old_row.contract_type <> 'permanent'
                                 then 'convert_permanent' else 'renew' end,
         decision_reason = p_decision_reason,
         status = 'renewed'
   where id = p_contract_id;

  insert into public.payroll_hr_contracts (
    staff_id, contract_type, start_date, end_date, fixed_term_reason, probation_end,
    notice_days, monthly_pay, previous_contract_id, status
  ) values (
    old_row.staff_id, p_contract_type, old_row.end_date + 1, p_end_date, p_fixed_term_reason, p_probation_end,
    p_notice_days, p_monthly_pay, old_row.id, 'active'
  ) returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.payroll_hr_renew_contract(uuid, text, date, text, numeric, integer, date, text) from public, anon;
grant execute on function public.payroll_hr_renew_contract(uuid, text, date, text, numeric, integer, date, text) to authenticated;
