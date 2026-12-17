import { useMemo, useState } from 'react'
import { AlertTriangle, Pencil, Search, Users, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, Checkbox, Empty, Field, Input, Select } from './ui'

export const MINIMUM_WAGE = 1700
export const OT_ELIGIBILITY_LIMIT = 4000
export const MAX_WEEKLY_HOURS = 45

const TEXT_FIELDS = ['employee_no', 'ic_no', 'epf_no', 'socso_no', 'tax_no', 'bank_name', 'bank_account_no', 'bank_account_name', 'notes']
const DATE_FIELDS = ['date_joined', 'date_left']
const MONEY_FIELDS = ['basic_salary', 'fixed_allowance']
const NUMBER_FIELDS = ['working_hours_per_day', 'working_days_per_week', 'children_count']
const BOOL_FIELDS = ['layak_ot', 'is_manual_worker', 'epf_eligible', 'socso_eligible', 'eis_eligible', 'spouse_has_income']
const ENUM_FIELDS = ['employment_type', 'marital_status']

export const EMPTY_PROFILE = {
  employee_no: '', ic_no: '', date_joined: '', date_left: '', employment_type: 'full_time', is_manual_worker: false, layak_ot: false,
  basic_salary: '', fixed_allowance: '0', working_hours_per_day: '7.5', working_days_per_week: '6',
  epf_no: '', socso_no: '', tax_no: '', epf_eligible: true, socso_eligible: true, eis_eligible: true,
  marital_status: 'bujang', spouse_has_income: true, children_count: '0',
  bank_name: '', bank_account_no: '', bank_account_name: '', notes: '',
}

const rm = (value) => `RM ${Number(value || 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const mask = (value) => (value ? `••••${String(value).slice(-4)}` : '—')

/** Warnings shown on the form and in the list, mirroring the payroll engine pre-checks. */
export function profileWarnings(profile) {
  const warnings = []
  const basic = Number(profile.basic_salary || 0)
  if (profile.employment_type === 'full_time' && basic > 0 && basic < MINIMUM_WAGE) warnings.push(`Basic salary is below the RM${MINIMUM_WAGE.toLocaleString()} minimum wage for full-time staff.`)
  // Same test as the engine: wages = basic + fixed allowance (First Schedule para 1A / 3).
  const wages = basic + Number(profile.fixed_allowance || 0)
  if (profile.layak_ot && wages > OT_ELIGIBILITY_LIMIT && !profile.is_manual_worker) warnings.push(`Wages (basic + fixed allowance) above RM${OT_ELIGIBILITY_LIMIT.toLocaleString()} and not a manual worker: not entitled to statutory OT.`)
  if (profile.date_left && profile.date_joined && profile.date_left < profile.date_joined) warnings.push('Date left is before date joined.')
  return warnings
}

function toFormValues(saved) {
  if (!saved) return { ...EMPTY_PROFILE }
  const values = { ...EMPTY_PROFILE }
  for (const key of Object.keys(EMPTY_PROFILE)) {
    const value = saved[key]
    if (value === null || value === undefined) continue
    values[key] = BOOL_FIELDS.includes(key) ? Boolean(value) : String(value)
  }
  return values
}

/** Converts form values to a database row; returns { row } or { error }. */
export function toRow(staffId, form) {
  const row = { staff_id: staffId }
  for (const key of TEXT_FIELDS) row[key] = form[key]?.trim() || null
  for (const key of DATE_FIELDS) row[key] = form[key] || null
  for (const key of BOOL_FIELDS) row[key] = Boolean(form[key])
  for (const key of ENUM_FIELDS) row[key] = form[key]
  for (const key of [...MONEY_FIELDS, ...NUMBER_FIELDS]) {
    const raw = String(form[key] ?? '').trim()
    if (raw === '') {
      if (key === 'basic_salary') return { error: 'Basic salary is required.' }
      row[key] = key === 'fixed_allowance' || key === 'children_count' ? 0 : null
      continue
    }
    const number = Number(raw)
    if (!Number.isFinite(number) || number < 0) return { error: `${key.replaceAll('_', ' ')} must be a positive number.` }
    row[key] = MONEY_FIELDS.includes(key) ? Math.round((number + Number.EPSILON) * 100) / 100 : number
  }
  if (!Number.isInteger(row.children_count)) return { error: 'Children count must be a whole number.' }
  if (row.working_hours_per_day === null || row.working_hours_per_day <= 0 || row.working_hours_per_day > 24) return { error: 'Working hours per day must be between 1 and 24.' }
  if (row.working_days_per_week === null || row.working_days_per_week <= 0 || row.working_days_per_week > 7) return { error: 'Working days per week must be between 1 and 7.' }
  if (row.working_hours_per_day * row.working_days_per_week > MAX_WEEKLY_HOURS) return { error: `Hours per day x days per week cannot exceed ${MAX_WEEKLY_HOURS} hours a week.` }
  if (row.date_left && row.date_joined && row.date_left < row.date_joined) return { error: 'Date left cannot be before date joined.' }
  if (row.marital_status === 'bujang') row.spouse_has_income = true
  return { row }
}

function ProfileEditor({ person, saved, onClose, onSaved }) {
  const [form, setForm] = useState(() => toFormValues(saved))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }))
  const warnings = profileWarnings(form)

  async function submit(event) {
    event.preventDefault(); setError('')
    const { row, error: validationError } = toRow(person.id, form)
    if (validationError) { setError(validationError); return }
    setBusy(true)
    const { data, error: saveError } = await supabase.from('payroll_employees').upsert(row, { onConflict: 'staff_id' }).select().single()
    setBusy(false)
    if (saveError) { setError(saveError.message); return }
    onSaved(data)
  }

  const section = (title, children) => <div className="grid gap-4 rounded-2xl border border-white/10 p-4"><h3 className="text-xs font-black uppercase tracking-[.2em] text-electric">{title}</h3>{children}</div>

  return <div className="fixed inset-0 z-50 grid place-items-start overflow-y-auto bg-black/70 p-4">
    <Card className="mx-auto my-6 w-full max-w-3xl">
      <div className="flex items-start justify-between gap-3"><div><Badge tone="green">Salary profile</Badge><h2 className="mt-3 text-xl font-black text-white">{person.nickname || person.full_name}</h2><p className="mt-1 text-sm text-slate-500">{person.full_name} · {person.email}</p></div><button onClick={onClose} className="rounded-xl p-2 text-slate-500 hover:bg-white/5" aria-label="Close"><X size={18} /></button></div>
      <form onSubmit={submit} className="mt-5 grid gap-4">
        {section('Employment', <>
          <div className="grid gap-4 sm:grid-cols-2"><Field label="Employee no."><Input value={form.employee_no} onChange={update('employee_no')} placeholder="ZJB-001" /></Field><Field label="IC / passport no."><Input value={form.ic_no} onChange={update('ic_no')} placeholder="900101-01-1234" /></Field></div>
          <div className="grid gap-4 sm:grid-cols-2"><Field label="Date joined"><Input type="date" value={form.date_joined} onChange={update('date_joined')} /></Field><Field label="Date left" hint="Leave blank while still employed"><Input type="date" value={form.date_left} onChange={update('date_left')} /></Field></div>
          <div className="grid gap-4 sm:grid-cols-3"><Field label="Employment type"><Select value={form.employment_type} onChange={update('employment_type')}><option value="full_time">Full time</option><option value="part_time">Part time</option></Select></Field><Field label="Hours per day"><Input type="number" min="1" max="24" step="0.5" value={form.working_hours_per_day} onChange={update('working_hours_per_day')} /></Field><Field label="Days per week"><Input type="number" min="1" max="7" step="0.5" value={form.working_days_per_week} onChange={update('working_days_per_week')} /></Field></div>
          <div className="grid gap-3 sm:grid-cols-2"><Checkbox label="Eligible for OT" hint="Off: no OT, rest day or public holiday pay from attendance." checked={form.layak_ot} onChange={update('layak_ot')} /><Checkbox label="Manual worker" hint="Manual workers are entitled to statutory OT regardless of salary." checked={form.is_manual_worker} onChange={update('is_manual_worker')} /></div>
        </>)}
        {section('Pay', <div className="grid gap-4 sm:grid-cols-2"><Field label="Basic salary (RM / month)"><Input required type="number" min="0" step="0.01" value={form.basic_salary} onChange={update('basic_salary')} placeholder="2600.00" /></Field><Field label="Fixed allowance (RM / month)" hint="Fixed cash allowance for work. Counts as wages: in ORP/OT rates, the RM4,000 OT limit and pro-rata. Not for housing or travel allowance."><Input type="number" min="0" step="0.01" value={form.fixed_allowance} onChange={update('fixed_allowance')} /></Field></div>)}
        {section('Statutory', <>
          <div className="grid gap-4 sm:grid-cols-3"><Field label="EPF (KWSP) no."><Input value={form.epf_no} onChange={update('epf_no')} /></Field><Field label="SOCSO (PERKESO) no."><Input value={form.socso_no} onChange={update('socso_no')} /></Field><Field label="Income tax no."><Input value={form.tax_no} onChange={update('tax_no')} /></Field></div>
          <div className="grid gap-3 sm:grid-cols-3"><Checkbox label="EPF (KWSP)" checked={form.epf_eligible} onChange={update('epf_eligible')} /><Checkbox label="SOCSO (PERKESO)" checked={form.socso_eligible} onChange={update('socso_eligible')} /><Checkbox label="EIS (SIP)" checked={form.eis_eligible} onChange={update('eis_eligible')} /></div>
        </>)}
        {section('PCB / tax relief', <div className="grid gap-4 sm:grid-cols-3"><Field label="Marital status"><Select value={form.marital_status} onChange={update('marital_status')}><option value="bujang">Single</option><option value="berkahwin">Married</option></Select></Field>{form.marital_status === 'berkahwin' ? <Field label="Spouse has income?"><Select value={form.spouse_has_income ? 'yes' : 'no'} onChange={(e) => setForm((prev) => ({ ...prev, spouse_has_income: e.target.value === 'yes' }))}><option value="yes">Yes</option><option value="no">No (spouse relief applies)</option></Select></Field> : <div />}<Field label="Children eligible for relief"><Input type="number" min="0" step="1" value={form.children_count} onChange={update('children_count')} /></Field></div>)}
        {section('Bank', <div className="grid gap-4 sm:grid-cols-3"><Field label="Bank"><Input value={form.bank_name} onChange={update('bank_name')} placeholder="Maybank" /></Field><Field label="Account no."><Input value={form.bank_account_no} onChange={update('bank_account_no')} /></Field><Field label="Account name"><Input value={form.bank_account_name} onChange={update('bank_account_name')} /></Field></div>)}
        <Field label="Notes" hint="Optional, admin only"><textarea rows="2" value={form.notes} onChange={update('notes')} className="w-full resize-none rounded-2xl border border-white/10 bg-ink/60 p-3.5 text-sm text-white outline-none focus:border-electric/70" /></Field>
        {warnings.map((warning) => <div key={warning} className="flex gap-2 rounded-2xl border border-ember/20 bg-ember/10 p-3 text-sm text-ember"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{warning}</div>)}
        {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
        <div className="flex gap-2"><Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button><Button type="submit" className="flex-1" disabled={busy}>{busy ? 'Saving…' : 'Save salary profile'}</Button></div>
      </form>
    </Card>
  </div>
}

export default function SalaryProfiles({ staff, profiles, onProfileSaved }) {
  const [editing, setEditing] = useState(null)
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState('')
  const rows = useMemo(() => staff
    .filter((person) => person.role === 'staff')
    .filter((person) => `${person.nickname} ${person.full_name} ${person.email}`.toLowerCase().includes(search.trim().toLowerCase())), [staff, search])
  const withProfile = staff.filter((person) => person.role === 'staff' && profiles[person.id]).length
  const totalStaff = staff.filter((person) => person.role === 'staff').length

  return <div className="grid gap-5">
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-black text-white">Salary profiles</h2><p className="mt-1 text-sm text-slate-500">Basic pay, allowances and statutory details used by the monthly payroll run.</p></div><Badge tone={withProfile === totalStaff && totalStaff ? 'green' : 'amber'}>{withProfile} / {totalStaff} set up</Badge></div>
      <div className="relative mt-5"><Search className="absolute left-3.5 top-3.5 text-slate-500" size={18} /><Input value={search} onChange={(e) => setSearch(e.target.value)} className="pl-11" placeholder="Search staff" /></div>
      {notice && <div className="mt-4 rounded-2xl border border-lime/20 bg-lime/10 p-3 text-sm text-lime">{notice}</div>}
      <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b border-white/10 text-xs uppercase tracking-wide text-slate-500"><tr><th className="pb-3">Staff</th><th className="pb-3">Basic</th><th className="pb-3">Allowance</th><th className="pb-3">OT</th><th className="pb-3">EPF / SOCSO / EIS</th><th className="pb-3">Bank</th><th className="pb-3">Status</th><th className="pb-3 text-right">Action</th></tr></thead>
        <tbody className="divide-y divide-white/5">{rows.map((person) => {
          const saved = profiles[person.id]
          const warnings = saved ? profileWarnings(saved) : []
          return <tr key={person.id}>
            <td className="py-3"><div className="font-bold text-white">{person.nickname || person.full_name}</div><div className="text-xs text-slate-500">{saved?.employee_no || person.full_name}</div></td>
            <td className="py-3 font-semibold text-white">{saved ? rm(saved.basic_salary) : '—'}</td>
            <td className="py-3 text-slate-300">{saved ? rm(saved.fixed_allowance) : '—'}</td>
            <td className="py-3">{saved ? <Badge tone={saved.layak_ot ? 'green' : 'neutral'}>{saved.layak_ot ? 'Yes' : 'No'}</Badge> : '—'}</td>
            <td className="py-3 text-xs text-slate-400">{saved ? [saved.epf_eligible && 'EPF', saved.socso_eligible && 'SOCSO', saved.eis_eligible && 'EIS'].filter(Boolean).join(' · ') || 'None' : '—'}</td>
            <td className="py-3 text-xs text-slate-400">{saved ? `${saved.bank_name || '—'} ${mask(saved.bank_account_no)}` : '—'}</td>
            <td className="py-3">{!saved ? <Badge tone="amber">Not set up</Badge> : person.is_active === false || saved.date_left ? <Badge tone="red">Left / inactive</Badge> : warnings.length ? <Badge tone="amber">Check</Badge> : <Badge tone="green">Ready</Badge>}</td>
            <td className="py-3 text-right"><Button variant="secondary" className="min-h-9" onClick={() => { setNotice(''); setEditing(person) }}><Pencil size={14} /> {saved ? 'Edit' : 'Set up'}</Button></td>
          </tr>
        })}</tbody></table>
        {!rows.length && <Empty icon={Users} title="No staff found" text="Staff come from the workshop profiles." />}
      </div>
    </Card>
    {editing && <ProfileEditor person={editing} saved={profiles[editing.id]} onClose={() => setEditing(null)} onSaved={(row) => { onProfileSaved(row); setNotice(`Salary profile saved for ${editing.nickname || editing.full_name}.`); setEditing(null) }} />}
  </div>
}
