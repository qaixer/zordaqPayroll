// Run: node src/lib/hr/letterPrint.test.js
import assert from 'node:assert/strict'
import { bodyHtml, letterheadHtml } from './letterPrint.js'

let passed = 0
function test(name, fn) {
  try { fn(); passed += 1; console.log(`  ✓ ${name}`) } catch (error) { console.error(`  ✗ ${name}\n    ${error.message}`); process.exitCode = 1 }
}

console.log('hr/letterPrint.js')

const body = [
  'Rujukan: HR/2026/001', 'Tarikh: 18 Disember 2026', '', 'SULIT & PERSENDIRIAN', '', 'Tuan/Puan,', '',
  'TAWARAN PEKERJAAN SEBAGAI MEKANIK', '', '1. Tarikh Mula Berkhidmat: mula <segera>.', '',
  'Yang benar,', 'Bagi pihak Syarikat,', '', '', '______________________________', 'Nama:', 'Jawatan:',
  '', '----------------------------------------------------------------------', 'AKUAN PENERIMAAN TAWARAN', '', 'Saya, Ali.',
  '', '', '======================================================================', 'LAMPIRAN A: SKOP TUGAS (MEKANIK)', '',
  'Tugas utama jawatan ini termasuk:', '', 'Servis:', '1. Servis berkala: ikut senarai.',
].join('\n')

test('layout only: same words, escaped', () => {
  const html = bodyHtml(body, 'TAWARAN PEKERJAAN SEBAGAI MEKANIK')
  assert.ok(html.includes('mula &lt;segera&gt;.'))
  assert.ok(!html.includes('<segera>'))
  const text = html.replace(/<br>|<\/?p>|<\/?div[^>]*>|<hr[^>]*>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  for (const l of body.split('\n').filter((l) => l.trim() && !/^[-=]{10,}$/.test(l))) assert.ok(text.includes(l), l)
})

test('sign-off kept with the signature line; acceptance kept together; appendix on a new page', () => {
  const html = bodyHtml(body, '')
  assert.match(html, /<div class="keep sign"><p>Yang benar,<br>Bagi pihak Syarikat,<\/p><div class="gap"><\/div><p>_{30}<br>Nama:<br>Jawatan:<\/p><\/div>/)
  assert.match(html, /<hr class="sep"><div class="keep"><p><strong>AKUAN PENERIMAAN TAWARAN<\/strong><\/p><p>Saya, Ali\.<\/p><\/div>/)
  assert.ok(html.indexOf('<div class="pagebreak"></div>') < html.indexOf('LAMPIRAN A'))
})

test('bold: headings, subject, clause labels in the letter, duty group headings in the appendix', () => {
  const html = bodyHtml(body, 'TAWARAN PEKERJAAN SEBAGAI MEKANIK')
  assert.ok(html.includes('<strong>SULIT &amp; PERSENDIRIAN</strong>'))
  assert.ok(html.includes('<strong>TAWARAN PEKERJAAN SEBAGAI MEKANIK</strong>'))
  assert.ok(html.includes('1. <strong>Tarikh Mula Berkhidmat:</strong> mula'))
  assert.ok(html.includes('<strong>Servis:</strong>'))
  assert.ok(html.includes('Tugas utama jawatan ini termasuk:') && !html.includes('<strong>Tugas utama'))
  assert.ok(html.includes('1. Servis berkala: ikut senarai.'), 'no clause bolding in the appendix')
  assert.ok(!html.includes('<strong>Rujukan'))
})

test('letterhead: logo optional, company values escaped', () => {
  assert.ok(!letterheadHtml({ company_name: 'A & B' }).includes('<img'))
  const html = letterheadHtml({ company_name: 'A & B', address: 'x\ny' }, 'https://e/x.png')
  assert.ok(html.includes('<img class="logo" src="https://e/x.png"'))
  assert.ok(html.includes('A &amp; B') && html.includes('x<br>y'))
})

console.log(`${passed} passed`)
