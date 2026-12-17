import { useEffect, useState } from 'react'
import { Building2, Check, Clock } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, Field, Input } from './ui'

export const EMPTY_COMPANY = { company_name: 'Zordaq Motorsports JB', ssm_no: '', address: '', phone: '', email: '', work_start: '09:00', work_end: '18:00', break_minutes: '60' }

/** Loads the single company row used on payslips. */
export async function loadCompany() {
  const { data, error } = await supabase.from('payroll_company').select('company_name, ssm_no, address, phone, email, work_start, work_end, break_minutes').eq('id', 1).maybeSingle()
  if (error) return { error: error.message }
  const company = { ...EMPTY_COMPANY, ...Object.fromEntries(Object.entries(data || {}).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, String(v)])) }
  company.work_start = company.work_start.slice(0, 5); company.work_end = company.work_end.slice(0, 5)
  return { company }
}

/**
 * Default signatory for HR letters (payroll_company.signatory_name/title, migration 20261218100000).
 * Loaded on its own so payslips keep working before that migration is applied. Empty when not set.
 */
export async function loadSignatory() {
  const { data, error } = await supabase.from('payroll_company').select('signatory_name, signatory_title').eq('id', 1).maybeSingle()
  if (error) return { name: '', title: '', error }
  return { name: data?.signatory_name || '', title: data?.signatory_title || '' }
}

function SignatoryCard() {
  const [form, setForm] = useState({ name: '', title: '' })
  const [state, setState] = useState({ loading: true, unavailable: false, error: '', notice: '', busy: false })
  useEffect(() => { loadSignatory().then((r) => { setForm({ name: r.name, title: r.title }); setState((s) => ({ ...s, loading: false, unavailable: Boolean(r.error) })) }) }, [])
  async function save(event) {
    event.preventDefault()
    setState((s) => ({ ...s, busy: true, error: '', notice: '' }))
    const { error } = await supabase.from('payroll_company').update({ signatory_name: form.name.trim() || null, signatory_title: form.title.trim() || null }).eq('id', 1)
    setState((s) => ({ ...s, busy: false, error: error ? error.message : '', notice: error ? '' : 'Saved. New letters use this signatory by default.' }))
  }
  return <Card>
    <h3 className="font-bold text-white">HR letter signatory</h3>
    <p className="mt-1 text-sm text-slate-500">Name and designation printed under the signature line of HR letters. Leave blank to write them by hand. Can be changed per letter.</p>
    {state.loading ? <div className="mt-4 text-sm text-slate-500">Loading…</div> : state.unavailable ? <div className="mt-4 rounded-2xl border border-ember/20 bg-ember/10 p-3 text-sm text-ember">Needs the database update (migration 20261218100000_payroll_hr_letters.sql).</div> : <form onSubmit={save} className="mt-4 grid gap-4 sm:grid-cols-2">
      <Field label="Name"><Input maxLength={120} value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} /></Field>
      <Field label="Designation"><Input maxLength={120} value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} /></Field>
      {state.error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100 sm:col-span-2">{state.error}</div>}
      {state.notice && <div className="rounded-2xl border border-lime/20 bg-lime/10 p-3 text-sm text-lime sm:col-span-2">{state.notice}</div>}
      <div className="sm:col-span-2"><Button disabled={state.busy}><Check size={16} /> {state.busy ? 'Saving…' : 'Save signatory'}</Button></div>
    </form>}
  </Card>
}

export default function CompanySettings({ onSaved }) {
  const [form, setForm] = useState(EMPTY_COMPANY)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => { loadCompany().then((r) => { if (r.error) setError(r.error); else setForm(r.company); setLoading(false) }) }, [])
  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))

  async function save(event) {
    event.preventDefault(); setError(''); setNotice('')
    if (!form.company_name.trim()) { setError('Company name is required.'); return }
    const breakMinutes = Number(form.break_minutes)
    if (!form.work_start || !form.work_end || form.work_end <= form.work_start) { setError('Work end must be after work start.'); return }
    if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes >= 240) { setError('Break must be 0 to 239 minutes.'); return }
    setBusy(true)
    const row = { id: 1, company_name: form.company_name.trim(), ssm_no: form.ssm_no.trim() || null, address: form.address.trim() || null, phone: form.phone.trim() || null, email: form.email.trim() || null, work_start: form.work_start, work_end: form.work_end, break_minutes: breakMinutes, updated_at: new Date().toISOString() }
    const { error: saveError } = await supabase.from('payroll_company').upsert(row, { onConflict: 'id' })
    setBusy(false)
    if (saveError) { setError(saveError.message); return }
    setNotice('Saved. Payslips show the company details; working hours apply the next time a draft run is recalculated.')
    onSaved?.({ ...form, ...Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v ?? ''])) })
  }

  return <div className="grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
    <Card>
      <div className="flex items-start gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-electric/15 text-electric"><Building2 size={19} /></div><div><Badge tone="blue">Payslip header</Badge><h2 className="mt-3 text-xl font-black text-white">Company details</h2><p className="mt-1 text-sm text-slate-500">Printed at the top of every payslip.</p></div></div>
      {loading ? <div className="mt-5 text-sm text-slate-500">Loading…</div> : <form onSubmit={save} className="mt-5 grid gap-4">
        <Field label="Company name"><Input required value={form.company_name} onChange={update('company_name')} /></Field>
        <Field label="SSM registration no." hint="As on the SSM certificate, e.g. 202301012345 (1234567-A)"><Input value={form.ssm_no} onChange={update('ssm_no')} /></Field>
        <Field label="Address"><textarea rows="3" value={form.address} onChange={update('address')} className="w-full resize-none rounded-2xl border border-white/10 bg-ink/60 p-3.5 text-sm text-white outline-none focus:border-electric/70" placeholder="No., street, postcode, city, Johor" /></Field>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Phone" hint="Optional"><Input value={form.phone} onChange={update('phone')} /></Field><Field label="Email" hint="Optional"><Input type="email" value={form.email} onChange={update('email')} /></Field></div>
        <div className="grid gap-4 rounded-2xl border border-white/10 p-4"><h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-[.2em] text-electric"><Clock size={14} /> Working hours (OT)</h3>
          <div className="grid gap-4 sm:grid-cols-3"><Field label="Work start"><Input type="time" required value={form.work_start} onChange={update('work_start')} /></Field><Field label="Work end"><Input type="time" required value={form.work_end} onChange={update('work_end')} /></Field><Field label="Break (minutes)" hint="No fixed time, deducted from the day"><Input type="number" min="0" max="239" step="1" required value={form.break_minutes} onChange={update('break_minutes')} /></Field></div>
          <p className="text-xs text-slate-500">For staff with OT: hours = clock out − MAX(clock in, work start) − break. Daily OT = hours above the staff's normal hours (7.5), in 15-minute blocks rounded down. Normal days 1.5x; rest days and public holidays follow JTK rules.</p></div>
        {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
        {notice && <div className="rounded-2xl border border-lime/20 bg-lime/10 p-3 text-sm text-lime">{notice}</div>}
        <Button disabled={busy}><Check size={16} /> {busy ? 'Saving…' : 'Save'}</Button>
      </form>}
    </Card>
    <div className="grid content-start gap-5"><Card><h3 className="font-bold text-white">Preview</h3><div className="mt-4 rounded-2xl bg-white p-4 text-[12px] leading-snug text-black"><div className="text-[16px] font-extrabold">{form.company_name || '—'}</div>{form.ssm_no && <div className="text-[#555]">SSM: {form.ssm_no}</div>}{form.address && <div className="whitespace-pre-line text-[#555]">{form.address}</div>}{(form.phone || form.email) && <div className="text-[#555]">{[form.phone, form.email].filter(Boolean).join(' · ')}</div>}<div className="mt-2 border-t-2 border-black pt-1 text-[#555]">Payslip · Month Year</div></div></Card>
    <SignatoryCard /></div>
  </div>
}
