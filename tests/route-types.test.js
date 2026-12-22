const test = require('node:test');
const assert = require('node:assert');
const { typeError } = require('../route-types');
const u = role => ({ id: 1, role });

test('transportní trasu přidá jen moderátor a admin', () => {
  assert.ok(typeError(u('user'), 'transport'));
  assert.ok(typeError(null, 'transport'));
  assert.ok(typeError(u(undefined), 'transport'));
  assert.strictEqual(typeError(u('moderator'), 'transport'), '');
  assert.strictEqual(typeError(u('admin'), 'transport'), '');
});
test('Cenduro a Offroad přidá každý', () => {
  for (const t of ['cenduro', 'offroad']) assert.strictEqual(typeError(u('user'), t), '');
});
test('přepnutí na transportní hlídá, úpravu stávající transportní dovolí', () => {
  assert.ok(typeError(u('user'), 'transport', 'offroad'));
  assert.strictEqual(typeError(u('user'), 'transport', 'transport'), '');
  assert.strictEqual(typeError(u('user'), 'cenduro', 'transport'), '');
});
