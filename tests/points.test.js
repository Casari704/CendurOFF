const test = require('node:test');
const assert = require('node:assert');
const { DEFAULTS, _test } = require('../points-api');

const line = (lat0, lon0, n, dlat, dlon) => Array.from({ length: n }, (_, i) => [lat0 + i * dlat, lon0 + i * dlon, null]);

test('výchozí hodnoty bodů', () => {
  assert.strictEqual(DEFAULTS.start_credit, 30);
  assert.strictEqual(DEFAULTS.download_price, 10);
  assert.strictEqual(DEFAULTS.slots_free, 3);
});
test('trasa vystřižená z existující je odvozená', () => {
  const base = line(49.0, 17.0, 400, 0.0003, 0.0004);
  const cut = base.slice(100, 250);
  assert.strictEqual(_test.similarToExisting(cut, [base]), true);
});
test('jiná trasa odvozená není', () => {
  const base = line(49.0, 17.0, 400, 0.0003, 0.0004);
  const other = line(49.5, 17.5, 200, 0.0003, 0.0004);
  assert.strictEqual(_test.similarToExisting(other, [base]), false);
  assert.strictEqual(_test.similarToExisting(other, []), false);
});
test('trasa vedle (200 m) odvozená není', () => {
  const base = line(49.0, 17.0, 300, 0.0003, 0);
  const side = line(49.0, 17.003, 300, 0.0003, 0);
  assert.strictEqual(_test.similarToExisting(side, [base]), false);
});
