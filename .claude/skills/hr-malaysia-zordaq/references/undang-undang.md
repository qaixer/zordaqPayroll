# Rujukan undang-undang pekerjaan (Semenanjung Malaysia)

Disemak 7 Dis 2026; item `[PERLU SEMAK]` disemak semula 17 Dis 2026. Status: `[DISAHKAN]` teks akta / agensi rasmi, `[SUMBER SEKUNDER]` firma guaman / vendor HR, `[PERLU SEMAK]` belum disahkan.
Angka yang boleh berubah mesti disemak semula sebelum digunakan.

## 1. Akta Kerja 1955 (pindaan 2022)

- **Liputan**: semua pekerja di bawah kontrak perkhidmatan. Pekerja bukan manual bergaji > RM4,000 dikecualikan dari peruntukan OT, kerja hari rehat & cuti umum, elaun syif, dan faedah penamatan/pemberhentian (Jadual Pertama). `[SUMBER SEKUNDER]` Selari dengan `HAD_KELAYAKAN_OT_RM` dalam enjin payroll.
- **Kontrak bertulis (s10)**: wajib untuk kontrak > 1 bulan, mesti ada cara penamatan. `[SUMBER SEKUNDER]`
- **Notis penamatan (s12)** jika kontrak tidak nyatakan: 4 minggu (< 2 tahun), 6 minggu (2 – < 5 tahun), 8 minggu (≥ 5 tahun). Notis sama untuk kedua-dua pihak. `[SUMBER SEKUNDER]`
- **Waktu kerja (s60A)**: maks 45 jam seminggu; rehat ≥ 30 min selepas 5 jam berturut-turut. `[SUMBER SEKUNDER]`
- **Had OT**: 104 jam sebulan (Peraturan Kerja (Had Kerja Lebih Masa) 1980). `[SUMBER SEKUNDER]`
- **Kadar OT & hari rehat / cuti umum**: *Pembetulan kepada sample.* Bukan sekadar "2x hari rehat":
  - Hari biasa: OT ≥ 1.5x kadar sejam.
  - Hari rehat (s60(3)): kerja ≤ separuh jam normal = gaji ½ hari; lebih separuh hingga jam normal = gaji 1 hari; OT melebihi jam normal = 2x kadar sejam.
  - Cuti umum (s60D(3)): 2x gaji sehari (selain gaji cuti umum); OT melebihi jam normal = 3x kadar sejam.
  - Semua ini sudah dalam enjin payroll Zordaq. `[SUMBER SEKUNDER]`
- **Cuti tahunan (s60E)**: 8 hari (< 2 tahun), 12 hari (2 – < 5), 16 hari (≥ 5). Prorata jika < 12 bulan. `[SUMBER SEKUNDER]`
- **Cuti sakit (s60F)**: 14 / 18 / 22 hari (tanpa hospitalisasi) **dan** 60 hari setahun jika perlu dimasukkan ke hospital. Selepas pindaan 2022, proviso "jumlah 60 hari agregat" dipadam, jadi kedua-duanya berasingan. Jika doktor sahkan perlu masuk hospital tapi tidak dimasukkan, dikira sebagai hospitalisasi. `[DISAHKAN]` (teks s60F, lawplayer.com/my/article/act-265/s-60F; pelim.my)
- **Cuti umum (s60D)**: 11 hari setahun, 5 wajib: Hari Kebangsaan, Hari Keputeraan YDPA, Hari Keputeraan Sultan Johor (untuk Zordaq), Hari Pekerja, Hari Malaysia. `[SUMBER SEKUNDER]`
- **Cuti bersalin (s37)**: 98 hari berturut-turut; perlindungan dari penamatan (s41A). `[SUMBER SEKUNDER]`
- **Cuti paterniti (s60FA)**: 7 hari berturut-turut, lelaki berkahwin, berkhidmat ≥ 12 bulan, hingga 5 kelahiran, notis ≥ 30 hari sebelum atau seawal mungkin selepas kelahiran. `[SUMBER SEKUNDER]`
- **FWA (s60P–60Q)**: permohonan bertulis; majikan jawab bertulis (lulus/tolak + sebab) dalam 60 hari. `[SUMBER SEKUNDER]`
- **Bayaran gaji (s19)**: selewat-lewatnya hari ke-7 selepas tamat tempoh gaji. Zordaq bayar 28hb bulan yang sama, jadi patuh. `[SUMBER SEKUNDER]`
- **Gangguan seksual (s81H)**: notis kesedaran mesti dipamerkan. `[SUMBER SEKUNDER]`
- **Tatatertib (s14)**: selepas siasatan, boleh pecat tanpa notis, turun pangkat, atau hukuman lebih ringan (termasuk gantung tanpa gaji ≤ 2 minggu). Gantung semasa siasatan ≤ 2 minggu dengan ≥ separuh gaji; dikembalikan jika tidak bersalah. `[DISAHKAN]` teks s14(1)(c) & s14(2), Akta 265 "as at 1 August 2023" (https://www.investmalaysia.gov.my/media/felj30g0/employment-act-1955.pdf), disemak 17 Dis 2026. Sistem: `payroll_hr_case_events` tolak gantung > 14 hari sejenis per kes dan gantung siasatan < 50% gaji.
- **Tidak hadir (s15(2))**: tidak hadir > 2 hari bekerja berturut-turut tanpa kebenaran / alasan munasabah = dianggap pecah kontrak. `[SUMBER SEKUNDER]`
- **Faedah penamatan & pemberhentian (Peraturan 1980)**: untuk pekerja ≥ 12 bulan khidmat berterusan. Kontrak tempoh tetap **tulen** yang tamat dengan sendirinya: lazimnya **tidak** layak faedah penamatan (Mahkamah Tinggi pernah putuskan begitu). Tetapi jika kontrak itu "palsu" (lihat `kontrak-dan-intern.md`), tidak sambung boleh dianggap pemecatan dan faedah serta tuntutan s20 IRA boleh timbul. `[SUMBER SEKUNDER]` (Zul Rafique & Partners; NZSK Legal; MECA)
- Nota: ada dakwaan di forum HR bahawa mulai 1 Jan 2027 pekerja perlu 6 bulan (bukan 2 tahun) untuk tuntut pemecatan tidak adil. Itu undang-undang **UK**, bukan Malaysia. IRA 1967 tiada tempoh kelayakan minimum.

## 2. Gaji minimum

- **RM1,700 sebulan**, berkuat kuasa penuh 1 Ogos 2025 untuk semua majikan (Perintah Gaji Minimum 2024). `[DISAHKAN]` (malaysiamadani.gov.my, mohr.gov.my)
- **Belanjawan 2027 (9 Okt 2026)** umum naik ke **RM2,000 mulai Jun 2027**, dengan pengecualian/fasa untuk PMKS. Pengecualian yang diumumkan: **PMKS dengan hasil jualan tahunan bawah RM50 juta dikecualikan** dan kekal wajib bayar minimum RM1,700. Tiada tarikh tamat pengecualian diumumkan. `[SUMBER SEKUNDER]` (Maukerja 3 Nov 2026, EuroCham, CIAST). Perintah Gaji Minimum baharu **belum diwartakan** setakat awal Nov 2026, jadi syarat tepat (takrif PMKS, bukti hasil jualan) masih boleh berubah. **Kesan Zordaq**: hampir pasti dalam kategori PMKS, jadi minimum kekal RM1,700 selepas Jun 2027, tertakluk kepada warta. Semak gajiminimum.mohr.gov.my bila diwartakan.
- *Tiada dalam sample asal.*

## 3. Caruman & cukai

- **KWSP**: wajib untuk pekerja warganegara. Pekerja asing dengan pasport & permit sah: **2% majikan + 2% pekerja** mulai gaji Oktober 2025. `[SUMBER SEKUNDER]` (kenyataan media KWSP 1 Okt 2025, via arkib). *Tiada dalam sample asal.* Enjin payroll sekarang hanya kira warganegara (`payroll_engine.js`), jadi jika Zordaq ambil pekerja asing, enjin perlu dikemas kini.
- **PERKESO & SIP**: Akta 4 dan Akta 800. Jadual dalam `jadual_perkeso_sip.js` (disahkan Paan 6 Dis 2026).
- **LHDN** `[DISAHKAN]` (hasil.gov.my, Navigasi HASiL 2026):
  - **CP22**: dalam 30 hari dari tarikh pekerja mula bekerja, melalui MyTax > e-CP22.
  - **CP22A**: sekurang-kurangnya 30 hari sebelum tarikh pekerja berhenti, atau dalam 30 hari selepas dimaklumkan kematian. Wajib dalam talian (MyTax > e-SPC) sejak 1 Jan 2024.
  - **Borang E + CP8D**: sebelum atau pada 31 Mac tahun berikutnya (MyTax > e-E).
  - **Borang EA** kepada pekerja: sebelum 28/29 Februari (s83(1A) Akta Cukai Pendapatan). `[SUMBER SEKUNDER]`
  - Nota: kontrak tamat juga ialah "berhenti kerja". Rancang CP22A ≥ 30 hari sebelum tarikh tamat kontrak yang tidak disambung.
- **HRD Corp** `[DISAHKAN]` (hrdcorp.gov.my/faq): wajib daftar jika **≥ 10 pekerja warganegara** dalam sektor yang diliputi; **5–9 pekerja = pilihan**. Levi 1% (wajib) atau 0.5% (pilihan) daripada gaji bulanan + elaun tetap. Sektor "Perdagangan Borong & Runcit; **Pembaikan Kenderaan Bermotor** dan Motosikal" diliputi sejak perluasan Akta PSMB 2021 `[SUMBER SEKUNDER]` (laporan tahunan HRD Corp 2021/2023; senarai rasmi dalam Warta Perintah Pindaan Jadual Pertama 2021). **Kesan Zordaq**: bergantung bilangan staff warganegara. Paan perlu sahkan jumlah staff.

## 4. Undang-undang lain

- **Akta Perhubungan Perusahaan 1967 (s20)**: pekerja boleh buat representasi pemecatan tidak adil. Majikan mesti tunjuk sebab adil dan proses adil. Juga terpakai bila kontrak tempoh tetap "palsu" tidak disambung (lihat `kontrak-dan-intern.md`).
- **OSHA 1994 (pindaan 2022)**: penilaian risiko, penyelaras keselamatan ikut saiz. Relevan untuk bengkel (lif kenderaan, bahan kimia).
- **PDPA 2010 (pindaan 2024)**: notis privasi, persetujuan, akses terhad. `[SUMBER SEKUNDER]` (DLA Piper Mac 2025, Lexology, Tay & Partners 2026):
  - **DPO** wajib hanya jika proses data > 20,000 orang, data sensitif > 10,000 orang, atau pemantauan sistematik. **Zordaq tidak capai ambang ini** (data staff + pelanggan bengkel jauh lebih kecil), tapi tetap perlu tetapkan siapa bertanggungjawab.
  - **Notifikasi pelanggaran data** kepada Pesuruhjaya dalam **72 jam** jika pelanggaran menyebabkan atau mungkin menyebabkan kemudaratan ketara. Ini terpakai kepada semua pengawal data, termasuk SME. Contoh: IC/akaun bank staff bocor dari Supabase.

## Ringkasan semakan sample Paan

| Perkara dalam sample | Keputusan |
|---|---|
| Cuti sakit 60 hari hospitalisasi berasingan | Betul (disahkan teks s60F selepas pindaan 2022) |
| OT 2.0x hari rehat / 3.0x cuti umum | Terlalu ringkas. Dibetulkan di atas |
| Gaji dibayar hari ke-7 bulan berikutnya (dalam templat) | Itu had undang-undang. Zordaq bayar 28hb; templat dikemas kini |
| Contoh waktu kerja Isnin–Jumaat (templat) | Ditukar ke Isnin–Sabtu 9 pagi–6 petang |
| Gaji minimum | Tiada. Ditambah |
| KWSP pekerja asing 2% | Tiada. Ditambah |
| Pekerja kontrak, sambung kontrak, intern | Tiada. Ditambah dalam fail berasingan |
| Faedah penamatan | Disemak: kontrak tulen yang tamat lazimnya tiada faedah |
