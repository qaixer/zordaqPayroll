import { useEffect, useState } from 'react'
import { Building2, Check } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, Field, Input } from './ui'

export const EMPTY_COMPANY = { company_name: 'Zordaq Motorsports JB', ssm_no: '', address: '', phone: '', email: '' }

/** Loads the single company row used on payslips. */
export async function loadCompany() {
  const { data, error } = await supabase.from('payroll_company').select('company_name, ssm_no, address, phone, email').eq('id', 1).maybeSingle()
  if (error) return { error: error.message }
  return { company: { ...EMPTY_COMPANY, ...Object.fromEntries(Object.entries(data || {}).map(([k, v]) => [k, v ?? ''])) } }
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
    setBusy(true)
    const row = { id: 1, company_name: form.company_name.trim(), ssm_no: form.ssm_no.trim() || null, address: form.address.trim() || null, phone: form.phone.trim() || null, email: form.email.trim() || null, updated_at: new Date().toISOString() }
    const { error: saveError } = await supabase.from('payroll_company').upsert(row, { onConflict: 'id' })
    setBusy(false)
    if (saveError) { setError(saveError.message); return }
    setNotice('Company details saved. New and reprinted payslips will show them.')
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
        {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
        {notice && <div className="rounded-2xl border border-lime/20 bg-lime/10 p-3 text-sm text-lime">{notice}</div>}
        <Button disabled={busy}><Check size={16} /> {busy ? 'Saving…' : 'Save company details'}</Button>
      </form>}
    </Card>
    <Card><h3 className="font-bold text-white">Preview</h3><div className="mt-4 rounded-2xl bg-white p-4 text-[12px] leading-snug text-black"><div className="text-[16px] font-extrabold">{form.company_name || '—'}</div>{form.ssm_no && <div className="text-[#555]">SSM: {form.ssm_no}</div>}{form.address && <div className="whitespace-pre-line text-[#555]">{form.address}</div>}{(form.phone || form.email) && <div className="text-[#555]">{[form.phone, form.email].filter(Boolean).join(' · ')}</div>}<div className="mt-2 border-t-2 border-black pt-1 text-[#555]">Payslip · Month Year</div></div></Card>
  </div>
}
