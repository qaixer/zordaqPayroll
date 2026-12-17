import { useEffect, useMemo, useState } from 'react'
import { Ban, FileSignature, Printer } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { LANGUAGE_LABEL, LETTER_TYPE_LABEL, defaultFields, letterChoices, letterFields, renderLetter, toLetterRow } from '../lib/hr/letters.js'
import { printLetter } from '../lib/hr/letterPrint.js'
import { loadCompany, loadSignatory } from './CompanySettings'
import { Badge, Button, Field, Input, Select } from './ui'
import { explainHr, fmt, fmtTime, today } from './hrCommon'

const MIGRATION = '20261218100000_payroll_hr_letters.sql'
const missingTable = (error) => /payroll_hr_letters|signatory_|schema cache|does not exist/i.test(error?.message || '')

/** Letters of one disciplinary case: generate from the record, save (reference assigned by the database), print, void. */
export function CaseLetters({ caseRow, person, profile, events, allCases }) {
  const [letters, setLetters] = useState([])
  const [loadError, setLoadError] = useState('')
  const [company, setCompany] = useState(null)
  const [form, setForm] = useState(null) // { key, lang, letterDate, fields, signatory }
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const choices = useMemo(() => letterChoices(caseRow, events), [caseRow, events])

  async function load() {
    const { data, error: lettersError } = await supabase.from('payroll_hr_letters').select('*').eq('case_id', caseRow.id).order('created_at')
    if (lettersError) { setLoadError(missingTable(lettersError) ? `Letters need the database update (migration ${MIGRATION}). Ask for it to be applied.` : lettersError.message); return }
    setLoadError(''); setLetters(data || [])
  }
  useEffect(() => { load(); loadCompany().then((r) => setCompany(r.company || null)) }, [caseRow.id])

  async function start(key) {
    const choice = choices.find((c) => c.key === key)
    if (!choice) { setForm(null); return }
    setError('')
    const signatory = await loadSignatory()
    setForm({ key, lang: 'ms', letterDate: today(), fields: defaultFields(choice, caseRow, 'ms'), signatory: { name: signatory.name, title: signatory.title } })
  }
  const choice = form && choices.find((c) => c.key === form.key)
  const rendered = useMemo(() => (form && choice && company ? renderLetter({ choice, lang: form.lang, letterDate: form.letterDate, caseRow, events, person, profile, company, signatory: form.signatory, fields: form.fields, otherCases: allCases }) : null), [form, choice, company, caseRow, events, person, profile, allCases])
  const setField = (key) => (event) => setForm((prev) => ({ ...prev, fields: { ...prev.fields, [key]: event.target.value } }))
  const setLang = (lang) => setForm((prev) => {
    // Switch the language defaults too (e.g. "5.00 petang" -> "5.00 pm") unless the admin changed them.
    const before = defaultFields(choice, caseRow, prev.lang)
    const after = defaultFields(choice, caseRow, lang)
    const fields = Object.fromEntries(Object.entries(prev.fields).map(([k, v]) => [k, v === before[k] ? after[k] : v]))
    return { ...prev, lang, fields }
  })

  async function save() {
    if (!rendered?.body) { setError(rendered?.problems.join(' ') || 'Not ready.'); return }
    if (!window.confirm('Save this letter? It gets the next reference number and is kept on the case (append-only). It then opens for printing.')) return
    setBusy(true); setError('')
    const { data, error: saveError } = await supabase.from('payroll_hr_letters').insert(toLetterRow({ choice, lang: form.lang, letterDate: form.letterDate, caseRow, rendered, fields: form.fields, signatory: form.signatory })).select().single()
    setBusy(false)
    if (saveError) { setError(missingTable(saveError) ? `Letters need the database update (migration ${MIGRATION}).` : explainHr(saveError)); return }
    setForm(null); await load()
    const r = printLetter(data, company)
    if (r.error) setError(r.error)
  }

  async function voidLetter(letter) {
    const reason = window.prompt(`Void letter ${letter.ref_no}? It stays on the record, marked void. Reason:`)
    if (!reason?.trim()) return
    const { error: voidError } = await supabase.from('payroll_hr_letters').update({ voided_at: new Date().toISOString(), void_reason: reason.trim().slice(0, 1000) }).eq('id', letter.id)
    if (voidError) { setError(explainHr(voidError)); return }
    load()
  }

  const fields = choice ? letterFields(choice, caseRow) : []
  return <div className="grid gap-3">
    {loadError ? <div className="rounded-2xl border border-ember/20 bg-ember/10 p-3 text-sm text-ember">{loadError}</div> : <>
      {letters.length === 0 ? <div className="text-sm text-slate-400">No letters yet.</div> : <ol className="grid gap-2">{letters.map((l) => <li key={l.id} className={`flex flex-wrap items-center gap-2 rounded-2xl border p-3 text-sm ${l.voided_at ? 'border-white/5 opacity-60' : 'border-white/10 bg-white/[.02]'}`}>
        <b className={l.voided_at ? 'text-slate-400 line-through' : 'text-white'}>{l.ref_no}</b><span className="text-slate-300">{LETTER_TYPE_LABEL[l.letter_type]} · {LANGUAGE_LABEL[l.language]} · {fmt(l.letter_date)}</span>{l.voided_at && <Badge>Void</Badge>}
        <span className="text-xs text-slate-500">saved {fmtTime(l.created_at)}{l.voided_at ? ` · voided: ${l.void_reason}` : ''}</span>
        <span className="ml-auto flex gap-1"><button type="button" onClick={() => { const r = printLetter(l, company || {}); if (r.error) setError(r.error) }} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white" title="Print again" aria-label="Print again"><Printer size={14} /></button>
          {!l.voided_at && <button type="button" onClick={() => voidLetter(l)} className="rounded-xl p-2 text-slate-500 hover:bg-white/10 hover:text-white" title="Void letter" aria-label="Void letter"><Ban size={14} /></button>}</span>
      </li>)}</ol>}
      <div className="flex flex-wrap items-end gap-2"><Field label="Generate a letter from this case"><Select value={form?.key || ''} onChange={(e) => start(e.target.value)}><option value="">Choose…</option>{choices.map((c) => <option key={c.key} value={c.key}>{c.blocked ? `✕ ${c.label}` : c.label}</option>)}</Select></Field></div>
    </>}

    {form && choice && <div className="grid gap-4 rounded-2xl border border-white/10 bg-white/[.03] p-4">
      {choice.blocked ? <div className="rounded-2xl border border-ember/30 bg-ember/10 p-3 text-sm text-orange-100">{choice.blocked}</div> : <>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Language"><Select value={form.lang} onChange={(e) => setLang(e.target.value)}>{Object.entries(LANGUAGE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Letter date"><Input type="date" value={form.letterDate} onChange={(e) => setForm((p) => ({ ...p, letterDate: e.target.value }))} /></Field>
          <div />
          {fields.map((f) => <div key={f.key} className={f.multiline ? 'sm:col-span-3' : ''}><Field label={`${f.label}${f.required ? '' : ' (optional)'}`} hint={f.hint}>{f.multiline
            ? <textarea rows={3} value={form.fields[f.key] || ''} onChange={setField(f.key)} maxLength={500} className="w-full rounded-2xl border border-white/10 bg-ink/60 px-3.5 py-2.5 text-sm text-white outline-none focus:border-electric/70" />
            : <Input type={f.type || 'text'} value={form.fields[f.key] || ''} onChange={setField(f.key)} maxLength={500} />}</Field></div>)}
          <Field label="Signed by (name)" hint="Default from Company. Blank = line to sign and write by hand."><Input value={form.signatory.name} maxLength={120} onChange={(e) => setForm((p) => ({ ...p, signatory: { ...p.signatory, name: e.target.value } }))} /></Field>
          <Field label="Signed by (designation)"><Input value={form.signatory.title} maxLength={120} onChange={(e) => setForm((p) => ({ ...p, signatory: { ...p.signatory, title: e.target.value } }))} /></Field>
        </div>
        {['termination', 'decision', 'di_notice'].includes(choice.type) && <div className="text-xs text-slate-400">High-risk letter. Check the wording with JTK or a lawyer before it goes out; dismissal can be challenged under s20 Industrial Relations Act 1967.</div>}
        {rendered?.problems.length > 0 && <div className="rounded-2xl border border-ember/30 bg-ember/10 p-3 text-sm text-orange-100">Before saving:<ul className="mt-1 list-disc pl-5">{rendered.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        {rendered?.body && <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-2xl bg-white p-4 font-serif text-[12.5px] leading-relaxed text-black">{rendered.body.replace('{{REF}}', '(assigned when saved)')}</pre>}
      </>}
      {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
      <div className="flex gap-2">{!choice.blocked && <Button disabled={busy || !rendered?.body || Boolean(loadError)} onClick={save}><FileSignature size={15} /> {busy ? 'Saving…' : 'Save & print'}</Button>}<Button type="button" variant="secondary" onClick={() => setForm(null)}>Cancel</Button></div>
      <div className="text-xs text-slate-500">After signing, scan the signed copy and upload it under Case documents.</div>
    </div>}
    {!form && error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
  </div>
}
