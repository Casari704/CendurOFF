// Jízda, živá mapa, pořadí a opravy proti skutečnému serveru a prázdné ZKUŠEBNÍ databázi (viz races-db.test.js)
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');

const DB = process.env.TEST_DATABASE_URL_2, PORT = 3986, URL_ = 'http://127.0.0.1:' + PORT;
const LAT = 49.9, LON = 18.1, KX = 111195 * Math.cos(LAT * Math.PI / 180), MIN = 60000;
const pos = (x, y = 0) => [LAT + y / 111195, LON + x / KX];

test('závod od startu po potvrzené výsledky', { skip: !DB && 'chybí TEST_DATABASE_URL_2' }, async t => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: DB }); t.after(() => pool.end());
  const q = async (s, p) => (await pool.query(s, p)).rows;
  const has = (await q(`SELECT to_regclass('public.users') AS t`))[0].t;
  assert.ok(!has || (await q('SELECT COUNT(*)::int AS n FROM users'))[0].n === 0, 'databáze není prázdná, test ji nesmí použít');
  const srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, DATABASE_URL: DB, PORT, JWT_SECRET: 'test', NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => srv.kill());
  await new Promise((ok, no) => { srv.stdout.on('data', d => /běží na portu/.test(d) && ok()); srv.on('exit', c => no(new Error('server skončil ' + c))); });
  const call = async (method, url, token, body, headers) => {
    const r = await fetch(URL_ + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { code: r.status, headers: r.headers, data: await r.json().catch(() => null) };
  };
  const reg = async nick => {
    const x = { username: nick.toLowerCase() + '@x.cz', password: 'heslo', displayName: nick };
    const r = await call('POST', '/api/auth/register', null, x);
    if (r.data.token) return r.data.token;
    await q('UPDATE users SET is_approved = true');
    return (await call('POST', '/api/auth/login', null, x)).data.token;
  };
  const admin = await reg('Admin'); await q(`UPDATE users SET role = 'admin'`);
  const A = await reg('Alena'), B = await reg('Bohous'), C = await reg('Cyril'), X = await reg('Xaver');
  const day = new Date().toISOString().slice(0, 10);
  const make = async (title, type) => (await call('POST', '/api/admin/races', admin, { title, type, dateFrom: day, place: 'Benešov' })).data.id;
  const race = await make('Orientační', 'orientacni'), R = '/api/races/' + race, AR = '/api/admin/races/' + race;
  const P = [1, 2, 3].map(no => ({ no, name: 'B' + no, lat: pos(no * 1000)[0], lon: pos(no * 1000)[1], radius: 35 }));
  await call('PUT', AR, admin, { title: 'Orientační', points: P });
  const uid = async n => (await q('SELECT id FROM users WHERE display_name = $1', [n]))[0].id;
  const state = (s, r = AR) => call('POST', r + '/state', admin, { state: s });
  const dev = n => 'telefon-' + n;
  const start = (tk, device, more, r = R) => call('POST', r + '/start', tk, { device, rules: true, location: true, ...more });
  const send = (tk, device, seq, points, r = R) => call('POST', r + '/track', tk, { device, seq, points });
  // posune start do minulosti, ať jde poslat stopa za poslední hodinu
  const back = min => q(`UPDATE race_rides SET started_at = now() - $1 * interval '1 minute', device_since = now() - $1 * interval '1 minute' WHERE finished_at IS NULL`, [min]);
  const line = (x0, x1, t0, y = 0, v = 10) => { const o = []; for (let x = x0, s = 0; x <= x1; x += v, s++) o.push([t0 + s * 1000, ...pos(x, y), 5]); return o; };
  const res = async (r = R) => (await call('GET', r + '/results')).data;
  const force = () => call('GET', AR + '/board', admin);

  await t.test('přidání registrovaných členů a vlastní přihlášení kódem závodu', async () => {
    assert.strictEqual((await call('GET', AR + '/candidates', A)).code, 403);
    const c = (await call('GET', AR + '/candidates?q=alen', admin)).data;
    assert.deepStrictEqual(c.map(x => x.nick), ['Alena']);
    assert.deepStrictEqual((await call('GET', AR + '/candidates?q=%25', admin)).data, []);
    const ids = [await uid('Alena'), await uid('Bohous')];
    assert.strictEqual((await call('POST', AR + '/entries', admin, { userIds: ids })).data.added, 2);
    assert.strictEqual((await call('POST', AR + '/entries', admin, { userIds: ids })).data.added, 0);
    assert.deepStrictEqual((await call('GET', AR + '/entries', admin)).data.map(x => [x.start_no, x.nick]), [[1, 'Alena'], [2, 'Bohous']]);
    assert.strictEqual((await call('PUT', AR + '/join-code', admin, { code: 'ben-esov' })).data.joinCode, 'BENESOV');
    assert.ok(!/BENESOV/.test(JSON.stringify((await call('GET', R, C)).data)));
    assert.strictEqual((await call('POST', R + '/join', C, {})).code, 403);
    assert.strictEqual((await call('POST', R + '/join', C, { code: 'spatny' })).code, 403);
    assert.strictEqual((await call('POST', R + '/join', C, { code: 'Benesov' })).code, 200);
    const c3 = (await call('GET', AR + '/entries', admin)).data.find(x => x.nick === 'Cyril').id;
    assert.strictEqual((await call('PUT', AR + '/entries/' + c3, admin, { startNo: 3 })).code, 200);
    for (let i = 0; i < 10; i++) await call('POST', R + '/join', X, { code: 'x' + i });
    assert.strictEqual((await call('POST', R + '/join', X, { code: 'benesov' })).code, 429);
  });

  await t.test('start: jen otevřený závod, jen se souhlasem, opakování nezaloží druhou jízdu, jiný telefon jen po převzetí', async () => {
    assert.strictEqual((await start(A, dev(1))).code, 409);
    await state('open');
    assert.strictEqual((await start(X, dev(9))).code, 403);
    assert.strictEqual((await start(A, dev(1), { location: false })).code, 400);
    const s = await start(A, dev(1)); assert.strictEqual(s.code, 200);
    assert.strictEqual((await start(A, dev(1))).data.ride.started, s.data.ride.started);
    assert.strictEqual((await start(A, dev(2))).code, 409);
    await start(B, dev(3));
    assert.strictEqual((await state('draft')).code, 409);
    const second = await make('Druhý', 'orientacni'), S = '/api/admin/races/' + second;
    await call('PUT', S, admin, { title: 'Druhý', points: P }); await call('POST', S + '/entries', admin, { userIds: [await uid('Alena')] }); await state('open', S);
    assert.match((await start(A, dev(1), {}, '/api/races/' + second)).data.error, /Nejdřív dokonči/);
  });

  const now = Date.now();
  await t.test('stopa: dávky na přeskáčku a dvakrát, polohy před startem se zahodí', async () => {
    await back(60);
    const all = line(0, 2500, now - 50 * MIN);   // body 1 a 2 před 50 minutami
    await send(A, dev(1), 1, [[now - 90 * MIN, ...pos(3000), 5], ...all.slice(0, 100)]);
    await send(A, dev(1), 3, all.slice(200)); await send(A, dev(1), 2, all.slice(100, 200));
    assert.strictEqual((await send(A, dev(1), 2, all.slice(100, 200))).code, 200);
    assert.strictEqual((await send(A, dev(1), 4, [[NaN, 1, 2], ['x', 1, 2], [now, 91, 0]])).code, 200);
    assert.strictEqual((await send(A, dev(1), 5, 'x')).code, 400);
    assert.strictEqual((await send(C, dev(5), 1, all)).code, 409);
    const me = (await call('GET', R + '/me', A)).data.result;
    assert.deepStrictEqual([me.hits, me.total, me.status], [[1, 2], 3, 'na trase']);
    assert.ok(Math.abs(me.km - 2.5) < 0.03, String(me.km));
  });

  await t.test('poloha mladší než 5 minut se k ostatním nedostane z mapy ani z výsledků, adminovi ano', async () => {
    await send(A, dev(1), 6, line(2510, 3100, now - 2 * MIN));   // bod 3 před 2 minutami
    await force();
    const live = tk => call('GET', R + '/live', tk);
    const b = (await live(B)).data.riders.find(x => x.startNo === 1), a = (await live(admin)).data.riders.find(x => x.startNo === 1);
    assert.ok(b.ageSeconds >= 300); assert.ok(a.ageSeconds < 130, String(a.ageSeconds));
    assert.ok(b.lon < pos(2600)[1]); assert.ok(Math.abs(a.lon - pos(3100)[1]) < 1e-3);
    assert.strictEqual(b.lat, Math.round(b.lat * 1000) / 1000);
    assert.strictEqual((await live(X)).code, 403); assert.strictEqual((await live(null)).code, 403);
    const r = (await res()).results.find(x => x.startNo === 1);
    assert.deepStrictEqual([r.points, r.done, r.status], [2, false, 'na trase']); assert.ok(r.km < 2.6);
    assert.strictEqual((await call('GET', R + '/me', A)).data.result.points, 3);
    assert.strictEqual((await call('PUT', AR + '/live', admin, { public: true })).code, 409);   // už se jede
  });

  await t.test('převzetí jiným telefonem: starý smí doposlat jen starší polohy', async () => {
    assert.strictEqual((await start(B, dev(4), { takeover: true })).code, 200);
    await q(`UPDATE race_rides SET device_since = now() - interval '30 minutes' WHERE device = $1`, [dev(4)]);
    const r = await send(B, dev(3), 1, [...line(0, 1100, now - 40 * MIN), ...line(5000, 5100, now - 20 * MIN)]);
    assert.strictEqual(r.data.moved, true);
    await send(B, dev(4), 1, line(1110, 3100, now - 29 * MIN, 0, 10));
    const me = (await call('GET', R + '/me', B)).data.result;
    assert.deepStrictEqual(me.hits, [1, 2, 3]); assert.ok(me.km < 3.2, String(me.km));
  });

  await t.test('Hotovo: vlastní výsledek hned, sdílení polohy skončí, pozdní dávka z doby jízdy se přijme', async () => {
    assert.strictEqual((await call('POST', R + '/finish', A, { t: now - 1 * MIN })).code, 200);
    const me = (await call('GET', R + '/me', A)).data;
    assert.deepStrictEqual([me.result.status, me.result.done, me.result.points], ['v cíli', true, 3]);
    assert.ok(!(await call('GET', R + '/live', B)).data.riders.some(x => x.startNo === 1));
    assert.strictEqual((await res()).results.find(x => x.startNo === 1).status, 'na trase');   // cíl se ostatním ukáže také až za 5 minut
    await send(A, dev(1), 7, line(3100, 9000, now));   // po Hotovo už se nepočítá
    assert.ok((await call('GET', R + '/me', A)).data.result.km < 3.2);
    assert.strictEqual((await start(A, dev(1))).code, 409);
  });

  const entry = async n => (await q('SELECT x.id FROM race_entries x JOIN users u ON u.id = x.user_id WHERE x.race_id = $1 AND u.display_name = $2', [race, n]))[0].id;
  const fix = async (n, body) => call('POST', AR + '/entries/' + await entry(n) + '/fix', admin, body);
  const order = async () => (await force()).data.riders.filter(x => x.rank || x.started).sort((a, b) => (a.rank || 99) - (b.rank || 99)).map(x => [x.nick, x.rank, x.hits]);

  await t.test('ukončení: přijme stopu zaznamenanou před ním; oprava se projeví v pořadí a je v deníku', async () => {
    await start(C, dev(5)); await q(`UPDATE race_rides SET started_at = now() - interval '60 minutes', device_since = now() - interval '60 minutes' WHERE device = $1`, [dev(5)]);
    assert.strictEqual((await state('closed')).code, 200);
    await send(C, dev(5), 1, [...line(0, 2100, now - 30 * MIN), [Date.now() + 30000, ...pos(3000), 5]]);
    assert.deepStrictEqual((await call('GET', R + '/live', A)).data.riders, []);
    const o = await order();
    assert.deepStrictEqual(o.map(x => x[2]), [3, 3, 2]); assert.strictEqual(o[2][0], 'Cyril');
    const c = (await res()).results.find(x => x.startNo === 3);   // bez všech bodů: výsledek je vidět a je u něj napsané proč nemá místo
    assert.deepStrictEqual([c.rank, c.points, c.status], [null, 2, 'nemá všechny body (chybí 1)']);
    assert.strictEqual((await call('GET', AR + '/board', A)).code, 403);
    assert.strictEqual((await fix('Cyril', { kind: 'add', pointNo: 3 })).code, 400);   // bez důvodu ne
    assert.strictEqual((await fix('Cyril', { kind: 'add', pointNo: 9, reason: 'omyl' })).code, 400);
    assert.strictEqual((await fix('Cyril', { kind: 'add', pointNo: 3, reason: 'fotka u bodu' })).code, 200);
    await fix(o[0][0], { kind: 'remove', pointNo: 1, reason: 'zkratka' });
    await fix(o[1][0], { kind: 'out', reason: 'jízda po poli' });
    const n = await order();
    assert.deepStrictEqual(n, [['Cyril', 1, 3], [o[0][0], null, 2], [o[1][0], null, 3]]);
    await fix(o[1][0], { kind: 'in', reason: 'omluva' });
    const log = (await call('GET', AR + '/log', admin)).data;
    assert.deepStrictEqual([log[3].kind, log[3].point_no, log[3].reason, log[3].by, log[3].start_no], ['add', 3, 'fotka u bodu', 'Admin', 3]);
  });

  await t.test('vyhodnocení: všechny stopy najednou a GPX jen pro admina, vlastní GPX pro jezdce', async () => {
    assert.strictEqual((await call('GET', AR + '/tracks', A)).code, 403);
    assert.strictEqual((await call('GET', AR + '/gpx', A)).code, 403);
    const d = (await call('GET', AR + '/tracks', admin)).data, on = d.riders.filter(x => x.started);
    assert.strictEqual(d.race.points.length, 3); assert.ok(on.length && on.some(x => x.track.length > 50 && x.track[0].length === 3));
    const get = (u, tk) => fetch(URL_ + u, { headers: { Authorization: 'Bearer ' + tk } });
    const zip = require('../export-zip').zipRead(Buffer.from(await (await get(AR + '/gpx', admin)).arrayBuffer()));
    assert.strictEqual(zip.length, on.filter(x => x.track.length).length);
    assert.match(zip[0].name, /^001-Alena\.gpx$/); assert.match(zip[0].data.toString(), /<trkpt lat="49\.\d+" lon="18\.\d+"><time>20/);
    const mine = await get(R + '/my-gpx', A); assert.strictEqual(mine.status, 200); assert.match(await mine.text(), /Alena/);
    assert.strictEqual((await get(R + '/my-gpx', X)).status, 404);
  });

  await t.test('potvrzené výsledky se samy nemění a neobsahují osobní údaje', async () => {
    assert.strictEqual((await res()).final, false);
    assert.strictEqual((await state('confirmed')).code, 200);
    const r = await res(); assert.strictEqual(r.final, true); assert.strictEqual(r.results.length, 3);
    assert.strictEqual((await send(C, dev(5), 2, line(2100, 9000, now - 20 * MIN))).code, 409);
    assert.strictEqual((await fix('Cyril', { kind: 'out', reason: 'pozdě' })).code, 409);
    await q('UPDATE race_rides SET rev = rev + 1');
    assert.deepStrictEqual(await res(), r);
    assert.deepStrictEqual(Object.keys(r.results[0]).sort(), ['done', 'km', 'nick', 'points', 'rank', 'startNo', 'status', 'total']);
    assert.ok(!/@|lat|lon|entry/.test(JSON.stringify(r)));
  });

  await t.test('web Cendurka smí číst jen výsledky, nic jiného', async () => {
    const o = { Origin: 'https://www.cendurko.cz' }, allow = x => x.headers.get('access-control-allow-origin');
    assert.strictEqual(allow(await call('GET', R + '/results', null, null, o)), o.Origin);
    assert.strictEqual(allow(await call('GET', R + '/live', null, null, o)), null);
    assert.strictEqual(allow(await call('GET', R + '/results', null, null, { Origin: 'https://cizi.cz' })), null);
    assert.strictEqual((await call('POST', R + '/join', A, {}, o)).code, 403);
  });

  await t.test('odstoupení nic nenechá, opakovaná jízda jen zlepšuje výsledek', async () => {
    const id = await make('Opakovaný', 'orientacni'), r = '/api/races/' + id, ar = '/api/admin/races/' + id, e = Date.now();
    await call('PUT', ar, admin, { title: 'Opakovaný', points: P }); await state('open', ar); await call('POST', r + '/join', X, {});
    const me = async () => (await call('GET', r + '/me', X)).data, cancel = d => call('POST', r + '/cancel', X, { device: d }), fin = (d, t) => call('POST', r + '/finish', X, { device: d, t });
    const ride = async (d, more) => { assert.strictEqual((await start(X, d, more, r)).code, 200); await back(60); await send(X, d, 1, line(0, 3000, e - 50 * MIN, 0, 30), r); };
    // omylem spuštěná jízda zmizí celá
    await start(X, dev(70), {}, r); await send(X, dev(70), 1, [[Date.now(), ...pos(0), 5]], r);
    assert.strictEqual((await cancel(dev(71))).code, 200); assert.ok((await me()).ride);            // cizí telefon jízdu nezruší
    assert.strictEqual((await cancel(dev(70))).code, 200); assert.strictEqual((await cancel(dev(70))).code, 200);
    assert.deepStrictEqual([(await me()).ride, (await me()).result, (await res(r)).results], [null, null, []]);
    assert.strictEqual((await send(X, dev(70), 2, [[Date.now(), ...pos(0), 5]], r)).data.noRide, true);
    assert.deepStrictEqual((await call('GET', ar + '/log', admin)).data.map(x => x.kind), ['cancel', 'state']);
    // první pokus bez bodů, druhý se všemi, třetí zase nedokončený: platí druhý
    await start(X, dev(72), {}, r); await fin(dev(72)); assert.strictEqual((await me()).repeat, true);
    assert.strictEqual((await start(X, dev(73), {}, r)).code, 409);                                 // bez výslovného opakování ne
    await ride(dev(73), { again: true });
    let m = await me(); assert.deepStrictEqual([m.currentHits, m.result.hits, m.repeat], [[1, 2, 3], [], false]);
    assert.strictEqual((await send(X, dev(72), 9, line(0, 3000, e - 40 * MIN), r)).data.finished, true);   // opožděná dávka patří ke svému pokusu
    assert.strictEqual((await q('SELECT COUNT(*)::int AS n FROM race_track WHERE device = $1', [dev(72)]))[0].n, 0);
    await fin(dev(73), e - 10 * MIN); m = await me(); assert.deepStrictEqual([m.result.done, m.result.rank, m.tries, m.currentHits], [true, 1, 2, null]);
    await start(X, dev(74), { again: true }, r);
    m = await me(); assert.deepStrictEqual([m.result.rank, m.result.again, m.currentHits], [1, true, []]);
    assert.strictEqual((await call('GET', ar + '/board', admin)).data.riders[0].tries.length, 3);
    await cancel(dev(74)); m = await me(); assert.deepStrictEqual([m.result.rank, m.tries, m.result.again], [1, 2, undefined]);   // dřívější výsledek zůstal
    const zip = await call('GET', ar + '/tracks', admin); assert.strictEqual(zip.data.riders[0].tries.length, 2);
    // vypnuté opakování a vyřazený jezdec
    await call('PUT', ar + '/repeat', admin, { allow: false }); assert.strictEqual((await me()).repeat, false);
    assert.strictEqual((await start(X, dev(75), { again: true }, r)).code, 409);
    await call('PUT', ar + '/repeat', admin, { allow: true });
    const en = (await q('SELECT id FROM race_entries WHERE race_id = $1', [id]))[0].id, fx = kind => call('POST', ar + '/entries/' + en + '/fix', admin, { kind, reason: 'zkouška' });
    await fx('out'); assert.match((await start(X, dev(75), { again: true }, r)).data.error, /vyřadil/);
    await fx('in'); assert.strictEqual((await start(X, dev(75), { again: true }, r)).code, 200);
    assert.strictEqual((await fx('unfinish')).code, 409);
    await state('closed', ar); await state('confirmed', ar);
    const last = (await res(r)).results; assert.deepStrictEqual(last.map(x => [x.rank, x.points]), [[1, 3]]); assert.ok(!('tries' in last[0]));
  });

  await t.test('tabulka, smazání účtu a úklid stop', async () => {
    const x = await fetch(URL_ + AR + '/export', { headers: { Authorization: 'Bearer ' + admin } });
    const rows = require('../race-import').parseTable(Buffer.from(await x.arrayBuffer()));
    assert.strictEqual(rows[0][0], 'Pořadí'); assert.strictEqual(rows.length, 4);
    const km = (await res()).results.map(r => r.km);
    await call('POST', '/api/admin/users/' + await uid('Cyril') + '/remove', admin, {});
    assert.strictEqual((await q('SELECT COUNT(*)::int AS n FROM race_track WHERE device = $1', [dev(5)]))[0].n, 0);
    const r = (await res()).results;
    assert.deepStrictEqual(r.map(y => y.km), km); assert.strictEqual(r.find(y => y.startNo === 3).nick, null);
  });

  await t.test('okruh: platí nejrychlejší kolo, dřív spočtená jízda se přepočítá, bez opakování jen první kolo', async () => {
    await q(`UPDATE race_rides SET finished_at = now() WHERE finished_at IS NULL`);
    const SQ = [[0, 0], [1000, 0], [1000, 1000], [0, 1000], [0, 0]].map(p => pos(...p)), at = d => { const i = Math.floor(d % 4000 / 1000), f = d % 1000 / 1000; return [0, 1].map(k => SQ[i][k] + (SQ[i + 1][k] - SQ[i][k]) * f); };
    const rid = (await q(`INSERT INTO routes (owner_id, name, points, distance_km, elev_gain_m) SELECT id, 'Okruh', $1, 4, 0 FROM users WHERE role = 'admin' RETURNING id`, [JSON.stringify(SQ)]))[0].id;
    const id = await make('Kola', 'trasa'), r = '/api/races/' + id, ar = '/api/admin/races/' + id;
    assert.strictEqual((await call('PUT', ar, admin, { title: 'Kola', routeId: rid, minPercent: 80 })).code, 200);
    await state('open', ar); await call('POST', r + '/join', A, {}); await call('POST', r + '/join', B, {});
    for (const [tk, d, v2] of [[A, dev('kola-a'), 20], [B, dev('kola-b'), 0]]) {
      assert.strictEqual((await start(tk, d, {}, r)).code, 200); await back(50); const t0 = Date.now() - 49 * MIN, pts = [];
      for (let m = 0, s = 0; m < (v2 ? 8100 : 3000); m += m < 4000 ? 10 : v2, s++) pts.push([t0 + s * 1000, ...at(m), 5]);
      assert.strictEqual((await send(tk, d, 0, pts, r)).code, 200);
    }
    const get = async () => (await call('GET', ar + '/board', admin)).data.riders.map(x => [x.nick, x.rank, x.seconds, x.laps, x.status]);
    assert.deepStrictEqual(await get(), [['Alena', 1, 200, 2, 'na trase'], ['Bohous', null, null, 0, 'na trase']]);
    assert.deepStrictEqual((await call('GET', r + '/me', A)).data.result.lapTimes, [400, 200]);
    await q(`UPDATE race_rides SET result = result - 'loop' - 'laps' WHERE entry_id IN (SELECT id FROM race_entries WHERE race_id = $1)`, [id]);
    assert.strictEqual((await get())[0][2], 200);
    await call('PUT', ar + '/repeat', admin, { allow: false }); assert.strictEqual((await get())[0][2], 400);
  });
});
