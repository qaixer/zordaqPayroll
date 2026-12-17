// CSV reports for a payroll run. These are summaries for checking and for keying into the
// official portals; they are NOT the official upload file formats (KWSP i-Akaun, PERKESO ASSIST, LHDN CP39).
import { kategoriPcb } from './pcb_lhdn.js'

const n2 = (value) => Number(value || 0).toFixed(2)

function toCsv(headers, rows) {
  const cell = (value) => {
    const text = String(value ?? '')
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  // Leading apostrophe keeps IC / account numbers as text in Excel.
  return [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')
}

const asText = (value) => (value ? `'${value}` : '')

function lines(items, people, profiles) {
  return [...items]
    .map((item) => ({ item, person: people[item.staff_id] || {}, profile: profiles[item.staff_id] || {} }))
    .sort((a, b) => String(a.person.full_name || '').localeCompare(String(b.person.full_name || '')))
}

export const REPORTS = {
  summary: {
    label: 'Payroll summary',
    build(items, people, profiles) {
      const headers = ['No', 'Name', 'Employee no', 'Basic', 'UPL deduction', 'Absence deduction', 'Holiday pay forfeited s60D(2)', 'Allowance', 'Bonus/other', 'OT normal', 'Rest day/PH pay', 'Gross', 'EPF (employee)', 'SOCSO (employee)', 'EIS (employee)', 'PCB', 'Other deductions', 'Total deductions', 'Net pay', 'EPF (employer)', 'SOCSO (employer)', 'EIS (employer)']
      const rows = lines(items, people, profiles).map(({ item, person, profile }, i) => {
        const r = item.result || {}; const p = r.pendapatan || {}; const d = r.potongan_pekerja || {}; const m = r.caruman_majikan || {}
        return [i + 1, person.full_name, profile.employee_no, n2(p.gaji_pokok), n2(p.tolak_upl), n2(p.tolak_absent), n2(p.tolak_cuti_umum_hilang), n2(p.elaun_tetap), n2(p.elaun_lain_atau_bonus), n2(p.ot_hari_biasa), n2(p.ot_hari_rehat_dan_cuti_umum), n2(p.gaji_kasar), n2(d.kwsp), n2(d.perkeso), n2(d.sip), n2(d.pcb), n2(d.lain_lain), n2(d.jumlah), n2(r.gaji_bersih), n2(m.kwsp), n2(m.perkeso), n2(m.sip)]
      })
      return toCsv(headers, rows)
    },
  },
  epf: {
    label: 'EPF (KWSP) contributions',
    build(items, people, profiles) {
      const headers = ['No', 'EPF member no', 'IC no', 'Name', 'Wages for EPF', 'Employer share', 'Employee share', 'Total']
      const rows = lines(items, people, profiles).filter(({ item }) => Number(item.result?.potongan_pekerja?.kwsp || 0) > 0).map(({ item, person, profile }, i) => {
        const r = item.result || {}
        return [i + 1, asText(profile.epf_no), asText(profile.ic_no), person.full_name, n2(r.asas_caruman?.kwsp), n2(r.caruman_majikan?.kwsp), n2(r.potongan_pekerja?.kwsp), n2(Number(r.caruman_majikan?.kwsp || 0) + Number(r.potongan_pekerja?.kwsp || 0))]
      })
      return toCsv(headers, rows)
    },
  },
  socso: {
    label: 'SOCSO (PERKESO) & EIS (SIP)',
    build(items, people, profiles) {
      const headers = ['No', 'IC no', 'SOCSO no', 'Name', 'Insured wages', 'Act 4 employer', 'Act 4 employee (invalidity)', 'Act 4 employee (SKBBK)', 'Act 4 total', 'EIS employer', 'EIS employee', 'EIS total']
      const rows = lines(items, people, profiles).filter(({ item }) => Number(item.result?.potongan_pekerja?.perkeso || 0) + Number(item.result?.potongan_pekerja?.sip || 0) > 0).map(({ item, person, profile }, i) => {
        const r = item.result || {}; const d = r.potongan_pekerja || {}; const m = r.caruman_majikan || {}
        return [i + 1, asText(profile.ic_no), asText(profile.socso_no), person.full_name, n2(r.asas_caruman?.perkeso_sip), n2(m.perkeso), n2(d.perkeso_keilatan), n2(d.perkeso_skbbk), n2(Number(m.perkeso || 0) + Number(d.perkeso || 0)), n2(m.sip), n2(d.sip), n2(Number(m.sip || 0) + Number(d.sip || 0))]
      })
      return toCsv(headers, rows)
    },
  },
  pcb: {
    label: 'PCB / MTD (CP39 summary)',
    build(items, people, profiles) {
      const headers = ['No', 'Income tax no', 'IC no', 'Name', 'PCB category', 'Children', 'Gross remuneration', 'EPF (employee)', 'PCB normal', 'PCB additional', 'PCB total']
      const rows = lines(items, people, profiles).map(({ item, person, profile }, i) => {
        const r = item.result || {}; const b = r.pcb_butiran || {}
        const category = b.kategori ?? kategoriPcb(profile.marital_status, profile.spouse_has_income !== false, Number(profile.children_count || 0))
        return [i + 1, asText(profile.tax_no), asText(profile.ic_no), person.full_name, category, b.anak ?? profile.children_count ?? 0, n2(r.pendapatan?.gaji_kasar), n2(r.potongan_pekerja?.kwsp), n2(b.pcb_biasa ?? r.potongan_pekerja?.pcb), n2(b.pcb_tambahan), n2(r.potongan_pekerja?.pcb)]
      })
      return toCsv(headers, rows)
    },
  },
  bank: {
    label: 'Bank salary payment list',
    build(items, people, profiles) {
      const headers = ['No', 'Name', 'Bank', 'Account no', 'Account name', 'Net pay']
      const rows = lines(items, people, profiles).map(({ item, person, profile }, i) => [i + 1, person.full_name, profile.bank_name, asText(profile.bank_account_no), profile.bank_account_name || person.full_name, n2(item.net_pay)])
      return toCsv(headers, rows)
    },
  },
}

/** Triggers a CSV download in the browser (UTF-8 with BOM for Excel). */
export function downloadCsv(filename, csv) {
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
