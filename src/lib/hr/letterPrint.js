// Printable HR letter: opens a print-ready window (browser "Save as PDF" for a PDF). Prints the text exactly as saved
// in payroll_hr_letters.body; it never re-renders a saved letter from today's record.
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** Letterhead: company logo (public/letterhead-logo.png) + payroll_company name, SSM no., address, phone, email.
 * Missing values are left out. logoUrl must be absolute: the print window is about:blank. */
export function letterheadHtml(company = {}, logoUrl = '') {
  const contact = [company.phone ? `Tel: ${escapeHtml(company.phone)}` : '', company.email ? escapeHtml(company.email) : ''].filter(Boolean).join(' &middot; ')
  return `<header>${logoUrl ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="">` : ''}<div class="lh-text">
    <div class="co">${escapeHtml(company.company_name)}${company.ssm_no ? ` <span class="ssm">(${escapeHtml(company.ssm_no)})</span>` : ''}</div>
    ${company.address ? `<div class="muted">${escapeHtml(company.address).replace(/\r?\n/g, '<br>')}</div>` : ''}
    ${contact ? `<div class="muted">${contact}</div>` : ''}</div></header><div class="rule"></div>`
}

const STYLE = `
  * { box-sizing: border-box; } body { margin: 0; font: 12.5px/1.55 "Times New Roman", Georgia, serif; color: #111; background: #fff; }
  .letter { width: 180mm; margin: 0 auto; padding: 12mm 0; }
  header { display: flex; align-items: center; gap: 6mm; padding-bottom: 6px; font-family: Arial, Helvetica, sans-serif; }
  .logo { width: 52mm; height: auto; flex: none; }
  .lh-text { flex: 1; text-align: right; }
  .co { font-size: 15px; font-weight: 800; color: #12245a; letter-spacing: .03em; text-transform: uppercase; }
  .ssm { font-size: 10.5px; font-weight: 400; color: #555; text-transform: none; letter-spacing: 0; }
  .muted { color: #333; font-size: 10.5px; line-height: 1.45; }
  .rule { border-top: 3px solid #12245a; border-bottom: 1px solid #9aa7c7; height: 5px; margin-bottom: 16px; }
  .body { white-space: pre-wrap; word-wrap: break-word; }
  .draft { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 72px; color: rgba(200,0,0,.15); transform: rotate(-25deg); pointer-events: none; }
  @media print { @page { size: A4; margin: 15mm; } .letter { padding: 0; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
`

/** Opens the print window for one saved letter ({ ref_no, body, subject }). */
export function printLetter(letter, company) {
  const win = window.open('', '_blank')
  if (!win) return { error: 'Pop-up blocked. Allow pop-ups for this site to print letters.' }
  win.document.open()
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(`${letter.ref_no} ${letter.subject}`)}</title><style>${STYLE}</style></head><body>${letter.voided_at ? '<div class="draft">VOID</div>' : ''}<section class="letter">${letterheadHtml(company, `${window.location.origin}/letterhead-logo.png`)}<div class="body">${escapeHtml(letter.body)}</div></section><script>window.onload = () => { window.focus(); window.print() }<\/script></body></html>`)
  win.document.close()
  return {}
}
