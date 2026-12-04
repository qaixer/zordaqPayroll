// Run: node src/lib/payroll/meal.test.js
import assert from 'node:assert/strict'
import { allocateMealBenefit, totalPackage } from './meal.js'
import { payslipHtml } from './payslip.js'
import { buildEngineInput, defaultAdjustments } from './month.js'
import { keJson, kiraPayroll } from './payroll_engine.js'

let passed = 0
function test(name, fn) {
  try { fn(); passed += 1; console.log(`  ✓ ${name}`) } catch (error) { console.error(`  ✗ ${name}\n    ${error.message}`); process.exitCode = 1 }
}

console.log('meal.js')

test('shares the cost by days worked, rounded to the nearest ringgit', () => {
  const v = allocateMealBenefit(1000, [{ staff_id: 'a', days_worked: 26 }, { staff_id: 'b', days_worked: 24 }, { staff_id: 'c', days_worked: 10 }])
  // 1000 x 26/60 = 433.33 -> 433; x 24/60 = 400; x 10/60 = 166.67 -> 167
  assert.deepEqual(v, { a: 433, b: 400, c: 167 })
})

test('half a ringgit rounds up', () => {
  assert.deepEqual(allocateMealBenefit(5, [{ staff_id: 'a', days_worked: 1 }, { staff_id: 'b', days_worked: 1 }]), { a: 3, b: 3 })
})

test('blank or zero cost, or no days worked, gives 0', () => {
  const staff = [{ staff_id: 'a', days_worked: 20 }, { staff_id: 'b', days_worked: 0 }]
  assert.deepEqual(allocateMealBenefit(null, staff), { a: 0, b: 0 })
  assert.deepEqual(allocateMealBenefit('', staff), { a: 0, b: 0 })
  assert.deepEqual(allocateMealBenefit(0, staff), { a: 0, b: 0 })
  assert.deepEqual(allocateMealBenefit(500, [{ staff_id: 'a', days_worked: 0 }]), { a: 0 })
  assert.equal(allocateMealBenefit(500, staff).b, 0)
})

test('total package = gross pay + meal benefit', () => {
  assert.equal(totalPackage({ gross_pay: 2800.5, meal_benefit: 433 }), 3233.5)
})

test('payslip with and without meal cost has the same gross and net pay', () => {
  const profile = { basic_salary: '3900', fixed_allowance: '100', working_hours_per_day: '7.5', marital_status: 'bujang', children_count: 0 }
  const input = buildEngineInput({ person: { full_name: 'Test' }, profile, month: '2026-12', uplDays: 0, adjustments: defaultAdjustments({ jam_ot_biasa: 4, jam_normal_hari_rehat: [], hari_kerja_cuti_umum: 0, jam_ot_cuti_umum: 0 }) })
  const result = keJson(kiraPayroll(input))
  const item = { result, gross_pay: Number(result.pendapatan.gaji_kasar), attendance_summary: { days_worked: 26 } }
  const args = { person: { full_name: 'Test' }, profile, period: '2026-12-01', payDate: '2026-12-28', company: {} }
  const without = payslipHtml({ ...args, item: { ...item, meal_benefit: 0 } })
  const withMeal = payslipHtml({ ...args, item: { ...item, meal_benefit: 433 } })
  const net = (html) => html.match(/NET PAY<\/span><b>([^<]+)<\/b>/)[1]
  const gross = (html) => html.match(/Gross pay<\/td><td class="num">([^<]+)</)[1]
  assert.equal(net(withMeal), net(without))
  assert.equal(gross(withMeal), gross(without))
  assert.ok(!without.includes('Lunch meal benefit'))
  assert.ok(withMeal.includes('Other benefits (information only)'))
  assert.ok(withMeal.includes('Lunch meal benefit (non-taxable)</td><td class="num">RM 433.00'))
  const pkg = (Number(result.pendapatan.gaji_kasar) + 433).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  assert.ok(withMeal.includes(`RM ${pkg}`))
})

console.log(`\n${passed} tests passed`)
