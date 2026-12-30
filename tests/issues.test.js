const test = require('node:test'); const assert = require('node:assert');
const { distToRouteM, words, cleanText, TYPES } = require('../issues-api');
const route = [[49.80, 17.80], [49.80, 17.81], [49.81, 17.81]];   // vodorovný a svislý úsek
test('hlášení: vzdálenost bodu od trasy', () => {
  assert.ok(distToRouteM(route, 49.80, 17.805) < 1);                 // na trase
  const d = distToRouteM(route, 49.8009, 17.805);                    // ~100 m severně od úseku
  assert.ok(d > 90 && d < 110, 'd=' + d);
  assert.ok(distToRouteM(route, 49.82, 17.90) > 1000);               // daleko
  assert.strictEqual(distToRouteM([], 49, 17), Infinity);
});
test('hlášení: slova a čištění popisu', () => {
  assert.strictEqual(words('  zavřená   cesta  kvůli těžbě '), 4);
  assert.strictEqual(words(''), 0);
  assert.strictEqual(cleanText('  a \n  b  ', 10), 'a b');
});
test('body: druhy na webu a na serveru se shodují', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../public/issues.js'), 'utf8');
  const web = Object.fromEntries([...src.match(/const TYPES = \{([^}]*)\}/)[1].matchAll(/(\w+):'([^']+)'/g)].map(m => [m[1], m[2]]));
  assert.deepStrictEqual(Object.keys(web), ['prekazka', 'nebezpeci', 'zajimavy', 'nebezpecny', 'jine']);
  for (const k of Object.keys(web)) assert.strictEqual(TYPES[k], web[k]);
  assert.ok(TYPES.neurceno && TYPES.zavrena);   // otazník a starší hlášení
});
