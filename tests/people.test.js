const test = require('node:test');
const assert = require('node:assert');
const { cleanArea, snap } = require('../people-api');

test('oblast se zaokrouhlí na ~5 km a poloměr se ořízne na 10–300', () => {
  const a = cleanArea({ lat: 49.8711, lng: 17.8756, radius_km: 9999, label: '  Opava  ' });
  assert.deepStrictEqual(a, { label: 'Opava', lat: 49.85, lng: 17.9, radius_km: 300 });
  assert.strictEqual(cleanArea({ lat: 49, lng: 17, radius_km: 1 }).radius_km, 10);
});
test('neplatná oblast se zahodí', () => {
  assert.strictEqual(cleanArea({ lat: 'x', lng: 1, radius_km: 50 }), null);
  assert.strictEqual(cleanArea({ lat: 95, lng: 1, radius_km: 50 }), null);
  assert.strictEqual(cleanArea(null), null);
});
test('snap je pravidelná mřížka', () => {
  assert.ok(Math.abs(snap(49.874) - 49.85) < 1e-9);
});
