---
name: hr-malaysia-zordaq
description: Peraturan HR Malaysia (Akta Kerja 1955 pindaan 2022) dan sempadan sistem Zordaq untuk sub-modul HR dalam repo payroll. Guna bila reka, ubah atau semak ciri HR (rekod pekerja, kontrak, sambung kontrak, pelajar latihan industri, percubaan, tatatertib, penamatan, surat HR) atau bila Paan tanya soalan undang-undang pekerja.
---

# HR Malaysia untuk Zordaq Motorsports JB

Skill ini untuk sub-modul **HR di bawah modul payroll** (repo `zordaq-payroll`).
Bengkel di Skudai, Johor, jadi **Akta Kerja 1955 (Semenanjung)** terpakai. Bukan Ordinan Buruh Sabah/Sarawak.

> **Nota (17 Dis 2026):** `references/aliran-hr.md` dan `references/templat-surat.md` sudah ada dalam repo. HR Fasa 2 (tatatertib, dokumen, audit) dibina ikut `aliran-hr.md` bahagian 2. HR Fasa 3 (18 Dis 2026): jana surat dari templat (show cause, amaran, notis DI, keputusan DI, penamatan; `templat-surat.md` bahagian 11–13) dan potongan gantung kerja s14 dalam enjin gaji (lihat CLAUDE.md payroll).

## Cara guna (ikut turutan)

1. **Kenal pasti jenis orang dulu**: pekerja tetap, pekerja kontrak (tempoh tetap), atau pelajar latihan industri (intern). Peraturan berbeza. Lihat `references/kontrak-dan-intern.md`.
2. **Semak fakta undang-undang** dalam `references/undang-undang.md`. Setiap fakta ada status:
   - `[DISAHKAN]` disemak dengan teks akta / agensi rasmi.
   - `[SUMBER SEKUNDER]` dari firma guaman / vendor HR, belum dari agensi. Sebut begitu kepada Paan.
   - `[ANDAIAN]` amalan selamat tanpa sumber rasmi.
   - `[PERLU SEMAK]` belum disahkan. Jangan guna untuk kiraan atau surat tanpa semak sumber rasmi dulu.
   Angka yang berubah (gaji minimum, kadar caruman, ambang HRD Corp, elaun MySIP) **mesti disemak semula dari sumber rasmi setiap kali digunakan**, bukan dari ingatan atau fail ini.
3. **Ikut aliran kerja** dalam `references/aliran-hr.md` (kitaran hayat, kontrak, intern, tatatertib).
4. **Surat HR** guna templat dalam `references/templat-surat.md`. Isi data Zordaq dari `payroll_company`. Jangan reka nombor pendaftaran, alamat atau nama penandatangan.
5. **Sebelum ubah DB atau kod**, ikut bahagian "Sempadan sistem" di bawah.

## Fakta Zordaq yang dah ditetapkan (dari CLAUDE.md payroll)

- Waktu kerja 09:00–18:00, rehat 60 min, 6 hari seminggu, Ahad hari rehat. Jam normal 7.5 jam/hari (45 jam/minggu).
- Gaji dibayar **28hb bulan gaji yang sama** (lebih awal dari had berkanun hari ke-7 bulan berikutnya). Templat surat mesti tulis amalan Zordaq ini, bukan "hari ke-7".
- OT, kelayakan OT (`layak_ot` + had RM4,000 / pekerja manual), KWSP/PERKESO/SIP/PCB sudah dikira oleh enjin payroll. HR **tidak** kira semula. Untuk logik gaji guna skill `malaysia-payroll-jtk`.
- Cuti MC/AL/UPL diurus **module workshop** (`leave_requests`, `leave_balances`). Tiada carry forward AL. HR hanya baca.
- Run gaji `finalised` dikunci. Jangan cadang bypass.

## Sempadan sistem (WAJIB)

- Table HR baru: prefix **`payroll_hr_`** (contoh `payroll_hr_contracts`, `payroll_hr_cases`, `payroll_hr_documents`), RLS `public.is_admin()`, `revoke all ... from anon`, migration dalam `supabase/migrations/`, kemas kini `SYSTEM_MAP.md` di kedua-dua repo.
- **Baca sahaja**: `profiles`, `attendance`, `leave_requests`, `leave_balances`. Kalau HR perlukan jenis cuti baru (bersalin, paterniti, hospitalisasi, FWA) atau kolum baru di table workshop: **berhenti dan beritahu Paan**. Perubahan itu dibuat di repo workshop.
- `payroll_employees.date_joined` / `date_left` dibaca dan **ditulis** oleh workshop untuk kira had & prorata cuti. Peraturan:
  - Sambung kontrak tanpa sela: **jangan ubah `date_joined`**. Perkhidmatan berterusan.
  - Intern yang diserap jadi pekerja: tentukan dengan Paan sama ada `date_joined` = tarikh mula kerja (bukan tarikh mula latihan).
  - Kontrak tamat tanpa sambung: set `date_left` = tarikh tamat kontrak.
- `payroll_employees.employment_type` sekarang hanya `full_time`/`part_time` (check constraint). Tambah `contract`/`intern` = migration payroll + semak enjin & UI. Workshop tidak baca kolum ini (disemak 7 Dis 2026).
- Intern yang diberi akaun `profiles` untuk clock-in akan dapat baki AL/MC automatik dari workshop (`ensure_leave_balances`). Bincang dengan Paan sebelum cipta akaun intern.
- Data sensitif (IC, bank, rekod perubatan, kes tatatertib): admin sahaja, jangan log ke console, ikut PDPA 2010. Fail tatatertib dan dokumen perubatan simpan dalam bucket private.

## Peraturan menjawab

- Bezakan: fakta disahkan, sumber sekunder, andaian. Beri pautan sumber.
- Kes berisiko tinggi (pemecatan, siasatan dalaman, tidak sambung kontrak selepas banyak kali sambung, pemberhentian, gangguan seksual): beri langkah proses dan **cadang Paan rujuk JTK / peguam** sebelum surat dikeluarkan.
- Jangan tulis surat penamatan yang sebabnya tidak disokong rekod dalam sistem.
