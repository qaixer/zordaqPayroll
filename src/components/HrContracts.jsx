import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, BellRing, Briefcase, FileCheck2, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  CONTRACT_TYPE_LABEL, DECISION_LABEL, STATUS_LABEL, addDays, chainRisk, contractsByStaff, currentContract, daysBetween,
  hrReminders, joinedDateMismatch, renewalChain, validateContract,
} from '../lib/hr/contracts.js'
import { Badge, Button, Card, Empty, Field, Input, Select } from './ui'
import { ContractLetters } from './HrLetters'

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date())
const fmt = (date) => (date ? new Date(`${date}T00:00:00Z`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—')
const rm = (value) => (value == null ? '—' : `RM ${Number(value).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const name = (person) => person?.nickname || person?.full_name || person?.email || 'Unknown'
const LEVEL_TONE = { overdue: 'red', soon: 'amber', info: 'blue' }
const STATUS_TONE = { active: 'green', renewed: 'neutral', ended: 'neutral', terminated: 'red' }

// Postgres errors raised by the guard / RPC, in plain words.
function explain(error) {
  const text = error?.message || String(error)
  if (text.includes('HR_CONTRACT_OVERLAP')) return 'This staff member already has a contract covering these dates.'
  if (text.includes('HR_DECISION_LOCKED')) return 'The renewal decision is already recorded and cannot be changed.'
  if (text.includes('HR_CONTRACT_NOT_ACTIVE')) return 'Only an active contract can be renewed.'
  if (text.includes('HR_CONTRACT_NO_END')) return 'An open-ended contract cannot be renewed.'
  if (text.includes('HR_ADMIN_ONLY')) return 'Admin only.'
  if (text.includes('HR_CONTRACT_LOCKED')) return 'Staff and renewal link cannot be changed.'
  if (error?.code === '23503' || text.includes('foreign key')) return 'This contract is linked to a renewal or a saved letter, so it cannot be deleted. Use Edit to correct it.'
  if (error?.code === '23514' || text.includes('check constraint')) return 'Some fields do not fit the contract type (e.g. fixed-term needs a reason and end date; probation is for permanent only).'
  return text
}

const blankContract = (start = '') => ({ contract_type: 'permanent', start_date: start, end_date: '', fixed_term_reason: '', probation_end: '', notice_days: '', monthly_pay: '', notes: '' })
const fromContractRow = (c) => ({
  contract_type: c.contract_type, start_date: c.start_date || '', end_date: c.end_date || '', fixed_term_reason: c.fixed_term_reason || '',
  probation_end: c.probation_end || '', notice_days: c.notice_days ?? '', monthly_pay: c.monthly_pay ?? '', notes: c.notes || '',
})
const toContractRow = (form) => ({
  contract_type: form.contract_type,
  start_date: form.start_date,
  end_date: form.end_date || null,
  fixed_term_reason: form.contract_type === 'fixed_term' ? form.fixed_term_reason.trim() : (form.fixed_term_reason.trim() || null),
  probation_end: form.contract_type === 'permanent' ? (form.probation_end || null) : null,
  notice_days: form.notice_days === '' ? null : Number(form.notice_days),
  monthly_pay: form.monthly_pay === '' ? null : form.monthly_pay,
  notes: form.notes?.trim() || null,
})

function ContractFields({ form, setForm, lockStart = false, lockEnd = false, lockType = false }) {
  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))
  return <div className="grid gap-4 sm:grid-cols-3">
    <Field label="Contract type"><Select value={form.contract_type} onChange={update('contract_type')} disabled={lockType}>{Object.entries(CONTRACT_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
    <Field label="Start date" hint={lockStart ? 'Day after the previous contract ends (no gap).' : undefined}><Input type="date" value={form.start_date} onChange={update('start_date')} disabled={lockStart} /></Field>
    <Field label={form.contract_type === 'permanent' ? 'End date (optional)' : 'End date'}><Input type="date" value={form.end_date} onChange={update('end_date')} disabled={lockEnd} /></Field>
    {form.contract_type === 'fixed_term' && <div className="sm:col-span-3"><Field label="Why is this job fixed-term?" hint="e.g. covering maternity leave, seasonal work before Raya, a set project. If the real reason is 'try first', use a permanent contract with probation."><Input value={form.fixed_term_reason} onChange={update('fixed_term_reason')} maxLength={500} /></Field></div>}
    {form.contract_type === 'permanent' && <Field label="Probation ends (optional)"><Input type="date" value={form.probation_end} onChange={update('probation_end')} /></Field>}
    <Field label={form.contract_type === 'intern' ? 'Monthly allowance (RM)' : 'Monthly basic on contract (RM)'} hint="Record only. Payroll uses Salary profiles."><Input inputMode="decimal" value={form.monthly_pay} onChange={update('monthly_pay')} placeholder="1700.00" /></Field>
    <Field label="Notice period (days)"><Input inputMode="numeric" value={form.notice_days} onChange={update('notice_days')} placeholder="30" /></Field>
    <div className="sm:col-span-3"><Field label="Notes"><Input value={form.notes} onChange={update('notes')} maxLength={2000} /></Field></div>
  </div>
}

function StaffPanel({ person, employee, contracts, allContracts, filings, onChanged, onClose }) {
  const [mode, setMode] = useState(null) // 'add' | 'edit' | 'renew' | 'not_renew' | 'end' | 'probation' | 'filing'
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(blankContract())
  const [extra, setExtra] = useState({ reason: '', date: today(), status: 'ended', form: 'CP22', reference: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const now = today()
  const current = currentContract(contracts, now)
  const active = contracts.find((c) => c.status === 'active' && c.start_date <= now) || contracts.find((c) => c.status === 'active')
  const staffFilings = filings.filter((f) => f.staff_id === person.id)

  function open(next) {
    setError('')
    setMode(next)
    if (next === 'add') setForm(blankContract(contracts.length ? '' : (employee?.date_joined || '')))
    if (next === 'renew') setForm({ ...blankContract(active?.end_date ? addDays(active.end_date, 1) : ''), contract_type: active?.contract_type === 'intern' ? 'permanent' : active?.contract_type || 'fixed_term', monthly_pay: active?.monthly_pay ?? '', notice_days: active?.notice_days ?? '', fixed_term_reason: active?.fixed_term_reason || '' })
    setExtra({ reason: '', date: next === 'end' ? (active?.end_date && active.end_date < now ? active.end_date : now) : now, status: 'ended', form: 'CP22', reference: '' })
  }

  const renewalOf = (c) => allContracts.find((x) => x.previous_contract_id === c.id)

  function openEdit(c) {
    setError(''); setEditing(c); setForm(fromContractRow(c)); setMode('edit')
  }

  async function removeContract(c) {
    if (c.previous_contract_id || renewalOf(c)) { setError('This contract is part of a renewal chain, so it cannot be deleted. Use Edit to correct it.'); return }
    if (!window.confirm(`Delete ${CONTRACT_TYPE_LABEL[c.contract_type].toLowerCase()} contract for ${name(person)} from ${fmt(c.start_date)}? Use this only for a contract entered by mistake. The delete is kept in the HR audit log.`)) return
    setMode(null)
    run(() => supabase.from('payroll_hr_contracts').delete().eq('id', c.id))
  }

  async function run(action) {
    setBusy(true); setError('')
    const { error: actionError } = await action()
    setBusy(false)
    if (actionError) { setError(explain(actionError)); return }
    setMode(null); onChanged()
  }

  function submitAdd(event) {
    event.preventDefault()
    const problems = validateContract(form)
    if (problems.length) { setError(problems.join(' ')); return }
    run(() => supabase.from('payroll_hr_contracts').insert({ staff_id: person.id, status: 'active', ...toContractRow(form) }))
  }
  function submitEdit(event) {
    event.preventDefault()
    const problems = validateContract(form)
    if (problems.length) { setError(problems.join(' ')); return }
    const row = toContractRow(form)
    if (editing.previous_contract_id) delete row.start_date
    if (renewalOf(editing)) { delete row.end_date; delete row.contract_type }
    run(() => supabase.from('payroll_hr_contracts').update(row).eq('id', editing.id))
  }
  function submitRenew(event) {
    event.preventDefault()
    const problems = validateContract(form)
    if (!extra.reason.trim()) problems.push('Give the reason for the decision (performance, attendance, business need).')
    if (problems.length) { setError(problems.join(' ')); return }
    const row = toContractRow(form)
    run(() => supabase.rpc('payroll_hr_renew_contract', {
      p_contract_id: active.id, p_contract_type: row.contract_type, p_end_date: row.end_date, p_fixed_term_reason: row.fixed_term_reason,
      p_monthly_pay: row.monthly_pay, p_notice_days: row.notice_days, p_probation_end: row.probation_end, p_decision_reason: extra.reason.trim(),
    }))
  }
  function submitNotRenew(event) {
    event.preventDefault()
    if (!extra.reason.trim()) { setError('Give the reason for not renewing.'); return }
    run(() => supabase.from('payroll_hr_contracts').update({ renewal_decision: 'not_renew', decision_reason: extra.reason.trim() }).eq('id', active.id))
  }
  function submitEnd(event) {
    event.preventDefault()
    if (!extra.date) { setError('Last working day is required.'); return }
    if (extra.status === 'terminated' && !extra.reason.trim()) { setError('Give the reason for ending the contract early.'); return }
    const notes = extra.reason.trim() ? [active.notes, `${STATUS_LABEL[extra.status]} ${extra.date}: ${extra.reason.trim()}`].filter(Boolean).join('\n') : active.notes
    run(() => supabase.from('payroll_hr_contracts').update({ status: extra.status, ended_on: extra.date, notes }).eq('id', active.id))
  }
  function submitProbation(event) {
    event.preventDefault()
    if (!extra.date) { setError('Confirmation date is required.'); return }
    run(() => supabase.from('payroll_hr_contracts').update({ probation_confirmed_on: extra.date }).eq('id', active.id))
  }
  function submitFiling(event) {
    event.preventDefault()
    if (!extra.date) { setError('Filing date is required.'); return }
    run(() => supabase.from('payroll_hr_filings').insert({ staff_id: person.id, form: extra.form, filed_on: extra.date, reference: extra.reference.trim() || null }))
  }

  const risk = active ? chainRisk(active, allContracts) : null
  const mismatch = contracts.some((c) => joinedDateMismatch(c, allContracts, employee?.date_joined))
  const updateExtra = (key) => (event) => setExtra((prev) => ({ ...prev, [key]: event.target.value }))

  return <Card>
    <div className="flex items-start justify-between gap-3">
      <div><h2 className="text-xl font-black text-white">{name(person)}</h2><div className="mt-1 text-xs text-slate-500">Date joined (Salary profiles): {fmt(employee?.date_joined)}{employee?.date_left ? ` · Date left: ${fmt(employee.date_left)}` : ''}</div></div>
      <Button variant="secondary" onClick={onClose}><X size={16} /></Button>
    </div>

    {mismatch && <div className="mt-4 rounded-2xl border border-ember/30 bg-ember/10 p-3 text-sm text-orange-100"><AlertTriangle className="mr-2 inline" size={15} />The first contract starts on a different day from "Date joined" in Salary profiles. The workshop uses Date joined for leave limits. Check which one is right; HR never changes it for you.</div>}
    {risk && <div className="mt-4 rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100"><AlertTriangle className="mr-2 inline" size={15} />Fixed-term since {fmt(risk.since)}{risk.renewals ? `, renewed ${risk.renewals} time(s)` : ''}{risk.longChain ? ', 2 years or more' : ''}. For core workshop work the court may treat this as a permanent job, so not renewing can count as dismissal. Talk to JTK or a lawyer before not renewing.</div>}

    <div className="mt-5 flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => open('add')}><Plus size={16} /> New contract</Button>
      {active && active.end_date && !active.renewal_decision && <Button variant="secondary" onClick={() => open('renew')}><RefreshCw size={16} /> Renew</Button>}
      {active && active.end_date && !active.renewal_decision && <Button variant="secondary" onClick={() => open('not_renew')}>Not renewing</Button>}
      {active && <Button variant="secondary" onClick={() => open('end')}>End contract</Button>}
      {active?.probation_end && !active.probation_confirmed_on && <Button variant="secondary" onClick={() => open('probation')}>Confirm probation</Button>}
      <Button variant="secondary" onClick={() => open('filing')}><FileCheck2 size={16} /> Record CP22 / CP22A</Button>
    </div>

    {!mode && error && <div className="mt-4 rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
    {mode && <form className="mt-5 grid gap-4 rounded-2xl border border-white/10 bg-white/[.03] p-4" onSubmit={{ add: submitAdd, edit: submitEdit, renew: submitRenew, not_renew: submitNotRenew, end: submitEnd, probation: submitProbation, filing: submitFiling }[mode]}>
      {mode === 'add' && <ContractFields form={form} setForm={setForm} />}
      {mode === 'edit' && editing && <>
        <div className="text-sm text-slate-300">Correcting the {CONTRACT_TYPE_LABEL[editing.contract_type].toLowerCase()} contract from {fmt(editing.start_date)}. Every change is kept in the HR audit log.{editing.previous_contract_id ? ' Start date is fixed because it follows the previous contract.' : ''}{renewalOf(editing) ? ' Type and end date are fixed because a renewal follows this contract.' : ''}</div>
        <ContractFields form={form} setForm={setForm} lockStart={!!editing.previous_contract_id} lockEnd={!!renewalOf(editing)} lockType={!!renewalOf(editing)} />
      </>}
      {mode === 'renew' && <>
        <div className="text-sm text-slate-300">Renewing {CONTRACT_TYPE_LABEL[active.contract_type].toLowerCase()} contract ending {fmt(active.end_date)}. The new one starts the next day, so service stays continuous and Date joined is not changed. Sign the new letter before {fmt(active.end_date)}.</div>
        <ContractFields form={form} setForm={setForm} lockStart />
        <Field label="Reason for the decision"><Input value={extra.reason} onChange={updateExtra('reason')} maxLength={1000} placeholder="Performance, attendance, business need" /></Field>
      </>}
      {mode === 'not_renew' && <>
        <div className="text-sm text-slate-300">The contract ends {fmt(active.end_date)}. Tell the staff member in writing at least 30 days before, file CP22A on MyTax at least 30 days before the last day, and set "Date left" in Salary profiles.</div>
        <Field label="Reason for not renewing"><Input value={extra.reason} onChange={updateExtra('reason')} maxLength={1000} /></Field>
      </>}
      {mode === 'end' && <div className="grid gap-4 sm:grid-cols-3">
        <Field label="How it ended"><Select value={extra.status} onChange={updateExtra('status')}><option value="ended">Ended (end date reached / resigned)</option><option value="terminated">Terminated early</option></Select></Field>
        <Field label="Last working day"><Input type="date" value={extra.date} onChange={updateExtra('date')} /></Field>
        <Field label={extra.status === 'terminated' ? 'Reason' : 'Note (optional)'}><Input value={extra.reason} onChange={updateExtra('reason')} maxLength={500} /></Field>
        <div className="text-xs text-slate-500 sm:col-span-3">Also set "Date left" in Salary profiles (the workshop prorates leave from it) and settle final pay. Terminating for misconduct needs a domestic inquiry first.</div>
      </div>}
      {mode === 'probation' && <Field label="Confirmed from"><Input type="date" value={extra.date} onChange={updateExtra('date')} /></Field>}
      {mode === 'filing' && <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Form"><Select value={extra.form} onChange={updateExtra('form')}><option value="CP22">CP22 (new employee)</option><option value="CP22A">CP22A (employee leaving)</option></Select></Field>
        <Field label="Filed on"><Input type="date" value={extra.date} onChange={updateExtra('date')} /></Field>
        <Field label="MyTax reference (optional)"><Input value={extra.reference} onChange={updateExtra('reference')} maxLength={200} /></Field>
      </div>}
      {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
      <div className="flex gap-2"><Button disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button><Button type="button" variant="secondary" onClick={() => setMode(null)}>Cancel</Button></div>
    </form>}

    <h3 className="mt-6 text-sm font-bold uppercase tracking-wide text-slate-500">Contracts</h3>
    {contracts.length === 0 ? <div className="mt-2 text-sm text-slate-400">No contract recorded yet.</div> : <div className="mt-2 grid gap-2">{contracts.map((c) => <div key={c.id} className={`rounded-2xl border p-3 text-sm ${c.id === current?.id ? 'border-electric/40 bg-electric/5' : 'border-white/10 bg-white/[.02]'}`}>
      <div className="flex flex-wrap items-center gap-2"><Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge><span className="font-bold text-white">{CONTRACT_TYPE_LABEL[c.contract_type]}</span><span className="text-slate-400">{fmt(c.start_date)} – {c.end_date ? fmt(c.end_date) : 'no end date'}</span>{c.ended_on && <span className="text-slate-400">· last day {fmt(c.ended_on)}</span>}{c.previous_contract_id && <Badge>Renewal {renewalChain(c, allContracts).length - 1}</Badge>}<span className="ml-auto flex gap-1"><button type="button" onClick={() => openEdit(c)} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Edit contract" title="Edit"><Pencil size={15} /></button>{!c.previous_contract_id && !renewalOf(c) && <button type="button" onClick={() => removeContract(c)} className="rounded-xl p-2 text-slate-400 hover:bg-red-400/20 hover:text-red-100" aria-label="Delete contract" title="Delete"><Trash2 size={15} /></button>}</span></div>
      <div className="mt-1 grid gap-0.5 text-xs text-slate-400">
        {c.fixed_term_reason && <div>Fixed-term reason: {c.fixed_term_reason}</div>}
        {c.probation_end && <div>Probation to {fmt(c.probation_end)}{c.probation_confirmed_on ? ` · confirmed ${fmt(c.probation_confirmed_on)}` : ''}</div>}
        <div>Pay on contract: {rm(c.monthly_pay)} · Notice: {c.notice_days ?? '—'} day(s)</div>
        {c.renewal_decision && <div>Decision: {DECISION_LABEL[c.renewal_decision]} ({c.decision_reason}) · {fmt(c.decided_at?.slice(0, 10))}</div>}
        {c.notes && <div className="whitespace-pre-line">Notes: {c.notes}</div>}
      </div>
    </div>)}</div>}

    <h3 className="mt-6 text-sm font-bold uppercase tracking-wide text-slate-500">Contract letters</h3>
    <p className="mt-1 text-xs text-slate-500">Offer letter, renewal, contract ending, confirmation and intern training agreement, generated from the contract record and the templates (BM / EN). Printed, signed by hand, then the signed copy is uploaded under Documents.</p>
    <div className="mt-3"><ContractLetters person={person} profile={employee} contracts={contracts} allContracts={allContracts} /></div>

    <h3 className="mt-6 text-sm font-bold uppercase tracking-wide text-slate-500">LHDN filings</h3>
    {staffFilings.length === 0 ? <div className="mt-2 text-sm text-slate-400">None recorded.</div> : <div className="mt-2 grid gap-1 text-sm text-slate-300">{staffFilings.map((f) => <div key={f.id}>{f.form} · filed {fmt(f.filed_on)}{f.reference ? ` · ref ${f.reference}` : ''}</div>)}</div>}
  </Card>
}

export default function HrContracts({ staff, profiles }) {
  const [contracts, setContracts] = useState([])
  const [filings, setFilings] = useState([])
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)

  async function load() {
    const [contractResult, filingResult] = await Promise.all([
      supabase.from('payroll_hr_contracts').select('*').order('start_date', { ascending: false }),
      supabase.from('payroll_hr_filings').select('*').order('filed_on', { ascending: false }),
    ])
    const loadError = contractResult.error || filingResult.error
    if (loadError) { setError(loadError.message); setLoaded(true); return }
    setError(''); setContracts(contractResult.data || []); setFilings(filingResult.data || []); setLoaded(true)
  }
  useEffect(() => { load() }, [])

  const now = today()
  const people = useMemo(() => staff.filter((p) => p.role === 'staff' && (p.is_active !== false || contracts.some((c) => c.staff_id === p.id))), [staff, contracts])
  const byStaff = useMemo(() => contractsByStaff(contracts), [contracts])
  const reminders = useMemo(() => hrReminders({ staffIds: people.map((p) => p.id), contracts, employees: profiles, filings, today: now }), [people, contracts, profiles, filings, now])
  const personById = Object.fromEntries(staff.map((p) => [p.id, p]))
  const missing = people.filter((p) => p.is_active !== false && !(byStaff[p.id]?.length))

  return <div className="grid gap-5">
    {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}

    <Card>
      <div className="flex items-center gap-2"><BellRing size={18} className="text-ember" /><h2 className="text-xl font-black text-white">Reminders</h2></div>
      {!loaded ? <div className="mt-3 text-sm text-slate-400">Loading…</div> : reminders.length === 0 ? <div className="mt-3 text-sm text-slate-400">Nothing due in the next 60 days.</div> : <div className="mt-3 grid gap-2">{reminders.map((r, index) => <button key={`${r.staffId}-${r.kind}-${index}`} onClick={() => setSelected(r.staffId)} className="flex flex-wrap items-center gap-2 rounded-2xl bg-white/[.03] p-3 text-left text-sm hover:bg-white/[.06]">
        <Badge tone={LEVEL_TONE[r.level]}>{r.level === 'overdue' ? 'Overdue' : r.level === 'soon' ? 'Due soon' : 'Note'}</Badge><span className="font-bold text-white">{name(personById[r.staffId])}</span><span className="text-slate-300">{r.text}</span>
      </button>)}</div>}
      {loaded && missing.length > 0 && <div className="mt-3 text-xs text-slate-500">{missing.length} active staff have no contract recorded: {missing.map(name).join(', ')}. Open each one and add their current contract (start from Date joined).</div>}
    </Card>

    {selected && personById[selected] && <StaffPanel key={selected} person={personById[selected]} employee={profiles[selected]} contracts={byStaff[selected] || []} allContracts={contracts} filings={filings} onChanged={load} onClose={() => setSelected(null)} />}

    <Card>
      <div className="flex items-center gap-2"><Briefcase size={18} className="text-electric" /><h2 className="text-xl font-black text-white">Staff contracts</h2></div>
      {people.length === 0 ? <div className="mt-4"><Empty icon={Briefcase} title="No staff" text="Staff come from workshop profiles." /></div> : <div className="mt-4 grid gap-2">{people.map((p) => {
        const c = currentContract(byStaff[p.id], now)
        const left = c?.end_date && c.status === 'active' ? daysBetween(now, c.end_date) : null
        const risk = c && c.status === 'active' ? chainRisk(c, contracts) : null
        return <button key={p.id} onClick={() => setSelected(p.id)} className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-left text-sm transition hover:bg-white/[.05] ${selected === p.id ? 'border-electric/50' : 'border-white/10'}`}>
          <div className="flex flex-wrap items-center gap-2"><span className="font-bold text-white">{name(p)}</span>{p.is_active === false && <Badge>Inactive</Badge>}{c ? <><Badge tone={STATUS_TONE[c.status]}>{CONTRACT_TYPE_LABEL[c.contract_type]}</Badge><span className="text-slate-400">from {fmt(c.start_date)}{c.end_date ? ` to ${fmt(c.end_date)}` : ''}</span></> : <Badge tone="amber">No contract</Badge>}</div>
          <div className="flex flex-wrap items-center gap-2">{left !== null && left >= 0 && left <= 60 && <Badge tone={left <= 30 ? 'red' : 'amber'}>{left} day(s) left</Badge>}{c?.probation_end && !c.probation_confirmed_on && c.status === 'active' && <Badge tone="blue">Probation</Badge>}{risk && <Badge tone="red">Renewal risk</Badge>}</div>
        </button>
      })}</div>}
    </Card>
  </div>
}
