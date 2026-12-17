// Run: node src/lib/hr/letters.test.js
import assert from 'node:assert/strict'
import { REF_TOKEN, defaultFields, letterChoices, letterFields, longDate, renderLetter, toLetterRow } from './letters.js'

let passed = 0
function test(name, fn) {
  try { fn(); passed += 1; console.log(`  ✓ ${name}`) } catch (error) { console.error(`  ✗ ${name}\n    ${error.message}`); process.exitCode = 1 }
}

const kase = (over) => ({ id: 'k1', staff_id: 's1', case_type: 'gross', status: 'open', incident_date: '2026-12-01', title: 'Parts missing', allegation: 'On 1 Dec 2026 at 4.30 pm, two brake pad sets were taken from the store without a job card.', outcome: null, outcome_date: null, outcome_reason: null, monitoring_until: null, ...over })
const ev = (event_type, over = {}) => ({ id: `${event_type}-${over.event_date || '2026-12-02'}`, case_id: 'k1', staff_id: 's1', event_type, event_date: '2026-12-02', voided_at: null, ...over })
const company = { company_name: 'Zordaq Motorsports JB', address: 'Skudai, Johor', ssm_no: '123', phone: '07-000', email: '' }
const person = { id: 's1', full_name: 'Ali bin Abu', nickname: 'Ali' }
const profile = { employee_no: 'Z001', ic_no: '900101-01-1234' }
const keys = (list) => list.map((c) => `${c.type}${c.blocked ? '!' : ''}`)
const render = (choice, caseRow, events, { fields = {}, ...over } = {}) => renderLetter({ choice, lang: 'ms', letterDate: '2026-12-17', caseRow, events, person, profile, company, ...over, fields: { ...defaultFields(choice, caseRow, over.lang || 'ms'), ...fields } })

console.log('hr/letters.js')

test('longDate in BM and EN', () => {
  assert.equal(longDate('2026-12-17', 'ms'), '17 Disember 2026')
  assert.equal(longDate('2027-03-05', 'en'), '5 March 2027')
})

test('open case: one show cause letter per show cause step; termination blocked', () => {
  const events = [ev('show_cause_issued', { due_date: '2026-12-09' }), ev('show_cause_issued', { id: 'sc-void', voided_at: '2026-12-03T00:00:00Z', due_date: '2026-12-09' })]
  const choices = letterChoices(kase(), events)
  assert.deepEqual(keys(choices), ['show_cause', 'termination!'])
})

test('show cause letter: facts from the case, deadline from the step, reference left for the database', () => {
  const events = [ev('show_cause_issued', { due_date: '2026-12-09' })]
  const choice = letterChoices(kase(), events)[0]
  const r = render(choice, kase(), events, { fields: { breach: 'Buku Panduan Pekerja bahagian 4' } })
  assert.deepEqual(r.problems, [])
  assert.ok(r.body.startsWith(`Rujukan: ${REF_TOKEN}\nTarikh: 17 Disember 2026`))
  assert.ok(r.body.includes('two brake pad sets'))
  assert.ok(r.body.includes('selewat-lewatnya pada 9 Disember 2026 jam 5.00 petang'))
  assert.ok(r.body.includes('No. Pekerja: Z001 / No. KP: 900101-01-1234'))
  assert.equal(r.subject, 'SURAT TUNJUK SEBAB')
})

test('nothing invented: blank signatory and job title stay as lines; missing company address or field stops the letter', () => {
  const events = [ev('show_cause_issued', { due_date: '2026-12-09' })]
  const choice = letterChoices(kase(), events)[0]
  const r = render(choice, kase(), events, { fields: { breach: 'x' } })
  assert.ok(r.body.includes('Jawatan: ______'))
  assert.ok(r.body.includes('\nNama:\nJawatan:'))
  const signed = render(choice, kase(), events, { fields: { breach: 'x', job_title: 'Mekanik' }, signatory: { name: 'Paan', title: 'Pengurus' } })
  assert.ok(signed.body.includes('\nPaan\nPengurus'))
  assert.ok(signed.body.includes('\nMekanik\n'))
  assert.ok(render(choice, kase(), events, { fields: { breach: 'x' }, company: { company_name: 'Zordaq Motorsports JB' } }).problems.some((p) => p.includes('address')))
  assert.ok(render(choice, kase(), events, { fields: { breach: '' } }).problems.some((p) => p.includes('Rule or duty breached')))
})

test('warning letter from a warning step, with show cause reply and earlier warning referenced (EN)', () => {
  const events = [ev('show_cause_issued', { due_date: '2026-12-09' }), ev('show_cause_reply', { event_date: '2026-12-08' }), ev('warning_letter', { event_date: '2026-12-12', warning_level: 'second' })]
  const earlier = kase({ id: 'k0', status: 'closed', outcome: 'warning_1', outcome_date: '2026-06-10' })
  const choice = letterChoices(kase({ case_type: 'minor' }), events).find((c) => c.type === 'warning')
  const r = render(choice, kase({ case_type: 'minor' }), events, { lang: 'en', otherCases: [earlier], fields: { improvement: 'report to work by 9.00 am' } })
  assert.deepEqual(r.problems, [])
  assert.equal(r.subject, 'SECOND WARNING LETTER')
  assert.ok(r.body.includes('your Show Cause reply dated 8 December 2026'))
  assert.ok(r.body.includes('prior warning letter(s) dated 10 June 2026'))
  assert.ok(r.body.includes('over a period of 6 months'))
})

test('closed with a warning and no inquiry: warning letter from the decision', () => {
  const c = kase({ case_type: 'minor', status: 'closed', outcome: 'final_warning', outcome_date: '2026-12-15', outcome_reason: 'Repeated', monitoring_until: '2027-06-15' })
  const choices = letterChoices(c, [ev('counselling')])
  assert.deepEqual(keys(choices), ['warning', 'termination!'])
  assert.equal(letterFields(choices[0], c).some((f) => f.key === 'monitoring'), false) // case already has the date
  const r = render(choices[0], c, [ev('counselling')], { fields: { improvement: 'hadir tepat waktu' } })
  assert.ok(r.body.includes('SURAT AMARAN TERAKHIR'))
  assert.ok(r.body.includes('dipantau sehingga 15 Jun 2027'))
})

test('domestic inquiry notice: hearing from the step, inquiry suspension stated with its pay', () => {
  const events = [ev('show_cause_issued', { due_date: '2026-12-09' }), ev('suspension', { suspension_kind: 'inquiry', suspension_start: '2026-12-03', suspension_end: '2026-12-16', pay_percent: '50.00' }), ev('di_notice', { event_date: '2026-12-10', due_date: '2026-12-17' })]
  const choice = letterChoices(kase(), events).find((c) => c.type === 'di_notice')
  const r = render(choice, kase(), events, { fields: { hearing_place: 'Pejabat bengkel' } })
  assert.deepEqual(r.problems, [])
  assert.ok(r.body.includes('yang tidak dijawab dalam tempoh ditetapkan'))
  assert.ok(r.body.includes('Tarikh : 17 Disember 2026'))
  assert.ok(r.body.includes('dengan bayaran 50% gaji (Seksyen 14(2) Akta Kerja 1955)'))
})

test('decision letter: cleared after inquiry, withheld wages restored (s14(2))', () => {
  const c = kase({ status: 'closed', outcome: 'dropped', outcome_date: '2026-12-18', outcome_reason: 'Evidence did not support the charge.' })
  const events = [ev('suspension', { suspension_kind: 'inquiry', suspension_start: '2026-12-03', suspension_end: '2026-12-09', pay_percent: '50.00' }), ev('di_hearing', { event_date: '2026-12-17', di_panel: 'A, B' }), ev('di_finding', { event_date: '2026-12-17', di_result: 'not_proven' }), ev('wages_restored', { event_date: '2026-12-18' })]
  const choice = letterChoices(c, events).find((x) => x.type === 'decision')
  const r = render(choice, c, events)
  assert.deepEqual(r.problems, [])
  assert.ok(r.body.includes('mendapati pertuduhan tersebut TIDAK TERBUKTI'))
  assert.ok(r.body.includes('dibebaskan daripada pertuduhan'))
  assert.ok(r.body.includes('akan dibayar semula kepada tuan/puan (Seksyen 14(2)'))
})

test('decision letter: suspension without wages needs the recorded punishment dates', () => {
  const c = kase({ status: 'closed', outcome: 'suspension_unpaid', outcome_date: '2026-12-18', outcome_reason: 'Proven' })
  const base = [ev('show_cause_issued', { due_date: '2026-12-09' }), ev('di_finding', { event_date: '2026-12-17', di_result: 'proven' })]
  assert.ok(letterChoices(c, base).find((x) => x.type === 'decision').blocked)
  const events = [...base, ev('suspension', { event_date: '2026-12-17', suspension_kind: 'punishment', suspension_start: '2026-12-21', suspension_end: '2027-01-03', pay_percent: '0.00' })]
  const choice = letterChoices(c, events).find((x) => x.type === 'decision')
  const r = render(choice, c, events, { lang: 'en' })
  assert.ok(r.body.includes('without wages from 21 December 2026 to 3 January 2027 (14 day(s)) (Section 14(1)(c)'))
  assert.ok(r.body.includes('report back for work on 4 January 2027'))
})

test('termination letter only for a closed termination outcome backed by the record', () => {
  const dismissed = kase({ status: 'closed', outcome: 'dismissal', outcome_date: '2026-12-18', outcome_reason: 'DI proven' })
  const events = [ev('show_cause_issued', { due_date: '2026-12-09' }), ev('di_finding', { event_date: '2026-12-17', di_result: 'proven' })]
  const choice = letterChoices(dismissed, events).find((x) => x.type === 'termination')
  assert.equal(choice.blocked, undefined)
  const missing = render(choice, dismissed, events)
  assert.ok(missing.problems.some((p) => p.includes('Company property')))
  const r = render(choice, dismissed, events, { fields: { assets: 'kunci dan uniform', return_by: '2026-12-22' } })
  assert.deepEqual(r.problems, [])
  assert.ok(r.body.includes('bertarikh 17 Disember 2026 yang mendapati pertuduhan salah laku terhadap tuan/puan TERBUKTI'))
  assert.ok(r.body.includes('Seksyen 14(1)(a)'))
  assert.ok(r.body.includes('berkuat kuasa pada 18 Disember 2026'))
  // A finding that was voided no longer supports the letter.
  const voided = [events[0], { ...events[1], voided_at: '2026-12-18T01:00:00Z' }]
  assert.ok(render(choice, dismissed, voided, { fields: { assets: 'x', return_by: '2026-12-22' } }).problems.some((p) => p.includes('finding of misconduct')))
  // Other outcomes: blocked.
  const warned = kase({ status: 'closed', outcome: 'warning_1', outcome_date: '2026-12-18', outcome_reason: 'x' })
  assert.ok(letterChoices(warned, events).find((x) => x.type === 'termination').blocked.includes('First warning letter'))
})

test('s15(2) and PIP termination grounds come from the record (EN)', () => {
  const awol = kase({ case_type: 'awol', status: 'closed', outcome: 'terminated_s15_2', outcome_date: '2026-12-18', outcome_reason: 'No reply' })
  const awolEvents = [ev('contact_attempt'), ev('show_cause_issued', { event_date: '2026-12-05', due_date: '2026-12-10' })]
  const r1 = render(letterChoices(awol, awolEvents).find((x) => x.type === 'termination'), awol, awolEvents, { lang: 'en', fields: { assets: 'keys', return_by: '2026-12-22' } })
  assert.ok(r1.body.includes('the notice dated 5 December 2026'))
  assert.ok(r1.body.includes('Section 15(2) of the Employment Act 1955'))
  const pip = kase({ case_type: 'performance', status: 'closed', outcome: 'terminated_with_notice', outcome_date: '2026-12-18', outcome_reason: 'PIP failed' })
  const pipEvents = [ev('pip_start', { event_date: '2026-09-01', due_date: '2026-11-30' }), ev('pip_review', { event_date: '2026-12-01' })]
  const choice = letterChoices(pip, pipEvents).find((x) => x.type === 'termination')
  assert.ok(letterFields(choice, pip).some((f) => f.key === 'notice' && f.required))
  const r2 = render(choice, pip, pipEvents, { lang: 'en', fields: { notice: "4 weeks' notice", effective_date: '2027-01-15', assets: 'tools', return_by: '2027-01-15' } })
  assert.ok(r2.body.includes("terminated with 4 weeks' notice, effective 15 January 2027"))
  assert.ok(r2.body.includes('payment in lieu of notice (if applicable)'))
})

test('row for the database: guard fills staff, reference and stamps', () => {
  const events = [ev('show_cause_issued', { due_date: '2026-12-09' })]
  const choice = letterChoices(kase(), events)[0]
  const rendered = render(choice, kase(), events, { fields: { breach: 'x' } })
  const row = toLetterRow({ choice, lang: 'ms', letterDate: '2026-12-17', caseRow: kase(), rendered, fields: { breach: 'x' }, signatory: { name: ' ' } })
  assert.deepEqual(Object.keys(row).sort(), ['body', 'case_id', 'event_id', 'fields', 'language', 'letter_date', 'letter_type', 'signatory_name', 'signatory_title', 'subject'])
  assert.equal(row.signatory_name, null)
  assert.equal(row.event_id, choice.eventId)
})

console.log(`\n${passed} tests passed`)
