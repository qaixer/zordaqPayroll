-- Payroll phase 2: staff salary profiles (admin only).
-- Shares the workshop Supabase project. Every payroll table is readable and writable by active admins only.

create table if not exists public.payroll_employees (
  staff_id uuid primary key references public.profiles(id) on delete cascade,
  employee_no text,
  ic_no text,
  date_joined date,
  date_left date,
  employment_type text not null default 'full_time' check (employment_type in ('full_time', 'part_time')),
  is_manual_worker boolean not null default false,
  basic_salary numeric(12,2) not null default 0 check (basic_salary >= 0),
  fixed_allowance numeric(12,2) not null default 0 check (fixed_allowance >= 0),
  working_hours_per_day numeric(4,2) not null default 8 check (working_hours_per_day > 0 and working_hours_per_day <= 24),
  working_days_per_week numeric(3,1) not null default 6 check (working_days_per_week > 0 and working_days_per_week <= 7),
  epf_no text,
  socso_no text,
  tax_no text,
  epf_eligible boolean not null default true,
  socso_eligible boolean not null default true,
  eis_eligible boolean not null default true,
  marital_status text not null default 'bujang' check (marital_status in ('bujang', 'berkahwin')),
  spouse_has_income boolean not null default true,
  children_count integer not null default 0 check (children_count >= 0 and children_count <= 30),
  bank_name text,
  bank_account_no text,
  bank_account_name text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  check (date_left is null or date_joined is null or date_left >= date_joined)
);

alter table public.payroll_employees enable row level security;
revoke all on public.payroll_employees from anon;

drop policy if exists "payroll employees admin only" on public.payroll_employees;
create policy "payroll employees admin only" on public.payroll_employees for all to authenticated
using (public.is_admin()) with check (public.is_admin());

-- Audit trail: every change to a salary profile is recorded with who and when.
create table if not exists public.payroll_employee_audit (
  id bigint generated always as identity primary key,
  staff_id uuid not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data jsonb,
  new_data jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);

alter table public.payroll_employee_audit enable row level security;
revoke all on public.payroll_employee_audit from anon;

drop policy if exists "payroll audit admin read" on public.payroll_employee_audit;
create policy "payroll audit admin read" on public.payroll_employee_audit for select to authenticated
using (public.is_admin());

create or replace function public.payroll_employees_touch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    new.updated_at := now();
    new.updated_by := auth.uid();
  end if;
  insert into public.payroll_employee_audit (staff_id, action, old_data, new_data, changed_by)
  values (
    coalesce(new.staff_id, old.staff_id),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    auth.uid()
  );
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function public.payroll_employees_touch() from public, anon, authenticated;

drop trigger if exists payroll_employees_touch on public.payroll_employees;
create trigger payroll_employees_touch
before insert or update or delete on public.payroll_employees
for each row execute function public.payroll_employees_touch();
