// Lunch meal benefit: information only. Never passed to the payroll engine, so it cannot change
// gross pay, net pay, EPF, SOCSO, EIS, PCB, OT rates or the RM4,000 OT check.
import Decimal from 'decimal.js'

/**
 * Shares the month's total meal cost by days worked:
 *   value = total x (staff days / all staff days), rounded to the nearest ringgit.
 * `staff` = [{ staff_id, days_worked }]. Returns { [staff_id]: number }.
 * Blank / zero cost, or no days worked at all, gives 0 for everyone.
 */
export function allocateMealBenefit(totalCost, staff) {
  const total = new Decimal(totalCost === null || totalCost === undefined || totalCost === '' ? 0 : totalCost)
  const allDays = staff.reduce((sum, s) => sum + Math.max(0, Number(s.days_worked) || 0), 0)
  return Object.fromEntries(staff.map((s) => {
    const days = Math.max(0, Number(s.days_worked) || 0)
    if (total.lte(0) || allDays === 0 || days === 0) return [s.staff_id, 0]
    return [s.staff_id, total.mul(days).div(allDays).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber()]
  }))
}

/** "Total package this month" = gross pay + meal benefit (information only). */
export function totalPackage(item) {
  return new Decimal(item.gross_pay || 0).plus(item.meal_benefit || 0).toDecimalPlaces(2).toNumber()
}
