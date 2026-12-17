import assert from 'node:assert/strict'
import { ledgerMonthRange, ledgerTotals } from './meal_ledger.js'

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

console.log('meal_ledger.test.js: all passed')
