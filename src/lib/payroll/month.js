// Monthly aggregation: turns workshop attendance + leave + salary profile into payroll engine input.
// Pure functions (no Supabase) so they can be tested in isolation.
import Decimal from 'decimal.js'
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

/** 'YYYY-MM' of the month before. Salary is paid on the 28th, so OT / rest day / holiday / UPL / ABSENT come from this month. */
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

/** Approved leave (any type) covering `date`, or undefined. */
function leaveOn(leaves, staffId, date) {
  return leaves.find((leave) => leave.staff_id === staffId && leave.status === 'Approved' && leave.start_date <= date && leave.end_date >= date)
}

/** AWOL warning threshold: more than this many consecutive working days absent (s15(2) Employment Act 1955). */
export const AWOL_CONSECUTIVE_DAYS = 2

const shortDate = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * Active ABSENT days (unauthorised absence, s18A) for one staff member in the month, from the workshop table
 * `attendance_absences`. Only rows with status 'absent' count. A date is NOT deducted (and is listed in `problems`
 * for the admin to check) when it has a clock-in, an Approved leave (UPL is then counted once, as UPL; MC/AL are paid),
 * falls on a rest day or public holiday, or is outside the employment dates.
 * `awol` lists runs of deducted ABSENT dates longer than AWOL_CONSECUTIVE_DAYS working days (rest days and public
 * holidays in between are skipped, they do not break the run). Warning only.
 */
/** Malaysia-time dates on which the staff member clocked in. */
function clockInDatesOf(attendance, staffId) {
  return new Set(attendance.filter((a) => a.staff_id === staffId && a.type === 'in').map((a) => localDate(a.timestamp)))
}

/**
 * ABSENT dates (status 'absent') between `from` and `to`, split into valid ones (deducted under s18A) and
 * ones with an issue (clock-in, Approved leave, rest day, public holiday, outside employment dates).
 */
function checkAbsences({ absences, attendance, leaves, staffId, from, to, holidayDates, profile, restDay }) {
  const clockInDates = clockInDatesOf(attendance, staffId)
  const candidates = [...new Set(absences
    .filter((row) => row.staff_id === staffId && row.status === 'absent' && row.absence_date >= from && row.absence_date <= to)
    .map((row) => row.absence_date))].sort()
  const dates = []
  const problems = []
  for (const date of candidates) {
    const leave = leaveOn(leaves, staffId, date)
    let issue = null
    if (clockInDates.has(date)) issue = 'marked ABSENT but has a clock-in. Not deducted; update the ABSENT record in the workshop app.'
    else if (leave && leave.type === 'UPL') issue = 'ABSENT and Approved UPL on the same date. Counted once, as UPL; update the ABSENT record in the workshop app.'
    else if (leave) issue = `ABSENT and Approved ${leave.type} on the same date. Paid leave, not deducted; update the ABSENT record in the workshop app.`
    else if (holidayDates.has(date)) issue = 'ABSENT on a public holiday. Not deducted (not a working day).'
    else if (dayOfWeek(date) === restDay) issue = 'ABSENT on a rest day (Sunday). Not deducted (not a working day).'
    else if ((profile.date_joined && date < profile.date_joined) || (profile.date_left && date > profile.date_left)) issue = 'ABSENT outside the employment dates. Not deducted.'
    if (issue) problems.push(`${date}: ${issue}`)
    else dates.push(date)
  }
  return { dates, problems }
}

export function summarizeAbsences({ absences = [], attendance = [], leaves = [], staffId, month, holidayDates = new Set(), profile = {}, restDay = REST_DAY }) {
  const { start, end } = monthRange(month)
  const { dates, problems } = checkAbsences({ absences, attendance, leaves, staffId, from: start, to: end, holidayDates, profile, restDay })

  // Consecutive working days: walk from each deducted date to the next, skipping rest days and public holidays.
  const isWorkingDay = (date) => dayOfWeek(date) !== restDay && !holidayDates.has(date)
  const runs = []
  for (const date of dates) {
    const run = runs[runs.length - 1]
    if (run) {
      let next = addDays(run[run.length - 1], 1)
      while (next < date && !isWorkingDay(next)) next = addDays(next, 1)
      if (next === date) { run.push(date); continue }
    }
    runs.push([date])
  }
  const awol = runs.filter((run) => run.length > AWOL_CONSECUTIVE_DAYS)
    .map((run) => ({ from: run[0], to: run[run.length - 1], days: run.length, warning: `Check AWOL process (s15(2)): absent ${run.length} working days in a row (${shortDate(run[0])} – ${shortDate(run[run.length - 1])}).` }))
  return { dates, days: dates.length, problems, awol }
}

/** Days either side of the variables month read for s60D(2): enough for a holiday block and the working days around it. */
export const HOLIDAY_WINDOW_DAYS = 14

/** Date range to load for one variables month: the month plus HOLIDAY_WINDOW_DAYS either side. */
export function holidayWindow(month) {
  const { start, end } = monthRange(month)
  return { from: addDays(start, -HOLIDAY_WINDOW_DAYS), to: addDays(end, HOLIDAY_WINDOW_DAYS) }
}

/**
 * Possible loss of holiday pay under Employment Act 1955 s60D(2): absent without consent on the working day
 * immediately before or after a public holiday, or a run of consecutive public holidays (a rest day in between does
 * not break the run). Only valid ABSENT dates count (as `summarizeAbsences` would deduct them); Approved UPL/MC/AL do
 * not. Applies to every staff member: the First Schedule (para 1A) only excludes s60D(3) and (4) above RM4,000.
 * Flags each holiday of the block that falls in `month`, inside the employment dates, not on a rest day (its
 * substitute day carries the pay), not inside Approved leave and without a clock-in. Whether there was a reasonable excuse is the admin's call.
 * `holidays`: [{ holiday_date, name }] covering at least `holidayWindow(month)`; absences/attendance/leaves likewise.
 */
export function detectHolidayPayForfeits({ absences = [], attendance = [], leaves = [], holidays = [], staffId, month, profile = {}, restDay = REST_DAY }) {
  const { start, end } = monthRange(month)
  const { from, to } = holidayWindow(month)
  const names = new Map(holidays.map((h) => [h.holiday_date, h.name]))
  const holidayDates = new Set(names.keys())
  const isWorkingDay = (date) => dayOfWeek(date) !== restDay && !holidayDates.has(date)
  const valid = new Set(checkAbsences({ absences, attendance, leaves, staffId, from, to, holidayDates, profile, restDay }).dates)
  const clockIns = clockInDatesOf(attendance, staffId)
  const employed = (date) => !(profile.date_joined && date < profile.date_joined) && !(profile.date_left && date > profile.date_left)

  // Blocks of public holidays with only rest days / other holidays between them.
  const blocks = []
  for (const date of [...holidayDates].sort()) {
    const block = blocks[blocks.length - 1]
    if (block) {
      let next = addDays(block[block.length - 1], 1)
      while (next < date && !isWorkingDay(next)) next = addDays(next, 1)
      if (next === date) { block.push(date); continue }
    }
    blocks.push([date])
  }
  const step = (date, dir) => {
    let d = addDays(date, dir)
    for (let i = 0; i < 31 && !isWorkingDay(d); i += 1) d = addDays(d, dir)
    return d
  }

  const flags = []
  for (const block of blocks) {
    if (block[block.length - 1] < start || block[0] > end) continue
    const before = step(block[0], -1)
    const after = step(block[block.length - 1], 1)
    const absentDates = [before, after].filter((d) => valid.has(d))
    if (!absentDates.length) continue
    for (const date of block) {
      // A holiday inside Approved leave is not flagged: UPL already leaves it unpaid (calendar days), and for MC/AL
      // s60D(1B) gives a substitute day instead.
      if (date < start || date > end || !employed(date) || dayOfWeek(date) === restDay || clockIns.has(date) || leaveOn(leaves, staffId, date)) continue
      flags.push({ date, name: names.get(date) || '', absent_dates: absentDates, block_from: block[0], block_to: block[block.length - 1] })
    }
  }
  return { flags, dates: flags.map((f) => f.date) }
}

/** Holiday dates the admin ticked (`adjustments.cuti_umum_hilang`) that were actually detected. Others are ignored. */
export function forfeitedHolidayDates(adjustments, detectedDates = []) {
  const detected = new Set(detectedDates)
  return [...new Set(Array.isArray(adjustments?.cuti_umum_hilang) ? adjustments.cuti_umum_hilang : [])].filter((d) => detected.has(d)).sort()
}

/**
 * Suspension days (Employment Act 1955 s14) for one staff member in `month` (the variables month, like UPL/ABSENT),
 * from live `payroll_hr_case_events` of type 'suspension'. Decided by Paan (17 Dis 2026): calendar days, deducted at
 * wages ÷ days in that month × days × (100% − pay %), one line per case.
 * A day is NOT deducted (and is listed in `problems`) when it is outside the employment dates, has Approved UPL or a
 * valid ABSENT (already unpaid: never charged twice), has a clock-in (staff worked: check the suspension dates), or is
 * already covered by another suspension entry (the lower pay % is used). Inquiry suspension of a case that already has a
 * live 'wages_restored' entry is not deducted at all: no misconduct, full pay (s14(2) proviso).
 * `absentDates`: valid ABSENT dates from `summarizeAbsences` for the same month.
 * Returns { lines: [{ case_id, kind, pay_percent, days, from, to }], problems, signature }.
 */
export function summarizeSuspensions({ events = [], attendance = [], leaves = [], absentDates = [], staffId, month, profile = {} }) {
  const { start, end } = monthRange(month)
  const live = events.filter((e) => !e.voided_at && e.staff_id === staffId)
  const restored = new Set(live.filter((e) => e.event_type === 'wages_restored').map((e) => e.case_id))
  const absent = new Set(absentDates)
  const clockIns = clockInDatesOf(attendance, staffId)
  const employed = (date) => !(profile.date_joined && date < profile.date_joined) && !(profile.date_left && date > profile.date_left)
  // Lowest pay first, so a date covered twice keeps the larger deduction.
  const suspensions = live
    .filter((e) => e.event_type === 'suspension' && e.suspension_start <= end && e.suspension_end >= start)
    .sort((a, b) => Number(a.pay_percent) - Number(b.pay_percent) || (a.suspension_start < b.suspension_start ? -1 : 1))
  const taken = new Set()
  const problems = []
  const byKey = new Map()
  for (const e of suspensions) {
    const pay = Number(e.pay_percent)
    if (e.suspension_kind === 'inquiry' && restored.has(e.case_id)) continue
    if (!(pay < 100)) continue
    for (let date = e.suspension_start < start ? start : e.suspension_start; date <= end && date <= e.suspension_end; date = addDays(date, 1)) {
      const leave = leaveOn(leaves, staffId, date)
      let issue = null
      if (!employed(date)) issue = 'suspension outside the employment dates. Not deducted.'
      else if (leave && leave.type === 'UPL') issue = 'suspension and Approved UPL on the same date. Deducted once, as UPL.'
      else if (absent.has(date)) issue = 'suspension and ABSENT on the same date. Deducted once, as ABSENT.'
      else if (clockIns.has(date)) issue = 'suspended but has a clock-in. Not deducted; check the suspension dates in HR.'
      else if (taken.has(date)) issue = 'covered by two suspension entries. Deducted once.'
      if (issue) { problems.push(`${date}: ${issue}`); continue }
      taken.add(date)
      const key = `${e.case_id}|${e.suspension_kind}|${pay}`
      if (!byKey.has(key)) byKey.set(key, { case_id: e.case_id, kind: e.suspension_kind, pay_percent: pay, days: 0, from: date, to: date })
      const line = byKey.get(key)
      line.days += 1
      if (date < line.from) line.from = date
      if (date > line.to) line.to = date
    }
  }
  const lines = [...byKey.values()].sort((a, b) => (a.from < b.from ? -1 : 1))
  return { lines, problems, signature: lines.map((l) => `${l.case_id}:${l.kind}:${l.pay_percent}:${l.days}`).join(',') }
}

/**
 * Wages withheld during an inquiry suspension still to be paid back (s14(2) proviso), per case, for one staff member.
 * Only cases with a live 'wages_restored' entry. Amount = what FINALISED payslips deducted for that case
 * (`tolak_gantung_butiran`, inquiry only) minus what finalised payslips already paid back (`pulangan_gantung_butiran`).
 * `finalisedItems`: this staff member's payroll_items from finalised runs (any year).
 * Returns [{ case_id, amount: 'X.XX', restored_on }].
 */
export function pendingWageRestorations({ events = [], finalisedItems = [], staffId }) {
  const restoredOn = new Map()
  for (const e of events) {
    if (e.voided_at || e.staff_id !== staffId || e.event_type !== 'wages_restored') continue
    if (!restoredOn.has(e.case_id) || e.event_date < restoredOn.get(e.case_id)) restoredOn.set(e.case_id, e.event_date)
  }
  const out = []
  for (const [caseId, date] of restoredOn) {
    let due = new Decimal(0)
    for (const item of finalisedItems) {
      if (item.staff_id && item.staff_id !== staffId) continue
      const p = item.result?.pendapatan || {}
      for (const g of p.tolak_gantung_butiran || []) if (g.kes === caseId && g.jenis === 'inquiry') due = due.plus(g.jumlah || 0)
      for (const r of p.pulangan_gantung_butiran || []) if (r.kes === caseId) due = due.minus(r.jumlah || 0)
    }
    if (due.gt(0)) out.push({ case_id: caseId, amount: due.toFixed(2), restored_on: date })
  }
  return out.sort((a, b) => (a.restored_on < b.restored_on ? -1 : 1))
}

/** Cases the admin ticked (`adjustments.gantung_dipulang`) that still have wages to pay back. Others are ignored. */
export function restoredWageLines(adjustments, pending = []) {
  const ticked = new Set(Array.isArray(adjustments?.gantung_dipulang) ? adjustments.gantung_dipulang : [])
  return pending.filter((p) => ticked.has(p.case_id))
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
    // s60D(2): holiday dates the admin decided to forfeit (no reasonable excuse). Default: none, paid in full.
    cuti_umum_hilang: [],
    // s14(2): case ids whose withheld suspension wages are paid back in this run. Default: none (admin ticks).
    gantung_dipulang: [],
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
 * `uplDays`, `absentDays` and the attendance-based adjustments come from `variablesMonth` (the previous month, by default).
 * `forfeitableHolidays`: dates from `detectHolidayPayForfeits`; only those ticked in `adjustments.cuti_umum_hilang` are
 * deducted (ORP each, s60D(2)).
 * `suspensionLines`: from `summarizeSuspensions` for `variablesMonth` (deducted at that month's daily rate).
 * `pendingRestorations`: from `pendingWageRestorations`; only cases ticked in `adjustments.gantung_dipulang` are paid.
 */
export function buildEngineInput({ person, profile, month, uplDays, absentDays = 0, forfeitableHolidays = [], suspensionLines = [], pendingRestorations = [], adjustments, pcbYtd = { y: 0, k: 0, x: 0, z: 0 }, variablesMonth = month }) {
  const { days } = monthRange(month)
  // The engine deducts UPL at gaji_pokok / jumlah_hari_bulan. Scale the days so the deduction uses the
  // daily rate of the month in which the UPL was taken: (basic / days) x upl x days / daysPrev = basic / daysPrev x upl.
  const daysOfUplMonth = monthRange(variablesMonth).days
  const uplForEngine = uplDays && daysOfUplMonth !== days ? (uplDays * days) / daysOfUplMonth : uplDays
  // ABSENT (s18A) uses the same formula as UPL: basic / days of the ABSENT month x days.
  const absentForEngine = absentDays && daysOfUplMonth !== days ? (absentDays * days) / daysOfUplMonth : absentDays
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
    hari_absent: absentForEngine || 0,
    hari_cuti_umum_hilang: forfeitedHolidayDates(adjustments, forfeitableHolidays).length,
    gantung_kerja: suspensionLines.map((l) => ({ kes: l.case_id, jenis: l.kind, hari: l.days, peratus_bayar: String(l.pay_percent), hari_bulan: daysOfUplMonth })),
    pulangan_gantung: restoredWageLines(adjustments, pendingRestorations).map((r) => ({ kes: r.case_id, jumlah: r.amount })),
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
