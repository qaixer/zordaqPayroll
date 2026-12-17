# CLAUDE.md — Zordaq Payroll (repo `zordaq-payroll`)

## Konteks
- Sistem dalaman bengkel **Zordaq Motorsports JB** (Skudai, Johor). Pemilik/admin: Paan.
- Repo ini = **module PAYROLL**: profil gaji staff, run gaji bulanan, slip gaji, KWSP/PERKESO/SIP/PCB, OT, cuti umum, laporan berkanun. Ikut Akta Kerja 1955 & SOP JTK. Guna skill `malaysia-payroll-jtk` bila ubah logik pengiraan.
- Frontend: Vite + React + Tailwind → Vercel project `zordaq-payroll` → payroll.zordaqjb.my (dev: `npm run dev`, port 5180).
- Database: Supabase project **Workshop** (`uazvibzsttcazxdbzlwr`) — **DIKONGSI dengan module workshop** (repo `zordaq-jb`).
- Baca `SYSTEM_MAP.md` untuk peta penuh table, function dan edge function.

## Akses
- App ini **admin sahaja**. `src/lib/supabase.js` log keluar sesiapa yang bukan `profiles.role = 'admin'` aktif. Session berasingan dari workshop (storage key `zordaq-payroll-auth`).
- Semua table `payroll_*` guna RLS `public.is_admin()` (tiada polisi untuk role `staff`, `anon` di-revoke).
- Data sensitif (IC, akaun bank, gaji): jangan log ke console, jangan dedahkan kepada role `staff`. Kalau satu hari nanti staff boleh lihat slip sendiri, buat polisi RLS baru yang hadkan kepada `staff_id = auth.uid()` dan jangan dedahkan IC/bank penuh. Bincang dengan Paan dulu.

## Skop repo ini
Boleh ubah:
- Table `payroll_company`, `payroll_employees`, `payroll_employee_audit`, `payroll_public_holidays`, `payroll_runs`, `payroll_items`
- Function/trigger `payroll_*` (`payroll_employees_touch`, `payroll_lock_finalised_run`)

BACA SAHAJA (milik workshop, jangan tulis atau ubah schema):
- `attendance` (staff_id, type `in`/`out`, timestamp), `leave_requests` (semua jenis `Approved`; UPL dipotong), `leave_balances`, `profiles`, `attendance_absences` (staff_id, absence_date, `status = 'absent'` sahaja)

Jika pengiraan gaji perlukan kolum/data baru dari attendance atau leave → **berhenti dan beritahu Paan**. Perubahan itu dibuat dalam repo workshop (`D:\My Apps\ZordaqJB`).

Kebergantungan dua hala (workshop guna table payroll):
- Workshop (page Staff, admin) **tulis** `payroll_employees.staff_id/date_joined/date_left`, dan **baca** `payroll_employees` + `payroll_public_holidays` (`holiday_date`, `verified`) untuk kira had/prorata cuti dan hari AL/MC.
- Rename/padam/tukar maksud kolum ini atau ubah RLS `payroll_public_holidays` → semak kod workshop (`src/App.jsx`, `src/lib/leave.js`, fungsi cuti) dan beritahu Paan dulu. Lihat `SYSTEM_MAP.md` bahagian 4 (peraturan 3a).

## Peraturan bisnes (seperti yang dah dibina)
**Waktu kerja & OT** (`src/lib/payroll/month.js`)
- Waktu kerja syarikat dalam `payroll_company`: `work_start` 09:00, `work_end` 18:00, `break_minutes` 60 (masa rehat tidak tetap, ditolak sekali sehari).
- 6 hari seminggu, Ahad = hari rehat (`REST_DAY = 0`). Jam normal = **7.5 jam/hari** (`payroll_employees.working_hours_per_day`, had 45 jam/minggu dikuatkuasa oleh constraint).
- Jam kerja sehari = clock-out − **MAX(clock-in, `work_start`)** − rehat. **Clock-in awal tidak dikira langsung**: walaupun staff clock-in sebelum 09:00 (ada yang clock-in sebelum 08:00), jam kerja tetap mula 09:00. Jangan jadikan masa sebelum `work_start` sebagai jam kerja atau OT tanpa arahan Paan.
- OT hari biasa = jam kerja melebihi 7.5 jam, dibundarkan **ke bawah** ikut blok 15 minit, kadar 1.5x HRP.
- "Auto 30 min OT" **bukan flag berasingan**. Ia terhasil sendiri: hari penuh 09:00–18:00 tolak 1 jam rehat = 8 jam, iaitu 0.5 jam lebih dari 7.5. Kalau lewat clock-in atau balik awal, 30 min itu berkurang atau hilang. Jangan tambah logik "auto OT" yang kedua.
- Hari rehat (Ahad): jam dihantar ke enjin (kadar separuh hari / sehari / 2x ikut JTK). Cuti umum: 2x ORP sehari bekerja, OT melebihi jam normal 3x.
- Hari ada clock-in tanpa clock-out (atau rekod tak berpasangan) → masuk `problems`, tiada OT sehingga admin betulkan attendance di workshop dan kira semula.
- Kelayakan OT dua lapis:
  1. `payroll_employees.layak_ot` (diset admin, default `false`). Jika `false`, tiada OT langsung, termasuk bayaran hari rehat & cuti umum.
  2. Enjin: layak statutori hanya jika **wages (gaji pokok + elaun tetap)** ≤ RM4,000 (`HAD_KELAYAKAN_OT_RM`, Jadual Pertama para 1A & 3) **atau** `is_manual_worker`. Jika tidak layak, OT tidak dibayar dan amaran dipaparkan.
- **Asas ORP = "wages" bulanan = gaji pokok + elaun tetap** (`payroll_employees.fixed_allowance`, Akta Kerja s2 & s60I(1)(a)). ORP = wages ÷ 26, HRP = ORP ÷ jam normal. Dipakai untuk OT, hari rehat, cuti umum, encashment AL dan potongan s60D(2). `elaun_lain_atau_bonus` **di luar** ORP dan had RM4,000. Gaji minimum masih disemak pada gaji pokok.
- Pembahagi ORP = 26.

**Bulan gaji**
- Gaji dibayar pada **28hb** bulan gaji (`payroll_runs.pay_date`, boleh ubah per run jika 28hb jatuh hari rehat/cuti umum).
- Gaji pokok & pro-rata (staff baru masuk / berhenti) ikut bulan gaji. **Prorata s18A (masuk/berhenti, UPL, ABSENT) guna wages = gaji pokok + elaun tetap** (keputusan Paan, 17 Dis 2026), jadi elaun tetap diprorata sekali. **OT, hari rehat, cuti umum, UPL dan ABSENT diambil dari bulan sebelumnya** (`previousMonth`). Potongan UPL guna kadar harian bulan UPL itu diambil.

**ABSENT (tidak hadir tanpa kebenaran, s18A)** (`summarizeAbsences` dalam `month.js`)
- Gaji tidak diperoleh, BUKAN potongan s24, tiada denda. Formula sama dengan UPL: wages (gaji pokok + elaun tetap) ÷ hari kalendar bulan ABSENT × hari. Diambil dari bulan sebelumnya (`previousMonth`). Input enjin `hari_absent`, output `tolak_absent` (baris berasingan dari UPL). Kesan KWSP/PERKESO/SIP/PCB sama seperti UPL.
- Tidak dipotong (masuk `problems`): tarikh ada clock-in, cuti Approved (UPL = kira sekali sebagai UPL; MC/AL bergaji), Ahad/cuti umum, luar `date_joined..date_left`.
- Lebih 2 hari bekerja berturut-turut → amaran "Check AWOL process (s15(2))" sahaja.
- ABSENT berubah selepas run finalise → nota sahaja, pelarasan dalam run bulan berikutnya. Jangan bypass kunci.

**Hilang bayaran cuti umum (s60D(2))** (`detectHolidayPayForfeits` dalam `month.js`)
- Dikesan: ABSENT **sah** (seperti `summarizeAbsences` kira) pada hari bekerja tepat sebelum atau selepas cuti umum / blok cuti umum berturut-turut (Ahad dan cuti umum lain dilangkau, Ahad di tengah tak putuskan blok). UPL/MC/AL Approved bukan ABSENT. Semua tarikh `payroll_public_holidays` dikira (termasuk cuti ganti).
- Tidak di-flag: cuti umum yang staff clock-in, cuti umum jatuh Ahad (hari gantinya yang di-flag), luar `date_joined..date_left`.
- Cuti umum ikut bulan variabel (`previousMonth`); ABSENT dibaca dari tetingkap ±14 hari (`holidayWindow`), jadi ABSENT 31 Dis + cuti umum 1 Jan dikesan dalam run Januari. Blok merentas bulan: setiap run tolak tarikh dalam bulannya sahaja.
- **Terpakai kepada semua staff**, termasuk wages > RM4,000 bukan manual (Jadual Pertama para 1A cuma kecualikan s60D(3) dan (4); keputusan Paan 17 Dis 2026: ikut akta).
- "Alasan munasabah" = keputusan Paan, bukan automatik. Checkbox per cuti umum dalam ItemEditor, disimpan `payroll_items.inputs.adjustments.cuti_umum_hilang` (tarikh). Default tidak ditanda = dibayar penuh. Tarikh yang tidak dikesan diabaikan (`forfeitedHolidayDates`).
- Kiraan: ORP (2 t.p.) × hari ditanda. Input enjin `hari_cuti_umum_hilang`, output `tolak_cuti_umum_hilang`, baris slip "Holiday pay forfeited – s60D(2)". Gaji kasar turun, jadi KWSP/PERKESO/SIP/PCB ikut (sama macam UPL/ABSENT).
- Flag berubah selepas kira: draft wajib Recalculate sebelum finalise; finalised = nota sahaja, pelarasan bulan berikutnya.

**Gantung kerja s14 (HR Fasa 3)** (`summarizeSuspensions`, `pendingWageRestorations` dalam `month.js`; keputusan Paan 17 Dis 2026)
- Sumber: `payroll_hr_case_events` jenis `suspension` (live). Gantung siasatan s14(2) (≥ 50% bayar) dan hukuman s14(1)(c) (0%, ≤ 14 hari) kurangkan gaji kasar, jadi KWSP/PERKESO/SIP/PCB ikut (sama macam UPL/ABSENT).
- Formula: wages (gaji pokok + elaun tetap) ÷ **hari kalendar** bulan gantung × hari gantung (termasuk Ahad/cuti umum) × (100% − % dibayar). Satu baris per kes (`tolak_gantung_butiran`), dibundar per kes. Diambil dari bulan sebelumnya (`previousMonth`).
- Tidak dipotong (masuk `problems`): hari UPL Approved atau ABSENT sah (sudah tidak dibayar, jangan potong dua kali), hari ada clock-in, luar `date_joined..date_left`, hari yang sudah diliputi entri gantung lain (% bayar terendah dipakai).
- Bila kes ada `wages_restored` (siasatan tiada salah laku): hari gantung siasatan yang belum dipotong tidak dipotong; jumlah yang sudah dipotong dalam run **finalised** dicadang dalam run draft seterusnya, Paan tanda dalam Review (`adjustments.gantung_dipulang`). Baris "Wages restored – s14(2)" masuk gaji kasar, KWSP, PERKESO/SIP dan PCB sebagai saraan tambahan (Yt) — `[ANDAIAN]`, belum disahkan KWSP/PERKESO/LHDN. Gantung hukuman tidak dipulangkan.
- Gantung berubah selepas kira: draft wajib Recalculate sebelum finalise; finalised = nota sahaja, pelarasan bulan berikutnya.

**Surat HR (HR Fasa 3)** (`src/lib/hr/letters.js`, table `payroll_hr_letters`)
- Jana dari rekod kes + templat `templat-surat.md` (BM/EN): show cause, amaran, notis DI, keputusan selepas DI, penamatan. Dicetak, ditandatangan tangan, salinan bertandatangan diupload sebagai dokumen kes.
- Jangan reka: syarikat dari `payroll_company` (alamat wajib), staff dari `profiles`/`payroll_employees`, fakta dari kes. Penandatangan/jawatan/alamat staff kosong = garisan untuk isi tangan.
- Cetakan (`src/lib/hr/letterPrint.js`): kepala surat = logo `public/letterhead-logo.png` + maklumat `payroll_company`. Badan surat dicetak dari teks yang disimpan, **susun atur sahaja** (perkataan tak berubah): tajuk/perenggan bertanda bold, "Yang benar" + tandatangan tak dipisah muka surat, akuan penerimaan satu blok, Lampiran (baris `=====`) mula muka surat baru.
- Surat penamatan hanya untuk kes ditutup sebagai `dismissal`/`terminated_with_notice`/`terminated_s15_2` (DB guard pun tolak). Surat disimpan append-only; cetak semula guna teks yang disimpan, bukan jana semula.
- **Surat kontrak** (`src/lib/hr/contractLetters.js`, tab HR → Contracts → staff → Contract letters): offer letter (tetap/tempoh tetap), sambung kontrak, makluman kontrak tamat, pengesahan jawatan, perjanjian latihan industri. Sumber = rekod `payroll_hr_contracts` (`contract_id`, `case_id` kosong); tarikh, gaji, notis (hari), sebab tempoh tetap & sebab tak sambung dari kontrak, waktu kerja dari `payroll_company`. Terma yang tiada dalam rekod (jawatan, notis semasa percubaan, elaun, butiran institusi) ditaip admin, **tiada default rekaan**. Offer letter boleh ada skop tugas (pilihan, satu tugas sebaris): klausa "Skop Tugas" + Lampiran A selepas akuan penerimaan, dengan baris "tugas lain yang munasabah" ditambah automatik; baris tugas yang berakhir dengan ":" = tajuk kumpulan (tak bernombor). **Templat jawatan** (table `payroll_hr_job_templates`, tab HR → Job templates): jawatan BM/EN + senarai tugas BM/EN, diedit Paan; dalam borang offer letter pilih templat untuk isi jawatan & tugas ikut bahasa surat (masih boleh diubah sebelum simpan). 4 templat awal (Mekanik, Juruteknik Elektrik/ECU, Penasihat Servis, Pembantu Mekanik) = DRAF untuk Paan semak. Guard: offer hanya kontrak pertama rantaian / selepas intern / tukar ke tetap; sambung hanya tempoh tetap → tempoh tetap; tamat hanya keputusan `not_renew`; pengesahan hanya bila `probation_confirmed_on` direkod. Kontrak yang ada surat tak boleh dipadam (FK restrict).

**Caruman & cukai**
- PCB ikut *Spesifikasi Kaedah Pengiraan Berkomputer PCB 2026* LHDN (`pcb_lhdn.js`), dengan ΣY/ΣK/X terkumpul dari run **finalised** sahaja dalam tahun yang sama. Jadi run mesti difinalise ikut turutan bulan.
- KWSP: pekerja 11%, majikan 13% (≤ RM5,000) / 12%. PERKESO & SIP guna jadual dalam `jadual_perkeso_sip.js`, siling RM6,000. Jadual ini disahkan oleh Paan pada 6 Dis 2026 (`JADUAL_PERLU_DISAHKAN = false`). Jika jadual dikemas kini, set semula ke `true` sehingga Paan sahkan.
- Kadar/jadual caruman boleh berubah. Bila sentuh kadar, **semak dari sumber rasmi** (KWSP, PERKESO, LHDN) dan nyatakan dengan jelas mana fakta yang disahkan, mana andaian.

**Makan tengah hari (info sahaja)**
- Admin isi jumlah kos makan sebulan dalam `payroll_runs.meal_cost`. Kos dibahagi ikut hari bekerja → `payroll_items.meal_benefit` (`meal.js`).
- Nilai ini **tidak** masuk gaji kasar/bersih, KWSP, PERKESO, SIP, PCB, kadar OT atau semakan RM4,000. Ia ditunjuk dalam slip sebagai info + "jumlah pakej" sahaja.

**Duit makan GXBank** (`payroll_meal_ledger`, page Meal money)
- Akaun GXBank khas untuk duit makan staff. Email `alerts@gxbank.my` dihantar oleh Apps Script (sekali sehari, 10 malam) ke edge function `payroll-gxbank-ingest`; semua duit keluar dikira kos makan (admin boleh `excluded`).
- Jumlah keluar bulan OT (bulan sebelum bulan gaji) dicadang sebagai `payroll_runs.meal_cost`; admin tekan butang untuk guna. Tetap info sahaja.

**Cuti**
- Tiada carry forward AL. Baki/had cuti diurus module workshop. Payroll cuma boleh bayar tunai baki AL secara manual (`baki_cuti_tahunan_tunai`, contoh bila staff berhenti).

**Run dikunci**
- Status run `draft` → `finalised`. Run yang ada slip `blocked` tidak boleh difinalise.
- Run `finalised` dikunci oleh trigger `payroll_lock_finalised_run` (tidak boleh ubah/padam run atau item). Slip finalised sentiasa papar hasil yang disimpan, bukan kira semula. **Jangan cadang cara bypass.** Kalau ada silap selepas finalise, bincang dengan Paan (contohnya pelarasan dalam bulan seterusnya).

## Kod
- Semua kiraan wang guna `decimal.js`. Jangan guna arithmetic `Number` biasa untuk wang.
- Enjin: `src/lib/payroll/payroll_engine.js` (nama input/output dalam Bahasa Melayu). Agregasi bulanan: `month.js` (fungsi tulen, tiada Supabase).
- Ujian: `node src/lib/payroll/month.test.js`, `node src/lib/payroll/meal.test.js`, `node src/lib/payroll/meal_ledger.test.js`, `node src/lib/hr/contracts.test.js`, `node src/lib/hr/discipline.test.js`, `node src/lib/hr/letters.test.js`, `node src/lib/hr/contractLetters.test.js`, `node src/lib/hr/letterPrint.test.js` dan `node supabase/functions/payroll-gxbank-ingest/parse.test.js`. Jalankan selepas ubah logik pengiraan, dan tambah ujian untuk peraturan baru.

## Cara kerja
- Perubahan kod & database dibuat dari PC Paan guna Claude Code supaya live & local selari.
- Sebelum ubah database, semak schema **live** di Supabase (`uazvibzsttcazxdbzlwr`). Jangan agak.
- Perubahan schema → buat sebagai migration dalam `supabase/migrations/`. Semak dulu migration sedia ada sebelum tambah.
- **Jangan guna `supabase db push` / `migration up` / `migration repair`.** Rekod migration di live (`supabase_migrations`) tak sepadan dengan nama fail repo (versi live = masa apply; 3 fail di sini, `ot_by_working_hours`, `meal_benefit`, `payroll_meal_ledger`, tiada versi sepadan di live walaupun SQL-nya dah di-apply). Push akan gagal atau (selepas `repair`) cuba jalankan semula ketiga-tiganya. Apply migration secara manual satu-satu (SQL Editor / MCP `apply_migration`) selepas Paan setuju.
- Semua table baru wajib prefix `payroll_`, RLS enabled dengan `public.is_admin()`, dan `revoke all ... from anon`.
- Bila tambah/ubah table atau function → kemas kini `SYSTEM_MAP.md` (dan ingatkan Paan salin ke repo workshop).
- Bahasa UI: label app payroll sekarang dalam Bahasa Inggeris, manakala nama dalam enjin dalam Bahasa Melayu. Jangan tukar bahasa UI tanpa arahan Paan.
