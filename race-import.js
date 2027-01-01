// ---------------------------------------------------------------
// CendurOFF Závod – čtení tabulky závodníků (.xlsx nebo .csv) a jednorázové kódy. Bez databáze, ať jde testovat.
//   parseTable(buffer)  → [[buňka, …], …]
//   readRiders(rows)    → { error } | { riders:[{ line, email, name, startNo, bike, error }] }
//   makeCode()          → 'ABCD-EFGH', normCode('abcd efgh') → 'ABCDEFGH' (otisk se dělá z této podoby)
// ---------------------------------------------------------------
const crypto = require('crypto');
const { zipRead } = require('./export-zip');

const MAX_ROWS = 2000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 32 znaků bez zaměnitelných (0 O 1 I)

function makeCode() {
  let s = '';
  for (const b of crypto.randomBytes(8)) s += ALPHABET[b % 32];
  return s.slice(0, 4) + '-' + s.slice(4);
}
const normCode = s => String(s || '').toUpperCase().replace(/[\s-]+/g, '');

// ---------- CSV ----------
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const count = c => first.split(c).length;
  const sep = [';', '\t', ','].sort((a, b) => count(b) - count(a))[0];
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// ---------- Excel (první list) ----------
const unxml = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m, e) => {
  const n = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e.toLowerCase()];
  if (n) return n;
  try { return String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)); } catch (x) { return ''; }
});
// text buňky; fonetické přepisy (<rPh>) do něj nepatří
const texts = xml => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unxml(m[1])).join('');
function parseXlsx(buf) {
  const files = new Map(zipRead(buf).map(f => [f.name.replace(/^\//, ''), f]));
  const read = n => files.has(n) ? files.get(n).data.toString('utf8') : '';
  const rid = (/<sheet\s[^>]*?r:id="([^"]+)"/.exec(read('xl/workbook.xml')) || [])[1];
  const rel = [...read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s[^>]*>/g)].map(m => m[0]).find(r => r.includes('Id="' + rid + '"'));
  const target = rel && (/Target="([^"]+)"/.exec(rel) || [])[1];
  const sheet = read(target ? (target.startsWith('/') ? target.slice(1) : 'xl/' + target) : 'xl/worksheets/sheet1.xml');
  if (!sheet) throw new Error('chybí list');
  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  const rows = [];
  for (const r of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const at = Number((/\br="(\d+)"/.exec(r[1]) || [])[1]) || rows.length + 1;
    if (at > MAX_ROWS * 5) break;
    while (rows.length < at - 1) rows.push([]);   // prázdné řádky Excel vynechává; čísla řádků mají sedět
    const row = [];
    for (const c of (r[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = (/\br="([A-Z]+)\d+"/.exec(c[1]) || [])[1], type = (/\bt="(\w+)"/.exec(c[1]) || [])[1];
      const col = ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
      if (col > 200) continue;
      const v = (/<v>([\s\S]*?)<\/v>/.exec(c[2] || '') || [])[1];
      row[col] = type === 's' ? (shared[Number(v)] || '') : type === 'inlineStr' ? texts(c[2] || '') : unxml(v || '');
    }
    rows.push(Array.from(row, x => x == null ? '' : x));
  }
  return rows;
}

function parseTable(buf) {
  if (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50) return parseXlsx(buf);
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch (e) { text = new TextDecoder('windows-1250').decode(buf); }   // CSV z českého Excelu
  return parseCsv(text);
}

// ---------- sloupce a kontrola řádků ----------
const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const COLS = {
  email: h => /^e?mail/.test(h),
  first: h => h === 'jmeno' || h === 'name' || /^jmenoap/.test(h) || /^celejmeno/.test(h),
  last: h => h === 'prijmeni',
  startNo: h => /^start/.test(h) || h === 'cislo' || h === 'stc',
  bike: h => /^motor/.test(h) || h === 'moto' || h === 'stroj'
};
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;
const clean = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);

function readRiders(rows) {
  const at = rows.findIndex(r => r.some(c => COLS.email(plain(c))));
  if (at < 0) return { error: 'V tabulce chybí sloupec e-mail. První řádek musí mít názvy sloupců: e-mail, jméno, startovní číslo, motorka.' };
  const head = rows[at].map(plain), col = {};
  for (const k of Object.keys(COLS)) col[k] = head.findIndex(COLS[k]);
  if (col.first < 0) return { error: 'V tabulce chybí sloupec jméno.' };
  if (col.startNo < 0) return { error: 'V tabulce chybí sloupec startovní číslo.' };
  const riders = [], emails = new Map(), numbers = new Map();
  rows.slice(at + 1).forEach((r, i) => {
    if (!r.some(c => String(c || '').trim())) return;
    const get = (k, n) => col[k] < 0 ? '' : clean(r[col[k]], n);
    const x = { line: at + i + 2, email: get('email', 200).toLowerCase(), name: clean(get('first', 120) + ' ' + get('last', 120), 120), startNo: null, bike: get('bike', 80), error: null };
    const no = get('startNo', 20).replace(/\.0+$/, '');
    if (/^\d{1,5}$/.test(no) && Number(no) > 0) x.startNo = Number(no);
    if (!x.email) x.error = 'Chybí e-mail.';
    else if (!EMAIL.test(x.email)) x.error = 'E-mail není platný.';
    else if (emails.has(x.email)) x.error = 'Stejný e-mail je už na řádku ' + emails.get(x.email) + '.';
    else if (!x.name) x.error = 'Chybí jméno.';
    else if (!no) x.error = 'Chybí startovní číslo.';
    else if (!x.startNo) x.error = 'Startovní číslo musí být celé číslo.';
    else if (numbers.has(x.startNo)) x.error = 'Stejné startovní číslo je už na řádku ' + numbers.get(x.startNo) + '.';
    if (!x.error) { emails.set(x.email, x.line); numbers.set(x.startNo, x.line); }
    riders.push(x);
  });
  if (!riders.length) return { error: 'V tabulce není žádný závodník.' };
  if (riders.length > MAX_ROWS) return { error: 'Tabulka má víc než ' + MAX_ROWS + ' řádků.' };
  return { riders };
}

module.exports = { parseTable, readRiders, makeCode, normCode };
