// Run: node src/lib/payroll/month.test.js
import assert from 'node:assert/strict'
import { buildEngineInput, countUplDays, daysNotEmployed, defaultAdjustments, defaultPayDate, employedInMonth, monthRange, pcbYearToDate, previousMonth, summarizeAbsences, summarizeAttendance } from './month.js'
import { janaSlipTeks, keJson, kiraPayroll } from './payroll_engine.js'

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
  assert.equal(result.kadar.hrp, '12.50')
  assert.equal(result.pendapatan.ot_hari_biasa, '18.75') // 1h x 12.50 x 1.5
  assert.equal(result.pendapatan.tolak_upl, '86.67') // 2600 / 30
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
  assert.equal(r.pendapatan.gaji_pokok_terlaras, '1870.96')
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
  assert.equal(joiner.pendapatan.gaji_pokok_terlaras, '1933.33')
})

test('leaver: deduction above basic salary cannot be taken, warning shown', () => {
  // Left 20 Nov: Dec basic is fully pro-rated away, so the Nov ABSENT cannot be deducted in the Dec run.
  const r = slipFor({ month: '2026-12', variablesMonth: '2026-11', absentDays: 1, profile: { ...base, date_left: '2026-11-20' } })
  assert.equal(r.pendapatan.gaji_pokok_terlaras, '0.00')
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

console.log(`\n${passed} tests passed`)
