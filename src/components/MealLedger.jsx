import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Eye, EyeOff, Mail, Plus, Trash2, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { ledgerAccountTotals, ledgerBalanceUpTo, ledgerMonthRange, ledgerTotals } from '../lib/payroll/meal_ledger.js'
import { Badge, Button, Card, Empty, Field, Input, Select } from './ui'

const rm = (value) => `RM ${Number(value || 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const currentMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit' }).format(new Date())
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date())
const formatDay = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const formatTime = (iso) => new Date(iso).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const TYPE_LABEL = { received: 'Money in', transfer: 'Transfer', payment: 'Payment', other: 'Manual' }
const emptyForm = () => ({ txn_date: today(), direction: 'out', amount: '', counterparty: '', note: '' })

// Every ledger row (only the columns totals need), read in pages of 1000 (the API's row limit).
// Keyset paging on id, so rows added or removed meanwhile cannot shift a page and be counted twice.
async function loadAllRows() {
  const all = []
  let lastId = null
  for (;;) {
    let query = supabase.from('payroll_meal_ledger').select('id, txn_date, direction, amount, excluded').order('id').limit(1000)
    if (lastId) query = query.gt('id', lastId)
    const { data, error } = await query
    if (error) return { data: null, error }
    all.push(...data)
    if (data.length < 1000) return { data: all, error: null }
    lastId = data[data.length - 1].id
  }
}

export default function MealLedger() {
  const [month, setMonth] = useState(currentMonth)
  const [rows, setRows] = useState([])
  const [lastImport, setLastImport] = useState(null)
  const [allRows, setAllRows] = useState([])
  const [allError, setAllError] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // Only the reply for the month on screen is used, so a slow reply for another month is dropped.
  const monthRef = useRef(month)
  monthRef.current = month
  async function load(forMonth = month) {
    if (!forMonth) return
    const { from, to } = ledgerMonthRange(forMonth)
    const [list, latest, everything] = await Promise.all([
      supabase.from('payroll_meal_ledger').select('*').gte('txn_date', from).lte('txn_date', to).order('txn_date', { ascending: false }).order('email_at', { ascending: false, nullsFirst: false }),
      supabase.from('payroll_meal_ledger').select('created_at').eq('source', 'gmail').order('created_at', { ascending: false }).limit(1),
      loadAllRows(),
    ])
    if (monthRef.current !== forMonth) return
    const loadError = list.error || latest.error
    setAllError(everything.error ? everything.error.message : '')
    if (!everything.error) setAllRows(everything.data || [])
    if (loadError) { setError(loadError.message); return }
    setError(''); setRows(list.data || []); setLastImport(latest.data?.[0]?.created_at || null)
  }
  useEffect(() => { load() }, [month])

  const totals = useMemo(() => ledgerTotals(rows), [rows])
  const allTime = useMemo(() => ledgerAccountTotals(allRows), [allRows])
  const monthEndBalance = useMemo(() => (month ? ledgerBalanceUpTo(allRows, ledgerMonthRange(month).to) : 0), [allRows, month])
  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))

  async function add(event) {
    event.preventDefault(); setError('')
    const amount = String(form.amount).trim()
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) { setError('Amount must be more than 0, with up to 2 decimals.'); return }
    if (!form.txn_date) { setError('Date is required.'); return }
    setBusy(true)
    const { error: addError } = await supabase.from('payroll_meal_ledger').insert({
      source: 'manual', txn_date: form.txn_date, direction: form.direction, txn_type: 'other', amount,
      counterparty: form.counterparty.trim() || null, note: form.note.trim() || null,
    })
    setBusy(false)
    if (addError) { setError(addError.message); return }
    const addedMonth = form.txn_date.slice(0, 7)
    setForm(emptyForm())
    if (addedMonth === month) load(); else setMonth(addedMonth)
  }

  async function toggleExcluded(row) {
    const { error: updateError } = await supabase.from('payroll_meal_ledger').update({ excluded: !row.excluded }).eq('id', row.id)
    if (updateError) setError(updateError.message); else load()
  }

  async function remove(row) {
    if (!window.confirm(`Delete this manual entry (${rm(row.amount)}, ${formatDay(row.txn_date)})?`)) return
    const { error: deleteError } = await supabase.from('payroll_meal_ledger').delete().eq('id', row.id)
    if (deleteError) setError(deleteError.message); else load()
  }

  return <div className="grid gap-5">
    <Card>
      <h2 className="text-xl font-black text-white">All time</h2>
      <p className="mt-1 text-sm text-slate-500">Every recorded GXBank transaction, including rows excluded from meal cost. If the account had money before the first record, add it once as a manual Money in entry (note: Opening balance) so the balance matches the GXBank app.</p>
      {allError && <div className="mt-3 rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">All-time totals could not load: {allError}</div>}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-white/[.04] p-4"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500"><ArrowDownLeft size={14} className="text-lime" /> Total money in</div><div className="mt-2 text-2xl font-black text-white">{rm(allTime.moneyIn)}</div></div>
        <div className="rounded-2xl bg-white/[.04] p-4"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500"><ArrowUpRight size={14} className="text-ember" /> Total money out</div><div className="mt-2 text-2xl font-black text-white">{rm(allTime.moneyOut)}</div></div>
        <div className="rounded-2xl border border-electric/30 bg-electric/10 p-4"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-electric"><Wallet size={14} /> Accumulated balance</div><div className={`mt-2 text-2xl font-black ${allTime.net < 0 ? 'text-red-200' : 'text-white'}`}>{rm(allTime.net)}</div></div>
      </div>
    </Card>
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h2 className="text-xl font-black text-white">Meal money</h2><p className="mt-1 text-sm text-slate-500">GXBank account for staff lunch. Alerts from Gmail are added automatically. Money out for a month is offered as the meal cost of the next month's payroll run (same as OT).</p></div>
        <Field label="Month"><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-white/[.04] p-4"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500"><ArrowDownLeft size={14} className="text-lime" /> Money in</div><div className="mt-2 text-2xl font-black text-white">{rm(totals.moneyIn)}</div></div>
        <div className="rounded-2xl bg-white/[.04] p-4"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500"><ArrowUpRight size={14} className="text-ember" /> Money out (meal cost)</div><div className="mt-2 text-2xl font-black text-white">{rm(totals.moneyOut)}</div></div>
        <div className="rounded-2xl bg-white/[.04] p-4"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500"><Wallet size={14} className="text-electric" /> In − out this month</div><div className="mt-2 text-2xl font-black text-white">{rm(totals.net)}</div><div className="mt-1 text-xs text-slate-400">Balance at month end: <b className="text-slate-200">{rm(monthEndBalance)}</b></div></div>
      </div>
      <div className="mt-3 flex items-center gap-2 text-xs text-slate-500"><Mail size={13} /> {lastImport ? `Last Gmail import: ${formatTime(lastImport)}` : 'No Gmail import yet.'}{totals.excludedCount > 0 && ` · ${totals.excludedCount} excluded from totals`}</div>
      {error && <div className="mt-4 rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
    </Card>

    <div className="grid gap-5 lg:grid-cols-[.8fr_1.2fr]">
      <Card className="content-start"><h3 className="text-lg font-black text-white">Add manual entry</h3><p className="mt-1 text-sm text-slate-500">For anything Gmail missed, such as cash.</p>
        <form onSubmit={add} className="mt-4 grid gap-4">
          <Field label="Date"><Input type="date" value={form.txn_date} onChange={update('txn_date')} required /></Field>
          <Field label="Type"><Select value={form.direction} onChange={update('direction')}><option value="out">Money out</option><option value="in">Money in</option></Select></Field>
          <Field label="Amount (RM)"><Input type="number" min="0.01" step="0.01" value={form.amount} onChange={update('amount')} required /></Field>
          <Field label="Paid to / received from"><Input value={form.counterparty} onChange={update('counterparty')} placeholder="Optional" /></Field>
          <Field label="Note"><Input value={form.note} onChange={update('note')} placeholder="Optional" /></Field>
          <Button disabled={busy}><Plus size={16} /> Add entry</Button>
        </form>
      </Card>

      <Card><h3 className="text-lg font-black text-white">Transactions</h3>
        <div className="mt-4 grid gap-2">{rows.map((row) => <div key={row.id} className={`flex items-center gap-3 rounded-2xl bg-white/[.03] p-3 ${row.excluded ? 'opacity-50' : ''}`}>
          {row.direction === 'in' ? <ArrowDownLeft size={18} className="shrink-0 text-lime" /> : <ArrowUpRight size={18} className="shrink-0 text-ember" />}
          <div className="min-w-0 flex-1"><div className="truncate font-semibold text-white">{row.counterparty || '—'}</div><div className="text-xs text-slate-500">{formatDay(row.txn_date)} · {TYPE_LABEL[row.txn_type] || row.txn_type}{row.note ? ` · ${row.note}` : ''}</div></div>
          {row.excluded && <Badge tone="amber">Excluded</Badge>}
          {row.source === 'gmail' && <Badge tone="blue">Gmail</Badge>}
          <div className={`shrink-0 font-black ${row.direction === 'in' ? 'text-lime' : 'text-white'}`}>{row.direction === 'in' ? '+' : '−'}{rm(row.amount)}</div>
          <button onClick={() => toggleExcluded(row)} title={row.excluded ? 'Include in totals' : 'Exclude from totals'} className="rounded-xl p-2 text-slate-400 hover:bg-white/5 hover:text-white">{row.excluded ? <Eye size={16} /> : <EyeOff size={16} />}</button>
          {row.source === 'manual' && <button onClick={() => remove(row)} title="Delete" className="rounded-xl p-2 text-slate-500 hover:bg-white/5 hover:text-red-200"><Trash2 size={16} /></button>}
        </div>)}
          {!rows.length && <Empty icon={Wallet} title="No transactions" text="Nothing recorded for this month yet." />}</div>
      </Card>
    </div>
  </div>
}
