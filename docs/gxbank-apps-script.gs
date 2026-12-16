/**
 * Zordaq Payroll: GXBank meal money -> Supabase (payroll_meal_ledger)
 *
 * Runs inside the Gmail account that receives alerts@gxbank.my emails (Google Apps Script).
 * Runs once a day at about 10 PM (Malaysia time) and sends the GXBank alert emails from the
 * last 3 days to the edge function
 * payroll-gxbank-ingest. The server ignores emails it already has, so sending twice is safe.
 *
 * Setup (once):
 * 1. script.google.com > New project > paste this file.
 *    Project Settings > Time zone: (GMT+08:00) Kuala Lumpur, so 10 PM means Malaysia time.
 * 2. Project Settings > Script properties: add
 *      INGEST_URL    = https://uazvibzsttcazxdbzlwr.supabase.co/functions/v1/payroll-gxbank-ingest
 *      INGEST_SECRET = (same value as Supabase secret GXBANK_INGEST_SECRET)
 *    Never paste the secret into this code.
 * 3. Run backfill() once (choose it in the toolbar, then Run) and allow Gmail access.
 * 4. Run installTrigger() once: sync() then runs every day between 10 PM and 11 PM
 *    (Google picks the minute inside that hour).
 */

/** Daily: last 3 days, so one missed run is covered by the next. Duplicates are ignored by the server. */
function sync() { sendSince_('newer_than:3d') }

/** One-off: bring in older emails (default: from 1 Oct 2026). */
function backfill() { sendSince_('after:2026/10/01') }

function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sync') ScriptApp.deleteTrigger(t) })
  ScriptApp.newTrigger('sync').timeBased().everyDays(1).atHour(22).inTimezone('Asia/Kuala_Lumpur').create()
}

function sendSince_(window) {
  var props = PropertiesService.getScriptProperties()
  var url = props.getProperty('INGEST_URL')
  var secret = props.getProperty('INGEST_SECRET')
  if (!url || !secret) throw new Error('Set INGEST_URL and INGEST_SECRET in Script properties')

  var query = 'from:alerts@gxbank.my ' + window
  var emails = []
  for (var start = 0; ; start += 100) {
    var threads = GmailApp.search(query, start, 100)
    threads.forEach(function (thread) {
      thread.getMessages().forEach(function (m) {
        if (m.getFrom().indexOf('alerts@gxbank.my') === -1) return
        emails.push({ id: m.getId(), subject: m.getSubject(), date: m.getDate().toISOString(), body: m.getPlainBody() })
      })
    })
    if (threads.length < 100) break
  }

  for (var i = 0; i < emails.length; i += 200) {
    var res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-ingest-secret': secret },
      payload: JSON.stringify({ emails: emails.slice(i, i + 200) }),
      muteHttpExceptions: true,
    })
    if (res.getResponseCode() !== 200) throw new Error('Ingest failed: HTTP ' + res.getResponseCode() + ' ' + res.getContentText())
    console.log(res.getContentText())
  }
}
