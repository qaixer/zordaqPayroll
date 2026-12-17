// Meal money ledger (GXBank account kept only for staff lunch money). Information only:
// the monthly "out" total is offered as the run's meal_cost, never used for pay or contributions.
import Decimal from 'decimal.js'

/** First and last day of a 'YYYY-MM' month, as 'YYYY-MM-DD' strings. */
export function ledgerMonthRange(month) {
  const [year, mon] = month.split('-').map(Number)
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` }
}

/** Totals for ledger rows: { moneyIn, moneyOut, net, count, excludedCount } (numbers, 2 dp). Excluded rows are left out. */
export function ledgerTotals(rows) {
  let moneyIn = new Decimal(0)
  let moneyOut = new Decimal(0)
  let count = 0
  let excludedCount = 0
  for (const row of rows || []) {
    if (row.excluded) { excludedCount += 1; continue }
    count += 1
    const amount = new Decimal(row.amount || 0)
    if (row.direction === 'in') moneyIn = moneyIn.plus(amount)
    else if (row.direction === 'out') moneyOut = moneyOut.plus(amount)
  }
  const dp = (value) => value.toDecimalPlaces(2).toNumber()
  return { moneyIn: dp(moneyIn), moneyOut: dp(moneyOut), net: dp(moneyIn.minus(moneyOut)), count, excludedCount }
}

/**
 * Account totals: every row counts, including rows excluded from the meal cost,
 * because that money still moved in or out of the GXBank account.
 */
export function ledgerAccountTotals(rows) {
  return ledgerTotals((rows || []).map((row) => ({ ...row, excluded: false })))
}

/** Account balance (in − out, all rows including excluded) dated on or before `date` ('YYYY-MM-DD'). */
export function ledgerBalanceUpTo(rows, date) {
  return ledgerAccountTotals((rows || []).filter((row) => row.txn_date <= date)).net
}
