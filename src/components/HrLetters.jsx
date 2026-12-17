import { useEffect, useMemo, useState } from 'react'
import { Ban, FileSignature, Printer } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { LANGUAGE_LABEL, LETTER_TYPE_LABEL, defaultFields, letterChoices, letterFields, renderLetter, toLetterRow } from '../lib/hr/letters.js'
import { contractLetterChoices, contractLetterFields, defaultContractFields, renderContractLetter, templateValues, toContractLetterRow } from '../lib/hr/contractLetters.js'
import { chainRisk } from '../lib/hr/contracts.js'
import { printLetter } from '../lib/hr/letterPrint.js'
import { loadCompany, loadSignatory } from './CompanySettings'
import { Badge, Button, Field, Input, Select } from './ui'
import { explainHr, fmt, fmtTime, today } from './hrCommon'

const MIGRATION = '20261218100000_payroll_hr_letters.sql'
const CONTRACT_MIGRATION = '20261218120000_payroll_hr_contract_letters.sql'
const missingTable = (error) => /payroll_hr_letters|signatory_|contract_id|schema cache|does not exist/i.test(error?.message || '')

/**
 * Shared letter list + generator: generate from the record, save (reference assigned by the database), print, void.
 * `source` decides where letters come from: { load, choices, fields, defaults, render, toRow, highRisk, migration, ... }.
 */
function LetterManager({ source, deps }) {
  const [letters, setLetters] = useState([])
  const [loadError, setLoadError] = useState('')
  const [company, setCompany] = useState(null)
  const [form, setForm] = useState(null) // { key, lang, letterDate, fields, signatory }
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const choices = source.choices

  async function load() {
    const { data, error: lettersError } = await source.load()
    if (lettersError) { setLoadError(missingTable(lettersError) ? `Letters need the database update (migration ${source.migration}). Ask for it to be applied.` : lettersError.message); return }
    setLoadError(''); setLetters(data || [])
  }
  useEffect(() => { load(); loadCompany().then((r) => setCompany(r.company || null)) }, deps)

  async function start(key) {
    const choice = choices.find((c) => c.key === key)
    if (!choice) { setForm(null); return }
    setError('')
    const signatory = await loadSignatory()
    setForm({ key, lang: 'ms', letterDate: today(), fields: source.defaults(choice, 'ms'), signatory: { name: signatory.name, title: signatory.title } })
  }
  const choice = form && choices.find((c) => c.key === form.key)
  const rendered = useMemo(() => (form && choice && company ? source.render({ choice, form, company, letters }) : null), [form, choice, company, letters, source])
  const setField = (key) => (event) => setForm((prev) => ({ ...prev, fields: { ...prev.fields, [key]: event.target.value } }))
  const templates = (choice && source.templatesFor?.(choice)) || null
  const templateById = (id) => templates?.find((t) => t.id === id)
  const setLang = (lang) => setForm((prev) => {
    // Switch the language defaults too (e.g. "5.00 petang" -> "5.00 pm", job template BM -> EN) unless the admin changed them.
    const before = { ...source.defaults(choice, prev.lang), ...templateValues(templateById(prev.templateId), prev.lang) }
    const after = { ...source.defaults(choice, lang), ...templateValues(templateById(prev.templateId), lang) }
    const fields = Object.fromEntries(Object.entries(prev.fields).map(([k, v]) => [k, k in before && v === before[k] ? after[k] : v]))
    return { ...prev, lang, fields }
  })
  function applyTemplate(id) {
    const t = templateById(id)
    const filled = Object.entries(form.fields).some(([k, v]) => ['job_title', 'duties'].includes(k) && String(v || '').trim() && v !== templateValues(templateById(form.templateId), form.lang)[k])
    if (t && filled && !window.confirm('Replace the job title and duties you typed with this template?')) return
    setForm((prev) => ({ ...prev, templateId: id || null, fields: { ...prev.fields, ...(t ? templateValues(t, prev.lang) : {}) } }))
  }

  async function save() {
    if (!rendered?.body) { setError(rendered?.problems.join(' ') || 'Not ready.'); return }
    if (!window.confirm('Save this letter? It gets the next reference number and is kept on the record (append-only). It then opens for printing.')) return
    setBusy(true); setError('')
    const { data, error: saveError } = await supabase.from('payroll_hr_letters').insert(source.toRow({ choice, form, rendered })).select().single()
    setBusy(false)
    if (saveError) { setError(missingTable(saveError) ? `Letters need the database update (migration ${source.migration}).` : explainHr(saveError)); return }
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

  const fields = choice ? source.fields(choice) : []
  const risk = choice && source.highRisk?.(choice)
  return <div className="grid gap-3">
    {loadError ? <div className="rounded-2xl border border-ember/20 bg-ember/10 p-3 text-sm text-ember">{loadError}</div> : <>
      {letters.length === 0 ? <div className="text-sm text-slate-400">No letters yet.</div> : <ol className="grid gap-2">{letters.map((l) => <li key={l.id} className={`flex flex-wrap items-center gap-2 rounded-2xl border p-3 text-sm ${l.voided_at ? 'border-white/5 opacity-60' : 'border-white/10 bg-white/[.02]'}`}>
        <b className={l.voided_at ? 'text-slate-400 line-through' : 'text-white'}>{l.ref_no}</b><span className="text-slate-300">{LETTER_TYPE_LABEL[l.letter_type]} · {LANGUAGE_LABEL[l.language]} · {fmt(l.letter_date)}</span>{l.voided_at && <Badge>Void</Badge>}
        <span className="text-xs text-slate-500">saved {fmtTime(l.created_at)}{l.voided_at ? ` · voided: ${l.void_reason}` : ''}</span>
        <span className="ml-auto flex gap-1"><button type="button" onClick={() => { const r = printLetter(l, company || {}); if (r.error) setError(r.error) }} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white" title="Print again" aria-label="Print again"><Printer size={14} /></button>
          {!l.voided_at && <button type="button" onClick={() => voidLetter(l)} className="rounded-xl p-2 text-slate-500 hover:bg-white/10 hover:text-white" title="Void letter" aria-label="Void letter"><Ban size={14} /></button>}</span>
      </li>)}</ol>}
      {choices.length > 0 ? <div className="flex flex-wrap items-end gap-2"><Field label={source.pickLabel}><Select value={form?.key || ''} onChange={(e) => start(e.target.value)}><option value="">Choose…</option>{choices.map((c) => <option key={c.key} value={c.key}>{c.blocked ? `✕ ${c.label}` : c.label}</option>)}</Select></Field></div>
        : <div className="text-sm text-slate-500">{source.noChoices}</div>}
    </>}

    {form && choice && <div className="grid gap-4 rounded-2xl border border-white/10 bg-white/[.03] p-4">
      {choice.blocked ? <div className="rounded-2xl border border-ember/30 bg-ember/10 p-3 text-sm text-orange-100">{choice.blocked}</div> : <>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Language"><Select value={form.lang} onChange={(e) => setLang(e.target.value)}>{Object.entries(LANGUAGE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Letter date"><Input type="date" value={form.letterDate} onChange={(e) => setForm((p) => ({ ...p, letterDate: e.target.value }))} /></Field>
          {templates ? <Field label="Job template" hint={templates.length ? 'Fills job title and duties; you can still edit them.' : 'No templates yet: add them in HR → Job templates.'}><Select value={form.templateId || ''} onChange={(e) => applyTemplate(e.target.value)}><option value="">None</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.title_ms}{t.title_en ? ` / ${t.title_en}` : ''}</option>)}</Select></Field> : <div />}
          {fields.map((f) => <div key={f.key} className={f.multiline ? 'sm:col-span-3' : ''}><Field label={`${f.label}${f.required ? '' : ' (optional)'}`} hint={f.hint}>{f.multiline
            ? <textarea rows={f.maxLength > 500 ? 8 : 3} value={form.fields[f.key] || ''} onChange={setField(f.key)} maxLength={f.maxLength || 500} className="w-full rounded-2xl border border-white/10 bg-ink/60 px-3.5 py-2.5 text-sm text-white outline-none focus:border-electric/70" />
            : <Input type={f.type || 'text'} inputMode={f.money ? 'decimal' : undefined} value={form.fields[f.key] || ''} onChange={setField(f.key)} maxLength={500} />}</Field></div>)}
          <Field label="Signed by (name)" hint="Default from Company. Blank = line to sign and write by hand."><Input value={form.signatory.name} maxLength={120} onChange={(e) => setForm((p) => ({ ...p, signatory: { ...p.signatory, name: e.target.value } }))} /></Field>
          <Field label="Signed by (designation)"><Input value={form.signatory.title} maxLength={120} onChange={(e) => setForm((p) => ({ ...p, signatory: { ...p.signatory, title: e.target.value } }))} /></Field>
        </div>
        {risk && <div className="text-xs text-slate-400">{risk}</div>}
        {rendered?.problems.length > 0 && <div className="rounded-2xl border border-ember/30 bg-ember/10 p-3 text-sm text-orange-100">Before saving:<ul className="mt-1 list-disc pl-5">{rendered.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        {rendered?.body && <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-2xl bg-white p-4 font-serif text-[12.5px] leading-relaxed text-black">{rendered.body.replace('{{REF}}', '(assigned when saved)')}</pre>}
      </>}
      {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
      <div className="flex gap-2">{!choice.blocked && <Button disabled={busy || !rendered?.body || Boolean(loadError)} onClick={save}><FileSignature size={15} /> {busy ? 'Saving…' : 'Save & print'}</Button>}<Button type="button" variant="secondary" onClick={() => setForm(null)}>Cancel</Button></div>
      <div className="text-xs text-slate-500">{source.footer}</div>
    </div>}
    {!form && error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
  </div>
}

/** Letters of one disciplinary case. */
export function CaseLetters({ caseRow, person, profile, events, allCases }) {
  const source = useMemo(() => ({
    migration: MIGRATION,
    pickLabel: 'Generate a letter from this case',
    noChoices: 'No letter yet: add the timeline steps first.',
    footer: 'After signing, scan the signed copy and upload it under Case documents.',
    choices: letterChoices(caseRow, events),
    load: () => supabase.from('payroll_hr_letters').select('*').eq('case_id', caseRow.id).order('created_at'),
    fields: (choice) => letterFields(choice, caseRow),
    defaults: (choice, lang) => defaultFields(choice, caseRow, lang),
    render: ({ choice, form, company }) => renderLetter({ choice, lang: form.lang, letterDate: form.letterDate, caseRow, events, person, profile, company, signatory: form.signatory, fields: form.fields, otherCases: allCases }),
    toRow: ({ choice, form, rendered }) => toLetterRow({ choice, lang: form.lang, letterDate: form.letterDate, caseRow, rendered, fields: form.fields, signatory: form.signatory }),
    highRisk: (choice) => (['termination', 'decision', 'di_notice'].includes(choice.type) ? 'High-risk letter. Check the wording with JTK or a lawyer before it goes out; dismissal can be challenged under s20 Industrial Relations Act 1967.' : null),
  }), [caseRow, events, person, profile, allCases])
  return <LetterManager source={source} deps={[caseRow.id]} />
}

/** Contract letters of one staff member (offer, renewal, contract ending, confirmation, intern agreement). */
export function ContractLetters({ person, profile, contracts, allContracts }) {
  const byId = useMemo(() => Object.fromEntries(contracts.map((c) => [c.id, c])), [contracts])
  const [templates, setTemplates] = useState([])
  useEffect(() => {
    // Missing table (migration not applied yet) = no template picker; the letter still works.
    supabase.from('payroll_hr_job_templates').select('*').eq('active', true).order('sort_order').order('title_ms').then(({ data, error }) => setTemplates(error ? null : data || []))
  }, [])
  const source = useMemo(() => ({
    migration: CONTRACT_MIGRATION,
    pickLabel: 'Generate a letter from a contract',
    noChoices: 'No contract letter available. Add the contract first.',
    footer: 'After signing, scan the signed copy and upload it under the staff member\'s documents (HR → Documents).',
    choices: contracts.flatMap((c) => contractLetterChoices(c, allContracts)),
    load: () => supabase.from('payroll_hr_letters').select('*').eq('staff_id', person.id).not('contract_id', 'is', null).order('created_at'),
    fields: (choice) => contractLetterFields(choice, byId[choice.contractId]),
    defaults: (choice, lang) => defaultContractFields(choice, byId[choice.contractId], lang, profile),
    render: ({ choice, form, company, letters }) => renderContractLetter({ choice, lang: form.lang, letterDate: form.letterDate, contract: byId[choice.contractId], allContracts, person, profile, company, signatory: form.signatory, fields: form.fields, letters }),
    toRow: ({ choice, form, rendered }) => toContractLetterRow({ choice, lang: form.lang, letterDate: form.letterDate, rendered, fields: form.fields, signatory: form.signatory }),
    templatesFor: (choice) => (choice.type === 'offer' && templates ? templates : null),
    highRisk: (choice) => {
      if (choice.type !== 'contract_end') return null
      const risk = chainRisk(byId[choice.contractId], allContracts)
      return risk ? 'High risk: this fixed-term chain has been renewed often or runs 2 years or more. For core workshop work the court may treat not renewing as dismissal. Talk to JTK or a lawyer before sending.' : 'Send at least 30 days before the contract ends.'
    },
  }), [contracts, allContracts, byId, person, profile, templates])
  return <LetterManager source={source} deps={[person.id]} />
}
