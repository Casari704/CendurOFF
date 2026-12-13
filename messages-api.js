// ---------------------------------------------------------------
// CendurOFF Zprávy (v5.48) – soukromé zprávy mezi členy + upozornění od systému
//  GET    /api/messages/unread                 → { dm, notif, total }   (levný dotaz pro odznak v hlavičce)
//  GET    /api/messages/conversations          → { items:[ {kind:'dm'|'notif', ...} ], blocked:[ids] }
//  GET    /api/messages/users?q=               → hledání členů podle přezdívky nebo role (admin, moderátor)
//  GET    /api/messages/with/:userId?after=    → zprávy s jedním členem (a označí je jako přečtené)
//  POST   /api/messages/with/:userId           → { text }
//  DELETE /api/messages/with/:userId           → smaže konverzaci jen u mě;  DELETE /api/messages/notifications → smaže moje upozornění
//  GET    /api/messages/notifications?after=   → upozornění (a označí je jako přečtená)
//  POST   /api/messages/block/:userId  /  DELETE /api/messages/block/:userId
// Upozornění vytváří server: app.locals.notify(userId, type, text, link).
// ---------------------------------------------------------------
const MAX_LEN = 2000;
const PER_MIN = 20;
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS dm_messages (
  id SERIAL PRIMARY KEY,
  from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS dm_to_unread_idx ON dm_messages (to_id, read_at);
CREATE INDEX IF NOT EXISTS dm_pair_idx ON dm_messages (from_id, to_id, id);
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  text TEXT NOT NULL,
  link TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS notif_user_idx ON notifications (user_id, id);
CREATE TABLE IF NOT EXISTS dm_clears (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  peer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cleared_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, peer_id)
);
CREATE TABLE IF NOT EXISTS user_blocks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, blocked_id)
);`;

function cleanText(v, max) { return String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max); }
function safeLink(l) { l = cleanText(l, 300); return /^[\w./?=&#%-]+$/.test(l) && !/^(https?:|\/\/|javascript:)/i.test(l) ? l : null; }

function mount(app, { pool, requireAuth }) {
  let ready = null;
  function ensure() {
    if (!ready) ready = pool.query(SCHEMA_SQL).catch(err => { ready = null; console.error('Zprávy: tabulky se nepodařilo založit:', err); throw err; });
    return ready;
  }
  (app.locals.cendurSchemas = app.locals.cendurSchemas || []).push(() => ensure());
  const whenReady = (req, res, next) => ensure().then(() => next(), () => res.status(500).json({ error: 'Zprávy nejsou připravené.' }));

  // upozornění od systému (nikdy nepadá – nesmí rozbít akci, ze které vzniká)
  app.locals.notify = async (userId, type, text, link) => {
    try {
      await ensure();
      await pool.query('INSERT INTO notifications (user_id, type, text, link) VALUES ($1,$2,$3,$4)', [userId, String(type).slice(0, 40), cleanText(text, 500), safeLink(link)]);
      if (Math.random() < 0.02) pool.query(`DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < now() - interval '90 days'`).catch(() => {});
    } catch (e) { console.error('Zprávy: upozornění se nepodařilo uložit:', e.message); }
  };

  const hits = new Map();
  // blokace administrátora se nepočítá: admin může psát komukoliv (a nikdo ho nezablokuje), platí jen jeho vlastní blokace
  const isBlocked = async (a, b) => (await pool.query(`SELECT 1 FROM user_blocks k JOIN users bu ON bu.id = k.blocked_id
    WHERE bu.role <> 'admin' AND ((k.user_id = $1 AND k.blocked_id = $2) OR (k.user_id = $2 AND k.blocked_id = $1)) LIMIT 1`, [a, b])).rows.length > 0;

  app.get('/api/messages/unread', whenReady, requireAuth, async (req, res) => {
    try {
      const r = await pool.query(`SELECT
        (SELECT COUNT(*) FROM dm_messages WHERE to_id = $1 AND read_at IS NULL)::int AS dm,
        (SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL)::int AS notif`, [req.user.id]);
      const { dm, notif } = r.rows[0];
      res.set('Cache-Control', 'no-store');
      res.json({ dm, notif, total: dm + notif });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Chyba serveru.' }); }
  });

  app.get('/api/messages/conversations', whenReady, requireAuth, async (req, res) => {
    try {
      const uid = req.user.id;
      const dm = await pool.query(`
        WITH m AS (SELECT CASE WHEN from_id = $1 THEN to_id ELSE from_id END AS peer, id, text, created_at, from_id, to_id, read_at
                   FROM dm_messages WHERE (from_id = $1 OR to_id = $1)
                     AND id > COALESCE((SELECT cleared_id FROM dm_clears c WHERE c.user_id = $1 AND c.peer_id = CASE WHEN from_id = $1 THEN to_id ELSE from_id END), 0)),
        last AS (SELECT DISTINCT ON (peer) peer, id, text, created_at, from_id FROM m ORDER BY peer, id DESC),
        un AS (SELECT peer, COUNT(*) AS n FROM m WHERE to_id = $1 AND read_at IS NULL GROUP BY peer)
        SELECT l.peer AS id, u.display_name AS nick, u.role, l.text, l.created_at, l.from_id, COALESCE(un.n, 0)::int AS unread
        FROM last l JOIN users u ON u.id = l.peer LEFT JOIN un ON un.peer = l.peer
        ORDER BY l.id DESC LIMIT 100`, [uid]);
      const nt = await pool.query(`SELECT
        (SELECT text FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 1) AS text,
        (SELECT created_at FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 1) AS created_at,
        (SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL)::int AS unread`, [uid]);
      const bl = await pool.query('SELECT blocked_id FROM user_blocks WHERE user_id = $1', [uid]);
      res.set('Cache-Control', 'no-store');
      res.json({ items: [{ kind: 'notif', title: 'Upozornění', text: nt.rows[0].text, created_at: nt.rows[0].created_at, unread: nt.rows[0].unread }]
        .concat(dm.rows.map(x => Object.assign({ kind: 'dm' }, x))), blocked: bl.rows.map(x => x.blocked_id) });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Zprávy se nepodařilo načíst.' }); }
  });

  app.get('/api/messages/users', whenReady, requireAuth, async (req, res) => {
    try {
      const q = cleanText(req.query.q, 40).replace(/[%_\\]/g, m => '\\' + m);
      // kdo napíše „admin“ nebo „moderátor“ (stačí začátek, od 3 znaků), najde i členy s touto rolí bez ohledu na přezdívku
      const rq = q.replace(/\\/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const roles = rq.length >= 3 ? ['admin', 'moderator'].filter(x => x.startsWith(rq)) : [];
      const r = await pool.query(`SELECT id, display_name AS nick, role FROM users
        WHERE is_approved = true AND id <> $1 AND ($2 = '' OR display_name ILIKE $3 OR role = ANY($5::text[]))
        ORDER BY (role = ANY($5::text[])) DESC, (display_name ILIKE $4) DESC, display_name ASC LIMIT 15`, [req.user.id, q, '%' + q + '%', q + '%', roles]);
      res.json(r.rows);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Hledání se nepovedlo.' }); }
  });

  app.get('/api/messages/with/:id', whenReady, requireAuth, async (req, res) => {
    try {
      const peer = Number(req.params.id), uid = req.user.id;
      if (!Number.isInteger(peer) || peer === uid) return res.status(400).json({ error: 'Neplatný uživatel.' });
      const u = await pool.query('SELECT id, display_name AS nick, role FROM users WHERE id = $1 AND is_approved = true', [peer]);
      if (!u.rows[0]) return res.status(404).json({ error: 'Uživatel nenalezen.' });
      const after = Number(req.query.after);
      const base = 'SELECT id, from_id, text, created_at, read_at FROM dm_messages WHERE ((from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)) AND id > COALESCE((SELECT cleared_id FROM dm_clears WHERE user_id = $1 AND peer_id = $2), 0)';
      const r = Number.isFinite(after) && after > 0
        ? await pool.query(base + ' AND id > $3 ORDER BY id ASC LIMIT 200', [uid, peer, after])
        : await pool.query('SELECT * FROM (' + base + ' ORDER BY id DESC LIMIT 100) t ORDER BY id ASC', [uid, peer]);
      pool.query('UPDATE dm_messages SET read_at = now() WHERE to_id = $1 AND from_id = $2 AND read_at IS NULL', [uid, peer]).catch(() => {});
      const bl = await pool.query('SELECT 1 FROM user_blocks WHERE user_id = $1 AND blocked_id = $2', [uid, peer]);
      res.set('Cache-Control', 'no-store');
      res.json({ peer: u.rows[0], blocked: bl.rows.length > 0, messages: r.rows });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Konverzaci se nepodařilo načíst.' }); }
  });

  app.post('/api/messages/with/:id', whenReady, requireAuth, async (req, res) => {
    try {
      const peer = Number(req.params.id), uid = req.user.id;
      if (!Number.isInteger(peer) || peer === uid) return res.status(400).json({ error: 'Neplatný uživatel.' });
      const text = cleanText(req.body && req.body.text, MAX_LEN + 1);
      if (!text) return res.status(400).json({ error: 'Napiš nějakou zprávu.' });
      if (text.length > MAX_LEN) return res.status(400).json({ error: 'Zpráva může mít nejvýš ' + MAX_LEN + ' znaků.' });
      const u = await pool.query('SELECT id FROM users WHERE id = $1 AND is_approved = true', [peer]);
      if (!u.rows[0]) return res.status(404).json({ error: 'Uživatel nenalezen.' });
      if (await isBlocked(uid, peer)) return res.status(403).json({ error: 'Tomuto uživateli teď nelze psát.' });
      const now = Date.now();
      const list = (hits.get(uid) || []).filter(t => now - t < 60000);
      if (list.length >= PER_MIN) return res.status(429).json({ error: 'Píšeš moc rychle, chvilku počkej.' });
      list.push(now); hits.set(uid, list); if (hits.size > 5000) hits.clear();
      const r = await pool.query('INSERT INTO dm_messages (from_id, to_id, text) VALUES ($1,$2,$3) RETURNING id, from_id, text, created_at, read_at', [uid, peer, text]);
      res.status(201).json(r.rows[0]);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Zprávu se nepodařilo odeslat.' }); }
  });

  app.get('/api/messages/notifications', whenReady, requireAuth, async (req, res) => {
    try {
      const after = Number(req.query.after);
      const r = Number.isFinite(after) && after > 0
        ? await pool.query('SELECT id, type, text, link, created_at, read_at FROM notifications WHERE user_id = $1 AND id > $2 ORDER BY id ASC LIMIT 200', [req.user.id, after])
        : await pool.query('SELECT * FROM (SELECT id, type, text, link, created_at, read_at FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 100) t ORDER BY id ASC', [req.user.id]);
      pool.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]).catch(() => {});
      res.set('Cache-Control', 'no-store');
      res.json(r.rows);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Upozornění se nepodařilo načíst.' }); }
  });

  // smazání celé konverzace: jen u toho, kdo ji maže (druhý ji vidí dál); smazaná je trvale, až když ji smažou oba
  app.delete('/api/messages/with/:id', whenReady, requireAuth, async (req, res) => {
    try {
      const peer = Number(req.params.id), uid = req.user.id;
      if (!Number.isInteger(peer) || peer === uid) return res.status(400).json({ error: 'Neplatný uživatel.' });
      const m = await pool.query('SELECT COALESCE(MAX(id), 0)::int AS mx FROM dm_messages WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)', [uid, peer]);
      const mx = m.rows[0].mx;
      if (mx) {
        await pool.query('INSERT INTO dm_clears (user_id, peer_id, cleared_id) VALUES ($1,$2,$3) ON CONFLICT (user_id, peer_id) DO UPDATE SET cleared_id = EXCLUDED.cleared_id', [uid, peer, mx]);
        await pool.query('UPDATE dm_messages SET read_at = now() WHERE to_id = $1 AND from_id = $2 AND read_at IS NULL', [uid, peer]);
        const o = await pool.query('SELECT cleared_id FROM dm_clears WHERE user_id = $1 AND peer_id = $2', [peer, uid]);
        if (o.rows[0]) await pool.query('DELETE FROM dm_messages WHERE ((from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)) AND id <= $3', [uid, peer, Math.min(mx, o.rows[0].cleared_id)]);
      }
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Konverzaci se nepodařilo smazat.' }); }
  });

  app.delete('/api/messages/notifications', whenReady, requireAuth, async (req, res) => {
    try { await pool.query('DELETE FROM notifications WHERE user_id = $1', [req.user.id]); res.json({ ok: true }); }
    catch (e) { console.error(e); res.status(500).json({ error: 'Upozornění se nepodařilo smazat.' }); }
  });

  app.post('/api/messages/block/:id', whenReady, requireAuth, async (req, res) => {
    try {
      const peer = Number(req.params.id);
      if (!Number.isInteger(peer) || peer === req.user.id) return res.status(400).json({ error: 'Neplatný uživatel.' });
      const t = await pool.query('SELECT role FROM users WHERE id = $1', [peer]);
      if (t.rows[0] && t.rows[0].role === 'admin') return res.status(403).json({ error: 'Administrátora nelze zablokovat.' });
      await pool.query('INSERT INTO user_blocks (user_id, blocked_id) SELECT $1, id FROM users WHERE id = $2 ON CONFLICT DO NOTHING', [req.user.id, peer]);
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Nepodařilo se uložit.' }); }
  });
  app.delete('/api/messages/block/:id', whenReady, requireAuth, async (req, res) => {
    try { await pool.query('DELETE FROM user_blocks WHERE user_id = $1 AND blocked_id = $2', [req.user.id, Number(req.params.id)]); res.json({ ok: true }); }
    catch (e) { console.error(e); res.status(500).json({ error: 'Nepodařilo se uložit.' }); }
  });
}

module.exports = { mount, safeLink, cleanText };
