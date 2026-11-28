import { CalendarDays } from 'lucide-react'

export function Button({ children, variant = 'primary', className = '', ...props }) {
  const styles = {
    primary: 'bg-electric text-ink hover:bg-white',
    secondary: 'border border-white/10 bg-white/5 text-white hover:bg-white/10',
    danger: 'border border-red-300/20 bg-red-400/10 text-red-100 hover:bg-red-400/20',
  }
  return <button className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${styles[variant]} ${className}`} {...props}>{children}</button>
}

export function Card({ children, className = '', ...props }) {
  return <section className={`min-w-0 rounded-[1.5rem] border border-white/10 bg-panel/80 p-4 shadow-glow backdrop-blur sm:p-5 ${className}`} {...props}>{children}</section>
}

export function Badge({ children, tone = 'neutral' }) {
  const tones = { neutral: 'bg-white/10 text-slate-200', green: 'bg-lime/15 text-lime', amber: 'bg-ember/15 text-ember', red: 'bg-red-400/15 text-red-200', blue: 'bg-electric/15 text-electric' }
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${tones[tone]}`}>{children}</span>
}

export function Field({ label, children, hint }) {
  return <label className="grid gap-2 text-sm font-medium text-slate-200"><span>{label}</span>{children}{hint && <span className="text-xs font-normal text-slate-500">{hint}</span>}</label>
}

export function Input({ className = '', ...props }) {
  return <input className={`min-h-11 w-full rounded-2xl border border-white/10 bg-ink/60 px-3.5 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-electric/70 focus:ring-2 focus:ring-electric/20 ${className}`} {...props} />
}

export function Select({ children, className = '', ...props }) {
  return <select className={`min-h-11 w-full rounded-2xl border border-white/10 bg-ink/60 px-3.5 text-sm text-white outline-none focus:border-electric/70 ${className}`} {...props}>{children}</select>
}

export function Checkbox({ label, hint, ...props }) {
  return <label className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[.03] p-3 text-sm text-slate-200"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#7c9cff]" {...props} /><span><span className="font-medium">{label}</span>{hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}</span></label>
}

export function Empty({ icon: Icon = CalendarDays, title, text }) {
  return <div className="grid place-items-center rounded-2xl border border-dashed border-white/10 py-10 text-center"><Icon className="mb-3 text-slate-600" size={28} /><div className="font-semibold text-slate-300">{title}</div><div className="mt-1 max-w-xs text-sm text-slate-500">{text}</div></div>
}

export function Logo({ compact = false }) {
  return <div className="flex items-center gap-3">
    <img src={compact ? '/logo-round.png' : '/logo-wide.png'} alt="Zordaq JB" className={compact ? 'h-11 w-11 rounded-full object-cover' : 'h-12 w-32 rounded-xl object-cover object-center'} />
    {!compact && <div className="hidden sm:block"><div className="text-sm font-black tracking-[.18em] text-white">MOTORSPORTS JB</div><div className="text-[10px] uppercase tracking-[.3em] text-lime">Payroll</div></div>}
  </div>
}
