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

export const OT_BLOCK_MINUTES = 15
export const DEFAULT_WORK_HOURS = { work_start: '09:00', work_end: '18:00', break_minutes: 60 }

/** 'HH:MM' or 'HH:MM:SS' -> 'HH:MM' */
export const hhmm = (time) => String(time || '').slice(0, 5)

/**
 * Minutes worked in one day under the OT rule:
 *   start counted = MAX(clock_in, work_start); minutes = clock_out - start counted, summed over pairs,
 *   then the break is deducted once (it has no fixed time). Never below 0.
 */
export function workedMinutes(pairs, { date, workStart, breakMinutes }) {
  const startOfWork = new Date(`${date}T${hhmm(workStart)}:00+08:00`).getTime()
  const raw = pairs.reduce((total, [clockIn, clockOut]) => {
    const from = Math.max(new Date(clockIn).getTime(), startOfWork)
    return total + Math.max(0, Math.floor((new Date(clockOut).getTime() - from) / 60000))
  }, 0)
  return Math.max(0, raw - breakMinutes)
}

/** Daily OT minutes: worked minutes above the normal day, rounded DOWN to 15-minute blocks. */
export function otMinutes(worked, normalMinutes) {
  const over = Math.max(0, worked - normalMinutes)
  return Math.floor(over / OT_BLOCK_MINUTES) * OT_BLOCK_MINUTES
}

/**
 * Pairs clock-in/out records per Malaysia-time day and classifies each day as
 * normal, rest day (Sunday) or public holiday. Hours follow the working-hours rule
 * (see `workedMinutes`); OT is in 15-minute blocks, rounded down.
 * - Staff without OT (`otEligible` false): no OT at all, including rest day and public holiday pay.
 * - A day with a clock-in and no clock-out (or any unmatched record) goes to `problems` and earns no OT
 *   until the admin corrects the attendance and recalculates.
 * - Normal day: OT above `hoursPerDay` at 1.5x.
 * - Rest day: hours per day are passed to the engine (half-day / full-day / 2x rules, JTK).
 * - Public holiday: each day worked counts once (2 x ORP); OT above `hoursPerDay` at 3x.
 */
export function summarizeAttendance(records, { hoursPerDay, holidayDates = new Set(), month, restDay = REST_DAY, otEligible = true, workHours = DEFAULT_WORK_HOURS }) {
  const workStart = hhmm(workHours.work_start || DEFAULT_WORK_HOURS.work_start)
  const breakMinutes = Number(workHours.break_minutes ?? DEFAULT_WORK_HOURS.break_minutes)
  const normalMinutes = Math.round(Number(hoursPerDay) * 60)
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
    const pairs = []
    let openIn = null
    let unmatched = 0
    for (const record of list) {
      if (record.type === 'in') {
        if (openIn) unmatched += 1
        openIn = record
      } else if (record.type === 'out') {
        if (openIn) { pairs.push([openIn.timestamp, record.timestamp]); openIn = null } else unmatched += 1
      }
    }
    if (openIn) unmatched += 1
    const problem = unmatched > 0
    if (problem) problems.push(`${date}: ${openIn ? 'clock in without clock out' : `${unmatched} clock record(s) without a matching in/out`}. No OT for this day until attendance is corrected.`)
    const kind = holidayDates.has(date) ? 'public_holiday' : dayOfWeek(date) === restDay ? 'rest_day' : 'normal'
    const minutes = workedMinutes(pairs, { date, workStart, breakMinutes })
    const ot = problem || !otEligible ? 0 : otMinutes(minutes, normalMinutes)
    // Rest day hours are paid by the engine in full, so floor them to whole 15-minute blocks too.
    const restMinutes = Math.floor(minutes / OT_BLOCK_MINUTES) * OT_BLOCK_MINUTES
    days.push({ date, kind, problem, pairs: pairs.length, hours: round2(minutes / 60), ot_hours: round2(ot / 60), rest_hours: round2(restMinutes / 60) })
  }

  const worked = days.filter((day) => day.pairs > 0)
  const paid = otEligible ? days.filter((day) => !day.problem && day.hours > 0) : []
  const otOn = (kind) => round2(paid.filter((day) => day.kind === kind).reduce((total, day) => total + day.ot_hours, 0))
  return {
    days,
    problems,
    ot_eligible: Boolean(otEligible),
    rule: { work_start: workStart, work_end: hhmm(workHours.work_end || DEFAULT_WORK_HOURS.work_end), break_minutes: breakMinutes, normal_hours: Number(hoursPerDay), block_minutes: OT_BLOCK_MINUTES },
    days_worked: worked.length,
    total_hours: round2(worked.reduce((total, day) => total + day.hours, 0)),
    jam_ot_biasa: otOn('normal'),
    jam_normal_hari_rehat: paid.filter((day) => day.kind === 'rest_day' && day.rest_hours > 0).map((day) => day.rest_hours),
    hari_kerja_cuti_umum: paid.filter((day) => day.kind === 'public_holiday').length,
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
