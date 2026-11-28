-- Company details printed on payslips (single row, admin only).
create table if not exists public.payroll_company (
  id integer primary key default 1 check (id = 1),
  company_name text not null default 'Zordaq Motorsports JB',
  ssm_no text,
  address text,
  phone text,
  email text,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.profiles(id)
);

alter table public.payroll_company enable row level security;
revoke all on public.payroll_company from anon;

drop policy if exists "payroll company admin only" on public.payroll_company;
create policy "payroll company admin only" on public.payroll_company for all to authenticated
using (public.is_admin()) with check (public.is_admin());

insert into public.payroll_company (id) values (1) on conflict (id) do nothing;
