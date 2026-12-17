// HR phase 1: contract chains and reminders. Pure functions, no Supabase.
// Dates are 'YYYY-MM-DD' strings (Malaysia date). Day maths uses UTC midnight so DST never matters.

export const CONTRACT_TYPE_LABEL = { permanent: 'Permanent', fixed_term: 'Fixed-term', intern: 'Intern' }
export const STATUS_LABEL = { active: 'Active', renewed: 'Renewed', ended: 'Ended', terminated: 'Terminated' }
export const DECISION_LABEL = { renew: 'Renew', not_renew: 'Not renewing', convert_permanent: 'Convert to permanent' }

// Internal risk thresholds (not legal limits): a fixed-term chain renewed this often, or running
// this long, starts to look like a permanent job in the Industrial Court.
export const RISK_RENEWALS = 2
export const RISK_YEARS = 2

const DAY = 86400000
const toTime = (date) => Date.parse(`${date}T00:00:00Z`)
export const addDays = (date, days) => new Date(toTime(date) + days * DAY).toISOString().slice(0, 10)
export const daysBetween = (from, to) => Math.round((toTime(to) - toTime(from)) / DAY)

export function addYears(date, years) {
  const [y, m, d] = date.split('-').map(Number)
  const target = new Date(Date.UTC(y + years, m - 1, d))
  if (target.getUTCMonth() !== m - 1) target.setUTCDate(0) // 29 Feb -> 28 Feb
  return target.toISOString().slice(0, 10)
}

// Last day the contract really covers: ended_on for ended/terminated, otherwise end_date (null = open).
export const lastDay = (contract) => (['ended', 'terminated'].includes(contract.status) && contract.ended_on) ? contract.ended_on : contract.end_date

export function contractsByStaff(contracts) {
  const map = {}
  for (const contract of contracts) (map[contract.staff_id] ||= []).push(contract)
  for (const list of Object.values(map)) list.sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
  return map
}

// The contract that covers `today`, else the next future one, else the latest past one.
export function currentContract(list = [], today) {
  const covering = list.find((c) => c.start_date <= today && (!lastDay(c) || lastDay(c) >= today))
  if (covering) return covering
  const future = list.filter((c) => c.start_date > today).sort((a, b) => (a.start_date < b.start_date ? -1 : 1))
  return future[0] || list[0] || null
}

// Walks previous_contract_id back to the first contract of an unbroken chain.
export function renewalChain(contract, all) {
  const byId = Object.fromEntries(all.map((c) => [c.id, c]))
  const chain = [contract]
  let cursor = contract
  while (cursor.previous_contract_id && byId[cursor.previous_contract_id] && chain.length < 100) {
    cursor = byId[cursor.previous_contract_id]
    chain.unshift(cursor)
  }
  return chain
}

// Fixed-term chain risk: renewed RISK_RENEWALS+ times, or a fixed-term chain spanning RISK_YEARS+.
export function chainRisk(contract, all) {
  const chain = renewalChain(contract, all)
  const fixed = chain.filter((c) => c.contract_type === 'fixed_term')
  if (contract.contract_type !== 'fixed_term' || fixed.length === 0) return null
  const renewals = chain.length - 1
  const end = lastDay(contract) || contract.end_date
  const longChain = end && end >= addDays(addYears(chain[0].start_date, RISK_YEARS), -1)
  if (renewals < RISK_RENEWALS && !longChain) return null
  return { renewals, since: chain[0].start_date, longChain: Boolean(longChain) }
}

// True when the first employment contract (not intern) of a chain starts on a different day from
// payroll_employees.date_joined. Intern time does not count: date_joined = start of real employment.
// Shown as a warning only; HR never writes date_joined.
export function joinedDateMismatch(contract, all, dateJoined) {
  if (!dateJoined || contract.contract_type === 'intern') return false
  const first = renewalChain(contract, all).find((c) => c.contract_type !== 'intern')
  return first?.id === contract.id && contract.start_date !== dateJoined
}

const reminder = (staffId, kind, level, dueDate, text, contractId = null) => ({ staffId, kind, level, dueDate, text, contractId })

// Reminders for the HR page. level: 'overdue' | 'soon' | 'info'.
// - contract ending: decide 60 days before, letter 30 days before, overdue after end_date
// - probation ending in 14 days or passed without confirmation
// - CP22: within 30 days of date_joined (only for staff who joined in the last 90 days)
// - CP22A: at least 30 days before the last day (date_left, or a contract that will not be renewed)
export function hrReminders({ staffIds, contracts, employees = {}, filings = [], today }) {
  const out = []
  const byStaff = contractsByStaff(contracts)
  const filed = (staffId, form, since) => filings.some((f) => f.staff_id === staffId && f.form === form && (!since || f.filed_on >= since))

  for (const staffId of staffIds) {
    const list = byStaff[staffId] || []
    const employee = employees[staffId] || {}

    for (const c of list.filter((x) => x.status === 'active')) {
      if (c.end_date) {
        const left = daysBetween(today, c.end_date)
        if (left < 0) out.push(reminder(staffId, 'contract_overdue', 'overdue', c.end_date, `Contract ended ${-left} day(s) ago and is still active. Renew it or mark it ended.`, c.id))
        else if (!c.renewal_decision && left <= 60) out.push(reminder(staffId, 'contract_decide', left <= 30 ? 'overdue' : 'soon', addDays(c.end_date, -30), `Contract ends in ${left} day(s). Record the renewal decision and send the letter at least 30 days before.`, c.id))
        else if (c.renewal_decision === 'not_renew' && left <= 60) out.push(reminder(staffId, 'contract_not_renewed', 'info', c.end_date, `Not renewing: last day ${c.end_date}. Set "Date left" in Salary profiles and settle final pay.`, c.id))
      }
      if (c.contract_type === 'permanent' && c.probation_end && !c.probation_confirmed_on) {
        const left = daysBetween(today, c.probation_end)
        if (left < 0) out.push(reminder(staffId, 'probation_overdue', 'overdue', c.probation_end, `Probation ended ${-left} day(s) ago without a decision. Confirm or extend in writing.`, c.id))
        else if (left <= 14) out.push(reminder(staffId, 'probation_due', 'soon', c.probation_end, `Probation ends in ${left} day(s). Confirm or extend in writing.`, c.id))
      }
    }

    const joined = employee.date_joined
    if (joined && daysBetween(joined, today) <= 90 && joined <= today && !filed(staffId, 'CP22', addDays(joined, -60))) {
      const due = addDays(joined, 30)
      out.push(reminder(staffId, 'cp22', today > due ? 'overdue' : 'soon', due, `CP22 (new employee) due by ${due} on MyTax e-CP22.`))
    }

    const notRenewed = list.find((c) => c.status === 'active' && c.renewal_decision === 'not_renew' && c.end_date)
    const leaving = employee.date_left || notRenewed?.end_date
    if (leaving && daysBetween(today, leaving) <= 60 && daysBetween(leaving, today) <= 30 && !filed(staffId, 'CP22A', addDays(leaving, -120))) {
      const due = addDays(leaving, -30)
      out.push(reminder(staffId, 'cp22a', today > due ? 'overdue' : 'soon', due, `CP22A (employee leaving on ${leaving}) due by ${due} on MyTax e-SPC.`))
    }
  }

  const rank = { overdue: 0, soon: 1, info: 2 }
  return out.sort((a, b) => rank[a.level] - rank[b.level] || (a.dueDate < b.dueDate ? -1 : 1))
}

// Form checks mirrored from the database constraints, so the admin sees a plain message first.
export function validateContract(form) {
  const errors = []
  if (!form.contract_type) errors.push('Choose a contract type.')
  if (!form.start_date) errors.push('Start date is required.')
  if (form.contract_type !== 'permanent' && !form.end_date) errors.push('Fixed-term and intern contracts need an end date.')
  if (form.end_date && form.start_date && form.end_date < form.start_date) errors.push('End date is before the start date.')
  if (form.contract_type === 'fixed_term' && !String(form.fixed_term_reason || '').trim()) errors.push('Give the reason the job is fixed-term (e.g. covering maternity leave, seasonal work).')
  if (form.probation_end && form.contract_type !== 'permanent') errors.push('Probation applies to permanent contracts only.')
  if (form.probation_end && form.start_date && form.probation_end < form.start_date) errors.push('Probation end is before the start date.')
  if (form.monthly_pay !== '' && form.monthly_pay != null && !/^\d+(\.\d{1,2})?$/.test(String(form.monthly_pay))) errors.push('Monthly pay must be a number with up to 2 decimals.')
  if (form.notice_days !== '' && form.notice_days != null && !/^\d{1,3}$/.test(String(form.notice_days))) errors.push('Notice period must be whole days.')
  return errors
}
