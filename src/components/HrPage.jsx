import { useState } from 'react'
import { Briefcase, ClipboardList, FileText, Gavel, History } from 'lucide-react'
import HrContracts from './HrContracts'
import HrDiscipline from './HrDiscipline'
import HrDocuments from './HrDocuments'
import HrAudit from './HrAudit'
import HrJobTemplates from './HrJobTemplates'

const TABS = [
  { id: 'contracts', label: 'Contracts', icon: Briefcase },
  { id: 'discipline', label: 'Discipline', icon: Gavel },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'templates', label: 'Job templates', icon: ClipboardList },
  { id: 'audit', label: 'Audit log', icon: History },
]

export default function HrPage({ staff, profiles }) {
  const [tab, setTab] = useState('contracts')
  return <div className="grid gap-5">
    <div className="flex gap-2 overflow-x-auto">{TABS.map((t) => <button key={t.id} onClick={() => setTab(t.id)} className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold transition ${tab === t.id ? 'bg-white text-ink' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}><t.icon size={15} /> {t.label}</button>)}</div>
    {tab === 'contracts' && <HrContracts staff={staff} profiles={profiles} />}
    {tab === 'discipline' && <HrDiscipline staff={staff} profiles={profiles} />}
    {tab === 'documents' && <HrDocuments staff={staff} />}
    {tab === 'templates' && <HrJobTemplates />}
    {tab === 'audit' && <HrAudit staff={staff} />}
  </div>
}
