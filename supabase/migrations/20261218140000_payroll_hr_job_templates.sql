-- HR: job templates for the offer letter. Picking a position in the offer letter form fills the job title and the
-- scope of duties (Appendix A) in BM or EN; the admin can still edit them per letter. Saved letters keep their own
-- text, so editing or deleting a template never changes a printed letter.
-- Admin only (public.is_admin()), anon revoked, audited into payroll_hr_audit (staff_id null: not about one person).
-- New table and functions only. Not used by the workshop.
--
-- The four seeded templates (Mekanik, Juruteknik Elektrik/ECU, Penasihat Servis, Pembantu Mekanik) are DRAFTS written
-- by Claude from Paan's position list (17 Dis 2026). Paan reviews and edits them in HR -> Job templates before use.
-- The seed only inserts titles that do not exist yet, so re-running never overwrites Paan's edits.

create table if not exists public.payroll_hr_job_templates (
  id uuid primary key default gen_random_uuid(),
  title_ms text not null unique check (char_length(trim(title_ms)) between 1 and 120),
  title_en text check (title_en is null or char_length(trim(title_en)) between 1 and 120),
  duties_ms text not null default '' check (char_length(duties_ms) <= 3000),  -- one duty per line
  duties_en text not null default '' check (char_length(duties_en) <= 3000),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);

alter table public.payroll_hr_job_templates enable row level security;
revoke all on public.payroll_hr_job_templates from anon;

drop policy if exists "payroll hr job templates admin only" on public.payroll_hr_job_templates;
create policy "payroll hr job templates admin only" on public.payroll_hr_job_templates for all to authenticated
using (public.is_admin()) with check (public.is_admin());

-- Stamp created_* / updated_*.
create or replace function public.payroll_hr_job_templates_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
revoke all on function public.payroll_hr_job_templates_touch() from public, anon, authenticated;

drop trigger if exists payroll_hr_job_templates_touch on public.payroll_hr_job_templates;
create trigger payroll_hr_job_templates_touch
before insert or update on public.payroll_hr_job_templates
for each row execute function public.payroll_hr_job_templates_touch();

-- Audit for HR tables without staff_id (payroll_hr_audit_row() reads new.staff_id, which this table has not).
create or replace function public.payroll_hr_audit_row_global()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.payroll_hr_audit (table_name, row_id, staff_id, action, old_data, new_data, changed_by)
  values (
    tg_table_name,
    coalesce(new.id, old.id),
    null,
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    auth.uid()
  );
  return null;
end;
$$;
revoke all on function public.payroll_hr_audit_row_global() from public, anon, authenticated;

drop trigger if exists payroll_hr_job_templates_audit on public.payroll_hr_job_templates;
create trigger payroll_hr_job_templates_audit
after insert or update or delete on public.payroll_hr_job_templates
for each row execute function public.payroll_hr_audit_row_global();

-- Draft templates (insert missing titles only).
insert into public.payroll_hr_job_templates (title_ms, title_en, sort_order, duties_ms, duties_en) values
('Mekanik', 'Mechanic', 10,
'Melakukan servis berkala kenderaan mengikut senarai semak servis Syarikat.
Mendiagnos dan membaiki kerosakan enjin, transmisi, brek, suspensi dan sistem penyaman udara.
Melakukan ujian pandu dan semakan akhir sebelum kenderaan diserahkan kepada pelanggan.
Merekod kerja yang dilakukan, alat ganti yang digunakan dan masa kerja dalam job card dengan tepat.
Memaklumkan penasihat servis atau penyelia tentang kerosakan tambahan yang ditemui sebelum membuat kerja tambahan.
Menjaga alatan, peralatan dan kawasan kerja supaya bersih, selamat dan tersusun.
Mematuhi peraturan keselamatan bengkel dan memakai PPE yang dibekalkan.
Membimbing pembantu mekanik dan pelatih apabila diarahkan.',
'Carry out periodic vehicle servicing according to the Company''s service checklist.
Diagnose and repair faults in the engine, transmission, brakes, suspension and air-conditioning systems.
Road-test and carry out a final check before the vehicle is handed back to the customer.
Record the work done, parts used and time spent accurately on the job card.
Inform the service advisor or supervisor of any additional faults found before doing extra work.
Keep tools, equipment and the work area clean, safe and tidy.
Follow workshop safety rules and wear the PPE provided.
Guide mechanic assistants and trainees when directed.'),
('Juruteknik Elektrik/ECU', 'Electrical & ECU Technician', 20,
'Mendiagnos kerosakan sistem elektrik dan elektronik kenderaan menggunakan scan tool, multimeter dan rajah pendawaian.
Membaca dan menganalisis kod kerosakan (DTC) dan data langsung (live data) sebelum mencadangkan penggantian alat ganti.
Membaiki dan menguji pendawaian, penyambung, sensor, aktuator dan modul kawalan (ECU).
Melakukan pengaturcaraan, pengekodan atau kalibrasi modul mengikut prosedur pengeluar apabila diperlukan.
Mendiagnos dan membaiki sistem pengecasan, penghidup, lampu dan aksesori elektrik.
Merekod keputusan ujian, bacaan dan kerja yang dilakukan dalam job card.
Menjaga dan menyimpan peralatan diagnostik dengan selamat.
Membantu dan membimbing mekanik lain dalam kerja elektrik apabila diarahkan.',
'Diagnose faults in vehicle electrical and electronic systems using scan tools, multimeters and wiring diagrams.
Read and analyse fault codes (DTCs) and live data before recommending any parts replacement.
Repair and test wiring, connectors, sensors, actuators and control modules (ECUs).
Carry out module programming, coding or calibration following the manufacturer''s procedure when required.
Diagnose and repair charging, starting, lighting and electrical accessory systems.
Record test results, readings and the work done on the job card.
Look after and store diagnostic equipment safely.
Assist and guide other mechanics with electrical work when directed.'),
('Penasihat Servis', 'Service Advisor', 30,
'Menerima pelanggan dan kenderaan, serta merekod aduan dan keadaan kenderaan dalam job card.
Menyediakan sebut harga dan mendapatkan kelulusan pelanggan sebelum kerja dimulakan atau ditambah.
Memaklumkan status kerja kepada pelanggan melalui telefon atau WhatsApp Business.
Menyelaras kerja antara pelanggan, mekanik dan pembekal alat ganti.
Menyediakan invois, menerima bayaran dan menerangkan kerja yang dilakukan semasa penyerahan kenderaan.
Mengurus temujanji dan peringatan servis pelanggan.
Membuat susulan selepas servis dan merekod maklum balas atau aduan pelanggan.
Menjaga kerahsiaan data pelanggan mengikut Akta Perlindungan Data Peribadi 2010 dan dasar Syarikat.',
'Receive customers and vehicles, and record complaints and the vehicle''s condition on the job card.
Prepare quotations and obtain the customer''s approval before work starts or is added.
Keep customers updated on job status by phone or WhatsApp Business.
Coordinate work between customers, mechanics and parts suppliers.
Prepare invoices, receive payment and explain the work done when the vehicle is handed back.
Manage customer appointments and service reminders.
Follow up after service and record customer feedback or complaints.
Keep customer data confidential in line with the Personal Data Protection Act 2010 and Company policy.'),
('Pembantu Mekanik', 'Mechanic Assistant', 40,
'Membantu mekanik dalam kerja servis dan pembaikan kenderaan mengikut arahan.
Melakukan kerja asas seperti menukar minyak enjin, penapis, tayar dan bateri di bawah pengawasan.
Mengambil, menghantar dan menyusun alat ganti serta mencuci komponen.
Membersihkan dan mengemas kawasan kerja, alatan dan peralatan bengkel.
Memindahkan kenderaan dalam kawasan bengkel apabila diarahkan.
Mematuhi peraturan keselamatan bengkel dan memakai PPE yang dibekalkan.
Mempelajari kemahiran teknikal di bawah bimbingan mekanik dan penyelia.',
'Assist mechanics with vehicle servicing and repair work as instructed.
Carry out basic tasks such as changing engine oil, filters, tyres and batteries under supervision.
Collect, deliver and arrange parts, and clean components.
Clean and tidy the work area, tools and workshop equipment.
Move vehicles within the workshop when directed.
Follow workshop safety rules and wear the PPE provided.
Learn technical skills under the guidance of mechanics and supervisors.')
on conflict (title_ms) do nothing;
