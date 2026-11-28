import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Check, Plus, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, Empty, Field, Input } from './ui'

// Suggested Johor 2026 holidays gathered from public listings (not an official gazette).
// Added as UNVERIFIED so admin must confirm each date. Lunar-based holidays not listed here
// (e.g. 1 Ramadan, Awal Muharram, Maulidur Rasul, Deepavali) must be added manually.
export const SUGGESTED_JOHOR_2026 = [
  ['2026-02-01', 'Thaipusam'],
  ['2026-02-17', 'Tahun Baru Cina'],
  ['2026-02-18', 'Tahun Baru Cina (Hari Kedua)'],
  ['2026-03-21', 'Hari Raya Aidilfitri'],
  ['2026-03-22', 'Hari Raya Aidilfitri (Hari Kedua)'],
  ['2026-03-23', 'Hari Keputeraan Sultan Johor'],
  ['2026-03-24', 'Cuti Ganti Hari Raya Aidilfitri'],
  ['2026-05-01', 'Hari Pekerja'],
  ['2026-05-27', 'Hari Raya Haji'],
  ['2026-05-31', 'Hari Wesak'],
  ['2026-06-01', 'Hari Keputeraan Yang di-Pertuan Agong'],
  ['2026-08-31', 'Hari Kebangsaan'],
  ['2026-09-16', 'Hari Malaysia'],
  ['2026-12-25', 'Hari Krismas'],
]

const formatDate = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export default function PublicHolidays() {
  const [holidays, setHolidays] = useState([])
  const [form, setForm] = useState({ holiday_date: '', name: '' })
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    const { data, error: loadError } = await supabase.from('payroll_public_holidays').select('*').order('holiday_date')
    if (loadError) setError(loadError.message); else setHolidays(data || [])
  }
  useEffect(() => { load() }, [])

  const shown = useMemo(() => holidays.filter((h) => h.holiday_date.startsWith(year)), [holidays, year])
  const years = useMemo(() => [...new Set([String(new Date().getFullYear()), String(new Date().getFullYear() + 1), ...holidays.map((h) => h.holiday_date.slice(0, 4))])].sort(), [holidays])

  async function add(event) {
    event.preventDefault(); setError(''); setNotice('')
    if (!form.holiday_date || !form.name.trim()) { setError('Date and name are required.'); return }
    setBusy(true)
    const { error: addError } = await supabase.from('payroll_public_holidays').insert({ holiday_date: form.holiday_date, name: form.name.trim(), verified: true })
    setBusy(false)
    if (addError) { setError(addError.message.includes('duplicate') ? 'That date is already in the list.' : addError.message); return }
    setForm({ holiday_date: '', name: '' }); setYear(form.holiday_date.slice(0, 4)); load()
  }

  async function addSuggested() {
    setError(''); setNotice('')
    const existing = new Set(holidays.map((h) => h.holiday_date))
    const rows = SUGGESTED_JOHOR_2026.filter(([date]) => !existing.has(date)).map(([holiday_date, name]) => ({ holiday_date, name, verified: false }))
    if (!rows.length) { setNotice('All suggested 2026 dates are already in the list.'); return }
    setBusy(true)
    const { error: addError } = await supabase.from('payroll_public_holidays').insert(rows)
    setBusy(false)
    if (addError) { setError(addError.message); return }
    setYear('2026'); setNotice(`${rows.length} suggested dates added as UNVERIFIED. Check each against the official Johor list, then mark verified.`); load()
  }

  async function toggleVerified(holiday) {
    const { error: updateError } = await supabase.from('payroll_public_holidays').update({ verified: !holiday.verified }).eq('id', holiday.id)
    if (updateError) setError(updateError.message); else load()
  }

  async function remove(holiday) {
    if (!window.confirm(`Remove ${holiday.name} (${formatDate(holiday.holiday_date)})?`)) return
    const { error: deleteError } = await supabase.from('payroll_public_holidays').delete().eq('id', holiday.id)
    if (deleteError) setError(deleteError.message); else load()
  }

  const unverified = shown.filter((h) => !h.verified).length
  return <div className="grid gap-5 lg:grid-cols-[.8fr_1.2fr]">
    <div className="grid content-start gap-5">
      <Card><h2 className="text-xl font-black text-white">Add public holiday</h2><p className="mt-1 text-sm text-slate-500">Work on these dates is paid 2 days' wages (s.60D). Sundays are the weekly rest day.</p>
        <form onSubmit={add} className="mt-5 grid gap-4"><Field label="Date"><Input type="date" value={form.holiday_date} onChange={(e) => setForm({ ...form, holiday_date: e.target.value })} required /></Field><Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Hari Keputeraan Sultan Johor" required /></Field><Button disabled={busy}><Plus size={16} /> Add holiday</Button></form>
      </Card>
      <Card><h3 className="font-bold text-white">Suggested Johor 2026 dates</h3><p className="mt-1 text-sm text-slate-400">Adds {SUGGESTED_JOHOR_2026.length} common dates as <b className="text-ember">unverified</b>. Lunar holidays (1 Ramadan, Awal Muharram, Maulidur Rasul, Deepavali) are not included: add them manually from the official Johor gazette.</p><Button variant="secondary" className="mt-4" disabled={busy} onClick={addSuggested}><CalendarDays size={16} /> Add suggested dates</Button></Card>
    </div>
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-black text-white">Public holidays</h2><p className="mt-1 text-sm text-slate-500">{shown.length} dates in {year}{unverified ? ` · ${unverified} unverified` : ''}</p></div><div className="flex gap-1 rounded-xl border border-white/10 bg-white/[.03] p-1">{years.map((y) => <button key={y} onClick={() => setYear(y)} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${year === y ? 'bg-electric text-ink' : 'text-slate-400 hover:text-white'}`}>{y}</button>)}</div></div>
      {error && <div className="mt-4 rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
      {notice && <div className="mt-4 rounded-2xl border border-ember/20 bg-ember/10 p-3 text-sm text-ember">{notice}</div>}
      <div className="mt-5 grid gap-2">{shown.map((h) => <div key={h.id} className="flex items-center gap-3 rounded-2xl bg-white/[.03] p-3"><div className="min-w-0 flex-1"><div className="font-semibold text-white">{h.name}</div><div className="text-xs text-slate-500">{formatDate(h.holiday_date)}</div></div><Badge tone={h.verified ? 'green' : 'amber'}>{h.verified ? 'Verified' : 'Unverified'}</Badge><button onClick={() => toggleVerified(h)} title={h.verified ? 'Mark unverified' : 'Mark verified'} className="rounded-xl p-2 text-slate-400 hover:bg-white/5 hover:text-lime"><Check size={16} /></button><button onClick={() => remove(h)} title="Remove" className="rounded-xl p-2 text-slate-500 hover:bg-white/5 hover:text-red-200"><Trash2 size={16} /></button></div>)}
        {!shown.length && <Empty title="No public holidays" text={`Add the ${year} public holidays the workshop observes.`} />}</div>
    </Card>
  </div>
}
