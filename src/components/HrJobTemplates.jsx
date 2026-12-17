import { useEffect, useState } from 'react'
import { ClipboardList, Pencil, Plus, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { dutyLines } from '../lib/hr/contractLetters.js'
import { Badge, Button, Card, Empty, Field, Input } from './ui'

const MIGRATION = '20261218140000_payroll_hr_job_templates.sql'
const blank = { title_ms: '', title_en: '', duties_ms: '', duties_en: '', active: true, sort_order: 0 }
const textArea = 'w-full rounded-2xl border border-white/10 bg-ink/60 px-3.5 py-2.5 text-sm text-white outline-none focus:border-electric/70'

function explain(error) {
  const text = error?.message || String(error)
  if (/payroll_hr_job_templates|schema cache|does not exist/i.test(text)) return `Job templates need the database update (migration ${MIGRATION}).`
  if (error?.code === '23505') return 'A template with this BM job title already exists.'
  if (error?.code === '23514') return 'Title is 1–120 characters; each duty list is up to 3000 characters.'
  return text
}

/** Job templates for the offer letter: job title + scope of duties (BM / EN), one duty per line. */
export default function HrJobTemplates() {
  const [rows, setRows] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // null | 'new' | row id
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)

  async function load() {
    const { data, error: loadError } = await supabase.from('payroll_hr_job_templates').select('*').order('sort_order').order('title_ms')
    setLoaded(true)
    if (loadError) { setError(explain(loadError)); return }
    setError(''); setRows(data || [])
  }
  useEffect(() => { load() }, [])

  function open(row) {
    setError('')
    setEditing(row ? row.id : 'new')
    setForm(row ? { title_ms: row.title_ms, title_en: row.title_en || '', duties_ms: row.duties_ms, duties_en: row.duties_en, active: row.active, sort_order: row.sort_order } : { ...blank, sort_order: (rows.at(-1)?.sort_order || 0) + 10 })
  }

  async function save(event) {
    event.preventDefault()
    if (!form.title_ms.trim()) { setError('BM job title is required.'); return }
    const row = { title_ms: form.title_ms.trim(), title_en: form.title_en.trim() || null, duties_ms: form.duties_ms.trim(), duties_en: form.duties_en.trim(), active: form.active, sort_order: Number(form.sort_order) || 0 }
    setBusy(true)
    const { error: saveError } = editing === 'new'
      ? await supabase.from('payroll_hr_job_templates').insert(row)
      : await supabase.from('payroll_hr_job_templates').update(row).eq('id', editing)
    setBusy(false)
    if (saveError) { setError(explain(saveError)); return }
    setEditing(null); load()
  }

  async function remove(row) {
    if (!window.confirm(`Delete the template "${row.title_ms}"? Letters already saved keep their own text. The delete is kept in the HR audit log.`)) return
    const { error: deleteError } = await supabase.from('payroll_hr_job_templates').delete().eq('id', row.id)
    if (deleteError) { setError(explain(deleteError)); return }
    if (editing === row.id) setEditing(null)
    load()
  }

  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))
  return <div className="grid gap-5">
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><ClipboardList size={18} className="text-electric" /><h2 className="text-xl font-black text-white">Job templates</h2></div>
        <Button variant="secondary" onClick={() => open(null)}><Plus size={16} /> New template</Button>
      </div>
      <p className="mt-2 text-sm text-slate-400">Pick one in the offer letter form to fill the job title and the scope of duties (Appendix A). One duty per line; a line ending with ":" is a group heading (not numbered), e.g. "Kawalan inventori:". A line for "other reasonable duties as directed" is added to every letter, so it does not need to be here. Changing a template never changes a letter already saved.</p>

      {error && <div className="mt-4 rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}

      {editing && <form onSubmit={save} className="mt-5 grid gap-4 rounded-2xl border border-white/10 bg-white/[.03] p-4">
        <div className="flex items-center justify-between"><b className="text-white">{editing === 'new' ? 'New template' : 'Edit template'}</b><button type="button" onClick={() => setEditing(null)} className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10" aria-label="Close"><X size={16} /></button></div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Job title (BM)"><Input value={form.title_ms} onChange={update('title_ms')} maxLength={120} placeholder="Mekanik" /></Field>
          <Field label="Job title (EN)" hint="Blank = BM title used in English letters."><Input value={form.title_en} onChange={update('title_en')} maxLength={120} placeholder="Mechanic" /></Field>
          <Field label="Order"><Input inputMode="numeric" value={form.sort_order} onChange={update('sort_order')} /></Field>
          <div className="sm:col-span-3 grid gap-4 lg:grid-cols-2">
            <Field label={`Duties (BM) · ${dutyLines(form.duties_ms).length} line(s)`}><textarea rows={10} value={form.duties_ms} onChange={update('duties_ms')} maxLength={3000} className={textArea} /></Field>
            <Field label={`Duties (EN) · ${dutyLines(form.duties_en).length} line(s)`} hint="Blank = no duties filled in for English letters."><textarea rows={10} value={form.duties_en} onChange={update('duties_en')} maxLength={3000} className={textArea} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={form.active} onChange={(e) => setForm((p) => ({ ...p, active: e.target.checked }))} /> Active (shown in the offer letter form)</label>
        </div>
        <div className="flex gap-2"><Button disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button><Button type="button" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button></div>
      </form>}

      {!loaded ? <div className="mt-4 text-sm text-slate-400">Loading…</div> : rows.length === 0 ? (!error && <div className="mt-4"><Empty icon={ClipboardList} title="No templates" text="Add one for each position." /></div>) : <div className="mt-4 grid gap-2">{rows.map((row) => <div key={row.id} className={`rounded-2xl border p-3 text-sm ${row.active ? 'border-white/10 bg-white/[.02]' : 'border-white/5 opacity-60'}`}>
        <div className="flex flex-wrap items-center gap-2"><b className="text-white">{row.title_ms}</b>{row.title_en && <span className="text-slate-400">/ {row.title_en}</span>}{!row.active && <Badge>Inactive</Badge>}<span className="text-xs text-slate-500">BM {dutyLines(row.duties_ms).length} · EN {dutyLines(row.duties_en).length} duties</span>
          <span className="ml-auto flex gap-1"><button type="button" onClick={() => open(row)} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Edit template" title="Edit"><Pencil size={15} /></button><button type="button" onClick={() => remove(row)} className="rounded-xl p-2 text-slate-400 hover:bg-red-400/20 hover:text-red-100" aria-label="Delete template" title="Delete"><Trash2 size={15} /></button></span></div>
        {dutyLines(row.duties_ms).length > 0 && <ol className="mt-2 list-decimal pl-5 text-xs text-slate-400">{dutyLines(row.duties_ms).map((d, i) => <li key={i}>{d}</li>)}</ol>}
      </div>)}</div>}
    </Card>
  </div>
}
