// payroll-gxbank-ingest: receives GXBank alert emails from the Google Apps Script in Paan's Gmail
// and saves them to public.payroll_meal_ledger. Server-to-server only (verify_jwt = false):
// every call must carry the shared secret GXBANK_INGEST_SECRET in the x-ingest-secret header.
// Duplicate emails (same Gmail message id) are ignored, so re-sending is safe.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { parseGxEmail } from './parse.js'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function sameSecret(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' })
  const secret = Deno.env.get('GXBANK_INGEST_SECRET') ?? ''
  if (!secret) return json(500, { error: 'GXBANK_INGEST_SECRET is not set' })
  if (!sameSecret(req.headers.get('x-ingest-secret') ?? '', secret)) return json(401, { error: 'unauthorised' })

  let payload: { emails?: unknown }
  try { payload = await req.json() } catch { return json(400, { error: 'invalid JSON' }) }
  const emails = Array.isArray(payload?.emails) ? payload.emails : null
  if (!emails) return json(400, { error: 'emails[] required' })
  if (emails.length > 200) return json(413, { error: 'max 200 emails per call' })

  const rows = []
  const unparsed: string[] = []
  for (const email of emails) {
    const row = parseGxEmail(email)
    if (row) rows.push(row)
    else if (email && typeof email === 'object' && 'id' in email) unparsed.push(String((email as { id: unknown }).id))
  }

  let saved = 0
  if (rows.length) {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const { data, error } = await supabase
      .from('payroll_meal_ledger')
      .upsert(rows, { onConflict: 'source_ref', ignoreDuplicates: true })
      .select('id')
    if (error) return json(500, { error: 'save failed' })
    saved = data?.length ?? 0
  }
  // stored_ids = Gmail ids now in the ledger (new or already there). The Apps Script trashes only these.
  // Only ids and counts are returned: no amounts or names, so nothing sensitive reaches logs.
  const stored_ids = rows.map((row) => row.source_ref)
  return json(200, { received: emails.length, parsed: rows.length, saved, skipped_duplicates: rows.length - saved, unparsed, stored_ids })
})
