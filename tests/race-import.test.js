const test = require('node:test');
const assert = require('node:assert');
const { parseTable, readRiders, makeCode, normCode } = require('../race-import');
const { xlsxBuild } = require('../export-zip');

const CSV = 'E-mail;Jméno;Startovní číslo;Motorka\r\nJan@Example.cz;Jan Novák;12;"KTM ""690"" ; R"\r\n';

test('CSV z českého Excelu (windows-1250) i UTF-8 dá stejný výsledek', () => {
  const win = Buffer.from([...CSV].map(c => ({ 'é': 0xE9, 'í': 0xED, 'č': 0xE8, 'á': 0xE1 }[c] || c.charCodeAt(0))));
  for (const buf of [Buffer.from('\uFEFF' + CSV), win]) {
    assert.deepStrictEqual(readRiders(parseTable(buf)).riders, [{ line: 2, email: 'jan@example.cz', name: 'Jan Novák', startNo: 12, bike: 'KTM "690" ; R', error: null }]);
  }
});
test('Excel: pořadí sloupců, číslo jako číslo, jméno a příjmení zvlášť, prázdná buňka uprostřed', () => {
  const buf = xlsxBuild([{ name: 'Jezdci', columns: [{ title: 'Startovní číslo' }, { title: 'Jméno' }, { title: 'Příjmení' }, { title: 'Motorka' }, { title: 'E-mail' }], rows: [[7, 'Eva', 'Malá & syn', null, 'eva@example.cz']] }]);
  assert.deepStrictEqual(readRiders(parseTable(buf)).riders, [{ line: 2, email: 'eva@example.cz', name: 'Eva Malá & syn', startNo: 7, bike: '', error: null }]);
});
test('chyby řádků: e-mail, číslo, duplicity', () => {
  const r = readRiders(parseTable(Buffer.from('email,jméno,číslo\na@x.cz,A,1\nspatne,B,2\nA@x.cz,C,3\nd@x.cz,D,1\ne@x.cz,E,\nf@x.cz,F,0\n,,\n')));
  assert.deepStrictEqual(r.riders.map(x => !!x.error), [false, true, true, true, true, true]);
  assert.match(r.riders[2].error, /řádku 2/);
});
test('chybějící sloupec se řekne', () => {
  assert.match(readRiders([['jméno', 'číslo']]).error, /e-mail/);
  assert.match(readRiders([['email', 'jméno']]).error, /startovní číslo/);
});
test('kód nemá zaměnitelné znaky a jde napsat malými písmeny i bez pomlčky', () => {
  const c = makeCode();
  assert.match(c, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.strictEqual(normCode(' ' + c.toLowerCase().replace('-', ' ')), c.replace('-', ''));
});
