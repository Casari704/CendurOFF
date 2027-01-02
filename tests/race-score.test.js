const test = require('node:test');
const assert = require('node:assert');
const { score, at, rank, isLoop } = require('../public/race-score');

const LAT = 49.9, LON = 18.1, KX = 111195 * Math.cos(LAT * Math.PI / 180);
const pos = (x, y = 0) => [LAT + y / 111195, LON + x / KX];
const pt = (s, x, y = 0, acc = 5) => [s * 1000, ...pos(x, y), acc];
const ride = (from, to, v, t0 = 0, step = 1) => { const out = []; for (let x = from, t = t0; x <= to; x += v * step, t += step) out.push(pt(t, x)); return out; };
const P = (no, x, y = 0, radius = 35) => ({ no, lat: pos(x, y)[0], lon: pos(x, y)[1], radius });

test('bod se uzná do zadané vzdálenosti, i když leží mezi dvěma měřeními', () => {
  const r = score(ride(0, 2000, 25, 0, 4), { points: [P(1, 250, 30), P(2, 1050), P(3, 1500, 40), P(4, 1500, 40, 50)] });   // měření po 100 m
  assert.deepStrictEqual(r.hits.map(h => h[0]), [1, 2, 4]);
  assert.ok(Math.abs(r.km - 2) < 0.02, String(r.km));
  assert.deepStrictEqual(r.flags, []);
});
test('výpadek GPS: km vzdušnou čarou, bod uvnitř se neuzná, admin dostane upozornění', () => {
  const r = score([...ride(0, 500, 15), ...ride(3000, 3500, 15, 300)], { points: [P(1, 250), P(2, 1500), P(3, 3200)] });
  assert.deepStrictEqual(r.hits.map(h => h[0]), [1, 3]);
  assert.ok(Math.abs(r.km - 3.5) < 0.05, String(r.km));
  assert.deepStrictEqual(r.flags.map(f => f.type), ['gap']);
});
test('stání ani nepřesné polohy km nepřidají', () => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - 0.5;
  const still = Array.from({ length: 1800 }, (_, i) => pt(i, rnd() * 12, rnd() * 12));
  const bad = Array.from({ length: 50 }, (_, i) => pt(i + 0.5, 900 * rnd(), 0, 300));
  assert.ok(score([...still, ...bad], {}).km < 0.1, String(score(still, {}).km));
});
test('jednotlivý skok se zahodí, trvalý přesun se přijme a označí; nereálná rychlost se označí', () => {
  const one = ride(0, 1000, 10); one.splice(50, 0, pt(49.5, 20000));
  const a = score(one, { points: [P(1, 20000)] });
  assert.deepStrictEqual([a.hits, a.flags], [[], []]); assert.ok(a.km < 1.05);
  const b = score([...ride(0, 500, 10), ...ride(20000, 20500, 10, 60)], {});
  assert.deepStrictEqual(b.flags.map(f => f.type), ['jump']);
  assert.ok(score(ride(0, 3000, 55), {}).flags.some(f => f.type === 'speed'));
});
test('trasa: procenta projeté části, opakovaný průjezd nepřidá', () => {
  const route = [pos(0), pos(10000)];
  const half = score(ride(0, 5000, 20), { route });
  assert.ok(half.percent > 49 && half.percent < 52, String(half.percent));
  assert.strictEqual(score([...ride(0, 5000, 20), ...ride(0, 5000, 20, 600)], { route }).percent, half.percent);
  assert.strictEqual(score(ride(0, 10000, 20), { route }).percent, 100);
  assert.strictEqual(score([], { route }).percent, 0);
});
test('výsledek k dřívějšímu času neprozradí novější body ani km', () => {
  const r = score(ride(0, 6000, 10), { points: [P(1, 1000), P(2, 5000)] }), x = at(r, 300000);
  assert.deepStrictEqual(x.hits.map(h => h[0]), [1]);
  assert.ok(x.km <= 3 && x.km > 2); assert.ok(x.last <= 300000);
  assert.strictEqual(at(r, 1e9), r);
});
test('pořadí orientačního závodu: nejmíň km se všemi body, bez nich žádné místo, shoda má stejné místo', () => {
  const rows = [{ id: 'a', hits: 3, km: 50 }, { id: 'b', hits: 3, km: 40.001 }, { id: 'c', hits: 2, km: 10 }, { id: 'd', hits: 3, km: 40.002 }, { id: 'e', hits: 2, km: 9 }, { id: 'f', hits: 3, km: 1, out: true }];
  assert.deepStrictEqual(rank(rows, { type: 'orientacni', total: 3 }).map(r => [r.id, r.rank, r.done]),
    [['b', 1, true], ['d', 1, true], ['a', 3, true], ['e', null, false], ['c', null, false], ['f', null, false]]);
});
test('pořadí trasy: na čas podle času, jinak bez pořadí', () => {
  const rows = [{ id: 'a', percent: 90, seconds: 500 }, { id: 'b', percent: 80, seconds: 400 }, { id: 'c', percent: 79, seconds: 10 }, { id: 'd', percent: 95, seconds: 1, riding: true }, { id: 'e', percent: 10, seconds: 450, accepted: true }];
  assert.deepStrictEqual(rank(rows, { type: 'trasa', timed: true, min_percent: 80 }).map(r => [r.id, r.rank]), [['b', 1], ['e', 2], ['a', 3], ['d', null], ['c', null]]);
  assert.deepStrictEqual(rank(rows, { type: 'trasa', timed: false, min_percent: 80 }).map(r => [r.id, r.rank, r.done]), [['d', null, true], ['a', null, true], ['b', null, true], ['e', null, true], ['c', null, false]]);
});
test('celodenní stopa se spočítá rychle', () => {
  const route = Array.from({ length: 4000 }, (_, i) => pos(i * 50)), pts = ride(0, 200000, 7), t0 = Date.now();
  score(pts, { route, points: Array.from({ length: 20 }, (_, i) => P(i + 1, i * 5000)) });
  assert.ok(Date.now() - t0 < 1500, (Date.now() - t0) + ' ms');
});

// okruh 4 km: čtverec 1 × 1 km, start v rohu
const SQ = [[0, 0], [1000, 0], [1000, 1000], [0, 1000], [0, 0]], sq = d => { const k = ((d % 4000) + 4000) % 4000, i = Math.floor(k / 1000), f = k - i * 1000; return [SQ[i][0] + (SQ[i + 1][0] - SQ[i][0]) * f / 1000, SQ[i][1] + (SQ[i + 1][1] - SQ[i][1]) * f / 1000]; };
const LOOP = SQ.map(p => pos(...p));
// úseky [odkud m, kam m, m/s] nebo [stání s]; poloha jednou za sekundu
const lapRide = parts => { const out = []; let t = 0, d = parts[0][0]; for (const p of parts) { if (p.length === 1) { for (let i = 0; i < p[0]; i++) out.push(pt(t++, ...sq(d))); continue; } for (d = p[0]; d < p[1]; d += p[2]) out.push(pt(t++, ...sq(d))); d = p[1]; } out.push(pt(t, ...sq(d))); return out; };
const secs = r => r.laps.map(l => Math.round((l[1] - l[0]) / 1000)), near = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= 3);

test('okruh se pozná podle konce u začátku', () => {
  assert.deepStrictEqual([isLoop(LOOP), isLoop(LOOP.slice(0, 4)), isLoop([pos(0), pos(10000)]), isLoop([])], [true, false, false, false]);
});
test('okruh: kola se počítají sama při průjezdu startem, zastávka na startu se nepočítá', () => {
  const r = score(lapRide([[-300, 4000, 10], [4000, 8000, 20], [8000, 8600, 16]]), { route: LOOP, min_percent: 80 });
  assert.ok(near(secs(r), [400, 200]), String(secs(r))); assert.strictEqual(r.laps[0][1], r.laps[1][0]);
  assert.ok(r.now.percent > 12 && r.now.percent < 20, String(r.now.percent)); assert.ok(r.now.delta > 3 && r.now.delta < 12, String(r.now.delta)); assert.strictEqual(r.now.t0, r.laps[1][1]);
  const s = score(lapRide([[0, 0, 1], [120], [0, 4000, 10], [300], [4000, 8000, 10]]), { route: LOOP, min_percent: 80 });
  assert.ok(near(secs(s), [400, 400]), String(secs(s)));
});
test('okruh: nedojeté kolo ani návrat na start po kousku se nepočítá, procenta se neposčítají z různých kol', () => {
  assert.deepStrictEqual(score(lapRide([[0, 3900, 10]]), { route: LOOP, min_percent: 80 }).laps, []);
  const back = [...lapRide([[0, 1000, 10]]), ...Array.from({ length: 101 }, (_, i) => pt(101 + i, 1000 - i * 10)), ...lapRide([[0, 4000, 10]]).map(p => [p[0] + 205000, ...p.slice(1)])];
  const r = score(back, { route: LOOP, min_percent: 80 }); assert.ok(near(secs(r), [400]), String(secs(r)));
  // půlka okruhu tam a zpátky nikdy nedá celé kolo
  const half = d => pt(d / 10, ...sq(d % 4000 < 2000 ? d % 2000 : 2000 - d % 2000)); assert.deepStrictEqual(score(Array.from({ length: 1200 }, (_, i) => half(i * 10)), { route: LOOP, min_percent: 80 }).laps, []);
});
test('okruh: dřívější stav neprozradí novější kolo; v pořadí je jezdec hned po prvním kole', () => {
  const r = score(lapRide([[0, 8000, 10]]), { route: LOOP, min_percent: 80 }); assert.strictEqual(r.laps.length, 2); assert.strictEqual(at(r, 500000).laps.length, 1);
  const rows = [{ id: 'a', percent: 100, seconds: 300, laps: 2, riding: true }, { id: 'b', percent: 99, laps: 0 }, { id: 'c', percent: 100, seconds: 290, laps: 1 }, { id: 'd', percent: 70, seconds: 400, laps: 0, accepted: true }];
  assert.deepStrictEqual(rank(rows, { type: 'trasa', timed: true, min_percent: 80 }).map(x => [x.id, x.rank]), [['c', 1], ['a', 2], ['d', 3], ['b', null]]);
});
