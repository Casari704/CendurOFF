const test = require('node:test');
const assert = require('node:assert');
const { cleanArea, snap, maxRFor, capRadius } = require('../people-api');

test('oblast se zaokrouhlí na ~5 km a poloměr se ořízne na 5–50', () => {
  const a = cleanArea({ lat: 49.8711, lng: 17.8756, radius_km: 9999, label: '  Opava  ' });
  assert.deepStrictEqual(a, { label: 'Opava', lat: 49.85, lng: 17.9, radius_km: 50 });
  assert.strictEqual(cleanArea({ lat: 49, lng: 17, radius_km: 1 }).radius_km, 5);
});
test('neplatná oblast se zahodí', () => {
  assert.strictEqual(cleanArea({ lat: 'x', lng: 1, radius_km: 50 }), null);
  assert.strictEqual(cleanArea({ lat: 95, lng: 1, radius_km: 50 }), null);
  assert.strictEqual(cleanArea(null), null);
});
test('snap je pravidelná mřížka', () => {
  assert.ok(Math.abs(snap(49.874) - 49.85) < 1e-9);
});

test('poloměr podle počtu oblastí: 40 / 30 / 20 km', () => {
  assert.deepStrictEqual([1, 2, 3].map(maxRFor), [40, 30, 20]);
  assert.deepStrictEqual(capRadius([{ radius_km: 50 }, { radius_km: 25 }, { radius_km: 10 }]).map(a => a.radius_km), [20, 20, 10]);
});
