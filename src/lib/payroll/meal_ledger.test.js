import assert from 'node:assert/strict'
import { ledgerAccountTotals, ledgerBalanceUpTo, ledgerMonthRange, ledgerTotals } from './meal_ledger.js'

assert.deepEqual(ledgerMonthRange('2026-11'), { from: '2026-11-01', to: '2026-11-30' })
assert.deepEqual(ledgerMonthRange('2028-02'), { from: '2028-02-01', to: '2028-02-29' })
assert.deepEqual(ledgerMonthRange('2026-12'), { from: '2026-12-01', to: '2026-12-31' })

const rows = [
  { direction: 'in', amount: '200.00' },
  { direction: 'out', amount: '0.10' },
  { direction: 'out', amount: '0.20' },
  { direction: 'out', amount: '62.20' },
  { direction: 'out', amount: '500.00', excluded: true },
]
assert.deepEqual(ledgerTotals(rows), { moneyIn: 200, moneyOut: 62.5, net: 137.5, count: 4, excludedCount: 1 })
assert.deepEqual(ledgerTotals([]), { moneyIn: 0, moneyOut: 0, net: 0, count: 0, excludedCount: 0 })

const history = [
  { txn_date: '2026-10-29', direction: 'in', amount: '150.00' },
  { txn_date: '2026-11-05', direction: 'out', amount: '74.00' },
  { txn_date: '2026-11-30', direction: 'in', amount: '200.00' },
  { txn_date: '2026-12-07', direction: 'out', amount: '84.00' },
  { txn_date: '2026-11-20', direction: 'out', amount: '999.00', excluded: true },
]
// Excluded rows still count for the account balance (money really moved), not for meal cost.
assert.equal(ledgerBalanceUpTo(history, '2026-10-31'), 150)
assert.equal(ledgerBalanceUpTo(history, '2026-11-30'), -723)
assert.equal(ledgerBalanceUpTo(history, '2026-12-31'), -807)
assert.deepEqual(ledgerAccountTotals(history), { moneyIn: 350, moneyOut: 1157, net: -807, count: 5, excludedCount: 0 })
assert.equal(ledgerTotals(history).moneyOut, 158)
assert.equal(ledgerBalanceUpTo([], '2026-12-31'), 0)

console.log('meal_ledger.test.js: all passed')
