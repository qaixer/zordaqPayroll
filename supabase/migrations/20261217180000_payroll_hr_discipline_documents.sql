-- HR phase 2: disciplinary cases (Employment Act 1955 s14 / s15(2)), staff documents in a private
-- storage bucket, and audit. Admin only (public.is_admin()), anon revoked.
-- New tables, functions, bucket and storage policies only. No existing table, function, trigger or
-- policy is changed. payroll_employees and workshop tables are not touched.
--
-- Rules decided by Paan (17 Dis 2026):
--   * Case timeline is append-only: an event entered by mistake is voided (with a reason), never
--     edited or deleted. A closed case is locked.
--   * Documents are archived, never deleted from the app. A document attached to a case cannot be
--     archived. Permanent delete only from Supabase directly (no auth.uid()).
--   * Suspension (s14(2) inquiry, s14(1)(c) punishment) is recorded here; the payroll engine does
--     not deduct it yet (phase 3). Payroll runs show a warning.
-- s14 limits checked against the Act (Laws of Malaysia Act 265, as at 1 August 2023):
--   s14(1)(c) suspension without wages as punishment: not more than two weeks.
--   s14(2) suspension for an inquiry: not more than two weeks, at least half wages; withheld wages
--   restored if the inquiry discloses no misconduct.

-- 1. Cases ---------------------------------------------------------------------------------------
create table if not exists public.payroll_hr_cases (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id) on delete restrict,
  case_type text not null check (case_type in ('minor', 'gross', 'performance', 'awol')),
  title text not null check (char_length(trim(title)) between 1 and 200),
  allegation text not null check (char_length(trim(allegation)) between 1 and 4000), -- date, time, place, facts
  incident_date date not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  outcome text check (outcome in (
    'no_action', 'dropped', 'counselling', 'verbal_warning', 'warning_1', 'warning_2', 'final_warning',
    'demotion', 'suspension_unpaid', 'dismissal', 'terminated_with_notice', 'terminated_s15_2')),
  outcome_date date,
  outcome_reason text check (outcome_reason is null or char_length(outcome_reason) <= 2000),
  monitoring_until date,                            -- warning monitoring period end
  closed_at timestamptz,
  closed_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  check ((status = 'closed') = (outcome is not null)),
  check ((outcome is null) = (outcome_date is null)),
  check (outcome is null or char_length(trim(coalesce(outcome_reason, ''))) > 0),
  check (outcome_date is null or outcome_date >= incident_date),
  check (monitoring_until is null or (outcome in ('verbal_warning', 'warning_1', 'warning_2', 'final_warning') and monitoring_until > outcome_date)),
  check (outcome is distinct from 'terminated_s15_2' or case_type = 'awol'),
  check (outcome is distinct from 'terminated_with_notice' or case_type = 'performance'),
  check (outcome not in ('dismissal', 'demotion', 'suspension_unpaid') or case_type <> 'performance')
);

create index if not exists payroll_hr_cases_staff_idx on public.payroll_hr_cases (staff_id, incident_date desc);

alter table public.payroll_hr_cases enable row level security;
revoke all on public.payroll_hr_cases from anon;

drop policy if exists "payroll hr cases admin only" on public.payroll_hr_cases;
create policy "payroll hr cases admin only" on public.payroll_hr_cases for all to authenticated
using (public.is_admin()) with check (public.is_admin());

-- 2. Case timeline (append-only) -------------------------------------------------------------------
create table if not exists public.payroll_hr_case_events (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.payroll_hr_cases(id) on delete restrict,
  staff_id uuid not null references public.profiles(id) on delete restrict, -- copied from the case by the guard
  event_type text not null check (event_type in (
    'note', 'investigation', 'counselling', 'verbal_warning', 'warning_letter',
    'show_cause_issued', 'show_cause_reply', 'suspension', 'di_notice', 'di_hearing', 'di_finding',
    'contact_attempt', 'pip_start', 'pip_review', 'wages_restored')),
  event_date date not null,
  details text not null check (char_length(trim(details)) between 1 and 4000),
  due_date date,                                    -- show cause reply deadline / DI hearing date / PIP end
  warning_level text check (warning_level in ('first', 'second', 'final')),
  suspension_kind text check (suspension_kind in ('inquiry', 'punishment')),
  suspension_start date,
  suspension_end date,
  pay_percent numeric(5,2),                         -- % of wages paid during suspension
  di_panel text check (di_panel is null or char_length(di_panel) <= 500),
  di_result text check (di_result in ('proven', 'partly_proven', 'not_proven')),
  voided_at timestamptz,
  voided_by uuid references public.profiles(id),
  void_reason text check (void_reason is null or char_length(trim(void_reason)) between 1 and 1000),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles(id),
  check ((event_type = 'warning_letter') = (warning_level is not null)),
  check ((event_type = 'di_finding') = (di_result is not null)),
  check (event_type <> 'di_hearing' or char_length(trim(coalesce(di_panel, ''))) > 0),
  check (event_type not in ('show_cause_issued', 'di_notice', 'pip_start') or due_date is not null),
  check (due_date is null or due_date >= event_date),
  check (
    (event_type = 'suspension' and suspension_kind is not null and suspension_start is not null and suspension_end is not null and pay_percent is not null)
    or (event_type <> 'suspension' and suspension_kind is null and suspension_start is null and suspension_end is null and pay_percent is null)
  ),
  check (suspension_end is null or (suspension_end >= suspension_start and suspension_end - suspension_start + 1 <= 14)),
  check (suspension_kind is distinct from 'inquiry' or pay_percent between 50 and 100),
  check (suspension_kind is distinct from 'punishment' or pay_percent = 0),
  check ((voided_at is null) = (void_reason is null))
);

create index if not exists payroll_hr_case_events_case_idx on public.payroll_hr_case_events (case_id, event_date, created_at);
create index if not exists payroll_hr_case_events_suspension_idx on public.payroll_hr_case_events (suspension_start, suspension_end) where event_type = 'suspension';

alter table public.payroll_hr_case_events enable row level security;
revoke all on public.payroll_hr_case_events from anon;

-- No delete policy: the timeline is append-only (the guard refuses deletes too).
drop policy if exists "payroll hr case events admin read" on public.payroll_hr_case_events;
create policy "payroll hr case events admin read" on public.payroll_hr_case_events for select to authenticated
using (public.is_admin());
drop policy if exists "payroll hr case events admin insert" on public.payroll_hr_case_events;
create policy "payroll hr case events admin insert" on public.payroll_hr_case_events for insert to authenticated
with check (public.is_admin());
drop policy if exists "payroll hr case events admin void" on public.payroll_hr_case_events;
create policy "payroll hr case events admin void" on public.payroll_hr_case_events for update to authenticated
using (public.is_admin()) with check (public.is_admin());

-- 3. Staff documents (files in the private bucket payroll-hr-documents) -------------------------
create table if not exists public.payroll_hr_documents (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id) on delete restrict,
  case_id uuid references public.payroll_hr_cases(id) on delete restrict,
  category text not null check (category in (
    'ic', 'offer_letter', 'contract', 'pdpa_consent', 'certificate', 'medical',
    'warning_letter', 'show_cause', 'domestic_inquiry', 'termination', 'other')),
  title text not null check (char_length(trim(title)) between 1 and 200),
  document_date date,
  storage_path text not null unique check (char_length(storage_path) <= 500), -- '<staff_id>/<uuid>-<name>'
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  notes text check (notes is null or char_length(notes) <= 1000),
  archived_at timestamptz,
  archived_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles(id)
);

create index if not exists payroll_hr_documents_staff_idx on public.payroll_hr_documents (staff_id, created_at desc);
create index if not exists payroll_hr_documents_case_idx on public.payroll_hr_documents (case_id) where case_id is not null;

alter table public.payroll_hr_documents enable row level security;
revoke all on public.payroll_hr_documents from anon;

-- No delete policy: documents are archived, not deleted.
drop policy if exists "payroll hr documents admin read" on public.payroll_hr_documents;
create policy "payroll hr documents admin read" on public.payroll_hr_documents for select to authenticated
using (public.is_admin());
drop policy if exists "payroll hr documents admin insert" on public.payroll_hr_documents;
create policy "payroll hr documents admin insert" on public.payroll_hr_documents for insert to authenticated
with check (public.is_admin());
drop policy if exists "payroll hr documents admin update" on public.payroll_hr_documents;
create policy "payroll hr documents admin update" on public.payroll_hr_documents for update to authenticated
using (public.is_admin()) with check (public.is_admin());

-- 4. Guards --------------------------------------------------------------------------------------
-- Cases: stamps; staff fixed; a closed case is locked; closing checks the due-process steps.
create or replace function public.payroll_hr_cases_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  has_event boolean;
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null and old.status = 'closed' then
      raise exception 'HR_CASE_CLOSED: a closed case cannot be deleted';
    end if;
    return old; -- an open case with timeline events is still blocked by the foreign key
  end if;

  new.updated_at := now();
  new.updated_by := auth.uid();

  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'HR_CASE_OPEN_FIRST: record the steps, then close the case';
    end if;
    return new;
  end if;

  if old.status = 'closed' then
    raise exception 'HR_CASE_CLOSED: a closed case cannot be changed';
  end if;
  if new.staff_id is distinct from old.staff_id then
    raise exception 'HR_CASE_LOCKED: staff cannot be changed';
  end if;

  if new.status = 'closed' then
    new.closed_at := now();
    new.closed_by := auth.uid();

    -- s14(1): dismissal, downgrade or unpaid suspension only "after due inquiry".
    if new.outcome in ('dismissal', 'demotion', 'suspension_unpaid') then
      select exists (select 1 from public.payroll_hr_case_events e where e.case_id = new.id and e.voided_at is null and e.event_type = 'show_cause_issued')
         and exists (select 1 from public.payroll_hr_case_events e where e.case_id = new.id and e.voided_at is null and e.event_type = 'di_finding' and e.di_result in ('proven', 'partly_proven'))
        into has_event;
      if not has_event then
        raise exception 'HR_DUE_PROCESS: dismissal, demotion or unpaid suspension needs a show cause letter and a domestic inquiry finding of misconduct';
      end if;
    end if;

    -- s15(2): absence for more than two consecutive working days; record the contact attempts and notice.
    if new.outcome = 'terminated_s15_2' then
      select exists (select 1 from public.payroll_hr_case_events e where e.case_id = new.id and e.voided_at is null and e.event_type = 'contact_attempt')
         and exists (select 1 from public.payroll_hr_case_events e where e.case_id = new.id and e.voided_at is null and e.event_type = 'show_cause_issued')
        into has_event;
      if not has_event then
        raise exception 'HR_DUE_PROCESS: s15(2) termination needs a recorded contact attempt and an absence / show cause notice';
      end if;
    end if;

    -- s14(2) proviso: no misconduct found -> wages withheld during an inquiry suspension are restored.
    if new.outcome = 'dropped'
       and exists (select 1 from public.payroll_hr_case_events e where e.case_id = new.id and e.voided_at is null and e.event_type = 'suspension' and e.suspension_kind = 'inquiry' and e.pay_percent < 100)
       and not exists (select 1 from public.payroll_hr_case_events e where e.case_id = new.id and e.voided_at is null and e.event_type = 'wages_restored') then
      raise exception 'HR_WAGES_RESTORE: record that the wages withheld during the inquiry suspension were restored (s14(2)) before closing';
    end if;

    -- Poor performance: termination with notice only after a PIP review.
    if new.outcome = 'terminated_with_notice' then
      if not exists (select 1 from public.payroll_hr_case_events e where e.case_id = new.id and e.voided_at is null and e.event_type = 'pip_review') then
        raise exception 'HR_DUE_PROCESS: termination for performance needs a recorded PIP review';
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.payroll_hr_cases_guard() from public, anon, authenticated;

drop trigger if exists payroll_hr_cases_guard on public.payroll_hr_cases;
create trigger payroll_hr_cases_guard
before insert or update or delete on public.payroll_hr_cases
for each row execute function public.payroll_hr_cases_guard();

-- Events: insert only into an open case; the only update allowed is voiding once; no delete.
-- Suspensions of one kind in one case may not add up to more than 14 days (s14(1)(c), s14(2)).
create or replace function public.payroll_hr_case_events_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  parent public.payroll_hr_cases;
  used integer;
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null then
      raise exception 'HR_EVENT_APPEND_ONLY: void the entry instead of deleting it';
    end if;
    return old;
  end if;

  select * into parent from public.payroll_hr_cases where id = coalesce(new.case_id, old.case_id);
  if not found then raise exception 'HR_CASE_NOT_FOUND'; end if;
  if parent.status = 'closed' then
    raise exception 'HR_CASE_CLOSED: a closed case cannot be changed';
  end if;

  if tg_op = 'UPDATE' then
    if old.voided_at is not null or new.voided_at is null
       or (to_jsonb(new) - array['voided_at', 'voided_by', 'void_reason']) is distinct from (to_jsonb(old) - array['voided_at', 'voided_by', 'void_reason']) then
      raise exception 'HR_EVENT_APPEND_ONLY: an entry can only be voided once, not edited';
    end if;
    new.voided_at := now();
    new.voided_by := auth.uid();
    return new;
  end if;

  -- INSERT
  new.staff_id := parent.staff_id;
  new.created_at := now();
  new.created_by := auth.uid();
  new.voided_at := null;
  new.voided_by := null;
  new.void_reason := null;

  if new.event_type = 'suspension' then
    if parent.case_type = 'performance' then
      raise exception 'HR_SUSPENSION_PERFORMANCE: suspension is for misconduct, not poor performance';
    end if;
    select coalesce(sum(e.suspension_end - e.suspension_start + 1), 0) into used
      from public.payroll_hr_case_events e
     where e.case_id = new.case_id and e.event_type = 'suspension' and e.suspension_kind = new.suspension_kind and e.voided_at is null;
    if used + (new.suspension_end - new.suspension_start + 1) > 14 then
      raise exception 'HR_SUSPENSION_LIMIT: suspension of this kind in one case cannot exceed 14 days (s14)';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.payroll_hr_case_events_guard() from public, anon, authenticated;

drop trigger if exists payroll_hr_case_events_guard on public.payroll_hr_case_events;
create trigger payroll_hr_case_events_guard
before insert or update or delete on public.payroll_hr_case_events
for each row execute function public.payroll_hr_case_events_guard();

-- Documents: file path under the staff folder; file fields fixed; may be linked to a case once;
-- a case document cannot be archived; no delete from the app.
create or replace function public.payroll_hr_documents_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null then
      raise exception 'HR_DOC_NO_DELETE: archive the document instead';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if split_part(new.storage_path, '/', 1) <> new.staff_id::text then
      raise exception 'HR_DOC_PATH: the file must be stored under the staff member''s folder';
    end if;
    new.created_at := now();
    new.created_by := auth.uid();
    new.archived_at := null;
    new.archived_by := null;
  else
    if new.staff_id is distinct from old.staff_id or new.storage_path is distinct from old.storage_path
       or new.file_name is distinct from old.file_name or new.mime_type is distinct from old.mime_type
       or new.size_bytes is distinct from old.size_bytes or new.created_at is distinct from old.created_at
       or new.created_by is distinct from old.created_by then
      raise exception 'HR_DOC_LOCKED: the file and staff of a document cannot be changed';
    end if;
    if old.case_id is not null and new.case_id is distinct from old.case_id then
      raise exception 'HR_DOC_CASE_LOCKED: a document attached to a case stays attached';
    end if;
    if new.archived_at is not null and old.archived_at is null then
      new.archived_at := now();
      new.archived_by := auth.uid();
    elsif new.archived_at is null then
      new.archived_by := null;
    else
      new.archived_at := old.archived_at;
      new.archived_by := old.archived_by;
    end if;
  end if;

  if new.case_id is not null and new.archived_at is not null then
    raise exception 'HR_DOC_CASE_LOCKED: a document attached to a case cannot be archived';
  end if;
  if new.case_id is not null and not exists (
    select 1 from public.payroll_hr_cases c where c.id = new.case_id and c.staff_id = new.staff_id
  ) then
    raise exception 'HR_DOC_CASE_STAFF: the case belongs to another staff member';
  end if;

  return new;
end;
$$;

revoke all on function public.payroll_hr_documents_guard() from public, anon, authenticated;

drop trigger if exists payroll_hr_documents_guard on public.payroll_hr_documents;
create trigger payroll_hr_documents_guard
before insert or update or delete on public.payroll_hr_documents
for each row execute function public.payroll_hr_documents_guard();

-- 5. Audit: reuse payroll_hr_audit_row() from phase 1 (all three tables have id + staff_id) --------
drop trigger if exists payroll_hr_cases_audit on public.payroll_hr_cases;
create trigger payroll_hr_cases_audit
after insert or update or delete on public.payroll_hr_cases
for each row execute function public.payroll_hr_audit_row();

drop trigger if exists payroll_hr_case_events_audit on public.payroll_hr_case_events;
create trigger payroll_hr_case_events_audit
after insert or update or delete on public.payroll_hr_case_events
for each row execute function public.payroll_hr_audit_row();

drop trigger if exists payroll_hr_documents_audit on public.payroll_hr_documents;
create trigger payroll_hr_documents_audit
after insert or update or delete on public.payroll_hr_documents
for each row execute function public.payroll_hr_audit_row();

-- 6. Private bucket + storage policies (admin only) -----------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payroll-hr-documents', 'payroll-hr-documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Read and upload: admin only. No update policy, so a file can never be overwritten.
-- Delete: admin, and only a file no document row points to (cleanup after a failed save).
drop policy if exists "payroll hr files admin read" on storage.objects;
create policy "payroll hr files admin read" on storage.objects for select to authenticated
using (bucket_id = 'payroll-hr-documents' and public.is_admin());

drop policy if exists "payroll hr files admin upload" on storage.objects;
create policy "payroll hr files admin upload" on storage.objects for insert to authenticated
with check (bucket_id = 'payroll-hr-documents' and public.is_admin());

drop policy if exists "payroll hr files admin delete orphan" on storage.objects;
create policy "payroll hr files admin delete orphan" on storage.objects for delete to authenticated
using (
  bucket_id = 'payroll-hr-documents' and public.is_admin()
  and not exists (select 1 from public.payroll_hr_documents d where d.storage_path = storage.objects.name)
);
