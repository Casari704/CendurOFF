const test = require('node:test');
const assert = require('node:assert');
const { KRAJE, regionAt, regionsFor } = require('../kraje');

const line = (a, b, n) => Array.from({ length: n }, (_, i) => [a[0] + (b[0] - a[0]) * i / (n - 1), a[1] + (b[1] - a[1]) * i / (n - 1), null]);

test('města spadají do správných krajů', () => {
  const city = { CZ10:[50.0755,14.4378], CZ20:[50.1432,14.1020], CZ31:[48.9745,14.4743], CZ32:[49.7384,13.3736], CZ41:[50.2319,12.8720], CZ42:[50.6607,14.0323],
    CZ51:[50.7663,15.0543], CZ52:[50.2092,15.8328], CZ53:[50.0343,15.7812], CZ63:[49.3961,15.5912], CZ64:[49.1951,16.6068], CZ71:[49.5938,17.2509], CZ72:[49.2242,17.6628], CZ80:[49.8209,18.2625] };
  for (const [code, [lat, lon]] of Object.entries(city)) assert.equal(regionAt(lat, lon), code, code);
  assert.equal(Object.keys(KRAJE).length, 14);
});
test('Praha je díra ve Středočeském kraji, ne jeho součást', () => {
  assert.equal(regionAt(50.0755, 14.4378), 'CZ10');
  assert.equal(regionAt(50.2, 14.1), 'CZ20');
});
test('místa mimo ČR nemají kraj', () => {
  assert.equal(regionAt(48.1486, 17.1077), null);   // Bratislava
  assert.equal(regionAt(50.2599, 19.0216), null);   // Katovice
});
test('trasa přes hranici krajů patří do obou', () => {
  assert.deepEqual(regionsFor(line([49.5938, 17.2509], [49.2242, 17.6628], 200)), ['CZ71', 'CZ72']);   // Olomouc -> Zlín
});
test('trasa uvnitř jednoho kraje, mimo ČR a prázdná', () => {
  assert.deepEqual(regionsFor(line([49.80, 18.20], [49.85, 18.30], 100)), ['CZ80']);
  assert.deepEqual(regionsFor(line([48.1, 17.0], [48.2, 17.2], 100)), []);
  assert.deepEqual(regionsFor([]), []);
  assert.deepEqual(regionsFor(null), []);
});
test('krátký zásah do sousedního kraje se nepočítá, delší ano', () => {
  // dlouhá trasa v Moravskoslezském kraji, jen jeden bod těsně za hranicí
  const base = line([49.80, 18.20], [49.85, 18.30], 300);
  const withOne = base.concat([[49.2242, 17.6628, null]]);
  assert.deepEqual(regionsFor(withOne), ['CZ80']);
});
