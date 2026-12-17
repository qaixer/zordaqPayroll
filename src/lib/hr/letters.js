// HR phase 3: letters from the templates in .claude/skills/hr-malaysia-zordaq/references/templat-surat.md.
// Pure functions, no Supabase. The database guard (payroll_hr_letters_guard, migration 20261218100000) applies the
// same "letter must come from the record" rules, so a letter the record does not support is never saved.
// Nothing is invented: company details come from payroll_company, staff details from profiles/payroll_employees,
// facts from the case and its timeline. Anything else is typed by the admin in the form; a blank signatory, job title
// or address is left as a line to fill in by hand.
import { OUTCOME_LABEL, live } from './discipline.js'

export const LETTER_TYPE_LABEL = {
  show_cause: 'Show cause letter',
  warning: 'Warning letter',
  di_notice: 'Domestic inquiry notice',
  decision: 'Decision letter (after inquiry)',
  termination: 'Termination letter',
  offer: 'Offer letter',
  renewal: 'Contract renewal letter',
  contract_end: 'Contract ending letter (not renewed)',
  confirmation: 'Confirmation letter (probation)',
  intern_agreement: 'Industrial training agreement',
}
export const LANGUAGE_LABEL = { ms: 'Bahasa Melayu', en: 'English' }
export const TERMINATION_OUTCOMES = ['dismissal', 'terminated_with_notice', 'terminated_s15_2']
export const DECISION_OUTCOMES = ['demotion', 'suspension_unpaid', 'warning_1', 'warning_2', 'final_warning', 'dropped', 'no_action']
const OUTCOME_WARNING_LEVEL = { warning_1: 'first', warning_2: 'second', final_warning: 'final' }
/** Placeholder the database replaces with the reference number it assigns (HR/<year>/<nnn>). */
export const REF_TOKEN = '{{REF}}'

const MONTHS = {
  ms: ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}
/** 'YYYY-MM-DD' -> '17 Disember 2026' / '17 December 2026'. */
export function longDate(date, lang) {
  if (!date) return ''
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number)
  return `${d} ${MONTHS[lang][m - 1]} ${y}`
}
const addDays = (date, n) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const dayCount = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1
const latest = (events, type, test = () => true) => live(events).filter((e) => e.event_type === type && test(e)).sort((a, b) => (a.event_date < b.event_date ? 1 : -1))[0]
const LEVEL = {
  ms: { first: 'PERTAMA', second: 'KEDUA', final: 'TERAKHIR' },
  en: { first: 'FIRST', second: 'SECOND', final: 'FINAL' },
}
const FINDING = {
  ms: { proven: 'TERBUKTI', partly_proven: 'TERBUKTI SEBAHAGIANNYA', not_proven: 'TIDAK TERBUKTI' },
  en: { proven: 'PROVEN', partly_proven: 'PARTLY PROVEN', not_proven: 'NOT PROVEN' },
}

/**
 * Letters the case record supports, one per source step, plus explanations for those it does not (blocked).
 * Same rules as payroll_hr_letters_guard.
 */
export function letterChoices(caseRow, events = []) {
  const list = live(events)
  const out = []
  const closed = caseRow.status === 'closed'
  for (const e of list.filter((x) => x.event_type === 'show_cause_issued')) out.push({ key: `show_cause:${e.id}`, type: 'show_cause', eventId: e.id, label: `Show cause letter (issued ${e.event_date}, reply by ${e.due_date})` })
  for (const e of list.filter((x) => x.event_type === 'warning_letter')) out.push({ key: `warning:${e.id}`, type: 'warning', eventId: e.id, warningLevel: e.warning_level, label: `${e.warning_level === 'final' ? 'Final' : e.warning_level === 'second' ? 'Second' : 'First'} warning letter (${e.event_date})` })
  const outcomeLevel = OUTCOME_WARNING_LEVEL[caseRow.outcome]
  const hasDiFinding = list.some((x) => x.event_type === 'di_finding')
  if (closed && outcomeLevel && !hasDiFinding && !list.some((x) => x.event_type === 'warning_letter' && x.warning_level === outcomeLevel)) {
    out.push({ key: 'warning:outcome', type: 'warning', eventId: null, warningLevel: outcomeLevel, label: `${OUTCOME_LABEL[caseRow.outcome]} (case decision ${caseRow.outcome_date})` })
  }
  for (const e of list.filter((x) => x.event_type === 'di_notice')) out.push({ key: `di_notice:${e.id}`, type: 'di_notice', eventId: e.id, label: `Domestic inquiry notice (hearing ${e.due_date})` })

  if (closed && DECISION_OUTCOMES.includes(caseRow.outcome) && hasDiFinding) {
    const choice = { key: 'decision', type: 'decision', eventId: null, label: `Decision letter: ${OUTCOME_LABEL[caseRow.outcome]}` }
    if (caseRow.outcome === 'suspension_unpaid' && !list.some((x) => x.event_type === 'suspension' && x.suspension_kind === 'punishment')) {
      choice.blocked = 'The case was closed as suspension without wages, but no punishment suspension dates were recorded in the timeline. The letter cannot state the dates.'
    }
    out.push(choice)
  }

  if (closed && TERMINATION_OUTCOMES.includes(caseRow.outcome)) {
    out.push({ key: 'termination', type: 'termination', eventId: null, label: `Termination letter: ${OUTCOME_LABEL[caseRow.outcome]}` })
  } else {
    out.push({ key: 'termination', type: 'termination', eventId: null, label: 'Termination letter', blocked: closed
      ? `This case was closed as "${OUTCOME_LABEL[caseRow.outcome]}". A termination letter is only for a case closed as dismissal (after inquiry), termination with notice (after PIP) or s15(2) absence.`
      : 'Only after the case is closed with a termination outcome (the due-process steps are checked when closing).' })
  }
  return out
}

/** Form fields each letter needs on top of the record. `required` ones must be filled before saving. */
export function letterFields(choice, caseRow) {
  const common = [
    { key: 'job_title', label: 'Staff job title / department', hint: 'Blank = line left to fill in by hand.' },
    { key: 'staff_address', label: 'Staff address', hint: 'Optional. Needed if the letter is sent by registered post (AR).', multiline: true },
  ]
  const by = {
    show_cause: [
      { key: 'breach', label: 'Rule or duty breached', required: true, hint: 'E.g. clause 7 of the offer letter / Employee Handbook section 3.2 / duty to follow lawful orders.' },
      { key: 'reply_time', label: 'Reply by (time)', required: true, defaults: { ms: '5.00 petang', en: '5.00 pm' } },
    ],
    warning: [
      { key: 'improvement', label: 'Improvement expected', required: true, hint: 'E.g. report to work by 9.00 am and follow the leave notification procedure.' },
      ...(caseRow.monitoring_until ? [] : [{ key: 'monitoring', label: 'Monitoring period', required: true, defaults: { ms: '6 bulan', en: '6 months' }, hint: 'Usually 6–12 months.' }]),
    ],
    di_notice: [
      { key: 'hearing_time', label: 'Hearing time', required: true, defaults: { ms: '10.00 pagi', en: '10.00 am' } },
      { key: 'hearing_place', label: 'Hearing place', required: true, hint: 'E.g. office, Zordaq Motorsports JB.' },
    ],
    decision: [
      ...(caseRow.outcome === 'demotion' ? [{ key: 'new_position', label: 'New position (downgrade)', required: true }, { key: 'effective_date', label: 'Effective date', required: true, type: 'date' }] : []),
    ],
    termination: [
      { key: 'effective_date', label: 'Effective date of termination', required: true, type: 'date', defaultFromCase: true },
      ...(caseRow.outcome === 'terminated_with_notice' ? [{ key: 'notice', label: 'Notice given', required: true, hint: 'As in the contract, e.g. "4 weeks\' notice" or "payment in lieu of 4 weeks\' notice".' }] : []),
      { key: 'assets', label: 'Company property to return', required: true, hint: 'E.g. keys, uniform, tools, access card.' },
      { key: 'return_by', label: 'Return property by', required: true, type: 'date' },
    ],
  }
  return [...common, ...(by[choice.type] || [])]
}

/** Starting values for the form (defaults per language, effective date from the case). */
export function defaultFields(choice, caseRow, lang) {
  const out = {}
  for (const f of letterFields(choice, caseRow)) {
    if (f.defaults) out[f.key] = f.defaults[lang]
    else if (f.defaultFromCase) out[f.key] = caseRow.outcome_date || ''
    else out[f.key] = ''
  }
  return out
}

export const line = '______________________________'

export function header({ lang, letterDate, person, profile, fields, jobTitle = true, extra = [], greeting }) {
  const ids = [profile?.employee_no ? `${lang === 'ms' ? 'No. Pekerja' : 'Employee No.'}: ${profile.employee_no}` : '', profile?.ic_no ? `${lang === 'ms' ? 'No. KP' : 'NRIC No.'}: ${profile.ic_no}` : ''].filter(Boolean).join(' / ')
  return [
    `${lang === 'ms' ? 'Rujukan' : 'Ref'}: ${REF_TOKEN}`,
    `${lang === 'ms' ? 'Tarikh' : 'Date'}: ${longDate(letterDate, lang)}`,
    '',
    lang === 'ms' ? 'SULIT & PERSENDIRIAN' : 'PRIVATE & CONFIDENTIAL',
    '',
    person?.full_name || person?.nickname || '',
    ids,
    ...(jobTitle ? [String(fields.job_title || '').trim() || `${lang === 'ms' ? 'Jawatan' : 'Designation'}: ${line}`] : []),
    ...extra.filter(Boolean),
    ...(String(fields.staff_address || '').trim() ? [String(fields.staff_address).trim()] : []),
    '',
    greeting || (lang === 'ms' ? 'Tuan/Puan,' : `Dear ${person?.full_name || person?.nickname || 'Sir/Madam'},`),
    '',
  ].filter((l, i, arr) => !(l === '' && arr[i - 1] === '' && i > 0))
}

export function signature({ lang, company, signatory }) {
  return [
    '',
    lang === 'ms' ? 'Yang benar,' : 'Yours faithfully,',
    lang === 'ms' ? `Bagi pihak ${company.company_name},` : `For and on behalf of ${company.company_name},`,
    '',
    '',
    line,
    String(signatory?.name || '').trim() || `${lang === 'ms' ? 'Nama' : 'Name'}:`,
    String(signatory?.title || '').trim() || `${lang === 'ms' ? 'Jawatan' : 'Designation'}:`,
  ]
}

export const ACK = {
  ms: ['----------------------------------------------------------------------', 'AKUAN TERIMA', '', 'Diterima oleh: _______________________   Nama: _______________________', 'Tarikh: _______________________          Masa: _______________________'],
  en: ['----------------------------------------------------------------------', 'ACKNOWLEDGEMENT OF RECEIPT', '', 'Received by: _______________________   Name: _______________________', 'Date: _______________________          Time: _______________________'],
}
const ACK_WARNING = {
  ms: ['----------------------------------------------------------------------', 'AKUAN TERIMA (TIDAK semestinya bermaksud bersetuju dengan fakta)', '', 'Tandatangan Pekerja: ___________________   Tarikh: _______________________'],
  en: ['----------------------------------------------------------------------', 'ACKNOWLEDGEMENT OF RECEIPT (acknowledging receipt only)', '', 'Employee Signature: ___________________   Date: _______________________'],
}

function showCauseBody({ lang, caseRow, event, fields }) {
  if (lang === 'ms') return {
    subject: 'SURAT TUNJUK SEBAB',
    lines: [
      'SURAT TUNJUK SEBAB', '',
      'Syarikat telah menerima laporan / mengesan perkara berikut berkaitan kehadiran/tugas/tingkah laku tuan/puan:', '',
      caseRow.allegation.trim(), '',
      `Perbuatan tersebut, sekiranya benar, merupakan pelanggaran terhadap ${fields.breach.trim()}.`, '',
      `Tuan/Puan diminta mengemukakan penjelasan bertulis mengapa tindakan tatatertib tidak seharusnya diambil terhadap tuan/puan selewat-lewatnya pada ${longDate(event.due_date, 'ms')} jam ${fields.reply_time.trim()}. Tuan/Puan boleh melampirkan sebarang dokumen atau fakta sokongan yang berkaitan.`, '',
      'Sekiranya tiada jawapan diterima dalam tempoh yang ditetapkan atau penjelasan tuan/puan tidak memuaskan, Syarikat berhak meneruskan proses tatatertib termasuk mengadakan Siasatan Dalaman (Domestic Inquiry) dan mengambil tindakan di bawah peruntukan undang-undang serta dasar Syarikat.',
    ],
    ack: ACK.ms,
  }
  return {
    subject: 'SHOW CAUSE LETTER',
    lines: [
      'SHOW CAUSE LETTER', '',
      'The Company has received reports / noted the following matter(s) concerning your conduct/attendance/duties:', '',
      caseRow.allegation.trim(), '',
      `The above alleged conduct, if established, constitutes a breach of ${fields.breach.trim()}.`, '',
      `You are required to submit your written explanation showing cause why disciplinary action should not be taken against you on or before ${longDate(event.due_date, 'en')} by ${fields.reply_time.trim()}. You may attach any supporting documents or facts for consideration.`, '',
      'If no response is received by the deadline or your explanation is unsatisfactory, the Company may proceed with further disciplinary steps, including convening a Domestic Inquiry and taking action in accordance with applicable law and Company policies.',
    ],
    ack: ACK.en,
  }
}

function warningBody({ lang, caseRow, events, level, fields, otherCases }) {
  const reply = latest(events, 'show_cause_reply')
  const prior = (otherCases || []).filter((c) => c.id !== caseRow.id && c.staff_id === caseRow.staff_id && c.status === 'closed' && ['warning_1', 'warning_2', 'final_warning'].includes(c.outcome) && c.outcome_date <= (caseRow.outcome_date || '9999-12-31'))
    .sort((a, b) => (a.outcome_date < b.outcome_date ? -1 : 1))
  const monitoring = caseRow.monitoring_until
    ? (lang === 'ms' ? `sehingga ${longDate(caseRow.monitoring_until, 'ms')}` : `until ${longDate(caseRow.monitoring_until, 'en')}`)
    : (lang === 'ms' ? `dalam tempoh ${fields.monitoring.trim()} dari tarikh surat ini` : `over a period of ${fields.monitoring.trim()} from the date of this letter`)
  if (lang === 'ms') {
    const refs = [`insiden pada ${longDate(caseRow.incident_date, 'ms')}`, reply ? `jawapan Surat Tunjuk Sebab tuan/puan bertarikh ${longDate(reply.event_date, 'ms')}` : '', prior.length ? `rekod amaran terdahulu bertarikh ${prior.map((c) => longDate(c.outcome_date, 'ms')).join(', ')}` : ''].filter(Boolean)
    return {
      subject: `SURAT AMARAN ${LEVEL.ms[level]}`,
      lines: [
        `SURAT AMARAN ${LEVEL.ms[level]}`, '',
        `Merujuk kepada ${refs.join(', ')}, Syarikat mendapati tuan/puan telah melakukan kesalahan berikut:`, '',
        caseRow.allegation.trim(), '',
        `Tindakan ini tidak menepati piawaian dan peraturan yang ditetapkan oleh Syarikat. Sehubungan itu, Surat Amaran ${LEVEL.ms[level].charAt(0)}${LEVEL.ms[level].slice(1).toLowerCase()} ini dikeluarkan kepada tuan/puan dan akan direkodkan ke dalam fail peribadi tuan/puan.`, '',
        `Tuan/Puan dikehendaki ${fields.improvement.trim()}. Prestasi dan tingkah laku tuan/puan akan dipantau ${monitoring}.`, '',
        'Sila ambil maklum bahawa sebarang pengulangan kesalahan yang sama atau pelanggaran lain pada masa hadapan akan mengakibatkan tindakan tatatertib yang lebih tegas, termasuk Siasatan Dalaman dan penamatan perkhidmatan.',
      ],
      ack: ACK_WARNING.ms,
    }
  }
  const refs = [`the incident on ${longDate(caseRow.incident_date, 'en')}`, reply ? `your Show Cause reply dated ${longDate(reply.event_date, 'en')}` : '', prior.length ? `prior warning letter(s) dated ${prior.map((c) => longDate(c.outcome_date, 'en')).join(', ')}` : ''].filter(Boolean)
  const lv = LEVEL.en[level].charAt(0) + LEVEL.en[level].slice(1).toLowerCase()
  return {
    subject: `${LEVEL.en[level]} WARNING LETTER`,
    lines: [
      `${LEVEL.en[level]} WARNING LETTER`, '',
      `Further to ${refs.join(', ')}, the Company has determined that you committed the following misconduct/breach:`, '',
      caseRow.allegation.trim(), '',
      `This falls below the standards and rules expected by the Company. Accordingly, this ${lv} Warning Letter is issued to you and will be placed on your personnel file.`, '',
      `You are required to ${fields.improvement.trim()}. Your conduct/performance will be monitored ${monitoring}.`, '',
      'Please note that any repetition of similar conduct or any further breach in the future may result in stricter disciplinary action, up to and including a Domestic Inquiry and termination of employment.',
    ],
    ack: ACK_WARNING.en,
  }
}

function inquirySuspension(events) {
  return live(events).filter((e) => e.event_type === 'suspension' && e.suspension_kind === 'inquiry').sort((a, b) => (a.suspension_start < b.suspension_start ? -1 : 1))
}

function diNoticeBody({ lang, caseRow, events, event, fields }) {
  const sc = latest(events, 'show_cause_issued', (e) => e.event_date <= event.event_date)
  const reply = sc && latest(events, 'show_cause_reply', (e) => e.event_date >= sc.event_date && e.event_date <= event.event_date)
  const susp = inquirySuspension(events)
  if (lang === 'ms') {
    const intro = sc
      ? `Merujuk kepada Surat Tunjuk Sebab bertarikh ${longDate(sc.event_date, 'ms')} ${reply ? `dan jawapan tuan/puan bertarikh ${longDate(reply.event_date, 'ms')}` : 'yang tidak dijawab dalam tempoh ditetapkan'}, Syarikat memutuskan untuk mengadakan Siasatan Dalaman (Domestic Inquiry) berhubung pertuduhan berikut:`
      : 'Syarikat memutuskan untuk mengadakan Siasatan Dalaman (Domestic Inquiry) berhubung pertuduhan berikut:'
    return {
      subject: 'NOTIS SIASATAN DALAMAN',
      lines: [
        'NOTIS SIASATAN DALAMAN (DOMESTIC INQUIRY)', '',
        intro, '',
        'PERTUDUHAN', caseRow.allegation.trim(), '',
        'Siasatan Dalaman akan diadakan seperti berikut:',
        `Tarikh : ${longDate(event.due_date, 'ms')}`,
        `Masa   : ${fields.hearing_time.trim()}`,
        `Tempat : ${fields.hearing_place.trim()}`, '',
        'Tuan/Puan diminta hadir dan berhak:',
        '(a) memberi keterangan bagi membela diri;',
        '(b) membawa saksi serta mengemukakan dokumen atau bukti yang berkaitan; dan',
        '(c) menyoal saksi yang dipanggil oleh Syarikat.', '',
        'Sekiranya tuan/puan tidak hadir tanpa alasan munasabah, Siasatan Dalaman akan diteruskan tanpa kehadiran tuan/puan dan keputusan akan dibuat berdasarkan keterangan yang ada.',
        ...susp.flatMap((s) => ['', `Tuan/Puan digantung kerja bagi tujuan siasatan dari ${longDate(s.suspension_start, 'ms')} hingga ${longDate(s.suspension_end, 'ms')} dengan bayaran ${Number(s.pay_percent)}% gaji (Seksyen 14(2) Akta Kerja 1955). Sekiranya siasatan tidak mendapati sebarang salah laku, gaji yang ditahan akan dibayar semula.`]),
      ],
      ack: ACK.ms,
    }
  }
  const intro = sc
    ? `Further to the Show Cause Letter dated ${longDate(sc.event_date, 'en')} ${reply ? `and your reply dated ${longDate(reply.event_date, 'en')}` : 'to which no reply was received by the deadline'}, the Company has decided to convene a Domestic Inquiry into the following charge(s):`
    : 'The Company has decided to convene a Domestic Inquiry into the following charge(s):'
  return {
    subject: 'NOTICE OF DOMESTIC INQUIRY',
    lines: [
      'NOTICE OF DOMESTIC INQUIRY', '',
      intro, '',
      'CHARGE(S)', caseRow.allegation.trim(), '',
      'The Domestic Inquiry will be held as follows:',
      `Date  : ${longDate(event.due_date, 'en')}`,
      `Time  : ${fields.hearing_time.trim()}`,
      `Place : ${fields.hearing_place.trim()}`, '',
      'You are required to attend and you are entitled to:',
      '(a) give evidence in your defence;',
      '(b) bring witnesses and produce relevant documents or evidence; and',
      '(c) question the witnesses called by the Company.', '',
      'If you fail to attend without reasonable excuse, the Domestic Inquiry will proceed in your absence and a decision will be made on the evidence available.',
      ...susp.flatMap((s) => ['', `You are suspended from work for the purpose of the inquiry from ${longDate(s.suspension_start, 'en')} to ${longDate(s.suspension_end, 'en')} on ${Number(s.pay_percent)}% of your wages (Section 14(2), Employment Act 1955). If the inquiry does not disclose any misconduct, the wages withheld will be restored to you.`]),
    ],
    ack: ACK.en,
  }
}

function decisionBody({ lang, caseRow, events, fields }) {
  const finding = latest(events, 'di_finding')
  const hearing = latest(events, 'di_hearing')
  const heldOn = (hearing || finding).event_date
  const punish = live(events).filter((e) => e.event_type === 'suspension' && e.suspension_kind === 'punishment').sort((a, b) => (a.suspension_start < b.suspension_start ? -1 : 1))
  const withheld = inquirySuspension(events).filter((s) => Number(s.pay_percent) < 100)
  const level = OUTCOME_WARNING_LEVEL[caseRow.outcome]
  const ms = lang === 'ms'
  let decision
  switch (caseRow.outcome) {
    case 'demotion':
      decision = ms
        ? [`Syarikat memutuskan untuk menurunkan pangkat tuan/puan ke jawatan ${fields.new_position.trim()} berkuat kuasa ${longDate(fields.effective_date, 'ms')} (Seksyen 14(1)(b) Akta Kerja 1955).`]
        : [`The Company has decided to downgrade you to the position of ${fields.new_position.trim()} effective ${longDate(fields.effective_date, 'en')} (Section 14(1)(b), Employment Act 1955).`]
      break
    case 'suspension_unpaid':
      decision = punish.map((s) => (ms
        ? `Syarikat memutuskan untuk menggantung kerja tuan/puan tanpa gaji dari ${longDate(s.suspension_start, 'ms')} hingga ${longDate(s.suspension_end, 'ms')} (${dayCount(s.suspension_start, s.suspension_end)} hari) (Seksyen 14(1)(c) Akta Kerja 1955). Tuan/Puan dikehendaki kembali bertugas pada ${longDate(addDays(s.suspension_end, 1), 'ms')}.`
        : `The Company has decided to suspend you from work without wages from ${longDate(s.suspension_start, 'en')} to ${longDate(s.suspension_end, 'en')} (${dayCount(s.suspension_start, s.suspension_end)} day(s)) (Section 14(1)(c), Employment Act 1955). You are to report back for work on ${longDate(addDays(s.suspension_end, 1), 'en')}.`))
      break
    case 'warning_1': case 'warning_2': case 'final_warning':
      decision = [ms
        ? `Syarikat memutuskan untuk mengeluarkan Surat Amaran ${LEVEL.ms[level].charAt(0)}${LEVEL.ms[level].slice(1).toLowerCase()} kepada tuan/puan, yang akan direkodkan ke dalam fail peribadi tuan/puan${caseRow.monitoring_until ? `. Tingkah laku tuan/puan akan dipantau sehingga ${longDate(caseRow.monitoring_until, 'ms')}` : ''}.`
        : `The Company has decided to issue you a ${LEVEL.en[level].charAt(0)}${LEVEL.en[level].slice(1).toLowerCase()} Warning, which will be placed on your personnel file${caseRow.monitoring_until ? `. Your conduct will be monitored until ${longDate(caseRow.monitoring_until, 'en')}` : ''}.`]
      break
    default: // dropped / no_action
      decision = [finding.di_result === 'not_proven'
        ? (ms ? 'Tuan/Puan dengan ini dibebaskan daripada pertuduhan tersebut dan tiada tindakan tatatertib diambil.' : 'You are accordingly cleared of the charge(s) and no disciplinary action will be taken.')
        : (ms ? 'Syarikat memutuskan untuk tidak mengambil tindakan tatatertib lanjut berhubung perkara ini.' : 'The Company has decided not to take further disciplinary action on this matter.')]
      if (finding.di_result === 'not_proven') {
        decision.push(...withheld.map((s) => (ms
          ? `Gaji yang ditahan semasa penggantungan bagi tujuan siasatan dari ${longDate(s.suspension_start, 'ms')} hingga ${longDate(s.suspension_end, 'ms')} akan dibayar semula kepada tuan/puan (Seksyen 14(2) Akta Kerja 1955).`
          : `The wages withheld during your suspension for the inquiry from ${longDate(s.suspension_start, 'en')} to ${longDate(s.suspension_end, 'en')} will be restored to you (Section 14(2), Employment Act 1955).`)))
      }
  }
  if (ms) return {
    subject: 'KEPUTUSAN SIASATAN DALAMAN',
    lines: [
      'KEPUTUSAN SIASATAN DALAMAN', '',
      `Merujuk kepada Siasatan Dalaman yang diadakan pada ${longDate(heldOn, 'ms')} berhubung pertuduhan berikut:`, '',
      caseRow.allegation.trim(), '',
      `Panel Siasatan Dalaman mendapati pertuduhan tersebut ${FINDING.ms[finding.di_result]}.`, '',
      ...decision.flatMap((d) => [d, '']),
      `Alasan keputusan: ${caseRow.outcome_reason.trim()}`,
    ],
    ack: ACK.ms,
  }
  return {
    subject: 'OUTCOME OF DOMESTIC INQUIRY',
    lines: [
      'OUTCOME OF DOMESTIC INQUIRY', '',
      `Further to the Domestic Inquiry held on ${longDate(heldOn, 'en')} into the following charge(s):`, '',
      caseRow.allegation.trim(), '',
      `The Domestic Inquiry panel found the charge(s) ${FINDING.en[finding.di_result]}.`, '',
      ...decision.flatMap((d) => [d, '']),
      `Reasons for the decision: ${caseRow.outcome_reason.trim()}`,
    ],
    ack: ACK.en,
  }
}

function terminationBody({ lang, caseRow, events, fields, company }) {
  const ms = lang === 'ms'
  const finding = latest(events, 'di_finding', (e) => e.di_result !== 'not_proven')
  const pipStart = latest(events, 'pip_start')
  const pipReview = latest(events, 'pip_review')
  const notice = latest(events, 'show_cause_issued')
  let ground
  if (caseRow.outcome === 'dismissal') {
    ground = ms
      ? `Merujuk kepada keputusan Siasatan Dalaman bertarikh ${longDate(finding.event_date, 'ms')} yang mendapati pertuduhan salah laku terhadap tuan/puan ${FINDING.ms[finding.di_result]}, Syarikat memutuskan untuk membuang kerja tuan/puan tanpa notis di bawah Seksyen 14(1)(a) Akta Kerja 1955. Dengan ini dimaklumkan bahawa perkhidmatan tuan/puan bersama ${company.company_name} ditamatkan berkuat kuasa pada ${longDate(fields.effective_date, 'ms')}.`
      : `Further to the findings of the Domestic Inquiry dated ${longDate(finding.event_date, 'en')}, which found the charge(s) of misconduct against you ${FINDING.en[finding.di_result]}, the Company has decided to dismiss you without notice under Section 14(1)(a) of the Employment Act 1955. Please be informed that your employment with ${company.company_name} is terminated effective ${longDate(fields.effective_date, 'en')}.`
  } else if (caseRow.outcome === 'terminated_with_notice') {
    ground = ms
      ? `Merujuk kepada kegagalan tuan/puan mencapai piawaian kerja yang ditetapkan walaupun selepas Pelan Peningkatan Prestasi (PIP)${pipStart ? ` yang bermula pada ${longDate(pipStart.event_date, 'ms')}` : ''} dan semakan akhir bertarikh ${longDate(pipReview.event_date, 'ms')}, dengan ini dimaklumkan bahawa perkhidmatan tuan/puan bersama ${company.company_name} ditamatkan dengan ${fields.notice.trim()}, berkuat kuasa pada ${longDate(fields.effective_date, 'ms')}.`
      : `Further to your failure to meet the required standards despite the Performance Improvement Plan (PIP)${pipStart ? ` that began on ${longDate(pipStart.event_date, 'en')}` : ''} and the final review dated ${longDate(pipReview.event_date, 'en')}, please be informed that your employment with ${company.company_name} is terminated with ${fields.notice.trim()}, effective ${longDate(fields.effective_date, 'en')}.`
  } else {
    ground = ms
      ? `Merujuk kepada ketidakhadiran tuan/puan bekerja secara berterusan melebihi dua (2) hari bekerja berturut-turut tanpa cuti terlebih dahulu daripada Syarikat dan tanpa alasan munasabah yang dimaklumkan kepada Syarikat, serta notis bertarikh ${longDate(notice.event_date, 'ms')} yang tidak dijawab dengan alasan munasabah, tuan/puan disifatkan telah memecahkan kontrak perkhidmatan di bawah Seksyen 15(2) Akta Kerja 1955. Dengan ini dimaklumkan bahawa perkhidmatan tuan/puan bersama ${company.company_name} ditamatkan berkuat kuasa pada ${longDate(fields.effective_date, 'ms')}.`
      : `Further to your continuous absence from work for more than two (2) consecutive working days without prior leave from the Company and without a reasonable excuse made known to the Company, and the notice dated ${longDate(notice.event_date, 'en')} to which no reasonable excuse was given, you are deemed to have broken your contract of service under Section 15(2) of the Employment Act 1955. Please be informed that your employment with ${company.company_name} is terminated effective ${longDate(fields.effective_date, 'en')}.`
  }
  const contact = [company.email, company.phone].filter(Boolean).join(' / ')
  if (ms) return {
    subject: 'PENAMATAN PERKHIDMATAN',
    lines: [
      'PENAMATAN PERKHIDMATAN', '',
      ground, '',
      `1. Penyelesaian Akhir (Final Settlement): Gaji sehingga tarikh akhir perkhidmatan, baki cuti tahunan yang layak dibayar secara tunai (jika berkenaan)${caseRow.outcome === 'terminated_with_notice' ? ', bayaran ganti notis (jika berkenaan)' : ''}, serta potongan berkanun dan potongan sah yang dibenarkan akan dikira dan dibayar mengikut peraturan serta jadual penyelesaian yang terpakai.`, '',
      `2. Pemulangan Aset & Kerahsiaan: Tuan/Puan dikehendaki memulangkan semua harta/aset milik Syarikat (termasuk ${fields.assets.trim()}) selewat-lewatnya pada ${longDate(fields.return_by, 'ms')}. Kewajipan kerahsiaan maklumat Syarikat kekal berkuat kuasa selepas penamatan perkhidmatan.`, '',
      `Sebarang pertanyaan mengenai penyelesaian akhir boleh diajukan kepada pihak pengurusan Syarikat${contact ? ` di ${contact}` : ''}.`,
    ],
    ack: ACK.ms.slice(0, 3).concat(['Diterima oleh: _______________________   Tarikh: _______________________']),
  }
  return {
    subject: 'TERMINATION OF EMPLOYMENT',
    lines: [
      'TERMINATION OF EMPLOYMENT', '',
      ground, '',
      `1. Final Settlement: Salary up to the effective date of termination, encashment of earned unused annual leave (where applicable)${caseRow.outcome === 'terminated_with_notice' ? ', payment in lieu of notice (if applicable)' : ''}, less statutory deductions and other lawful deductions, will be processed in accordance with applicable rules and settlement timelines.`, '',
      `2. Return of Property & Confidentiality: You are required to return all Company property (including ${fields.assets.trim()}) on or before ${longDate(fields.return_by, 'en')}. Your confidentiality obligations to the Company continue after termination.`, '',
      `Please contact the Company's management${contact ? ` at ${contact}` : ''} regarding your final settlement.`,
    ],
    ack: ACK.en.slice(0, 3).concat(['Received by: _______________________   Date: _______________________']),
  }
}

/**
 * Builds the letter text. Returns { subject, body, problems }: `problems` lists what stops the letter (missing record,
 * company details or required fields); `body` is null then. The body carries REF_TOKEN, replaced by the database.
 * `otherCases`: all cases (for earlier warnings of the same staff member).
 */
export function renderLetter({ choice, lang, letterDate, caseRow, events = [], person, profile, company = {}, signatory = {}, fields = {}, otherCases = [] }) {
  const problems = []
  if (choice.blocked) problems.push(choice.blocked)
  if (!['ms', 'en'].includes(lang)) problems.push('Choose the language.')
  if (!letterDate) problems.push('Set the letter date.')
  if (!String(company.company_name || '').trim()) problems.push('Company name is not set (Company page).')
  if (!String(company.address || '').trim()) problems.push('Company address is not set (Company page). The letterhead needs it.')
  if (!person?.full_name) problems.push('The staff member has no full name in their profile.')
  for (const f of letterFields(choice, caseRow)) if (f.required && !String(fields[f.key] || '').trim()) problems.push(`Fill in: ${f.label}.`)
  const ev = live(events)
  const event = choice.eventId ? ev.find((e) => e.id === choice.eventId) : null
  if (choice.eventId && !event) problems.push('The step this letter comes from was voided or not found.')
  if (choice.type === 'decision' && !ev.some((e) => e.event_type === 'di_finding')) problems.push('No domestic inquiry finding recorded.')
  if (choice.type === 'termination') {
    if (caseRow.status !== 'closed' || !TERMINATION_OUTCOMES.includes(caseRow.outcome)) problems.push('A termination letter needs the case closed with a termination outcome.')
    else if (caseRow.outcome === 'dismissal' && !ev.some((e) => e.event_type === 'di_finding' && e.di_result !== 'not_proven')) problems.push('Dismissal needs a domestic inquiry finding of misconduct.')
    else if (caseRow.outcome === 'terminated_with_notice' && !ev.some((e) => e.event_type === 'pip_review')) problems.push('Termination for performance needs a recorded PIP review.')
    else if (caseRow.outcome === 'terminated_s15_2' && !ev.some((e) => e.event_type === 'show_cause_issued')) problems.push('s15(2) termination needs the absence / show cause notice.')
    if (fields.effective_date && caseRow.outcome_date && fields.effective_date < caseRow.outcome_date && caseRow.outcome !== 'terminated_s15_2') problems.push('The effective date is before the decision date.')
  }
  if (problems.length) return { subject: '', body: null, problems }

  const level = choice.warningLevel || event?.warning_level
  const parts = {
    show_cause: () => showCauseBody({ lang, caseRow, event, fields }),
    warning: () => warningBody({ lang, caseRow, events, level, fields, otherCases }),
    di_notice: () => diNoticeBody({ lang, caseRow, events, event, fields }),
    decision: () => decisionBody({ lang, caseRow, events, fields }),
    termination: () => terminationBody({ lang, caseRow, events, fields, company }),
  }[choice.type]()
  const body = [
    ...header({ lang, letterDate, person, profile, fields }),
    ...parts.lines,
    ...signature({ lang, company, signatory }),
    '', '',
    ...parts.ack,
  ].join('\n')
  return { subject: parts.subject, body, problems: [] }
}

/** Database row for a new letter (the guard fills staff_id, ref_no, created_*). */
export function toLetterRow({ choice, lang, letterDate, caseRow, rendered, fields, signatory }) {
  return {
    case_id: caseRow.id,
    event_id: choice.eventId || null,
    letter_type: choice.type,
    language: lang,
    letter_date: letterDate,
    subject: rendered.subject,
    body: rendered.body,
    fields,
    signatory_name: String(signatory?.name || '').trim() || null,
    signatory_title: String(signatory?.title || '').trim() || null,
  }
}
