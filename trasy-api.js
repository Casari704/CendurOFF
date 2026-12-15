// ---------------------------------------------------------------
// CendurOFF – záložka Trasy v Komunitě (v5.142): lehký seznam tras + náhledy fotek
//   GET  /api/trasy?scope=online|personal|all&q=&type=&sort=&limit=&offset=  – seznam bez bodů trasy (id, název, statistiky, autor, hodnocení, id náhledu)
//   (filtr kraje: ?kraj=CZ80 nebo none = mimo ČR; trasa přes hranici je v obou krajích, kraje se počítají ze souřadnic a ukládají do routes.regions)
//   GET  /api/trasy/:id/me                          – smí přihlášený hodnotit (projel trasu)?
//   GET  /api/photos/:id/thumb                      – malý náhled fotky (~20 kB), prohlížeč ho drží v mezipaměti
//   PUT  /api/photos/:id/thumb                      – { data: 'data:image/jpeg;base64,…' } uloží náhled (autor fotky, majitel trasy, admin)
//   GET  /api/admin/photos/missing-thumbs           – admin: fotky bez náhledu (jednorázové doplnění starých fotek)
// Seznam nikdy neposílá celé fotky ani body trasy, takže zátěž dat zůstává nízká.
// ---------------------------------------------------------------
const { detectImageType } = require('./security');
const { KRAJE, regionsFor } = require('./kraje');

const SORTS = {
  new: 'r.created_at DESC',
  rating: 'rt.rating_avg DESC NULLS LAST, rt.rating_count DESC, r.created_at DESC',
  long: 'r.distance_km DESC, r.created_at DESC',
  climb: 'r.elev_gain_m DESC NULLS LAST, r.created_at DESC',
};
const TYPES = ['transport', 'cenduro', 'offroad'];
const MAX_THUMB_CHARS = 150000;   // data URL náhledu (≈110 kB) – běžný náhled má 15–40 kB

// tělo PUT: data URL jpeg/png/webp -> { buf, mime } nebo null
function parseThumb(data) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(data || ''));
  if (!m || String(data).length > MAX_THUMB_CHARS) return null;
  const buf = Buffer.from(m[2], 'base64');
  const type = detectImageType(buf);
  if (!type || type !== m[1]) return null;
  return { buf, mime: type, dataUrl: 'data:' + type + ';base64,' + m[2] };
}

// v5.150: tvar trasy pro kartu bez fotky – asi 50 bodů přepočtených do čtverce 0–200 (zachovaný poměr stran), uložené jako text "x,y x,y …" (~0,4 kB)
function shapeOf(points, n) {
  n = n || 50;
  if (!Array.isArray(points) || points.length < 2) return '';
  const pts = points.filter(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]));
  if (pts.length < 2) return '';
  const step = (pts.length - 1) / (n - 1), sm = [];
  for (let i = 0; i < n && i * step <= pts.length - 1; i++) sm.push(pts[Math.round(i * step)]);
  if (sm[sm.length - 1] !== pts[pts.length - 1]) sm.push(pts[pts.length - 1]);
  const k = Math.cos(sm[Math.floor(sm.length / 2)][0] * Math.PI / 180);
  const xy = sm.map(p => [Number(p[1]) * k, -Number(p[0])]);
  const xs = xy.map(a => a[0]), ys = xy.map(a => a[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), sc = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1;
  const w = (Math.max(...xs) - x0) / sc * 200, h = (Math.max(...ys) - y0) / sc * 200;
  return xy.map(a => Math.round((a[0] - x0) / sc * 200 + (200 - w) / 2) + ',' + Math.round((a[1] - y0) / sc * 200 + (200 - h) / 2)).join(' ');
}

function mount(app, { pool, requireAuth, optionalAuth, isAdmin, atLeast }) {
  let ready = null;
  function ensure() {
    if (!ready) {
      ready = (async () => {
        await pool.query('ALTER TABLE photos ADD COLUMN IF NOT EXISTS thumb TEXT');
        await pool.query('ALTER TABLE photos ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION');   // v5.151: kde byla fotka pořízena (nepovinné)
        await pool.query('ALTER TABLE photos ADD COLUMN IF NOT EXISTS lon DOUBLE PRECISION');
        await pool.query('ALTER TABLE routes ADD COLUMN IF NOT EXISTS regions TEXT[]');
        await pool.query('ALTER TABLE routes ADD COLUMN IF NOT EXISTS regions_at TIMESTAMPTZ');
        await pool.query('ALTER TABLE routes ADD COLUMN IF NOT EXISTS shape TEXT');
        setImmediate(() => fillRegions(1000).catch(e => console.error('Kraje tras:', e.message)));   // jednorázové dopočítání starých tras na pozadí
      })().catch(e => { ready = null; throw e; });
    }
    return ready;
  }
  // kraje tras se dopočítají ze souřadnic (nové a změněné trasy se poznají podle regions IS NULL / gpx_updated_at); po deseti, ať se nenačítá všechno najednou
  let filling = null;
  function fillRegions(max) {
    if (filling) return filling;
    filling = (async () => {
      let done = 0;
      while (done < max) {
        const rows = (await pool.query(
          `SELECT id FROM routes WHERE deleted_at IS NULL AND (regions IS NULL OR shape IS NULL OR (gpx_updated_at IS NOT NULL AND regions_at < gpx_updated_at)) ORDER BY id LIMIT 10`)).rows;
        if (!rows.length) break;
        for (const r of rows) {
          const pts = (await pool.query('SELECT points FROM routes WHERE id = $1', [r.id])).rows[0];
          const pp = pts && pts.points;
          await pool.query('UPDATE routes SET regions = $1, regions_at = now(), shape = $2 WHERE id = $3', [regionsFor(pp), shapeOf(pp), r.id]);
          done++;
        }
      }
    })().finally(() => { filling = null; });
    return filling;
  }
  const whenReady = (req, res, next) => ensure().then(() => next(), () => res.status(500).json({ error: 'Trasy nejsou připravené.' }));

  app.get('/api/trasy', whenReady, optionalAuth, async (req, res) => {
    try {
      const uid = req.user ? req.user.id : 0;
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 30);
      const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
      const sort = SORTS[req.query.sort] || SORTS.new;
      const type = TYPES.includes(req.query.type) ? req.query.type : null;
      const q = String(req.query.q || '').trim().slice(0, 60);
      // scope=online (výchozí) = veřejný atlas, personal = soukromé trasy přihlášeného, all = obojí (stejně jako výběr na úvodní obrazovce)
      const mode = uid && (req.query.scope === 'personal' || req.query.scope === 'all') ? req.query.scope : 'online';
      const args = mode === 'online' ? [] : [uid];   // $1 (uživatel) se do dotazu přidá jen tam, kde se používá – nepoužitý parametr PostgreSQL odmítne
      let where = mode === 'personal' ? `r.deleted_at IS NULL AND r.scope = 'personal' AND r.owner_id = $1`
        : mode === 'all' ? `r.deleted_at IS NULL AND (r.scope = 'online' OR (r.scope = 'personal' AND r.owner_id = $1))`
        : `r.deleted_at IS NULL AND r.scope = 'online'`;
      const kraj = req.query.kraj === 'none' ? 'none' : (KRAJE[req.query.kraj] ? req.query.kraj : null);
      if (kraj) await Promise.race([fillRegions(20), new Promise(r => setTimeout(r, 3000))]);   // nové trasy bez krajů se dopočítají hned, ať jsou ve filtru (nejvýš 3 s čekání)
      if (kraj === 'none') where += ' AND r.regions IS NOT NULL AND cardinality(r.regions) = 0';
      else if (kraj) { args.push(kraj); where += ` AND $${args.length} = ANY(r.regions)`; }
      if (type) { args.push(type); where += ` AND r.route_type = $${args.length}`; }
      if (q) { args.push('%' + q.replace(/[%_\\]/g, m => '\\' + m) + '%'); where += ` AND r.name ILIKE $${args.length}`; }
      const total = (await pool.query(`SELECT COUNT(*)::int n FROM routes r WHERE ${where}`, args)).rows[0].n;
      args.push(limit, offset);
      const rows = (await pool.query(
        `SELECT r.id, r.name, r.distance_km, r.elev_gain_m, r.route_type, r.scope, r.created_at, r.regions,
                u.id AS owner_id, u.display_name AS owner_display,
                rt.rating_avg, COALESCE(rt.rating_count, 0) AS rating_count,
                CASE WHEN r.scope = 'online' THEN (SELECT p.id FROM photos p WHERE p.route_id = r.id AND p.thumb IS NOT NULL ORDER BY p.is_main DESC, p.created_at ASC LIMIT 1) END AS thumb_id,
                CASE WHEN r.scope = 'online' AND EXISTS (SELECT 1 FROM photos p WHERE p.route_id = r.id AND p.thumb IS NOT NULL) THEN NULL ELSE r.shape END AS shape,
                (SELECT COUNT(*)::int FROM photos p WHERE p.route_id = r.id) AS photo_count
         FROM routes r JOIN users u ON u.id = r.owner_id
         LEFT JOIN (SELECT route_id, AVG(stars)::float AS rating_avg, COUNT(*)::int AS rating_count FROM ratings GROUP BY route_id) rt ON rt.route_id = r.id
         WHERE ${where}
         ORDER BY ${sort}
         LIMIT $${args.length - 1} OFFSET $${args.length}`, args)).rows;
      if (rows.some(r => r.shape == null && r.thumb_id == null)) fillRegions(20).catch(() => {});   // nové trasy dostanou tvar při dalším zobrazení
      res.json({ total, items: rows });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Trasy se nepodařilo načíst.' }); }
  });

  app.get('/api/trasy/:id/me', whenReady, requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(404).json({ error: 'Trasa nenalezena.' });
      let can = atLeast(req, 'moderator');
      if (!can) can = (await pool.query('SELECT 1 FROM route_rides WHERE route_id = $1 AND user_id = $2 LIMIT 1', [id, req.user.id])).rows.length > 0;
      res.json({ can_rate: can });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Nepodařilo se ověřit projetí.' }); }
  });

  app.get('/api/photos/:id/thumb', whenReady, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(404).end();
      // náhledy se veřejně servírují jen u tras z veřejného atlasu (fotky soukromých tras zůstávají soukromé)
      const r = (await pool.query("SELECT p.thumb FROM photos p JOIN routes r ON r.id = p.route_id WHERE p.id = $1 AND r.scope = 'online' AND r.deleted_at IS NULL", [id])).rows[0];
      const t = r && parseThumb(r.thumb);
      if (!t) return res.status(404).end();
      res.set('Content-Type', t.mime);
      res.set('Cache-Control', 'public, max-age=604800, immutable');
      res.send(t.buf);
    } catch (e) { console.error(e); res.status(500).end(); }
  });

  // v5.151: poloha fotky na trase (nepovinná); {lat, lon} nastaví, {lat:null} smaže. Smí autor fotky, majitel trasy a admin.
  app.put('/api/photos/:id/pos', whenReady, requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(404).json({ error: 'Fotka nenalezena.' });
      const b = req.body || {};
      const clear = b.lat == null && b.lon == null;
      const lat = Number(b.lat), lon = Number(b.lon);
      if (!clear && !(isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return res.status(400).json({ error: 'Neplatná poloha.' });
      const p = (await pool.query(
        'SELECT p.user_id, r.owner_id FROM photos p JOIN routes r ON r.id = p.route_id WHERE p.id = $1', [id])).rows[0];
      if (!p) return res.status(404).json({ error: 'Fotka nenalezena.' });
      if (!(isAdmin(req) || p.user_id === req.user.id || p.owner_id === req.user.id)) return res.status(403).json({ error: 'Nemáš oprávnění.' });
      await pool.query('UPDATE photos SET lat = $1, lon = $2 WHERE id = $3', clear ? [null, null, id] : [+lat.toFixed(6), +lon.toFixed(6), id]);
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Polohu se nepodařilo uložit.' }); }
  });

  app.put('/api/photos/:id/thumb', whenReady, requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(404).json({ error: 'Fotka nenalezena.' });
      const t = parseThumb(req.body && req.body.data);
      if (!t) return res.status(400).json({ error: 'Náhled není platný obrázek (max. ~100 kB).' });
      const p = (await pool.query(
        'SELECT p.user_id, r.owner_id FROM photos p JOIN routes r ON r.id = p.route_id WHERE p.id = $1', [id])).rows[0];
      if (!p) return res.status(404).json({ error: 'Fotka nenalezena.' });
      if (!(isAdmin(req) || p.user_id === req.user.id || p.owner_id === req.user.id)) return res.status(403).json({ error: 'Nemáš oprávnění.' });
      await pool.query('UPDATE photos SET thumb = $1 WHERE id = $2', [t.dataUrl, id]);
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Náhled se nepodařilo uložit.' }); }
  });

  app.get('/api/admin/photos/missing-thumbs', whenReady, requireAuth, async (req, res) => {
    try {
      if (!isAdmin(req)) return res.status(403).json({ error: 'Jen pro správce.' });
      const rows = (await pool.query('SELECT id, route_id FROM photos WHERE thumb IS NULL ORDER BY id LIMIT 500')).rows;
      const left = (await pool.query('SELECT COUNT(*)::int n FROM photos WHERE thumb IS NULL')).rows[0].n;
      res.json({ left, items: rows });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Nepodařilo se načíst fotky.' }); }
  });
}

module.exports = { mount, _test: { parseThumb, SORTS, shapeOf } };
