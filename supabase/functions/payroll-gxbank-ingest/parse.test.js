import assert from 'node:assert/strict'
import { malaysiaDate, parseGxEmail } from './parse.js'

const payment = parseGxEmail({ id: 'm1', subject: 'Payment is successful', date: '2026-12-07T04:35:26Z', body: ' Payment is successful\nPayment is successful\n\nHi zordaq,\n\nYour transaction of RM84.00 to FF BAKTI ENTERPRISE on 07 Dec 2026 is successful.\n\nIf you did not make this transaction, please visit our Help Centre.' })
assert.deepEqual(payment, { source: 'gmail', source_ref: 'm1', email_at: '2026-12-07T04:35:26Z', txn_date: '2026-12-07', direction: 'out', txn_type: 'payment', amount: '84.00', counterparty: 'FF BAKTI ENTERPRISE' })

const transfer = parseGxEmail({ id: 'm2', subject: 'Your transfer is successful', date: '2026-11-28T05:00:30Z', body: 'Hi zordaq, Your transaction of RM1,019.90 to HAZMI FAHMI BIN ABU HASHI on 28 Nov 2026 is successful. If you did not make this transaction' })
assert.equal(transfer.txn_type, 'transfer')
assert.equal(transfer.amount, '1019.90')
assert.equal(transfer.counterparty, 'HAZMI FAHMI BIN ABU HASHI')

// Money received has no date in the body: Malaysia date of the email (UTC 20:00 = next day in MYT).
const received = parseGxEmail({ id: 'm3', subject: 'Money received', date: '2026-11-30T20:47:35Z', body: "Hi zordaq, You&#39;ve received RM200.00 from ZORDAQJB SOLUTION. For additional information or assistance, please visit our Help Centre." })
assert.equal(received.direction, 'in')
assert.equal(received.txn_date, '2026-12-01')
assert.equal(received.counterparty, 'ZORDAQJB SOLUTION')
assert.equal(parseGxEmail({ id: 'm4', subject: 'Money received', date: '2026-11-30T01:00:00Z', body: "You've received RM50.00 from ABC SDN. BHD.. For additional information" }).counterparty, 'ABC SDN. BHD.')

// Not transactions
assert.equal(parseGxEmail({ id: 'p1', subject: 'Ends 20 Dec: Earn a GUARANTEED 5% p.a. with us', date: '2026-12-15T13:01:46Z', body: 'Deposit fresh funds' }), null)
assert.equal(parseGxEmail({ id: 'p2', subject: 'Payment is successful', date: '2026-12-07T04:35:26Z', body: 'changed layout' }), null)
assert.equal(parseGxEmail({ id: 'p3', subject: 'Payment is successful', date: '2026-12-07T04:35:26Z', body: 'Your transaction of RM0.00 to X on 07 Dec 2026 is successful' }), null)
assert.equal(parseGxEmail({ subject: 'Money received', body: "You've received RM5.00 from X." }), null)
assert.equal(malaysiaDate('bad'), null)

console.log('parse.test.js: all passed')
