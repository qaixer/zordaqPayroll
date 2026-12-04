-- Lunch meal benefit (information only on payslips).
-- The admin enters the month's total staff meal cost on the run; it is shared by days worked.
-- The value is NOT part of gross pay, net pay, EPF, SOCSO, EIS, PCB, OT rates or the RM4,000 check.
alter table public.payroll_runs add column if not exists meal_cost numeric(12,2) check (meal_cost is null or meal_cost >= 0);
alter table public.payroll_items add column if not exists meal_benefit numeric(12,2) not null default 0 check (meal_benefit >= 0);
