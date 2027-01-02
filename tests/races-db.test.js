// Závodníci a kódy proti skutečnému serveru a prázdné ZKUŠEBNÍ databázi:
//   TEST_DATABASE_URL=postgres://… node --test tests/races-db.test.js   (bez proměnné se přeskočí)
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');

const DB = process.env.TEST_DATABASE_URL, PORT = 3987, URL_ = 'http://127.0.0.1:' + PORT;

test('závodníci z tabulky, jednorázové kódy a povinná změna hesla', { skip: !DB && 'chybí TEST_DATABASE_URL' }, async t => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: DB });
  t.after(() => pool.end());
  const q = async (s, p) => (await pool.query(s, p)).rows;
  const has = (await q(`SELECT to_regclass('public.users') AS t`))[0].t;
  assert.ok(!has || (await q('SELECT COUNT(*)::int AS n FROM users'))[0].n === 0, 'databáze není prázdná, test ji nesmí použít');
  const srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, DATABASE_URL: DB, PORT, JWT_SECRET: 'test', NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => srv.kill());
  await new Promise((ok, no) => { srv.stdout.on('data', d => /běží na portu/.test(d) && ok()); srv.on('exit', c => no(new Error('server skončil ' + c))); });

  const call = async (method, url, token, body) => {
    const r = await fetch(URL_ + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { code: r.status, data: await r.json().catch(() => null) };
  };
  const login = (username, password) => call('POST', '/api/auth/login', null, { username, password });
  const reg = (username, displayName) => call('POST', '/api/auth/register', null, { username, password: 'heslo', displayName });

  const admin = (await reg('admin@x.cz', 'Admin')).data.token;
  await q(`UPDATE users SET role = 'admin'`);
  await reg('stary@x.cz', 'Stary'); await reg('ceka@x.cz', 'Ceka'); await reg('blok@x.cz', 'Jezdec 1');
  await q(`UPDATE users SET is_approved = true WHERE username IN ('stary@x.cz', 'blok@x.cz')`);
  const old = (await login('stary@x.cz', 'heslo')).data.token;
  const soon = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const eventId = (await call('POST', '/api/events', admin, { title: 'Cendurko', dateFrom: soon, place: 'Benešov' })).data.id;
  const race = (await call('POST', '/api/admin/races', admin, { title: 'Zkouška', type: 'orientacni', dateFrom: soon, place: 'Benešov' })).data.id;
  const base = '/api/admin/races/' + race;
  const csv = rows => Buffer.from('email;jméno;číslo;motorka\n' + rows.join('\n')).toString('base64');
  const imp = (rows, commit) => call('POST', base + '/import', admin, { file: csv(rows), commit });
  const rows = ['novy@x.cz;Nový Jezdec;1;KTM', 'STARY@x.cz;Starý Jezdec;2;', 'ceka@x.cz;Čeká;3;', 'spatne;X;4;'];

  await t.test('nahrání: náhled nic neuloží, existující účet zůstane beze změny, opakování nic nezdvojí', async () => {
    assert.strictEqual((await call('POST', base + '/import', old, { file: csv(rows), commit: true })).code, 403);
    const before = await q('SELECT * FROM users ORDER BY id');
    assert.deepStrictEqual((await imp(rows, false)).data.counts, { new: 1, join: 2, update: 0, same: 0, error: 1 });
    assert.deepStrictEqual(await q('SELECT * FROM users ORDER BY id'), before);
    assert.strictEqual((await q('SELECT * FROM race_entries')).length, 0);
    assert.strictEqual((await imp(rows, true)).data.saved, true);
    const pick = u => [u.username, u.password_hash, u.display_name, u.is_approved, u.must_change_password, u.token_version];
    const after = await q('SELECT * FROM users ORDER BY id');
    assert.deepStrictEqual(after.slice(0, before.length).map(pick), before.map(pick));
    assert.strictEqual(after.length, before.length + 1);
    assert.strictEqual(after.at(-1).display_name, 'Jezdec 1-2');   // „Jezdec 1“ už někdo má
    assert.deepStrictEqual((await imp(rows, true)).data.counts, { new: 0, join: 0, update: 0, same: 3, error: 1 });
    assert.strictEqual((await q('SELECT * FROM race_entries')).length, 3);
  });
  await t.test('prohození čísel projde, obsazené číslo je chyba', async () => {
    assert.strictEqual((await imp(['novy@x.cz;Nový Jezdec;2;KTM', 'stary@x.cz;Starý Jezdec;1;'], true)).data.counts.update, 2);
    const r = (await imp(['dalsi@x.cz;Další;3;'], true)).data;
    assert.match(r.rows[0].error, /už má v závodě někdo jiný/);
    await imp(rows, true);
  });

  let code;
  await t.test('kódy jen pro nové účty; bez kódu se přihlásit nejde', async () => {
    assert.strictEqual((await login('novy@x.cz', '!')).code, 401);
    const r = await call('POST', base + '/codes', admin, { mode: 'missing' });
    assert.deepStrictEqual(r.data.map(x => x.email), ['novy@x.cz']);
    assert.strictEqual((await call('POST', base + '/codes', admin, { mode: 'missing' })).data.length, 0);
    const again = (await call('POST', base + '/codes', admin, { mode: 'all' })).data;
    assert.strictEqual((await login('novy@x.cz', r.data[0].code)).code, 401);   // starší kód neplatí
    code = again[0].code;
    const staryEntry = (await q(`SELECT x.id FROM race_entries x JOIN users u ON u.id = x.user_id WHERE u.username = 'stary@x.cz'`))[0].id;
    assert.strictEqual((await call('POST', base + '/codes', admin, { entryId: staryEntry })).code, 409);
    assert.strictEqual((await login('stary@x.cz', 'heslo')).code, 200);
  });

  await t.test('s kódem jde na serveru jen změnit heslo; změna odhlásí starší přihlášení', async () => {
    const thief = (await login('novy@x.cz', code)).data.token;
    const mine = await login('novy@x.cz', code.toLowerCase().replace('-', ''));
    assert.strictEqual(mine.data.mustChangePassword, true);
    const tk = mine.data.token;
    for (const [m, u] of [['GET', '/api/people'], ['POST', '/api/auth/change-nick'], ['POST', '/api/events/' + eventId + '/join'], ['GET', '/api/points/me'], ['GET', '/api/chat']]) {
      const r = await call(m, u, tk, m === 'POST' ? { displayName: 'Xx' } : null);
      assert.strictEqual(r.code, 403, m + ' ' + u); assert.strictEqual(r.data.mustChangePassword, true);
    }
    // veřejné čtení ho bere jako nepřihlášeného
    await q('INSERT INTO event_rsvps (event_id, user_id) SELECT $1, id FROM users WHERE username = $2', [eventId, 'novy@x.cz']);
    assert.strictEqual((await call('GET', '/api/events', tk)).data.events[0].joined, false);
    assert.strictEqual((await call('GET', '/api/auth/me', tk)).data.mustChangePassword, true);
    const change = newPassword => call('POST', '/api/auth/change-password', tk, { currentPassword: code, newPassword });
    assert.strictEqual((await change(code.toLowerCase())).code, 400);
    const ok = await change('moje-heslo');
    assert.strictEqual(ok.code, 200);
    assert.strictEqual((await call('GET', '/api/people', ok.data.token)).code, 200);
    assert.strictEqual((await call('GET', '/api/events', ok.data.token)).data.events[0].joined, true);
    for (const x of [thief, tk]) {
      assert.strictEqual((await call('GET', '/api/auth/me', x)).code, 401);
      assert.strictEqual((await call('GET', '/api/events', x)).data.events[0].joined, false);
    }
    assert.strictEqual((await login('novy@x.cz', code)).code, 401);
    assert.strictEqual((await call('POST', base + '/codes', admin, { mode: 'all' })).data.length, 0);   // vlastní heslo už kód nepřepíše
  });

  await t.test('dosavadní přihlášení bez verze platí dál a běžná změna hesla nikoho neodhlásí', async () => {
    const u = (await q(`SELECT id FROM users WHERE username = 'stary@x.cz'`))[0];
    const legacy = require('jsonwebtoken').sign({ id: u.id, username: 'stary@x.cz', displayName: 'Stary' }, 'test');
    assert.strictEqual((await call('GET', '/api/people', legacy)).code, 200);
    assert.strictEqual((await call('POST', '/api/auth/change-password', old, { currentPassword: 'heslo', newPassword: 'nove-heslo' })).code, 200);
    assert.strictEqual((await call('GET', '/api/people', legacy)).code, 200);
  });

  await t.test('zadání nejde zjistit před otevřením ani bez přihlášení do závodu', async () => {
    const pts = [{ no: 1, name: 'Most', lat: 49.9, lon: 18.1, radius: 35 }, { no: 2, name: 'Kaplička', lat: 49.91, lon: 18.12, radius: 50 }];
    const put = points => call('PUT', base, admin, { title: 'Zkouška', points });
    const state = s => call('POST', base + '/state', admin, { state: s });
    assert.strictEqual((await state('open')).code, 400);   // bez bodů otevřít nejde
    assert.match((await put([pts[0], { ...pts[1], no: 1 }])).data.error, /dvakrát/);
    assert.match((await put([{ ...pts[0], lat: null }])).data.error, /polohu/);
    assert.match((await put([{ ...pts[0], radius: 4 }])).data.error, /5 až 500/); assert.strictEqual((await put([{ ...pts[0], radius: 5 }])).code, 200);
    assert.strictEqual((await put(pts)).code, 200);
    await q(`INSERT INTO users (username, password_hash, display_name, is_approved) SELECT 'cizi@x.cz', password_hash, 'Cizi', true FROM users WHERE username = 'admin@x.cz'`);
    const cizi = (await login('cizi@x.cz', 'heslo')).data.token, jezdec = (await login('stary@x.cz', 'nove-heslo')).data.token;
    const url = '/api/races/' + race, leak = x => /Most|Kapli|49\.9/.test(JSON.stringify(x.data, (key, v) => key === 'area' ? undefined : v));   // area = jen střed bodů na kilometr pro vlaječku
    for (const u of [url, '/api/races', base, base + '/entries']) for (const tk of [null, cizi, jezdec]) assert.ok(!leak(await call('GET', u, tk)), u);
    assert.strictEqual((await call('GET', base, jezdec)).code, 403);
    assert.strictEqual((await call('POST', base + '/state', jezdec, { state: 'open' })).code, 403);
    assert.strictEqual((await state('open')).code, 200);
    assert.deepStrictEqual((await call('GET', url, jezdec)).data.points, pts);
    assert.ok(!leak(await call('GET', url, cizi)));
    assert.strictEqual((await put([])).code, 409);   // otevřený závod se nemění
    assert.strictEqual((await call('DELETE', base, admin)).code, 409);
    await call('POST', url + '/join', cizi); await call('POST', url + '/join', cizi);
    assert.ok(leak(await call('GET', url, cizi)));
    assert.strictEqual((await state('draft')).code, 200);
    assert.ok(!leak(await call('GET', url, jezdec)));
    await state('open');
  });

  await t.test('registrace ze závodu: kód se ověří předem; bez čekání na schválení jen když to admin zapnul', async () => {
    const r = (await call('POST', '/api/admin/races', admin, { title: 'Kódovaný', type: 'orientacni', dateFrom: soon, place: 'Benešov' })).data.id, U = '/api/admin/races/' + r + '/join-code';
    const sign = (n, code) => call('POST', '/api/auth/register', null, { username: n + '@kod.cz', password: 'heslo', displayName: n, raceId: r, raceCode: code });
    assert.strictEqual((await call('PUT', U, admin, { code: '', approves: true })).data.approves, false);
    await call('PUT', U, admin, { code: 'LES2027', approves: false });
    assert.strictEqual((await sign('spatny', 'XXXX')).code, 403);
    assert.strictEqual((await call('POST', '/api/auth/login', null, { username: 'spatny@kod.cz', password: 'heslo' })).code, 401);
    assert.strictEqual((await sign('cekatel', 'LES2027')).data.approved, false);
    await call('PUT', U, admin, { code: 'LES2027', approves: true });
    const ok = (await sign('hned', 'les-2027')).data; assert.strictEqual(ok.approved, true); assert.strictEqual(ok.role, 'user');
    assert.strictEqual((await call('GET', '/api/races/' + r, ok.token)).data.joined, true);
    assert.ok(!/LES2027/.test(JSON.stringify((await call('GET', '/api/races/' + r)).data)));
  });

  await t.test('startovní číslo od admina; ukončení zamkne nevyužité kódy', async () => {
    const mine = (await call('GET', base + '/entries', admin)).data.find(x => x.email === 'cizi@x.cz');
    assert.strictEqual((await call('PUT', base + '/entries/' + mine.id, admin, { startNo: 2 })).code, 409);
    assert.strictEqual((await call('PUT', base + '/entries/' + mine.id, admin, { startNo: 20 })).code, 200);
    await imp(['pozde@x.cz;Pozdní;30;'], true);
    const c = (await call('POST', base + '/codes', admin, { mode: 'missing' })).data[0].code;
    assert.strictEqual((await login('pozde@x.cz', c)).code, 200);
    assert.strictEqual((await call('POST', base + '/state', admin, { state: 'closed' })).data.locked, 1);
    assert.strictEqual((await login('pozde@x.cz', c)).code, 401);
    assert.strictEqual((await login('stary@x.cz', 'nove-heslo')).code, 200);
    assert.strictEqual((await call('POST', base + '/codes', admin, { mode: 'all' })).code, 409);
    assert.strictEqual((await call('POST', '/api/races/' + race + '/join', old)).code, 409);
  });

  await t.test('Trasa: závod si drží kopii z otevření, úprava ani smazání trasy ho nezmění', async () => {
    const line = [[49.9, 18.1, 200], [49.95, 18.2, 210]];
    const routeId = (await q(`INSERT INTO routes (owner_id, name, points, distance_km, elev_gain_m) SELECT id, 'Okruh', $1, 9, 10 FROM users WHERE username = 'admin@x.cz' RETURNING id`, [JSON.stringify(line)]))[0].id;
    const id = (await call('POST', '/api/admin/races', admin, { title: 'Trasa', type: 'trasa', dateFrom: soon, place: 'Benešov' })).data.id, b = '/api/admin/races/' + id;
    assert.strictEqual((await call('GET', b, admin)).data.timed, true);
    assert.strictEqual((await call('POST', b + '/state', admin, { state: 'open' })).code, 400);
    assert.strictEqual((await call('PUT', b, admin, { title: 'Trasa', minPercent: 0, routeId })).code, 400);
    assert.strictEqual((await call('PUT', b, admin, { title: 'Trasa', minPercent: 70, routeId })).code, 200);
    await call('POST', '/api/races/' + id + '/join', old);
    const before = (await call('GET', '/api/races/' + id, old)).data;
    assert.ok(before.joined && !('route_points' in before) && !/Okruh/.test(JSON.stringify(before)));
    await call('POST', b + '/state', admin, { state: 'open' });
    await q('DELETE FROM routes WHERE id = $1', [routeId]);
    const r = (await call('GET', '/api/races/' + id, old)).data;
    assert.deepStrictEqual([r.route_points, r.route_name, r.min_percent, r.timed], [line, 'Okruh', 70, true]);
  });

  await t.test('správa v záložce: moderátor, závod i s akcí, zrušení rozjetého závodu, vypnutý modul', async () => {
    await reg('mod@x.cz', 'Mod'); await q(`UPDATE users SET role = 'moderator', is_approved = true WHERE username = 'mod@x.cz'`);
    const mod = (await login('mod@x.cz', 'heslo')).data.token, far = new Date(Date.now() + 4 * 365 * 864e5).toISOString().slice(0, 10);
    const mk = b => call('POST', '/api/admin/races', mod, { title: 'Daleký závod', type: 'orientacni', place: 'Benešov', ...b });
    assert.strictEqual((await mk({ dateFrom: '2099-01-01' })).code, 400);
    const plus = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCFullYear(x.getUTCFullYear() + 1); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const long = await mk({ dateFrom: far, dateTo: plus(far, 1) }); assert.deepStrictEqual([long.code, long.data.error], [400, 'Závod může trvat nejvýš 12 měsíců.']);
    const year = await mk({ dateFrom: far, dateTo: plus(far, 0) }); assert.strictEqual(year.code, 201); await q('DELETE FROM races WHERE id = $1', [year.data.id]);
    const r = await mk({ dateFrom: far }); assert.strictEqual(r.code, 201);
    const id = r.data.id, b = '/api/admin/races/' + id, st = (who, x) => call('POST', b + '/state', who, x), ev = async () => (await call('GET', '/api/races/' + id)).data;
    const points = [{ no: 1, name: 'A', lat: 49.91234, lon: 18.1, radius: 35 }, { no: 2, name: 'B', lat: 49.91234, lon: 18.12, radius: 35 }];
    assert.strictEqual((await call('GET', '/api/races/' + id)).data.area, null);
    assert.strictEqual((await call('PUT', b, mod, { title: 'Daleký 2029', points })).code, 200);
    assert.deepStrictEqual((await call('GET', '/api/races/' + id)).data.area, [49.91, 18.11]);
    assert.strictEqual((await call('PUT', b + '/info', old, { dateFrom: soon, place: 'Opava' })).code, 403);
    assert.strictEqual((await call('PUT', b + '/info', mod, { dateFrom: soon, place: 'Opava', description: 'Sraz v 8\nStart v 9 ' })).code, 200);
    assert.strictEqual((await ev()).place + (await ev()).description, 'OpavaSraz v 8\nStart v 9');
    await call('POST', '/api/races/' + id + '/join', old, {});
    await st(mod, { state: 'open' });
    assert.strictEqual((await call('POST', '/api/races/' + id + '/start', old, { device: 'telefon-aaaa', rules: true, location: true })).code, 200);
    assert.strictEqual((await st(admin, { state: 'draft' })).code, 409);
    assert.strictEqual((await st(mod, { state: 'draft', wipe: true })).code, 403);
    assert.strictEqual((await call('GET', b, mod)).data.rides, 1);
    assert.strictEqual((await st(admin, { state: 'draft', wipe: true })).data.wiped, 1);
    const now = (await call('GET', b, mod)).data; assert.deepStrictEqual([now.state, now.rides, now.points.length, now.opened_at], ['draft', 0, 2, null]);
    assert.strictEqual((await call('GET', '/api/races/' + id, old)).data.joined, true);
    assert.strictEqual((await call('POST', '/api/races/' + id + '/track', old, { device: 'telefon-aaaa', seq: 1, points: [[Date.now(), 49.9, 18.1, 5]] })).data.noRide, true);
    await st(mod, { state: 'open' });
    assert.strictEqual((await call('POST', '/api/races/' + id + '/start', old, { device: 'telefon-bbbb', rules: true, location: true })).code, 200);
    // konečné výsledky jdou zrušit taky
    await st(mod, { state: 'closed' }); await st(mod, { state: 'confirmed' });
    assert.strictEqual((await st(admin, { state: 'draft', wipe: true })).code, 200);
    assert.strictEqual((await q('SELECT final FROM races WHERE id = $1', [id]))[0].final, null);
    // vypínač
    assert.strictEqual((await call('PUT', '/api/races/module', mod, { on: false })).code, 403);
    assert.strictEqual((await call('PUT', '/api/races/module', admin, { on: false })).data.on, false);
    assert.deepStrictEqual((await call('GET', '/api/races')).data, []);
    assert.ok((await call('GET', '/api/races', mod)).data.length > 0);
    assert.strictEqual((await call('GET', '/api/races/' + id)).code, 404);
    await call('PUT', '/api/races/module', admin, { on: true });
    assert.ok((await call('GET', '/api/races')).data.length > 0);
    assert.strictEqual((await call('DELETE', b, mod)).code, 200);
  });

  await t.test('závod na akci nezávisí; po smazání účtu zůstane jen číslo', async () => {
    assert.strictEqual((await call('DELETE', '/api/events/' + eventId, admin)).code, 200);
    assert.strictEqual((await call('GET', '/api/races/' + race)).data.place, 'Benešov');
    const u = (await q(`SELECT id FROM users WHERE username = 'novy@x.cz'`))[0];
    assert.strictEqual((await call('POST', '/api/admin/users/' + u.id + '/remove', admin, {})).code, 200);
    const e = (await q('SELECT user_id, start_no, full_name, bike FROM race_entries WHERE start_no = 1'))[0];
    assert.deepStrictEqual(e, { user_id: null, start_no: 1, full_name: null, bike: null });
  });
});
