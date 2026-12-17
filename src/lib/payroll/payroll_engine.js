// Enjin Payroll Malaysia (Akta Kerja 1955 & SOP JTK) — versi JavaScript.
// Semua kiraan wang guna decimal.js supaya tiada ralat perpuluhan (0.1 + 0.2).
//
// Guna sebagai modul:
//   import { kiraPayroll, janaSlipTeks } from './payroll_engine.js'
// Guna dari terminal:
//   node payroll_cli.js input.json      (satu objek atau senarai objek pekerja)
//   node payroll_cli.js --contoh
import Decimal from 'decimal.js'
import { JADUAL_PERKESO, JADUAL_SIP, SUMBER_JADUAL_PERKESO, SUMBER_JADUAL_SIP } from './jadual_perkeso_sip.js'
import { kiraPcbLhdn } from './pcb_lhdn.js'

export { JADUAL_PERKESO, JADUAL_SIP }

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP })
const D = (nilai) => new Decimal(nilai)

// ==============================================================================
// 1. KONFIGURASI STATUTORI & JADUAL BERKANUN
// ==============================================================================
export const CONFIG = {
  GAJI_MINIMUM: D('1700.00'),
  HAD_OT_BULANAN_JAM: D('104'),
  HAD_KELAYAKAN_OT_RM: D('4000.00'),
  HAD_POTONGAN_PERATUS: D('0.50'),
  PEMBAHAGI_ORP: D('26'),
  KADAR_KWSP_PEKERJA: D('0.11'), // Kadar standard (< 60 tahun)
  SILING_GAJI_BERINSURANS: D('6000.00'),
  // KWSP majikan: 13% jika gaji <= RM5,000, 12% jika melebihi (pekerja < 60 tahun).
  KADAR_KWSP_MAJIKAN_RENDAH: D('0.13'),
  KADAR_KWSP_MAJIKAN_TINGGI: D('0.12'),
  HAD_KWSP_MAJIKAN_RENDAH: D('5000.00'),
  // Kadar kerja lebih masa hari biasa (Akta Kerja 1955, s.60A(3)(a)).
  KADAR_OT_BIASA: D('1.5'),
  // Kerja biasa pada cuti umum: 2 hari gaji setiap hari (s.60D(3)(a)).
  GANDAAN_HARI_CUTI_UMUM: D('2'),
  // Komponen gaji yang dikenakan caruman. SAHKAN dengan KWSP/PERKESO sebelum produksi.
  KWSP_TERMASUK_OT: false,
  KWSP_TERMASUK_ENCASHMENT_AL: false,
  PERKESO_TERMASUK_OT: true,
  // Tukar kepada false selepas jadual PERKESO/SIP rasmi dimasukkan.
  JADUAL_MASIH_CONTOH: false,
  // Jadual rasmi (jadual_perkeso_sip.js) diguna dan telah disahkan oleh Paan pada 6 Dis 2026.
  // Tukar semula kepada true jika jadual dikemas kini dan belum disemak.
  JADUAL_PERLU_DISAHKAN: false,
}

// Struktur tier: [had_atas_gaji, majikan, pekerja]
// Gantikan dengan jadual rasmi PERKESO (Akta 4) dan SIP (Akta 800) terkini.
export const JADUAL_PERKESO_CONTOH = [
  [D('1700.00'), D('29.65'), D('8.45')],
  [D('1800.00'), D('31.45'), D('8.95')],
  [D('2600.00'), D('45.25'), D('12.95')],
  [D('2700.00'), D('47.05'), D('13.45')],
]

export const JADUAL_SIP_CONTOH = [
  [D('1700.00'), D('3.40'), D('3.40')],
  [D('1800.00'), D('3.60'), D('3.60')],
  [D('2600.00'), D('5.20'), D('5.20')],
  [D('2700.00'), D('5.40'), D('5.40')],
]

// ==============================================================================
// 2. FUNGSI UTILITI & LOOKUP BERKANUN
// ==============================================================================
const SIFAR = D('0.00')
const SERATUS = D('100')
const max = (...nilai) => Decimal.max(...nilai)
const min = (...nilai) => Decimal.min(...nilai)

/** Tukarkan nilai input kepada Decimal dengan selamat. */
export function toDec(nilai, lalai = '0.00') {
  if (nilai === null || nilai === undefined || nilai === '') return D(lalai)
  return D(String(nilai))
}

/** Bundarkan kepada 2 tempat perpuluhan mengikut piawaian kewangan. */
export function bundar(nilai) {
  return D(nilai).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

/** Cari baris jadual berdasarkan had atas julat gaji ("tidak melebihi"). */
function cariBaris(gaji, jadual) {
  return jadual.find((baris) => baris.hadAtas === null || gaji.lte(baris.hadAtas))
}

/**
 * Caruman PERKESO Akta 4. kategori 1 (< 60 tahun) atau 2 (>= 60 tahun).
 * Pulangkan { majikan, pekerjaKeilatan, pekerjaSkbbk, pekerja }.
 */
export function kiraPerkeso(gajiBerinsurans, kategori = 1) {
  if (gajiBerinsurans.lte(SIFAR)) return { majikan: SIFAR, pekerjaKeilatan: SIFAR, pekerjaSkbbk: SIFAR, pekerja: SIFAR }
  const baris = cariBaris(gajiBerinsurans, JADUAL_PERKESO)
  const kat2 = Number(kategori) === 2
  const pekerjaKeilatan = kat2 ? SIFAR : baris.keilatan
  return {
    majikan: kat2 ? baris.majikan2 : baris.majikan1,
    pekerjaKeilatan,
    pekerjaSkbbk: baris.skbbk,
    pekerja: bundar(pekerjaKeilatan.plus(baris.skbbk)),
  }
}

/** Caruman SIP Akta 800. Pulangkan [majikan, pekerja]. */
export function kiraSip(gajiBerinsurans) {
  if (gajiBerinsurans.lte(SIFAR)) return [SIFAR, SIFAR]
  const { caruman } = cariBaris(gajiBerinsurans, JADUAL_SIP)
  return [caruman, caruman]
}

/** Format mata wang wajib: RM X,XXX.XX */
export function formatRm(nilai) {
  const b = bundar(nilai)
  const [ringgit, sen] = b.abs().toFixed(2).split('.')
  const berkoma = ringgit.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${b.isNegative() ? '-' : ''}RM ${berkoma}.${sen}`
}

/** Bundarkan ke atas kepada ringgit penuh seterusnya (amalan Jadual Ketiga KWSP). */
function naikRinggit(nilai) {
  return nilai.toDecimalPlaces(0, Decimal.ROUND_CEIL)
}

/**
 * Had atas julat gaji mengikut Jadual Ketiga KWSP:
 * - sehingga RM5,000: julat RM20
 * - RM5,000.01 hingga RM20,000: julat RM100
 * - melebihi RM20,000: gaji sebenar
 */
function hadAtasJulatKwsp(gaji) {
  if (gaji.lte('20000.00')) {
    const saiz = gaji.lte('5000.00') ? D('20') : D('100')
    return gaji.div(saiz).toDecimalPlaces(0, Decimal.ROUND_CEIL).mul(saiz)
  }
  return gaji
}

/** Pulangkan [majikan, pekerja] bagi pekerja warganegara bawah 60 tahun. */
export function kiraKwsp(gajiKwsp) {
  if (gajiKwsp.lte('10.00')) return [SIFAR, SIFAR]
  const asas = hadAtasJulatKwsp(gajiKwsp)
  const kadarMajikan = gajiKwsp.lte(CONFIG.HAD_KWSP_MAJIKAN_RENDAH) ? CONFIG.KADAR_KWSP_MAJIKAN_RENDAH : CONFIG.KADAR_KWSP_MAJIKAN_TINGGI
  const majikan = naikRinggit(asas.mul(kadarMajikan))
  const pekerja = naikRinggit(asas.mul(CONFIG.KADAR_KWSP_PEKERJA))
  return [bundar(majikan), bundar(pekerja)]
}

// ==============================================================================
// 3. PELARASAN KEHADIRAN, CUTI & KERJA HARI REHAT / CUTI UMUM
// ==============================================================================
/**
 * Pelarasan gaji bulanan. Asas = "wages" bulanan (gaji pokok + elaun tetap, Akta Kerja s2 / s18A),
 * jadi elaun tetap diprorata sekali (keputusan Paan, 17 Dis 2026):
 * - Kemasukan / penamatan pertengahan bulan
 * - Cuti tanpa gaji (UPL)
 * - Tidak hadir tanpa kebenaran (ABSENT, s18A): gaji tidak diperoleh, formula sama dengan UPL,
 *   baris berasingan. Bukan potongan s24.
 * - Hilang bayaran cuti umum (s60D(2)): ORP x hari cuti umum yang ditanda admin. Baris berasingan.
 * - Gantung kerja (s14(2) siasatan / s14(1)(c) hukuman): wages ÷ hari kalendar bulan gantung x hari
 *   x (100% - % dibayar), satu entri per kes (keputusan Paan, 17 Dis 2026). Baris berasingan.
 * - Penukaran baki cuti tahunan kepada wang tunai (berdasarkan ORP)
 */
export function kiraPelarasanKehadiranDanCuti({ wagesBulanan, jumlahHariBulan, orp, hariTidakBekerjaMasukKeluar = 0, hariUpl = SIFAR, hariAbsent = SIFAR, hariCutiUmumHilang = SIFAR, gantung = [], bakiCutiTahunanTunai = SIFAR }) {
  const hariBulan = D(jumlahHariBulan)
  const hariMasukKeluar = D(Math.max(0, hariTidakBekerjaMasukKeluar))
  const upl = max(SIFAR, hariUpl)
  const absent = max(SIFAR, hariAbsent)
  const cutiUmumHilang = max(SIFAR, hariCutiUmumHilang)
  const alTunai = max(SIFAR, bakiCutiTahunanTunai)

  const tolakMasukKeluar = bundar(wagesBulanan.div(hariBulan).mul(hariMasukKeluar))
  const tolakUpl = bundar(wagesBulanan.div(hariBulan).mul(upl))
  const tolakAbsent = bundar(wagesBulanan.div(hariBulan).mul(absent))
  // ORP yang tertera dalam slip x hari, supaya staff boleh semak sendiri.
  const tolakCutiUmumHilang = bundar(orp.mul(cutiUmumHilang))
  // Gantung kerja: dibundar per kes supaya jumlah yang dipulangkan (s14(2)) sama tepat dengan yang dipotong.
  const tolakGantungButiran = gantung.map((g) => ({
    kes: g.kes,
    jenis: g.jenis,
    hari: g.hari,
    peratus_bayar: g.peratusBayar,
    hari_bulan: g.hariBulan,
    jumlah: bundar(wagesBulanan.div(g.hariBulan).mul(g.hari).mul(SERATUS.minus(g.peratusBayar)).div(SERATUS)),
  }))
  const tolakGantung = bundar(tolakGantungButiran.reduce((jumlah, g) => jumlah.plus(g.jumlah), SIFAR))
  const bayaranEncashmentAl = bundar(alTunai.mul(orp))
  const bakiSebelumHad = bundar(wagesBulanan.minus(tolakMasukKeluar).minus(tolakUpl).minus(tolakAbsent).minus(tolakCutiUmumHilang).minus(tolakGantung))
  const wagesTerlaras = max(SIFAR, bakiSebelumHad)
  // Bahagian potongan yang tidak dapat ditolak kerana gaji bulanan sudah habis (cth. staff berhenti).
  const tidakDapatDitolak = bakiSebelumHad.lt(SIFAR) ? bakiSebelumHad.neg() : SIFAR

  return { tolakMasukKeluar, tolakUpl, tolakAbsent, tolakCutiUmumHilang, tolakGantung, tolakGantungButiran, wagesTerlaras, bayaranEncashmentAl, tidakDapatDitolak }
}

/**
 * Kiraan tambahan kerja pada Hari Rehat & Cuti Umum (pekerja layak OT):
 * - Hari Rehat (normal): <= 0.5 waktu kerja normal -> 0.5 ORP;
 *   > 0.5 hingga 1.0 waktu kerja normal -> 1.0 ORP.
 * - Hari Rehat (lebih masa): kadar sejam x 2.0x HRP.
 * - Cuti Umum (normal): 2 hari gaji (2 x ORP) bagi setiap hari cuti umum yang
 *   bekerja, sebagai tambahan kepada gaji cuti yang sudah termasuk dalam gaji
 *   bulanan (Akta Kerja 1955, s.60D(3)(a)).
 * - Cuti Umum (lebih masa): kadar sejam x 3.0x HRP.
 */
export function kiraBayaranHariRehatDanUmum({ orp, hrp, jamKerjaSehari, jamNormalHariRehat, jamOtHariRehat, hariKerjaCutiUmum, jamOtCutiUmum }) {
  const separuhHariJam = jamKerjaSehari.div(2)
  let jumlah = SIFAR

  // 1. Hari Rehat - Waktu Kerja Normal (dikira setiap hari; terima satu nilai atau senarai jam harian)
  const hariRehat = Array.isArray(jamNormalHariRehat) ? jamNormalHariRehat : [jamNormalHariRehat]
  for (const jamHari of hariRehat) {
    if (!jamHari.gt(0)) continue
    if (jamHari.lte(separuhHariJam)) jumlah = jumlah.plus(orp.mul('0.5'))
    else if (jamHari.lte(jamKerjaSehari)) jumlah = jumlah.plus(orp)
    else jumlah = jumlah.plus(orp).plus(jamHari.minus(jamKerjaSehari).mul(hrp).mul('2.0'))
  }
  // 2. Hari Rehat - Lebih Masa (OT)
  if (jamOtHariRehat.gt(0)) jumlah = jumlah.plus(jamOtHariRehat.mul(hrp).mul('2.0'))
  // 3. Cuti Umum - Waktu Kerja Normal: 2 x ORP setiap hari
  if (hariKerjaCutiUmum.gt(0)) jumlah = jumlah.plus(hariKerjaCutiUmum.mul(orp).mul(CONFIG.GANDAAN_HARI_CUTI_UMUM))
  // 4. Cuti Umum - Lebih Masa (OT)
  if (jamOtCutiUmum.gt(0)) jumlah = jumlah.plus(jamOtCutiUmum.mul(hrp).mul('3.0'))

  return bundar(jumlah)
}

// ==============================================================================
// 4. ANGGARAN PCB BULANAN (LHDN)
// ==============================================================================
/**
 * Anggaran asas PCB bulanan (rangka kerja).
 * Untuk produksi rasmi, rujuk Jadual / Kalkulator e-PCB LHDN terkini.
 */
export function kiraPcbAnggaran(gajiKasarBulanan, kwspPekerja, statusPerkahwinan = 'bujang', anakLayakPelepasan = 0) {
  const pendapatanTahunan = gajiKasarBulanan.mul(12)
  const pelepasanIndividu = D('9000.00')
  const pelepasanPasangan = String(statusPerkahwinan).trim().toLowerCase() === 'berkahwin' ? D('4000.00') : SIFAR
  const pelepasanAnak = D(Math.max(0, anakLayakPelepasan)).mul('2000.00')
  const pelepasanKwspHad = min(kwspPekerja.mul(12), D('4000.00'))

  const pendapatanBercukai = max(SIFAR, pendapatanTahunan.minus(pelepasanIndividu.plus(pelepasanPasangan).plus(pelepasanAnak).plus(pelepasanKwspHad)))

  // Kadar cukai pemastautin (had bawah julat, kadar marginal). SAHKAN dengan LHDN.
  const kurungan = [
    [D('0'), D('0.00')],
    [D('5000'), D('0.01')],
    [D('20000'), D('0.03')],
    [D('35000'), D('0.06')],
    [D('50000'), D('0.11')],
    [D('70000'), D('0.19')],
    [D('100000'), D('0.25')],
    [D('400000'), D('0.26')],
    [D('600000'), D('0.28')],
    [D('2000000'), D('0.30')],
  ]
  let cukaiTahunan = SIFAR
  for (let i = 0; i < kurungan.length; i += 1) {
    const [hadBawah, kadar] = kurungan[i]
    const hadAtas = i + 1 < kurungan.length ? kurungan[i + 1][0] : null
    if (pendapatanBercukai.lte(hadBawah)) break
    const bahagian = (hadAtas ? min(pendapatanBercukai, hadAtas) : pendapatanBercukai).minus(hadBawah)
    cukaiTahunan = cukaiTahunan.plus(bahagian.mul(kadar))
  }

  // Rebat cukai individu RM400 jika pendapatan bercukai <= RM35,000.
  if (pendapatanBercukai.lte('35000.00')) cukaiTahunan = max(SIFAR, cukaiTahunan.minus('400.00'))

  return bundar(cukaiTahunan.div(12))
}

// ==============================================================================
// 5. FUNGSI UTAMA KIRAAN PAYROLL
// ==============================================================================
/**
 * Input (nama medan sama seperti versi Python):
 *   nama, gaji_pokok, jumlah_hari_bulan, jam_kerja_sehari = 8,
 *   hari_tidak_bekerja_masuk_keluar = 0, hari_upl = 0, hari_absent = 0, hari_cuti_umum_hilang = 0,
 *   baki_cuti_tahunan_tunai = 0,
 *   jam_ot_biasa = 0, jam_normal_hari_rehat = 0, jam_ot_hari_rehat = 0,
 *   hari_kerja_cuti_umum = 0 (atau jam_normal_cuti_umum lama), jam_ot_cuti_umum = 0,
 *   elaun_tetap = 0 (masuk "wages": ORP, had RM4,000, prorata), elaun_lain_atau_bonus = 0 (di luar ORP/had),
 *   potongan_lain = 0,
 *   gantung_kerja = [] ({ kes, jenis 'inquiry'|'punishment', hari, peratus_bayar, hari_bulan }: hari kalendar
 *     gantung dalam satu bulan, % gaji yang tetap dibayar, bilangan hari bulan gantung itu),
 *   pulangan_gantung = [] ({ kes, jumlah }: gaji yang ditahan semasa gantung siasatan dan dipulangkan, s14(2)),
 *   pekerja_manual = false, layak_perkeso = true, layak_sip = true, layak_kwsp = true,
 *   kategori_perkeso = 1 (bawah 60 tahun) | 2 (60 tahun ke atas),
 *   status_perkahwinan = 'bujang', anak_layak_pelepasan = 0
 * Semua nilai wang dalam output ialah Decimal.
 */
export function kiraPayroll(input) {
  const {
    nama,
    gaji_pokok,
    jumlah_hari_bulan,
    jam_kerja_sehari = 8,
    hari_tidak_bekerja_masuk_keluar = 0,
    hari_upl = 0,
    hari_absent = 0,
    hari_cuti_umum_hilang = 0,
    baki_cuti_tahunan_tunai = 0,
    jam_ot_biasa = 0,
    jam_normal_hari_rehat = 0,
    jam_ot_hari_rehat = 0,
    hari_kerja_cuti_umum,
    jam_normal_cuti_umum = 0,
    jam_ot_cuti_umum = 0,
    elaun_tetap = 0,
    elaun_lain_atau_bonus = 0,
    potongan_lain = 0,
    gantung_kerja = [],
    pulangan_gantung = [],
    pekerja_manual = false,
    layak_perkeso = true,
    layak_sip = true,
    layak_kwsp = true,
    kategori_perkeso = 1,
    status_perkahwinan = 'bujang',
    anak_layak_pelepasan = 0,
    // PCB rasmi LHDN (pilihan). Jika `bulan` diberi, PCB dikira ikut Spesifikasi Berkomputer LHDN 2026.
    bulan,
    kategori_pcb,
    pcb_terkumpul = {},
    potongan_lp = 0,
    zakat_bulan_ini = 0,
  } = input

  const amaran = []
  let sekatanProses = false

  const wajib = { nama, gaji_pokok, jumlah_hari_bulan }
  const hilang = Object.entries(wajib).filter(([, nilai]) => nilai === undefined || nilai === null || nilai === '').map(([kunci]) => kunci)
  if (hilang.length) return { nama, sekatan_proses: true, amaran: [`Input wajib hilang: ${hilang.join(', ')}.`] }

  const gp = toDec(gaji_pokok)
  const hariBulan = Math.max(1, parseInt(jumlah_hari_bulan, 10))
  const jamSehari = toDec(jam_kerja_sehari, '8.0')
  const elaunTetap = toDec(elaun_tetap)
  const elaunLain = toDec(elaun_lain_atau_bonus)
  const potLain = toDec(potongan_lain)
  const upl = toDec(hari_upl)
  const absent = toDec(hari_absent)
  const cutiUmumHilang = toDec(hari_cuti_umum_hilang)
  const jamOtBiasa = toDec(jam_ot_biasa)
  // Hari rehat: satu nilai jam, atau senarai jam setiap hari rehat yang bekerja (lebih tepat).
  const jamNormalRehatHarian = (Array.isArray(jam_normal_hari_rehat) ? jam_normal_hari_rehat : [jam_normal_hari_rehat]).map((jam) => toDec(jam))
  const jamNormalRehat = jamNormalRehatHarian.reduce((jumlah, jam) => jumlah.plus(jam), SIFAR)
  const jamOtRehat = toDec(jam_ot_hari_rehat)
  const jamNormalUmum = toDec(jam_normal_cuti_umum)
  const jamOtUmum = toDec(jam_ot_cuti_umum)

  if (jamSehari.lte(0)) return { nama, sekatan_proses: true, amaran: ['jam_kerja_sehari mesti lebih daripada 0.'] }

  // Gantung kerja (s14) dan pulangan gaji ditahan (s14(2) proviso). Input rosak = slip disekat, bukan diteka.
  const gantung = []
  for (const g of Array.isArray(gantung_kerja) ? gantung_kerja : []) {
    const hari = toDec(g.hari)
    const peratusBayar = toDec(g.peratus_bayar)
    const hariBulanGantung = toDec(g.hari_bulan)
    if (!g.kes || !['inquiry', 'punishment'].includes(g.jenis) || hari.lt(0) || hari.gt(31) || !hari.isInteger() || peratusBayar.lt(0) || peratusBayar.gt(100) || hariBulanGantung.lt(28) || hariBulanGantung.gt(31) || !hariBulanGantung.isInteger()) {
      return { nama, sekatan_proses: true, amaran: [`Input gantung_kerja tidak sah: ${JSON.stringify(g)}.`] }
    }
    if (g.jenis === 'punishment' && !peratusBayar.isZero()) return { nama, sekatan_proses: true, amaran: ['Gantung hukuman s14(1)(c) mesti tanpa gaji (peratus_bayar 0).'] }
    if (g.jenis === 'inquiry' && peratusBayar.lt(50)) return { nama, sekatan_proses: true, amaran: ['Gantung siasatan s14(2) mesti bayar sekurang-kurangnya separuh gaji (peratus_bayar >= 50).'] }
    gantung.push({ kes: g.kes, jenis: g.jenis, hari, peratusBayar, hariBulan: hariBulanGantung })
  }
  const pulangan = []
  for (const r of Array.isArray(pulangan_gantung) ? pulangan_gantung : []) {
    const jumlah = toDec(r.jumlah)
    if (!r.kes || jumlah.lte(0)) return { nama, sekatan_proses: true, amaran: [`Input pulangan_gantung tidak sah: ${JSON.stringify(r)}.`] }
    pulangan.push({ kes: r.kes, jumlah: bundar(jumlah) })
  }
  const jumlahPulangan = bundar(pulangan.reduce((jumlah, r) => jumlah.plus(r.jumlah), SIFAR))

  // Hari cuti umum yang bekerja. Input lama `jam_normal_cuti_umum` ditukar kepada hari
  // (dibundarkan ke atas, kerana 2 hari gaji dibayar walaupun bekerja kurang sehari).
  let hariKerjaUmum = toDec(hari_kerja_cuti_umum)
  if ((hari_kerja_cuti_umum === undefined || hari_kerja_cuti_umum === null || hari_kerja_cuti_umum === '') && jamNormalUmum.gt(0)) {
    hariKerjaUmum = jamNormalUmum.div(jamSehari).toDecimalPlaces(0, Decimal.ROUND_CEIL)
    amaran.push(`jam_normal_cuti_umum ${jamNormalUmum.toString()} jam dikira sebagai ${hariKerjaUmum.toString()} hari cuti umum. Guna hari_kerja_cuti_umum untuk ketepatan.`)
  }

  // --- Semakan pematuhan awal ---
  if (gp.lt(CONFIG.GAJI_MINIMUM)) {
    amaran.push(`Gaji pokok ${formatRm(gp)} di bawah gaji minimum ${formatRm(CONFIG.GAJI_MINIMUM)} (Perintah Gaji Minimum) bagi pekerja sepenuh masa.`)
  }
  const jumlahJamOt = jamOtBiasa.plus(jamOtRehat).plus(jamOtUmum)
  if (jumlahJamOt.gt(CONFIG.HAD_OT_BULANAN_JAM)) {
    amaran.push(`Jumlah jam OT ${jumlahJamOt.toString()} melebihi had ${CONFIG.HAD_OT_BULANAN_JAM.toString()} jam sebulan (had JTK).`)
  }
  if (upl.gt(hariBulan)) amaran.push('Hari UPL melebihi bilangan hari dalam bulan.')
  if (absent.gt(SIFAR) && upl.plus(absent).gt(hariBulan)) amaran.push('Hari UPL + ABSENT melebihi bilangan hari dalam bulan.')

  // --- Kadar asas ---
  // "Wages" bulanan = gaji pokok + elaun tetap (Akta Kerja s2, s60I(1)(a)). Bonus / elaun lain tidak termasuk.
  const asasWages = bundar(gp.plus(elaunTetap))
  const orp = bundar(asasWages.div(CONFIG.PEMBAHAGI_ORP)) // Ordinary Rate of Pay (sehari), s60I(1A)
  const hrp = bundar(orp.div(jamSehari)) // Hourly Rate of Pay

  // --- Pelarasan kehadiran & cuti ---
  const pelarasan = kiraPelarasanKehadiranDanCuti({
    wagesBulanan: asasWages,
    jumlahHariBulan: hariBulan,
    orp,
    hariTidakBekerjaMasukKeluar: Number(hari_tidak_bekerja_masuk_keluar) || 0,
    hariUpl: upl,
    hariAbsent: absent,
    hariCutiUmumHilang: cutiUmumHilang,
    gantung,
    bakiCutiTahunanTunai: toDec(baki_cuti_tahunan_tunai),
  })

  if (pelarasan.tidakDapatDitolak.gt(SIFAR)) {
    amaran.push(`Potongan masuk/keluar + UPL + ABSENT + cuti umum s60D(2) + gantung kerja melebihi gaji bulanan (pokok + elaun tetap); ${formatRm(pelarasan.tidakDapatDitolak)} tidak dapat ditolak bulan ini. Semak dan uruskan secara manual.`)
  }

  // --- Kelayakan & bayaran OT ---
  // Had Jadual Pertama para 1A guna "wages" (para 3: tolak komisen, elaun sara hidup dan OT) = pokok + elaun tetap.
  const layakOt = Boolean(pekerja_manual) || asasWages.lte(CONFIG.HAD_KELAYAKAN_OT_RM)
  const adaOt = jumlahJamOt.gt(0) || jamNormalRehat.gt(0) || hariKerjaUmum.gt(0)
  if (!layakOt && adaOt) {
    amaran.push(`Pekerja tidak layak OT statutori (wages: gaji pokok + elaun tetap ${formatRm(asasWages)} > ${formatRm(CONFIG.HAD_KELAYAKAN_OT_RM)} dan bukan pekerja manual). Bayaran OT tidak dikira; bayar mengikut kontrak jika ada.`)
  }
  const bayaranOtBiasa = layakOt ? bundar(jamOtBiasa.mul(hrp).mul(CONFIG.KADAR_OT_BIASA)) : SIFAR
  const bayaranRehatUmum = layakOt
    ? kiraBayaranHariRehatDanUmum({ orp, hrp, jamKerjaSehari: jamSehari, jamNormalHariRehat: jamNormalRehatHarian, jamOtHariRehat: jamOtRehat, hariKerjaCutiUmum: hariKerjaUmum, jamOtCutiUmum: jamOtUmum })
    : SIFAR
  const jumlahOt = bundar(bayaranOtBiasa.plus(bayaranRehatUmum))

  // --- Gaji kasar ---
  // Pulangan gaji gantung (s14(2)) = tunggakan wages: masuk gaji kasar, KWSP dan PERKESO/SIP; PCB sebagai saraan tambahan.
  const gajiKasar = bundar(pelarasan.wagesTerlaras.plus(elaunLain).plus(jumlahOt).plus(pelarasan.bayaranEncashmentAl).plus(jumlahPulangan))

  // --- Asas caruman ---
  let gajiKwsp = pelarasan.wagesTerlaras.plus(elaunLain).plus(jumlahPulangan)
  if (CONFIG.KWSP_TERMASUK_OT) gajiKwsp = gajiKwsp.plus(jumlahOt)
  if (CONFIG.KWSP_TERMASUK_ENCASHMENT_AL) gajiKwsp = gajiKwsp.plus(pelarasan.bayaranEncashmentAl)

  let gajiPerkeso = pelarasan.wagesTerlaras.plus(jumlahPulangan)
  if (CONFIG.PERKESO_TERMASUK_OT) gajiPerkeso = gajiPerkeso.plus(jumlahOt)
  const gajiBerinsurans = min(gajiPerkeso, CONFIG.SILING_GAJI_BERINSURANS)

  // --- Caruman berkanun ---
  const [kwspMajikan, kwspPekerja] = layak_kwsp ? kiraKwsp(bundar(gajiKwsp)) : [SIFAR, SIFAR]
  const perkeso = layak_perkeso ? kiraPerkeso(gajiBerinsurans, kategori_perkeso) : { majikan: SIFAR, pekerjaKeilatan: SIFAR, pekerjaSkbbk: SIFAR, pekerja: SIFAR }
  const perkesoMajikan = perkeso.majikan
  const perkesoPekerja = perkeso.pekerja
  const [sipMajikan, sipPekerja] = layak_sip ? kiraSip(gajiBerinsurans) : [SIFAR, SIFAR]
  if (CONFIG.JADUAL_PERLU_DISAHKAN && (layak_perkeso || layak_sip)) {
    amaran.push(`Jadual PERKESO/SIP rasmi (${SUMBER_JADUAL_PERKESO}; ${SUMBER_JADUAL_SIP}) belum disahkan oleh pengguna.`)
  }
  if (CONFIG.JADUAL_MASIH_CONTOH && (layak_perkeso || layak_sip)) {
    amaran.push('Jadual PERKESO/SIP masih CONTOH. Gantikan dengan jadual rasmi sebelum digunakan untuk gaji sebenar.')
    if (gajiBerinsurans.gt(JADUAL_PERKESO_CONTOH[JADUAL_PERKESO_CONTOH.length - 1][0])) {
      amaran.push(`Gaji berinsurans ${formatRm(gajiBerinsurans)} melebihi julat jadual contoh; caruman PERKESO/SIP tidak tepat.`)
    }
  }
  let pcb
  let pcbButiran = null
  if (bulan) {
    // Saraan tambahan (Yt) = bonus/elaun tidak tetap + encashment cuti; selebihnya saraan biasa (Y1).
    const saraanTambahan = bundar(elaunLain.plus(pelarasan.bayaranEncashmentAl).plus(jumlahPulangan))
    const saraanBiasa = bundar(gajiKasar.minus(saraanTambahan))
    let kwspBiasa = SIFAR
    if (layak_kwsp) {
      let gajiKwspBiasa = pelarasan.wagesTerlaras
      if (CONFIG.KWSP_TERMASUK_OT) gajiKwspBiasa = gajiKwspBiasa.plus(jumlahOt)
      kwspBiasa = kiraKwsp(bundar(gajiKwspBiasa))[1]
    }
    const kategori = kategori_pcb ?? (String(status_perkahwinan).toLowerCase() === 'berkahwin' ? 2 : 1)
    const hasilPcb = kiraPcbLhdn({
      bulan: Number(bulan),
      y1: saraanBiasa,
      k1Penuh: Decimal.min(kwspBiasa, kwspPekerja),
      yt: saraanTambahan,
      ktPenuh: max(SIFAR, kwspPekerja.minus(kwspBiasa)),
      terkumpul: pcb_terkumpul,
      kategori,
      anak: Number(anak_layak_pelepasan) || 0,
      lp: toDec(potongan_lp),
      zakat: toDec(zakat_bulan_ini),
    })
    pcb = bundar(hasilPcb.pcb)
    pcbButiran = keJson({ ...hasilPcb.butiran, pcb_biasa: hasilPcb.pcb_biasa, pcb_tambahan: hasilPcb.pcb_tambahan, terkumpul_baharu: hasilPcb.terkumpul_baharu })
  } else {
    pcb = kiraPcbAnggaran(gajiKasar, kwspPekerja, status_perkahwinan, Number(anak_layak_pelepasan) || 0)
    amaran.push('PCB ialah ANGGARAN (tiada `bulan`). Beri `bulan` dan `pcb_terkumpul` untuk kiraan rasmi LHDN.')
  }

  // --- Semakan potongan Seksyen 24 (tidak termasuk potongan berkanun) ---
  const hadPotongan = bundar(gajiKasar.mul(CONFIG.HAD_POTONGAN_PERATUS))
  if (potLain.gt(hadPotongan)) {
    sekatanProses = true
    amaran.push(`Potongan lain ${formatRm(potLain)} melebihi had 50% gaji (${formatRm(hadPotongan)}) di bawah Seksyen 24. Slip gaji disekat.`)
  }

  const potonganBerkanun = bundar(kwspPekerja.plus(perkesoPekerja).plus(sipPekerja).plus(pcb))
  const jumlahPotongan = bundar(potonganBerkanun.plus(potLain))
  const gajiBersih = bundar(gajiKasar.minus(jumlahPotongan))
  if (gajiBersih.lt(SIFAR)) {
    sekatanProses = true
    amaran.push('Gaji bersih negatif. Semak input potongan.')
  }

  return {
    nama,
    sekatan_proses: sekatanProses,
    amaran,
    kadar: { asas_wages: asasWages, orp, hrp, layak_ot: layakOt },
    pendapatan: {
      gaji_pokok: bundar(gp),
      tolak_masuk_keluar: pelarasan.tolakMasukKeluar,
      tolak_upl: pelarasan.tolakUpl,
      tolak_absent: pelarasan.tolakAbsent,
      tolak_cuti_umum_hilang: pelarasan.tolakCutiUmumHilang,
      hari_cuti_umum_hilang: cutiUmumHilang.toString(),
      tolak_gantung: pelarasan.tolakGantung,
      // Satu entri per kes: dibaca semula untuk kira gaji yang perlu dipulangkan (s14(2)).
      tolak_gantung_butiran: pelarasan.tolakGantungButiran.map((g) => ({ ...g, hari: g.hari.toString(), peratus_bayar: g.peratus_bayar.toString(), hari_bulan: g.hari_bulan.toString() })),
      pulangan_gantung: jumlahPulangan,
      pulangan_gantung_butiran: pulangan,
      elaun_tetap: bundar(elaunTetap),
      // Gaji pokok + elaun tetap selepas semua potongan di atas (prorata, UPL, ABSENT, s60D(2), gantung kerja).
      wages_terlaras: pelarasan.wagesTerlaras,
      elaun_lain_atau_bonus: bundar(elaunLain),
      ot_hari_biasa: bayaranOtBiasa,
      ot_hari_rehat_dan_cuti_umum: bayaranRehatUmum,
      encashment_cuti_tahunan: pelarasan.bayaranEncashmentAl,
      gaji_kasar: gajiKasar,
    },
    potongan_pekerja: {
      kwsp: kwspPekerja,
      perkeso: perkesoPekerja,
      perkeso_keilatan: perkeso.pekerjaKeilatan,
      perkeso_skbbk: perkeso.pekerjaSkbbk,
      sip: sipPekerja,
      pcb,
      lain_lain: bundar(potLain),
      jumlah: jumlahPotongan,
    },
    caruman_majikan: { kwsp: kwspMajikan, perkeso: perkesoMajikan, sip: sipMajikan },
    pcb_butiran: pcbButiran,
    asas_caruman: { kwsp: bundar(gajiKwsp), perkeso_sip: bundar(gajiBerinsurans) },
    gaji_bersih: gajiBersih,
  }
}

// ==============================================================================
// 6. JANA RINGKASAN SLIP GAJI & OUTPUT JSON
// ==============================================================================
/** Ringkasan slip gaji dalam format teks (semua nilai RM X,XXX.XX). */
export function janaSlipTeks(hasil) {
  if (!hasil.pendapatan) {
    return [`SLIP GAJI DISEKAT: ${hasil.nama ?? ''}`, ...(hasil.amaran || []).map((a) => `- ${a}`)].join('\n')
  }
  const p = hasil.pendapatan
  const d = hasil.potongan_pekerja
  const m = hasil.caruman_majikan
  const baris = (label, nilai, tolak = false) => `  ${label.padEnd(26)}${tolak ? '-' : ' '}${formatRm(nilai)}`
  const teks = [
    `SLIP GAJI: ${hasil.nama}`,
    '',
    'PENDAPATAN',
    baris('Gaji pokok', p.gaji_pokok),
    baris('Tolak UPL', p.tolak_upl, true),
    ...(Number(p.tolak_absent || 0) ? [baris('Tolak ABSENT', p.tolak_absent, true)] : []),
    ...(Number(p.tolak_cuti_umum_hilang || 0) ? [baris(`Tolak cuti umum s60D(2) (${Number(p.hari_cuti_umum_hilang)} hari)`, p.tolak_cuti_umum_hilang, true)] : []),
    ...(Number(p.tolak_gantung || 0) ? [baris(`Tolak gantung kerja s14 (${(p.tolak_gantung_butiran || []).reduce((n, g) => n + Number(g.hari), 0)} hari)`, p.tolak_gantung, true)] : []),
    baris('Tolak masuk/keluar', p.tolak_masuk_keluar, true),
    baris('Elaun tetap', p.elaun_tetap),
    baris('Elaun lain / bonus', p.elaun_lain_atau_bonus),
    baris('OT hari biasa', p.ot_hari_biasa),
    baris('OT hari rehat/cuti umum', p.ot_hari_rehat_dan_cuti_umum),
    baris('Encashment cuti tahunan', p.encashment_cuti_tahunan),
    ...(Number(p.pulangan_gantung || 0) ? [baris('Pulangan gaji gantung s14(2)', p.pulangan_gantung)] : []),
    baris('GAJI KASAR', p.gaji_kasar),
    '',
    'POTONGAN',
    baris('KWSP', d.kwsp),
    baris('PERKESO', d.perkeso),
    baris('SIP', d.sip),
    baris(hasil.pcb_butiran ? 'PCB' : 'PCB (anggaran)', d.pcb),
    baris('Lain-lain', d.lain_lain),
    baris('JUMLAH POTONGAN', d.jumlah),
    '',
    `GAJI BERSIH                  ${formatRm(hasil.gaji_bersih)}`,
    '',
    'CARUMAN MAJIKAN',
    `  KWSP ${formatRm(m.kwsp)} · PERKESO ${formatRm(m.perkeso)} · SIP ${formatRm(m.sip)}`,
  ]
  if (hasil.sekatan_proses) teks.unshift('*** SLIP GAJI DISEKAT — lihat amaran ***')
  if (hasil.amaran.length) teks.push('', 'AMARAN', ...hasil.amaran.map((a) => `  - ${a}`))
  teks.push('', 'Gaji mesti dibayar selewat-lewatnya pada hari ke-7 bulan berikutnya (Seksyen 19 Akta Kerja 1955).')
  return teks.join('\n')
}

/** Tukar semua Decimal kepada string "X.XX" supaya boleh disimpan sebagai JSON. */
export function keJson(hasil) {
  // Tidak guna JSON.stringify terus: Decimal.toJSON() dipanggil dahulu dan membuang ".00".
  if (Decimal.isDecimal(hasil)) return hasil.toFixed(2)
  if (Array.isArray(hasil)) return hasil.map(keJson)
  if (hasil && typeof hasil === 'object') return Object.fromEntries(Object.entries(hasil).map(([kunci, nilai]) => [kunci, keJson(nilai)]))
  return hasil
}

// CLI: lihat payroll_cli.js (enjin ini bebas daripada Node supaya boleh diguna dalam browser).
