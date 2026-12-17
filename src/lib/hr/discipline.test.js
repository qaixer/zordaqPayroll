// Run: node src/lib/hr/discipline.test.js
import assert from 'node:assert/strict'
import { activeWarnings, caseReminders, dueProcessGaps, needsWagesRestore, storagePath, suspensionsInMonth, toEventRow, validateEvent, validateUpload } from './discipline.js'

let passed = 0
function test(name, fn) {
  try { fn(); passed += 1; console.log(`  ✓ ${name}`) } catch (error) { console.error(`  ✗ ${name}\n    ${error.message}`); process.exitCode = 1 }
}

const kase = (over) => ({ id: 'k1', staff_id: 's1', case_type: 'gross', status: 'open', incident_date: '2026-12-01', ...over })
const ev = (event_type, over = {}) => ({ id: `${event_type}-${Math.random()}`, case_id: 'k1', staff_id: 's1', event_type, event_date: '2026-12-02', voided_at: null, ...over })
const susp = (over) => ev('suspension', { suspension_kind: 'inquiry', suspension_start: '2026-12-03', suspension_end: '2026-12-09', pay_percent: 50, ...over })
const form = (over) => ({ event_type: 'note', event_date: '2026-12-02', details: 'facts', ...over })
const kinds = (list) => list.map((r) => `${r.kind}:${r.level}`)

console.log('hr/discipline.js')

test('dismissal needs show cause and a DI finding of misconduct', () => {
  assert.equal(dueProcessGaps('gross', 'dismissal', []).length, 2)
  assert.equal(dueProcessGaps('gross', 'dismissal', [ev('show_cause_issued'), ev('di_finding', { di_result: 'not_proven' })]).length, 1)
  assert.deepEqual(dueProcessGaps('gross', 'dismissal', [ev('show_cause_issued'), ev('di_finding', { di_result: 'partly_proven' })]), [])
})

test('voided steps do not count', () => {
  const events = [ev('show_cause_issued', { voided_at: '2026-12-03T00:00:00Z' }), ev('di_finding', { di_result: 'proven' })]
  assert.equal(dueProcessGaps('gross', 'demotion', events).length, 1)
})

test('outcomes must fit the case type', () => {
  assert.equal(dueProcessGaps('performance', 'dismissal', []).length > 0, true)
  assert.equal(dueProcessGaps('minor', 'terminated_s15_2', []).length > 0, true)
  assert.deepEqual(dueProcessGaps('minor', 'warning_1', []), [])
})

test('s15(2) needs a contact attempt and a notice; PIP termination needs a review', () => {
  assert.equal(dueProcessGaps('awol', 'terminated_s15_2', [ev('contact_attempt')]).length, 1)
  assert.deepEqual(dueProcessGaps('awol', 'terminated_s15_2', [ev('contact_attempt'), ev('show_cause_issued')]), [])
  assert.equal(dueProcessGaps('performance', 'terminated_with_notice', [ev('pip_start')]).length, 1)
  assert.deepEqual(dueProcessGaps('performance', 'terminated_with_notice', [ev('pip_review')]), [])
})

test('s14(2): dropped case after a half-pay suspension needs wages restored', () => {
  assert.equal(needsWagesRestore([susp()]), true)
  assert.equal(needsWagesRestore([susp({ pay_percent: 100 })]), false)
  assert.equal(needsWagesRestore([susp(), ev('wages_restored')]), false)
  assert.equal(dueProcessGaps('gross', 'dropped', [susp()]).length, 1)
  assert.deepEqual(dueProcessGaps('gross', 'dropped', [susp(), ev('wages_restored')]), [])
})

test('suspension: at most 14 days per kind per case, inquiry at least 50% pay', () => {
  const c = kase()
  assert.deepEqual(validateEvent(form({ event_type: 'suspension', suspension_kind: 'inquiry', suspension_start: '2026-12-01', suspension_end: '2026-12-14', pay_percent: '50' }), c, []), [])
  assert.equal(validateEvent(form({ event_type: 'suspension', suspension_kind: 'inquiry', suspension_start: '2026-12-01', suspension_end: '2026-12-15', pay_percent: '50' }), c, []).length, 1)
  assert.equal(validateEvent(form({ event_type: 'suspension', suspension_kind: 'inquiry', suspension_start: '2026-12-10', suspension_end: '2026-12-17', pay_percent: '50' }), c, [susp()]).length, 1) // 7 + 8
  assert.deepEqual(validateEvent(form({ event_type: 'suspension', suspension_kind: 'punishment', suspension_start: '2026-12-10', suspension_end: '2026-12-17' }), c, [susp()]), []) // other kind
  assert.deepEqual(validateEvent(form({ event_type: 'suspension', suspension_kind: 'inquiry', suspension_start: '2026-12-10', suspension_end: '2026-12-17', pay_percent: '50' }), c, [susp({ voided_at: 'x' })]), [])
  assert.equal(validateEvent(form({ event_type: 'suspension', suspension_kind: 'inquiry', suspension_start: '2026-12-01', suspension_end: '2026-12-02', pay_percent: '40' }), c, []).length, 1)
  assert.equal(validateEvent(form({ event_type: 'suspension', suspension_kind: 'punishment', suspension_start: '2026-12-01', suspension_end: '2026-12-02' }), kase({ case_type: 'performance' }), []).length, 1)
})

test('required fields per step', () => {
  const c = kase()
  assert.equal(validateEvent(form({ event_type: 'show_cause_issued' }), c).length, 1)
  assert.equal(validateEvent(form({ event_type: 'show_cause_issued', due_date: '2026-12-01' }), c).length, 1)
  assert.equal(validateEvent(form({ event_type: 'warning_letter' }), c).length, 1)
  assert.equal(validateEvent(form({ event_type: 'di_hearing', di_panel: ' ' }), c).length, 1)
  assert.equal(validateEvent(form({ event_type: 'di_finding' }), c).length, 1)
  assert.equal(validateEvent(form({ details: '  ' }), c).length, 1)
})

test('event row carries only its own fields; punishment suspension is 0% pay', () => {
  const c = kase()
  assert.deepEqual(toEventRow(form({ warning_level: 'first', pay_percent: '50' }), c), { case_id: 'k1', staff_id: 's1', event_type: 'note', event_date: '2026-12-02', details: 'facts' })
  const row = toEventRow(form({ event_type: 'suspension', suspension_kind: 'punishment', suspension_start: '2026-12-03', suspension_end: '2026-12-04', pay_percent: '50' }), c)
  assert.equal(row.pay_percent, 0)
})

test('reminders: show cause reply due / overdue, cleared by a reply', () => {
  const sc = ev('show_cause_issued', { due_date: '2026-12-05' })
  assert.deepEqual(kinds(caseReminders({ cases: [kase()], events: [sc], today: '2026-12-03' })), ['show_cause:soon'])
  assert.deepEqual(kinds(caseReminders({ cases: [kase()], events: [sc], today: '2026-12-06' })), ['show_cause:overdue'])
  assert.deepEqual(kinds(caseReminders({ cases: [kase()], events: [sc, ev('show_cause_reply', { event_date: '2026-12-04' })], today: '2026-12-06' })), [])
  assert.deepEqual(kinds(caseReminders({ cases: [kase({ status: 'closed' })], events: [sc], today: '2026-12-06' })), [])
})

test('reminders: inquiry suspension over without finding; wages restore after not proven', () => {
  assert.deepEqual(kinds(caseReminders({ cases: [kase()], events: [susp()], today: '2026-12-10' })), ['suspension_over:overdue'])
  const notProven = ev('di_finding', { di_result: 'not_proven', event_date: '2026-12-08' })
  assert.deepEqual(kinds(caseReminders({ cases: [kase()], events: [susp(), notProven], today: '2026-12-10' })), ['wages_restore:overdue'])
  assert.deepEqual(kinds(caseReminders({ cases: [kase()], events: [susp(), notProven, ev('wages_restored')], today: '2026-12-10' })), [])
})

test('reminders: warning monitoring ending in 14 days; active warnings', () => {
  const closed = kase({ status: 'closed', outcome: 'warning_1', monitoring_until: '2026-12-20' })
  assert.deepEqual(kinds(caseReminders({ cases: [closed], events: [], today: '2026-12-10' })), ['monitoring_end:info'])
  assert.deepEqual(kinds(caseReminders({ cases: [closed], events: [], today: '2026-11-30' })), [])
  assert.equal(activeWarnings([closed], 's1', '2026-12-20').length, 1)
  assert.equal(activeWarnings([closed], 's1', '2026-12-21').length, 0)
})

test('suspensions in a payroll month are clipped to the month; voided ignored', () => {
  const list = suspensionsInMonth([susp({ suspension_start: '2026-11-28', suspension_end: '2026-12-04' }), susp({ voided_at: 'x' }), ev('note')], '2026-12')
  assert.deepEqual(list.map(({ from, to, days, payPercent }) => ({ from, to, days, payPercent })), [{ from: '2026-12-01', to: '2026-12-04', days: 4, payPercent: 50 }])
  assert.equal(suspensionsInMonth([susp()], '2027-01').length, 0)
  assert.equal(suspensionsInMonth([susp({ suspension_start: '2027-02-27', suspension_end: '2027-03-02' })], '2027-02')[0].days, 2)
})

test('upload checks and storage path', () => {
  assert.equal(validateUpload({ type: 'application/pdf', size: 1000 }), null)
  assert.notEqual(validateUpload({ type: 'application/zip', size: 1000 }), null)
  assert.notEqual(validateUpload({ type: 'image/png', size: 11 * 1024 * 1024 }), null)
  assert.notEqual(validateUpload({ type: 'image/png', size: 0 }), null)
  assert.equal(storagePath('s1', 'u1', 'Surat Amaran (Ali).PDF'), 's1/u1-Surat-Amaran-Ali.pdf')
  assert.equal(storagePath('s1', 'u1', '../../etc/passwd'), 's1/u1-passwd')
  assert.equal(storagePath('s1', 'u1', 'résumé.jpg'), 's1/u1-resume.jpg')
  assert.equal(storagePath('s1', 'u1', 'C:\\Users\\x\\.pdf'), 's1/u1-pdf')
})

console.log(`${passed} passed`)
