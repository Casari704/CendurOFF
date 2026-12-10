// ---------------------------------------------------------------
// CendurOFF Komunita – články (v4.64)
//   kind 'aktuality'   – krátké zprávy, píše jen admin
//   kind 'fotoreporty' – články z výletů, píší reporter, moderátor a admin (users.role)
// Čtení je veřejné. Fotky se ukládají jako obrázky (bytea) a posílají se zvlášť (GET /api/posts/photo/:id),
// takže seznam článků je malý a fotky se stahují až když jsou vidět.
//   GET    /api/posts?kind=…&before=<id>   – 10 článků, nejnovější první
//   GET    /api/posts/photo/:id            – obrázek
//   GET    /api/posts/perm                 – co smí přihlášený psát
//   POST   /api/posts                      – { kind, title, text, photos:[data:image/...;base64,...] }
//   PUT    /api/posts/:id                  – { title, text }  (autor nebo admin)
//   DELETE /api/posts/:id                  – autor nebo admin
// ---------------------------------------------------------------
const { detectImageType } = require('./security');
const { syncPhotos } = require('./photo-util');

const KINDS = ['aktuality', 'fotoreporty'];
const MAX_PHOTOS = { aktuality: 4, fotoreporty: 12 };
const MAX_PHOTO_BYTES = 1500000;
const MAX_TITLE = 120, MAX_TEXT = 8000;
const PAGE = 10;
const DATA_URL = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;

// v5.10: text a náhled automatické novinky o trase (mimo mount, ať jde otestovat)
const nf = (n, d) => Number(n).toLocaleString('cs-CZ', { minimumFractionDigits: d, maximumFractionDigits: d });
function routeNews(name, nick, km, gain, surface) {
  const bits = ['Délka ' + nf(km, km >= 100 ? 0 : 1) + ' km'];
  if (surface) {
    const sot = Math.round((surface.sotolina || 0) * 100), hl = Math.round((surface.hlina || 0) * 100);
    bits.push('šotolina ' + sot + ' %');
    if (hl > 0) bits.push('hlína a ostatní ' + hl + ' %');
  }
  if (gain > 0) bits.push('převýšení ' + nf(gain, 0) + ' m');
  return 'Přibyla nová trasa „' + name + '“ od ' + (nick || 'uživatele') + '.\n' + bits.join(' · ') + '.';
}
// jednoduchý náhled trasy: ≤ 60 bodů v souřadnicích 0–100 (bez mapových podkladů, takže nic nestojí navíc)
function routePreview(points) {
  const pts = (points || []).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (pts.length < 2) return null;
  const step = Math.max(1, Math.ceil(pts.length / 60)), pick = [];
  for (let i = 0; i < pts.length; i += step) pick.push(pts[i]);
  if (pick[pick.length - 1] !== pts[pts.length - 1]) pick.push(pts[pts.length - 1]);
  const lat0 = pts.reduce((a, p) => a + p[0], 0) / pts.length, kx = Math.cos(lat0 * Math.PI / 180);
  const xy = pick.map(p => [p[1] * kx, -p[0]]);
  const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) || 1e-6, sc = 100 / span;
  const w = +((maxX - minX) * sc).toFixed(1), h = +((maxY - minY) * sc).toFixed(1);
  return { w, h, d: xy.map(p => ((p[0] - minX) * sc).toFixed(1) + ',' + ((p[1] - minY) * sc).toFixed(1)).join(' ') };
}

function mount(app, { pool, requireAuth, optionalAuth, isAdmin, atLeast }) {
  let ready = null;
  function ensure() {
    if (!ready) {
      ready = (async () => {
        await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS can_report BOOLEAN NOT NULL DEFAULT false`);
        await pool.query(`CREATE TABLE IF NOT EXISTS posts (
          id SERIAL PRIMARY KEY,
          kind TEXT NOT NULL,
          user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ
        )`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_posts_kind ON posts(kind, id DESC)`);
        // v5.10: automatická novinka o nové trase (route_id = trasa, meta = náhled a čísla)
        await pool.query(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS route_id INTEGER`);
        await pool.query(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS meta JSONB`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_posts_route ON posts(route_id) WHERE route_id IS NOT NULL`);
        await pool.query(`CREATE TABLE IF NOT EXISTS post_photos (
          id SERIAL PRIMARY KEY,
          post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
          pos INTEGER NOT NULL DEFAULT 0,
          mime TEXT NOT NULL,
          data BYTEA NOT NULL
        )`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_post_photos_post ON post_photos(post_id, pos)`);
        await pool.query(`CREATE TABLE IF NOT EXISTS post_comments (
          id SERIAL PRIMARY KEY,
          post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
          user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          text TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_post_comments_post ON post_comments(post_id, id)`);
      })().catch(err => { ready = null; console.error('Články: tabulky se nepodařilo založit:', err); throw err; });
    }
    return ready;
  }
  (app.locals.cendurSchemas = app.locals.cendurSchemas || []).push(() => ensure());
  const whenReady = (req, res, next) => ensure().then(() => next(), () => res.status(500).json({ error: 'Články nejsou připravené.' }));

  async function canWrite(req, kind) {
    if (kind === 'aktuality') return isAdmin(req);
    return atLeast(req, 'reporter');   // reporter, moderátor, admin
  }
  const clean = (s, n) => String(s == null ? '' : s).replace(/\r\n/g, '\n').trim().slice(0, n);

  app.get('/api/posts/perm', whenReady, requireAuth, async (req, res) => {
    try {
      res.json({ aktuality: await canWrite(req, 'aktuality'), fotoreporty: await canWrite(req, 'fotoreporty') });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Oprávnění se nepodařilo zjistit.' }); }
  });

  app.get('/api/posts', whenReady, async (req, res) => {
    try {
      const kind = String(req.query.kind || '');
      if (!KINDS.includes(kind)) return res.status(400).json({ error: 'Neznámá kategorie.' });
      const before = Number(req.query.before);
      const args = [kind, PAGE + 1];
      let beforeSql = '';
      if (Number.isFinite(before) && before > 0) { args.push(before); beforeSql = 'AND p.id < $3'; }
      // novinky o trasách smazaných z Atlasu se nezobrazují
      const r = await pool.query(
        `SELECT p.id, p.kind, p.title, p.body AS text, p.created_at, p.updated_at, p.user_id, p.route_id, p.meta, u.display_name AS nick, u.role,
                COALESCE((SELECT json_agg(ph.id ORDER BY ph.pos, ph.id) FROM post_photos ph WHERE ph.post_id = p.id), '[]'::json) AS photos,
                (SELECT COUNT(*)::int FROM post_comments c WHERE c.post_id = p.id) AS comments
         FROM posts p LEFT JOIN users u ON u.id = p.user_id LEFT JOIN routes rt ON rt.id = p.route_id
         WHERE p.kind = $1 AND (p.route_id IS NULL OR (rt.deleted_at IS NULL AND rt.scope = 'online')) ${beforeSql}
         ORDER BY p.id DESC LIMIT $2`, args);
      const more = r.rows.length > PAGE;
      res.json({ posts: r.rows.slice(0, PAGE), more });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Články se nepodařilo načíst.' }); }
  });

  app.get('/api/posts/photo/:id', whenReady, async (req, res) => {
    try {
      const r = await pool.query('SELECT mime, data FROM post_photos WHERE id = $1', [Number(req.params.id)]);
      if (!r.rows[0]) return res.status(404).end();
      res.set({ 'Content-Type': r.rows[0].mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
      res.send(r.rows[0].data);
    } catch (e) { console.error(e); res.status(500).end(); }
  });

  app.post('/api/posts', whenReady, requireAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const kind = String(b.kind || '');
      if (!KINDS.includes(kind)) return res.status(400).json({ error: 'Neznámá kategorie.' });
      if (!(await canWrite(req, kind))) return res.status(403).json({ error: kind === 'aktuality' ? 'Aktuality přidává jen admin.' : 'Články smí přidávat jen reporteři, moderátoři a admin.' });
      const title = clean(b.title, MAX_TITLE), text = clean(b.text, MAX_TEXT);
      if (title.length < 3) return res.status(400).json({ error: 'Napiš nadpis (aspoň 3 znaky).' });
      if (!text) return res.status(400).json({ error: 'Napiš text článku.' });
      const photos = Array.isArray(b.photos) ? b.photos : [];
      if (photos.length > MAX_PHOTOS[kind]) return res.status(400).json({ error: 'Nejvýš ' + MAX_PHOTOS[kind] + ' fotek.' });
      const bufs = [];
      for (const d of photos) {
        const m = DATA_URL.exec(String(d));
        if (!m) return res.status(400).json({ error: 'Fotka není platný obrázek.' });
        const buf = Buffer.from(m[2], 'base64');
        const type = detectImageType(buf);
        if (!type) return res.status(400).json({ error: 'Fotka není platný obrázek.' });
        if (buf.length > MAX_PHOTO_BYTES) return res.status(400).json({ error: 'Fotka je příliš velká (nejvýš 1,5 MB).' });
        bufs.push({ type, buf });
      }
      const ins = await pool.query('INSERT INTO posts (kind, user_id, title, body) VALUES ($1,$2,$3,$4) RETURNING id', [kind, req.user.id, title, text]);
      const id = ins.rows[0].id;
      for (let i = 0; i < bufs.length; i++) {
        await pool.query('INSERT INTO post_photos (post_id, pos, mime, data) VALUES ($1,$2,$3,$4)', [id, i, bufs[i].type, bufs[i].buf]);
      }
      res.status(201).json({ id });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Článek se nepodařilo uložit.' }); }
  });

  // ---------- v5.10: automatická novinka o nové trase ----------
  //  volá se ze server.js po uložení trasy (app.locals.announceRoute); příspěvek se vytvoří hned,
  //  procento šotoliny se doplní, jakmile je spočítaný povrch trasy (OSM)
  const DAY_CAP = 5;   // nejvýš tolik novinek o trasách od jednoho uživatele za den (ochrana před zahlcením)
  async function announceRoute(routeId) {
    await ensure();
    const r = await pool.query(
      `SELECT r.id, r.name, r.owner_id, r.points, r.distance_km, r.elev_gain_m, r.route_type, r.deleted_at, u.display_name AS nick
       FROM routes r LEFT JOIN users u ON u.id = r.owner_id WHERE r.id = $1`, [routeId]);
    const rt = r.rows[0];
    if (!rt || rt.deleted_at) return;
    const cap = await pool.query(`SELECT COUNT(*)::int n FROM posts WHERE route_id IS NOT NULL AND user_id = $1 AND created_at > now() - interval '1 day'`, [rt.owner_id]);
    if (cap.rows[0].n >= DAY_CAP) return;
    const km = Number(rt.distance_km) || 0, gain = Number(rt.elev_gain_m) || 0;
    const name = clean(rt.name, 80);
    const meta = { type: rt.route_type, km: +km.toFixed(1), gain: Math.round(gain), prev: routePreview(rt.points) };
    const ins = await pool.query(
      `INSERT INTO posts (kind, user_id, title, body, route_id, meta) VALUES ('aktuality', $1, $2, $3, $4, $5) RETURNING id`,
      [rt.owner_id, ('Nová trasa: ' + name).slice(0, MAX_TITLE), routeNews(name, rt.nick, km, gain, null), rt.id, JSON.stringify(meta)]);
    const postId = ins.rows[0].id;
    if (!app.locals.routeTerrain) return;
    try {
      const t = await app.locals.routeTerrain(rt.id, rt.points);
      if (!t || !t.surface) return;
      meta.sot = Math.round((t.surface.sotolina || 0) * 100);
      meta.hl = Math.round((t.surface.hlina || 0) * 100);
      await pool.query('UPDATE posts SET body = $2, meta = $3 WHERE id = $1', [postId, routeNews(name, rt.nick, km, gain, t.surface), JSON.stringify(meta)]);
    } catch (e) { console.error('Novinka o trase: povrch se nepodařilo zjistit:', e.message); }
  }
  app.locals.announceRoute = id => announceRoute(id).catch(e => console.error('Novinka o trase:', e.message));

  // ---------- komentáře (v4.68): čtení veřejné, psát smí každý přihlášený ----------
  const MAX_COMMENT = 1000, PER_MIN = 6;
  const hits = new Map();
  const CSEL = `SELECT c.id, c.post_id, c.user_id, c.text, c.created_at, u.display_name AS nick, u.role
                FROM post_comments c LEFT JOIN users u ON u.id = c.user_id`;
  app.get('/api/posts/:id/comments', whenReady, async (req, res) => {
    try {
      const r = await pool.query(CSEL + ' WHERE c.post_id = $1 ORDER BY c.id ASC LIMIT 300', [Number(req.params.id)]);
      res.json(r.rows);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Komentáře se nepodařilo načíst.' }); }
  });
  app.post('/api/posts/:id/comments', whenReady, requireAuth, async (req, res) => {
    try {
      const text = String((req.body && req.body.text) || '').replace(/\r\n/g, '\n').trim();
      if (!text) return res.status(400).json({ error: 'Napiš komentář.' });
      if (text.length > MAX_COMMENT) return res.status(400).json({ error: 'Komentář může mít nejvýš ' + MAX_COMMENT + ' znaků.' });
      const now = Date.now();
      const list = (hits.get(req.user.id) || []).filter(t => now - t < 60000);
      if (list.length >= PER_MIN) return res.status(429).json({ error: 'Píšeš moc rychle, chvilku počkej.' });
      list.push(now); hits.set(req.user.id, list);
      if (hits.size > 5000) hits.clear();
      const post = await pool.query('SELECT id FROM posts WHERE id = $1', [Number(req.params.id)]);
      if (!post.rows[0]) return res.status(404).json({ error: 'Článek nenalezen.' });
      const ins = await pool.query('INSERT INTO post_comments (post_id, user_id, text) VALUES ($1,$2,$3) RETURNING id', [post.rows[0].id, req.user.id, text]);
      const r = await pool.query(CSEL + ' WHERE c.id = $1', [ins.rows[0].id]);
      res.status(201).json(r.rows[0]);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Komentář se nepodařilo uložit.' }); }
  });
  app.delete('/api/posts/comments/:cid', whenReady, requireAuth, async (req, res) => {
    try {
      const r = atLeast(req, 'moderator')
        ? await pool.query('DELETE FROM post_comments WHERE id = $1 RETURNING id', [Number(req.params.cid)])
        : await pool.query('DELETE FROM post_comments WHERE id = $1 AND user_id = $2 RETURNING id', [Number(req.params.cid), req.user.id]);
      if (!r.rows[0]) return res.status(404).json({ error: 'Komentář nenalezen (nebo není tvůj).' });
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Komentář se nepodařilo smazat.' }); }
  });

  async function ownPost(req, res) {
    const r = await pool.query('SELECT id, user_id FROM posts WHERE id = $1', [Number(req.params.id)]);
    const p = r.rows[0];
    if (!p) { res.status(404).json({ error: 'Článek nenalezen.' }); return null; }
    if (!atLeast(req, 'moderator') && p.user_id !== req.user.id) { res.status(403).json({ error: 'Cizí článek může upravit jen moderátor nebo admin.' }); return null; }
    return p;
  }
  app.put('/api/posts/:id', whenReady, requireAuth, async (req, res) => {
    try {
      const p = await ownPost(req, res); if (!p) return;
      const title = clean(req.body && req.body.title, MAX_TITLE), text = clean(req.body && req.body.text, MAX_TEXT);
      if (title.length < 3 || !text) return res.status(400).json({ error: 'Nadpis i text musí být vyplněné.' });
      const kind = (await pool.query('SELECT kind FROM posts WHERE id = $1', [p.id])).rows[0].kind;
      const perr = await syncPhotos(pool, 'post_photos', 'post_id', p.id, req.body || {}, MAX_PHOTOS[kind]);
      if (perr) return res.status(400).json({ error: perr });
      await pool.query('UPDATE posts SET title = $2, body = $3, updated_at = now() WHERE id = $1', [p.id, title, text]);
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Článek se nepodařilo upravit.' }); }
  });
  app.delete('/api/posts/:id', whenReady, requireAuth, async (req, res) => {
    try {
      const p = await ownPost(req, res); if (!p) return;
      await pool.query('DELETE FROM posts WHERE id = $1', [p.id]);
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Článek se nepodařilo smazat.' }); }
  });
}

module.exports = { mount, _test: { routeNews, routePreview } };
