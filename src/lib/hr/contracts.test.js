// Run: node src/lib/hr/contracts.test.js
import assert from 'node:assert/strict'
import { addDays, addYears, chainRisk, currentContract, daysBetween, hrReminders, joinedDateMismatch, renewalChain, validateContract } from './contracts.js'

let passed = 0
function test(name, fn) {
  try { fn(); passed += 1; console.log(`  ✓ ${name}`) } catch (error) { console.error(`  ✗ ${name}\n    ${error.message}`); process.exitCode = 1 }
}

const c = (over) => ({ id: 'c1', staff_id: 's1', contract_type: 'fixed_term', start_date: '2026-01-01', end_date: '2026-12-31', status: 'active', renewal_decision: null, previous_contract_id: null, ...over })
const kinds = (list) => list.map((r) => `${r.kind}:${r.level}`)

console.log('hr/contracts.js')

test('date helpers', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(daysBetween('2026-12-01', '2026-12-31'), 30)
  assert.equal(addYears('2024-02-29', 1), '2025-02-28')
})

test('current contract: covering, else next future, else latest', () => {
  const list = [c({ id: 'b', start_date: '2027-01-01', end_date: '2027-12-31' }), c({ id: 'a' })]
  assert.equal(currentContract(list, '2026-06-01').id, 'a')
  assert.equal(currentContract(list, '2027-03-01').id, 'b')
  assert.equal(currentContract([c({ id: 'a', status: 'terminated', ended_on: '2026-03-31' })], '2026-06-01').id, 'a')
  assert.equal(currentContract([], '2026-06-01'), null)
})

test('renewal chain and risk after 2 renewals', () => {
  const all = [c({ id: 'a', status: 'renewed' }), c({ id: 'b', start_date: '2027-01-01', end_date: '2027-06-30', previous_contract_id: 'a', status: 'renewed' }), c({ id: 'c', start_date: '2027-07-01', end_date: '2027-12-31', previous_contract_id: 'b' })]
  assert.deepEqual(renewalChain(all[2], all).map((x) => x.id), ['a', 'b', 'c'])
  assert.equal(chainRisk(all[1], all), null)
  assert.equal(chainRisk(all[2], all).renewals, 2)
})

test('risk when a fixed-term chain reaches 2 years, none for permanent', () => {
  const all = [c({ id: 'a', end_date: '2027-12-31' })]
  assert.equal(chainRisk(all[0], all).longChain, true)
  assert.equal(chainRisk(c({ contract_type: 'permanent', end_date: null }), []), null)
})

test('date_joined mismatch only on the first contract of a chain', () => {
  const all = [c({ id: 'a', start_date: '2026-01-02' }), c({ id: 'b', start_date: '2027-01-01', previous_contract_id: 'a' })]
  assert.equal(joinedDateMismatch(all[0], all, '2026-01-01'), true)
  assert.equal(joinedDateMismatch(all[1], all, '2026-01-01'), false)
  assert.equal(joinedDateMismatch(all[0], all, '2026-01-02'), false)
  assert.equal(joinedDateMismatch(all[0], all, null), false)
  const intern = [c({ id: 'i', contract_type: 'intern', start_date: '2026-01-01', end_date: '2026-03-31', status: 'renewed' }), c({ id: 'p', contract_type: 'permanent', start_date: '2026-04-01', end_date: null, previous_contract_id: 'i' })]
  assert.equal(joinedDateMismatch(intern[0], intern, '2026-04-01'), false)
  assert.equal(joinedDateMismatch(intern[1], intern, '2026-04-01'), false)
  assert.equal(joinedDateMismatch(intern[1], intern, '2026-01-01'), true)
})

test('contract ending: nothing at 61 days, soon at 60, overdue at 30 and after the end', () => {
  const run = (today, over = {}) => kinds(hrReminders({ staffIds: ['s1'], contracts: [c(over)], today }))
  assert.deepEqual(run('2026-10-31'), [])
  assert.deepEqual(run('2026-11-01'), ['contract_decide:soon'])
  assert.deepEqual(run('2026-12-01'), ['contract_decide:overdue'])
  assert.deepEqual(run('2027-01-01'), ['contract_overdue:overdue'])
  assert.deepEqual(run('2026-12-01', { renewal_decision: 'renew' }), [])
})

test('not renewing: info + CP22A 30 days before the last day', () => {
  const r = hrReminders({ staffIds: ['s1'], contracts: [c({ renewal_decision: 'not_renew' })], today: '2026-11-15' })
  assert.deepEqual(kinds(r), ['cp22a:soon', 'contract_not_renewed:info'])
  assert.equal(r[0].dueDate, '2026-12-01')
  const late = hrReminders({ staffIds: ['s1'], contracts: [c({ renewal_decision: 'not_renew' })], today: '2026-12-05' })
  assert.equal(late.find((x) => x.kind === 'cp22a').level, 'overdue')
  const done = hrReminders({ staffIds: ['s1'], contracts: [c({ renewal_decision: 'not_renew' })], filings: [{ staff_id: 's1', form: 'CP22A', filed_on: '2026-11-20' }], today: '2026-12-05' })
  assert.deepEqual(kinds(done), ['contract_not_renewed:info'])
})

test('CP22 within 30 days of joining, only for recent joiners, cleared by a filing', () => {
  const employees = { s1: { date_joined: '2026-12-01' } }
  assert.deepEqual(kinds(hrReminders({ staffIds: ['s1'], contracts: [], employees, today: '2026-12-10' })), ['cp22:soon'])
  assert.deepEqual(kinds(hrReminders({ staffIds: ['s1'], contracts: [], employees, today: '2027-01-05' })), ['cp22:overdue'])
  assert.deepEqual(kinds(hrReminders({ staffIds: ['s1'], contracts: [], employees: { s1: { date_joined: '2020-01-01' } }, today: '2026-12-10' })), [])
  assert.deepEqual(kinds(hrReminders({ staffIds: ['s1'], contracts: [], employees, filings: [{ staff_id: 's1', form: 'CP22', filed_on: '2026-12-05' }], today: '2026-12-10' })), [])
})

test('CP22A from date_left in salary profile', () => {
  const r = hrReminders({ staffIds: ['s1'], contracts: [], employees: { s1: { date_joined: '2020-01-01', date_left: '2027-01-31' } }, today: '2026-12-17' })
  assert.deepEqual(kinds(r), ['cp22a:soon'])
  assert.equal(r[0].dueDate, '2027-01-01')
})

test('probation: soon within 14 days, overdue after, cleared when confirmed', () => {
  const p = (over) => c({ contract_type: 'permanent', end_date: null, probation_end: '2027-03-31', ...over })
  assert.deepEqual(kinds(hrReminders({ staffIds: ['s1'], contracts: [p()], today: '2027-03-10' })), [])
  assert.deepEqual(kinds(hrReminders({ staffIds: ['s1'], contracts: [p()], today: '2027-03-20' })), ['probation_due:soon'])
  assert.deepEqual(kinds(hrReminders({ staffIds: ['s1'], contracts: [p()], today: '2027-04-02' })), ['probation_overdue:overdue'])
  assert.deepEqual(kinds(hrReminders({ staffIds: ['s1'], contracts: [p({ probation_confirmed_on: '2027-04-01' })], today: '2027-04-02' })), [])
})

test('form validation mirrors the database rules', () => {
  assert.deepEqual(validateContract({ contract_type: 'permanent', start_date: '2026-01-01' }), [])
  assert.equal(validateContract({ contract_type: 'fixed_term', start_date: '2026-01-01', end_date: '2026-06-30' }).length, 1)
  assert.equal(validateContract({ contract_type: 'intern', start_date: '2026-01-01' }).length, 1)
  assert.equal(validateContract({ contract_type: 'intern', start_date: '2026-01-01', end_date: '2026-03-31', probation_end: '2026-02-01' }).length, 1)
  assert.equal(validateContract({ contract_type: 'permanent', start_date: '2026-01-01', monthly_pay: '1,800' }).length, 1)
})

console.log(`\n${passed} passed`)
