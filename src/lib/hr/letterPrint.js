// Printable HR letter: opens a print-ready window (browser "Save as PDF" for a PDF). Prints the text exactly as saved
// in payroll_hr_letters.body; it never re-renders a saved letter from today's record.
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** Letterhead from payroll_company only: name, SSM no., address, phone, email. Missing values are left out. */
export function letterheadHtml(company = {}) {
  const contact = [company.phone ? `Tel: ${escapeHtml(company.phone)}` : '', company.email ? `E-mel / Email: ${escapeHtml(company.email)}` : ''].filter(Boolean).join(' | ')
  return `<header><div class="co">${escapeHtml(company.company_name)}${company.ssm_no ? ` <span class="ssm">(${escapeHtml(company.ssm_no)})</span>` : ''}</div>
    ${company.address ? `<div class="muted">${escapeHtml(company.address).replace(/\r?\n/g, '<br>')}</div>` : ''}
    ${contact ? `<div class="muted">${contact}</div>` : ''}</header>`
}

const STYLE = `
  * { box-sizing: border-box; } body { margin: 0; font: 12.5px/1.55 "Times New Roman", Georgia, serif; color: #111; background: #fff; }
  .letter { width: 180mm; margin: 0 auto; padding: 12mm 0; }
  header { text-align: center; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 16px; }
  .co { font-size: 18px; font-weight: 700; letter-spacing: .02em; } .ssm { font-size: 12px; font-weight: 400; } .muted { color: #333; font-size: 11.5px; }
  .body { white-space: pre-wrap; word-wrap: break-word; }
  .draft { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 72px; color: rgba(200,0,0,.15); transform: rotate(-25deg); pointer-events: none; }
  @media print { @page { size: A4; margin: 15mm; } .letter { padding: 0; } }
`

/** Opens the print window for one saved letter ({ ref_no, body, subject }). */
export function printLetter(letter, company) {
  const win = window.open('', '_blank')
  if (!win) return { error: 'Pop-up blocked. Allow pop-ups for this site to print letters.' }
  win.document.open()
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(`${letter.ref_no} ${letter.subject}`)}</title><style>${STYLE}</style></head><body>${letter.voided_at ? '<div class="draft">VOID</div>' : ''}<section class="letter">${letterheadHtml(company)}<div class="body">${escapeHtml(letter.body)}</div></section><script>window.onload = () => { window.focus(); window.print() }<\/script></body></html>`)
  win.document.close()
  return {}
}
