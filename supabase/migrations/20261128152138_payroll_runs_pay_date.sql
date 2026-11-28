-- Salary is paid on the 28th of the payroll month (editable per run when the 28th is a rest day or holiday).
alter table public.payroll_runs add column if not exists pay_date date;
update public.payroll_runs set pay_date = period + 27 where pay_date is null;
alter table public.payroll_runs alter column pay_date set not null;
alter table public.payroll_runs drop constraint if exists payroll_runs_pay_date_check;
alter table public.payroll_runs add constraint payroll_runs_pay_date_check check (pay_date >= period - 31 and pay_date <= period + 70);
