// HR phase 3 (part 2): contract letters from .claude/skills/hr-malaysia-zordaq/references/templat-surat.md:
// offer (section 2, fixed-term clause from section 6), renewal (7), contract ending (8), confirmation (9) and the
// industrial training agreement (10). Pure functions, no Supabase. The database guard (payroll_hr_letters_guard,
// migration 20261218120000) applies the same "letter must come from the contract record" rules.
// Nothing is invented: company details and working hours come from payroll_company, dates / pay / notice / reasons
// from payroll_hr_contracts, staff details from profiles / payroll_employees. Terms the record does not hold (job
// title, probation notice, allowance, intern placement details) are typed by the admin; nothing has a made-up default.
import Decimal from 'decimal.js'
import { ACK, REF_TOKEN, header, line, longDate, signature } from './letters.js'
import { lastDay, renewalChain } from './contracts.js'

export const CONTRACT_LETTER_TYPES = ['offer', 'renewal', 'contract_end', 'confirmation', 'intern_agreement']

const byId = (all) => Object.fromEntries(all.map((c) => [c.id, c]))
const span = (c) => `${c.start_date} – ${c.end_date || 'no end date'}`

/** Letters a contract supports (same rules as payroll_hr_letters_guard), plus explained blocked ones. */
export function contractLetterChoices(contract, allContracts = []) {
  const prev = contract.previous_contract_id ? byId(allContracts)[contract.previous_contract_id] : null
  const out = []
  const add = (type, label, blocked) => out.push({ key: `${type}:${contract.id}`, type, contractId: contract.id, label: `${label} (${span(contract)})`, ...(blocked ? { blocked } : {}) })
  if (contract.contract_type === 'intern') {
    add('intern_agreement', 'Industrial training agreement')
    return out
  }
  if (!prev || prev.contract_type === 'intern' || prev.renewal_decision === 'convert_permanent') {
    add('offer', `Offer letter, ${contract.contract_type === 'permanent' ? 'permanent' : 'fixed-term'}`)
  }
  if (contract.contract_type === 'fixed_term' && prev?.contract_type === 'fixed_term') add('renewal', 'Contract renewal letter')
  if (contract.contract_type === 'fixed_term' && contract.end_date) {
    if (contract.renewal_decision === 'not_renew') add('contract_end', 'Contract ending letter')
    else if (!contract.renewal_decision && contract.status === 'active') add('contract_end', 'Contract ending letter', 'Record the decision "Not renewing" on this contract first. The letter states the reason recorded there.')
  }
  if (contract.contract_type === 'permanent' && contract.probation_end) {
    if (contract.probation_confirmed_on) add('confirmation', 'Confirmation letter')
    else if (contract.status === 'active') add('confirmation', 'Confirmation letter', 'Record "Confirm probation" on this contract first. The letter takes the effective date from there.')
  }
  return out
}

/** Form fields each letter needs on top of the contract record. */
export function contractLetterFields(choice, contract) {
  const address = { key: 'staff_address', label: 'Staff address', hint: 'Optional.', multiline: true }
  const job = (required) => ({ key: 'job_title', label: 'Job title', required, hint: required ? 'E.g. Mekanik / Juruteknik Elektrik.' : 'Blank = line left to fill in by hand.' })
  const allowance = { key: 'allowance', label: 'Fixed allowance (RM / month)', hint: 'Optional. Default from Salary profiles. Blank or 0 = not mentioned.', money: true }
  const by = {
    offer: [
      job(true), address, allowance,
      { key: 'duties', label: 'Duties (Appendix A)', hint: 'Optional. One duty per line, e.g. "Servis berkala dan diagnostik kenderaan". A line ending with ":" is a group heading (not numbered), e.g. "Kawalan inventori:". Printed as Appendix A after the acceptance; a line for other reasonable duties is added for you. Must be in the language of the letter.', multiline: true, maxLength: 3000 },
      ...(contract.contract_type === 'permanent' && contract.probation_end ? [{ key: 'notice_probation', label: 'Notice during probation (either party)', required: true, hint: 'E.g. "2 minggu" / "2 weeks". Must be in the language of the letter.' }] : []),
      { key: 'notice', label: contract.contract_type === 'permanent' ? (contract.probation_end ? 'Notice after confirmation (either party)' : 'Notice of termination (either party)') : 'Notice of early termination (either party)', required: true, hint: 'Default from the contract (notice days). Must be in the language of the letter.', noticeDefault: true },
      { key: 'accept_by', label: 'Return the signed copy by', required: true, type: 'date' },
    ],
    renewal: [job(false), address, allowance, { key: 'reply_by', label: 'Return the signed copy by', required: true, type: 'date', hint: 'Before the current contract ends.' }],
    contract_end: [
      job(false), address,
      { key: 'settlement_date', label: 'Final settlement paid on', required: true, type: 'date' },
      { key: 'assets', label: 'Company property to return', required: true, hint: 'E.g. keys, uniform, tools.' },
      { key: 'return_by', label: 'Return property by', required: true, type: 'date' },
    ],
    confirmation: [
      job(false), address,
      { key: 'new_pay', label: 'New basic pay after confirmation (RM)', hint: 'Optional: only if the pay changes. Blank = not mentioned.', money: true },
      { key: 'notice', label: 'Notice after confirmation (either party)', required: true, hint: 'Default from the contract (notice days). Must be in the language of the letter.', noticeDefault: true },
    ],
    intern_agreement: [
      address,
      { key: 'institution', label: 'Institution', required: true },
      { key: 'programme', label: 'Programme of study', required: true },
      { key: 'matric_no', label: 'Matric no.', hint: 'Optional.' },
      { key: 'placement_letter_date', label: 'Institution placement letter dated', type: 'date', hint: 'Optional.' },
      { key: 'supervisor', label: 'Workshop supervisor', required: true },
      { key: 'objectives', label: 'Learning objectives', required: true, hint: 'E.g. basic diagnostics, periodic service, vehicle electrical systems.' },
      { key: 'protection', label: 'Accident / injury protection', required: true, hint: 'What really applies, e.g. registered with PERKESO for employment injury / covered by the institution\'s accident insurance.' },
      { key: 'early_notice', label: 'Notice to end the training early', required: true, hint: 'E.g. "1 minggu" / "1 week". Must be in the language of the letter.' },
    ],
  }
  return by[choice.type] || []
}

/** Starting values: notice from the contract's notice days, allowance from Salary profiles. */
export function defaultContractFields(choice, contract, lang, employee) {
  const out = {}
  for (const f of contractLetterFields(choice, contract)) {
    if (f.noticeDefault && contract.notice_days != null) out[f.key] = lang === 'ms' ? `${contract.notice_days} hari` : `${contract.notice_days} day${Number(contract.notice_days) === 1 ? '' : 's'}`
    else if (f.key === 'allowance' && Number(employee?.fixed_allowance) > 0) out[f.key] = new Decimal(employee.fixed_allowance).toFixed(2)
    else out[f.key] = ''
  }
  return out
}

/** 1700 -> 'RM1,700.00' (Decimal, no float maths). */
export function rm(value) {
  const [whole, cents] = new Decimal(value).toFixed(2).split('.')
  return `RM${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`
}
const isMoney = (v) => /^\d+(\.\d{1,2})?$/.test(String(v).trim())
const hasMoney = (v) => String(v ?? '').trim() !== '' && isMoney(v) && new Decimal(String(v).trim()).gt(0)

/** '09:00' -> '9.00 pagi' / '9.00 am'; '18:00' -> '6.00 petang' / '6.00 pm'. */
export function clock(hhmm, lang) {
  const [h, m] = String(hhmm).split(':').map(Number)
  const h12 = ((h + 11) % 12) + 1
  const part = lang === 'ms' ? (h < 12 ? 'pagi' : h < 19 ? 'petang' : 'malam') : (h < 12 ? 'am' : 'pm')
  return `${h12}.${String(m).padStart(2, '0')} ${part}`
}
function hours(company, lang) {
  const brk = Number(company.break_minutes)
  const rest = brk % 60 === 0 ? (lang === 'ms' ? `${brk / 60} jam` : `${brk / 60}-hour`) : (lang === 'ms' ? `${brk} minit` : `${brk}-minute`)
  return lang === 'ms'
    ? `Isnin hingga Sabtu, ${clock(company.work_start, 'ms')} – ${clock(company.work_end, 'ms')} (rehat ${rest})`
    : `Monday to Saturday, ${clock(company.work_start, 'en')} – ${clock(company.work_end, 'en')} (${rest} break)`
}
/** Admin's duty lines -> clean list (leading bullets / numbers removed, blank lines dropped). */
export function dutyLines(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, '').trim()).filter(Boolean)
}
/** A duty line ending with ":" is a group heading (unnumbered, blank line before); the others are numbered 1, 2, 3... */
function dutyItems(lines) {
  let n = 0
  return lines.flatMap((l, i) => (/:$/.test(l) ? [...(i ? [''] : []), l] : [`${++n}. ${l}`]))
}
function dutiesAppendix(lang, job, duties) {
  const lines = dutyLines(duties)
  if (!lines.length) return []
  const other = lang === 'ms' ? 'Tugas lain yang munasabah berkaitan jawatan seperti diarahkan oleh pihak pengurusan dari semasa ke semasa.' : 'Other reasonable duties related to the position as directed by management from time to time.'
  return [
    '', '',
    '======================================================================',
    lang === 'ms' ? `LAMPIRAN A: SKOP TUGAS (${job.toUpperCase()})` : `APPENDIX A: SCOPE OF DUTIES (${job.toUpperCase()})`,
    '',
    lang === 'ms' ? 'Tugas utama jawatan ini termasuk:' : 'The main duties of this position include:',
    '',
    ...dutyItems([...lines, other]),
    '',
    lang === 'ms' ? 'Tandatangan Pekerja: _______________________   Tarikh: _______________________' : 'Employee Signature: _______________________   Date: _______________________',
  ]
}
const numbered = (clauses) => clauses.filter(Boolean).flatMap((c, i) => [`${i + 1}. ${c}`, ''])

const ACCEPT = {
  ms: (who, ic, what) => ['----------------------------------------------------------------------', 'AKUAN PENERIMAAN', '', `Saya, ${who} (No. KP/Pasport: ${ic || line}), ${what}`, '', 'Tandatangan: _______________________   Tarikh: _______________________'],
  en: (who, ic, what) => ['----------------------------------------------------------------------', 'ACCEPTANCE', '', `I, ${who} (NRIC/Passport No.: ${ic || line}), ${what}`, '', 'Signature: _______________________   Date: _______________________'],
}

function offerBody({ lang, contract, fields, company, person, profile }) {
  const ms = lang === 'ms'
  const co = company.company_name
  const job = fields.job_title.trim()
  const perm = contract.contract_type === 'permanent'
  const allowance = hasMoney(fields.allowance) ? (ms ? ` dan elaun tetap ${rm(fields.allowance)} sebulan` : ` and a fixed allowance of ${rm(fields.allowance)} per month`) : ''
  const period = perm
    ? (contract.probation_end
      ? (ms ? `Tempoh Percubaan: Tuan/Puan akan menjalani tempoh percubaan dari Tarikh Mula hingga ${longDate(contract.probation_end, 'ms')}. Pengesahan jawatan adalah tertakluk kepada prestasi kerja dan pematuhan dasar Syarikat, dan akan dimaklumkan secara bertulis. Tempoh percubaan boleh dilanjutkan secara bertulis jika perlu.`
        : `Probationary Period: You will serve a probationary period from the Commencement Date until ${longDate(contract.probation_end, 'en')}. Confirmation is subject to satisfactory work performance and compliance with Company policies, and will be notified in writing. Probation may be extended in writing where necessary.`)
      : null)
    : (ms ? `Tempoh Kontrak: Pelantikan ini adalah secara kontrak bagi tempoh bermula ${longDate(contract.start_date, 'ms')} dan tamat pada ${longDate(contract.end_date, 'ms')} ("Tarikh Tamat"), bagi tujuan ${contract.fixed_term_reason.trim()}. Kontrak ini tamat dengan sendirinya pada Tarikh Tamat kecuali disambung secara bertulis oleh kedua-dua pihak sebelum Tarikh Tamat. Tiada jaminan atau janji bahawa kontrak ini akan disambung.`
      : `Contract Period: This is a fixed-term appointment commencing ${longDate(contract.start_date, 'en')} and ending on ${longDate(contract.end_date, 'en')} ("Expiry Date"), for the purpose of ${contract.fixed_term_reason.trim()}. This contract ends automatically on the Expiry Date unless renewed in writing by both parties before the Expiry Date. No promise or assurance of renewal is given.`)
  const notice = perm && contract.probation_end
    ? (ms ? `Tempoh Notis Penamatan: Semasa tempoh percubaan, tempoh notis penamatan oleh mana-mana pihak ialah ${fields.notice_probation.trim()}. Selepas disahkan jawatan, tempoh notis penamatan oleh mana-mana pihak ialah ${fields.notice.trim()} secara bertulis atau bayaran ganti notis mengikut kontrak dan peruntukan undang-undang yang terpakai.`
      : `Termination Notice: During probation, notice of termination by either party is ${fields.notice_probation.trim()}. Upon confirmation, notice of termination by either party is ${fields.notice.trim()} in writing or payment in lieu of notice in accordance with this contract and applicable law.`)
    : (ms ? `Tempoh Notis Penamatan: Tempoh notis penamatan${perm ? '' : ' awal'} oleh mana-mana pihak ialah ${fields.notice.trim()} secara bertulis atau bayaran ganti notis mengikut kontrak dan peruntukan undang-undang yang terpakai.`
      : `Termination Notice: Notice of ${perm ? '' : 'early '}termination by either party is ${fields.notice.trim()} in writing or payment in lieu of notice in accordance with this contract and applicable law.`)
  const who = person.full_name
  const hasDuties = dutyLines(fields.duties).length > 0
  if (ms) return {
    subject: `TAWARAN PEKERJAAN SEBAGAI ${job.toUpperCase()}`,
    lines: [
      `TAWARAN PEKERJAAN SEBAGAI ${job.toUpperCase()}`, '',
      `Merujuk kepada permohonan dan temu duga tuan/puan, ${co} ("Syarikat") dengan sukacitanya menawarkan jawatan ${job} kepada tuan/puan tertakluk kepada terma dan syarat berikut:`, '',
      ...numbered([
        `Tarikh Mula Berkhidmat: Tuan/Puan akan mula berkhidmat pada ${longDate(contract.start_date, 'ms')} ("Tarikh Mula").`,
        hasDuties ? `Skop Tugas: Tugas tuan/puan adalah seperti di Lampiran A, dan tugas lain yang munasabah berkaitan jawatan seperti diarahkan oleh pihak pengurusan dari semasa ke semasa.` : null,
        period,
        `Waktu Kerja & Hari Rehat: Waktu kerja rasmi adalah ${hours(company, 'ms')}, Ahad hari rehat, tertakluk kepada jadual kerja yang tidak melebihi had berkanun yang terpakai di bawah Akta Kerja 1955 (Pindaan 2022) serta sekurang-kurangnya satu (1) hari rehat penuh setiap minggu.`,
        `Gaji & Elaun: Gaji pokok tuan/puan ialah ${rm(contract.monthly_pay)} sebulan${allowance}, dibayar pada 28hb setiap bulan melalui pindahan bank tertakluk kepada potongan berkanun (KWSP, PERKESO, SIP, PCB) dan potongan lain yang dibenarkan di sisi undang-undang.`,
        'Cuti: Kelayakan cuti tahunan, cuti sakit, cuti hospitalisasi, cuti bersalin/paterniti, dan hari kelepasan am adalah tertakluk kepada Akta Kerja 1955 (Pindaan 2022) dan dasar Syarikat yang berkuat kuasa.',
        notice,
        'Kerahsiaan, PDPA & Dasar Syarikat: Tuan/Puan wajib menjaga kerahsiaan maklumat Syarikat, mematuhi Buku Panduan Pekerja, serta memberikan persetujuan pemprosesan data peribadi di bawah Akta Perlindungan Data Peribadi 2010 (PDPA).',
        'Keseluruhan Perjanjian: Surat ini bersama Lampiran/Buku Panduan Pekerja membentuk terma pekerjaan tuan/puan dan menggantikan perbincangan terdahulu.',
      ]),
      `Sila kembalikan salinan surat ini yang telah ditandatangani sebelum atau pada ${longDate(fields.accept_by, 'ms')} sebagai tanda penerimaan tawaran.`,
    ],
    ack: [...ACCEPT.ms(who, profile?.ic_no, 'dengan ini menerima tawaran pekerjaan di atas mengikut terma dan syarat yang dinyatakan.').map((l, i) => (i === 1 ? 'AKUAN PENERIMAAN TAWARAN' : l)), ...dutiesAppendix('ms', job, fields.duties)],
  }
  return {
    subject: `OFFER OF EMPLOYMENT AS ${job.toUpperCase()}`,
    lines: [
      `OFFER OF EMPLOYMENT AS ${job.toUpperCase()}`, '',
      `Further to your application and interview, ${co} ("the Company") is pleased to offer you the position of ${job} on the following terms and conditions:`, '',
      ...numbered([
        `Commencement Date: Your employment will commence on ${longDate(contract.start_date, 'en')} ("Commencement Date").`,
        hasDuties ? 'Scope of Duties: Your duties are as set out in Appendix A, together with other reasonable duties related to the position as directed by management from time to time.' : null,
        period,
        `Working Hours & Rest Day: Your normal working hours are ${hours(company, 'en')}, with Sunday as the rest day, subject to schedules not exceeding statutory limits applicable under the Employment Act 1955 (Amendment 2022) and at least one (1) full rest day per week.`,
        `Salary & Allowances: Your basic salary is ${rm(contract.monthly_pay)} per month${allowance}, payable on the 28th of each month via bank transfer subject to statutory deductions (EPF, SOCSO, EIS, PCB) and other lawful deductions.`,
        'Leave: Entitlement to annual leave, sick leave, hospitalisation leave, maternity/paternity leave, and public holidays shall be in accordance with the Employment Act 1955 (Amendment 2022) and prevailing Company policies.',
        notice,
        'Confidentiality, PDPA & Company Policies: You shall maintain confidentiality of Company information, comply with the Employee Handbook, and consent to personal data processing under the Personal Data Protection Act 2010 (PDPA).',
        'Entire Terms: This letter together with the Employee Handbook/addenda sets out your terms of employment and supersedes prior discussions.',
      ]),
      `Please return a signed copy of this letter on or before ${longDate(fields.accept_by, 'en')} to signify your acceptance.`,
    ],
    ack: [...ACCEPT.en(who, profile?.ic_no, 'hereby accept the above offer of employment subject to the terms and conditions stated.').map((l, i) => (i === 1 ? 'ACCEPTANCE OF OFFER' : l)), ...dutiesAppendix('en', job, fields.duties)],
  }
}

function renewalBody({ lang, contract, prev, allContracts, fields, person, profile }) {
  const ms = lang === 'ms'
  const since = renewalChain(contract, allContracts).find((c) => c.contract_type !== 'intern')?.start_date || contract.start_date
  const allowance = hasMoney(fields.allowance) ? (ms ? ` dan elaun tetap ${rm(fields.allowance)} sebulan` : ` and a fixed allowance of ${rm(fields.allowance)} per month`) : ''
  if (ms) return {
    subject: 'SAMBUNGAN KONTRAK PERKHIDMATAN',
    lines: [
      'SAMBUNGAN KONTRAK PERKHIDMATAN', '',
      `Merujuk kepada kontrak perkhidmatan tuan/puan yang bermula pada ${longDate(prev.start_date, 'ms')} dan akan tamat pada ${longDate(prev.end_date, 'ms')}, Syarikat dengan ini menawarkan sambungan kontrak mengikut terma berikut:`, '',
      ...numbered([
        `Tempoh Sambungan: Dari ${longDate(contract.start_date, 'ms')} hingga ${longDate(contract.end_date, 'ms')}, bagi tujuan ${contract.fixed_term_reason.trim()}.`,
        `Gaji & Elaun: Gaji pokok ${rm(contract.monthly_pay)} sebulan${allowance}, dibayar pada 28hb setiap bulan.`,
        `Perkhidmatan Berterusan: Tempoh perkhidmatan tuan/puan dikira berterusan dari ${longDate(since, 'ms')} bagi tujuan kelayakan cuti.`,
        'Terma Lain: Semua terma lain dalam kontrak asal kekal berkuat kuasa kecuali dinyatakan sebaliknya dalam surat ini.',
        'Tiada jaminan atau janji bahawa kontrak ini akan disambung lagi selepas tarikh tamat di atas.',
      ]),
      `Sila tandatangan dan kembalikan salinan surat ini sebelum ${longDate(fields.reply_by, 'ms')} (sebelum kontrak semasa tamat).`,
    ],
    ack: ACCEPT.ms(person.full_name, profile?.ic_no, 'menerima sambungan kontrak di atas.'),
  }
  return {
    subject: 'RENEWAL OF CONTRACT OF SERVICE',
    lines: [
      'RENEWAL OF CONTRACT OF SERVICE', '',
      `Further to your contract of service which began on ${longDate(prev.start_date, 'en')} and will end on ${longDate(prev.end_date, 'en')}, the Company hereby offers to renew your contract on the following terms:`, '',
      ...numbered([
        `Renewal Period: From ${longDate(contract.start_date, 'en')} to ${longDate(contract.end_date, 'en')}, for the purpose of ${contract.fixed_term_reason.trim()}.`,
        `Salary & Allowances: Basic salary of ${rm(contract.monthly_pay)} per month${allowance}, payable on the 28th of each month.`,
        `Continuous Service: Your service is treated as continuous from ${longDate(since, 'en')} for leave entitlement purposes.`,
        'Other Terms: All other terms of the original contract remain in force unless stated otherwise in this letter.',
        'No promise or assurance is given that this contract will be renewed again after the end date above.',
      ]),
      `Please sign and return a copy of this letter before ${longDate(fields.reply_by, 'en')} (before the current contract ends).`,
    ],
    ack: ACCEPT.en(person.full_name, profile?.ic_no, 'accept the renewal of contract above.'),
  }
}

function contractEndBody({ lang, contract, fields }) {
  const end = lastDay(contract) || contract.end_date
  if (lang === 'ms') return {
    subject: 'MAKLUMAN TAMAT KONTRAK PERKHIDMATAN',
    lines: [
      'MAKLUMAN TAMAT KONTRAK PERKHIDMATAN', '',
      `Merujuk kepada kontrak perkhidmatan tuan/puan yang bermula pada ${longDate(contract.start_date, 'ms')}, dimaklumkan bahawa kontrak tersebut akan tamat mengikut tempohnya pada ${longDate(contract.end_date, 'ms')} dan tidak akan disambung kerana ${contract.decision_reason.trim()}.`, '',
      ...numbered([
        `Hari Bekerja Terakhir: ${longDate(end, 'ms')}.`,
        `Penyelesaian Akhir: Gaji sehingga tarikh tamat, bayaran tunai baki cuti tahunan yang layak (jika ada), serta potongan berkanun dan potongan sah akan dibayar pada ${longDate(fields.settlement_date, 'ms')}.`,
        `Pemulangan Aset: Sila pulangkan ${fields.assets.trim()} selewat-lewatnya pada ${longDate(fields.return_by, 'ms')}.`,
        'Surat Pengalaman Kerja akan dikeluarkan atas permintaan.',
      ]),
      'Syarikat merakamkan penghargaan atas sumbangan tuan/puan sepanjang tempoh perkhidmatan.',
    ],
    ack: ACK.ms.slice(0, 3).concat(['Diterima oleh: _______________________   Tarikh: _______________________']),
  }
  return {
    subject: 'NOTICE OF EXPIRY OF CONTRACT OF SERVICE',
    lines: [
      'NOTICE OF EXPIRY OF CONTRACT OF SERVICE', '',
      `Further to your contract of service which began on ${longDate(contract.start_date, 'en')}, please be informed that the contract will end on its expiry date of ${longDate(contract.end_date, 'en')} and will not be renewed because ${contract.decision_reason.trim()}.`, '',
      ...numbered([
        `Last Working Day: ${longDate(end, 'en')}.`,
        `Final Settlement: Salary up to the end date, encashment of earned unused annual leave (if any), less statutory and other lawful deductions, will be paid on ${longDate(fields.settlement_date, 'en')}.`,
        `Return of Property: Please return ${fields.assets.trim()} on or before ${longDate(fields.return_by, 'en')}.`,
        'A Certificate of Employment will be issued on request.',
      ]),
      'The Company thanks you for your contribution throughout your service.',
    ],
    ack: ACK.en.slice(0, 3).concat(['Received by: _______________________   Date: _______________________']),
  }
}

function confirmationBody({ lang, contract, fields, offerLetter }) {
  const ms = lang === 'ms'
  const job = String(fields.job_title || '').trim()
  const offerRef = offerLetter
    ? (ms ? `Surat Tawaran bertarikh ${longDate(offerLetter.letter_date, 'ms')} (${offerLetter.ref_no})` : `the Offer Letter dated ${longDate(offerLetter.letter_date, 'en')} (${offerLetter.ref_no})`)
    : (ms ? 'Surat Tawaran / kontrak perkhidmatan tuan/puan' : 'your Offer Letter / contract of service')
  if (ms) return {
    subject: 'PENGESAHAN JAWATAN',
    lines: [
      'PENGESAHAN JAWATAN', '',
      `Sukacita dimaklumkan bahawa tuan/puan telah berjaya menamatkan tempoh percubaan dan disahkan dalam jawatan${job ? ` ${job}` : ''} berkuat kuasa ${longDate(contract.probation_confirmed_on, 'ms')}.`, '',
      ...numbered([
        hasMoney(fields.new_pay) ? `Gaji pokok selepas pengesahan: ${rm(fields.new_pay)} sebulan.` : null,
        `Tempoh notis penamatan oleh mana-mana pihak selepas pengesahan: ${fields.notice.trim()} secara bertulis atau bayaran ganti notis.`,
        `Terma lain dalam ${offerRef} kekal berkuat kuasa.`,
      ]),
      'Tahniah dan terima kasih atas komitmen tuan/puan.',
    ],
    ack: [],
  }
  return {
    subject: 'CONFIRMATION OF EMPLOYMENT',
    lines: [
      'CONFIRMATION OF EMPLOYMENT', '',
      `We are pleased to inform you that you have successfully completed your probationary period and are confirmed in the position${job ? ` of ${job}` : ''} effective ${longDate(contract.probation_confirmed_on, 'en')}.`, '',
      ...numbered([
        hasMoney(fields.new_pay) ? `Basic salary after confirmation: ${rm(fields.new_pay)} per month.` : null,
        `Notice of termination by either party after confirmation: ${fields.notice.trim()} in writing or payment in lieu of notice.`,
        `Other terms in ${offerRef} remain in force.`,
      ]),
      'Congratulations and thank you for your commitment.',
    ],
    ack: [],
  }
}

function internBody({ lang, contract, fields, company, person, profile }) {
  const ms = lang === 'ms'
  const co = company.company_name
  const from = fields.placement_letter_date
    ? (ms ? `Merujuk kepada surat permohonan / penempatan daripada ${fields.institution.trim()} bertarikh ${longDate(fields.placement_letter_date, 'ms')}, ` : `Further to the application / placement letter from ${fields.institution.trim()} dated ${longDate(fields.placement_letter_date, 'en')}, `)
    : (ms ? `Merujuk kepada permohonan penempatan daripada ${fields.institution.trim()}, ` : `Further to the placement request from ${fields.institution.trim()}, `)
  const pay = new Decimal(contract.monthly_pay).gt(0)
    ? (ms ? `Elaun: ${rm(contract.monthly_pay)} sebulan, dibayar pada 28hb setiap bulan melalui pindahan bank. Elaun ini bukan gaji.` : `Allowance: ${rm(contract.monthly_pay)} per month, paid on the 28th of each month by bank transfer. This allowance is not a salary.`)
    : (ms ? 'Elaun: Tiada elaun dibayar.' : 'Allowance: No allowance is paid.')
  if (ms) return {
    subject: 'PERJANJIAN LATIHAN INDUSTRI',
    lines: [
      'PERJANJIAN LATIHAN INDUSTRI', '',
      `${from}${co} ("Syarikat") bersetuju menerima saudara/saudari menjalani latihan industri mengikut terma berikut:`, '',
      ...numbered([
        'Sifat Penempatan: Penempatan ini adalah latihan industri sebagai sebahagian daripada program pengajian saudara/saudari. Ia bukan kontrak perkhidmatan dan tidak mewujudkan hubungan majikan–pekerja.',
        `Tempoh: Dari ${longDate(contract.start_date, 'ms')} hingga ${longDate(contract.end_date, 'ms')}.`,
        `Hari & Waktu Latihan: ${hours(company, 'ms')}. Tiada kerja lebih masa.`,
        pay,
        `Penyelia & Objektif: Penyelia latihan ialah ${fields.supervisor.trim()}. Objektif pembelajaran: ${fields.objectives.trim()}. Syarikat akan melengkapkan borang penilaian institusi.`,
        'Keselamatan Bengkel: Pelajar wajib memakai PPE yang dibekalkan, mematuhi arahan keselamatan, dan tidak dibenarkan mengendalikan lif kenderaan, kerja elektrik voltan tinggi, atau peralatan berisiko tanpa pengawasan penyelia.',
        `Perlindungan: ${fields.protection.trim()}.`,
        `Cuti & Ketidakhadiran: Ketidakhadiran mesti dimaklumkan kepada penyelia sebelum ${clock(company.work_start, 'ms')}. Cuti sakit mesti disokong sijil cuti sakit.`,
        'Kerahsiaan & Data: Pelajar wajib merahsiakan maklumat pelanggan, kenderaan dan Syarikat, termasuk tidak memuat naik gambar kenderaan pelanggan ke media sosial tanpa kebenaran.',
        `Penamatan Awal: Mana-mana pihak boleh menamatkan latihan dengan notis bertulis ${fields.early_notice.trim()} dan memaklumkan institusi. Syarikat boleh menamatkan serta-merta atas salah laku serius selepas memaklumkan institusi.`,
        'Selepas Latihan: Sijil / surat pengesahan latihan akan dikeluarkan. Sebarang tawaran pekerjaan selepas latihan adalah melalui Surat Tawaran berasingan.',
      ]),
    ],
    ack: ['----------------------------------------------------------------------', 'AKUAN PELAJAR', '', `Saya, ${person.full_name} (No. KP: ${profile?.ic_no || line}), bersetuju dengan terma latihan industri di atas.`, '', 'Tandatangan: _______________________   Tarikh: _______________________', '', 'Disaksikan oleh Penyelia Institusi (jika perlu): _______________________'],
  }
  return {
    subject: 'INDUSTRIAL TRAINING AGREEMENT',
    lines: [
      'INDUSTRIAL TRAINING AGREEMENT', '',
      `${from}${co} ("the Company") agrees to accept you for industrial training on the following terms:`, '',
      ...numbered([
        'Nature of Placement: This placement is industrial training forming part of your programme of study. It is not a contract of service and does not create an employer–employee relationship.',
        `Period: From ${longDate(contract.start_date, 'en')} to ${longDate(contract.end_date, 'en')}.`,
        `Training Days & Hours: ${hours(company, 'en')}. No overtime.`,
        pay,
        `Supervisor & Objectives: Your training supervisor is ${fields.supervisor.trim()}. Learning objectives: ${fields.objectives.trim()}. The Company will complete the institution's assessment forms.`,
        'Workshop Safety: You must wear the PPE provided and follow safety instructions, and you may not operate vehicle lifts, high-voltage electrical work or other hazardous equipment without your supervisor present.',
        `Protection: ${fields.protection.trim()}.`,
        `Leave & Absence: Any absence must be reported to your supervisor before ${clock(company.work_start, 'en')}. Sick leave must be supported by a medical certificate.`,
        'Confidentiality & Data: You must keep customer, vehicle and Company information confidential, including not posting photos of customer vehicles on social media without permission.',
        `Early Termination: Either party may end the training with ${fields.early_notice.trim()} written notice and by informing the institution. The Company may end it immediately for serious misconduct after informing the institution.`,
        'After Training: A training certificate / confirmation letter will be issued. Any offer of employment after the training will be made by a separate Offer Letter.',
      ]),
    ],
    ack: ['----------------------------------------------------------------------', 'STUDENT\'S ACKNOWLEDGEMENT', '', `I, ${person.full_name} (NRIC No.: ${profile?.ic_no || line}), agree to the industrial training terms above.`, '', 'Signature: _______________________   Date: _______________________', '', 'Witnessed by Institution Supervisor (if required): _______________________'],
  }
}

/**
 * Builds a contract letter. Returns { subject, body, problems }; body is null when anything blocks it.
 * `letters`: saved letters of this staff member (the confirmation letter cites the offer letter when there is one).
 */
export function renderContractLetter({ choice, lang, letterDate, contract, allContracts = [], person, profile, company = {}, signatory = {}, fields = {}, letters = [] }) {
  const problems = []
  if (choice.blocked) problems.push(choice.blocked)
  if (!['ms', 'en'].includes(lang)) problems.push('Choose the language.')
  if (!letterDate) problems.push('Set the letter date.')
  if (!String(company.company_name || '').trim()) problems.push('Company name is not set (Company page).')
  if (!String(company.address || '').trim()) problems.push('Company address is not set (Company page). The letterhead needs it.')
  if (!person?.full_name) problems.push('The staff member has no full name in their profile.')
  for (const f of contractLetterFields(choice, contract)) {
    const v = String(fields[f.key] ?? '').trim()
    if (f.required && !v) problems.push(`Fill in: ${f.label}.`)
    if (f.money && v && !isMoney(v)) problems.push(`${f.label}: a number with up to 2 decimals.`)
  }
  const prev = contract.previous_contract_id ? allContracts.find((c) => c.id === contract.previous_contract_id) : null
  if (['offer', 'renewal', 'intern_agreement'].includes(choice.type) && (contract.monthly_pay == null || contract.monthly_pay === '')) problems.push(`Set the ${contract.contract_type === 'intern' ? 'monthly allowance (0 if none)' : 'monthly basic'} on the contract first.`)
  if (['offer', 'renewal'].includes(choice.type) && contract.contract_type === 'fixed_term' && !String(contract.fixed_term_reason || '').trim()) problems.push('The contract has no fixed-term reason.')
  if (choice.type === 'renewal' && !prev) problems.push('The previous contract was not found.')
  if (choice.type === 'contract_end' && contract.renewal_decision !== 'not_renew') problems.push('Record the decision "Not renewing" first.')
  if (choice.type === 'confirmation' && !contract.probation_confirmed_on) problems.push('Record the probation confirmation first.')
  if (['work_start', 'work_end', 'break_minutes'].some((k) => !String(company[k] ?? '').trim()) && ['offer', 'intern_agreement'].includes(choice.type)) problems.push('Working hours are not set (Company page).')
  if (problems.length) return { subject: '', body: null, problems }

  const offerLetter = letters.filter((l) => !l.voided_at && l.letter_type === 'offer' && l.contract_id === contract.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0]
  const parts = {
    offer: () => offerBody({ lang, contract, fields, company, person, profile }),
    renewal: () => renewalBody({ lang, contract, prev, allContracts, fields, person, profile }),
    contract_end: () => contractEndBody({ lang, contract, fields }),
    confirmation: () => confirmationBody({ lang, contract, fields, offerLetter }),
    intern_agreement: () => internBody({ lang, contract, fields, company, person, profile }),
  }[choice.type]()
  const intern = choice.type === 'intern_agreement'
  const head = header({
    lang, letterDate, person, profile, fields,
    jobTitle: !intern,
    extra: intern ? [`${fields.institution.trim()} – ${fields.programme.trim()}`, String(fields.matric_no || '').trim() ? `${lang === 'ms' ? 'No. Matrik' : 'Matric No.'}: ${fields.matric_no.trim()}` : ''] : [],
    greeting: intern ? (lang === 'ms' ? 'Saudara/Saudari,' : `Dear ${person.full_name},`) : undefined,
  })
  const body = [...head, ...parts.lines, ...signature({ lang, company, signatory }), ...(parts.ack.length ? ['', '', ...parts.ack] : [])].join('\n')
  return { subject: parts.subject, body, problems: [] }
}

/** Database row for a new contract letter (the guard fills staff_id, ref_no, created_*). */
export function toContractLetterRow({ choice, lang, letterDate, rendered, fields, signatory }) {
  return {
    contract_id: choice.contractId,
    case_id: null,
    event_id: null,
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

export { REF_TOKEN }

/** Job template (payroll_hr_job_templates) -> offer letter fields in the letter's language. */
export function templateValues(template, lang) {
  if (!template) return {}
  return {
    job_title: lang === 'en' ? (template.title_en || template.title_ms) : template.title_ms,
    duties: lang === 'en' ? (template.duties_en || '') : (template.duties_ms || ''),
  }
}
