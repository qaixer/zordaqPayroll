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

const SIGN_OFF = /^(Yang benar,|Yours faithfully,)$/
const SIGN_LINE = /^_{10,}$/
const ACK_RULE = /^-{10,}$/
const APPENDIX_RULE = /^={10,}$/
const APPENDIX_INTRO = new Set(['Tugas utama jawatan ini termasuk:', 'The main duties of this position include:'])

function lineHtml(raw, { main, subject }) {
  const text = escapeHtml(raw)
  const t = raw.trim()
  if (t && (t === String(subject || '').trim() || (/[A-Z]{3}/.test(t) && !/[a-z]/.test(t) && t.length <= 120 && !/_{5,}/.test(t)))) return `<strong>${text}</strong>`
  if (main) {
    const m = raw.match(/^(\d+\.\s+)([^:]{2,60}:)/)
    if (m) return `${escapeHtml(m[1])}<strong>${escapeHtml(m[2])}</strong>${escapeHtml(raw.slice(m[0].length))}`
  } else if (/:$/.test(t) && !/^\d/.test(t) && t.length <= 80 && !APPENDIX_INTRO.has(t)) return `<strong>${text}</strong>`
  return text
}

/** Lines -> paragraphs (blank line = new paragraph; each extra blank line = extra space). */
function paragraphs(lines, ctx) {
  const out = []
  let para = []
  let blanks = 0
  const flush = () => { if (para.length) out.push(`<p>${para.join('<br>')}</p>`); para = [] }
  for (const raw of lines) {
    if (!raw.trim()) { if (para.length) { flush(); blanks = 0 } else blanks += 1; continue }
    if (!para.length && blanks > 0 && out.length) out.push('<div class="gap"></div>'.repeat(blanks))
    blanks = 0
    para.push(lineHtml(raw, ctx))
  }
  flush()
  return out.join('')
}

/**
 * Saved letter body (plain text) -> print HTML. Layout only: the words printed are the saved text, unchanged.
 * Keeps the sign-off with its signature line, keeps the acceptance block on one page, starts an appendix on a new page,
 * and bolds the subject, headings and clause labels.
 */
export function bodyHtml(body, subject = '') {
  const lines = String(body || '').split(/\r?\n/)
  const parts = []
  let main = true
  let chunk = []
  let keepNext = false
  const flush = () => {
    if (!chunk.length) return
    const html = paragraphs(chunk, { main, subject })
    parts.push(keepNext ? `<div class="keep">${html}</div>` : html)
    chunk = []
  }
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim()
    if (ACK_RULE.test(t)) { flush(); main = false; keepNext = true; parts.push('<hr class="sep">'); continue }
    if (APPENDIX_RULE.test(t)) { flush(); main = false; keepNext = false; parts.push('<div class="pagebreak"></div>'); continue }
    if (SIGN_OFF.test(t)) {
      const sign = lines.findIndex((l, j) => j > i && SIGN_LINE.test(l.trim()))
      if (sign > i && sign - i <= 6) {
        flush()
        const end = Math.min(lines.length, sign + 3)
        parts.push(`<div class="keep sign">${paragraphs(lines.slice(i, end), { main, subject })}</div>`)
        i = end - 1
        continue
      }
    }
    chunk.push(lines[i])
  }
  flush()
  return parts.join('')
}

const STYLE = `
  * { box-sizing: border-box; } body { margin: 0; font: 12px/1.5 "Times New Roman", Georgia, serif; color: #111; background: #fff; }
  .letter { width: 180mm; margin: 0 auto; padding: 12mm 0; }
  header { display: flex; align-items: center; gap: 6mm; padding-bottom: 6px; font-family: Arial, Helvetica, sans-serif; }
  .logo { width: 52mm; height: auto; flex: none; }
  .lh-text { flex: 1; text-align: right; }
  .co { font-size: 15px; font-weight: 800; color: #12245a; letter-spacing: .03em; text-transform: uppercase; }
  .ssm { font-size: 10.5px; font-weight: 400; color: #555; text-transform: none; letter-spacing: 0; }
  .muted { color: #333; font-size: 10.5px; line-height: 1.45; }
  .rule { border-top: 3px solid #12245a; border-bottom: 1px solid #9aa7c7; height: 5px; margin-bottom: 16px; }
  .body { word-wrap: break-word; }
  .body p { margin: 0 0 .6em; white-space: pre-wrap; text-align: justify; }
  .body .gap { height: 1.5em; }
  .body strong { font-weight: 700; }
  .keep { break-inside: avoid; page-break-inside: avoid; }
  .sign { margin-top: .5em; }
  hr.sep { border: 0; border-top: 1px dashed #777; margin: 18px 0 14px; }
  .pagebreak { break-before: page; page-break-before: always; height: 0; }
  @media screen { .pagebreak { border-top: 1px dashed #bbb; margin: 24px 0; } }
  .draft { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 72px; color: rgba(200,0,0,.15); transform: rotate(-25deg); pointer-events: none; }
  @media print { @page { size: A4; margin: 15mm; } .letter { padding: 0; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
`

/** Opens the print window for one saved letter ({ ref_no, body, subject }). */
export function printLetter(letter, company) {
  const win = window.open('', '_blank')
  if (!win) return { error: 'Pop-up blocked. Allow pop-ups for this site to print letters.' }
  win.document.open()
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(`${letter.ref_no} ${letter.subject}`)}</title><style>${STYLE}</style></head><body>${letter.voided_at ? '<div class="draft">VOID</div>' : ''}<section class="letter">${letterheadHtml(company, `${window.location.origin}/letterhead-logo.png`)}<div class="body">${bodyHtml(letter.body, letter.subject)}</div></section><script>window.onload = () => { window.focus(); window.print() }<\/script></body></html>`)
  win.document.close()
  return {}
}
