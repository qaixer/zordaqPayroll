// Small display helpers shared by the HR pages.
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date())
export const fmt = (date) => (date ? new Date(`${String(date).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—')
export const fmtTime = (ts) => (ts ? new Date(ts).toLocaleString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kuala_Lumpur' }) : '—')
export const name = (person) => person?.nickname || person?.full_name || person?.email || 'Unknown'
export const LEVEL_TONE = { overdue: 'red', soon: 'amber', info: 'blue' }
export const levelLabel = (level) => (level === 'overdue' ? 'Overdue' : level === 'soon' ? 'Due soon' : 'Note')

// Postgres errors raised by the HR phase 2 guards, in plain words.
export function explainHr(error) {
  const text = error?.message || String(error)
  const map = [
    ['HR_DUE_PROCESS', text.split('HR_DUE_PROCESS: ')[1]?.split('\n')[0]],
    ['HR_WAGES_RESTORE', 'Record that the wages withheld during the inquiry suspension were restored (s14(2)) before closing.'],
    ['HR_CASE_CLOSED', 'This case is closed and locked.'],
    ['HR_CASE_OPEN_FIRST', 'Record the steps first, then close the case.'],
    ['HR_CASE_LOCKED', 'The staff member of a case cannot be changed.'],
    ['HR_EVENT_APPEND_ONLY', 'Timeline entries cannot be edited or deleted. Void the wrong entry and add a new one.'],
    ['HR_SUSPENSION_LIMIT', 'Suspension of this kind cannot exceed 14 days in one case (s14).'],
    ['HR_SUSPENSION_PERFORMANCE', 'Suspension is for misconduct, not poor performance.'],
    ['HR_LETTER_RECORD', text.split('HR_LETTER_RECORD: ')[1]?.split('\n')[0]],
    ['HR_LETTER_APPEND_ONLY', 'Letters cannot be edited or deleted. Void the wrong letter and generate a new one.'],
    ['HR_DOC_NO_DELETE', 'Documents cannot be deleted. Archive it instead.'],
    ['HR_DOC_CASE_LOCKED', 'A document attached to a disciplinary case cannot be archived or detached.'],
    ['HR_DOC_CASE_STAFF', 'That case belongs to another staff member.'],
    ['HR_DOC_LOCKED', 'The file of a document cannot be changed. Upload a new one.'],
    ['HR_DOC_PATH', 'The file must be stored under the staff member\'s folder.'],
  ]
  for (const [code, message] of map) if (text.includes(code)) return message || text
  if (error?.code === '23503' || text.includes('foreign key')) return 'This case already has timeline entries or documents, so it cannot be deleted.'
  if (error?.code === '23514' || text.includes('check constraint')) return 'Some fields are missing or do not fit this step.'
  return text
}
