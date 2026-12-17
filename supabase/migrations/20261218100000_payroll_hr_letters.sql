-- Applied on live 17 Dis 2026 via MCP apply_migration (Paan approved): live version 20261217170705, not this file name. Do not db push.
-- HR phase 3: HR letters generated from the templates in
-- .claude/skills/hr-malaysia-zordaq/references/templat-surat.md (show cause, warning, domestic inquiry notice,
-- decision after inquiry, termination), BM or EN, printed and signed by hand. The signed copy is uploaded as a case
-- document (payroll_hr_documents, phase 2). Admin only (public.is_admin()), anon revoked.
--
-- New table and function only, plus two nullable columns on payroll_company (default signatory for letters).
-- payroll_company is also read by the workshop (work_end only): new nullable columns do not change that.
-- No other existing table, function, trigger or policy is changed.
--
-- Rules decided by Paan (17 Dis 2026):
--   * Each printed letter is kept: reference number (HR/<year>/<nnn>, assigned here), date, language, the full text
--     as printed, and the signatory named on it. Append-only: a wrong letter is voided with a reason, never edited
--     or deleted.
--   * A letter must come from the case record: show cause / warning / inquiry notice from their timeline entry;
--     decision only for a closed case with an inquiry finding; termination only for a case closed with a
--     termination outcome (dismissal, termination with notice after PIP, s15(2)). The case guard already checked the
--     due-process steps when the case was closed.
--   * The company signatory is a default only; nothing is printed for a blank one (signed by hand).

-- 1. Default signatory on the company row ------------------------------------------------------------------------
alter table public.payroll_company
  add column if not exists signatory_name text check (signatory_name is null or char_length(signatory_name) <= 120),
  add column if not exists signatory_title text check (signatory_title is null or char_length(signatory_title) <= 120);

-- 2. Letters ----------------------------------------------------------------------------------------------------
create table if not exists public.payroll_hr_letters (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id) on delete restrict,     -- copied from the case by the guard
  case_id uuid not null references public.payroll_hr_cases(id) on delete restrict,
  event_id uuid references public.payroll_hr_case_events(id) on delete restrict, -- the step the letter comes from
  letter_type text not null check (letter_type in ('show_cause', 'warning', 'di_notice', 'decision', 'termination')),
  language text not null check (language in ('ms', 'en')),
  ref_no text not null unique,                                                    -- assigned by the guard
  letter_date date not null,
  subject text not null check (char_length(trim(subject)) between 1 and 200),
  body text not null check (char_length(body) between 1 and 20000),              -- full text as printed
  fields jsonb not null default '{}'::jsonb,                                      -- form values used (job title, hearing place, ...)
  signatory_name text check (signatory_name is null or char_length(signatory_name) <= 120),
  signatory_title text check (signatory_title is null or char_length(signatory_title) <= 120),
  voided_at timestamptz,
  voided_by uuid references public.profiles(id),
  void_reason text check (void_reason is null or char_length(trim(void_reason)) between 1 and 1000),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles(id),
  check ((voided_at is null) = (void_reason is null)),
  check (letter_type not in ('show_cause', 'di_notice') or event_id is not null)
);

create index if not exists payroll_hr_letters_case_idx on public.payroll_hr_letters (case_id, created_at);
create index if not exists payroll_hr_letters_staff_idx on public.payroll_hr_letters (staff_id, letter_date desc);

alter table public.payroll_hr_letters enable row level security;
revoke all on public.payroll_hr_letters from anon;

-- No delete policy: letters are voided, not deleted.
drop policy if exists "payroll hr letters admin read" on public.payroll_hr_letters;
create policy "payroll hr letters admin read" on public.payroll_hr_letters for select to authenticated
using (public.is_admin());
drop policy if exists "payroll hr letters admin insert" on public.payroll_hr_letters;
create policy "payroll hr letters admin insert" on public.payroll_hr_letters for insert to authenticated
with check (public.is_admin());
drop policy if exists "payroll hr letters admin void" on public.payroll_hr_letters;
create policy "payroll hr letters admin void" on public.payroll_hr_letters for update to authenticated
using (public.is_admin()) with check (public.is_admin());

-- 3. Guard: record-backed letters, reference number, append-only -------------------------------------------------
create or replace function public.payroll_hr_letters_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  parent public.payroll_hr_cases;
  step public.payroll_hr_case_events;
  yr text;
  seq integer;
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null then
      raise exception 'HR_LETTER_APPEND_ONLY: void the letter instead of deleting it';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if old.voided_at is not null or new.voided_at is null
       or (to_jsonb(new) - array['voided_at', 'voided_by', 'void_reason']) is distinct from (to_jsonb(old) - array['voided_at', 'voided_by', 'void_reason']) then
      raise exception 'HR_LETTER_APPEND_ONLY: a letter can only be voided once, not edited';
    end if;
    new.voided_at := now();
    new.voided_by := auth.uid();
    return new;
  end if;

  -- INSERT
  select * into parent from public.payroll_hr_cases where id = new.case_id;
  if not found then raise exception 'HR_CASE_NOT_FOUND'; end if;
  new.staff_id := parent.staff_id;
  new.created_at := now();
  new.created_by := auth.uid();
  new.voided_at := null;
  new.voided_by := null;
  new.void_reason := null;

  if new.event_id is not null then
    select * into step from public.payroll_hr_case_events where id = new.event_id;
    if not found or step.case_id <> new.case_id or step.voided_at is not null then
      raise exception 'HR_LETTER_RECORD: the step this letter comes from is not a live entry of this case';
    end if;
  end if;

  if new.letter_type = 'show_cause' and step.event_type is distinct from 'show_cause_issued' then
    raise exception 'HR_LETTER_RECORD: a show cause letter comes from a "show cause issued" entry';
  elsif new.letter_type = 'di_notice' and step.event_type is distinct from 'di_notice' then
    raise exception 'HR_LETTER_RECORD: an inquiry notice comes from a "domestic inquiry notice" entry';
  elsif new.letter_type = 'warning' then
    if new.event_id is not null then
      if step.event_type <> 'warning_letter' then
        raise exception 'HR_LETTER_RECORD: a warning letter comes from a "warning letter" entry';
      end if;
    elsif not (parent.status = 'closed' and parent.outcome in ('warning_1', 'warning_2', 'final_warning')) then
      raise exception 'HR_LETTER_RECORD: a warning letter needs a "warning letter" entry or a case closed with a warning';
    end if;
  elsif new.letter_type = 'decision' then
    if not (parent.status = 'closed' and parent.outcome in ('demotion', 'suspension_unpaid', 'warning_1', 'warning_2', 'final_warning', 'dropped', 'no_action')) then
      raise exception 'HR_LETTER_RECORD: a decision letter needs a closed case with a decision other than termination';
    end if;
    if not exists (select 1 from public.payroll_hr_case_events e where e.case_id = new.case_id and e.voided_at is null and e.event_type = 'di_finding') then
      raise exception 'HR_LETTER_RECORD: a decision letter needs a domestic inquiry finding';
    end if;
  elsif new.letter_type = 'termination' then
    if not (parent.status = 'closed' and parent.outcome in ('dismissal', 'terminated_with_notice', 'terminated_s15_2')) then
      raise exception 'HR_LETTER_RECORD: a termination letter needs a case closed as dismissal, termination with notice or s15(2)';
    end if;
  end if;

  -- Reference HR/<year of letter>/<nnn>, numbered per year (voided letters keep their number).
  perform pg_advisory_xact_lock(hashtext('payroll_hr_letters_ref'));
  yr := to_char(new.letter_date, 'YYYY');
  select coalesce(max(split_part(ref_no, '/', 3)::integer), 0) + 1 into seq
    from public.payroll_hr_letters where ref_no like 'HR/' || yr || '/%';
  new.ref_no := 'HR/' || yr || '/' || lpad(seq::text, 3, '0');
  new.body := replace(new.body, '{{REF}}', new.ref_no);

  return new;
end;
$$;

revoke all on function public.payroll_hr_letters_guard() from public, anon, authenticated;

drop trigger if exists payroll_hr_letters_guard on public.payroll_hr_letters;
create trigger payroll_hr_letters_guard
before insert or update or delete on public.payroll_hr_letters
for each row execute function public.payroll_hr_letters_guard();

-- 4. Audit: reuse payroll_hr_audit_row() from phase 1 -------------------------------------------------------------
drop trigger if exists payroll_hr_letters_audit on public.payroll_hr_letters;
create trigger payroll_hr_letters_audit
after insert or update or delete on public.payroll_hr_letters
for each row execute function public.payroll_hr_audit_row();
