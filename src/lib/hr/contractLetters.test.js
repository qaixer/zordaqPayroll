// Run: node src/lib/hr/contractLetters.test.js
import assert from 'node:assert/strict'
import { REF_TOKEN } from './letters.js'
import { clock, contractLetterChoices, dutyLines, templateValues, contractLetterFields, defaultContractFields, renderContractLetter, rm, toContractLetterRow } from './contractLetters.js'

let passed = 0
function test(name, fn) {
  try { fn(); passed += 1; console.log(`  ✓ ${name}`) } catch (error) { console.error(`  ✗ ${name}\n    ${error.message}`); process.exitCode = 1 }
}

const con = (over) => ({ id: 'c1', staff_id: 's1', contract_type: 'permanent', start_date: '2027-01-04', end_date: null, fixed_term_reason: null, probation_end: '2027-04-03', probation_confirmed_on: null, notice_days: 30, monthly_pay: '1800.00', previous_contract_id: null, status: 'active', renewal_decision: null, decision_reason: null, ended_on: null, ...over })
const company = { company_name: 'Zordaq Motorsports JB', address: 'Skudai, Johor', ssm_no: '123', phone: '07-000', email: '', work_start: '09:00', work_end: '18:00', break_minutes: '60' }
const person = { id: 's1', full_name: 'Ali bin Abu', nickname: 'Ali' }
const profile = { employee_no: 'Z001', ic_no: '900101-01-1234', fixed_allowance: '200.00' }
const keys = (list) => list.map((c) => `${c.type}${c.blocked ? '!' : ''}`)
const render = (choice, contract, { fields = {}, all = [contract], lang = 'ms', ...over } = {}) => renderContractLetter({ choice, lang, letterDate: '2026-12-20', contract, allContracts: all, person, profile, company, ...over, fields: { ...defaultContractFields(choice, contract, lang, profile), ...fields } })

console.log('hr/contractLetters.js')

test('rm and clock formatting', () => {
  assert.equal(rm('1800'), 'RM1,800.00')
  assert.equal(rm('12345.5'), 'RM12,345.50')
  assert.equal(clock('09:00', 'ms'), '9.00 pagi')
  assert.equal(clock('18:00', 'ms'), '6.00 petang')
  assert.equal(clock('18:00', 'en'), '6.00 pm')
})

test('choices follow the contract record', () => {
  assert.deepEqual(keys(contractLetterChoices(con())), ['offer', 'confirmation!'])
  assert.deepEqual(keys(contractLetterChoices(con({ probation_confirmed_on: '2027-04-04' }))), ['offer', 'confirmation'])
  assert.deepEqual(keys(contractLetterChoices(con({ probation_end: null }))), ['offer'])
  assert.deepEqual(keys(contractLetterChoices(con({ contract_type: 'intern', probation_end: null, end_date: '2027-03-31' }))), ['intern_agreement'])
  const ft = con({ contract_type: 'fixed_term', probation_end: null, end_date: '2027-06-30', fixed_term_reason: 'menggantikan pekerja bercuti bersalin' })
  assert.deepEqual(keys(contractLetterChoices(ft)), ['offer', 'contract_end!'])
  assert.deepEqual(keys(contractLetterChoices({ ...ft, renewal_decision: 'not_renew', decision_reason: 'keperluan sementara telah selesai' })), ['offer', 'contract_end'])
  // Renewal of fixed-term: renewal letter, not an offer.
  const old = { ...ft, status: 'renewed', renewal_decision: 'renew' }
  const next = con({ id: 'c2', contract_type: 'fixed_term', probation_end: null, start_date: '2027-07-01', end_date: '2027-12-31', fixed_term_reason: 'musim sibuk', previous_contract_id: 'c1' })
  assert.deepEqual(keys(contractLetterChoices(next, [old, next])), ['renewal', 'contract_end!'])
  // Intern converted to permanent: offer letter.
  const intern = con({ contract_type: 'intern', probation_end: null, end_date: '2027-03-31', status: 'renewed', renewal_decision: 'convert_permanent' })
  const perm = con({ id: 'c2', start_date: '2027-04-01', probation_end: '2027-06-30', previous_contract_id: 'c1' })
  assert.deepEqual(keys(contractLetterChoices(perm, [intern, perm])), ['offer', 'confirmation!'])
})

test('offer letter, permanent with probation: record values, company hours, allowance default from Salary profiles', () => {
  const c = con()
  const choice = contractLetterChoices(c)[0]
  const blank = render(choice, c)
  assert.ok(blank.problems.includes('Fill in: Job title.'))
  assert.ok(blank.problems.includes('Fill in: Notice during probation (either party).'))
  assert.ok(blank.problems.includes('Fill in: Return the signed copy by.'))
  const r = render(choice, c, { fields: { job_title: 'Mekanik', notice_probation: '2 minggu', accept_by: '2026-12-31' } })
  assert.deepEqual(r.problems, [])
  assert.equal(r.subject, 'TAWARAN PEKERJAAN SEBAGAI MEKANIK')
  assert.ok(r.body.startsWith(`Rujukan: ${REF_TOKEN}\nTarikh: 20 Disember 2026`))
  assert.ok(r.body.includes('1. Tarikh Mula Berkhidmat: Tuan/Puan akan mula berkhidmat pada 4 Januari 2027'))
  assert.ok(r.body.includes('dari Tarikh Mula hingga 3 April 2027'))
  assert.ok(r.body.includes('Isnin hingga Sabtu, 9.00 pagi – 6.00 petang (rehat 1 jam)'))
  assert.ok(r.body.includes('Gaji pokok tuan/puan ialah RM1,800.00 sebulan dan elaun tetap RM200.00 sebulan, dibayar pada 28hb'))
  assert.ok(r.body.includes('Semasa tempoh percubaan, tempoh notis penamatan oleh mana-mana pihak ialah 2 minggu. Selepas disahkan jawatan, tempoh notis penamatan oleh mana-mana pihak ialah 30 hari'))
  assert.ok(r.body.includes('8. Keseluruhan Perjanjian'))
  assert.ok(r.body.includes('sebelum atau pada 31 Disember 2026'))
  assert.ok(r.body.includes('AKUAN PENERIMAAN TAWARAN'))
  assert.ok(r.body.includes('Saya, Ali bin Abu (No. KP/Pasport: 900101-01-1234), dengan ini menerima tawaran'))
})

test('offer letter duties: optional Appendix A after the acceptance, clause numbering follows', () => {
  const c = con()
  const choice = contractLetterChoices(c)[0]
  const base = { job_title: 'Mekanik', notice_probation: '2 minggu', accept_by: '2026-12-31' }
  assert.deepEqual(dutyLines('- Servis berkala\n\n2. Diagnostik ECU\n  • Cuci bengkel  '), ['Servis berkala', 'Diagnostik ECU', 'Cuci bengkel'])
  const without = render(choice, c, { fields: base })
  assert.ok(!without.body.includes('LAMPIRAN A'))
  assert.ok(!without.body.includes('Skop Tugas'))
  const r = render(choice, c, { fields: { ...base, duties: 'Servis berkala dan penyelenggaraan kenderaan\nDiagnostik elektrik dan ECU' } })
  assert.deepEqual(r.problems, [])
  assert.ok(r.body.includes('2. Skop Tugas: Tugas tuan/puan adalah seperti di Lampiran A'))
  assert.ok(r.body.includes('3. Tempoh Percubaan'))
  assert.ok(r.body.includes('9. Keseluruhan Perjanjian'))
  const ack = r.body.indexOf('AKUAN PENERIMAAN TAWARAN')
  const app = r.body.indexOf('LAMPIRAN A: SKOP TUGAS (MEKANIK)')
  assert.ok(ack > 0 && app > ack)
  assert.ok(r.body.includes('1. Servis berkala dan penyelenggaraan kenderaan\n2. Diagnostik elektrik dan ECU\n3. Tugas lain yang munasabah berkaitan jawatan'))
  const en = render(choice, c, { lang: 'en', fields: { ...base, notice_probation: '2 weeks', duties: 'Periodic servicing' } })
  assert.ok(en.body.includes('2. Scope of Duties: Your duties are as set out in Appendix A'))
  assert.ok(en.body.includes('APPENDIX A: SCOPE OF DUTIES (MEKANIK)\n\nThe main duties of this position include:\n\n1. Periodic servicing\n2. Other reasonable duties'))
})

test('duty group headings: a line ending with ":" is not numbered, numbering runs on', () => {
  const c = con({ probation_end: null })
  const choice = contractLetterChoices(c).find((x) => x.type === 'offer')
  const base = { job_title: 'Mekanik', notice: '4 minggu', accept_by: '2026-12-31' }
  const r = render(choice, c, { fields: { ...base, duties: 'Servis:\nServis berkala\nTukar minyak\nDiagnostik:\nBaca DTC' } })
  assert.ok(r.body.includes('Tugas utama jawatan ini termasuk:\n\nServis:\n1. Servis berkala\n2. Tukar minyak\n\nDiagnostik:\n3. Baca DTC\n4. Tugas lain yang munasabah'))
})

test('job template fills job title and duties in the letter language', () => {
  const t = { title_ms: 'Mekanik', title_en: 'Mechanic', duties_ms: 'Servis berkala\nBaiki enjin', duties_en: 'Periodic servicing' }
  assert.deepEqual(templateValues(t, 'ms'), { job_title: 'Mekanik', duties: 'Servis berkala\nBaiki enjin' })
  assert.deepEqual(templateValues(t, 'en'), { job_title: 'Mechanic', duties: 'Periodic servicing' })
  assert.deepEqual(templateValues({ title_ms: 'Pembantu Mekanik', title_en: null, duties_ms: 'Bantu', duties_en: '' }, 'en'), { job_title: 'Pembantu Mekanik', duties: '' })
  assert.deepEqual(templateValues(null, 'ms'), {})
  const c = con()
  const choice = contractLetterChoices(c)[0]
  const r = render(choice, c, { fields: { ...templateValues(t, 'ms'), notice_probation: '2 minggu', accept_by: '2026-12-31' } })
  assert.equal(r.subject, 'TAWARAN PEKERJAAN SEBAGAI MEKANIK')
  assert.ok(r.body.includes('LAMPIRAN A: SKOP TUGAS (MEKANIK)'))
  assert.ok(r.body.includes('1. Servis berkala\n2. Baiki enjin\n3. Tugas lain'))
})

test('offer letter, fixed-term (EN): contract clause with the recorded reason, no probation', () => {
  const c = con({ contract_type: 'fixed_term', probation_end: null, end_date: '2027-06-30', fixed_term_reason: 'covering an employee on maternity leave' })
  const choice = contractLetterChoices(c)[0]
  const r = render(choice, c, { lang: 'en', fields: { job_title: 'Mechanic', accept_by: '2026-12-31', allowance: '' } })
  assert.deepEqual(r.problems, [])
  assert.ok(r.body.includes('2. Contract Period: This is a fixed-term appointment commencing 4 January 2027 and ending on 30 June 2027 ("Expiry Date"), for the purpose of covering an employee on maternity leave.'))
  assert.ok(r.body.includes('Your basic salary is RM1,800.00 per month, payable'))
  assert.ok(r.body.includes('Notice of early termination by either party is 30 days in writing'))
  assert.ok(!r.body.includes('Probation'))
})

test('offer letter refused without pay on the contract, company address or hours', () => {
  const c = con({ monthly_pay: null })
  const choice = contractLetterChoices(c)[0]
  const r = render(choice, c, { fields: { job_title: 'Mekanik', notice_probation: '2 minggu', accept_by: '2026-12-31' }, company: { company_name: 'Zordaq', address: '' } })
  assert.equal(r.body, null)
  assert.ok(r.problems.includes('Set the monthly basic on the contract first.'))
  assert.ok(r.problems.some((p) => p.startsWith('Company address')))
  assert.ok(r.problems.includes('Working hours are not set (Company page).'))
  const bad = render(choice, con(), { fields: { job_title: 'Mekanik', notice_probation: '2 minggu', accept_by: '2026-12-31', allowance: '2OO' } })
  assert.ok(bad.problems.some((p) => p.includes('a number with up to 2 decimals')))
})

test('renewal letter: previous contract dates, continuous service from the first non-intern contract', () => {
  const intern = con({ id: 'c0', contract_type: 'intern', probation_end: null, start_date: '2026-06-01', end_date: '2026-12-31', status: 'renewed', renewal_decision: 'renew' })
  const ft1 = con({ id: 'c1', contract_type: 'fixed_term', probation_end: null, start_date: '2027-01-01', end_date: '2027-06-30', fixed_term_reason: 'projek A', previous_contract_id: 'c0', status: 'renewed', renewal_decision: 'renew' })
  const ft2 = con({ id: 'c2', contract_type: 'fixed_term', probation_end: null, start_date: '2027-07-01', end_date: '2027-12-31', fixed_term_reason: 'musim sibuk akhir tahun', previous_contract_id: 'c1', monthly_pay: '1900' })
  const all = [intern, ft1, ft2]
  assert.deepEqual(keys(contractLetterChoices(ft1, all)), ['offer'])
  const choice = contractLetterChoices(ft2, all).find((x) => x.type === 'renewal')
  const r = render(choice, ft2, { all, fields: { reply_by: '2027-06-15', allowance: '' } })
  assert.deepEqual(r.problems, [])
  assert.ok(r.body.includes('bermula pada 1 Januari 2027 dan akan tamat pada 30 Jun 2027'))
  assert.ok(r.body.includes('1. Tempoh Sambungan: Dari 1 Julai 2027 hingga 31 Disember 2027, bagi tujuan musim sibuk akhir tahun.'))
  assert.ok(r.body.includes('Gaji pokok RM1,900.00 sebulan, dibayar'))
  assert.ok(r.body.includes('berterusan dari 1 Januari 2027'))
  assert.ok(r.body.includes('sebelum 15 Jun 2027'))
})

test('contract ending letter: reason from the recorded decision, last day', () => {
  const c = con({ contract_type: 'fixed_term', probation_end: null, end_date: '2027-06-30', fixed_term_reason: 'projek A', renewal_decision: 'not_renew', decision_reason: 'keperluan sementara bagi projek A telah selesai' })
  const choice = contractLetterChoices(c).find((x) => x.type === 'contract_end')
  const r = render(choice, c, { fields: { settlement_date: '2027-07-28', assets: 'kunci dan uniform', return_by: '2027-06-30' } })
  assert.deepEqual(r.problems, [])
  assert.ok(r.body.includes('tamat mengikut tempohnya pada 30 Jun 2027 dan tidak akan disambung kerana keperluan sementara bagi projek A telah selesai.'))
  assert.ok(r.body.includes('1. Hari Bekerja Terakhir: 30 Jun 2027.'))
  assert.ok(r.body.includes('dibayar pada 28 Julai 2027'))
  // Blocked choice still refuses to render.
  const open = con({ contract_type: 'fixed_term', probation_end: null, end_date: '2027-06-30', fixed_term_reason: 'x' })
  const blocked = contractLetterChoices(open).find((x) => x.type === 'contract_end')
  assert.equal(render(blocked, open, { fields: { settlement_date: '2027-07-28', assets: 'k', return_by: '2027-06-30' } }).body, null)
})

test('confirmation letter: effective date from the contract, cites the saved offer letter, new pay only if given', () => {
  const c = con({ probation_confirmed_on: '2027-04-04' })
  const choice = contractLetterChoices(c).find((x) => x.type === 'confirmation')
  const letters = [{ id: 'l1', contract_id: 'c1', letter_type: 'offer', letter_date: '2026-12-20', ref_no: 'HR/2026/004', voided_at: null, created_at: '2026-12-20T01:00:00Z' }]
  const r = render(choice, c, { letters, fields: { job_title: 'Mekanik' } })
  assert.deepEqual(r.problems, [])
  assert.ok(r.body.includes('disahkan dalam jawatan Mekanik berkuat kuasa 4 April 2027.'))
  assert.ok(r.body.includes('1. Tempoh notis penamatan oleh mana-mana pihak selepas pengesahan: 30 hari'))
  assert.ok(r.body.includes('2. Terma lain dalam Surat Tawaran bertarikh 20 Disember 2026 (HR/2026/004) kekal berkuat kuasa.'))
  assert.ok(!r.body.includes('Gaji pokok selepas pengesahan'))
  const withPay = render(choice, c, { fields: { new_pay: '2000' } })
  assert.ok(withPay.body.includes('1. Gaji pokok selepas pengesahan: RM2,000.00 sebulan.'))
  assert.ok(withPay.body.includes('Surat Tawaran / kontrak perkhidmatan tuan/puan kekal'))
})

test('intern agreement: institution header, no job title line, allowance or none', () => {
  const c = con({ contract_type: 'intern', probation_end: null, start_date: '2027-02-01', end_date: '2027-05-31', monthly_pay: '600', notice_days: null })
  const choice = contractLetterChoices(c)[0]
  const fields = { institution: 'Kolej Vokasional Skudai', programme: 'Teknologi Automotif', matric_no: 'KV123', supervisor: 'Paan', objectives: 'diagnostik asas', protection: 'Pelajar didaftarkan dengan PERKESO untuk perlindungan bencana pekerjaan', early_notice: '1 minggu' }
  const r = render(choice, c, { fields })
  assert.deepEqual(r.problems, [])
  assert.equal(r.subject, 'PERJANJIAN LATIHAN INDUSTRI')
  assert.ok(r.body.includes('Kolej Vokasional Skudai – Teknologi Automotif\nNo. Matrik: KV123'))
  assert.ok(!r.body.split('Saudara/Saudari,')[0].includes('Jawatan'))
  assert.ok(r.body.includes('Saudara/Saudari,'))
  assert.ok(r.body.includes('2. Tempoh: Dari 1 Februari 2027 hingga 31 Mei 2027.'))
  assert.ok(r.body.includes('4. Elaun: RM600.00 sebulan'))
  assert.ok(r.body.includes('sebelum 9.00 pagi'))
  assert.ok(r.body.includes('notis bertulis 1 minggu'))
  const none = render(choice, { ...c, monthly_pay: '0' }, { fields })
  assert.ok(none.body.includes('4. Elaun: Tiada elaun dibayar.'))
})

test('fields: no made-up defaults for terms the record does not hold', () => {
  const c = con({ notice_days: null })
  const choice = contractLetterChoices(c)[0]
  const d = defaultContractFields(choice, c, 'ms', {})
  assert.deepEqual(Object.values(d).filter(Boolean), [])
  assert.ok(contractLetterFields(choice, c).some((f) => f.key === 'notice_probation' && f.required))
  assert.equal(defaultContractFields(choice, con(), 'en', profile).notice, '30 days')
})

test('row for the database: contract source only', () => {
  const c = con()
  const choice = contractLetterChoices(c)[0]
  const row = toContractLetterRow({ choice, lang: 'ms', letterDate: '2026-12-20', rendered: { subject: 'S', body: 'B' }, fields: { job_title: 'Mekanik' }, signatory: { name: ' Paan ', title: '' } })
  assert.deepEqual({ contract_id: row.contract_id, case_id: row.case_id, event_id: row.event_id, letter_type: row.letter_type, signatory_name: row.signatory_name, signatory_title: row.signatory_title }, { contract_id: 'c1', case_id: null, event_id: null, letter_type: 'offer', signatory_name: 'Paan', signatory_title: null })
})

console.log(`\n${passed} passed`)
