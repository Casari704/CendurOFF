const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { GRID, cellAt, cellOf, codedName, fillCodes } = require('../grid');
const line = (a, b, n = 50) => Array.from({ length: n }, (_, i) => [a[0] + (b[0] - a[0]) * i / (n - 1), a[1] + (b[1] - a[1]) * i / (n - 1), null]);

test('O4/11 = nad vodorovnou čárou 4 a napravo od svislé čáry 11', () => {
  assert.equal(cellAt(49.94, 17.90), '4/11');    // Opava
  assert.equal(cellAt(49.85, 18.54), '4/11');    // Karviná
  assert.equal(cellAt(49.80, 17.45), '4/9');     // vlevo od čáry 11
  assert.equal(cellAt(50.05, 17.90), '6/11');    // nad čárou 6
  assert.equal(cellAt(49.40, 17.90), '2/11');    // pod čárou 4
  assert.equal(cellAt(50.77, 15.05), '8/5');     // Liberec
  assert.equal(cellAt(49.70, 18.70), '4/13');
  assert.equal(cellAt(49.5, 17.6), '4/11');      // přesně na čarách
});
test('mimo síť není žádný čtverec', () => {
  assert.equal(cellAt(44.8, 15.8), null);        // Željava
  assert.equal(cellAt(50.0, 12.2), null);
  assert.equal(cellAt(51.2, 22.5), null);        // Lublin
});
test('trasa přes víc čtverců patří tam, kde vede nejvíc kilometrů', () => {
  assert.equal(cellOf(line([49.8, 17.3], [49.8, 17.7])), '4/9');
  assert.equal(cellOf(line([49.8, 17.5], [49.8, 17.9])), '4/11');
  assert.equal(cellOf([[49.8, 17.5], [49.8, 17.9]]), '4/11');          // jen dva body
  // hustota bodů nerozhoduje, rozhoduje délka
  assert.equal(cellOf(line([49.8, 17.55], [49.8, 17.59], 500).concat(line([49.8, 17.61], [49.8, 17.9], 5))), '4/11');
  assert.equal(cellOf(line([44.8, 15.8], [44.9, 15.9])), '');
  assert.equal(cellOf(null), '');
});
test('značka v názvu: přidá, opraví, neopakuje, ubere', () => {
  assert.equal(codedName('Karviná', 'cenduro', '4/11'), 'O4/11 Karviná');
  assert.equal(codedName('O4/11 Karviná', 'offroad', '4/11'), 'O4/11 Karviná');
  assert.equal(codedName('O6/11 Vávrovice', 'cenduro', '4/11'), 'O4/11 Vávrovice');
  assert.equal(codedName('O 4/9-2 - Lesy', 'offroad', '4/11'), 'O4/11 Lesy');
  assert.equal(codedName('O4/9 OFF Kolem Budišovky', 'cenduro', '4/9'), 'O4/9 OFF Kolem Budišovky');
  assert.equal(codedName('O4/11 Lesy', 'transport', '4/11'), 'Lesy');
  assert.equal(codedName('O4/11 Lesy', 'offroad', ''), 'Lesy');
  assert.equal(codedName('Okruh kolem Landeku', 'offroad', '4/11'), 'O4/11 Okruh kolem Landeku');
});
test('čísla sítě a transportní trasy se nemění', () => {
  assert.equal(codedName('T06A - TCT Sever', 'transport', '8/5'), 'T06A - TCT Sever');
  assert.equal(codedName('TCT05B Sever', 'transport', '8/5'), 'TCT05B Sever');
  assert.equal(codedName('S02 kolem Brna', 'cenduro', '2/9'), 'S02 kolem Brna');
  assert.equal(codedName('Z-BiH - Nad Željavou', 'offroad', ''), 'Z-BiH - Nad Željavou');
});
test('stejná síť na serveru i v mapě', () => {
  const src = fs.readFileSync(path.join(__dirname, '../public/grid-layer.js'), 'utf8');
  assert.equal(Number(/lon0:\s*([\d.]+)/.exec(src)[1]), GRID.lon0);
  assert.equal(Number(/dlon:\s*([\d.]+)/.exec(src)[1]), GRID.dlon);
  assert.deepEqual(JSON.parse(/lats:\s*(\[[^\]]+\])/.exec(src)[1]), GRID.lats);
});
test('doplnění po nasazení přejmenuje jen to, co má jinou značku', async () => {
  const db = [{ id: 1, name: 'O6/11 A', route_type: 'cenduro', points: line([49.8, 17.8], [49.9, 17.9]), grid_code: null },
    { id: 2, name: 'T04A B', route_type: 'transport', points: line([49.8, 17.8], [49.9, 17.9]), grid_code: null }];
  const pool = { query: async (q, a) => {
    if (/^SELECT id/.test(q)) return { rows: db.filter(r => r.grid_code === null).map(r => ({ id: r.id })) };
    if (/^SELECT name/.test(q)) return { rows: db.filter(r => r.id === a[0]).map(r => ({ ...r })) };
    const r = db.find(x => x.id === a[2] && x.name === a[3]); r.grid_code = a[0]; r.name = a[1]; return { rowCount: 1 };
  } };
  const log = console.log; console.log = () => {};
  try { assert.deepEqual(await fillCodes(pool), { checked: 2, renamed: 1 }); assert.deepEqual(await fillCodes(pool), { checked: 0, renamed: 0 }); } finally { console.log = log; }
  assert.deepEqual(db.map(r => r.name), ['O4/11 A', 'T04A B']);
});
