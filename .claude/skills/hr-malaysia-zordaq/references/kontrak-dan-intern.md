# Pekerja kontrak, sambung kontrak dan pelajar latihan industri

Disemak 7 Dis 2026; item `[PERLU SEMAK]` disemak semula 17 Dis 2026. Status sama seperti `undang-undang.md`.

## A. Pekerja kontrak (tempoh tetap)

**Fakta utama**
- Pekerja kontrak tetap seorang **pekerja** di bawah kontrak perkhidmatan. Semua hak Akta Kerja terpakai: cuti tahunan & sakit (prorata), cuti umum, OT (ikut kelayakan), KWSP, PERKESO, SIP, PCB, slip gaji. `[SUMBER SEKUNDER]`
- Kontrak > 1 bulan mesti bertulis (s10).
- Kontrak tempoh tetap yang **tulen** tamat sendiri pada tarikh tamat, bukan pemecatan. Tetapi Mahkamah Perusahaan akan lihat hakikat sebenar, bukan label. `[SUMBER SEKUNDER]` (TSL Legal, Mei 2025)
- Kes rujukan: *M Vasagam Muthusamy v Kesatuan Pekerja-Pekerja Resorts World* [2003] 5 CLJ 448; *Ahmad Zahri Mirza Abdul Hamid v AIMS Cyberjaya Sdn Bhd* [2020] 6 CLJ 557 (Mahkamah Persekutuan).

**Tanda kontrak "palsu" (dianggap pekerja tetap, tidak sambung = pemecatan bawah s20 IRA)**
1. Disambung berulang kali tanpa sela dan tanpa pekerja memohon.
2. Kerja itu kerja teras dan berterusan bengkel (contoh mekanik, service advisor), bukan projek / musim / ganti sementara.
3. Pekerja dibiar terus bekerja selepas kontrak tamat tanpa dokumen baru.
4. Ada janji atau jangkaan munasabah akan disambung.
5. Tidak sambung digunakan untuk elak isu prestasi atau disiplin.

**Bila sesuai guna kontrak di Zordaq**
- Keperluan sementara yang jelas: ganti staff cuti bersalin, projek tertentu, musim sibuk (contoh sebelum raya), pekerja asing ikut tempoh permit.
- Kalau sebab sebenar ialah "nak cuba dulu", guna **tempoh percubaan** untuk jawatan tetap, bukan kontrak.

**Data yang perlu direkod (cadangan `payroll_hr_contracts`)**
- staff_id, jenis (`permanent` / `fixed_term` / `intern`), tarikh mula, tarikh tamat, sebab tempoh tetap (wajib untuk `fixed_term`), tempoh notis, gaji pada kontrak, no. kontrak sebelum (untuk rantaian sambungan), status (`draft`, `active`, `renewed`, `expired`, `terminated`), dokumen bertandatangan, keputusan sambung + sebab + siapa + bila.

**Peraturan validasi**
- `fixed_term` mesti ada tarikh tamat > tarikh mula dan sebab.
- Tiada dua kontrak aktif bertindih untuk staff yang sama.
- Amaran bila sambungan ke-3 atau jumlah tempoh > 2 tahun untuk kerja teras: risiko dianggap tetap. (Ambang ini **cadangan dalaman**, bukan had undang-undang.)

## B. Sambung kontrak (aliran)

1. **60 hari sebelum tamat**: sistem beri peringatan kepada admin.
2. Semak prestasi, kehadiran (dari `attendance`), rekod tatatertib.
3. **Keputusan bertulis** direkod: sambung / tidak sambung / tukar ke tetap, dengan sebab.
4. **≥ 30 hari sebelum tamat**: keluarkan Surat Sambung Kontrak atau Surat Makluman Kontrak Tamat. (30 hari ialah amalan baik, bukan had berkanun, kecuali kontrak tetapkan lain.)
5. Surat sambungan mesti **ditandatangani sebelum tarikh tamat**. Jangan biar staff bekerja tanpa kontrak.
6. Sambung tanpa sela: **jangan ubah `payroll_employees.date_joined`**. Tempoh perkhidmatan berterusan untuk had cuti (s60E kira "perkhidmatan berterusan"). Akta tidak beri takrif jelas untuk sela antara kontrak, jadi **elakkan sela langsung**. Sela pendek yang disengajakan untuk "putuskan" khidmat juga dilihat mahkamah sebagai tanda kontrak palsu. `[ANDAIAN]` belum ada sumber rasmi; sahkan dengan JTK jika ada kes sela.
7. Tidak sambung: set `date_left` = tarikh tamat; selesaikan gaji akhir, baki AL tunai (`baki_cuti_tahunan_tunai`), pulang aset, CP22A jika berkenaan.
8. Kalau sudah disambung beberapa kali untuk kerja teras dan Paan mahu tidak sambung: **rujuk JTK / peguam dulu**.

## C. Pelajar latihan industri (intern)

**Fakta utama**
- Intern tulen (pelajar dalam latihan berstruktur sebagai sebahagian pengajian) **lazimnya bukan pekerja** di bawah Akta Kerja. Gaji minimum dan caruman wajib tidak terpakai dengan cara yang sama. `[SUMBER SEKUNDER]` (MySyarikat Okt 2025, Pandahrms Nov 2026)
- Tetapi jika "intern" sebenarnya buat kerja staff biasa di bawah kawalan sama seperti staff, JTK / mahkamah boleh anggap dia **pekerja**. Ujian = hakikat sebenar, bukan label.
- **KWSP**: tidak wajib untuk intern tulen; boleh sukarela. `[SUMBER SEKUNDER]`
- **PERKESO**: masih **tidak dapat disahkan** dari laman rasmi PERKESO (17 Dis 2026). Sumber sekunder bercanggah: MySyarikat kata tidak wajib, Pandahrms kata boleh dilindungi Skim Bencana Pekerjaan dan suruh sahkan dengan PERKESO. Faktor penting: jika intern sebenarnya buat kerja staff, dia dianggap pekerja dan caruman Akta 4 jadi wajib. **Cadangan: telefon PERKESO Johor Bahru untuk jawapan bertulis**, dan sementara itu ada perlindungan kemalangan (PERKESO atau insurans) kerana bengkel berisiko tinggi. `[PERLU SEMAK]`
- **Kontrak perantisan** (pindaan 2022) ialah benda lain: kontrak bertulis 6–24 bulan untuk belajar pertukangan. Jangan keliru dengan latihan industri pelajar. `[SUMBER SEKUNDER]` (Skrine, Dis 2022)
- **SIP**: tidak terpakai.
- **Cukai**: elaun intern ialah pendapatan penggajian. Intern yang dibayar elaun **wajib diberi Borang EA** (walaupun tiada cukai kena bayar) dan **diisytihar dalam Borang E / CP8D**. Panduan Borang E LHDN menyenaraikan intern bersama pekerja sepenuh masa, separuh masa dan kontrak. PCB hanya dipotong jika pendapatan cukup tinggi. `[SUMBER SEKUNDER]` (Pandahrms 6 Dis 2026, rujuk s83(1A) ACP 1967 & panduan Borang E LHDN). **Kesan sistem**: modul laporan EA/Borang E payroll mesti termasuk intern.
- **Elaun**: tiada minimum berkanun untuk intern tulen. Untuk potongan cukai dua kali di bawah **MySIP (TalentCorp)**: minimum RM600 (ijazah/sijil profesional) atau RM500 (diploma/SKM), tempoh ≥ 10 minggu, pelajar warganegara, perlu Surat Sokongan TalentCorp. `[SUMBER SEKUNDER]` (Pandahrms Nov 2026) Sahkan di talentcorp.com.my sebelum guna.
- Insentif lain: Skim Latihan Industri HRD Corp, elaun hingga RM500 sebulan untuk majikan berdaftar HRD Corp. `[SUMBER SEKUNDER]` (malaysia.gov.my)

**Amalan Zordaq yang dicadangkan**
1. Wajib ada surat dari institusi + **Perjanjian Latihan Industri** bertulis (templat dalam `templat-surat.md`).
2. Nyatakan: ini latihan, bukan kontrak perkhidmatan; tempoh; hari & jam; elaun & tarikh bayar; objektif pembelajaran & penyelia; keselamatan bengkel (PPE, larangan kendali lif / kerja berisiko tanpa penyelia); kerahsiaan; cuti; cara tamatkan; perlindungan PERKESO/insurans.
3. Jam latihan ikut waktu bengkel, tiada OT (`layak_ot = false`). Jangan guna intern untuk isi kekosongan staff tetap.
4. Rekod penilaian / logbook untuk institusi.
5. Bila tamat: surat pengesahan latihan / sijil.

**Kesan sistem (bincang dengan Paan sebelum bina)**
- Elaun intern dibayar melalui run payroll atau berasingan? Jika melalui payroll: `epf_eligible`, `eis_eligible` = false, PERKESO ikut keputusan di atas, dan enjin tidak boleh guna semakan gaji minimum ke atas intern.
- Intern perlu clock-in? Akaun `profiles` akan cipta baki AL/MC automatik di workshop. Mungkin perlu jenis staff `intern` di workshop, iaitu perubahan repo workshop.
- Intern diserap jadi staff: buat rekod kontrak baru (`permanent` + percubaan). Tentukan `date_joined` = tarikh mula kerja, bukan tarikh mula latihan (kecuali Paan putuskan lain).
