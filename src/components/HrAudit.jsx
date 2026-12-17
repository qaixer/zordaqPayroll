import { useEffect, useMemo, useState } from 'react'
import { History } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, Empty, Field, Select } from './ui'
import { fmtTime, name } from './hrCommon'

const PAGE = 200
const TABLE_LABEL = {
  payroll_hr_contracts: 'Contract',
  payroll_hr_filings: 'LHDN filing',
  payroll_hr_cases: 'Disciplinary case',
  payroll_hr_case_events: 'Case step',
  payroll_hr_documents: 'Document',
  payroll_hr_letters: 'Letter',
  payroll_hr_job_templates: 'Job template',
}
const ACTION_TONE = { INSERT: 'green', UPDATE: 'blue', DELETE: 'red' }
const NOISE = new Set(['updated_at', 'updated_by', 'created_at', 'created_by', 'id', 'staff_id'])

const show = (value) => (value === null || value === undefined || value === '' ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value))

/** What changed in one audit row, as "field: old → new" lines (inserts and deletes list the main fields). */
export function auditChanges(row) {
  const before = row.old_data || {}
  const after = row.new_data || {}
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !NOISE.has(k))
  if (row.action === 'UPDATE') return keys.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])).map((k) => `${k}: ${show(before[k])} → ${show(after[k])}`)
  const data = row.action === 'INSERT' ? after : before
  return keys.filter((k) => data[k] !== null && data[k] !== undefined && data[k] !== '').map((k) => `${k}: ${show(data[k])}`)
}

/** HR audit log: every insert / update / delete on the payroll_hr_* tables (written by triggers only). */
export default function HrAudit({ staff }) {
  const [rows, setRows] = useState([])
  const [staffId, setStaffId] = useState('')
  const [table, setTable] = useState('')
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)

  async function load(append = false) {
    let query = supabase.from('payroll_hr_audit').select('*').order('changed_at', { ascending: false }).order('id', { ascending: false }).limit(PAGE)
    if (staffId) query = query.eq('staff_id', staffId)
    if (table) query = query.eq('table_name', table)
    if (append && rows.length) query = query.lt('id', rows[rows.length - 1].id)
    const { data, error: loadError } = await query
    setLoaded(true)
    if (loadError) { setError(loadError.message); return }
    setError(''); setMore((data || []).length === PAGE); setRows((prev) => (append ? [...prev, ...(data || [])] : data || []))
  }
  useEffect(() => { load() }, [staffId, table])

  const personById = useMemo(() => Object.fromEntries(staff.map((p) => [p.id, p])), [staff])

  return <Card>
    <div className="flex items-center gap-2"><History size={18} className="text-electric" /><h2 className="text-xl font-black text-white">HR audit log</h2></div>
    <p className="mt-1 text-sm text-slate-500">Written by the database on every change to contracts, filings, cases, case steps and documents. Nobody can edit or delete it from the app. Opening a document is not logged.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <Field label="Staff"><Select value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">All staff</option>{staff.filter((p) => p.role === 'staff').map((p) => <option key={p.id} value={p.id}>{name(p)}</option>)}</Select></Field>
      <Field label="Record"><Select value={table} onChange={(e) => setTable(e.target.value)}><option value="">All</option>{Object.entries(TABLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
    </div>
    {error && <div className="mt-4 rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
    {loaded && rows.length === 0 ? <div className="mt-4"><Empty icon={History} title="No changes" text="Nothing recorded for this filter." /></div> : <div className="mt-4 grid gap-2">{rows.map((r) => {
      const changes = auditChanges(r)
      return <details key={r.id} className="rounded-2xl border border-white/10 bg-white/[.02] p-3 text-sm">
        <summary className="flex cursor-pointer flex-wrap items-center gap-2"><span className="text-slate-400">{fmtTime(r.changed_at)}</span><Badge tone={ACTION_TONE[r.action]}>{r.action}</Badge><span className="font-bold text-white">{TABLE_LABEL[r.table_name] || r.table_name}</span>{r.staff_id && <span className="text-slate-300">{name(personById[r.staff_id])}</span>}<span className="text-xs text-slate-500">by {r.changed_by ? name(personById[r.changed_by]) : 'system / Supabase'}</span></summary>
        {changes.length ? <ul className="mt-2 grid gap-0.5 break-all text-xs text-slate-400">{changes.map((c) => <li key={c}>{c}</li>)}</ul> : <div className="mt-2 text-xs text-slate-500">No field changes.</div>}
      </details>
    })}</div>}
    {more && <Button variant="secondary" className="mt-4" onClick={() => load(true)}>Load older</Button>}
  </Card>
}
