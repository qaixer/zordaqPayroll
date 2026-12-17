# Aliran kerja HR & proses tatatertib

Asal dari sample Paan (HR Flows and Disciplinary), dengan nota Zordaq. Aliran kontrak & intern ada dalam `kontrak-dan-intern.md`.

## Nota Zordaq
- Langkah 4 (cuti & kehadiran) dibuat di **module workshop**. HR hanya baca `attendance` / `leave_requests` sebagai bukti (contoh kes lewat atau AWOL).
- Langkah 5 (gaji) dibuat oleh **run payroll**. Gaji Zordaq dibayar 28hb bulan yang sama.
- Langkah 6 (keluar): set `payroll_employees.date_left` (workshop guna untuk prorata cuti), bayar baki AL melalui `baki_cuti_tahunan_tunai`, nyahaktif akaun `profiles` (perubahan SHARED, beritahu Paan).
- Setiap langkah tatatertib mesti ada rekod bertarikh dalam sistem (cadangan `payroll_hr_cases` + `payroll_hr_case_events`), dokumen dalam bucket private, dan audit log.
- Bukti kehadiran untuk kes lewat: guna rekod `attendance` (clock-in vs `work_start` 09:00), bukan ingatan.


---

## 1. Aliran Kitaran Hayat Pekerja (*Employee Lifecycle Flow*)

1. **Pengambilan & Tawaran (*Recruitment & Offer*):** Permintaan jawatan diluluskan -> temu duga & penilaian objektif -> pengeluaran Surat Tawaran Kerja bertulis -> penerimaan bertulis sebelum/pada Hari 1.
2. **Kemasukan (*Onboarding*):** Pengumpulan dokumen peribadi & statutori -> Borang Persetujuan PDPA -> pendaftaran KWSP/PERKESO/SIP/LHDN (Borang CP22 jika berkaitan) -> taklimat Buku Panduan Pekerja & Dasar Gangguan Seksual.
3. **Tempoh Percubaan (*Probation*):** Penetapan sasaran awal (30/60/90 hari) -> semakan prestasi berkala -> penilaian formal 2–4 minggu sebelum tamat -> keputusan bertulis sebelum tarikh luput (**Pengesahan**, **Lanjutan Percubaan**, atau **Penamatan Tidak Disahkan**).
4. **Operasi Harian, Cuti & FWA:** Rekod kehadiran & OT (pantau had 104 jam/bulan) -> kelulusan cuti tahunan/MC/bersalin/paterniti -> permohonan FWA bertulis dengan jawapan bertulis majikan dalam tempoh **60 hari**.
5. **Penggajian & Serahan Statutori:** Tutup data bulanan -> pengiraan gaji, elaun, OT, dan potongan sah -> bayaran gaji selewat-lewatnya **hari ke-7** bulan berikutnya bersama slip gaji -> caruman KWSP, PERKESO, SIP, PCB, dan HRD Corp mengikut jadual.
6. **Penamatan & Keluar (*Offboarding*):** Pengesahan notis atau sebab penamatan -> serahan aset syarikat & pembatalan akses sistem -> semakan CP22A jika berkaitan -> penyelesaian gaji akhir & baki cuti -> temu duga keluar dan sijil perkhidmatan.

---

## 2. Aliran Tindakan Tatatertib & Prestasi (*Due Process*)

Dalam pertikaian penamatan perkhidmatan (seperti di bawah **Akta Perhubungan Perusahaan 1967**), majikan perlu menunjukkan alasan yang sah dan munasabah (*just cause and excuse*) serta proses yang adil.

### A. Salahlaku Ringan (*Minor Misconduct*)
*Contoh:* Lewat berulang kali pada tahap ringan, ketidakpatuhan kecil kepada SOP, atau pelanggaran etika pakaian yang tidak menjejaskan keselamatan/integriti secara serius.
1. Siasatan fakta awal dan semakan rekod kehadiran/prestasi.
2. Kaunseling atau amaran lisan berdokumen (catat tarikh, isu, dan nasihat dalam nota kaunseling).
3. **Surat Amaran Pertama** (jika berulang).
4. **Surat Amaran Kedua** (jika masih berulang).
5. **Surat Amaran Terakhir** dengan tempoh pemantauan yang jelas (lazimnya 6–12 bulan). Jika kesalahan berulang selepas Amaran Terakhir, naik taraf ke proses salahlaku berat.

### B. Salahlaku Berat (*Gross Misconduct*)
*Contoh:* Kecurian, penipuan, pemalsuan MC atau dokumen, keganasan, gangguan seksual, ingkar arahan sah secara serius, atau pendedahan maklumat sulit.
1. **Siasatan Awal:** Kumpulkan bukti, dokumen, dan pernyataan awal tanpa membuat kesimpulan pramatang.
2. **Penggantungan Pilihan (Seksyen 14(2)):** Jika perlu untuk kelancaran siasatan, majikan boleh menggantung pekerja sehingga maksimum **2 minggu** dengan bayaran sekurang-kurangnya **separuh gaji** (bayaran ditahan perlu dikembalikan jika pekerja tidak didapati bersalah atas salahlaku tersebut).
3. **Surat Tunjuk Sebab (*Show Cause Letter*):** Nyatakan tuduhan dengan jelas (tarikh, masa, tempat, fakta ringkas) dan beri tempoh munasabah (lazimnya 3–7 hari bekerja) untuk jawapan bertulis.
4. **Siasatan Dalaman (*Domestic Inquiry* / DI):** Jika jawapan tidak memuaskan atau fakta masih dipertikaikan, keluarkan Notis Siasatan Dalaman (lazimnya 5–7 hari bekerja sebelum tarikh prosiding). Jalankan prosiding di hadapan panel bebas (tidak terlibat dalam siasatan/tuduhan) dengan peluang pekerja mengemukakan penjelasan/bukti.
5. **Keputusan & Hukuman (Seksyen 14(1)):** Berdasarkan dapatan DI, majikan boleh:
   * memecat tanpa notis,
   * menurunkan pangkat,
   * mengenakan hukuman lebih ringan yang sesuai (termasuk penggantungan tanpa gaji sehingga maksimum 2 minggu), atau
   * membebaskan/menggugurkan tuduhan.
6. Keluarkan surat keputusan bertulis yang jelas dan terperinci.

### C. Prestasi Kerja Rendah (*Poor Performance*)
*Berbeza daripada salahlaku:* Prestasi rendah merujuk kepada ketidakupayaan memenuhi standard/KPI kerja walaupun cuba dilaksanakan.
1. Maklumkan jurang prestasi secara objektif dan berkala.
2. Tetapkan **Pelan Peningkatan Prestasi (PIP)** dengan sasaran yang jelas, tempoh munasabah (contohnya 30–90 hari), dan sokongan/bimbingan yang direkodkan.
3. Jalankan semakan berkala dan penilaian akhir PIP.
4. Jika prestasi masih gagal mencapai tahap yang ditetapkan walaupun selepas PIP dan bimbingan yang wajar, laksanakan penamatan dengan **notis kontrak** (atau bayaran ganti notis), bukan pemecatan serta-merta tanpa notis atas dasar salahlaku.

### D. Tidak Hadir Tanpa Kebenaran / AWOL (Seksyen 15(2))
*Apabila pekerja tidak hadir bekerja melebihi **2 hari bekerja berturut-turut** tanpa cuti yang diluluskan atau alasan munasabah:*
1. Cuba hubungi pekerja (dan waris kecemasan jika perlu) serta rekod semua percubaan komunikasi.
2. Keluarkan **Notis Ketidakhadiran / Tunjuk Sebab** melalui saluran rasmi (contohnya Pos Berdaftar AR ke alamat terakhir dan e-mel/mesej rasmi) dengan tempoh jawapan yang munasabah.
3. Jika pekerja gagal hadir atau gagal memberikan alasan munasabah/bukti sah dalam tempoh ditetapkan, keluarkan **Surat Pengesahan Penamatan** atas pelanggaran kontrak di bawah Seksyen 15(2).