const test = require('node:test');
const assert = require('node:assert');
const { routeNews, routePreview } = require('../posts-api')._test;

test('novinka o trase: text s povrchem', () => {
  const t = routeNews('Jeseníky', 'Honza', 87.34, 1240, { sotolina: 0.42, hlina: 0.08 });
  assert.match(t, /Přibyla nová trasa „Jeseníky“ od Honza\./);
  assert.match(t, /Délka 87,3 km/);
  assert.match(t, /šotolina 42 %/);
  assert.match(t, /hlína a ostatní 8 %/);
  assert.match(t, /převýšení 1\s?240 m/);
});

test('novinka o trase: bez povrchu a bez hlíny', () => {
  const t = routeNews('Krátká', null, 12.04, 0, null);
  assert.ok(!/šotolina/.test(t));
  assert.ok(!/převýšení/.test(t));
  assert.match(t, /od uživatele/);
  const u = routeNews('X', 'A', 150.6, 10, { sotolina: 0.5, hlina: 0 });
  assert.match(u, /Délka 151 km/);
  assert.ok(!/hlína/.test(u));
});

test('náhled trasy: málo bodů = žádný náhled, jinak ≤ 62 bodů v rozsahu 0–100', () => {
  assert.strictEqual(routePreview([[49, 17]]), null);
  const pts = []; for (let i = 0; i < 1000; i++) pts.push([49 + i * 0.0002, 17 + Math.sin(i / 50) * 0.01]);
  const p = routePreview(pts);
  const xy = p.d.split(' ').map(s => s.split(',').map(Number));
  assert.ok(xy.length >= 2 && xy.length <= 62);
  xy.forEach(([x, y]) => { assert.ok(x >= 0 && x <= 100.01); assert.ok(y >= 0 && y <= 100.01); });
  assert.ok(p.w <= 100 && p.h <= 100 && Math.max(p.w, p.h) > 99);
  // sever je nahoře: první bod (nejjižnější) má větší y než poslední (nejsevernější)
  assert.ok(xy[0][1] > xy[xy.length - 1][1]);
});
