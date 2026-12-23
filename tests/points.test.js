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

test('v5.312: kopie originálu s řídkými body (po ~300 m) je odvozená', () => {
  const sparse = [], dense = [];
  for (let i = 0; i <= 20; i++) sparse.push([49.0 + i * 0.0027, 17.0]);       // ~300 m mezi body
  for (let i = 0; i <= 600; i++) dense.push([49.0 + i * 0.0000900, 17.0003]);  // kopie ~25 m vedle, hustě
  assert.strictEqual(_test.similarToExisting(dense, [sparse]), true);
});
test('v5.312: trasa 120 m vedle řídkého originálu odvozená není', () => {
  const sparse = [], side = [];
  for (let i = 0; i <= 20; i++) sparse.push([49.0 + i * 0.0027, 17.0]);
  for (let i = 0; i <= 600; i++) side.push([49.0 + i * 0.00009, 17.0017]);
  assert.strictEqual(_test.similarToExisting(side, [sparse]), false);
});
