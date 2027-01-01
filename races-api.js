// ---------------------------------------------------------------
// CendurOFF – Závody: závod u Akce, nahrání závodníků z tabulky a jednorázové kódy
//   GET    /api/admin/races                – závody s počty jezdců
//   POST   /api/admin/races                – { eventId, title, type:'orientacni'|'trasa' }
//   GET    /api/admin/races/:id/entries    – přihlášení jezdci (e-mail a jméno vidí jen admin)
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
const CODE_ROUNDS = 8;         // kód má 40 náhodných bitů; nižší náročnost, ať stovky kódů nezdrží server

function mount(app, { pool, requireAuth, isAdmin }) {
  const admin = [requireAuth, (req, res, next) => isAdmin(req) ? next() : res.status(403).json({ error: 'Jen pro admina.' })];
  const clean = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
  const fail = (res, e, msg) => { console.error(e); res.status(500).json({ error: msg }); };
  const idOf = v => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2147483648 ? n : 0; };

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
      const r = await pool.query(`INSERT INTO races (event_id, title, type, created_by)
        SELECT id, $2, $3, $4 FROM events WHERE id = $1 RETURNING id`, [idOf(b.eventId), title, b.type, req.user.id]);
      if (!r.rows[0]) return res.status(400).json({ error: 'Vyber akci, ke které závod patří.' });
      res.status(201).json({ id: r.rows[0].id });
    } catch (e) { fail(res, e, 'Závod se nepodařilo založit.'); }
  });

  app.get('/api/admin/races/:id/entries', admin, async (req, res) => {
    try {
      const r = await pool.query(`SELECT x.id, x.start_no, x.full_name, x.bike, u.username AS email, u.display_name AS nick,
          COALESCE(u.import_pending, false) AS pending, u.import_code_at AS code_at, u.is_approved AS approved
        FROM race_entries x LEFT JOIN users u ON u.id = x.user_id WHERE x.race_id = $1 ORDER BY x.start_no NULLS LAST, x.id`, [idOf(req.params.id)]);
      res.set('Cache-Control', 'no-store'); res.json(r.rows);
    } catch (e) { fail(res, e, 'Jezdce se nepodařilo načíst.'); }
  });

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
}

module.exports = { mount };
