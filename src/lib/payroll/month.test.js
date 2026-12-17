// Run: node src/lib/payroll/month.test.js
import assert from 'node:assert/strict'
import { buildEngineInput, countUplDays, daysNotEmployed, defaultAdjustments, defaultPayDate, detectHolidayPayForfeits, employedInMonth, forfeitedHolidayDates, holidayWindow, monthRange, pcbYearToDate, pendingWageRestorations, previousMonth, restoredWageLines, summarizeAbsences, summarizeAttendance, summarizeSuspensions } from './month.js'
import { janaSlipTeks, keJson, kiraPayroll } from './payroll_engine.js'
import { payslipHtml } from './payslip.js'

let passed = 0
function test(name, fn) {
  try { fn(); passed += 1; console.log(`  ✓ ${name}`) } catch (error) { console.error(`  ✗ ${name}\n    ${error.message}`); process.exitCode = 1 }
}
// Malaysia time is UTC+8: 09:00 MYT = 01:00Z
const at = (date, hhmm) => `${date}T${hhmm}:00+08:00`
const rec = (date, inTime, outTime) => [{ type: 'in', timestamp: at(date, inTime) }, { type: 'out', timestamp: at(date, outTime) }]

console.log('month.js')

test('monthRange handles 28/30/31 day months', () => {
  assert.deepEqual(monthRange('2026-02'), { period: '2026-02-01', start: '2026-02-01', end: '2026-02-28', days: 28 })
  assert.equal(monthRange('2026-11').days, 30)
  assert.equal(monthRange('2026-12').days, 31)
})

test('normal day OT, Sunday rest day, public holiday', () => {
  // 2026-11-02 is Monday, 2026-11-08 is Sunday, 2026-11-10 marked as holiday (Tuesday)
  const records = [...rec('2026-11-02', '09:00', '19:30'), ...rec('2026-11-03', '09:00', '17:00'), ...rec('2026-11-08', '09:00', '13:00'), ...rec('2026-11-10', '09:00', '19:00')]
  const s = summarizeAttendance(records, { hoursPerDay: 7.5, holidayDates: new Set(['2026-11-10']), month: '2026-11' })
  assert.equal(s.days_worked, 4)
  assert.equal(s.jam_ot_biasa, 2) // Monday 10.5h - 1h break - 7.5
  assert.deepEqual(s.jam_normal_hari_rehat, [3]) // Sunday 4h - 1h break
  assert.equal(s.hari_kerja_cuti_umum, 1)
  assert.equal(s.jam_ot_cuti_umum, 1.5) // 10h - 1h break - 7.5
  assert.equal(s.problems.length, 0)
})

test('late-night clock in uses Malaysia date, records outside month ignored', () => {
  const records = [{ type: 'in', timestamp: '2026-10-31T23:30:00+08:00' }, { type: 'out', timestamp: '2026-11-01T00:30:00+08:00' }, ...rec('2026-11-04', '08:00', '16:00')]
  const s = summarizeAttendance(records, { hoursPerDay: 7.5, month: '2026-11' })
  assert.equal(s.days.find((d) => d.date === '2026-11-04').hours, 6) // counted from 09:00, minus 1h break
  assert.ok(s.problems.some((p) => p.startsWith('2026-11-01'))) // out without matching in on 1 Nov
})

test('unmatched clock-in is reported', () => {
  const s = summarizeAttendance([{ type: 'in', timestamp: at('2026-11-05', '09:00') }], { hoursPerDay: 8, month: '2026-11' })
  assert.equal(s.problems.length, 1)
  assert.equal(s.days_worked, 0)
})

test('UPL days are clipped to the month and only Approved UPL counts', () => {
  const leaves = [
    { staff_id: 'a', type: 'UPL', status: 'Approved', start_date: '2026-10-30', end_date: '2026-11-02' },
    { staff_id: 'a', type: 'UPL', status: 'Pending', start_date: '2026-11-10', end_date: '2026-11-10' },
    { staff_id: 'a', type: 'AL', status: 'Approved', start_date: '2026-11-12', end_date: '2026-11-12' },
    { staff_id: 'b', type: 'UPL', status: 'Approved', start_date: '2026-11-12', end_date: '2026-11-12' },
  ]
  assert.equal(countUplDays(leaves, 'a', '2026-11'), 2)
})

test('pro-rata days for joiners and leavers', () => {
  assert.equal(daysNotEmployed({ date_joined: '2026-11-11' }, '2026-11'), 10)
  assert.equal(daysNotEmployed({ date_left: '2026-11-20' }, '2026-11'), 10)
  assert.equal(daysNotEmployed({ date_joined: '2026-10-01', date_left: null }, '2026-11'), 0)
  assert.equal(employedInMonth({ date_left: '2026-10-31' }, '2026-11'), false)
  assert.equal(employedInMonth({ date_joined: '2026-12-01' }, '2026-11'), false)
})

test('end to end: attendance -> engine input -> payslip', () => {
  const records = [...rec('2026-11-02', '09:00', '19:00')]
  const summary = summarizeAttendance(records, { hoursPerDay: 8, month: '2026-11' })
  const profile = { basic_salary: '2600', fixed_allowance: '200', working_hours_per_day: '8', is_manual_worker: false, epf_eligible: true, socso_eligible: true, eis_eligible: true, marital_status: 'berkahwin', spouse_has_income: true, children_count: 2 }
  const input = buildEngineInput({ person: { full_name: 'Test Staff' }, profile, month: '2026-11', uplDays: 1, adjustments: defaultAdjustments(summary) })
  assert.equal(input.jam_ot_biasa, 1) // 10h - 1h break - 8h
  assert.equal(input.status_perkahwinan, 'bujang') // spouse has income -> no spouse relief
  const result = keJson(kiraPayroll(input))
  // Wages = basic 2600 + fixed allowance 200 = 2800: ORP 2800 / 26 = 107.69, HRP / 8h = 13.46
  assert.equal(result.kadar.hrp, '13.46')
  assert.equal(result.pendapatan.ot_hari_biasa, '20.19') // 1h x 13.46 x 1.5
  assert.equal(result.pendapatan.tolak_upl, '93.33') // (2600 + 200) / 30, allowance pro-rated too
})

test('official PCB with year-to-date from earlier finalised months', () => {
  // LHDN example: RM5,500, married spouse working (KA3), 3 children. Feb with January paid RM110.
  const profile = { basic_salary: '5500', fixed_allowance: '0', working_hours_per_day: '8', marital_status: 'berkahwin', spouse_has_income: true, children_count: 3 }
  const january = keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'L' }, profile, month: '2025-01', uplDays: 0, adjustments: defaultAdjustments({ jam_ot_biasa: 0, jam_normal_hari_rehat: [], hari_kerja_cuti_umum: 0, jam_ot_cuti_umum: 0 }) })))
  assert.equal(january.potongan_pekerja.pcb, '110.00')
  const ytd = pcbYearToDate([{ result: january, gross_pay: january.pendapatan.gaji_kasar }])
  assert.deepEqual(ytd, { y: 5500, k: 605, x: 110, z: 0 })
  const february = keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'L' }, profile, month: '2025-02', uplDays: 0, adjustments: defaultAdjustments({ jam_ot_biasa: 0, jam_normal_hari_rehat: [], hari_kerja_cuti_umum: 0, jam_ot_cuti_umum: 0 }), pcbYtd: ytd })))
  assert.equal(february.pcb_butiran.k2, '279.00')
  assert.equal(february.potongan_pekerja.pcb, '110.00')
})

test('pay on the 28th: previous month for OT/UPL, default pay date', () => {
  assert.equal(previousMonth('2026-11'), '2026-10')
  assert.equal(previousMonth('2026-01'), '2025-12')
  assert.equal(defaultPayDate('2026-11'), '2026-11-28')
})

test('UPL from the previous month uses that month\'s daily rate', () => {
  // Pay month Nov (30 days), UPL 1 day in Oct (31 days): deduction = 2600 / 31 = 83.87
  const profile = { basic_salary: '2600', fixed_allowance: '0', working_hours_per_day: '8' }
  const adjustments = defaultAdjustments({ jam_ot_biasa: 0, jam_normal_hari_rehat: [], hari_kerja_cuti_umum: 0, jam_ot_cuti_umum: 0 })
  const nov = keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'U' }, profile, month: '2026-11', uplDays: 1, adjustments, variablesMonth: '2026-10' })))
  assert.equal(nov.pendapatan.tolak_upl, '83.87')
  // Pay month Dec (31 days), UPL 2 days in Nov (30 days): deduction = 2600 / 30 x 2 = 173.33
  const dec = keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'U' }, profile, month: '2026-12', uplDays: 2, adjustments, variablesMonth: '2026-11' })))
  assert.equal(dec.pendapatan.tolak_upl, '173.33')
})

// OT by working hours: 09:00-18:00, 60-minute break, 7.5 normal hours, 15-minute blocks rounded down.
const otOf = (inTime, outTime, opts = {}) => summarizeAttendance(rec('2026-11-02', inTime, outTime), { hoursPerDay: 7.5, month: '2026-11', otEligible: true, workHours: { work_start: '09:00', work_end: '18:00', break_minutes: 60 }, ...opts }).jam_ot_biasa

test('a) on time in, on time out = OT 30 minutes', () => assert.equal(otOf('09:00', '18:00'), 0.5))
test('b) 10 minutes late, out on time = OT 15 minutes (20 min rounded down)', () => assert.equal(otOf('09:10', '18:00'), 0.25))
test('c) 30 minutes late = OT 0', () => assert.equal(otOf('09:30', '18:00'), 0))
test('d) on time in, 1 hour late out = OT 1h30', () => assert.equal(otOf('09:00', '19:00'), 1.5))
test('e) staff not eligible for OT = OT 0, no rest day or holiday pay', () => {
  const records = [...rec('2026-11-02', '09:00', '19:00'), ...rec('2026-11-08', '09:00', '18:00'), ...rec('2026-11-10', '09:00', '19:00')]
  const s = summarizeAttendance(records, { hoursPerDay: 7.5, holidayDates: new Set(['2026-11-10']), month: '2026-11', otEligible: false })
  assert.equal(s.jam_ot_biasa, 0)
  assert.deepEqual(s.jam_normal_hari_rehat, [])
  assert.equal(s.hari_kerja_cuti_umum, 0)
  assert.equal(s.jam_ot_cuti_umum, 0)
  assert.equal(s.days_worked, 3)
})
test('early clock in counts from work start', () => assert.equal(otOf('08:30', '18:00'), 0.5))
test('clock in before 08:00 still counts from 09:00', () => {
  assert.equal(otOf('07:40', '18:00'), 0.5)
  const s = summarizeAttendance(rec('2026-11-02', '07:40', '18:00'), { hoursPerDay: 7.5, month: '2026-11' })
  assert.equal(s.total_hours, 8) // 09:00-18:00 minus 1h break, not 07:40-18:00
})
test('clock in and out before work start = 0 hours', () => {
  const s = summarizeAttendance(rec('2026-11-02', '07:30', '08:45'), { hoursPerDay: 7.5, month: '2026-11' })
  assert.equal(s.total_hours, 0)
  assert.equal(s.jam_ot_biasa, 0)
})
test('clock in without clock out: listed in problems, no OT that day', () => {
  const records = [...rec('2026-11-02', '09:00', '19:00'), { type: 'in', timestamp: at('2026-11-03', '09:00') }]
  const s = summarizeAttendance(records, { hoursPerDay: 7.5, month: '2026-11' })
  assert.equal(s.jam_ot_biasa, 1.5)
  assert.equal(s.problems.length, 1)
  assert.ok(s.problems[0].startsWith('2026-11-03: clock in without clock out'))
})
test('day with a matched pair and a dangling clock in earns no OT', () => {
  const records = [...rec('2026-11-02', '09:00', '19:00'), { type: 'in', timestamp: at('2026-11-02', '19:30') }]
  const s = summarizeAttendance(records, { hoursPerDay: 7.5, month: '2026-11' })
  assert.equal(s.jam_ot_biasa, 0)
  assert.equal(s.days.find((d) => d.date === '2026-11-02').problem, true)
})
test('rest day hours are floored to 15-minute blocks', () => {
  const s = summarizeAttendance(rec('2026-11-08', '09:00', '14:10'), { hoursPerDay: 7.5, month: '2026-11' })
  assert.deepEqual(s.jam_normal_hari_rehat, [4]) // 5h10 - 1h = 4h10 -> 4h
})


// ABSENT (unauthorised absence, s18A): same formula as UPL, separate line, taken from the previous month.
console.log('ABSENT')
const absent = (staff_id, absence_date, status = 'absent') => ({ staff_id, absence_date, status })
const noAdj = defaultAdjustments({ jam_ot_biasa: 0, jam_normal_hari_rehat: [], hari_kerja_cuti_umum: 0, jam_ot_cuti_umum: 0 })
const base = { basic_salary: '2000', fixed_allowance: '0', working_hours_per_day: '7.5', marital_status: 'bujang' }
const slipFor = ({ month, variablesMonth, uplDays = 0, absentDays = 0, profile = base }) => keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile, month, uplDays, absentDays, adjustments: noAdj, variablesMonth })))

test('ABSENT only: active rows in the month, leave/present rows ignored', () => {
  // 2026-11-03 Tue, 2026-11-04 Wed
  const rows = [absent('a', '2026-11-03'), absent('a', '2026-11-04'), absent('a', '2026-11-05', 'leave'), absent('a', '2026-11-06', 'present'), absent('b', '2026-11-03'), absent('a', '2026-10-30'), absent('a', '2026-12-01')]
  const s = summarizeAbsences({ absences: rows, staffId: 'a', month: '2026-11' })
  assert.deepEqual(s.dates, ['2026-11-03', '2026-11-04'])
  assert.equal(s.days, 2)
  assert.equal(s.problems.length, 0)
  assert.equal(s.awol.length, 0)
  // Pay month Dec (31 days), ABSENT 2 days in Nov (30 days): 2000 / 30 x 2 = 133.33, separate from UPL.
  const r = slipFor({ month: '2026-12', variablesMonth: '2026-11', absentDays: s.days })
  assert.equal(r.pendapatan.tolak_absent, '133.33')
  assert.equal(r.pendapatan.tolak_upl, '0.00')
  assert.equal(r.pendapatan.gaji_kasar, '1866.67')
})

test('ABSENT affects EPF/SOCSO/EIS/PCB exactly like UPL of the same days', () => {
  for (const [month, variablesMonth, n] of [['2026-12', '2026-11', 2], ['2027-02', '2027-01', 1], ['2027-03', '2027-02', 3]]) {
    const a = slipFor({ month, variablesMonth, absentDays: n })
    const u = slipFor({ month, variablesMonth, uplDays: n })
    assert.equal(a.pendapatan.tolak_absent, u.pendapatan.tolak_upl)
    assert.equal(a.pendapatan.gaji_kasar, u.pendapatan.gaji_kasar)
    assert.deepEqual(a.potongan_pekerja, u.potongan_pekerja)
    assert.deepEqual(a.caruman_majikan, u.caruman_majikan)
    assert.equal(a.gaji_bersih, u.gaji_bersih)
  }
})

test('ABSENT + UPL on different dates: two separate lines', () => {
  // Pay month Feb 2027, Jan 2027 has 31 days: 2000 / 31 = 64.52 each
  const leaves = [{ staff_id: 'a', type: 'UPL', status: 'Approved', start_date: '2027-01-05', end_date: '2027-01-05' }]
  const s = summarizeAbsences({ absences: [absent('a', '2027-01-06')], leaves, staffId: 'a', month: '2027-01' })
  assert.equal(s.days, 1)
  const r = slipFor({ month: '2027-02', variablesMonth: '2027-01', uplDays: countUplDays(leaves, 'a', '2027-01'), absentDays: s.days })
  assert.equal(r.pendapatan.tolak_upl, '64.52')
  assert.equal(r.pendapatan.tolak_absent, '64.52')
  assert.equal(r.pendapatan.wages_terlaras, '1870.96')
})

test('same date in UPL and ABSENT: counted once (as UPL) and listed in problems', () => {
  const leaves = [{ staff_id: 'a', type: 'UPL', status: 'Approved', start_date: '2026-11-03', end_date: '2026-11-04' }]
  const s = summarizeAbsences({ absences: [absent('a', '2026-11-03'), absent('a', '2026-11-05')], leaves, staffId: 'a', month: '2026-11' })
  assert.deepEqual(s.dates, ['2026-11-05'])
  assert.equal(countUplDays(leaves, 'a', '2026-11') + s.days, 3)
  assert.equal(s.problems.length, 1)
  assert.ok(s.problems[0].startsWith('2026-11-03') && s.problems[0].includes('Counted once, as UPL'))
})

test('ABSENT on paid leave (MC/AL) or with a clock-in is not deducted', () => {
  const leaves = [{ staff_id: 'a', type: 'MC', status: 'Approved', start_date: '2026-11-03', end_date: '2026-11-03' }, { staff_id: 'a', type: 'AL', status: 'Pending', start_date: '2026-11-05', end_date: '2026-11-05' }]
  const attendance = [{ staff_id: 'a', ...rec('2026-11-04', '09:00', '18:00')[0] }, { staff_id: 'b', ...rec('2026-11-05', '09:00', '18:00')[0] }]
  const s = summarizeAbsences({ absences: [absent('a', '2026-11-03'), absent('a', '2026-11-04'), absent('a', '2026-11-05')], leaves, attendance, staffId: 'a', month: '2026-11' })
  assert.deepEqual(s.dates, ['2026-11-05']) // Pending AL does not cancel ABSENT; another staff's clock-in does not count
  assert.equal(s.problems.length, 2)
  assert.ok(s.problems[0].includes('Approved MC'))
  assert.ok(s.problems[1].includes('clock-in'))
})

test('ABSENT on Sunday or public holiday is not deducted', () => {
  // 2026-11-08 Sunday, 2026-11-10 holiday
  const s = summarizeAbsences({ absences: [absent('a', '2026-11-08'), absent('a', '2026-11-10'), absent('a', '2026-11-11')], staffId: 'a', month: '2026-11', holidayDates: new Set(['2026-11-10']) })
  assert.deepEqual(s.dates, ['2026-11-11'])
  assert.equal(s.problems.length, 2)
})

test('ABSENT uses the daily rate of its own month: 28, 30 and 31 days', () => {
  assert.equal(slipFor({ month: '2027-03', variablesMonth: '2027-02', absentDays: 1 }).pendapatan.tolak_absent, '71.43') // 2000 / 28
  assert.equal(slipFor({ month: '2026-12', variablesMonth: '2026-11', absentDays: 1 }).pendapatan.tolak_absent, '66.67') // 2000 / 30
  assert.equal(slipFor({ month: '2027-02', variablesMonth: '2027-01', absentDays: 1 }).pendapatan.tolak_absent, '64.52') // 2000 / 31
})

test('new joiner / leaver mid month: ABSENT outside employment dates ignored', () => {
  const profile = { ...base, date_joined: '2026-11-10', date_left: '2026-11-20' }
  const s = summarizeAbsences({ absences: [absent('a', '2026-11-09'), absent('a', '2026-11-12'), absent('a', '2026-11-21')], staffId: 'a', month: '2026-11', profile })
  assert.deepEqual(s.dates, ['2026-11-12'])
  assert.equal(s.problems.filter((p) => p.includes('outside the employment dates')).length, 2)
  // Joiner (10 Nov): Dec pay month is a full month, 1 ABSENT day from Nov deducted at 2000 / 30
  const joiner = slipFor({ month: '2026-12', variablesMonth: '2026-11', absentDays: 1, profile: { ...base, date_joined: '2026-11-10' } })
  assert.equal(joiner.pendapatan.tolak_absent, '66.67')
  assert.equal(joiner.pendapatan.wages_terlaras, '1933.33')
})

test('leaver: deduction above basic salary cannot be taken, warning shown', () => {
  // Left 20 Nov: Dec basic is fully pro-rated away, so the Nov ABSENT cannot be deducted in the Dec run.
  const r = slipFor({ month: '2026-12', variablesMonth: '2026-11', absentDays: 1, profile: { ...base, date_left: '2026-11-20' } })
  assert.equal(r.pendapatan.wages_terlaras, '0.00')
  assert.ok(r.amaran.some((a) => a.includes('tidak dapat ditolak') && a.includes('66.67')))
  // No warning for a normal ABSENT deduction
  assert.ok(!slipFor({ month: '2026-12', variablesMonth: '2026-11', absentDays: 2 }).amaran.some((a) => a.includes('tidak dapat ditolak')))
})

test('AWOL warning: more than 2 consecutive working days, Sunday and holidays skipped', () => {
  // Sat 7 Nov, (Sun 8), Mon 9 = 2 working days: no warning
  assert.equal(summarizeAbsences({ absences: [absent('a', '2026-11-07'), absent('a', '2026-11-09')], staffId: 'a', month: '2026-11' }).awol.length, 0)
  // Sat 7, (Sun 8), Mon 9, (Tue 10 holiday), Wed 11 = 3 working days in a row
  const s = summarizeAbsences({ absences: [absent('a', '2026-11-07'), absent('a', '2026-11-09'), absent('a', '2026-11-11'), absent('a', '2026-11-13')], staffId: 'a', month: '2026-11', holidayDates: new Set(['2026-11-10']) })
  assert.equal(s.awol.length, 1)
  assert.deepEqual([s.awol[0].from, s.awol[0].to, s.awol[0].days], ['2026-11-07', '2026-11-11', 3])
  assert.ok(s.awol[0].warning.startsWith('Check AWOL process (s15(2))'))
  // A working day in between (Thu 12 Nov not absent) breaks the run
  assert.equal(summarizeAbsences({ absences: [absent('a', '2026-11-11'), absent('a', '2026-11-13'), absent('a', '2026-11-14')], staffId: 'a', month: '2026-11' }).awol.length, 0)
})

test('payslip text shows ABSENT as its own line only when present', () => {
  const withAbsent = janaSlipTeks(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile: base, month: '2026-12', uplDays: 0, absentDays: 1, adjustments: noAdj, variablesMonth: '2026-11' })))
  assert.ok(withAbsent.includes('Tolak ABSENT'))
  const without = janaSlipTeks(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile: base, month: '2026-12', uplDays: 0, adjustments: noAdj, variablesMonth: '2026-11' })))
  assert.ok(!without.includes('Tolak ABSENT'))
})

console.log('\ns60D(2) holiday pay forfeit')
// Nov 2026: Sat 7, Sun 8, Mon 9, Tue 10, Wed 11, Thu 12, Fri 13. 31 Dec 2026 = Thu, 1 Jan 2027 = Fri.
const ph = (...dates) => dates.map((holiday_date) => ({ holiday_date, name: `PH ${holiday_date}` }))
const detect = (opts) => detectHolidayPayForfeits({ staffId: 'a', month: '2026-11', ...opts })
const forfeitSlip = ({ profile = base, ticked = [], detected = ticked, month = '2026-12', variablesMonth = '2026-11' } = {}) => keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile, month, uplDays: 0, forfeitableHolidays: detected, adjustments: { ...noAdj, cuti_umum_hilang: ticked }, variablesMonth })))

test('ABSENT on Saturday before a Monday public holiday is flagged', () => {
  const r = detect({ absences: [absent('a', '2026-11-07')], holidays: ph('2026-11-09') })
  assert.deepEqual(r.dates, ['2026-11-09'])
  assert.deepEqual(r.flags[0].absent_dates, ['2026-11-07'])
  assert.equal(r.flags[0].name, 'PH 2026-11-09')
})

test('ABSENT after a 3-day Raya block flags all three; ticked = 3 x ORP', () => {
  const r = detect({ absences: [absent('a', '2026-11-13')], holidays: ph('2026-11-10', '2026-11-11', '2026-11-12') })
  assert.deepEqual(r.dates, ['2026-11-10', '2026-11-11', '2026-11-12'])
  const slip = forfeitSlip({ ticked: r.dates })
  assert.equal(slip.kadar.orp, '76.92')
  assert.equal(slip.pendapatan.hari_cuti_umum_hilang, '3')
  assert.equal(slip.pendapatan.tolak_cuti_umum_hilang, '230.76') // 76.92 x 3
  assert.equal(slip.pendapatan.gaji_kasar, '1769.24')
})

test('forfeit lowers gross and EPF/SOCSO/EIS/PCB like UPL of the same amount', () => {
  const slip = forfeitSlip({ ticked: ['2026-11-10', '2026-11-11', '2026-11-12'] })
  const full = forfeitSlip()
  assert.ok(Number(slip.potongan_pekerja.kwsp) < Number(full.potongan_pekerja.kwsp))
  assert.equal(slip.asas_caruman.kwsp, slip.pendapatan.gaji_kasar)
  assert.equal(slip.asas_caruman.perkeso_sip, slip.pendapatan.gaji_kasar)
  assert.equal(slip.potongan_pekerja.kwsp, '196.00') // 1769.24 -> band up to 1780 x 11% = 195.80, rounded up to RM196
})

test('Approved UPL/MC/AL before the holiday is not absence: no flag', () => {
  const leaves = [{ staff_id: 'a', type: 'UPL', status: 'Approved', start_date: '2026-11-07', end_date: '2026-11-07' }, { staff_id: 'a', type: 'MC', status: 'Approved', start_date: '2026-11-13', end_date: '2026-11-13' }]
  const r = detect({ absences: [absent('a', '2026-11-13')], leaves, holidays: ph('2026-11-09', '2026-11-12') })
  assert.deepEqual(r.dates, [])
})

test('staff who clocked in on a holiday is not flagged for that day', () => {
  const attendance = [{ staff_id: 'a', ...rec('2026-11-11', '09:00', '18:00')[0] }]
  const r = detect({ absences: [absent('a', '2026-11-13')], attendance, holidays: ph('2026-11-10', '2026-11-11', '2026-11-12') })
  assert.deepEqual(r.dates, ['2026-11-10', '2026-11-12'])
})

test('wages above RM4,000, not manual: forfeit still applies (s60D(2) not excluded by First Schedule 1A)', () => {
  const profile = { ...base, basic_salary: '5000', is_manual_worker: false }
  const slip = forfeitSlip({ profile, ticked: ['2026-11-09'] })
  assert.equal(slip.kadar.layak_ot, false)
  assert.equal(slip.pendapatan.tolak_cuti_umum_hilang, '192.31') // 5000 / 26
})

test('month boundary: ABSENT 31 Dec, public holiday 1 Jan', () => {
  const opts = { absences: [absent('a', '2026-12-31')], holidays: ph('2027-01-01') }
  assert.deepEqual(detect({ ...opts, month: '2027-01' }).dates, ['2027-01-01'])
  assert.deepEqual(detect({ ...opts, month: '2026-12' }).dates, []) // the holiday is settled in January's run
  assert.deepEqual(holidayWindow('2027-01'), { from: '2026-12-18', to: '2027-02-14' })
})

test('block across months: each month deducts only its own dates', () => {
  // Mon 30 Nov + Tue 1 Dec, ABSENT Wed 2 Dec
  const opts = { absences: [absent('a', '2026-12-02')], holidays: ph('2026-11-30', '2026-12-01') }
  assert.deepEqual(detect({ ...opts, month: '2026-11' }).dates, ['2026-11-30'])
  assert.deepEqual(detect({ ...opts, month: '2026-12' }).dates, ['2026-12-01'])
})

test('not ticked: paid in full', () => {
  const slip = forfeitSlip({ detected: ['2026-11-09'], ticked: [] })
  assert.equal(slip.pendapatan.tolak_cuti_umum_hilang, '0.00')
  assert.equal(slip.pendapatan.gaji_kasar, '2000.00')
  assert.ok(!janaSlipTeks(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile: base, month: '2026-12', uplDays: 0, adjustments: noAdj, variablesMonth: '2026-11' }))).includes('s60D(2)'))
})

test('ticked dates that were not detected are ignored', () => {
  assert.deepEqual(forfeitedHolidayDates({ cuti_umum_hilang: ['2026-11-09', '2026-11-20', '2026-11-09'] }, ['2026-11-09']), ['2026-11-09'])
  assert.deepEqual(forfeitedHolidayDates({}, ['2026-11-09']), [])
  assert.equal(forfeitSlip({ detected: [], ticked: ['2026-11-09'] }).pendapatan.tolak_cuti_umum_hilang, '0.00')
})

test('a Sunday inside the block does not break it', () => {
  // Sat 7 + Mon 9 holidays, Sun 8 rest day. ABSENT Tue 10 (after) or Fri 6 (before) flags both.
  assert.deepEqual(detect({ absences: [absent('a', '2026-11-10')], holidays: ph('2026-11-07', '2026-11-09') }).dates, ['2026-11-07', '2026-11-09'])
  assert.deepEqual(detect({ absences: [absent('a', '2026-11-06')], holidays: ph('2026-11-07', '2026-11-09') }).dates, ['2026-11-07', '2026-11-09'])
})

test('only the working day IMMEDIATELY before/after counts', () => {
  // ABSENT Fri 6, present Sat 7, holiday Mon 9
  assert.deepEqual(detect({ absences: [absent('a', '2026-11-06')], holidays: ph('2026-11-09') }).dates, [])
})

test('ABSENT that is not deducted (clock-in, outside employment) does not flag', () => {
  const attendance = [{ staff_id: 'a', ...rec('2026-11-07', '09:00', '18:00')[0] }]
  assert.deepEqual(detect({ absences: [absent('a', '2026-11-07')], attendance, holidays: ph('2026-11-09') }).dates, [])
  assert.deepEqual(detect({ absences: [absent('a', '2026-11-07')], holidays: ph('2026-11-09'), profile: { date_joined: '2026-11-08' } }).dates, [])
  // Holiday outside employment (left before it) is not flagged either
  assert.deepEqual(detect({ absences: [absent('a', '2026-11-07')], holidays: ph('2026-11-09'), profile: { date_left: '2026-11-08' } }).dates, [])
})

test('holiday listed on a Sunday is not flagged; its substitute day is', () => {
  // Sun 8 holiday, Mon 9 substitute, ABSENT Tue 10
  assert.deepEqual(detect({ absences: [absent('a', '2026-11-10')], holidays: ph('2026-11-08', '2026-11-09') }).dates, ['2026-11-09'])
})

test('holiday inside Approved UPL/MC/AL is not flagged (no double deduction)', () => {
  // UPL Mon 9 - Thu 12 covers holiday Thu 12; ABSENT Fri 13. Holiday Tue 10 also covered.
  const leaves = [{ staff_id: 'a', type: 'UPL', status: 'Approved', start_date: '2026-11-09', end_date: '2026-11-12' }]
  assert.deepEqual(detect({ absences: [absent('a', '2026-11-13')], leaves, holidays: ph('2026-11-12') }).dates, [])
  const mc = [{ staff_id: 'a', type: 'MC', status: 'Approved', start_date: '2026-11-10', end_date: '2026-11-10' }]
  assert.deepEqual(detect({ absences: [absent('a', '2026-11-13')], leaves: mc, holidays: ph('2026-11-10', '2026-11-11', '2026-11-12') }).dates, ['2026-11-11', '2026-11-12'])
})

test('other staff ABSENT does not flag', () => {
  assert.deepEqual(detect({ absences: [absent('b', '2026-11-07')], holidays: ph('2026-11-09') }).dates, [])
})

test('payslip text shows the s60D(2) line only when ticked', () => {
  const text = janaSlipTeks(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile: base, month: '2026-12', uplDays: 0, forfeitableHolidays: ['2026-11-09'], adjustments: { ...noAdj, cuti_umum_hilang: ['2026-11-09'] }, variablesMonth: '2026-11' })))
  assert.ok(text.includes('Tolak cuti umum s60D(2) (1 hari)'))
})

test('printed payslip shows the s60D(2) line with dates only when ticked', () => {
  const adjustments = { ...noAdj, cuti_umum_hilang: ['2026-11-09'] }
  const inputs = buildEngineInput({ person: { full_name: 'A' }, profile: base, month: '2026-12', uplDays: 0, forfeitableHolidays: ['2026-11-09'], adjustments, variablesMonth: '2026-11' })
  const result = keJson(kiraPayroll(inputs))
  const args = { person: { full_name: 'A' }, profile: base, period: '2026-12-01', payDate: '2026-12-28', company: {} }
  const html = payslipHtml({ ...args, item: { result, inputs: { ...inputs, adjustments }, attendance_summary: { holiday_forfeit: { dates: ['2026-11-09'] } } } })
  assert.ok(html.includes('Less: holiday pay forfeited – s60D(2) (1 day(s): 9 Nov)'))
  const plain = keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile: base, month: '2026-12', uplDays: 0, adjustments: noAdj, variablesMonth: '2026-11' })))
  assert.ok(!payslipHtml({ ...args, item: { result: plain, inputs: { adjustments: noAdj } } }).includes('s60D(2)'))
})

console.log('\nWages = basic + fixed allowance')
const withAllowance = { ...base, basic_salary: '3800', fixed_allowance: '300', working_hours_per_day: '7.5' }
const wagesSlip = (profile, extra = {}) => keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile, month: '2026-12', uplDays: 0, adjustments: { ...noAdj, ...extra }, variablesMonth: '2026-11' })))

test('ORP/HRP use basic + fixed allowance', () => {
  const r = wagesSlip({ ...withAllowance, is_manual_worker: true })
  assert.equal(r.kadar.asas_wages, '4100.00')
  assert.equal(r.kadar.orp, '157.69') // 4100 / 26
  assert.equal(r.kadar.hrp, '21.03') // / 7.5
})

test('basic RM3,800 + allowance RM300, not manual: above RM4,000, no statutory OT', () => {
  const r = wagesSlip({ ...withAllowance, is_manual_worker: false }, { jam_ot_biasa: 10 })
  assert.equal(r.kadar.layak_ot, false)
  assert.equal(r.pendapatan.ot_hari_biasa, '0.00')
  assert.ok(r.amaran.some((a) => a.includes('gaji pokok + elaun tetap') && a.includes('4,100.00')))
  // Same basic without the allowance stays within the limit
  assert.equal(wagesSlip({ ...withAllowance, fixed_allowance: '0', is_manual_worker: false }).kadar.layak_ot, true)
})

test('manual worker with allowance: OT at the wages HRP', () => {
  const r = wagesSlip({ ...withAllowance, is_manual_worker: true }, { jam_ot_biasa: 10 })
  assert.equal(r.pendapatan.ot_hari_biasa, '315.45') // 10 x 21.03 x 1.5
})

test('s60D(2) forfeit uses basic + allowance ORP', () => {
  const r = forfeitSlip({ profile: { ...withAllowance, is_manual_worker: true }, ticked: ['2026-11-09'] })
  assert.equal(r.pendapatan.tolak_cuti_umum_hilang, '157.69')
})

test('s18A pro-rata includes the fixed allowance (UPL, joiner)', () => {
  // Pay month Jan 2027 (31 days), variables Dec 2026 (31 days), UPL 2 days: 4100 / 31 x 2
  const upl = keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile: withAllowance, month: '2027-01', uplDays: 2, adjustments: noAdj, variablesMonth: '2026-12' })))
  assert.equal(upl.pendapatan.tolak_upl, '264.52')
  assert.equal(upl.pendapatan.gaji_kasar, '3835.48')
  // Joins 16 Jan 2027: 15 days not employed, paid 4100 / 31 x 16
  const joiner = keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile: { ...withAllowance, date_joined: '2027-01-16' }, month: '2027-01', uplDays: 0, adjustments: noAdj, variablesMonth: '2026-12' })))
  assert.equal(joiner.pendapatan.tolak_masuk_keluar, '1983.87')
  assert.equal(joiner.pendapatan.gaji_kasar, '2116.13')
})

test('no allowance: results unchanged (ORP = basic / 26)', () => {
  const r = wagesSlip(base)
  assert.equal(r.kadar.orp, '76.92')
  assert.equal(r.pendapatan.gaji_kasar, '2000.00')
})

console.log('\nSuspension (s14) and wages restored (s14(2))')
const suspEv = (over) => ({ id: Math.random().toString(), case_id: 'k1', staff_id: 'a', event_type: 'suspension', suspension_kind: 'inquiry', suspension_start: '2026-11-03', suspension_end: '2026-11-09', pay_percent: '50.00', event_date: '2026-11-03', voided_at: null, ...over })
const restoredEv = (over) => ({ id: Math.random().toString(), case_id: 'k1', staff_id: 'a', event_type: 'wages_restored', event_date: '2026-12-10', voided_at: null, ...over })
const suspSlip = ({ lines = [], pending = [], ticked = [], month = '2026-12', variablesMonth = '2026-11', profile = base } = {}) => keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile, month, uplDays: 0, suspensionLines: lines, pendingRestorations: pending, adjustments: { ...noAdj, gantung_dipulang: ticked }, variablesMonth })))

test('inquiry suspension 7 days at 50%: wages ÷ calendar days × 7 × 50%', () => {
  const s = summarizeSuspensions({ events: [suspEv()], staffId: 'a', month: '2026-11' })
  assert.deepEqual(s.lines, [{ case_id: 'k1', kind: 'inquiry', pay_percent: 50, days: 7, from: '2026-11-03', to: '2026-11-09' }])
  assert.equal(s.problems.length, 0)
  // Pay month Dec, suspension in Nov (30 days): 2000 / 30 x 7 x 50% = 233.33. Sunday 8 Nov counts (calendar days).
  const r = suspSlip({ lines: s.lines })
  assert.equal(r.pendapatan.tolak_gantung, '233.33')
  assert.equal(r.pendapatan.gaji_kasar, '1766.67')
  assert.deepEqual(r.pendapatan.tolak_gantung_butiran, [{ kes: 'k1', jenis: 'inquiry', hari: '7', peratus_bayar: '50', hari_bulan: '30', jumlah: '233.33' }])
})

test('suspension changes EPF/SOCSO/EIS/PCB exactly like UPL of the same unpaid days', () => {
  const lines = summarizeSuspensions({ events: [suspEv()], staffId: 'a', month: '2026-11' }).lines
  const g = suspSlip({ lines })
  const u = keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile: base, month: '2026-12', uplDays: 3.5, adjustments: noAdj, variablesMonth: '2026-11' })))
  assert.equal(g.pendapatan.tolak_gantung, u.pendapatan.tolak_upl)
  assert.equal(g.pendapatan.gaji_kasar, u.pendapatan.gaji_kasar)
  assert.deepEqual(g.potongan_pekerja, u.potongan_pekerja)
  assert.deepEqual(g.caruman_majikan, u.caruman_majikan)
})

test('punishment suspension (s14(1)(c)) 14 days without wages, 31-day month, wages include fixed allowance', () => {
  const ev = suspEv({ suspension_kind: 'punishment', pay_percent: '0.00', suspension_start: '2027-01-04', suspension_end: '2027-01-17' })
  const s = summarizeSuspensions({ events: [ev], staffId: 'a', month: '2027-01' })
  assert.equal(s.lines[0].days, 14)
  // (2000 + 200) / 31 x 14 = 993.55
  const r = suspSlip({ lines: s.lines, month: '2027-02', variablesMonth: '2027-01', profile: { ...base, fixed_allowance: '200' } })
  assert.equal(r.pendapatan.tolak_gantung, '993.55')
})

test('suspension across two months: each variables month takes its own days at its own daily rate', () => {
  const events = [suspEv({ suspension_start: '2026-11-25', suspension_end: '2026-12-08' })]
  const nov = summarizeSuspensions({ events, staffId: 'a', month: '2026-11' })
  const dec = summarizeSuspensions({ events, staffId: 'a', month: '2026-12' })
  assert.equal(nov.lines[0].days, 6)
  assert.equal(dec.lines[0].days, 8)
  assert.equal(suspSlip({ lines: nov.lines }).pendapatan.tolak_gantung, '200.00') // 2000/30 x 6 x 50%
  assert.equal(suspSlip({ lines: dec.lines, month: '2027-01', variablesMonth: '2026-12' }).pendapatan.tolak_gantung, '258.06') // 2000/31 x 8 x 50%
})

test('no double deduction: UPL, ABSENT, clock-in, outside employment, two entries on one date', () => {
  const leaves = [{ staff_id: 'a', type: 'UPL', status: 'Approved', start_date: '2026-11-03', end_date: '2026-11-03' }]
  const attendance = [{ staff_id: 'a', type: 'in', timestamp: at('2026-11-05', '09:00') }]
  const events = [suspEv(), suspEv({ case_id: 'k2', suspension_kind: 'punishment', pay_percent: '0.00', suspension_start: '2026-11-09', suspension_end: '2026-11-10' })]
  const s = summarizeSuspensions({ events, leaves, attendance, absentDates: ['2026-11-04'], staffId: 'a', month: '2026-11', profile: { date_left: '2026-11-09' } })
  // k2 (0% pay) takes 9 Nov first; 10 Nov is after date_left. k1 keeps 6, 7, 8 Nov (3 Nov UPL, 4 Nov ABSENT, 5 Nov clock-in, 9 Nov taken).
  assert.deepEqual(s.lines.map((l) => `${l.case_id}:${l.days}`), ['k1:3', 'k2:1'])
  assert.equal(s.problems.length, 5)
  assert.ok(s.problems.some((p) => p.startsWith('2026-11-03') && p.includes('UPL')))
  assert.ok(s.problems.some((p) => p.startsWith('2026-11-05') && p.includes('clock-in')))
})

test('voided entries, other staff, 100% pay and restored inquiry cases are not deducted', () => {
  const events = [suspEv({ voided_at: '2026-11-04T00:00:00Z' }), suspEv({ staff_id: 'b' }), suspEv({ case_id: 'k3', pay_percent: '100.00' }), suspEv({ case_id: 'k4' }), restoredEv({ case_id: 'k4' })]
  assert.deepEqual(summarizeSuspensions({ events, staffId: 'a', month: '2026-11' }).lines, [])
  // A restored case still deducts a punishment suspension (only inquiry wages are restored).
  const punish = suspEv({ case_id: 'k4', suspension_kind: 'punishment', pay_percent: '0.00', suspension_start: '2026-11-20', suspension_end: '2026-11-21' })
  assert.equal(summarizeSuspensions({ events: [...events, punish], staffId: 'a', month: '2026-11' }).lines[0].days, 2)
})

test('wages restored: finalised deduction minus earlier pay-back, per case, inquiry only', () => {
  const deducted = { staff_id: 'a', result: { pendapatan: { tolak_gantung_butiran: [{ kes: 'k1', jenis: 'inquiry', jumlah: '233.33' }, { kes: 'k9', jenis: 'punishment', jumlah: '500.00' }] } } }
  assert.deepEqual(pendingWageRestorations({ events: [], finalisedItems: [deducted], staffId: 'a' }), []) // not restored yet
  const pending = pendingWageRestorations({ events: [restoredEv(), restoredEv({ case_id: 'k9' })], finalisedItems: [deducted], staffId: 'a' })
  assert.deepEqual(pending, [{ case_id: 'k1', amount: '233.33', restored_on: '2026-12-10' }])
  const paidBack = { staff_id: 'a', result: { pendapatan: { pulangan_gantung_butiran: [{ kes: 'k1', jumlah: '233.33' }] } } }
  assert.deepEqual(pendingWageRestorations({ events: [restoredEv()], finalisedItems: [deducted, paidBack], staffId: 'a' }), [])
  assert.deepEqual(pendingWageRestorations({ events: [restoredEv({ voided_at: '2026-12-11T00:00:00Z' })], finalisedItems: [deducted], staffId: 'a' }), [])
})

test('pay-back only when ticked; adds to gross, EPF and SOCSO/EIS base, PCB as additional remuneration', () => {
  const pending = [{ case_id: 'k1', amount: '233.33', restored_on: '2026-12-10' }]
  assert.deepEqual(restoredWageLines({ gantung_dipulang: ['k1', 'kX'] }, pending), pending)
  const unticked = suspSlip({ pending, month: '2027-01', variablesMonth: '2026-12' })
  assert.equal(unticked.pendapatan.pulangan_gantung, '0.00')
  const r = suspSlip({ pending, ticked: ['k1'], month: '2027-01', variablesMonth: '2026-12' })
  assert.equal(r.pendapatan.pulangan_gantung, '233.33')
  assert.equal(r.pendapatan.gaji_kasar, '2233.33')
  assert.equal(r.asas_caruman.kwsp, '2233.33')
  assert.equal(r.asas_caruman.perkeso_sip, '2233.33')
  assert.equal(r.pcb_butiran.yt, '233.33')
  assert.deepEqual(r.pendapatan.pulangan_gantung_butiran, [{ kes: 'k1', jumlah: '233.33' }])
})

test('round trip: amount paid back equals amount deducted to the sen', () => {
  const lines = summarizeSuspensions({ events: [suspEv({ pay_percent: '66.67', suspension_start: '2026-11-02', suspension_end: '2026-11-12' })], staffId: 'a', month: '2026-11' }).lines
  const dec = suspSlip({ lines, profile: { ...base, basic_salary: '2345.67' } })
  const pending = pendingWageRestorations({ events: [restoredEv()], finalisedItems: [{ staff_id: 'a', result: dec }], staffId: 'a' })
  assert.equal(pending[0].amount, dec.pendapatan.tolak_gantung)
  assert.equal(suspSlip({ pending, ticked: ['k1'], month: '2027-01', variablesMonth: '2026-12' }).pendapatan.pulangan_gantung, dec.pendapatan.tolak_gantung)
})

test('engine refuses suspension input outside s14 (inquiry below 50%, paid punishment)', () => {
  const bad = (g) => kiraPayroll({ nama: 'A', gaji_pokok: 2000, jumlah_hari_bulan: 31, gantung_kerja: [g] })
  assert.equal(bad({ kes: 'k1', jenis: 'inquiry', hari: 3, peratus_bayar: '40', hari_bulan: 30 }).sekatan_proses, true)
  assert.equal(bad({ kes: 'k1', jenis: 'punishment', hari: 3, peratus_bayar: '50', hari_bulan: 30 }).sekatan_proses, true)
  assert.equal(bad({ kes: 'k1', jenis: 'inquiry', hari: 2.5, peratus_bayar: '50', hari_bulan: 30 }).sekatan_proses, true)
  assert.equal(bad({ kes: 'k1', jenis: 'inquiry', hari: 3, peratus_bayar: '50', hari_bulan: 30 }).sekatan_proses, false)
})

test('payslip text and printed payslip show suspension and pay-back lines only when present', () => {
  const lines = summarizeSuspensions({ events: [suspEv()], staffId: 'a', month: '2026-11' }).lines
  const inputs = buildEngineInput({ person: { full_name: 'A' }, profile: base, month: '2026-12', uplDays: 0, suspensionLines: lines, adjustments: noAdj, variablesMonth: '2026-11' })
  const raw = kiraPayroll(inputs)
  assert.ok(janaSlipTeks(raw).includes('Tolak gantung kerja s14 (7 hari)'))
  const args = { person: { full_name: 'A' }, profile: base, period: '2026-12-01', payDate: '2026-12-28', company: {} }
  assert.ok(payslipHtml({ ...args, item: { result: keJson(raw), inputs } }).includes('Less: suspension – s14 (7 day(s) at 50% pay)'))
  const plain = keJson(kiraPayroll(buildEngineInput({ person: { full_name: 'A' }, profile: base, month: '2026-12', uplDays: 0, adjustments: noAdj, variablesMonth: '2026-11' })))
  assert.ok(!janaSlipTeks(plain).includes('gantung'))
  assert.ok(!payslipHtml({ ...args, item: { result: plain, inputs: { adjustments: noAdj } } }).includes('suspension'))
  const back = suspSlip({ pending: [{ case_id: 'k1', amount: '233.33' }], ticked: ['k1'], month: '2027-01', variablesMonth: '2026-12' })
  assert.ok(payslipHtml({ ...args, item: { result: back, inputs: {} } }).includes('Wages restored – s14(2)'))
})

console.log(`\n${passed} tests passed`)
