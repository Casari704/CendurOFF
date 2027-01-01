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
  const race = (await call('POST', '/api/admin/races', admin, { eventId, title: 'Zkouška', type: 'orientacni' })).data.id;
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

  await t.test('akci se závodem nejde smazat; po smazání účtu zůstane jen číslo', async () => {
    assert.strictEqual((await call('DELETE', '/api/events/' + eventId, admin)).code, 409);
    const u = (await q(`SELECT id FROM users WHERE username = 'novy@x.cz'`))[0];
    assert.strictEqual((await call('POST', '/api/admin/users/' + u.id + '/remove', admin, {})).code, 200);
    const e = (await q('SELECT user_id, start_no, full_name, bike FROM race_entries WHERE start_no = 1'))[0];
    assert.deepStrictEqual(e, { user_id: null, start_no: 1, full_name: null, bike: null });
  });
});
