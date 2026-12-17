import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Ban, BellRing, Gavel, Lock, Plus, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  CASE_TYPE_LABEL, DI_RESULT_LABEL, EVENT_LABEL, EVENTS_BY_TYPE, OUTCOME_LABEL, OUTCOMES_BY_TYPE, WARNING_LEVEL_LABEL, WARNING_OUTCOMES,
  activeWarnings, caseReminders, dueProcessGaps, needsWagesRestore, suspensionDays, toEventRow, validateEvent,
} from '../lib/hr/discipline.js'
import { Badge, Button, Card, Empty, Field, Input, Select } from './ui'
import { DocumentList } from './HrDocuments'
import { CaseLetters } from './HrLetters'
import { LEVEL_TONE, explainHr, fmt, fmtTime, levelLabel, name, today } from './hrCommon'

const TYPE_TONE = { minor: 'blue', gross: 'red', performance: 'amber', awol: 'red' }
const TERMINATING = ['dismissal', 'terminated_with_notice', 'terminated_s15_2']

// Short hint per step, from the due-process flow in .claude/skills/hr-malaysia-zordaq/references/aliran-hr.md.
const STEP_HINT = {
  investigation: 'Collect evidence and statements without drawing conclusions yet. For lateness use the attendance records.',
  show_cause_issued: 'State each allegation (date, time, place, facts). Give 3–7 working days for a written reply.',
  suspension: 'Inquiry (s14(2)): up to 2 weeks, at least half wages, restored if no misconduct is found. Punishment (s14(1)(c)): up to 2 weeks without wages, only after a due inquiry.',
  di_notice: 'Usually 5–7 working days before the hearing. Say the charges, date, place and that the staff member may bring evidence.',
  di_hearing: 'Panel must be independent: not the complainant or the investigator.',
  contact_attempt: 'Record each call, WhatsApp, letter (registered post AR to last address) and emergency contact.',
  pip_start: 'Set clear targets and support. Typical period 30–90 days.',
  wages_restored: 'Inquiry found no misconduct. Once saved, inquiry suspension days not yet paid are no longer deducted, and the next draft payroll run offers to pay back what finalised payslips already deducted (tick it in Review).',
}

const blankStep = (type = 'note') => ({ event_type: type, event_date: today(), details: '', due_date: '', warning_level: '', suspension_kind: 'inquiry', suspension_start: '', suspension_end: '', pay_percent: '50', di_panel: '', di_result: '' })

function eventSummary(e) {
  const bits = []
  if (e.event_type === 'warning_letter') bits.push(`${WARNING_LEVEL_LABEL[e.warning_level]} warning`)
  if (e.event_type === 'suspension') bits.push(`${e.suspension_kind === 'inquiry' ? 'For inquiry (s14(2))' : 'Punishment (s14(1)(c))'} ${fmt(e.suspension_start)} – ${fmt(e.suspension_end)} (${suspensionDays(e)} day(s)) at ${Number(e.pay_percent)}% pay`)
  if (e.event_type === 'show_cause_issued') bits.push(`Reply by ${fmt(e.due_date)}`)
  if (e.event_type === 'di_notice') bits.push(`Hearing ${fmt(e.due_date)}`)
  if (e.event_type === 'pip_start') bits.push(`PIP until ${fmt(e.due_date)}`)
  if (e.event_type === 'di_hearing') bits.push(`Panel: ${e.di_panel}`)
  if (e.event_type === 'di_finding') bits.push(DI_RESULT_LABEL[e.di_result])
  return bits.join(' · ')
}

function StepFields({ form, setForm, caseRow }) {
  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))
  const t = form.event_type
  return <div className="grid gap-4 sm:grid-cols-3">
    <Field label="Step"><Select value={t} onChange={(e) => setForm({ ...blankStep(e.target.value), details: form.details })}>{EVENTS_BY_TYPE[caseRow.case_type].map((value) => <option key={value} value={value}>{EVENT_LABEL[value]}</option>)}</Select></Field>
    <Field label="Date"><Input type="date" value={form.event_date} onChange={update('event_date')} /></Field>
    {t === 'show_cause_issued' && <Field label="Reply deadline"><Input type="date" value={form.due_date} onChange={update('due_date')} /></Field>}
    {t === 'di_notice' && <Field label="Hearing date"><Input type="date" value={form.due_date} onChange={update('due_date')} /></Field>}
    {t === 'pip_start' && <Field label="PIP ends"><Input type="date" value={form.due_date} onChange={update('due_date')} /></Field>}
    {t === 'warning_letter' && <Field label="Level"><Select value={form.warning_level} onChange={update('warning_level')}><option value="">Choose…</option>{Object.entries(WARNING_LEVEL_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>}
    {t === 'di_finding' && <Field label="Finding"><Select value={form.di_result} onChange={update('di_result')}><option value="">Choose…</option>{Object.entries(DI_RESULT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>}
    {t === 'di_hearing' && <Field label="Panel"><Input value={form.di_panel} onChange={update('di_panel')} maxLength={500} placeholder="Names of panel members" /></Field>}
    {t === 'suspension' && <>
      <Field label="Kind"><Select value={form.suspension_kind} onChange={update('suspension_kind')}><option value="inquiry">For inquiry, s14(2) (≥ half pay)</option><option value="punishment">Punishment, s14(1)(c) (no pay)</option></Select></Field>
      <Field label="First day"><Input type="date" value={form.suspension_start} onChange={update('suspension_start')} /></Field>
      <Field label="Last day"><Input type="date" value={form.suspension_end} onChange={update('suspension_end')} /></Field>
      {form.suspension_kind === 'inquiry' && <Field label="Pay during suspension (%)" hint="At least 50%."><Input inputMode="decimal" value={form.pay_percent} onChange={update('pay_percent')} /></Field>}
    </>}
    <div className="sm:col-span-3"><Field label="What happened" hint={STEP_HINT[t]}><textarea value={form.details} onChange={update('details')} maxLength={4000} rows={3} className="w-full rounded-2xl border border-white/10 bg-ink/60 px-3.5 py-2.5 text-sm text-white outline-none focus:border-electric/70" /></Field></div>
  </div>
}

function AbsenceEvidence({ caseRow }) {
  const [dates, setDates] = useState(null)
  useEffect(() => {
    // Workshop table, read only: ABSENT days around the incident.
    const from = new Date(Date.parse(`${caseRow.incident_date}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10)
    const to = new Date(Date.parse(`${caseRow.incident_date}T00:00:00Z`) + 21 * 86400000).toISOString().slice(0, 10)
    supabase.from('attendance_absences').select('absence_date').eq('staff_id', caseRow.staff_id).eq('status', 'absent').gte('absence_date', from).lte('absence_date', to).order('absence_date')
      .then(({ data, error }) => setDates(error ? [] : (data || []).map((r) => r.absence_date)))
  }, [caseRow.id])
  if (!dates) return null
  return <div className="mt-3 rounded-2xl bg-white/[.03] p-3 text-xs text-slate-400">Workshop ABSENT records near {fmt(caseRow.incident_date)}: {dates.length ? dates.map(fmt).join(', ') : 'none'}. s15(2) applies to absence of more than 2 consecutive working days without leave or a reasonable excuse.</div>
}

function CasePanel({ caseRow, person, profile, events, documents, allCases, onChanged, onClose }) {
  const [mode, setMode] = useState(null) // 'step' | 'close'
  const [step, setStep] = useState(blankStep())
  const [close, setClose] = useState({ outcome: '', outcome_date: today(), outcome_reason: '', monitoring_until: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const closed = caseRow.status === 'closed'
  const timeline = [...events].sort((a, b) => (a.event_date === b.event_date ? (a.created_at < b.created_at ? -1 : 1) : a.event_date < b.event_date ? -1 : 1))
  const gaps = close.outcome ? dueProcessGaps(caseRow.case_type, close.outcome, events) : []
  const priorWarnings = activeWarnings(allCases.filter((c) => c.id !== caseRow.id), caseRow.staff_id, today())

  async function run(action) {
    setBusy(true); setError('')
    const { error: actionError } = await action()
    setBusy(false)
    if (actionError) { setError(explainHr(actionError)); return false }
    setMode(null); onChanged(); return true
  }

  function submitStep(event) {
    event.preventDefault()
    const problems = validateEvent(step, caseRow, events)
    if (problems.length) { setError(problems.join(' ')); return }
    run(() => supabase.from('payroll_hr_case_events').insert(toEventRow(step, caseRow)))
  }

  function submitClose(event) {
    event.preventDefault()
    const problems = []
    if (!close.outcome) problems.push('Choose the outcome.')
    if (!close.outcome_date) problems.push('Decision date is required.')
    else if (close.outcome_date < caseRow.incident_date) problems.push('Decision date is before the incident.')
    if (!close.outcome_reason.trim()) problems.push('Give the reason for the decision.')
    if (close.monitoring_until && close.monitoring_until <= close.outcome_date) problems.push('Monitoring must end after the decision date.')
    problems.push(...gaps)
    if (problems.length) { setError(problems.join(' ')); return }
    if (!window.confirm(`Close this case as "${OUTCOME_LABEL[close.outcome]}"? A closed case is locked: no more timeline entries or changes.`)) return
    run(() => supabase.from('payroll_hr_cases').update({
      status: 'closed', outcome: close.outcome, outcome_date: close.outcome_date, outcome_reason: close.outcome_reason.trim(),
      monitoring_until: WARNING_OUTCOMES.includes(close.outcome) ? (close.monitoring_until || null) : null,
    }).eq('id', caseRow.id))
  }

  async function voidEvent(e) {
    const reason = window.prompt(`Void "${EVENT_LABEL[e.event_type]}" of ${fmt(e.event_date)}? It stays on the record, crossed out. Reason:`)
    if (!reason?.trim()) return
    run(() => supabase.from('payroll_hr_case_events').update({ voided_at: new Date().toISOString(), void_reason: reason.trim().slice(0, 1000) }).eq('id', e.id))
  }

  async function deleteCase() {
    if (!window.confirm('Delete this case? Only for a case opened by mistake with no timeline entries or documents. The delete is kept in the HR audit log.')) return
    if (await run(() => supabase.from('payroll_hr_cases').delete().eq('id', caseRow.id))) onClose()
  }

  const updateClose = (key) => (event) => setClose((prev) => ({ ...prev, [key]: event.target.value }))
  const highRisk = ['gross', 'awol'].includes(caseRow.case_type) || TERMINATING.includes(close.outcome) || close.outcome === 'demotion'

  return <Card>
    <div className="flex items-start justify-between gap-3">
      <div>
        <div className="flex flex-wrap items-center gap-2"><Badge tone={TYPE_TONE[caseRow.case_type]}>{CASE_TYPE_LABEL[caseRow.case_type]}</Badge>{closed ? <Badge tone="neutral"><Lock size={11} className="mr-1" />Closed</Badge> : <Badge tone="amber">Open</Badge>}</div>
        <h2 className="mt-2 text-xl font-black text-white">{caseRow.title}</h2>
        <div className="mt-1 text-xs text-slate-500">{name(person)} · incident {fmt(caseRow.incident_date)} · opened {fmtTime(caseRow.created_at)}</div>
      </div>
      <Button variant="secondary" onClick={onClose}><X size={16} /></Button>
    </div>
    <div className="mt-3 whitespace-pre-line rounded-2xl bg-white/[.03] p-3 text-sm text-slate-300">{caseRow.allegation}</div>
    {priorWarnings.length > 0 && <div className="mt-3 text-xs text-ember">Warnings still in force: {priorWarnings.map((c) => `${OUTCOME_LABEL[c.outcome]} (${fmt(c.outcome_date)}${c.monitoring_until ? `, until ${fmt(c.monitoring_until)}` : ''})`).join('; ')}</div>}
    {caseRow.case_type === 'awol' && <AbsenceEvidence caseRow={caseRow} />}
    {closed && <div className="mt-3 rounded-2xl border border-white/10 p-3 text-sm"><b className="text-white">{OUTCOME_LABEL[caseRow.outcome]}</b><span className="text-slate-400"> · {fmt(caseRow.outcome_date)}{caseRow.monitoring_until ? ` · monitoring until ${fmt(caseRow.monitoring_until)}` : ''}</span><div className="mt-1 whitespace-pre-line text-slate-300">{caseRow.outcome_reason}</div>
      {TERMINATING.includes(caseRow.outcome) && <div className="mt-2 text-xs text-ember">Next: end the contract on the Contracts tab, set "Date left" in Salary profiles, file CP22A, and settle final pay.</div>}</div>}

    {!closed && <div className="mt-5 flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => { setError(''); setStep(blankStep(EVENTS_BY_TYPE[caseRow.case_type][0])); setMode('step') }}><Plus size={16} /> Add step</Button>
      <Button variant="secondary" onClick={() => { setError(''); setMode('close') }}><Gavel size={16} /> Decide & close</Button>
      {events.length === 0 && !documents.some((d) => d.case_id === caseRow.id) && <Button variant="danger" onClick={deleteCase}>Delete case</Button>}
    </div>}
    {!mode && error && <div className="mt-4 rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}

    {mode === 'step' && <form onSubmit={submitStep} className="mt-5 grid gap-4 rounded-2xl border border-white/10 bg-white/[.03] p-4">
      <StepFields form={step} setForm={setStep} caseRow={caseRow} />
      <div className="text-xs text-slate-500">Entries cannot be edited later. A wrong entry is voided (kept, crossed out) and re-entered.</div>
      {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
      <div className="flex gap-2"><Button disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button><Button type="button" variant="secondary" onClick={() => setMode(null)}>Cancel</Button></div>
    </form>}

    {mode === 'close' && <form onSubmit={submitClose} className="mt-5 grid gap-4 rounded-2xl border border-white/10 bg-white/[.03] p-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Outcome"><Select value={close.outcome} onChange={updateClose('outcome')}><option value="">Choose…</option>{OUTCOMES_BY_TYPE[caseRow.case_type].map((v) => <option key={v} value={v}>{OUTCOME_LABEL[v]}</option>)}</Select></Field>
        <Field label="Decision date"><Input type="date" value={close.outcome_date} onChange={updateClose('outcome_date')} /></Field>
        {WARNING_OUTCOMES.includes(close.outcome) && <Field label="Monitor until (optional)" hint="Usually 6–12 months."><Input type="date" value={close.monitoring_until} onChange={updateClose('monitoring_until')} /></Field>}
        <div className="sm:col-span-3"><Field label="Reason (based on the record above)"><Input value={close.outcome_reason} onChange={updateClose('outcome_reason')} maxLength={2000} /></Field></div>
      </div>
      {gaps.length > 0 && <div className="rounded-2xl border border-ember/30 bg-ember/10 p-3 text-sm text-orange-100"><AlertTriangle className="mr-2 inline" size={15} />Missing before this outcome:<ul className="mt-1 list-disc pl-5">{gaps.map((g) => <li key={g}>{g}</li>)}</ul></div>}
      {close.outcome === 'no_action' && needsWagesRestore(events) && <div className="text-xs text-ember">Staff was suspended for the inquiry below full pay. If the inquiry found no misconduct, close as "Dropped / not proven" and restore the withheld wages (s14(2)).</div>}
      {highRisk && <div className="text-xs text-slate-400">High-risk decision. Consider checking with JTK or a lawyer before the letter goes out. Dismissal for misconduct can be challenged under s20 Industrial Relations Act 1967.</div>}
      {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
      <div className="flex gap-2"><Button disabled={busy || gaps.length > 0}>{busy ? 'Saving…' : 'Close case'}</Button><Button type="button" variant="secondary" onClick={() => setMode(null)}>Cancel</Button></div>
    </form>}

    <h3 className="mt-6 text-sm font-bold uppercase tracking-wide text-slate-500">Timeline</h3>
    {timeline.length === 0 ? <div className="mt-2 text-sm text-slate-400">No steps recorded yet.</div> : <ol className="mt-2 grid gap-2">{timeline.map((e) => <li key={e.id} className={`rounded-2xl border p-3 text-sm ${e.voided_at ? 'border-white/5 opacity-60' : 'border-white/10 bg-white/[.02]'}`}>
      <div className="flex flex-wrap items-center gap-2"><span className="text-slate-400">{fmt(e.event_date)}</span><span className={`font-bold ${e.voided_at ? 'text-slate-400 line-through' : 'text-white'}`}>{EVENT_LABEL[e.event_type]}</span>{eventSummary(e) && <span className="text-slate-300">{eventSummary(e)}</span>}{e.voided_at && <Badge>Voided</Badge>}
        {!closed && !e.voided_at && <button type="button" onClick={() => voidEvent(e)} className="ml-auto rounded-xl p-2 text-slate-500 hover:bg-white/10 hover:text-white" title="Void entry" aria-label="Void entry"><Ban size={14} /></button>}</div>
      <div className="mt-1 whitespace-pre-line text-slate-300">{e.details}</div>
      <div className="mt-1 text-xs text-slate-500">Recorded {fmtTime(e.created_at)}{e.voided_at ? ` · voided ${fmtTime(e.voided_at)}: ${e.void_reason}` : ''}</div>
    </li>)}</ol>}

    <h3 className="mt-6 text-sm font-bold uppercase tracking-wide text-slate-500">Letters</h3>
    <p className="mt-1 text-xs text-slate-500">Generated from the case record and the templates (BM / EN). Printed, signed by hand, then the signed copy is uploaded below. A termination letter is only offered for a case closed with a termination outcome.</p>
    <div className="mt-3"><CaseLetters caseRow={caseRow} person={person} profile={profile} events={events} allCases={allCases} /></div>

    <h3 className="mt-6 text-sm font-bold uppercase tracking-wide text-slate-500">Case documents</h3>
    <p className="mt-1 text-xs text-slate-500">Upload signed letters, replies, statements and inquiry notes. Case documents cannot be archived.</p>
    <div className="mt-3"><DocumentList staffId={caseRow.staff_id} caseId={caseRow.id} defaultCategory={caseRow.case_type === 'performance' ? 'other' : 'show_cause'} documents={documents} onChanged={onChanged} /></div>
  </Card>
}

export default function HrDiscipline({ staff, profiles = {} }) {
  const [cases, setCases] = useState([])
  const [events, setEvents] = useState([])
  const [documents, setDocuments] = useState([])
  const [selected, setSelected] = useState(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ staff_id: '', case_type: 'minor', title: '', allegation: '', incident_date: today() })
  const [showClosed, setShowClosed] = useState(false)
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const [loaded, setLoaded] = useState(false)

  async function load() {
    const [caseResult, eventResult, docResult] = await Promise.all([
      supabase.from('payroll_hr_cases').select('*').order('incident_date', { ascending: false }),
      supabase.from('payroll_hr_case_events').select('*').order('event_date'),
      supabase.from('payroll_hr_documents').select('*').not('case_id', 'is', null).order('created_at', { ascending: false }),
    ])
    const loadError = caseResult.error || eventResult.error || docResult.error
    if (loadError) { setError(loadError.message); setLoaded(true); return }
    setError(''); setCases(caseResult.data || []); setEvents(eventResult.data || []); setDocuments(docResult.data || []); setLoaded(true)
  }
  useEffect(() => { load() }, [])

  const now = today()
  const personById = Object.fromEntries(staff.map((p) => [p.id, p]))
  const people = useMemo(() => staff.filter((p) => p.role === 'staff' && p.is_active !== false), [staff])
  const reminders = useMemo(() => caseReminders({ cases, events, today: now }), [cases, events, now])
  const visible = cases.filter((c) => showClosed || c.status === 'open')
  const selectedCase = cases.find((c) => c.id === selected)

  async function createCase(event) {
    event.preventDefault()
    const problems = []
    if (!form.staff_id) problems.push('Choose the staff member.')
    if (!form.title.trim()) problems.push('Give the case a short title.')
    if (!form.allegation.trim()) problems.push('Describe the allegation or issue (date, time, place, facts).')
    if (!form.incident_date) problems.push('Incident date is required.')
    if (problems.length) { setFormError(problems.join(' ')); return }
    const { data, error: insertError } = await supabase.from('payroll_hr_cases').insert({ ...form, title: form.title.trim(), allegation: form.allegation.trim() }).select().single()
    if (insertError) { setFormError(explainHr(insertError)); return }
    setFormError(''); setCreating(false); setForm({ staff_id: '', case_type: 'minor', title: '', allegation: '', incident_date: today() })
    await load(); setSelected(data.id)
  }
  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))

  return <div className="grid gap-5">
    {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}

    <Card>
      <div className="flex items-center gap-2"><BellRing size={18} className="text-ember" /><h2 className="text-xl font-black text-white">Discipline reminders</h2></div>
      {!loaded ? <div className="mt-3 text-sm text-slate-400">Loading…</div> : reminders.length === 0 ? <div className="mt-3 text-sm text-slate-400">Nothing due.</div> : <div className="mt-3 grid gap-2">{reminders.map((r, i) => <button key={`${r.caseId}-${r.kind}-${i}`} onClick={() => setSelected(r.caseId)} className="flex flex-wrap items-center gap-2 rounded-2xl bg-white/[.03] p-3 text-left text-sm hover:bg-white/[.06]">
        <Badge tone={LEVEL_TONE[r.level]}>{levelLabel(r.level)}</Badge><span className="font-bold text-white">{name(personById[r.staffId])}</span><span className="text-slate-300">{r.text}</span>
      </button>)}</div>}
    </Card>

    {selectedCase && <CasePanel key={selectedCase.id} caseRow={selectedCase} person={personById[selectedCase.staff_id]} profile={profiles[selectedCase.staff_id]} events={events.filter((e) => e.case_id === selectedCase.id)} documents={documents} allCases={cases} onChanged={load} onClose={() => setSelected(null)} />}

    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><Gavel size={18} className="text-electric" /><h2 className="text-xl font-black text-white">Disciplinary cases</h2></div>
        <div className="flex gap-2"><Button variant="secondary" onClick={() => setShowClosed((v) => !v)}>{showClosed ? 'Open only' : 'Show closed'}</Button><Button onClick={() => { setFormError(''); setCreating((v) => !v) }}><Plus size={16} /> New case</Button></div></div>
      <p className="mt-1 text-sm text-slate-500">Employment Act 1955 s14 (misconduct after due inquiry) and s15(2) (absence). Every step is dated, append-only and kept in the HR audit log.</p>

      {creating && <form onSubmit={createCase} className="mt-4 grid gap-4 rounded-2xl border border-white/10 bg-white/[.03] p-4 sm:grid-cols-3">
        <Field label="Staff"><Select value={form.staff_id} onChange={update('staff_id')}><option value="">Choose…</option>{people.map((p) => <option key={p.id} value={p.id}>{name(p)}</option>)}</Select></Field>
        <Field label="Type"><Select value={form.case_type} onChange={update('case_type')}>{Object.entries(CASE_TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <Field label="Incident date"><Input type="date" value={form.incident_date} onChange={update('incident_date')} /></Field>
        <div className="sm:col-span-3"><Field label="Title"><Input value={form.title} onChange={update('title')} maxLength={200} placeholder="e.g. Late 6 times in November" /></Field></div>
        <div className="sm:col-span-3"><Field label="Allegation / issue" hint="Facts only: date, time, place, what happened, who saw it. This becomes the basis of any letter."><textarea value={form.allegation} onChange={update('allegation')} maxLength={4000} rows={4} className="w-full rounded-2xl border border-white/10 bg-ink/60 px-3.5 py-2.5 text-sm text-white outline-none focus:border-electric/70" /></Field></div>
        {formError && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100 sm:col-span-3">{formError}</div>}
        <div className="flex gap-2 sm:col-span-3"><Button>Open case</Button><Button type="button" variant="secondary" onClick={() => setCreating(false)}>Cancel</Button></div>
      </form>}

      {loaded && visible.length === 0 ? <div className="mt-4"><Empty icon={Gavel} title={showClosed ? 'No cases' : 'No open cases'} text="Open a case when there is a complaint, repeated lateness, absence or a performance issue." /></div> : <div className="mt-4 grid gap-2">{visible.map((c) => {
        const count = events.filter((e) => e.case_id === c.id && !e.voided_at).length
        return <button key={c.id} onClick={() => setSelected(c.id)} className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-left text-sm transition hover:bg-white/[.05] ${selected === c.id ? 'border-electric/50' : 'border-white/10'}`}>
          <div className="flex flex-wrap items-center gap-2"><span className="font-bold text-white">{name(personById[c.staff_id])}</span><Badge tone={TYPE_TONE[c.case_type]}>{CASE_TYPE_LABEL[c.case_type]}</Badge><span className="text-slate-300">{c.title}</span></div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400"><span>{fmt(c.incident_date)}</span><span>{count} step(s)</span>{c.status === 'closed' ? <Badge>{OUTCOME_LABEL[c.outcome]}</Badge> : <Badge tone="amber">Open</Badge>}</div>
        </button>
      })}</div>}
    </Card>
  </div>
}
