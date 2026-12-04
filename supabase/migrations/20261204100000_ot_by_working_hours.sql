-- OT by working hours.
-- Company working hours: start, end and a 60-minute break (not at a fixed time; deducted from the day's hours).
alter table public.payroll_company add column if not exists work_start time not null default '09:00';
alter table public.payroll_company add column if not exists work_end time not null default '18:00';
alter table public.payroll_company add column if not exists break_minutes integer not null default 60;
alter table public.payroll_company drop constraint if exists payroll_company_work_hours_check;
alter table public.payroll_company add constraint payroll_company_work_hours_check
  check (work_end > work_start and break_minutes >= 0 and break_minutes < 240);

-- OT eligibility is set by the admin per staff member. New staff start without OT.
alter table public.payroll_employees add column if not exists layak_ot boolean not null default false;

-- 6-day week, 45 hours a week: 7.5 normal hours a day.
alter table public.payroll_employees alter column working_hours_per_day set default 7.5;
update public.payroll_employees set working_hours_per_day = 7.5 where working_hours_per_day <> 7.5;
alter table public.payroll_employees drop constraint if exists payroll_employees_weekly_hours_check;
alter table public.payroll_employees add constraint payroll_employees_weekly_hours_check
  check (working_hours_per_day * working_days_per_week <= 45);
