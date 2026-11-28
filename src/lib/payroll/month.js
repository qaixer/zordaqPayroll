// Monthly aggregation: turns workshop attendance + leave + salary profile into payroll engine input.
// Pure functions (no Supabase) so they can be tested in isolation.
import { kategoriPcb } from './pcb_lhdn.js'

export const TIME_ZONE = 'Asia/Kuala_Lumpur'
export const REST_DAY = 0 // Sunday (0 = Sunday ... 6 = Saturday)

const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100

/** 'YYYY-MM' -> { period: 'YYYY-MM-01', start, end, days } */
export function monthRange(month) {
  const [year, mon] = month.split('-').map(Number)
  const days = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  const pad = (n) => String(n).padStart(2, '0')
  return { period: `${year}-${pad(mon)}-01`, start: `${year}-${pad(mon)}-01`, end: `${year}-${pad(mon)}-${pad(days)}`, days }
}

/** 'YYYY-MM' of the month before. Salary is paid on the 28th, so OT / rest day / holiday / UPL come from this month. */
export function previousMonth(month) {
  const [year, mon] = month.split('-').map(Number)
  const d = new Date(Date.UTC(year, mon - 2, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export const DEFAULT_PAY_DAY = 28

/** Default pay date (28th) for a payroll month 'YYYY-MM'. */
export function defaultPayDate(month) {
  return `${month}-${DEFAULT_PAY_DAY}`
}

/** Calendar date (YYYY-MM-DD) of a timestamp in Malaysia time. */
export function localDate(timestamp) {
  return dateFormatter.format(new Date(timestamp))
}

export function dayOfWeek(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay()
}

function daysBetweenInclusive(from, to) {
  return Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000) + 1
}

function addDays(date, amount) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + amount)
  return d.toISOString().slice(0, 10)
}

/**
 * Pairs clock-in/out records per Malaysia-time day and classifies each day as
 * normal, rest day (Sunday) or public holiday.
 * - Normal day: hours above `hoursPerDay` are OT.
 * - Rest day: total hours per day are passed to the engine (it applies the half-day / full-day / 2x rules).
 * - Public holiday: each day worked counts once (2 x ORP); hours above `hoursPerDay` are OT at 3x.
 */
export function summarizeAttendance(records, { hoursPerDay, holidayDates = new Set(), month, restDay = REST_DAY }) {
  const { start, end } = monthRange(month)
  const byDay = new Map()
  for (const record of [...records].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))) {
    const date = localDate(record.timestamp)
    if (date < start || date > end) continue
    if (!byDay.has(date)) byDay.set(date, [])
    byDay.get(date).push(record)
  }

  const days = []
  const problems = []
  for (const [date, list] of [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    let hours = 0
    let openIn = null
    let unmatched = 0
    for (const record of list) {
      if (record.type === 'in') {
        if (openIn) unmatched += 1
        openIn = record
      } else if (record.type === 'out') {
        if (openIn) { hours += (new Date(record.timestamp) - new Date(openIn.timestamp)) / 3600000; openIn = null } else unmatched += 1
      }
    }
    if (openIn) unmatched += 1
    if (unmatched) problems.push(`${date}: ${unmatched} clock record(s) without a matching in/out`)
    const kind = holidayDates.has(date) ? 'public_holiday' : dayOfWeek(date) === restDay ? 'rest_day' : 'normal'
    days.push({ date, kind, hours: round2(hours) })
  }

  const worked = days.filter((day) => day.hours > 0)
  const otOn = (kind) => round2(worked.filter((day) => day.kind === kind).reduce((total, day) => total + Math.max(0, day.hours - hoursPerDay), 0))
  return {
    days,
    problems,
    days_worked: worked.length,
    total_hours: round2(worked.reduce((total, day) => total + day.hours, 0)),
    jam_ot_biasa: otOn('normal'),
    jam_normal_hari_rehat: worked.filter((day) => day.kind === 'rest_day').map((day) => day.hours),
    hari_kerja_cuti_umum: worked.filter((day) => day.kind === 'public_holiday').length,
    jam_ot_cuti_umum: otOn('public_holiday'),
  }
}

/** Approved UPL days for a staff member that fall inside the month. */
export function countUplDays(leaves, staffId, month) {
  const { start, end } = monthRange(month)
  return leaves
    .filter((leave) => leave.staff_id === staffId && leave.type === 'UPL' && leave.status === 'Approved' && leave.start_date <= end && leave.end_date >= start)
    .reduce((total, leave) => total + daysBetweenInclusive(leave.start_date < start ? start : leave.start_date, leave.end_date > end ? end : leave.end_date), 0)
}

/** Days in the month before the join date or after the leave date (pro-rata for new joiners / leavers). */
export function daysNotEmployed(profile, month) {
  const { start, end, days } = monthRange(month)
  let missing = 0
  if (profile.date_joined && profile.date_joined > start) missing += profile.date_joined > end ? days : daysBetweenInclusive(start, addDays(profile.date_joined, -1))
  if (profile.date_left && profile.date_left < end) missing += profile.date_left < start ? days : daysBetweenInclusive(addDays(profile.date_left, 1), end)
  return Math.min(days, missing)
}

/** Whether the staff member is employed for at least one day in the month. */
export function employedInMonth(profile, month) {
  return daysNotEmployed(profile, month) < monthRange(month).days
}

/** Admin-editable values for a run item, pre-filled from attendance. */
export function defaultAdjustments(summary) {
  return {
    jam_ot_biasa: summary.jam_ot_biasa,
    jam_normal_hari_rehat: summary.jam_normal_hari_rehat,
    hari_kerja_cuti_umum: summary.hari_kerja_cuti_umum,
    jam_ot_cuti_umum: summary.jam_ot_cuti_umum,
    elaun_lain_atau_bonus: 0,
    potongan_lain: 0,
    baki_cuti_tahunan_tunai: 0,
    catatan: '',
  }
}

/**
 * Year-to-date PCB values (ΣY, ΣK, X) from this staff member's earlier FINALISED payroll items
 * in the same calendar year. Items must already be filtered to finalised runs.
 */
export function pcbYearToDate(priorItems) {
  return priorItems.reduce((total, item) => {
    const b = item.result?.pcb_butiran
    const y = b ? Number(b.y1 || 0) + Number(b.yt || 0) : Number(item.gross_pay || 0)
    const k = b ? Number(b.k1 || 0) + Number(b.kt || 0) : Number(item.result?.potongan_pekerja?.kwsp || 0)
    const x = Number(item.result?.potongan_pekerja?.pcb || 0)
    return { y: round2(total.y + y), k: round2(total.k + k), x: round2(total.x + x), z: 0 }
  }, { y: 0, k: 0, x: 0, z: 0 })
}

/**
 * Builds the payroll engine input for one staff member.
 * `month` is the payroll (pay) month: basic salary and pro-rata use it.
 * `uplDays` and the attendance-based adjustments come from `variablesMonth` (the previous month, by default).
 */
export function buildEngineInput({ person, profile, month, uplDays, adjustments, pcbYtd = { y: 0, k: 0, x: 0, z: 0 }, variablesMonth = month }) {
  const { days } = monthRange(month)
  // The engine deducts UPL at gaji_pokok / jumlah_hari_bulan. Scale the days so the deduction uses the
  // daily rate of the month in which the UPL was taken: (basic / days) x upl x days / daysPrev = basic / daysPrev x upl.
  const daysOfUplMonth = monthRange(variablesMonth).days
  const uplForEngine = uplDays && daysOfUplMonth !== days ? (uplDays * days) / daysOfUplMonth : uplDays
  return {
    bulan: Number(month.slice(5, 7)),
    kategori_pcb: kategoriPcb(profile.marital_status, profile.spouse_has_income !== false, Number(profile.children_count || 0)),
    pcb_terkumpul: pcbYtd,
    nama: person.full_name || person.nickname,
    gaji_pokok: Number(profile.basic_salary),
    jumlah_hari_bulan: days,
    jam_kerja_sehari: Number(profile.working_hours_per_day),
    hari_tidak_bekerja_masuk_keluar: daysNotEmployed(profile, month),
    hari_upl: uplForEngine,
    baki_cuti_tahunan_tunai: Number(adjustments.baki_cuti_tahunan_tunai || 0),
    jam_ot_biasa: Number(adjustments.jam_ot_biasa || 0),
    jam_normal_hari_rehat: (adjustments.jam_normal_hari_rehat || []).map(Number),
    jam_ot_hari_rehat: 0,
    hari_kerja_cuti_umum: Number(adjustments.hari_kerja_cuti_umum || 0),
    jam_ot_cuti_umum: Number(adjustments.jam_ot_cuti_umum || 0),
    elaun_tetap: Number(profile.fixed_allowance || 0),
    elaun_lain_atau_bonus: Number(adjustments.elaun_lain_atau_bonus || 0),
    potongan_lain: Number(adjustments.potongan_lain || 0),
    pekerja_manual: Boolean(profile.is_manual_worker),
    layak_kwsp: profile.epf_eligible !== false,
    layak_perkeso: profile.socso_eligible !== false,
    layak_sip: profile.eis_eligible !== false,
    kategori_perkeso: 1,
    // Spouse relief only applies when married and the spouse has no income.
    status_perkahwinan: profile.marital_status === 'berkahwin' && profile.spouse_has_income === false ? 'berkahwin' : 'bujang',
    anak_layak_pelepasan: Number(profile.children_count || 0),
  }
}
