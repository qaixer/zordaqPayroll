// Parses GXBank alert emails (alerts@gxbank.my) into meal ledger rows.
// Pure JavaScript with no imports, so it runs in the Deno edge function and in Node tests.
// Returns null for anything that is not a recognised transaction alert (promotions etc.).

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

const clean = (text) => String(text || '')
  .replace(/&#39;|&apos;|&rsquo;|’/g, "'")
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim()

// "1,234.50" -> "1234.50" (kept as a string: money is never turned into a float here)
const money = (text) => {
  const value = text.replace(/,/g, '')
  return /^\d+(\.\d{1,2})?$/.test(value) && Number(value) > 0 ? value : null
}

// Malaysia (UTC+8) calendar date of an ISO timestamp.
export function malaysiaDate(iso) {
  const time = new Date(iso)
  if (Number.isNaN(time.getTime())) return null
  return new Date(time.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

function bodyDate(text) {
  const match = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/.exec(text)
  if (!match) return null
  const month = MONTHS[match[2].toLowerCase()]
  if (!month) return null
  return `${match[3]}-${String(month).padStart(2, '0')}-${match[1].padStart(2, '0')}`
}

/**
 * email = { id, subject, date (ISO string), body (plain text) }
 * -> { source: 'gmail', source_ref, txn_date, email_at, direction, txn_type, amount, counterparty } | null
 */
export function parseGxEmail(email) {
  if (!email || !email.id) return null
  const subject = clean(email.subject).toLowerCase()
  const body = clean(email.body)
  const base = { source: 'gmail', source_ref: String(email.id), email_at: email.date || null }

  if (subject === 'money received') {
    const match = /You've received RM([\d,]+(?:\.\d{1,2})?) from (.+?)\.(?: For additional| If you|$)/i.exec(body)
    const amount = match && money(match[1])
    const txnDate = malaysiaDate(email.date)
    if (!amount || !txnDate) return null
    return { ...base, txn_date: txnDate, direction: 'in', txn_type: 'received', amount, counterparty: match[2].trim() }
  }

  const type = subject === 'payment is successful' ? 'payment' : subject === 'your transfer is successful' ? 'transfer' : null
  if (!type) return null
  const match = /Your transaction of RM([\d,]+(?:\.\d{1,2})?) to (.+?) on (\d{1,2} [A-Za-z]{3} \d{4}) is successful/i.exec(body)
  const amount = match && money(match[1])
  const txnDate = match && (bodyDate(match[3]) || malaysiaDate(email.date))
  if (!amount || !txnDate) return null
  return { ...base, txn_date: txnDate, direction: 'out', txn_type: type, amount, counterparty: match[2].trim() }
}
