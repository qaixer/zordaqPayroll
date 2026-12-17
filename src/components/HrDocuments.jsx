import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, ArchiveRestore, ExternalLink, FileText, Upload } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { DOC_CATEGORY_LABEL, storagePath, validateUpload } from '../lib/hr/discipline.js'
import { Badge, Button, Card, Empty, Field, Input, Select } from './ui'
import { explainHr, fmt, fmtTime, name, today } from './hrCommon'

export const BUCKET = 'payroll-hr-documents'
const SIGNED_URL_SECONDS = 60
const size = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/**
 * Document list + upload for one staff member, optionally tied to one disciplinary case.
 * Files live in the private bucket; they open through a signed URL that expires in 60 seconds.
 */
export function DocumentList({ staffId, caseId = null, defaultCategory = 'other', documents, onChanged }) {
  const [showArchived, setShowArchived] = useState(false)
  const [form, setForm] = useState({ category: defaultCategory, title: '', document_date: today(), notes: '' })
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileInput = useRef(null)
  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))

  const list = documents.filter((d) => d.staff_id === staffId && (caseId ? d.case_id === caseId : true) && (showArchived || !d.archived_at))
  const archivedCount = documents.filter((d) => d.staff_id === staffId && (caseId ? d.case_id === caseId : true) && d.archived_at).length

  async function upload(event) {
    event.preventDefault()
    const problem = validateUpload(file)
    if (problem) { setError(problem); return }
    if (!form.title.trim()) { setError('Give the document a title.'); return }
    setBusy(true); setError('')
    const path = storagePath(staffId, crypto.randomUUID(), file.name)
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })
    if (uploadError) { setBusy(false); setError(uploadError.message); return }
    const { error: rowError } = await supabase.from('payroll_hr_documents').insert({
      staff_id: staffId, case_id: caseId, category: form.category, title: form.title.trim(), document_date: form.document_date || null,
      notes: form.notes.trim() || null, storage_path: path, file_name: file.name.slice(0, 255), mime_type: file.type, size_bytes: file.size,
    })
    if (rowError) {
      // No record points to the file, so the "delete orphan" storage policy lets us clean it up.
      await supabase.storage.from(BUCKET).remove([path])
      setBusy(false); setError(explainHr(rowError)); return
    }
    setBusy(false); setFile(null); if (fileInput.current) fileInput.current.value = ''
    setForm({ category: defaultCategory, title: '', document_date: today(), notes: '' })
    onChanged()
  }

  async function open(doc) {
    // Open the tab first (popup blockers), then point it at the short-lived signed URL.
    const tab = window.open('', '_blank')
    const { data, error: urlError } = await supabase.storage.from(BUCKET).createSignedUrl(doc.storage_path, SIGNED_URL_SECONDS)
    if (urlError || !data?.signedUrl) { tab?.close(); setError(urlError?.message || 'Could not open the file.'); return }
    if (tab) { tab.opener = null; tab.location.href = data.signedUrl } else window.location.assign(data.signedUrl)
  }

  async function setArchived(doc, archived) {
    if (archived && !window.confirm(`Archive "${doc.title}"? It is hidden from the list but the file is kept. You can restore it later.`)) return
    setError('')
    const { error: archiveError } = await supabase.from('payroll_hr_documents').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', doc.id)
    if (archiveError) { setError(explainHr(archiveError)); return }
    onChanged()
  }

  return <div className="grid gap-3">
    <form onSubmit={upload} className="grid gap-3 rounded-2xl border border-white/10 bg-white/[.03] p-4 sm:grid-cols-2">
      <Field label="File (PDF, JPG, PNG, WEBP, max 10 MB)"><input ref={fileInput} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)} className="min-h-11 text-sm text-slate-300 file:mr-3 file:rounded-xl file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white" /></Field>
      <Field label="Category"><Select value={form.category} onChange={update('category')}>{Object.entries(DOC_CATEGORY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
      <Field label="Title"><Input value={form.title} onChange={update('title')} maxLength={200} placeholder={caseId ? 'e.g. Signed show cause letter' : 'e.g. IC copy'} /></Field>
      <Field label="Document date"><Input type="date" value={form.document_date} onChange={update('document_date')} /></Field>
      <div className="sm:col-span-2"><Field label="Notes (optional)"><Input value={form.notes} onChange={update('notes')} maxLength={1000} /></Field></div>
      {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100 sm:col-span-2">{error}</div>}
      <div className="sm:col-span-2"><Button disabled={busy}><Upload size={16} /> {busy ? 'Uploading…' : 'Upload'}</Button></div>
    </form>

    {list.length === 0 ? <div className="text-sm text-slate-400">No documents{showArchived ? '' : ' (not archived)'}.</div> : <div className="grid gap-2">{list.map((d) => <div key={d.id} className={`flex flex-wrap items-center gap-2 rounded-2xl border p-3 text-sm ${d.archived_at ? 'border-white/5 opacity-60' : 'border-white/10 bg-white/[.02]'}`}>
      <FileText size={16} className="text-slate-500" />
      <span className="font-bold text-white">{d.title}</span><Badge>{DOC_CATEGORY_LABEL[d.category]}</Badge>{d.case_id && !caseId && <Badge tone="amber">Case</Badge>}{d.archived_at && <Badge>Archived {fmt(d.archived_at)}</Badge>}
      <span className="text-xs text-slate-500">{fmt(d.document_date)} · {d.file_name} · {size(d.size_bytes)} · added {fmtTime(d.created_at)}</span>
      <span className="ml-auto flex gap-1">
        <button type="button" onClick={() => open(d)} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white" title="Open" aria-label="Open document"><ExternalLink size={15} /></button>
        {!d.case_id && (d.archived_at
          ? <button type="button" onClick={() => setArchived(d, false)} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white" title="Restore" aria-label="Restore document"><ArchiveRestore size={15} /></button>
          : <button type="button" onClick={() => setArchived(d, true)} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white" title="Archive" aria-label="Archive document"><Archive size={15} /></button>)}
      </span>
      {d.notes && <div className="w-full text-xs text-slate-400">{d.notes}</div>}
    </div>)}</div>}
    {archivedCount > 0 && <button type="button" onClick={() => setShowArchived((v) => !v)} className="justify-self-start text-xs text-slate-500 underline">{showArchived ? 'Hide archived' : `Show ${archivedCount} archived`}</button>}
  </div>
}

/** Documents tab: pick a staff member, see and upload their documents. */
export default function HrDocuments({ staff }) {
  const [documents, setDocuments] = useState([])
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')

  async function load() {
    const { data, error: loadError } = await supabase.from('payroll_hr_documents').select('*').order('created_at', { ascending: false })
    if (loadError) { setError(loadError.message); return }
    setError(''); setDocuments(data || [])
  }
  useEffect(() => { load() }, [])

  const people = useMemo(() => staff.filter((p) => p.role === 'staff' && (p.is_active !== false || documents.some((d) => d.staff_id === p.id))), [staff, documents])
  const counts = useMemo(() => documents.reduce((acc, d) => { if (!d.archived_at) acc[d.staff_id] = (acc[d.staff_id] || 0) + 1; return acc }, {}), [documents])

  return <div className="grid gap-5">
    {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
    <Card>
      <div className="flex items-center gap-2"><FileText size={18} className="text-electric" /><h2 className="text-xl font-black text-white">Staff documents</h2></div>
      <p className="mt-1 text-sm text-slate-500">Private storage, admin only (PDPA 2010). Files open with a link that expires in 60 seconds. Documents are archived, not deleted; documents attached to a disciplinary case stay with the case.</p>
      {people.length === 0 ? <div className="mt-4"><Empty icon={FileText} title="No staff" text="Staff come from workshop profiles." /></div> : <div className="mt-4 flex flex-wrap gap-2">{people.map((p) => <button key={p.id} onClick={() => setSelected(p.id)} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold ${selected === p.id ? 'bg-electric text-ink' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}>{name(p)}{counts[p.id] ? <span className="text-xs opacity-70">{counts[p.id]}</span> : null}{p.is_active === false && <span className="text-[10px] uppercase opacity-70">inactive</span>}</button>)}</div>}
    </Card>
    {selected && <Card><h2 className="mb-4 text-lg font-black text-white">{name(staff.find((p) => p.id === selected))}</h2><DocumentList key={selected} staffId={selected} documents={documents} onChanged={load} /></Card>}
  </div>
}
