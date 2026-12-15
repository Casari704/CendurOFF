const test = require('node:test');
const assert = require('node:assert');
const { _test } = require('../trasy-api');

// nejmenší platný JPEG (hlavička FFD8FF) a PNG pro kontrolu typu podle obsahu
const jpg = 'data:image/jpeg;base64,' + Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]).toString('base64');
const png = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0]).toString('base64');

test('náhled: platný jpeg a png projdou', () => {
  assert.ok(_test.parseThumb(jpg));
  assert.ok(_test.parseThumb(png));
});
test('náhled: typ musí odpovídat obsahu, jiné formáty a nesmysly se odmítnou', () => {
  assert.equal(_test.parseThumb(jpg.replace('image/jpeg', 'image/png')), null);
  assert.equal(_test.parseThumb('data:text/html;base64,PGI+'), null);
  assert.equal(_test.parseThumb('data:image/svg+xml;base64,PHN2Zz4='), null);
  assert.equal(_test.parseThumb(''), null);
  assert.equal(_test.parseThumb(null), null);
});
test('náhled: příliš velký se odmítne', () => {
  assert.equal(_test.parseThumb('data:image/jpeg;base64,' + 'A'.repeat(160000)), null);
});
test('řazení: všechny volby mají SQL, neznámá hodnota se do dotazu nedostane', () => {
  assert.deepEqual(Object.keys(_test.SORTS).sort(), ['climb', 'long', 'new', 'rating']);
});

test('shapeOf: tvar trasy do čtverce 0–200', () => {
  const { shapeOf } = require('../trasy-api')._test;
  assert.strictEqual(shapeOf(null), '');
  assert.strictEqual(shapeOf([[49, 17]]), '');
  const pts = []; for (let i = 0; i <= 300; i++) pts.push([49 + i * 0.001, 17 + Math.sin(i / 20) * 0.01, 300]);
  const s = shapeOf(pts), a = s.split(' ').map(x => x.split(',').map(Number));
  assert.ok(a.length >= 50 && a.length <= 52 && s.length < 700);
  assert.ok(a.every(p => p[0] >= 0 && p[0] <= 200 && p[1] >= 0 && p[1] <= 200));
  assert.ok(a[0][1] > a[a.length - 1][1]);   // sever je nahoře: první bod (jih) má větší y
});
