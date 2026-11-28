import { useEffect, useState } from 'react'
import { AlertCircle, ArrowRight, Banknote, Calculator, FileText, LogOut, ShieldCheck, Users } from 'lucide-react'
import { isSupabaseConfigured, loadAdminProfile, supabase } from './lib/supabase'
import { Badge, Button, Card, Empty, Field, Input, Logo } from './components/ui'

function AuthScreen({ initialError = '', onLogin }) {
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState(initialError)
  const [busy, setBusy] = useState(false)
  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('')
    const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: form.email.trim(), password: form.password })
    if (signInError) { setError(signInError.message); setBusy(false); return }
    const result = await loadAdminProfile(data.user.id)
    if (result.error) { setError(result.error); setBusy(false); return }
    onLogin(result.profile)
  }

  return <main className="grid min-h-screen place-items-center overflow-hidden bg-ink px-4 py-8 text-white">
    <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_15%_15%,rgba(185,239,112,.14),transparent_32%),radial-gradient(circle_at_85%_80%,rgba(124,156,255,.16),transparent_26%)]" />
    <div className="relative grid w-full max-w-5xl overflow-hidden rounded-[2rem] border border-white/10 bg-panel/80 shadow-2xl lg:grid-cols-[1.05fr_.95fr]">
      <div className="hidden min-h-[600px] flex-col justify-between bg-ink p-10 lg:flex">
        <div><Logo /><div className="mt-24 max-w-sm"><p className="mb-4 text-xs font-bold uppercase tracking-[.3em] text-lime">Zordaq payroll</p><h1 className="text-5xl font-black leading-[.98]">Pay right.<br />Every month.</h1><p className="mt-5 text-slate-300">Salary, statutory contributions and payslips for Zordaq Motorsports JB.</p></div></div>
        <div className="flex items-center gap-2 text-xs text-slate-400"><ShieldCheck size={15} className="text-lime" /> Admin only · Separate login from workshop</div>
      </div>
      <div className="p-6 sm:p-10"><div className="mb-8 lg:hidden"><Logo compact /></div><div className="mb-8"><Badge tone="green">PAYROLL · ADMIN ONLY</Badge><h2 className="mt-4 text-3xl font-black">Sign in to payroll.</h2><p className="mt-2 text-sm text-slate-400">Use your admin account. Staff accounts cannot access payroll.</p></div>
        {!isSupabaseConfigured ? <div className="rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.</div> : <form onSubmit={submit} className="grid gap-4">
          <Field label="Email"><Input required type="email" autoComplete="username" value={form.email} onChange={update('email')} placeholder="name@zordaqjb.my" /></Field>
          <Field label="Password"><Input required type="password" autoComplete="current-password" value={form.password} onChange={update('password')} placeholder="••••••••" minLength={6} /></Field>
          {error && <div className="rounded-2xl border border-red-300/20 bg-red-400/10 px-3 py-3 text-sm text-red-100"><AlertCircle className="mr-2 inline" size={15} />{error}</div>}
          <Button disabled={busy} className="mt-2 w-full">{busy ? 'Please wait…' : 'Sign in to payroll'} <ArrowRight size={17} /></Button>
        </form>}
      </div>
    </div>
  </main>
}

const NAV = [
  { id: 'overview', label: 'Overview', icon: Banknote },
  { id: 'staff', label: 'Staff', icon: Users },
  { id: 'runs', label: 'Payroll runs', icon: Calculator, soon: true },
  { id: 'reports', label: 'Reports', icon: FileText, soon: true },
]

function Overview({ staff }) {
  const active = staff.filter((person) => person.role === 'staff' && person.is_active !== false)
  return <div className="grid gap-5">
    <div className="grid gap-4 sm:grid-cols-3">
      <Card><div className="text-xs font-bold uppercase tracking-wide text-slate-500">Active staff</div><div className="mt-2 text-3xl font-black text-white">{active.length}</div><div className="mt-1 text-xs text-slate-500">From workshop profiles</div></Card>
      <Card><div className="text-xs font-bold uppercase tracking-wide text-slate-500">Salary profiles</div><div className="mt-2 text-3xl font-black text-white">—</div><div className="mt-1 text-xs text-slate-500">Phase 2</div></Card>
      <Card><div className="text-xs font-bold uppercase tracking-wide text-slate-500">Last payroll run</div><div className="mt-2 text-3xl font-black text-white">—</div><div className="mt-1 text-xs text-slate-500">Phase 3</div></Card>
    </div>
    <Card><h2 className="text-xl font-black text-white">Setup progress</h2><div className="mt-4 grid gap-2 text-sm">
      {[['Admin-only login on payroll subdomain', true], ['Staff salary profiles (basic, allowances, EPF/SOCSO/tax details)', false], ['Monthly payroll run: OT from attendance, UPL deduction, EPF, SOCSO, EIS', false], ['PCB/MTD, payslip PDF and statutory reports', false]].map(([label, done]) => <div key={label} className="flex items-center gap-3 rounded-2xl bg-white/[.03] p-3"><Badge tone={done ? 'green' : 'neutral'}>{done ? 'Done' : 'Next'}</Badge><span className="text-slate-300">{label}</span></div>)}
    </div></Card>
  </div>
}

function StaffList({ staff }) {
  return <Card><div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-black text-white">Staff</h2><p className="mt-1 text-sm text-slate-500">Read from the shared workshop profiles. Salary details come in phase 2.</p></div><Badge tone="blue">{staff.filter((p) => p.role === 'staff').length} staff</Badge></div>
    <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead className="border-b border-white/10 text-xs uppercase tracking-wide text-slate-500"><tr><th className="pb-3">Name</th><th className="pb-3">Email</th><th className="pb-3">Role</th><th className="pb-3">Status</th></tr></thead>
      <tbody className="divide-y divide-white/5">{staff.map((person) => <tr key={person.id}><td className="py-3"><div className="font-bold text-white">{person.nickname || person.full_name}</div><div className="text-xs text-slate-500">{person.full_name}</div></td><td className="py-3 text-slate-400">{person.email}</td><td className="py-3 capitalize text-slate-300">{person.role}</td><td className="py-3"><Badge tone={person.is_active === false ? 'red' : 'green'}>{person.is_active === false ? 'Inactive' : 'Active'}</Badge></td></tr>)}</tbody></table>
      {!staff.length && <Empty icon={Users} title="No staff found" text="Profiles from the workshop app will appear here." />}</div>
  </Card>
}

function Shell({ admin, onSignOut }) {
  const [active, setActive] = useState('overview')
  const [staff, setStaff] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('profiles').select('id, email, full_name, nickname, role, is_active').order('nickname', { ascending: true })
      .then(({ data, error: loadError }) => { if (loadError) setError(loadError.message); else setStaff(data || []) })
  }, [])

  return <div className="min-h-screen bg-ink text-white">
    <header className="sticky top-0 z-30 border-b border-white/10 bg-ink/90 backdrop-blur"><div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3"><Logo /><div className="flex items-center gap-3"><div className="hidden text-right sm:block"><div className="text-sm font-bold">{admin.nickname || admin.full_name}</div><div className="text-xs text-slate-500">Admin</div></div><Button variant="secondary" onClick={onSignOut}><LogOut size={16} /> <span className="hidden sm:inline">Sign out</span></Button></div></div>
      <nav className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 pb-3">{NAV.map((item) => <button key={item.id} disabled={item.soon} onClick={() => setActive(item.id)} className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${active === item.id ? 'bg-electric text-ink' : 'text-slate-300 hover:bg-white/5'}`}><item.icon size={16} /> {item.label}{item.soon && <span className="text-[10px] uppercase">soon</span>}</button>)}</nav>
    </header>
    <main className="mx-auto max-w-6xl px-4 py-6">
      {error && <div className="mb-5 rounded-2xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-100">{error}</div>}
      {active === 'overview' && <Overview staff={staff} />}
      {active === 'staff' && <StaffList staff={staff} />}
    </main>
  </div>
}

export default function App() {
  const [admin, setAdmin] = useState(null)
  const [checking, setChecking] = useState(isSupabaseConfigured)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    if (!isSupabaseConfigured) return undefined
    let cancelled = false
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) {
        const result = await loadAdminProfile(data.session.user.id)
        if (!cancelled) { if (result.profile) setAdmin(result.profile); else setAuthError(result.error) }
      }
      if (!cancelled) setChecking(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') setAdmin(null) })
    return () => { cancelled = true; listener.subscription.unsubscribe() }
  }, [])

  async function signOut() { await supabase.auth.signOut(); setAdmin(null) }

  if (checking) return <div className="grid min-h-screen place-items-center bg-ink text-sm text-slate-400">Checking access…</div>
  if (!admin) return <AuthScreen initialError={authError} onLogin={setAdmin} />
  return <Shell admin={admin} onSignOut={signOut} />
}
