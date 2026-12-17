import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Calculator, Download, Lock, Pencil, Printer, RefreshCw, Trash2, X } from 'lucide-react'
import { printPayslips } from '../lib/payroll/payslip.js'
import { allocateMealBenefit, totalPackage } from '../lib/payroll/meal.js'
import { ledgerMonthRange, ledgerTotals } from '../lib/payroll/meal_ledger.js'
import { REPORTS, downloadCsv } from '../lib/payroll/reports.js'
import { loadCompany } from './CompanySettings'
import { supabase } from '../lib/supabase'
import { janaSlipTeks, keJson, kiraPayroll } from '../lib/payroll/payroll_engine.js'
import { buildEngineInput, countUplDays, defaultAdjustments, defaultPayDate, dayOfWeek, detectHolidayPayForfeits, employedInMonth, forfeitedHolidayDates, holidayWindow, monthRange, pcbYearToDate, pendingWageRestorations, previousMonth, REST_DAY, restoredWageLines, summarizeAbsences, summarizeAttendance, summarizeSuspensions } from '../lib/payroll/month.js'
import { Badge, Button, Card, Empty, Field, Input } from './ui'

const rm = (value) => `RM ${Number(value || 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const monthLabel = (period) => new Date(`${period}T00:00:00Z`).toLocaleDateString('en-MY', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const currentMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit' }).format(new Date())
const formatDay = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
/** OT, rest day, public holiday, UPL and ABSENT are taken from the month before the pay month (salary paid on the 28th). */
const variablesMonthOf = (run) => previousMonth(run.period.slice(0, 7))

/**
 * All rows of a query, 1,000 at a time (PostgREST caps a response at max_rows, 1,000 by default, whatever
 * `.limit()` asks for). `build` returns a fresh query with a stable order each time.
 */
async function fetchAll(build, pageSize = 1000) {
  const rows = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1)
    if (error) return { data: null, error }
    rows.push(...(data || []))
    if (!data || data.length < pageSize) return { data: rows, error: null }
  }
}

/** Runs the engine and shapes a payroll_items row. */
function computeItem({ runId, person, profile, month, uplDays, absentDays = 0, summary, adjustments, pcbYtd }) {
  // s60D(2): only holidays detected for this item can be forfeited; drop any other ticked date before saving.
  const forfeitable = summary?.holiday_forfeit?.dates || []
  // s14: suspension days of the variables month, and withheld inquiry wages the admin ticked to pay back.
  const suspensionLines = summary?.suspension?.lines || []
  const pendingRestorations = summary?.wage_restore || []
  const cleanAdjustments = {
    ...adjustments,
    cuti_umum_hilang: forfeitedHolidayDates(adjustments, forfeitable),
    gantung_dipulang: restoredWageLines(adjustments, pendingRestorations).map((r) => r.case_id),
  }
  const inputs = buildEngineInput({ person, profile, month, uplDays, absentDays, forfeitableHolidays: forfeitable, suspensionLines, pendingRestorations, adjustments: cleanAdjustments, pcbYtd, variablesMonth: previousMonth(month) })
  const raw = kiraPayroll(inputs)
  const result = keJson(raw)
  return {
    row: {
      run_id: runId,
      staff_id: person.id,
      inputs: { ...inputs, adjustments: cleanAdjustments },
      attendance_summary: summary,
      result,
      gross_pay: Number(result.pendapatan?.gaji_kasar || 0),
      total_deductions: Number(result.potongan_pekerja?.jumlah || 0),
      net_pay: Number(result.gaji_bersih || 0),
      employer_epf: Number(result.caruman_majikan?.kwsp || 0),
      employer_socso: Number(result.caruman_majikan?.perkeso || 0),
      employer_eis: Number(result.caruman_majikan?.sip || 0),
      blocked: Boolean(result.sekatan_proses),
      warnings: result.amaran || [],
    },
    slip: janaSlipTeks(raw),
  }
}

/**
 * ABSENT and s60D(2) holiday flags for a draft item, taken from the same live data as UPL so a date is never charged
 * twice (e.g. ABSENT resolved to UPL after the run was calculated). Returns the summary to store and the day count.
 */
function liveAbsenceSummary(stored, current, currentForfeit, currentSuspension, currentRestore) {
  let summary = stored || {}
  if (currentForfeit) summary = { ...summary, holiday_forfeit: currentForfeit }
  if (currentRestore) summary = { ...summary, wage_restore: currentRestore }
  if (currentSuspension) {
    const oldSuspensionProblems = new Set(summary.suspension?.problems || [])
    summary = { ...summary, problems: [...new Set([...(summary.problems || []).filter((p) => !oldSuspensionProblems.has(p)), ...currentSuspension.problems])], suspension: currentSuspension }
  }
  if (!current) return { summary, absentDays: summary.absence?.days || 0 }
  const oldAbsenceProblems = new Set(summary.absence?.problems || [])
  const problems = [...new Set([...(summary.problems || []).filter((p) => !oldAbsenceProblems.has(p)), ...current.problems])]
  return { summary: { ...summary, problems, absence: current }, absentDays: current.days }
}

/** Dates added / removed between two date lists, as one line per staff member (empty when unchanged). */
function dateChanges(name, before, now, addedLabel, removedLabel) {
  const b = new Set(before)
  const n = new Set(now)
  const added = now.filter((d) => !b.has(d))
  const removed = before.filter((d) => !n.has(d))
  if (!added.length && !removed.length) return []
  return [`${name}: ${[added.length ? `${addedLabel} ${added.map(formatDay).join(', ')}` : '', removed.length ? `${removedLabel} ${removed.map(formatDay).join(', ')}` : ''].filter(Boolean).join('; ')}`]
}

function ItemEditor({ item, person, profile, run, uplDays, currentAbsence, currentForfeit, currentSuspension, currentRestore, dataLoaded, company, onClose, onSaved }) {
  const locked = run.status === 'finalised'
  const [adj, setAdj] = useState(() => ({ ...item.inputs.adjustments, jam_normal_hari_rehat: (item.inputs.adjustments.jam_normal_hari_rehat || []).join(', '), cuti_umum_hilang: item.inputs.adjustments.cuti_umum_hilang || [], gantung_dipulang: item.inputs.adjustments.gantung_dipulang || [] }))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const month = run.period.slice(0, 7)
  const parsed = useMemo(() => ({ ...adj, jam_normal_hari_rehat: String(adj.jam_normal_hari_rehat || '').split(',').map((v) => v.trim()).filter(Boolean).map(Number) }), [adj])
  const invalid = ['jam_ot_biasa', 'hari_kerja_cuti_umum', 'jam_ot_cuti_umum', 'elaun_lain_atau_bonus', 'potongan_lain', 'baki_cuti_tahunan_tunai'].some((key) => !Number.isFinite(Number(adj[key])) || Number(adj[key]) < 0) || parsed.jam_normal_hari_rehat.some((v) => !Number.isFinite(v) || v < 0)
  // A finalised payslip always shows the stored result, never a recalculation from today's profile.
  const live = useMemo(() => (locked ? { summary: item.attendance_summary || {} } : liveAbsenceSummary(item.attendance_summary, currentAbsence, currentForfeit, currentSuspension, currentRestore)), [locked, item, currentAbsence, currentForfeit, currentSuspension, currentRestore])
  const preview = useMemo(() => {
    if (locked) return { row: item, slip: janaSlipTeks(item.result) }
    if (invalid) return null
    const computed = computeItem({ runId: run.id, person, profile, month, uplDays, absentDays: live.absentDays, summary: live.summary, adjustments: parsed, pcbYtd: item.inputs?.pcb_terkumpul })
    return { ...computed, printRow: { ...computed.row, meal_benefit: item.meal_benefit } }
  }, [locked, item, invalid, parsed, run.id, person, profile, month, uplDays, live])
  const update = (key) => (event) => setAdj((prev) => ({ ...prev, [key]: event.target.value }))
  const summary = live.summary
  const absence = summary.absence || { dates: [], days: 0, awol: [] }
  const forfeitFlags = summary.holiday_forfeit?.flags || []
  const ticked = new Set(locked ? forfeitedHolidayDates(item.inputs.adjustments, summary.holiday_forfeit?.dates) : adj.cuti_umum_hilang)
  const toggleForfeit = (date) => (event) => setAdj((prev) => {
    const next = new Set(prev.cuti_umum_hilang || [])
    if (event.target.checked) next.add(date); else next.delete(date)
    return { ...prev, cuti_umum_hilang: [...next].sort() }
  })
  const suspensionLines = summary.suspension?.lines || []
  const restoreOptions = summary.wage_restore || []
  // Finalised: show what was paid back (stored result), not today's pending list.
  const restoredPaid = item.result?.pendapatan?.pulangan_gantung_butiran || []
  const restoreTicked = new Set(locked ? restoredPaid.map((r) => r.kes) : adj.gantung_dipulang)
  const toggleRestore = (caseId) => (event) => setAdj((prev) => {
    const next = new Set(prev.gantung_dipulang || [])
    if (event.target.checked) next.add(caseId); else next.delete(caseId)
    return { ...prev, gantung_dipulang: [...next] }
  })

  async function save() {
    if (!preview) { setError('Fix the highlighted values first.'); return }
    if (!dataLoaded) { setError('Attendance, leave and ABSENT data for this run did not load. Reload the page before saving.'); return }
    setBusy(true); setError('')
    const { data, error: saveError } = await supabase.from('payroll_items').update(preview.row).eq('id', item.id).select().single()
    setBusy(false)
    if (saveError) { setError(saveError.message); return }
    onSaved(data)
  }

  return <div className="fixed inset-0 z-50 grid place-items-start overflow-y-auto bg-black/70 p-4">
    <Card className="mx-auto my-6 w-full max-w-5xl">
      <div className="flex items-start justify-between gap-3"><div><Badge tone={locked ? 'neutral' : 'blue'}>{monthLabel(run.period)} · {locked ? 'Finalised' : 'Draft'}</Badge><h2 className="mt-3 text-xl font-black text-white">{person.nickname || person.full_name}</h2><p className="mt-1 text-sm text-slate-500">Basic {rm(profile.basic_salary)}{Number(profile.fixed_allowance) > 0 ? ` + fixed allowance ${rm(profile.fixed_allowance)}` : ''} · {profile.working_hours_per_day}h/day · UPL {uplDays} day(s) · ABSENT {absence.days} day(s){suspensionLines.length > 0 ? ` · suspended ${suspensionLines.reduce((n, l) => n + l.days, 0)} day(s)` : ''}</p></div><button onClick={onClose} className="rounded-xl p-2 text-slate-500 hover:bg-white/5" aria-label="Close"><X size={18} /></button></div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <div className="rounded-2xl border border-white/10 p-4 text-sm"><h3 className="text-xs font-black uppercase tracking-[.2em] text-electric">From attendance · {monthLabel(`${variablesMonthOf(run)}-01`)}</h3><div className="mt-3 grid grid-cols-2 gap-2 text-slate-300"><span>Days worked</span><b className="text-right text-white">{summary.days_worked ?? 0}</b><span>Total hours</span><b className="text-right text-white">{summary.total_hours ?? 0}</b><span>OT eligible</span><b className="text-right text-white">{summary.ot_eligible === false ? 'No' : summary.ot_eligible ? 'Yes' : '—'}</b>{summary.rule && <><span>Working hours</span><b className="text-right text-white">{summary.rule.work_start}–{summary.rule.work_end}, break {summary.rule.break_minutes} min</b></>}<span>Normal-day OT hours</span><b className="text-right text-white">{summary.jam_ot_biasa ?? 0}</b><span>Sunday hours (per day)</span><b className="text-right text-white">{(summary.jam_normal_hari_rehat || []).join(', ') || '—'}</b><span>Public holidays worked</span><b className="text-right text-white">{summary.hari_kerja_cuti_umum ?? 0}</b><span>Public holiday OT hours</span><b className="text-right text-white">{summary.jam_ot_cuti_umum ?? 0}</b></div>
            {summary.rule && <p className="mt-3 text-xs text-slate-500">Hours = clock out − MAX(clock in, {summary.rule.work_start}) − {summary.rule.break_minutes} min. OT above {summary.rule.normal_hours}h a day, in {summary.rule.block_minutes}-minute blocks rounded down.</p>}
            {absence.days > 0 && <div className="mt-3 rounded-xl bg-white/[.04] p-3 text-xs text-slate-300"><b className="text-white">Unpaid absence ({absence.days} day(s)):</b> {absence.dates.map(formatDay).join(', ')}<div className="mt-1 text-slate-500">Not paid (s18A): basic ÷ days in that month × days. Not a fine or s24 deduction.</div></div>}
            {absence.awol?.length > 0 && <div className="mt-3 rounded-xl bg-red-400/10 p-3 text-xs text-red-100">{absence.awol.map((a) => <div key={a.from}>{a.warning}</div>)}</div>}
            {forfeitFlags.length > 0 && <div className="mt-3 rounded-xl border border-ember/20 bg-ember/10 p-3 text-xs text-ember"><b>Possible holiday pay forfeit (s60D(2))</b><div className="mt-1 text-slate-300">Absent without consent on the working day immediately before or after a public holiday. Holiday pay is lost only if there was no reasonable excuse: your decision. Unticked = paid in full. Each ticked day deducts ORP (wages ÷ 26).</div>
              <div className="mt-2 grid gap-2">{forfeitFlags.map((f) => <label key={f.date} className="flex items-start gap-2 rounded-lg bg-black/20 p-2 text-slate-200"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#ff8a4c]" disabled={locked} checked={ticked.has(f.date)} onChange={toggleForfeit(f.date)} /><span><b className="text-white">{formatDay(f.date)}{f.name ? ` – ${f.name}` : ''}</b><span className="block text-slate-400">ABSENT: {f.absent_dates.map(formatDay).join(', ')}</span><span className="block">No reasonable excuse – forfeit holiday pay</span></span></label>)}</div></div>}
            {suspensionLines.length > 0 && <div className="mt-3 rounded-xl bg-white/[.04] p-3 text-xs text-slate-300"><b className="text-white">Suspension (s14), from HR:</b><ul className="mt-1 list-disc pl-4">{suspensionLines.map((l) => <li key={`${l.case_id}-${l.kind}-${l.pay_percent}`}>{l.kind === 'inquiry' ? 'For inquiry, s14(2)' : 'Punishment without wages, s14(1)(c)'}: {formatDay(l.from)} – {formatDay(l.to)}, {l.days} day(s) at {l.pay_percent}% pay</li>)}</ul><div className="mt-1 text-slate-500">Deducted: wages (basic + fixed allowance) ÷ days in that month × days × unpaid %. Same effect on EPF/SOCSO/EIS/PCB as UPL.</div></div>}
            {(locked ? restoredPaid.length > 0 : restoreOptions.length > 0) && <div className="mt-3 rounded-xl border border-lime/20 bg-lime/10 p-3 text-xs text-lime"><b>Wages withheld during inquiry suspension (s14(2))</b><div className="mt-1 text-slate-300">The inquiry found no misconduct (recorded in HR). Tick to pay back in this run. Amount = what earlier finalised payslips deducted for the case, less anything already paid back.</div>
              <div className="mt-2 grid gap-2">{(locked ? restoredPaid.map((r) => ({ case_id: r.kes, amount: r.jumlah })) : restoreOptions).map((r) => <label key={r.case_id} className="flex items-start gap-2 rounded-lg bg-black/20 p-2 text-slate-200"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#b6f36b]" disabled={locked} checked={restoreTicked.has(r.case_id)} onChange={toggleRestore(r.case_id)} /><span><b className="text-white">Pay back {rm(r.amount)}</b>{r.restored_on && <span className="block text-slate-400">Wages restored recorded {formatDay(r.restored_on)}</span>}</span></label>)}</div></div>}
            {summary.problems?.length > 0 && <div className="mt-3 rounded-xl bg-ember/10 p-3 text-xs text-ember"><b>Check attendance:</b><ul className="mt-1 list-disc pl-4">{summary.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}</div>
          <div className="grid gap-4 rounded-2xl border border-white/10 p-4"><h3 className="text-xs font-black uppercase tracking-[.2em] text-electric">Admin review</h3>
            <div className="grid gap-4 sm:grid-cols-2"><Field label="Normal-day OT hours"><Input disabled={locked} type="number" min="0" step="0.25" value={adj.jam_ot_biasa} onChange={update('jam_ot_biasa')} /></Field><Field label="Sunday hours" hint="One value per Sunday worked, comma separated"><Input disabled={locked} value={adj.jam_normal_hari_rehat} onChange={update('jam_normal_hari_rehat')} placeholder="4, 8" /></Field></div>
            <div className="grid gap-4 sm:grid-cols-2"><Field label="Public holidays worked (days)"><Input disabled={locked} type="number" min="0" step="1" value={adj.hari_kerja_cuti_umum} onChange={update('hari_kerja_cuti_umum')} /></Field><Field label="Public holiday OT hours"><Input disabled={locked} type="number" min="0" step="0.25" value={adj.jam_ot_cuti_umum} onChange={update('jam_ot_cuti_umum')} /></Field></div>
            <div className="grid gap-4 sm:grid-cols-3"><Field label="Bonus / other allowance (RM)"><Input disabled={locked} type="number" min="0" step="0.01" value={adj.elaun_lain_atau_bonus} onChange={update('elaun_lain_atau_bonus')} /></Field><Field label="Other deductions (RM)"><Input disabled={locked} type="number" min="0" step="0.01" value={adj.potongan_lain} onChange={update('potongan_lain')} /></Field><Field label="AL encashed (days)"><Input disabled={locked} type="number" min="0" step="0.5" value={adj.baki_cuti_tahunan_tunai} onChange={update('baki_cuti_tahunan_tunai')} /></Field></div>
            <Field label="Note"><Input disabled={locked} value={adj.catatan || ''} onChange={update('catatan')} placeholder="Reason for any change" /></Field>
            {invalid && <div className="rounded-2xl bg-red-400/10 p-3 text-sm text-red-100">All values must be positive numbers.</div>}
          </div>
        </div>
        <div className="grid content-start gap-3">
          <pre className="max-h-[560px] overflow-auto whitespace-pre-wrap rounded-2xl border border-white/10 bg-ink/70 p-4 font-mono text-xs leading-relaxed text-slate-200">{preview ? preview.slip : '—'}</pre>
          {Number(item.meal_benefit) > 0 && <div className="rounded-2xl border border-white/10 p-3 text-sm text-slate-300"><div className="flex justify-between"><span>Lunch meal benefit (info only)</span><b className="text-white">{rm(item.meal_benefit)}</b></div>{preview && <div className="mt-1 flex justify-between text-xs text-slate-500"><span>Total package (gross + meal)</span><span>{rm(totalPackage({ gross_pay: preview.row.gross_pay, meal_benefit: item.meal_benefit }))}</span></div>}</div>}
          {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
          <Button variant="secondary" disabled={!preview} onClick={() => { const r = printPayslips([{ item: preview.printRow || preview.row, person, profile }], run, company); if (r.error) setError(r.error) }}><Printer size={15} /> Print / save PDF{locked ? '' : ' (preview, not saved)'}</Button>
          {!locked && <div className="flex gap-2"><Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button><Button className="flex-1" disabled={busy || !preview || !dataLoaded} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</Button></div>}
        </div>
      </div>
    </Card>
  </div>
}

export default function PayrollRuns({ staff, profiles }) {
  const [runs, setRuns] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [items, setItems] = useState([])
  const [context, setContext] = useState({ upl: {}, holidays: [], absence: {}, forfeit: {}, suspension: {}, restore: {}, loaded: false })
  const [month, setMonth] = useState(currentMonth())
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null)
  const [company, setCompany] = useState(null)
  const [payDayHoliday, setPayDayHoliday] = useState(null)
  const selected = runs.find((r) => r.id === selectedId)
  useEffect(() => {
    setPayDayHoliday(null)
    if (!selected?.pay_date) return
    supabase.from('payroll_public_holidays').select('name').eq('holiday_date', selected.pay_date).maybeSingle().then(({ data }) => setPayDayHoliday(data?.name || null))
  }, [selected?.pay_date])
  useEffect(() => { loadCompany().then((r) => { if (r.company) setCompany(r.company) }) }, [])
  const people = useMemo(() => Object.fromEntries(staff.map((p) => [p.id, p])), [staff])

  async function loadRuns(selectId) {
    const { data, error: loadError } = await supabase.from('payroll_runs').select('*').order('period', { ascending: false })
    if (loadError) { setError(loadError.message); return }
    setRuns(data || [])
    if (selectId !== undefined) setSelectedId(selectId)
    else if (!selectedId && data?.length) setSelectedId(data[0].id)
  }
  useEffect(() => { loadRuns() }, [])

  async function loadMonthData(monthKey) {
    const { start, end } = monthRange(monthKey)
    // s60D(2) looks at the working days around each holiday, so read HOLIDAY_WINDOW_DAYS either side of the month.
    // Month totals (OT, UPL, ABSENT) still clip to the month themselves.
    const win = holidayWindow(monthKey)
    // Fetch a day either side: attendance is grouped by Malaysia-time date.
    const from = new Date(`${win.from}T00:00:00+08:00`); from.setUTCDate(from.getUTCDate() - 1)
    const to = new Date(`${win.to}T23:59:59+08:00`); to.setUTCDate(to.getUTCDate() + 1)
    // Leave: all Approved types (UPL is counted by countUplDays; MC/AL are needed to skip ABSENT on paid leave).
    // ABSENT: workshop table attendance_absences, read only, active rows (status 'absent') only.
    // HR (s14): suspensions overlapping the month, and every "wages restored" entry (few rows; voided ones skipped).
    const [att, leaves, hols, abs, hr] = await Promise.all([
      fetchAll(() => supabase.from('attendance').select('id, staff_id, type, timestamp').gte('timestamp', from.toISOString()).lte('timestamp', to.toISOString()).order('timestamp').order('id')),
      fetchAll(() => supabase.from('leave_requests').select('id, staff_id, type, status, start_date, end_date').eq('status', 'Approved').lte('start_date', win.to).gte('end_date', win.from).order('id')),
      supabase.from('payroll_public_holidays').select('holiday_date, name, verified').gte('holiday_date', win.from).lte('holiday_date', win.to),
      fetchAll(() => supabase.from('attendance_absences').select('id, staff_id, absence_date, status').eq('status', 'absent').gte('absence_date', win.from).lte('absence_date', win.to).order('id')),
      fetchAll(() => supabase.from('payroll_hr_case_events').select('id, case_id, staff_id, event_type, event_date, suspension_kind, suspension_start, suspension_end, pay_percent, voided_at').is('voided_at', null)
        .or(`and(event_type.eq.suspension,suspension_start.lte.${end},suspension_end.gte.${start}),event_type.eq.wages_restored`).order('id')),
    ])
    const loadError = att.error || leaves.error || hols.error || abs.error || hr.error
    if (loadError) throw new Error(loadError.message)
    const windowHolidays = hols.data || []
    return { attendance: att.data || [], leaves: leaves.data || [], holidays: windowHolidays.filter((h) => h.holiday_date >= start && h.holiday_date <= end), windowHolidays, absences: abs.data || [], hrEvents: hr.data || [] }
  }

  /** Payslips of finalised runs for staff with a "wages restored" entry (s14(2) pay-back is worked out from them). */
  async function loadRestoreItems(hrEvents) {
    const staffIds = [...new Set(hrEvents.filter((e) => e.event_type === 'wages_restored').map((e) => e.staff_id))]
    if (!staffIds.length) return []
    const { data: finalRuns, error: runError } = await supabase.from('payroll_runs').select('id').eq('status', 'finalised')
    if (runError) throw new Error(runError.message)
    if (!finalRuns?.length) return []
    const { data, error: itemError } = await supabase.from('payroll_items').select('staff_id, result').in('run_id', finalRuns.map((r) => r.id)).in('staff_id', staffIds)
    if (itemError) throw new Error(itemError.message)
    return data || []
  }

  /** s14 suspension and s14(2) pay-back for one staff member (pure, from loadMonthData + loadRestoreItems). */
  const suspensionFor = (monthData, staffId, varMonth, profile, absentDates) => summarizeSuspensions({ events: monthData.hrEvents, attendance: monthData.attendance, leaves: monthData.leaves, absentDates, staffId, month: varMonth, profile: profile || {} })
  const restoreFor = (monthData, restoreItems, staffId) => pendingWageRestorations({ events: monthData.hrEvents, finalisedItems: restoreItems.filter((i) => i.staff_id === staffId), staffId })

  /** s60D(2) flags for one staff member in the variables month (pure, from loadMonthData). */
  const forfeitFor = (monthData, staffId, varMonth, profile) => detectHolidayPayForfeits({ absences: monthData.absences, attendance: monthData.attendance, leaves: monthData.leaves, holidays: monthData.windowHolidays, staffId, month: varMonth, profile: profile || {} })

  async function loadItems(run) {
    if (!run) { setItems([]); return }
    const varMonth = variablesMonthOf(run)
    const [{ data, error: loadError }, monthData] = await Promise.all([supabase.from('payroll_items').select('*').eq('run_id', run.id), loadMonthData(varMonth).then(async (m) => ({ ...m, restoreItems: await loadRestoreItems(m.hrEvents) })).catch((e) => ({ error: e }))])
    if (loadError) { setError(loadError.message); return }
    setItems(data || [])
    if (monthData.error) {
      // Never keep another run's attendance/leave/ABSENT data on screen.
      setContext({ upl: {}, holidays: [], absence: {}, forfeit: {}, suspension: {}, restore: {}, loaded: false })
      setError(`Could not load attendance/leave/ABSENT/suspension for ${monthLabel(`${varMonth}-01`)}: ${monthData.error.message}`)
      return
    }
    setError((prev) => (prev.startsWith('Could not load attendance/leave/ABSENT') ? '' : prev))
    const holidayDates = new Set(monthData.windowHolidays.map((h) => h.holiday_date))
    const absence = Object.fromEntries(staff.map((p) => [p.id, summarizeAbsences({ ...monthData, staffId: p.id, month: varMonth, holidayDates, profile: profiles[p.id] || {} })]))
    setContext({
      loaded: true,
      holidays: monthData.holidays,
      upl: Object.fromEntries(staff.map((p) => [p.id, countUplDays(monthData.leaves, p.id, varMonth)])),
      // Current ABSENT per staff, compared with what each payslip stored (changes after calculation / finalise).
      absence,
      // Current s60D(2) flags per staff, compared with what each payslip stored.
      forfeit: Object.fromEntries(staff.map((p) => [p.id, forfeitFor(monthData, p.id, varMonth, profiles[p.id])])),
      // Current s14 suspension and s14(2) pay-back per staff, compared with what each payslip stored.
      suspension: Object.fromEntries(staff.map((p) => [p.id, suspensionFor(monthData, p.id, varMonth, profiles[p.id], absence[p.id].dates)])),
      restore: Object.fromEntries(staff.map((p) => [p.id, restoreFor(monthData, monthData.restoreItems, p.id)])),
    })
  }
  useEffect(() => { loadItems(selected) }, [selectedId, runs, staff.length, Object.keys(profiles).length])
  // GXBank meal money out for the OT month (salary paid on the 28th uses the month before), offered as meal_cost.
  const [gxMealOut, setGxMealOut] = useState(null)
  useEffect(() => {
    setGxMealOut(null)
    if (!selected) return undefined
    let cancelled = false
    const { from, to } = ledgerMonthRange(variablesMonthOf(selected))
    supabase.from('payroll_meal_ledger').select('direction, amount, excluded').gte('txn_date', from).lte('txn_date', to)
      .then(({ data, error: gxError }) => { if (!cancelled && !gxError) setGxMealOut(ledgerTotals(data).moneyOut) })
    return () => { cancelled = true }
  }, [selectedId])

  async function generate(run, keepAdjustments) {
    setBusy('Calculating…'); setError(''); setNotice('')
    try {
      const monthKey = run.period.slice(0, 7)
      const varMonth = variablesMonthOf(run)
      const [monthData, companyResult] = await Promise.all([loadMonthData(varMonth), loadCompany()])
      const { attendance, leaves, windowHolidays, absences } = monthData
      const restoreItems = await loadRestoreItems(monthData.hrEvents)
      if (companyResult.error) throw new Error(companyResult.error)
      setCompany(companyResult.company)
      const holidayDates = new Set(windowHolidays.map((h) => h.holiday_date))
      // PCB year-to-date: earlier FINALISED runs in the same calendar year.
      const earlierRuns = runs.filter((r) => r.period.slice(0, 4) === monthKey.slice(0, 4) && r.period < run.period)
      const finalisedIds = earlierRuns.filter((r) => r.status === 'finalised').map((r) => r.id)
      let priorItems = []
      if (finalisedIds.length) {
        const { data: prior, error: priorError } = await supabase.from('payroll_items').select('staff_id, gross_pay, result').in('run_id', finalisedIds)
        if (priorError) throw new Error(priorError.message)
        priorItems = prior || []
      }
      const pendingDrafts = earlierRuns.filter((r) => r.status !== 'finalised').map((r) => monthLabel(r.period))
      const existing = Object.fromEntries(items.filter((i) => i.run_id === run.id).map((i) => [i.staff_id, i]))
      const skipped = []
      const rows = []
      for (const person of staff.filter((p) => p.role === 'staff')) {
        const profile = profiles[person.id]
        if (!profile) { if (person.is_active !== false) skipped.push(`${person.nickname || person.full_name}: no salary profile`); continue }
        // Include staff employed in the pay month, or in the previous month (their last OT/UPL is settled here).
        if (!employedInMonth(profile, monthKey) && !employedInMonth(profile, varMonth)) continue
        if (person.is_active === false && !profile.date_left) { skipped.push(`${person.nickname || person.full_name}: inactive with no date left`); continue }
        const attendanceSummary = summarizeAttendance(attendance.filter((a) => a.staff_id === person.id), { hoursPerDay: Number(profile.working_hours_per_day), holidayDates, month: varMonth, otEligible: profile.layak_ot === true, workHours: companyResult.company })
        const absence = summarizeAbsences({ absences, attendance, leaves, staffId: person.id, month: varMonth, holidayDates, profile })
        const holidayForfeit = forfeitFor(monthData, person.id, varMonth, profile)
        const suspension = suspensionFor(monthData, person.id, varMonth, profile, absence.dates)
        const summary = { ...attendanceSummary, problems: [...attendanceSummary.problems, ...absence.problems, ...suspension.problems], absence, holiday_forfeit: holidayForfeit, suspension, wage_restore: restoreFor(monthData, restoreItems, person.id) }
        // Admin decisions (incl. s60D(2) and s14(2) ticks) are kept on Recalculate; computeItem drops ticks no longer valid.
        const adjustments = keepAdjustments && existing[person.id] ? existing[person.id].inputs.adjustments : defaultAdjustments(summary)
        const pcbYtd = pcbYearToDate(priorItems.filter((p) => p.staff_id === person.id))
        rows.push(computeItem({ runId: run.id, person, profile, month: monthKey, uplDays: countUplDays(leaves, person.id, varMonth), absentDays: absence.days, summary, adjustments, pcbYtd }).row)
      }
      const meal = allocateMealBenefit(run.meal_cost, rows.map((r) => ({ staff_id: r.staff_id, days_worked: r.attendance_summary?.days_worked })))
      for (const r of rows) r.meal_benefit = meal[r.staff_id] || 0
      if (pendingDrafts.length) skipped.push(`PCB year-to-date ignores unfinalised earlier months (${pendingDrafts.join(', ')}); finalise them in order`)
      const staleIds = Object.values(existing).filter((i) => !rows.some((r) => r.staff_id === i.staff_id)).map((i) => i.id)
      if (staleIds.length) { const { error: delError } = await supabase.from('payroll_items').delete().in('id', staleIds); if (delError) throw new Error(delError.message) }
      if (rows.length) { const { error: upError } = await supabase.from('payroll_items').upsert(rows, { onConflict: 'run_id,staff_id' }); if (upError) throw new Error(upError.message) }
      setNotice(`${rows.length} staff calculated.${skipped.length ? ` Skipped: ${skipped.join('; ')}.` : ''}`)
      await loadItems(run)
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }

  async function createRun() {
    setError(''); setNotice('')
    const { period } = monthRange(month)
    if (runs.some((r) => r.period === period)) { setSelectedId(runs.find((r) => r.period === period).id); setError(`A run for ${monthLabel(period)} already exists.`); return }
    setBusy('Creating…')
    const { data, error: createError } = await supabase.from('payroll_runs').insert({ period, pay_date: defaultPayDate(month) }).select().single()
    setBusy('')
    if (createError) { setError(createError.message); return }
    await loadRuns(data.id)
    await generate(data, false)
  }

  async function finalise() {
    if (!context.loaded) { setError('Attendance, leave and ABSENT data for this run did not load. Reload the page before finalising.'); return }
    if (absenceChanges.length) { setError('ABSENT records changed since this run was calculated. Click Recalculate before finalising.'); return }
    if (forfeitChanges.length) { setError('Possible s60D(2) holiday pay forfeits changed since this run was calculated. Click Recalculate before finalising.'); return }
    if (suspensionChanges.length) { setError('Suspensions or wages restored (HR) changed since this run was calculated. Click Recalculate before finalising.'); return }
    const blocked = items.filter((i) => i.blocked)
    if (blocked.length) { setError(`${blocked.length} payslip(s) are blocked. Fix them before finalising.`); return }
    const unverified = context.holidays.filter((h) => !h.verified)
    const extra = unverified.length ? `\n\nWarning: ${unverified.length} unverified public holiday(s) in the OT/UPL/ABSENT month.` : ''
    if (!window.confirm(`Finalise payroll for ${monthLabel(selected.period)}? It will be locked and cannot be edited.${extra}`)) return
    setBusy('Finalising…')
    const { error: finError } = await supabase.from('payroll_runs').update({ status: 'finalised' }).eq('id', selected.id)
    setBusy('')
    if (finError) { setError(finError.message); return }
    setNotice('Payroll finalised and locked.'); loadRuns(selected.id)
  }

  async function savePayDate(value) {
    if (!value || value === selected.pay_date) return
    setError('')
    const { error: payError } = await supabase.from('payroll_runs').update({ pay_date: value }).eq('id', selected.id)
    if (payError) { setError(payError.message); return }
    setNotice(`Pay date set to ${formatDay(value)}.`); loadRuns(selected.id)
  }

  async function saveMealCost(raw) {
    const value = String(raw ?? '').trim() === '' ? null : Number(raw)
    if (value !== null && (!Number.isFinite(value) || value < 0)) { setError('Meal cost must be a positive amount or blank.'); return }
    const rounded = value === null ? null : Math.round((value + Number.EPSILON) * 100) / 100
    if (rounded === (selected.meal_cost === null || selected.meal_cost === undefined ? null : Number(selected.meal_cost))) return
    setError(''); setBusy('Saving meal cost…')
    try {
      const { error: runError } = await supabase.from('payroll_runs').update({ meal_cost: rounded }).eq('id', selected.id)
      if (runError) throw new Error(runError.message)
      const meal = allocateMealBenefit(rounded, items.map((i) => ({ staff_id: i.staff_id, days_worked: i.attendance_summary?.days_worked })))
      for (const i of items) {
        const next = meal[i.staff_id] || 0
        if (Number(i.meal_benefit || 0) === next) continue
        const { error: itemError } = await supabase.from('payroll_items').update({ meal_benefit: next }).eq('id', i.id)
        if (itemError) throw new Error(itemError.message)
      }
      setNotice(rounded === null ? 'Meal cost cleared.' : `Meal cost ${rm(rounded)} shared by days worked.`)
      await loadRuns(selected.id)
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }

  async function deleteDraft() {
    if (!window.confirm(`Delete the draft payroll for ${monthLabel(selected.period)}?`)) return
    const { error: delError } = await supabase.from('payroll_runs').delete().eq('id', selected.id)
    if (delError) { setError(delError.message); return }
    setSelectedId(null); setItems([]); loadRuns(null)
  }

  const totals = items.reduce((t, i) => ({ gross: t.gross + Number(i.gross_pay), ded: t.ded + Number(i.total_deductions), net: t.net + Number(i.net_pay), employer: t.employer + Number(i.employer_epf) + Number(i.employer_socso) + Number(i.employer_eis), meal: t.meal + Number(i.meal_benefit || 0) }), { gross: 0, ded: 0, net: 0, employer: 0, meal: 0 })
  const locked = selected?.status === 'finalised'
  // ABSENT changed in the workshop after this run was calculated (draft) or finalised (locked).
  // Finalised items calculated before ABSENT was supported have no stored `absence` and are not compared;
  // such draft items are compared with no ABSENT (Review/Recalculate would now deduct them).
  const nameOf = (staffId) => people[staffId]?.nickname || people[staffId]?.full_name || '—'
  const absenceChanges = items.flatMap((item) => {
    const stored = item.attendance_summary?.absence || (selected?.status === 'finalised' ? null : { dates: [] })
    const current = context.absence?.[item.staff_id]
    if (!stored || !current) return []
    return dateChanges(nameOf(item.staff_id), stored.dates || [], current.dates, 'now ABSENT', 'no longer ABSENT')
  })
  // Same idea for s60D(2) flags (they also depend on ABSENT in the next/previous month). Items calculated before
  // this feature have no stored flags: finalised ones are not compared, draft ones are compared with none.
  const forfeitChanges = items.flatMap((item) => {
    const stored = item.attendance_summary?.holiday_forfeit || (selected?.status === 'finalised' ? null : { dates: [] })
    const current = context.forfeit?.[item.staff_id]
    if (!stored || !current) return []
    return dateChanges(nameOf(item.staff_id), stored.dates || [], current.dates, 'possible holiday pay forfeit (s60D(2))', 'no longer a possible forfeit')
  })
  // s14 suspension / s14(2) pay-back changed in HR after calculation. Items calculated before this feature have no
  // stored `suspension`: finalised ones are not compared, draft ones are compared with none.
  const suspensionChanges = items.flatMap((item) => {
    const stored = item.attendance_summary?.suspension || (locked ? null : { signature: '' })
    const current = context.suspension?.[item.staff_id]
    const out = []
    if (stored && current && (stored.signature || '') !== current.signature) out.push(`${nameOf(item.staff_id)}: suspension days ${locked ? 'changed after finalise' : 'changed'} (now ${current.lines.reduce((n, l) => n + l.days, 0)} day(s))`)
    if (!locked) {
      const storedRestore = (item.attendance_summary?.wage_restore || []).map((r) => `${r.case_id}:${r.amount}`).join(',')
      const currentRestore = (context.restore?.[item.staff_id] || []).map((r) => `${r.case_id}:${r.amount}`).join(',')
      if (context.loaded && storedRestore !== currentRestore) out.push(`${nameOf(item.staff_id)}: withheld suspension wages to pay back (s14(2)) changed`)
    }
    return out
  })
  // s14(2) pay-back offered but not ticked yet on the stored payslip.
  const restoreWaiting = items.filter((item) => {
    const ticked = new Set(item.inputs?.adjustments?.gantung_dipulang || [])
    return (context.restore?.[item.staff_id] || []).some((r) => !ticked.has(r.case_id))
  }).map((item) => nameOf(item.staff_id))
  const sorted = [...items].sort((a, b) => String(people[a.staff_id]?.nickname || '').localeCompare(String(people[b.staff_id]?.nickname || '')))

  return <div className="grid gap-5">
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-4"><div><h2 className="text-xl font-black text-white">Payroll runs</h2><p className="mt-1 text-sm text-slate-500">Paid on the 28th: basic salary for the pay month, with OT, Sunday, public holiday, UPL, unpaid absence (ABSENT) and suspension (HR) from the month before. Review, then finalise.</p></div>
        <div className="flex flex-wrap items-end gap-2"><Field label="Month"><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field><Button disabled={Boolean(busy) || !month} onClick={createRun}><Calculator size={16} /> Create draft</Button></div></div>
      {runs.length > 0 && <div className="mt-5 flex flex-wrap gap-2">{runs.map((r) => <button key={r.id} onClick={() => setSelectedId(r.id)} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold ${r.id === selectedId ? 'bg-electric text-ink' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}>{monthLabel(r.period)} {r.status === 'finalised' && <Lock size={13} />}</button>)}</div>}
      {busy && <div className="mt-4 text-sm text-electric">{busy}</div>}
      {error && <div className="mt-4 rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
      {notice && <div className="mt-4 rounded-2xl border border-lime/20 bg-lime/10 p-3 text-sm text-lime">{notice}</div>}
    </Card>

    {!selected ? <Card><Empty icon={Calculator} title="No payroll run selected" text="Pick a month and create a draft run." /></Card> : <Card>
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><h2 className="text-xl font-black text-white">{monthLabel(selected.period)}</h2><Badge tone={locked ? 'green' : 'amber'}>{locked ? 'Finalised' : 'Draft'}</Badge></div>
        {!locked && <div className="flex flex-wrap gap-2"><Button variant="secondary" disabled={Boolean(busy)} onClick={() => generate(selected, true)}><RefreshCw size={15} /> Recalculate</Button><Button variant="danger" disabled={Boolean(busy)} onClick={deleteDraft}><Trash2 size={15} /> Delete draft</Button><Button disabled={Boolean(busy) || !items.length} onClick={finalise}><Lock size={15} /> Finalise</Button></div>}</div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-white/[.04] p-4 text-sm"><div className="text-xs font-bold uppercase tracking-wide text-slate-500">Pay date</div>{locked ? <div className="mt-2 font-black text-white">{formatDay(selected.pay_date)}</div> : <Input type="date" className="mt-2" defaultValue={selected.pay_date} key={selected.pay_date} onBlur={(e) => savePayDate(e.target.value)} />}
          {(dayOfWeek(selected.pay_date) === REST_DAY || payDayHoliday) && <div className="mt-2 text-xs text-ember">{payDayHoliday ? `${payDayHoliday} (public holiday)` : 'Falls on a Sunday'}: consider paying on the working day before.</div>}</div>
        <div className="rounded-2xl bg-white/[.04] p-4 text-sm"><div className="text-xs font-bold uppercase tracking-wide text-slate-500">Basic salary for</div><div className="mt-2 font-black text-white">{monthLabel(selected.period)}</div><div className="mt-1 text-xs text-slate-400">OT, Sunday, public holiday, UPL and ABSENT from <b className="text-slate-200">{monthLabel(`${variablesMonthOf(selected)}-01`)}</b></div></div>
        <div className="rounded-2xl bg-white/[.04] p-4 text-sm"><div className="text-xs font-bold uppercase tracking-wide text-slate-500">Staff meal cost this month (RM)</div>{locked ? <div className="mt-2 font-black text-white">{selected.meal_cost === null || selected.meal_cost === undefined ? '—' : rm(selected.meal_cost)}</div> : <Input type="number" min="0" step="0.01" className="mt-2" placeholder="Optional" defaultValue={selected.meal_cost ?? ''} key={`meal-${selected.id}-${selected.meal_cost}`} onBlur={(e) => saveMealCost(e.target.value)} />}
          <div className="mt-2 text-xs text-slate-400">Shared by days worked, rounded to RM. Shown on payslips as information only: not in gross, net, EPF, SOCSO, EIS or PCB.{totals.meal > 0 && <> Allocated: <b className="text-slate-200">{rm(totals.meal)}</b></>}</div>
          {!locked && gxMealOut > 0 && Number(selected.meal_cost ?? -1) !== gxMealOut && <Button variant="secondary" className="mt-2 w-full" disabled={Boolean(busy)} onClick={() => saveMealCost(gxMealOut)}>Use GXBank total ({monthLabel(`${variablesMonthOf(selected)}-01`)}): {rm(gxMealOut)}</Button>}</div>
      </div>
      {context.holidays.some((h) => !h.verified) && <div className="mt-4 flex gap-2 rounded-2xl border border-ember/20 bg-ember/10 p-3 text-sm text-ember"><AlertTriangle size={16} className="mt-0.5 shrink-0" />The OT/UPL month has unverified public holidays: {context.holidays.filter((h) => !h.verified).map((h) => `${h.name} (${h.holiday_date})`).join(', ')}.</div>}
      {suspensionChanges.length > 0 && <div className="mt-4 flex gap-2 rounded-2xl border border-ember/20 bg-ember/10 p-3 text-sm text-ember"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div><b>HR suspension records changed {locked ? 'after this run was finalised' : 'since this run was calculated'}:</b><ul className="mt-1 list-disc pl-4">{suspensionChanges.map((c) => <li key={c}>{c}</li>)}</ul>{locked ? 'This run is locked. Make the adjustment in next month\'s run.' : 'Click Recalculate to apply them.'}</div></div>}
      {!locked && restoreWaiting.length > 0 && <div className="mt-4 flex gap-2 rounded-2xl border border-lime/20 bg-lime/10 p-3 text-sm text-lime"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div>Withheld inquiry-suspension wages are waiting to be paid back (s14(2)) for: {restoreWaiting.join(', ')}. Open Review and tick them (unticked = not paid this month).</div></div>}
      {forfeitChanges.length > 0 && <div className="mt-4 flex gap-2 rounded-2xl border border-ember/20 bg-ember/10 p-3 text-sm text-ember"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div><b>Possible s60D(2) holiday pay forfeits changed {locked ? 'after this run was finalised' : 'since this run was calculated'}:</b><ul className="mt-1 list-disc pl-4">{forfeitChanges.map((c) => <li key={c}>{c}</li>)}</ul>{locked ? 'This run is locked. Make any adjustment in next month\'s run.' : 'Click Recalculate, then review the ticks.'}</div></div>}
      {absenceChanges.length > 0 && <div className="mt-4 flex gap-2 rounded-2xl border border-ember/20 bg-ember/10 p-3 text-sm text-ember"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><div><b>ABSENT records changed {locked ? 'after this run was finalised' : 'since this run was calculated'}:</b><ul className="mt-1 list-disc pl-4">{absenceChanges.map((c) => <li key={c}>{c}</li>)}</ul>{locked ? 'This run is locked. Make the adjustment in next month\'s run.' : 'Click Recalculate to apply them.'}</div></div>}
      <div className="mt-5 grid gap-4 sm:grid-cols-4">{[['Gross pay', totals.gross], ['Employee deductions', totals.ded], ['Net pay', totals.net], ['Employer EPF/SOCSO/EIS', totals.employer]].map(([label, value]) => <div key={label} className="rounded-2xl bg-white/[.04] p-4"><div className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</div><div className="mt-2 text-xl font-black text-white">{rm(value)}</div></div>)}</div>
      <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[820px] text-left text-sm"><thead className="border-b border-white/10 text-xs uppercase tracking-wide text-slate-500"><tr><th className="pb-3">Staff</th><th className="pb-3">Days</th><th className="pb-3">OT</th><th className="pb-3">Meal (info)</th><th className="pb-3 text-right">Gross</th><th className="pb-3 text-right">Deductions</th><th className="pb-3 text-right">Net pay</th><th className="pb-3">Status</th><th className="pb-3 text-right">Action</th></tr></thead>
        <tbody className="divide-y divide-white/5">{sorted.map((item) => {
          const person = people[item.staff_id] || {}
          const ot = Number(item.result?.pendapatan?.ot_hari_biasa || 0) + Number(item.result?.pendapatan?.ot_hari_rehat_dan_cuti_umum || 0)
          const realWarnings = (item.warnings || []).filter((w) => !w.startsWith('PCB ialah ANGGARAN') && !w.startsWith('Jadual PERKESO/SIP rasmi'))
          return <tr key={item.id}><td className="py-3"><div className="font-bold text-white">{person.nickname || person.full_name || '—'}</div>{item.inputs?.adjustments?.catatan && <div className="text-xs text-slate-500">{item.inputs.adjustments.catatan}</div>}{item.attendance_summary?.absence?.days > 0 && <div className="text-xs text-slate-400">Unpaid absence: {item.attendance_summary.absence.days} day(s)</div>}{Number(item.result?.pendapatan?.tolak_gantung || 0) > 0 && <div className="text-xs text-slate-400">Suspension (s14): −{rm(item.result.pendapatan.tolak_gantung)}</div>}{Number(item.result?.pendapatan?.pulangan_gantung || 0) > 0 && <div className="text-xs text-lime">Wages restored (s14(2)): +{rm(item.result.pendapatan.pulangan_gantung)}</div>}{(item.attendance_summary?.absence?.awol || []).map((a) => <div key={a.from} className="text-xs font-bold text-red-300">{a.warning}</div>)}{item.attendance_summary?.holiday_forfeit?.flags?.length > 0 && <div className="text-xs text-ember">Possible holiday pay forfeit (s60D(2)): {item.attendance_summary.holiday_forfeit.flags.length} holiday(s){Number(item.result?.pendapatan?.hari_cuti_umum_hilang || 0) > 0 ? `, ${Number(item.result.pendapatan.hari_cuti_umum_hilang)} forfeited` : ', paid'}</div>}</td><td className="py-3 text-slate-300">{item.attendance_summary?.days_worked ?? 0}</td><td className="py-3 text-slate-300">{rm(ot)}</td><td className="py-3 text-slate-400">{Number(item.meal_benefit) > 0 ? rm(item.meal_benefit) : '—'}</td><td className="py-3 text-right text-white">{rm(item.gross_pay)}</td><td className="py-3 text-right text-slate-300">{rm(item.total_deductions)}</td><td className="py-3 text-right font-black text-white">{rm(item.net_pay)}</td>
            <td className="py-3">{item.blocked ? <Badge tone="red">Blocked</Badge> : realWarnings.length || item.attendance_summary?.problems?.length || item.attendance_summary?.absence?.awol?.length || item.attendance_summary?.holiday_forfeit?.flags?.length ? <Badge tone="amber">Check</Badge> : <Badge tone="green">OK</Badge>}</td>
            <td className="py-3 text-right"><Button variant="secondary" className="min-h-9" onClick={() => setEditing(item)}><Pencil size={14} /> {locked ? 'View' : 'Review'}</Button></td></tr>
        })}</tbody></table>
        {!items.length && <Empty icon={Calculator} title="No payslips yet" text="Click Recalculate to compute this month." />}</div>
      <p className="mt-4 text-xs text-slate-500">PCB follows the LHDN 2026 computerised method using year-to-date from earlier finalised months this year (no TP1 reliefs, zakat or previous-employer TP3 data yet). PERKESO/SIP use the official perkeso.gov.my tables (pending your confirmation). Pay by the 7th of next month (s.19 Employment Act 1955).</p>
    </Card>}

    {selected && items.length > 0 && <Card>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-black text-white">Payslips & reports</h2><p className="mt-1 text-sm text-slate-500">{locked ? 'Finalised figures.' : 'DRAFT figures: finalise before paying or submitting.'} CSV files are summaries for checking and keying into the KWSP, PERKESO and LHDN portals, not their official upload formats.</p></div>
        <Button onClick={() => { const r = printPayslips(sorted.filter((i) => profiles[i.staff_id]).map((item) => ({ item, person: people[item.staff_id] || {}, profile: profiles[item.staff_id] })), selected, company); if (r.error) setError(r.error) }}><Printer size={16} /> Print all payslips</Button></div>
      {company && (!company.ssm_no || !company.address) && <div className="mt-4 flex gap-2 rounded-2xl border border-ember/20 bg-ember/10 p-3 text-sm text-ember"><AlertTriangle size={16} className="mt-0.5 shrink-0" />Company SSM no. or address is not set. Add them under Company so they appear on payslips.</div>}
      <div className="mt-5 flex flex-wrap gap-2">{Object.entries(REPORTS).map(([key, report]) => <Button key={key} variant="secondary" onClick={() => downloadCsv(`${selected.period.slice(0, 7)}-${key}${locked ? '' : '-DRAFT'}.csv`, report.build(items, people, profiles))}><Download size={15} /> {report.label}</Button>)}</div>
    </Card>}

    {editing && selected && profiles[editing.staff_id] && <ItemEditor item={editing} person={people[editing.staff_id] || {}} profile={profiles[editing.staff_id]} run={selected} uplDays={context.upl[editing.staff_id] || 0} currentAbsence={context.absence?.[editing.staff_id]} currentForfeit={context.forfeit?.[editing.staff_id]} currentSuspension={context.suspension?.[editing.staff_id]} currentRestore={context.restore?.[editing.staff_id]} dataLoaded={context.loaded} company={company} onClose={() => setEditing(null)} onSaved={(row) => { setItems((prev) => prev.map((i) => (i.id === row.id ? row : i))); setEditing(null); setNotice('Payslip updated.') }} />}
  </div>
}
