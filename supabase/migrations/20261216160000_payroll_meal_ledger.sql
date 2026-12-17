-- Meal money ledger (GXBank account dedicated to staff lunch money). Admin only.
-- Rows come from GXBank alert emails (edge function payroll-gxbank-ingest, service role)
-- or are typed in by the admin. Information only: the monthly "out" total is offered as the
-- suggested payroll_runs.meal_cost; it never feeds gross pay, EPF, SOCSO, EIS or PCB.
-- New table only. No existing table, function, trigger or policy is changed.

create table if not exists public.payroll_meal_ledger (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'manual' check (source in ('gmail', 'manual')),
  source_ref text unique,                        -- Gmail message id; stops the same email being saved twice
  txn_date date not null,                        -- Malaysia date of the transaction
  email_at timestamptz,                          -- time the alert email arrived
  direction text not null check (direction in ('in', 'out')),
  txn_type text not null check (txn_type in ('received', 'transfer', 'payment', 'other')),
  amount numeric(12,2) not null check (amount > 0),
  counterparty text,
  excluded boolean not null default false,       -- admin can leave a row out of the month total
  note text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles(id),
  check (source <> 'gmail' or source_ref is not null)
);

create index if not exists payroll_meal_ledger_txn_date_idx on public.payroll_meal_ledger (txn_date);

alter table public.payroll_meal_ledger enable row level security;
revoke all on public.payroll_meal_ledger from anon;

drop policy if exists "payroll meal ledger admin only" on public.payroll_meal_ledger;
create policy "payroll meal ledger admin only" on public.payroll_meal_ledger for all to authenticated
using (public.is_admin()) with check (public.is_admin());
