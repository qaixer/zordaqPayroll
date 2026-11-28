// PCB / MTD ikut "Spesifikasi Kaedah Pengiraan Berkomputer PCB 2026" (hasil.gov.my,
// spesifikasi-kaedah-pengiraan-berkomputer-pcb-2026.pdf), pemastautin, saraan biasa + saraan tambahan.
//
// MTD bulan semasa = [(P - M) x R + B - (Z + X)] / (n + 1)
// P = [ΣSY-K + (Y1 - K1) + (Y2 - K2) x n + (Yt - Kt)] - [D + S + QC + (ΣLP + LP1)]
// Syarat (muka surat 19): kiraan dihadkan 2 tempat perpuluhan (abaikan digit seterusnya);
// PCB dibundarkan ke atas kepada 5 sen terdekat; PCB < RM10 tidak dipotong.
import Decimal from 'decimal.js'

const D = (nilai) => new Decimal(nilai)
const SIFAR = D(0)
const potong2 = (nilai) => D(nilai).toDecimalPlaces(2, Decimal.ROUND_DOWN)
const naik5Sen = (nilai) => D(nilai).mul(20).toDecimalPlaces(0, Decimal.ROUND_CEIL).div(20)

export const PCB_SUMBER = 'hasil.gov.my: Spesifikasi Kaedah Pengiraan Berkomputer PCB 2026'

export const PCB_KONFIG = {
  PELEPASAN_INDIVIDU: D('9000.00'), // D
  PELEPASAN_PASANGAN: D('4000.00'), // S (kategori 2 sahaja)
  PELEPASAN_ANAK: D('2000.00'), // Q setiap anak layak
  HAD_KWSP_SETAHUN: D('4000.00'), // jumlah layak K + K1 + K2 + Kt
  MINIMUM_PCB: D('10.00'),
}

// Jadual 1 (muka surat 11): [had bawah P, M, R, B kategori 1 & 3, B kategori 2]
const JADUAL_1 = [
  ['5001', '5000', '0.01', '-400', '-800'],
  ['20001', '20000', '0.03', '-250', '-650'],
  ['35001', '35000', '0.06', '600', '600'],
  ['50001', '50000', '0.11', '1500', '1500'],
  ['70001', '70000', '0.19', '3700', '3700'],
  ['100001', '100000', '0.25', '9400', '9400'],
  ['400001', '400000', '0.26', '84400', '84400'],
  ['600001', '600000', '0.28', '136400', '136400'],
  ['2000001', '2000000', '0.30', '528400', '528400'],
].map(([dari, m, r, b13, b2]) => ({ dari: D(dari), m: D(m), r: D(r), b13: D(b13), b2: D(b2) }))

/** Cukai setahun = (P - M) x R + B, mengikut Jadual 1. P <= 5,000 tiada cukai. */
export function cukaiSetahun(p, kategori) {
  // Julat "5,001 - 20,000" dsb.: baris terakhir yang M-nya kurang daripada P.
  let baris = null
  for (const b of JADUAL_1) if (p.gt(b.m)) baris = b
  if (!baris) return SIFAR
  const b = Number(kategori) === 2 ? baris.b2 : baris.b13
  return potong2(p.minus(baris.m).mul(baris.r).plus(b))
}

/**
 * Kategori: 1 = bujang; 2 = berkahwin, pasangan tidak bekerja;
 * 3 = berkahwin pasangan bekerja, bercerai/balu/duda, atau bujang dengan anak angkat.
 */
export function kategoriPcb(statusPerkahwinan, pasanganBerpendapatan, bilanganAnak) {
  if (statusPerkahwinan === 'berkahwin') return pasanganBerpendapatan ? 3 : 2
  return bilanganAnak > 0 ? 3 : 1
}

/**
 * Kira PCB bulan semasa.
 * @param {object} a
 * @param {number} a.bulan 1-12 (n = 12 - bulan)
 * @param {Decimal} a.y1 saraan biasa kasar bulan semasa (bercukai)
 * @param {Decimal} a.k1Penuh KWSP pekerja ke atas Y1 (sebelum had)
 * @param {Decimal} a.yt saraan tambahan bulan semasa (bonus dsb.)
 * @param {Decimal} a.ktPenuh KWSP pekerja ke atas Yt (sebelum had)
 * @param {object} a.terkumpul { y: ΣY, k: ΣK, x: ΣPCB, z: Σzakat } bulan-bulan terdahulu tahun semasa
 * @param {number} a.kategori 1 | 2 | 3
 * @param {number} a.anak bilangan anak layak (C)
 * @param {Decimal} [a.lp] potongan dibenarkan terkumpul + bulan semasa (TP1)
 * @param {Decimal} [a.zakat] zakat bulan semasa
 */
export function kiraPcbLhdn({ bulan, y1, k1Penuh, yt = SIFAR, ktPenuh = SIFAR, terkumpul = {}, kategori, anak = 0, lp = SIFAR, zakat = SIFAR }) {
  const n = 12 - Number(bulan)
  if (!(n >= 0 && n <= 11)) throw new Error('bulan mesti 1 hingga 12')
  const sY = D(terkumpul.y ?? 0)
  const sK = D(terkumpul.k ?? 0)
  const X = D(terkumpul.x ?? 0)
  const Z = D(terkumpul.z ?? 0)
  const had = PCB_KONFIG.HAD_KWSP_SETAHUN

  // Had KWSP: K + K1 + Kt + (K2 x n) <= RM4,000
  const bakiSelepasK = max0(had.minus(sK))
  const k1 = Decimal.min(k1Penuh, bakiSelepasK)
  const kt = Decimal.min(ktPenuh, max0(bakiSelepasK.minus(k1)))
  const k2 = n > 0 ? Decimal.min(potong2(max0(had.minus(sK.plus(k1).plus(kt))).div(n)), k1) : SIFAR
  const y2 = y1

  const kat = Number(kategori)
  const C = kat === 1 ? 0 : Math.max(0, Number(anak) || 0)
  const pelepasan = PCB_KONFIG.PELEPASAN_INDIVIDU.plus(kat === 2 ? PCB_KONFIG.PELEPASAN_PASANGAN : SIFAR).plus(PCB_KONFIG.PELEPASAN_ANAK.mul(C)).plus(lp)
  const sYK = sY.minus(sK)

  // Langkah 1: PCB saraan biasa (tanpa saraan tambahan bulan semasa)
  const kt2 = n > 0 ? Decimal.min(potong2(max0(had.minus(sK.plus(k1))).div(n)), k1) : SIFAR
  const pBiasa = potong2(max0(sYK.plus(y1.minus(k1)).plus(y2.minus(kt2).mul(n)).minus(pelepasan)))
  const cukaiBiasa = cukaiSetahun(pBiasa, kat)
  const pcbBiasaMentah = max0(potong2(cukaiBiasa.minus(Z.plus(X)).div(n + 1)))
  let pcbBiasa = naik5Sen(pcbBiasaMentah)
  if (pcbBiasa.lt(PCB_KONFIG.MINIMUM_PCB)) pcbBiasa = SIFAR
  const pcbBiasaBersih = max0(pcbBiasa.minus(zakat))

  // Tanpa saraan tambahan: selesai
  if (yt.lte(0)) {
    return {
      pcb: pcbBiasaBersih, pcb_biasa: pcbBiasaBersih, pcb_tambahan: SIFAR,
      butiran: { n, kategori: kat, anak: C, y1, k1, k2: kt2, yt: SIFAR, kt: SIFAR, p: pBiasa, cukai_setahun: cukaiBiasa, pcb_sebelum_bundar: pcbBiasaMentah },
      terkumpul_baharu: { y: sY.plus(y1), k: sK.plus(k1), x: X.plus(pcbBiasaBersih), z: Z.plus(zakat) },
    }
  }

  // Langkah 1[E]: jumlah PCB setahun atas saraan biasa
  const jumlahPcbSetahun = X.plus(naik5Sen(pcbBiasaMentah).mul(n + 1))
  // Langkah 2 & 3: P dengan saraan tambahan, cukai setahun
  const pTambahan = potong2(max0(sYK.plus(y1.minus(k1)).plus(y2.minus(k2).mul(n)).plus(yt.minus(kt)).minus(pelepasan)))
  const cukaiTambahan = cukaiSetahun(pTambahan, kat)
  // Langkah 4: PCB saraan tambahan = cukai setahun - jumlah PCB setahun + zakat yang telah dibayar
  let pcbTambahan = naik5Sen(max0(potong2(cukaiTambahan.minus(jumlahPcbSetahun).plus(Z))))
  if (pcbTambahan.lt(PCB_KONFIG.MINIMUM_PCB)) pcbTambahan = SIFAR
  // Langkah 5
  const pcb = pcbBiasaBersih.plus(pcbTambahan)
  return {
    pcb, pcb_biasa: pcbBiasaBersih, pcb_tambahan: pcbTambahan,
    butiran: { n, kategori: kat, anak: C, y1, k1, k2, yt, kt, p: pTambahan, p_tanpa_tambahan: pBiasa, cukai_setahun: cukaiTambahan, pcb_sebelum_bundar: pcbBiasaMentah },
    terkumpul_baharu: { y: sY.plus(y1).plus(yt), k: sK.plus(k1).plus(kt), x: X.plus(pcb), z: Z.plus(zakat) },
  }
}

function max0(nilai) {
  return Decimal.max(SIFAR, nilai)
}
