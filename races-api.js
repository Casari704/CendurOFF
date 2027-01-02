// ---------------------------------------------------------------
// CendurOFF – Závody: závod u Akce, nahrání závodníků z tabulky a jednorázové kódy
//   GET    /api/admin/races                – závody s počty jezdců
//   POST   /api/admin/races                – { eventId, title, type:'orientacni'|'trasa' }
//   GET    /api/admin/races/:id            – nastavení závodu včetně bodů
//   PUT    /api/admin/races/:id            – { title, timed, minPercent, routeId, points:[{ no, name, lat, lon, radius }] }; jen v přípravě
//   DELETE /api/admin/races/:id            – jen v přípravě
//   PUT    /api/admin/races/:id/when       – { dateFrom, dateTo, place } datum a místo (akce, ke které závod patří)
//   POST   /api/admin/races/:id/state      – { state:'open'|'closed'|'draft'|'confirmed' }; draft s wipe:true zruší i rozjetý závod a smaže jízdy (jen admin)
//   GET, PUT /api/races/module             – { on, manage, admin }; PUT { on } vypne celý modul Závody (jen admin)
// Závody spravuje admin i moderátor.
//   GET    /api/admin/race-routes          – trasy na výběr
//   GET    /api/races, /api/races/:id      – závody pro přihlášené členy; body a trasu dostane jen jezdec závodu po otevření
//   POST, DELETE /api/races/:id/join       – přihlásit se ({ code }, když ho závod má) / odhlásit se
//   PUT    /api/admin/races/:id/join-code  – { code, approves } kód pro vlastní přihlášení; approves = nový účet s kódem nečeká na schválení
//   GET    /api/admin/races/:id/entries    – přihlášení jezdci (e-mail a jméno vidí jen admin)
//   GET    /api/admin/races/:id/candidates?q=, POST /api/admin/races/:id/entries { userIds } – přidat registrované členy
//   PUT, DELETE /api/admin/races/:id/entries/:entry – { startNo } / odhlásit jezdce (jen v přípravě)
//   POST   /api/admin/races/:id/import     – { file: base64, commit: false|true }; bez commit jen náhled, nic neuloží
//   POST   /api/admin/races/:id/codes      – { mode:'missing'|'all' } nebo { entryId }; kódy vrátí jen jednou
//
// Kód dostane jen účet založený z tabulky, ke kterému si majitel ještě nenastavil heslo (users.import_pending).
// Účtům, které už existovaly, se heslo ani přezdívka nikdy nemění.
// ---------------------------------------------------------------
const bcrypt = require('bcryptjs');
const { parseTable, readRiders, makeCode, normCode } = require('./race-import');

const TYPES = ['orientacni', 'trasa'];
const NO_PASSWORD = '!';       // není otisk bcrypt → přihlásit se nedá ničím, dokud účet nedostane kód
const MAX_POINTS = 200;
const CODE_ROUNDS = 8;         // kód má 40 náhodných bitů; nižší náročnost, ať stovky kódů nezdrží server

function mount(app, { pool, requireAuth, optionalAuth, isAdmin, atLeast }) {
  const boss = req => atLeast(req, 'moderator');
  // optionalAuth roli nečte, tady je potřeba čerstvá z databáze
  const maybe = [optionalAuth, async (req, res, next) => {
    try { if (req.user) req.user.role = ((await pool.query('SELECT role FROM users WHERE id = $1', [req.user.id])).rows[0] || {}).role; next(); } catch (e) { fail(res, e, 'Závody se nepodařilo načíst.'); }
  }];
  const admin = [requireAuth, (req, res, next) => boss(req) ? next() : res.status(403).json({ error: 'Jen pro moderátora a admina.' })];
  const clean = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
  const fail = (res, e, msg) => { console.error(e); res.status(500).json({ error: msg }); };
  const idOf = v => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2147483648 ? n : 0; };

  // ---------- vypínač modulu: po vypnutí závody vidí jen správci a kdo je v rozjetém závodě, ten dojede ----------
  const moduleOn = async () => { const r = (await pool.query(`SELECT value FROM app_settings WHERE key = 'races'`)).rows[0]; return !r || r.value !== false; };
  app.get('/api/races/module', maybe, async (req, res) => {
    try { res.set('Cache-Control', 'no-store'); res.json({ on: await moduleOn(), manage: boss(req), admin: !!req.user && isAdmin(req) }); } catch (e) { fail(res, e, 'Nastavení se nepodařilo načíst.'); }
  });
  app.put('/api/races/module', requireAuth, async (req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Jen pro admina.' });
    try {
      const on = !!req.body && req.body.on === true;
      await pool.query(`INSERT INTO app_settings (key, value, updated_by) VALUES ('races', $1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`, [JSON.stringify(on), req.user.id]);
      res.json({ on });
    } catch (e) { fail(res, e, 'Nastavení se nepodařilo uložit.'); }
  });

  app.get('/api/admin/races', admin, async (req, res) => {
    try {
      const r = await pool.query(`SELECT r.id, r.title, r.type, r.state, r.event_id, e.title AS event_title, e.date_from::text AS date_from,
          (SELECT COUNT(*)::int FROM race_entries x WHERE x.race_id = r.id) AS entries
        FROM races r JOIN events e ON e.id = r.event_id ORDER BY e.date_from DESC, r.id DESC`);
      res.json(r.rows);
    } catch (e) { fail(res, e, 'Závody se nepodařilo načíst.'); }
  });

  app.post('/api/admin/races', admin, async (req, res) => {
    try {
      const b = req.body || {}, title = clean(b.title, 120);
      if (title.length < 3) return res.status(400).json({ error: 'Napiš název závodu (aspoň 3 znaky).' });
      if (!TYPES.includes(b.type)) return res.status(400).json({ error: 'Vyber typ závodu.' });
      // bez eventId se k závodu rovnou založí stejnojmenná akce (datum a místo), aby se zadávalo jen jednou
      if (!b.eventId) {
        const p = app.locals.eventParse({ title, place: b.place, dateFrom: b.dateFrom, dateTo: b.dateTo || b.dateFrom });
        if (p.error) return res.status(400).json({ error: p.error });
        const r = await pool.query(`WITH e AS (INSERT INTO events (user_id, title, date_from, date_to, place, description) VALUES ($1, $2, $3, $4, $5, '') RETURNING id)
          INSERT INTO races (event_id, title, type, created_by) SELECT id, $2, $6, $1 FROM e RETURNING id`, [req.user.id, title, p.v.dateFrom, p.v.dateTo, p.v.place, b.type]);
        return res.status(201).json({ id: r.rows[0].id });
      }
      const r = await pool.query(`INSERT INTO races (event_id, title, type, created_by)
        SELECT id, $2, $3, $4 FROM events WHERE id = $1 RETURNING id`, [idOf(b.eventId), title, b.type, req.user.id]);
      if (!r.rows[0]) return res.status(400).json({ error: 'Vyber akci, ke které závod patří.' });
      res.status(201).json({ id: r.rows[0].id });
    } catch (e) { fail(res, e, 'Závod se nepodařilo založit.'); }
  });

  app.get('/api/admin/race-routes', admin, async (req, res) => {
    try {
      res.json((await pool.query(`SELECT id, name, distance_km AS km FROM routes
        WHERE deleted_at IS NULL AND (scope = 'online' OR owner_id = $1) ORDER BY name, id`, [req.user.id])).rows);
    } catch (e) { fail(res, e, 'Trasy se nepodařilo načíst.'); }
  });

  let rideApi = null;   // jízdy a výsledky (race-ride-api.js), připojí se na konci
  const pointsOf = async raceId => (await pool.query('SELECT no, name, lat, lon, radius_m AS radius FROM race_points WHERE race_id = $1 ORDER BY no', [raceId])).rows;
  const ROUTE_OK = `deleted_at IS NULL AND (scope = 'online' OR owner_id = $2)`;

  app.get('/api/admin/races/:id', admin, async (req, res) => {
    try {
      const r = (await pool.query(`SELECT r.id, r.title, r.type, r.state, r.timed, r.min_percent, r.join_code, r.code_approves, r.allow_repeat, r.route_id, r.opened_at, r.closed_at, e.title AS event_title, e.date_from::text AS date_from, e.date_to::text AS date_to, e.place,
          (SELECT COUNT(*)::int FROM race_rides d JOIN race_entries x ON x.id = d.entry_id WHERE x.race_id = r.id) AS rides,
          COALESCE(r.route_name, t.name) AS route_name, COALESCE(r.route_points, t.points) AS route_points, COALESCE(r.route_km, t.distance_km) AS route_km
        FROM races r JOIN events e ON e.id = r.event_id LEFT JOIN routes t ON t.id = r.route_id AND t.deleted_at IS NULL WHERE r.id = $1`, [idOf(req.params.id)])).rows[0];
      if (!r) return res.status(404).json({ error: 'Závod nenalezen.' });
      r.points = await pointsOf(r.id);
      res.set('Cache-Control', 'no-store'); res.json(r);
    } catch (e) { fail(res, e, 'Závod se nepodařilo načíst.'); }
  });

  function readPoints(list) {
    if (!Array.isArray(list) || list.length > MAX_POINTS) return { error: 'Závod může mít nejvýš ' + MAX_POINTS + ' bodů.' };
    const seen = new Set(), points = [];
    for (const p of list) {
      const x = { no: Number(p && p.no), name: clean(p && p.name, 80), lat: p && p.lat, lon: p && p.lon, radius: Number(p && p.radius) };
      if (!Number.isInteger(x.no) || x.no < 1 || x.no > 9999) return { error: 'Každý bod musí mít číslo od 1 do 9999.' };
      if (seen.has(x.no)) return { error: 'Číslo bodu ' + x.no + ' je v závodě dvakrát.' };
      if (!x.name) return { error: 'Bod ' + x.no + ' nemá název.' };
      if (typeof x.lat !== 'number' || typeof x.lon !== 'number' || !(Math.abs(x.lat) <= 90) || !(Math.abs(x.lon) <= 180)) return { error: 'Bod ' + x.no + ' nemá platnou polohu.' };
      if (!Number.isInteger(x.radius) || x.radius < 10 || x.radius > 500) return { error: 'Bod ' + x.no + ': vzdálenost musí být 10 až 500 m.' };
      seen.add(x.no); points.push(x);
    }
    return { points };
  }

  // fn(db, závod) běží v transakci se zamčeným závodem; vrátí { code, error } nebo data pro odpověď
  async function withRace(req, res, msg, fn) {
    let db;
    try {
      db = await pool.connect();
      await db.query('BEGIN');
      const race = (await db.query('SELECT * FROM races WHERE id = $1 FOR UPDATE', [idOf(req.params.id)])).rows[0];
      const out = race ? await fn(db, race) : { code: 404, error: 'Závod nenalezen.' };
      await db.query(out.error ? 'ROLLBACK' : 'COMMIT');
      res.status(out.code || 200).json(out.error ? { error: out.error } : out);
    } catch (e) {
      if (db) await db.query('ROLLBACK').catch(() => {});
      fail(res, e, msg);
    } finally { if (db) db.release(); }
  }

  app.put('/api/admin/races/:id', admin, (req, res) => withRace(req, res, 'Závod se nepodařilo uložit.', async (db, race) => {
    const b = req.body || {}, title = clean(b.title, 120), min = Number(b.minPercent);
    if (race.state !== 'draft') return { code: 409, error: 'Závod jde upravit jen v přípravě.' };
    if (title.length < 3) return { code: 400, error: 'Napiš název závodu (aspoň 3 znaky).' };
    await db.query('UPDATE events SET title = $2 WHERE id = $1 AND title = $3', [race.event_id, title, race.title]);   // stejnojmenná akce se přejmenuje s ním
    if (race.type === 'trasa') {
      if (!Number.isInteger(min) || min < 1 || min > 100) return { code: 400, error: 'Kolik procent trasy stačí, musí být 1 až 100.' };
      const routeId = b.routeId ? idOf(b.routeId) : null;
      if (b.routeId && !(await db.query('SELECT 1 FROM routes WHERE id = $1 AND ' + ROUTE_OK, [routeId, req.user.id])).rows[0]) return { code: 400, error: 'Trasa nenalezena, vyber jinou.' };
      await db.query('UPDATE races SET title = $2, timed = $3, min_percent = $4, route_id = $5 WHERE id = $1', [race.id, title, b.timed === true, min, routeId]);
      return { ok: true };
    }
    const r = readPoints(b.points);
    if (r.error) return { code: 400, error: r.error };
    await db.query('UPDATE races SET title = $2 WHERE id = $1', [race.id, title]);
    await db.query('DELETE FROM race_points WHERE race_id = $1', [race.id]);
    await db.query(`INSERT INTO race_points (race_id, no, name, lat, lon, radius_m)
      SELECT $1, x.no, x.name, x.lat, x.lon, x.radius FROM jsonb_to_recordset($2::jsonb) AS x(no int, name text, lat float8, lon float8, radius int)`, [race.id, JSON.stringify(r.points)]);
    return { ok: true };
  }));

  // nevyužité kódy přestanou platit; kdo je přihlášený i do jiného neukončeného závodu, tomu kód zůstane
  const lockUnused = (db, raceId) => db.query(`UPDATE users u SET password_hash = $2, import_code_at = NULL
    WHERE u.import_pending AND EXISTS (SELECT 1 FROM race_entries x WHERE x.user_id = u.id AND x.race_id = $1)
      AND NOT EXISTS (SELECT 1 FROM race_entries x JOIN races r ON r.id = x.race_id WHERE x.user_id = u.id AND r.id <> $1 AND r.state IN ('draft', 'open'))`, [raceId, NO_PASSWORD]);

  // kód pro vlastní přihlášení do závodu; prázdný = přihlásí se kdokoli se schváleným účtem. Jde měnit i za běhu závodu.
  app.put('/api/admin/races/:id/join-code', admin, (req, res) => withRace(req, res, 'Kód závodu se nepodařilo uložit.', async (db, race) => {
    const code = normCode(req.body && req.body.code);
    if (code && !/^[\p{L}\d]{4,20}$/u.test(code)) return { code: 400, error: 'Kód musí mít 4 až 20 písmen nebo číslic.' };
    const approves = !!code && req.body.approves === true;   // bez kódu by se dovnitř dostal kdokoli
    await db.query('UPDATE races SET join_code = $2, code_approves = $3 WHERE id = $1', [race.id, code || null, approves]);
    return { ok: true, joinCode: code || null, approves };
  }));

  app.put('/api/admin/races/:id/when', admin, (req, res) => withRace(req, res, 'Datum a místo se nepodařilo uložit.', async (db, race) => {
    const ev = (await db.query('SELECT title, description, url, place FROM events WHERE id = $1', [race.event_id])).rows[0], b = req.body || {};
    const p = app.locals.eventParse({ title: ev.title, description: ev.description, url: ev.url, place: b.place, dateFrom: b.dateFrom, dateTo: b.dateTo || b.dateFrom });
    if (p.error) return { code: 400, error: p.error };
    await db.query('UPDATE events SET date_from = $2, date_to = $3, place = $4 WHERE id = $1', [race.event_id, p.v.dateFrom, p.v.dateTo, p.v.place]);
    return { ok: true };
  }));

  app.delete('/api/admin/races/:id', admin, (req, res) => withRace(req, res, 'Závod se nepodařilo smazat.', async (db, race) => {
    if (race.state !== 'draft') return { code: 409, error: 'Smazat jde jen závod v přípravě.' };
    await lockUnused(db, race.id);
    await db.query('DELETE FROM races WHERE id = $1', [race.id]);
    // akce založená se závodem zmizí s ním, pokud v ní nic dalšího není
    await db.query(`DELETE FROM events e WHERE e.id = $1 AND e.title = $2 AND NOT EXISTS (SELECT 1 FROM races x WHERE x.event_id = e.id)
      AND NOT EXISTS (SELECT 1 FROM event_rsvps x WHERE x.event_id = e.id) AND NOT EXISTS (SELECT 1 FROM event_photos x WHERE x.event_id = e.id) AND e.description = ''`, [race.event_id, race.title]);
    return { ok: true };
  }));

  const logState = (db, race, to, req) => db.query('INSERT INTO race_log (race_id, kind, reason, by_user) VALUES ($1, $2, $3, $4)',
    [race.id, 'state', { draft: 'Vráceno do přípravy', open: race.state === 'closed' ? 'Znovu otevřeno' : 'Otevřeno', closed: race.state === 'confirmed' ? 'Zrušené potvrzení výsledků' : 'Ukončeno', confirmed: 'Výsledky potvrzené' }[to], req.user.id]);

  app.post('/api/admin/races/:id/state', admin, (req, res) => withRace(req, res, 'Stav závodu se nepodařilo změnit.', async (db, race) => {
    const to = req.body && req.body.state, from = race.state;
    if (to === 'open' && from === 'draft') {
      if (race.type === 'trasa') {
        const t = (await db.query(`SELECT name, points, distance_km FROM routes WHERE id = $1 AND ` + ROUTE_OK, [race.route_id, req.user.id])).rows[0];
        if (!t) return { code: 400, error: 'Nejdřív vyber a ulož trasu závodu.' };
        await db.query('UPDATE races SET route_name = $2, route_points = $3, route_km = $4 WHERE id = $1', [race.id, t.name, JSON.stringify(t.points), t.distance_km]);
      } else if (!(await db.query('SELECT 1 FROM race_points WHERE race_id = $1 LIMIT 1', [race.id])).rows[0]) return { code: 400, error: 'Nejdřív přidej a ulož body závodu.' };
      await db.query(`UPDATE races SET state = 'open', opened_at = now(), closed_at = NULL WHERE id = $1`, [race.id]);
    } else if (to === 'draft' && req.body.wipe === true && ['open', 'closed', 'confirmed'].includes(from)) {
      // zrušení závodu, který už běžel: jízdy i výsledky pryč, přihlášení jezdci a zadání zůstanou
      if (!isAdmin(req)) return { code: 403, error: 'Zrušit rozjetý závod a smazat výsledky může jen admin.' };
      const n = (await db.query('DELETE FROM race_rides d USING race_entries x WHERE x.id = d.entry_id AND x.race_id = $1', [race.id])).rowCount;
      await db.query(`UPDATE races SET state = 'draft', opened_at = NULL, closed_at = NULL, final = NULL, route_name = NULL, route_points = NULL, route_km = NULL WHERE id = $1`, [race.id]);
      await db.query(`INSERT INTO race_log (race_id, kind, reason, by_user) VALUES ($1, 'state', $2, $3)`, [race.id, 'Závod zrušený a vrácený do přípravy, smazaných jízd: ' + n, req.user.id]);
      return { ok: true, state: to, wiped: n };
    } else if (to === 'draft' && from === 'open') {
      if ((await db.query('SELECT 1 FROM race_rides d JOIN race_entries x ON x.id = d.entry_id WHERE x.race_id = $1 LIMIT 1', [race.id])).rows[0]) return { code: 409, error: 'Někdo už odstartoval, do přípravy závod vrátit nejde.' };
      await db.query(`UPDATE races SET state = 'draft', opened_at = NULL, route_name = NULL, route_points = NULL, route_km = NULL WHERE id = $1`, [race.id]);
    } else if (to === 'closed' && from === 'open') {
      await db.query(`UPDATE races SET state = 'closed', closed_at = now() WHERE id = $1`, [race.id]);
      const r = await lockUnused(db, race.id);
      await logState(db, race, to, req);
      return { ok: true, state: to, locked: r.rowCount };
    } else if (to === 'open' && from === 'closed') {
      await db.query(`UPDATE races SET state = 'open', closed_at = NULL WHERE id = $1`, [race.id]);   // omylem ukončený závod
    } else if (to === 'confirmed' && from === 'closed') {
      await db.query(`UPDATE races SET state = 'confirmed', final = $2 WHERE id = $1`, [race.id, JSON.stringify(await rideApi.finalRows(race, db))]);
    } else if (to === 'closed' && from === 'confirmed') {
      await db.query(`UPDATE races SET state = 'closed', final = NULL WHERE id = $1`, [race.id]);
    } else return { code: 409, error: 'Takhle stav závodu změnit nejde. Obnov stránku.' };
    await logState(db, race, to, req);
    return { ok: true, state: to };
  }));

  // ---------- závody pro členy ----------
  // vlaječka v Atlasu: jen přibližné místo (asi na kilometr), přesné zadání vidí jezdci až po otevření
  const AREA = `(CASE WHEN r.type = 'orientacni' THEN (SELECT jsonb_build_array(round(avg(p.lat)::numeric, 2), round(avg(p.lon)::numeric, 2)) FROM race_points p WHERE p.race_id = r.id HAVING COUNT(*) > 0)
      ELSE (SELECT jsonb_build_array(round((x.p->0->>0)::numeric, 2), round((x.p->0->>1)::numeric, 2)) FROM (SELECT COALESCE(r.route_points, (SELECT t.points FROM routes t WHERE t.id = r.route_id AND t.deleted_at IS NULL)) AS p) x WHERE x.p->0 IS NOT NULL) END)`;
  const PUBLIC = `SELECT r.id, r.title, r.type, r.state, r.timed, r.min_percent, r.live_public, r.allow_repeat, r.join_code IS NOT NULL AS needs_code, (r.code_approves AND r.join_code IS NOT NULL) AS code_approves, r.event_id, e.title AS event_title, e.date_from::text AS date_from, e.date_to::text AS date_to, e.place, ${AREA} AS area,
      (SELECT COUNT(*)::int FROM race_entries x WHERE x.race_id = r.id) AS entries, me.id IS NOT NULL AS joined, me.start_no
    FROM races r JOIN events e ON e.id = r.event_id LEFT JOIN race_entries me ON me.race_id = r.id AND me.user_id = $1`;

  // seznam a průběžné pořadí vidí i nepřihlášený, zadání (body, trasu) jen jezdec závodu
  const me = req => req.user ? req.user.id : null;
  app.get('/api/races', maybe, async (req, res) => {
    try { res.set('Cache-Control', 'no-store'); if (!boss(req) && !(await moduleOn())) return res.json([]); res.json((await pool.query(PUBLIC + ' ORDER BY e.date_from DESC, r.id DESC LIMIT 100', [me(req)])).rows); }
    catch (e) { fail(res, e, 'Závody se nepodařilo načíst.'); }
  });

  app.get('/api/races/:id', maybe, async (req, res) => {
    try {
      const r = (await pool.query(PUBLIC + ' WHERE r.id = $2', [me(req), idOf(req.params.id)])).rows[0];
      if (!r) return res.status(404).json({ error: 'Závod nenalezen.' });
      if (!r.joined && !boss(req) && !(await moduleOn())) return res.status(404).json({ error: 'Závody jsou teď vypnuté.' });
      // zadání dostane jen jezdec závodu a až po otevření; stav se kontroluje ve stejném dotazu, který ho čte
      if (r.joined && r.state !== 'draft') {
        const x = (await pool.query(`SELECT route_name, route_points, route_km, ARRAY(SELECT jsonb_build_object('no', p.no, 'name', p.name, 'lat', p.lat, 'lon', p.lon, 'radius', p.radius_m)
          FROM race_points p WHERE p.race_id = r.id ORDER BY p.no) AS points FROM races r WHERE r.id = $1 AND r.state <> 'draft'`, [r.id])).rows[0];
        if (x && r.type === 'trasa') Object.assign(r, { route_name: x.route_name, route_points: x.route_points, route_km: x.route_km });
        else if (x) r.points = x.points;
      }
      res.set('Cache-Control', 'no-store'); res.json(r);
    } catch (e) { fail(res, e, 'Závod se nepodařilo načíst.'); }
  });

  const wrong = new Map();   // závod:uživatel → časy špatných kódů
  app.post('/api/races/:id/join', requireAuth, (req, res) => withRace(req, res, 'Přihlášení do závodu se nepovedlo.', async (db, race) => {
    if (!['draft', 'open'].includes(race.state)) return { code: 409, error: 'Závod už skončil.' };
    if (!boss(req) && !(await moduleOn())) return { code: 409, error: 'Závody jsou teď vypnuté.' };
    if (!(await db.query('SELECT 1 FROM users WHERE id = $1 AND is_approved', [req.user.id])).rows[0]) return { code: 403, error: 'Účet ještě čeká na schválení.' };
    if (race.join_code && !(await db.query('SELECT 1 FROM race_entries WHERE race_id = $1 AND user_id = $2', [race.id, req.user.id])).rows[0]) {
      const code = normCode(req.body && req.body.code), key = race.id + ':' + req.user.id, now = Date.now();
      if (!code) return { code: 403, error: 'Zadej kód závodu od pořadatele.' };
      const bad = (wrong.get(key) || []).filter(t => now - t < 3600000);
      if (bad.length >= 10) return { code: 429, error: 'Příliš mnoho pokusů, zkus to za hodinu nebo se ozvi pořadateli.' };
      if (code !== race.join_code) { if (wrong.size > 5000) wrong.clear(); wrong.set(key, bad.concat(now)); return { code: 403, error: 'Kód závodu nesedí.' }; }
    }
    await db.query('INSERT INTO race_entries (race_id, user_id) VALUES ($1, $2) ON CONFLICT (race_id, user_id) DO NOTHING', [race.id, req.user.id]);
    return { ok: true, joined: true };
  }));
  // nový účet rovnou ze závodu (POST /api/auth/register s raceId a raceCode)
  const wrongIp = new Map();
  app.locals.raceSignup = async req => {
    const race = (await pool.query('SELECT id, title, state, join_code, code_approves FROM races WHERE id = $1', [idOf(req.body.raceId)])).rows[0];
    if (!race || !['draft', 'open'].includes(race.state) || !(await moduleOn())) return { code: 409, error: 'Do tohohle závodu už se přihlásit nejde.' };
    if (!race.join_code) return { approve: false };
    const now = Date.now(), bad = (wrongIp.get(req.ip) || []).filter(t => now - t < 3600000), code = normCode(req.body.raceCode);
    if (!code) return { code: 403, error: 'Zadej kód závodu od pořadatele.' };
    if (bad.length >= 10) return { code: 429, error: 'Příliš mnoho pokusů, zkus to za hodinu nebo se ozvi pořadateli.' };
    if (code !== race.join_code) { if (wrongIp.size > 5000) wrongIp.clear(); wrongIp.set(req.ip, bad.concat(now)); return { code: 403, error: 'Kód závodu nesedí.' }; }
    return { approve: race.code_approves, title: race.title, join: userId => pool.query('INSERT INTO race_entries (race_id, user_id) VALUES ($1, $2) ON CONFLICT (race_id, user_id) DO NOTHING', [race.id, userId]) };
  };
  app.delete('/api/races/:id/join', requireAuth, (req, res) => withRace(req, res, 'Odhlášení ze závodu se nepovedlo.', async (db, race) => {
    if (race.state !== 'draft') return { code: 409, error: 'Závod už je otevřený, odhlásit tě může jen admin.' };
    const mine = (await db.query('SELECT id, start_no FROM race_entries WHERE race_id = $1 AND user_id = $2', [race.id, req.user.id])).rows[0];
    if (mine && mine.start_no) return { code: 409, error: 'Startovní číslo už máš, odhlásit tě může jen admin.' };
    if (mine) await db.query('DELETE FROM race_entries WHERE id = $1', [mine.id]);
    return { ok: true, joined: false };
  }));

  app.get('/api/admin/races/:id/entries', admin, async (req, res) => {
    try {
      const r = await pool.query(`SELECT x.id, x.start_no, x.full_name, x.bike, u.username AS email, u.display_name AS nick,
          COALESCE(u.import_pending, false) AS pending, u.import_code_at AS code_at, u.is_approved AS approved
        FROM race_entries x LEFT JOIN users u ON u.id = x.user_id WHERE x.race_id = $1 ORDER BY x.start_no NULLS LAST, x.id`, [idOf(req.params.id)]);
      res.set('Cache-Control', 'no-store'); res.json(r.rows);
    } catch (e) { fail(res, e, 'Jezdce se nepodařilo načíst.'); }
  });

  // výběr z registrovaných členů: schválení, kteří v závodě ještě nejsou
  app.get('/api/admin/races/:id/candidates', admin, async (req, res) => {
    try {
      const q = '%' + clean(req.query.q, 80).replace(/[\\%_]/g, '\\$&') + '%';
      const r = await pool.query(`SELECT u.id, u.display_name AS nick, u.username AS email, u.bike FROM users u
        WHERE u.is_approved AND (u.display_name ILIKE $2 OR u.username ILIKE $2) AND NOT EXISTS (SELECT 1 FROM race_entries x WHERE x.race_id = $1 AND x.user_id = u.id)
        ORDER BY lower(u.display_name), u.id LIMIT 300`, [idOf(req.params.id), q]);
      res.set('Cache-Control', 'no-store'); res.json(r.rows);
    } catch (e) { fail(res, e, 'Uživatele se nepodařilo načíst.'); }
  });
  // přidá vybrané členy a dá jim další volná startovní čísla; heslo ani přezdívka se nemění
  app.post('/api/admin/races/:id/entries', admin, (req, res) => withRace(req, res, 'Jezdce se nepodařilo přidat.', async (db, race) => {
    const ids = [...new Set((Array.isArray(req.body && req.body.userIds) ? req.body.userIds : []).map(idOf).filter(Boolean))].slice(0, 300);
    if (!['draft', 'open'].includes(race.state)) return { code: 409, error: 'Závod už skončil, jezdce nejde přidat.' };
    if (!ids.length) return { code: 400, error: 'Vyber aspoň jednoho uživatele.' };
    const r = await db.query(`INSERT INTO race_entries (race_id, user_id, start_no, bike)
      SELECT $1, u.id, (SELECT COALESCE(MAX(start_no), 0) FROM race_entries WHERE race_id = $1) + row_number() OVER (ORDER BY array_position($2::int[], u.id)), u.bike
      FROM users u WHERE u.id = ANY($2) AND u.is_approved AND NOT EXISTS (SELECT 1 FROM race_entries x WHERE x.race_id = $1 AND x.user_id = u.id)`, [race.id, ids]);
    return { ok: true, added: r.rowCount };
  }));

  // startovní číslo pro toho, kdo se přihlásil sám, a odhlášení jezdce
  app.put('/api/admin/races/:id/entries/:entry', admin, (req, res) => withRace(req, res, 'Číslo se nepodařilo uložit.', async (db, race) => {
    const no = Number(req.body && req.body.startNo);
    if (!Number.isInteger(no) || no < 1 || no > 99999) return { code: 400, error: 'Startovní číslo musí být celé číslo od 1.' };
    if ((await db.query('SELECT 1 FROM race_entries WHERE race_id = $1 AND start_no = $2 AND id <> $3', [race.id, no, idOf(req.params.entry)])).rows[0]) return { code: 409, error: 'Startovní číslo ' + no + ' už v závodě někdo má.' };
    const r = await db.query('UPDATE race_entries SET start_no = $3 WHERE race_id = $1 AND id = $2', [race.id, idOf(req.params.entry), no]);
    return r.rowCount ? { ok: true } : { code: 404, error: 'Jezdec nenalezen.' };
  }));
  app.delete('/api/admin/races/:id/entries/:entry', admin, (req, res) => withRace(req, res, 'Jezdce se nepodařilo odhlásit.', async (db, race) => {
    if (race.state !== 'draft') return { code: 409, error: 'Jezdce jde odhlásit jen v přípravě závodu.' };
    const r = await db.query('DELETE FROM race_entries WHERE race_id = $1 AND id = $2', [race.id, idOf(req.params.entry)]);
    return r.rowCount ? { ok: true } : { code: 404, error: 'Jezdec nenalezen.' };
  }));

  // Ke každému řádku doplní, co se s ním stane: new (nový účet) / join (účet už je) / update / same / error
  async function classify(db, raceId, riders) {
    const users = new Map((await db.query('SELECT id, lower(username) AS email, is_approved FROM users WHERE lower(username) = ANY($1)',
      [riders.map(x => x.email)])).rows.map(u => [u.email, u]));
    const entries = (await db.query('SELECT user_id, start_no, full_name, bike FROM race_entries WHERE race_id = $1', [raceId])).rows;
    const byUser = new Map(entries.filter(x => x.user_id).map(x => [x.user_id, x]));
    for (const x of riders) {
      if (x.error) { x.action = 'error'; continue; }
      const u = users.get(x.email), mine = u && byUser.get(u.id);
      x.userId = u ? u.id : null;
      x.waiting = !!(u && !u.is_approved);
      x.action = !u ? 'new' : !mine ? 'join'
        : mine.start_no === x.startNo && (mine.full_name || '') === x.name && (mine.bike || '') === x.bike ? 'same' : 'update';
    }
    // číslo drží jezdec, který v tabulce není (nebo má řádek s chybou) → kolize; prohození dvou čísel v tabulce je v pořádku.
    // Vyřazením řádku se uvolní další kontrola, proto dokola, dokud se něco mění.
    for (let again = true; again;) {
      again = false;
      const moving = new Set(riders.filter(x => x.action !== 'error' && x.userId).map(x => x.userId));
      const held = new Set(entries.filter(x => x.start_no && !moving.has(x.user_id)).map(x => x.start_no));
      for (const x of riders) if (x.action !== 'error' && held.has(x.startNo)) { x.action = 'error'; x.error = 'Startovní číslo ' + x.startNo + ' už má v závodě někdo jiný.'; again = true; }
    }
  }

  async function freeNick(db, startNo) {
    for (let i = 1; ; i++) {
      const nick = 'Jezdec ' + startNo + (i > 1 ? '-' + i : '');
      if (!(await db.query('SELECT 1 FROM users WHERE lower(display_name) = lower($1)', [nick])).rows[0]) return nick;
    }
  }

  app.post('/api/admin/races/:id/import', admin, async (req, res) => {
    const raceId = idOf(req.params.id), commit = req.body && req.body.commit === true;
    let parsed;
    try { parsed = readRiders(parseTable(Buffer.from(String((req.body && req.body.file) || ''), 'base64'))); }
    catch (e) { parsed = { error: 'Soubor se nepodařilo přečíst. Ulož tabulku jako .xlsx nebo .csv.' }; }
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const riders = parsed.riders;
    let db;
    try {
      db = await pool.connect();
      await db.query('BEGIN');
      // zámek závodu: dvě nahrání naráz se seřadí za sebe
      const race = (await db.query('SELECT state FROM races WHERE id = $1 FOR UPDATE', [raceId])).rows[0];
      if (!race) { await db.query('ROLLBACK'); return res.status(404).json({ error: 'Závod nenalezen.' }); }
      if (commit && !['draft', 'open'].includes(race.state)) { await db.query('ROLLBACK'); return res.status(409).json({ error: 'Závod už skončil, jezdce nejde přidat.' }); }
      await classify(db, raceId, riders);
      if (commit) {
        for (const x of riders) {
          if (x.action === 'error' || x.action === 'same') continue;
          if (x.action === 'new') {
            x.userId = (await db.query(`INSERT INTO users (username, password_hash, display_name, is_approved, must_change_password, import_pending)
              VALUES ($1, $2, $3, true, true, true) RETURNING id`, [x.email, NO_PASSWORD, await freeNick(db, x.startNo)])).rows[0].id;
          }
          await db.query(`INSERT INTO race_entries (race_id, user_id, start_no, full_name, bike) VALUES ($1,$2,$3,$4,$5)
            ON CONFLICT (race_id, user_id) DO UPDATE SET start_no = EXCLUDED.start_no, full_name = EXCLUDED.full_name, bike = EXCLUDED.bike`,
          [raceId, x.userId, x.startNo, x.name, x.bike || null]);
        }
      }
      await db.query(commit ? 'COMMIT' : 'ROLLBACK');
      const counts = { new: 0, join: 0, update: 0, same: 0, error: 0 };
      riders.forEach(x => counts[x.action]++);
      res.json({ saved: commit, counts, rows: riders.map(x => ({ line: x.line, email: x.email, name: x.name, startNo: x.startNo, bike: x.bike, action: x.action, waiting: !!x.waiting, error: x.error })) });
    } catch (e) {
      if (db) await db.query('ROLLBACK').catch(() => {});
      if (e.code === '23505') return res.status(409).json({ error: 'Mezitím se něco změnilo (nový účet nebo startovní číslo). Nic se neuložilo, zkontroluj náhled znovu.' });
      fail(res, e, 'Tabulku se nepodařilo nahrát, nic se neuložilo.');
    } finally { if (db) db.release(); }
  });

  app.post('/api/admin/races/:id/codes', admin, async (req, res) => {
    try {
      const b = req.body || {}, entryId = b.entryId == null ? null : idOf(b.entryId);
      if (entryId == null && !['missing', 'all'].includes(b.mode)) return res.status(400).json({ error: 'Vyber, komu kódy vytvořit.' });
      if (entryId == null && !(await pool.query(`SELECT 1 FROM races WHERE id = $1 AND state IN ('draft', 'open')`, [idOf(req.params.id)])).rows[0]) return res.status(409).json({ error: 'Závod už skončil, kód jde vytvořit jen jednotlivě.' });
      const list = (await pool.query(`SELECT x.user_id, x.start_no, x.full_name, u.username AS email
        FROM race_entries x JOIN users u ON u.id = x.user_id AND u.import_pending
        WHERE x.race_id = $1 AND ($2::int IS NULL OR x.id = $2) AND ($3 OR u.import_code_at IS NULL)
        ORDER BY x.start_no NULLS LAST, x.id`, [idOf(req.params.id), entryId, entryId != null || b.mode === 'all'])).rows;
      if (entryId != null && !list.length) return res.status(409).json({ error: 'Tenhle jezdec má vlastní heslo, kód nepotřebuje.' });
      for (const x of list) { x.code = makeCode(); x.hash = await bcrypt.hash(normCode(x.code), CODE_ROUNDS); }
      // jeden příkaz = buď platí všechny kódy, nebo žádný; kdo si mezitím nastavil heslo, toho se nedotkne
      const done = new Set((await pool.query(`UPDATE users u SET password_hash = n.hash, must_change_password = true, import_code_at = now()
        FROM unnest($1::int[], $2::text[]) AS n(id, hash) WHERE u.id = n.id AND u.import_pending RETURNING u.id`,
      [list.map(x => x.user_id), list.map(x => x.hash)])).rows.map(r => r.id));
      console.log('Admin ' + req.user.id + ' vytvořil kódy k závodu ' + req.params.id + ': ' + done.size);
      res.set('Cache-Control', 'no-store');
      res.json(list.filter(x => done.has(x.user_id)).map(x => ({ startNo: x.start_no, name: x.full_name, email: x.email, code: x.code })));
    } catch (e) { fail(res, e, 'Kódy se nepodařilo vytvořit.'); }
  });

  rideApi = require('./race-ride-api').mount(app, { pool, admin, requireAuth, optionalAuth, withRace, moduleOn, fail, idOf, clean });
}

module.exports = { mount };
