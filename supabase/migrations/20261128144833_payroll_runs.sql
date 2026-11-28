-- Payroll phase 3: public holidays, monthly payroll runs and per-staff payroll items (admin only).

create table if not exists public.payroll_public_holidays (
  id uuid primary key default gen_random_uuid(),
  holiday_date date not null unique,
  name text not null,
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles(id)
);

create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  period date not null unique check (extract(day from period) = 1),
  status text not null default 'draft' check (status in ('draft', 'finalised')),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles(id),
  updated_at timestamptz not null default now(),
  finalised_at timestamptz,
  finalised_by uuid references public.profiles(id)
);

create table if not exists public.payroll_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.payroll_runs(id) on delete cascade,
  staff_id uuid not null references public.profiles(id),
  inputs jsonb not null,
  attendance_summary jsonb,
  result jsonb not null,
  gross_pay numeric(12,2) not null default 0,
  total_deductions numeric(12,2) not null default 0,
  net_pay numeric(12,2) not null default 0,
  employer_epf numeric(12,2) not null default 0,
  employer_socso numeric(12,2) not null default 0,
  employer_eis numeric(12,2) not null default 0,
  blocked boolean not null default false,
  warnings text[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.profiles(id),
  unique (run_id, staff_id)
);

create index if not exists payroll_items_run_idx on public.payroll_items (run_id);

alter table public.payroll_public_holidays enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_items enable row level security;
revoke all on public.payroll_public_holidays, public.payroll_runs, public.payroll_items from anon;

drop policy if exists "payroll holidays admin only" on public.payroll_public_holidays;
create policy "payroll holidays admin only" on public.payroll_public_holidays for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "payroll runs admin only" on public.payroll_runs;
create policy "payroll runs admin only" on public.payroll_runs for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "payroll items admin only" on public.payroll_items;
create policy "payroll items admin only" on public.payroll_items for all to authenticated
using (public.is_admin()) with check (public.is_admin());

-- A finalised run is locked: its items cannot change and the run cannot be edited or deleted.
create or replace function public.payroll_lock_finalised_run()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  run_status text;
begin
  if tg_table_name = 'payroll_runs' then
    if old.status = 'finalised' then
      raise exception 'Payroll run % is finalised and locked.', to_char(old.period, 'YYYY-MM');
    end if;
    if tg_op = 'UPDATE' then
      new.updated_at := now();
      if new.status = 'finalised' then
        new.finalised_at := now();
        new.finalised_by := auth.uid();
      end if;
      return new;
    end if;
    return old;
  end if;

  select status into run_status from public.payroll_runs where id = coalesce(new.run_id, old.run_id);
  if run_status = 'finalised' then
    raise exception 'Payroll run is finalised and locked.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

revoke all on function public.payroll_lock_finalised_run() from public, anon, authenticated;

drop trigger if exists payroll_runs_lock on public.payroll_runs;
create trigger payroll_runs_lock
before update or delete on public.payroll_runs
for each row execute function public.payroll_lock_finalised_run();

drop trigger if exists payroll_items_lock on public.payroll_items;
create trigger payroll_items_lock
before insert or update or delete on public.payroll_items
for each row execute function public.payroll_lock_finalised_run();
