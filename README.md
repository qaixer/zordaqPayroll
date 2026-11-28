# Zordaq Payroll

Sistem payroll untuk Zordaq Motorsports JB di `https://payroll.zordaqjb.my`. Admin sahaja.

- Berkongsi projek Supabase yang sama dengan app workshop (`uazvibzsttcazxdbzlwr`): Auth users, `profiles`, `attendance`, `leave_requests`.
- Session login berasingan dari workshop (storage key `zordaq-payroll-auth`, dan setiap subdomain menyimpan session sendiri).
- Hanya akaun `profiles.role = 'admin'` yang aktif boleh masuk. Sesiapa yang lain terus dilog keluar. Semua jadual payroll mesti guna RLS `public.is_admin()`.

## Jalankan di komputer

1. `npm install`
2. Salin `.env.example` ke `.env.local`
3. `npm run dev`, kemudian buka http://localhost:5180

## Fasa

1. Asas: login admin, Vercel project, subdomain (siap)
2. Profil gaji staf
3. Larian gaji bulanan: OT dari attendance, potongan UPL, KWSP, PERKESO, SIP
4. PCB/MTD, slip gaji PDF, laporan berkanun
