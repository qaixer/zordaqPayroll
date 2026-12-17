// HR phase 2: disciplinary cases, case timeline, staff documents. Pure functions, no Supabase.
// Rules mirror the guards in supabase/migrations/20261217180000_payroll_hr_discipline_documents.sql,
// so the admin sees a plain message before the database refuses.
// Dates are 'YYYY-MM-DD' strings (Malaysia date).
import { daysBetween } from './contracts.js'

export const CASE_TYPE_LABEL = {
  minor: 'Minor misconduct',
  gross: 'Gross misconduct',
  performance: 'Poor performance (PIP)',
  awol: 'Absent without leave (s15(2))',
}

export const OUTCOME_LABEL = {
  no_action: 'No action',
  dropped: 'Dropped / not proven',
  counselling: 'Counselling',
  verbal_warning: 'Verbal warning',
  warning_1: 'First warning letter',
  warning_2: 'Second warning letter',
  final_warning: 'Final warning letter',
  demotion: 'Downgrade (s14(1)(b))',
  suspension_unpaid: 'Suspension without wages (s14(1)(c))',
  dismissal: 'Dismissal without notice (s14(1)(a))',
  terminated_with_notice: 'Termination with notice (after PIP)',
  terminated_s15_2: 'Contract broken by absence (s15(2))',
}

export const EVENT_LABEL = {
  note: 'Note',
  investigation: 'Investigation / statement',
  counselling: 'Counselling',
  verbal_warning: 'Verbal warning',
  warning_letter: 'Warning letter',
  show_cause_issued: 'Show cause letter issued',
  show_cause_reply: 'Show cause reply received',
  suspension: 'Suspension',
  di_notice: 'Domestic inquiry notice',
  di_hearing: 'Domestic inquiry hearing',
  di_finding: 'Domestic inquiry finding',
  contact_attempt: 'Contact attempt',
  pip_start: 'PIP started',
  pip_review: 'PIP review',
  wages_restored: 'Withheld wages restored (s14(2))',
}

export const DOC_CATEGORY_LABEL = {
  ic: 'IC / passport',
  offer_letter: 'Offer letter',
  contract: 'Contract',
  pdpa_consent: 'PDPA consent',
  certificate: 'Certificate',
  medical: 'Medical',
  warning_letter: 'Warning letter',
  show_cause: 'Show cause',
  domestic_inquiry: 'Domestic inquiry',
  termination: 'Termination',
  other: 'Other',
}

export const WARNING_LEVEL_LABEL = { first: 'First', second: 'Second', final: 'Final' }
export const DI_RESULT_LABEL = { proven: 'Proven', partly_proven: 'Partly proven', not_proven: 'Not proven' }

// s14(1)(c) and s14(2): each kind of suspension is at most two weeks.
export const MAX_SUSPENSION_DAYS = 14
export const MIN_INQUIRY_PAY_PERCENT = 50
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const WARNING_OUTCOMES = ['verbal_warning', 'warning_1', 'warning_2', 'final_warning']
const S14_PUNISHMENTS = ['dismissal', 'demotion', 'suspension_unpaid']

// Steps offered per case type (the database accepts any type; this keeps the form short).
export const EVENTS_BY_TYPE = {
  minor: ['note', 'investigation', 'counselling', 'verbal_warning', 'warning_letter', 'show_cause_issued', 'show_cause_reply', 'suspension', 'di_notice', 'di_hearing', 'di_finding', 'wages_restored'],
  gross: ['note', 'investigation', 'suspension', 'show_cause_issued', 'show_cause_reply', 'di_notice', 'di_hearing', 'di_finding', 'warning_letter', 'wages_restored'],
  performance: ['note', 'counselling', 'pip_start', 'pip_review', 'warning_letter'],
  awol: ['note', 'contact_attempt', 'show_cause_issued', 'show_cause_reply', 'investigation', 'suspension', 'di_notice', 'di_hearing', 'di_finding', 'warning_letter', 'wages_restored'],
}

export const OUTCOMES_BY_TYPE = {
  minor: ['no_action', 'dropped', 'counselling', 'verbal_warning', 'warning_1', 'warning_2', 'final_warning', 'suspension_unpaid', 'demotion', 'dismissal'],
  gross: ['no_action', 'dropped', 'warning_1', 'warning_2', 'final_warning', 'suspension_unpaid', 'demotion', 'dismissal'],
  performance: ['no_action', 'counselling', 'verbal_warning', 'warning_1', 'warning_2', 'final_warning', 'terminated_with_notice'],
  awol: ['no_action', 'dropped', 'verbal_warning', 'warning_1', 'warning_2', 'final_warning', 'suspension_unpaid', 'dismissal', 'terminated_s15_2'],
}

export const live = (events = []) => events.filter((e) => !e.voided_at)
const has = (events, type, test = () => true) => live(events).some((e) => e.event_type === type && test(e))
export const suspensionDays = (e) => daysBetween(e.suspension_start, e.suspension_end) + 1

/** Missing due-process steps before `outcome` can close the case (same rules as payroll_hr_cases_guard). */
export function dueProcessGaps(caseType, outcome, events = []) {
  const gaps = []
  if (!OUTCOMES_BY_TYPE[caseType]?.includes(outcome)) gaps.push(`${OUTCOME_LABEL[outcome] || outcome} is not an outcome for ${CASE_TYPE_LABEL[caseType] || caseType}.`)
  if (S14_PUNISHMENTS.includes(outcome)) {
    if (!has(events, 'show_cause_issued')) gaps.push('Issue a show cause letter first.')
    if (!has(events, 'di_finding', (e) => e.di_result === 'proven' || e.di_result === 'partly_proven')) gaps.push('Hold a domestic inquiry and record a finding of misconduct (s14(1) "after due inquiry").')
  }
  if (outcome === 'terminated_s15_2') {
    if (!has(events, 'contact_attempt')) gaps.push('Record at least one attempt to contact the staff member.')
    if (!has(events, 'show_cause_issued')) gaps.push('Issue an absence / show cause notice first.')
  }
  if (outcome === 'terminated_with_notice' && !has(events, 'pip_review')) gaps.push('Record the PIP review first.')
  if (outcome === 'dropped' && needsWagesRestore(events)) gaps.push('Record that the wages withheld during the inquiry suspension were restored (s14(2)).')
  return gaps
}

/** Inquiry suspension paid below 100% with no "wages restored" entry yet. */
export const needsWagesRestore = (events = []) =>
  has(events, 'suspension', (e) => e.suspension_kind === 'inquiry' && Number(e.pay_percent) < 100) && !has(events, 'wages_restored')

/** Form checks for a new timeline entry (same as the table constraints and the event guard). */
export function validateEvent(form, caseRow, events = []) {
  const errors = []
  if (!form.event_type) errors.push('Choose a step.')
  if (!form.event_date) errors.push('Date is required.')
  if (!String(form.details || '').trim()) errors.push('Write what happened (facts, who, where).')
  if (['show_cause_issued', 'di_notice', 'pip_start'].includes(form.event_type) && !form.due_date) {
    errors.push({ show_cause_issued: 'Set the reply deadline.', di_notice: 'Set the hearing date.', pip_start: 'Set the PIP end date.' }[form.event_type])
  }
  if (form.due_date && form.event_date && form.due_date < form.event_date) errors.push('The deadline / hearing date is before the entry date.')
  if (form.event_type === 'warning_letter' && !form.warning_level) errors.push('Choose the warning level.')
  if (form.event_type === 'di_hearing' && !String(form.di_panel || '').trim()) errors.push('Name the inquiry panel (people not involved in the complaint).')
  if (form.event_type === 'di_finding' && !form.di_result) errors.push('Choose the finding.')
  if (form.event_type === 'suspension') {
    if (caseRow?.case_type === 'performance') errors.push('Suspension is for misconduct, not poor performance.')
    if (!form.suspension_kind) errors.push('Choose the kind of suspension.')
    if (!form.suspension_start || !form.suspension_end) errors.push('Set the first and last day of suspension.')
    else if (form.suspension_end < form.suspension_start) errors.push('Last day is before the first day.')
    else {
      const days = suspensionDays(form)
      const used = live(events).filter((e) => e.event_type === 'suspension' && e.suspension_kind === form.suspension_kind).reduce((sum, e) => sum + suspensionDays(e), 0)
      if (used + days > MAX_SUSPENSION_DAYS) errors.push(`Suspension of this kind cannot exceed ${MAX_SUSPENSION_DAYS} days in one case (s14). Already used: ${used} day(s).`)
    }
    const pay = Number(form.pay_percent)
    if (form.suspension_kind === 'inquiry' && !(pay >= MIN_INQUIRY_PAY_PERCENT && pay <= 100)) errors.push('Suspension for an inquiry must pay at least half wages (s14(2)): 50 to 100%.')
  }
  return errors
}

/** Database row for a new timeline entry (only the fields that belong to its type). */
export function toEventRow(form, caseRow) {
  const row = { case_id: caseRow.id, staff_id: caseRow.staff_id, event_type: form.event_type, event_date: form.event_date, details: form.details.trim() }
  if (['show_cause_issued', 'di_notice', 'pip_start'].includes(form.event_type) || form.due_date) row.due_date = form.due_date || null
  if (form.event_type === 'warning_letter') row.warning_level = form.warning_level
  if (form.event_type === 'di_hearing') row.di_panel = form.di_panel.trim()
  if (form.event_type === 'di_finding') row.di_result = form.di_result
  if (form.event_type === 'suspension') {
    row.suspension_kind = form.suspension_kind
    row.suspension_start = form.suspension_start
    row.suspension_end = form.suspension_end
    row.pay_percent = form.suspension_kind === 'punishment' ? 0 : Number(form.pay_percent)
  }
  return row
}

const reminder = (staffId, caseId, kind, level, dueDate, text) => ({ staffId, caseId, kind, level, dueDate, text })

// Reminders for open cases. level: 'overdue' | 'soon' | 'info'.
export function caseReminders({ cases = [], events = [], today }) {
  const out = []
  for (const c of cases) {
    const list = live(events.filter((e) => e.case_id === c.id))
    if (c.status === 'open') {
      const lastOf = (type) => list.filter((e) => e.event_type === type).sort((a, b) => (a.event_date < b.event_date ? 1 : -1))[0]
      const sc = lastOf('show_cause_issued')
      if (sc && !list.some((e) => e.event_type === 'show_cause_reply' && e.event_date >= sc.event_date)) {
        const left = daysBetween(today, sc.due_date)
        out.push(reminder(c.staff_id, c.id, 'show_cause', left < 0 ? 'overdue' : 'soon', sc.due_date, left < 0 ? `Show cause reply was due ${sc.due_date}. Record the reply, or decide the next step (domestic inquiry).` : `Show cause reply due in ${left} day(s).`))
      }
      const di = lastOf('di_notice')
      if (di && !list.some((e) => e.event_type === 'di_finding' && e.event_date >= di.event_date)) {
        const left = daysBetween(today, di.due_date)
        out.push(reminder(c.staff_id, c.id, 'di', left < 0 ? 'overdue' : 'soon', di.due_date, left < 0 ? `Domestic inquiry was set for ${di.due_date}. Record the hearing and the finding.` : `Domestic inquiry in ${left} day(s).`))
      }
      const pip = lastOf('pip_start')
      if (pip && !list.some((e) => e.event_type === 'pip_review' && e.event_date >= pip.due_date)) {
        const left = daysBetween(today, pip.due_date)
        if (left <= 14) out.push(reminder(c.staff_id, c.id, 'pip', left < 0 ? 'overdue' : 'soon', pip.due_date, left < 0 ? `PIP ended ${pip.due_date}. Record the final review.` : `PIP ends in ${left} day(s).`))
      }
      for (const s of list.filter((e) => e.event_type === 'suspension' && e.suspension_kind === 'inquiry')) {
        if (s.suspension_end < today && !list.some((e) => e.event_type === 'di_finding')) {
          out.push(reminder(c.staff_id, c.id, 'suspension_over', 'overdue', s.suspension_end, `Inquiry suspension ended ${s.suspension_end} with no inquiry finding. s14(2) allows 2 weeks at most: the staff member returns to work.`))
        }
      }
      if (needsWagesRestore(list) && list.some((e) => e.event_type === 'di_finding' && e.di_result === 'not_proven')) {
        out.push(reminder(c.staff_id, c.id, 'wages_restore', 'overdue', today, 'Inquiry found no misconduct: restore the wages withheld during suspension (s14(2)) and record it.'))
      }
    } else if (WARNING_OUTCOMES.includes(c.outcome) && c.monitoring_until && c.monitoring_until >= today && daysBetween(today, c.monitoring_until) <= 14) {
      out.push(reminder(c.staff_id, c.id, 'monitoring_end', 'info', c.monitoring_until, `Warning monitoring period ends ${c.monitoring_until}.`))
    }
  }
  const rank = { overdue: 0, soon: 1, info: 2 }
  return out.sort((a, b) => rank[a.level] - rank[b.level] || (a.dueDate < b.dueDate ? -1 : 1))
}

/** Warnings still in their monitoring period for a staff member (closed cases only). */
export const activeWarnings = (cases = [], staffId, today) =>
  cases.filter((c) => c.staff_id === staffId && c.status === 'closed' && WARNING_OUTCOMES.includes(c.outcome) && (!c.monitoring_until || c.monitoring_until >= today))

/**
 * Suspension days that fall inside `month` ('YYYY-MM'), per entry, clipped to the month (calendar days, no checks).
 * The payroll engine deducts suspension through `summarizeSuspensions` in src/lib/payroll/month.js (HR phase 3).
 */
export function suspensionsInMonth(events = [], month) {
  const [y, m] = month.split('-').map(Number)
  const start = `${month}-01`
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  return live(events)
    .filter((e) => e.event_type === 'suspension' && e.suspension_start <= end && e.suspension_end >= start)
    .map((e) => {
      const from = e.suspension_start > start ? e.suspension_start : start
      const to = e.suspension_end < end ? e.suspension_end : end
      return { staffId: e.staff_id, caseId: e.case_id, kind: e.suspension_kind, payPercent: Number(e.pay_percent), from, to, days: daysBetween(from, to) + 1 }
    })
    .sort((a, b) => (a.from < b.from ? -1 : 1))
}

/** Upload checks (bucket limits: 10 MB, PDF / JPG / PNG / WEBP). */
export function validateUpload(file) {
  if (!file) return 'Choose a file.'
  if (!ALLOWED_MIME.includes(file.type)) return 'Only PDF, JPG, PNG or WEBP files.'
  if (!(file.size > 0)) return 'The file is empty.'
  if (file.size > MAX_FILE_BYTES) return 'The file is larger than 10 MB.'
  return null
}

/** Storage object name: '<staff_id>/<id>-<safe file name>' (the guard checks the staff folder). */
export function storagePath(staffId, id, fileName) {
  const name = String(fileName).split(/[\\/]/).pop()
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) : ''
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'file'
  return `${staffId}/${id}-${base}${ext ? `.${ext}` : ''}`
}
