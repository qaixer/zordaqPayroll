-- Applied on live 17 Dis 2026 via MCP apply_migration (Paan approved): live version 20261217174122, not this file name. Do not db push.
-- HR phase 3 (part 2): contract letters in payroll_hr_letters, from the templates in
-- .claude/skills/hr-malaysia-zordaq/references/templat-surat.md: offer letter (section 2, with section 6 for fixed-term),
-- contract renewal (7), contract ending / not renewed (8), confirmation after probation (9), industrial training
-- agreement for interns (10). Printed, signed by hand, signed copy uploaded under the staff member's documents.
--
-- Changes payroll_hr_letters (created by 20261218100000_payroll_hr_letters.sql, live 17 Dis 2026) only:
--   * case_id becomes nullable; new column contract_id (payroll_hr_contracts). Each letter has exactly one source.
--   * letter_type gets the five contract letter types; case types need case_id, contract types need contract_id.
--   * payroll_hr_letters_guard is replaced: same case rules as before, plus record rules for contract letters.
-- Not used by the workshop. No other table, function, trigger or policy is changed. Existing rows are all case letters,
-- so every new check holds for them.
--
-- Rules (Paan 17 Dis 2026: contract letters come from the contract record, like case letters come from the case):
--   * offer: permanent or fixed-term contract that starts a chain, or that follows an intern placement or a conversion
--     to permanent (renewal_decision convert_permanent on the previous contract).
--   * renewal: fixed-term contract renewed from a fixed-term contract.
--   * contract_end: fixed-term contract with the decision "not renewing" and an end date.
--   * confirmation: permanent contract with probation_confirmed_on recorded.
--   * intern_agreement: intern contract.
--   A contract with a saved letter cannot be deleted (foreign key, restrict): the letter is the record that it existed.

-- 1. Columns and checks ------------------------------------------------------------------------------------------
alter table public.payroll_hr_letters alter column case_id drop not null;
alter table public.payroll_hr_letters
  add column if not exists contract_id uuid references public.payroll_hr_contracts(id) on delete restrict;

alter table public.payroll_hr_letters drop constraint if exists payroll_hr_letters_letter_type_check;
alter table public.payroll_hr_letters add constraint payroll_hr_letters_letter_type_check check (letter_type in (
  'show_cause', 'warning', 'di_notice', 'decision', 'termination',
  'offer', 'renewal', 'contract_end', 'confirmation', 'intern_agreement'));

alter table public.payroll_hr_letters drop constraint if exists payroll_hr_letters_source_check;
alter table public.payroll_hr_letters add constraint payroll_hr_letters_source_check check (
  num_nonnulls(case_id, contract_id) = 1
  and (letter_type in ('show_cause', 'warning', 'di_notice', 'decision', 'termination')) = (case_id is not null)
  and (contract_id is null or event_id is null));

create index if not exists payroll_hr_letters_contract_idx on public.payroll_hr_letters (contract_id, created_at) where contract_id is not null;

-- 2. Guard: case rules unchanged, contract rules added -------------------------------------------------------------
create or replace function public.payroll_hr_letters_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  parent public.payroll_hr_cases;
  step public.payroll_hr_case_events;
  con public.payroll_hr_contracts;
  prev public.payroll_hr_contracts;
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
  new.created_at := now();
  new.created_by := auth.uid();
  new.voided_at := null;
  new.voided_by := null;
  new.void_reason := null;

  if new.contract_id is not null then
    -- Contract letters ------------------------------------------------------------------------------------------
    if new.case_id is not null or new.event_id is not null then
      raise exception 'HR_LETTER_RECORD: a contract letter comes from the contract only';
    end if;
    select * into con from public.payroll_hr_contracts where id = new.contract_id;
    if not found then raise exception 'HR_CONTRACT_NOT_FOUND'; end if;
    new.staff_id := con.staff_id;
    if con.previous_contract_id is not null then
      select * into prev from public.payroll_hr_contracts where id = con.previous_contract_id;
    end if;

    if new.letter_type = 'offer' then
      if con.contract_type not in ('permanent', 'fixed_term') then
        raise exception 'HR_LETTER_RECORD: an offer letter is for a permanent or fixed-term contract (interns get the training agreement)';
      end if;
      if con.previous_contract_id is not null and not (prev.contract_type = 'intern' or prev.renewal_decision = 'convert_permanent') then
        raise exception 'HR_LETTER_RECORD: this contract is a renewal; use the renewal letter';
      end if;
    elsif new.letter_type = 'renewal' then
      if not (con.contract_type = 'fixed_term' and con.previous_contract_id is not null and prev.contract_type = 'fixed_term') then
        raise exception 'HR_LETTER_RECORD: a renewal letter is for a fixed-term contract renewed from a fixed-term contract';
      end if;
    elsif new.letter_type = 'contract_end' then
      if not (con.contract_type = 'fixed_term' and con.renewal_decision = 'not_renew' and con.end_date is not null) then
        raise exception 'HR_LETTER_RECORD: a contract-ending letter needs a fixed-term contract with the decision "not renewing"';
      end if;
    elsif new.letter_type = 'confirmation' then
      if not (con.contract_type = 'permanent' and con.probation_confirmed_on is not null) then
        raise exception 'HR_LETTER_RECORD: a confirmation letter needs the probation confirmation recorded on the contract';
      end if;
    elsif new.letter_type = 'intern_agreement' then
      if con.contract_type <> 'intern' then
        raise exception 'HR_LETTER_RECORD: the training agreement is for an intern placement';
      end if;
    else
      raise exception 'HR_LETTER_RECORD: this letter type comes from a disciplinary case';
    end if;
  else
    -- Case letters (unchanged from 20261218100000) ----------------------------------------------------------------
    select * into parent from public.payroll_hr_cases where id = new.case_id;
    if not found then raise exception 'HR_CASE_NOT_FOUND'; end if;
    new.staff_id := parent.staff_id;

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
    elsif new.letter_type not in ('show_cause', 'di_notice') then
      raise exception 'HR_LETTER_RECORD: this letter type comes from a contract';
    end if;
  end if;

  -- Reference HR/<year of letter>/<nnn>, numbered per year across all letters (voided letters keep their number).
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
-- Triggers payroll_hr_letters_guard / payroll_hr_letters_audit already call this function; nothing to recreate.
