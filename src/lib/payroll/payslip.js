// Printable payslips: opens a print-ready window; the browser's "Save as PDF" produces the PDF.
import { totalPackage } from './meal.js'
import { forfeitedHolidayDates } from './month.js'
export const COMPANY_NAME = 'Zordaq Motorsports JB'

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const rm = (value) => `RM ${Number(value || 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const mask = (value, keep = 4) => (value ? `${'•'.repeat(Math.max(0, String(value).length - keep))}${String(value).slice(-keep)}` : '—')
export const periodLabel = (period) => new Date(`${period}T00:00:00Z`).toLocaleDateString('en-MY', { month: 'long', year: 'numeric', timeZone: 'UTC' })

function companyHeader(companyInput) {
  const company = companyInput || {}
  const name = company.company_name || COMPANY_NAME
  const lines = [
    company.ssm_no ? `SSM: ${escapeHtml(company.ssm_no)}` : '',
    company.address ? escapeHtml(company.address).replace(/\r?\n/g, '<br>') : '',
    [company.phone, company.email].filter(Boolean).map(escapeHtml).join(' · '),
  ].filter(Boolean)
  return `<div class="co">${escapeHtml(name)}</div>${lines.map((l) => `<div class="muted small">${l}</div>`).join('')}`
}

const shortDay = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayLabel = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
function previousPeriod(period) {
  const d = new Date(`${period}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() - 1)
  return d.toISOString().slice(0, 10)
}

export function payslipHtml({ item, person, profile, period, payDate, company }) {
  const r = item.result || {}
  const p = r.pendapatan || {}
  const d = r.potongan_pekerja || {}
  const m = r.caruman_majikan || {}
  const absence = item.attendance_summary?.absence
  const absenceLabel = absence?.days ? `Less: unpaid absence (${absence.days} day(s): ${absence.dates.map(shortDay).join(', ')})` : 'Less: unpaid absence'
  const forfeited = forfeitedHolidayDates(item.inputs?.adjustments, item.attendance_summary?.holiday_forfeit?.dates)
  const forfeitDays = Number(p.hari_cuti_umum_hilang || forfeited.length || 0)
  const forfeitLabel = `Less: holiday pay forfeited – s60D(2) (${forfeitDays} day(s)${forfeited.length ? `: ${forfeited.map(shortDay).join(', ')}` : ''})`
  const earnings = [
    ['Basic salary', p.gaji_pokok],
    ['Less: unpaid leave (UPL)', p.tolak_upl ? -p.tolak_upl : 0],
    [absenceLabel, p.tolak_absent ? -p.tolak_absent : 0],
    [forfeitLabel, p.tolak_cuti_umum_hilang ? -p.tolak_cuti_umum_hilang : 0],
    ...(p.tolak_gantung_butiran || []).map((g) => [`Less: suspension – s14 (${Number(g.hari)} day(s) at ${Number(g.peratus_bayar)}% pay)`, -g.jumlah]),
    ['Less: days not employed', p.tolak_masuk_keluar ? -p.tolak_masuk_keluar : 0],
    ['Fixed allowance', p.elaun_tetap],
    ['Bonus / other allowance', p.elaun_lain_atau_bonus],
    ['Overtime (normal days)', p.ot_hari_biasa],
    ['Rest day / public holiday pay', p.ot_hari_rehat_dan_cuti_umum],
    ['Annual leave encashment', p.encashment_cuti_tahunan],
    ['Wages restored – s14(2) (withheld during inquiry suspension)', p.pulangan_gantung],
  ].filter(([, v]) => Number(v || 0) !== 0)
  const deductions = [
    ['EPF (KWSP)', d.kwsp],
    ['SOCSO (PERKESO)', d.perkeso],
    ['EIS (SIP)', d.sip],
    ['PCB / MTD', d.pcb],
    ['Other deductions', d.lain_lain],
  ].filter(([, v]) => Number(v || 0) !== 0)
  const row = ([label, value]) => `<tr><td>${escapeHtml(label)}</td><td class="num">${rm(value)}</td></tr>`
  const summary = item.attendance_summary || {}
  const meal = Number(item.meal_benefit || 0)
  // Information only: not part of gross pay, net pay or any statutory contribution.
  const benefits = meal > 0 ? `<table class="list benefits"><thead><tr><th colspan="2">Other benefits (information only)</th></tr></thead><tbody>${row(['Lunch meal benefit (non-taxable)', meal])}</tbody><tfoot><tr><td>Total package this month (gross pay + meal benefit)</td><td class="num">${rm(totalPackage({ gross_pay: p.gaji_kasar, meal_benefit: meal }))}</td></tr></tfoot></table>` : ''
  return `<section class="slip">
    <header><div>${companyHeader(company)}</div><div class="right"><div class="tag">CONFIDENTIAL</div><div class="period">Payslip<br><b>${escapeHtml(periodLabel(period))}</b>${payDate ? `<br>Pay date: <b>${escapeHtml(dayLabel(payDate))}</b>` : ''}</div></div></header>
    <table class="info"><tr><th>Name</th><td>${escapeHtml(person.full_name || person.nickname)}</td><th>Employee no.</th><td>${escapeHtml(profile.employee_no || '—')}</td></tr>
      <tr><th>IC / passport</th><td>${escapeHtml(mask(profile.ic_no))}</td><th>EPF no.</th><td>${escapeHtml(profile.epf_no || '—')}</td></tr>
      <tr><th>SOCSO no.</th><td>${escapeHtml(mask(profile.socso_no))}</td><th>Income tax no.</th><td>${escapeHtml(profile.tax_no || '—')}</td></tr>
      <tr><th>Bank</th><td>${escapeHtml(profile.bank_name || '—')} ${escapeHtml(mask(profile.bank_account_no))}</td><th>Days worked</th><td>${escapeHtml(summary.days_worked ?? '—')}</td></tr>
      <tr><th>Basic salary for</th><td>${escapeHtml(periodLabel(period))}</td><th>OT / UPL / absence period</th><td>${escapeHtml(periodLabel(previousPeriod(period)))}</td></tr></table>
    <div class="cols"><table class="list"><thead><tr><th>Earnings</th><th class="num">Amount</th></tr></thead><tbody>${earnings.map(row).join('')}</tbody><tfoot><tr><td>Gross pay</td><td class="num">${rm(p.gaji_kasar)}</td></tr></tfoot></table>
      <table class="list"><thead><tr><th>Deductions</th><th class="num">Amount</th></tr></thead><tbody>${deductions.map(row).join('') || '<tr><td colspan="2" class="muted">None</td></tr>'}</tbody><tfoot><tr><td>Total deductions</td><td class="num">${rm(d.jumlah)}</td></tr></tfoot></table></div>
    <div class="net"><span>NET PAY</span><b>${rm(r.gaji_bersih)}</b></div>
    <table class="list employer"><thead><tr><th colspan="2">Employer contributions (not deducted from pay)</th></tr></thead><tbody>${row(['EPF (KWSP)', m.kwsp])}${row(['SOCSO (PERKESO)', m.perkeso])}${row(['EIS (SIP)', m.sip])}</tbody></table>
    ${benefits}
    <p class="foot">Wages must be paid no later than the 7th day of the following month (Section 19, Employment Act 1955). This is a computer-generated payslip.</p>
  </section>`
}

const STYLE = `
  * { box-sizing: border-box; } body { margin: 0; font: 12px/1.45 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #111; background: #fff; }
  .slip { width: 190mm; margin: 0 auto; padding: 10mm 0; page-break-after: always; } .slip:last-child { page-break-after: auto; }
  header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 10px; }
  .co { font-size: 18px; font-weight: 800; letter-spacing: .02em; } .muted { color: #555; } .small { font-size: 11px; line-height: 1.35; }
  .right { text-align: right; } .period { margin-top: 6px; color: #555; } .period b { color: #111; font-size: 13px; } .tag { border: 1px solid #111; padding: 2px 8px; font-size: 10px; font-weight: 700; letter-spacing: .1em; }
  table { width: 100%; border-collapse: collapse; } .info th { text-align: left; color: #555; font-weight: 600; width: 18%; padding: 3px 4px; } .info td { padding: 3px 4px; width: 32%; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 12px; align-items: start; }
  .list th, .list td { padding: 5px 6px; border-bottom: 1px solid #ddd; text-align: left; } .list thead th { background: #f2f2f2; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; }
  .list tfoot td { font-weight: 800; border-top: 2px solid #111; border-bottom: 0; } .num { text-align: right !important; white-space: nowrap; }
  .net { display: flex; justify-content: space-between; align-items: center; margin: 14px 0; padding: 10px 12px; border: 2px solid #111; font-size: 15px; } .net b { font-size: 20px; }
  .employer, .benefits { margin-top: 6px; } .benefits tfoot td { font-weight: 600; border-top: 1px solid #111; } .foot { margin-top: 14px; font-size: 10px; color: #555; }
  @media print { @page { size: A4; margin: 8mm; } .slip { padding: 0; } }
`

/** Opens a print window with one page per payslip. `entries` = [{ item, person, profile }], `run` = { period, pay_date }. */
export function printPayslips(entries, run, company) {
  const period = run.period
  const payDate = run.pay_date
  const win = window.open('', '_blank')
  if (!win) return { error: 'Pop-up blocked. Allow pop-ups for this site to print payslips.' }
  const title = entries.length === 1 ? `Payslip ${entries[0].person.nickname || entries[0].person.full_name} ${period.slice(0, 7)}` : `Payslips ${period.slice(0, 7)}`
  win.document.open()
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body>${entries.map((e) => payslipHtml({ ...e, period, payDate, company })).join('')}<script>window.onload = () => { window.focus(); window.print() }<\/script></body></html>`)
  win.document.close()
  return {}
}
