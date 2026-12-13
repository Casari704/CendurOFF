// ---------------------------------------------------------------
// CendurOFF – Lidé: oblasti působnosti členů na mapě (v5.109)
//   GET /api/people/me  → moje nastavení { visible, bio, areas:[{label,lat,lng,radius_km}] }
//   PUT /api/people/me  → { visible, bio, areas:[…až 3] }
//   GET /api/people     → členové, kteří se na mapě chtějí ukázat: [{ id, nick, role, bike, bio, areas:[{label,lat,lng,r}] }]
// Zobrazení je dobrovolné (výchozí vypnuto). Střed oblasti se ukládá zaokrouhlený na ~5 km (0,05°),
// aby z něj nešla zjistit adresa; viditelné je jen přihlášeným schváleným členům.
// ---------------------------------------------------------------
const MAX_AREAS = 3, MIN_R = 5, MAX_R = 50, GRID = 0.05, MAX_BIO = 140;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS user_people (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  visible BOOLEAN NOT NULL DEFAULT false,
  bio TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS user_areas (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idx SMALLINT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  radius_km INTEGER NOT NULL,
  PRIMARY KEY (user_id, idx)
);`;

const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const snap = v => Math.round(v / GRID) * GRID;

// ověří a zaokrouhlí jednu oblast; vrací null, když není platná
function cleanArea(a) {
  if (!a) return null;
  const lat = Number(a.lat), lng = Number(a.lng), r = Math.round(Number(a.radius_km));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(r) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { label: clean(a.label, 60), lat: Number(snap(lat).toFixed(2)), lng: Number(snap(lng).toFixed(2)), radius_km: Math.min(MAX_R, Math.max(MIN_R, r)) };
}

// největší poloměr podle počtu oblastí: 1 → 40 km, 2 → 30 km, 3 → 20 km
const maxRFor = n => (n <= 1 ? 40 : n === 2 ? 30 : 20);
const capRadius = list => { const m = maxRFor(list.length); list.forEach(a => { if (a.radius_km > m) a.radius_km = m; }); return list; };

function mount(app, { pool, requireAuth }) {
  let ready = null;
  const ensure = () => ready || (ready = pool.query(SCHEMA_SQL).catch(e => { ready = null; console.error('Lidé: tabulky se nepodařilo založit:', e); throw e; }));
  (app.locals.cendurSchemas = app.locals.cendurSchemas || []).push(() => ensure());
  const whenReady = (req, res, next) => ensure().then(() => next(), () => res.status(500).json({ error: 'Lidé nejsou připravení.' }));

  async function mine(userId) {
    const p = (await pool.query('SELECT visible, bio FROM user_people WHERE user_id = $1', [userId])).rows[0];
    const a = (await pool.query('SELECT label, lat, lng, radius_km FROM user_areas WHERE user_id = $1 ORDER BY idx', [userId])).rows;
    return { visible: !!(p && p.visible), bio: p ? p.bio : '', areas: capRadius(a) };
  }

  app.get('/api/people/me', whenReady, requireAuth, async (req, res) => {
    try { res.set('Cache-Control', 'no-store'); res.json(await mine(req.user.id)); }
    catch (e) { console.error(e); res.status(500).json({ error: 'Nastavení se nepodařilo načíst.' }); }
  });

  app.put('/api/people/me', whenReady, requireAuth, async (req, res) => {
    const client = await pool.connect();
    try {
      const b = req.body || {};
      const areas = (Array.isArray(b.areas) ? b.areas : []).slice(0, MAX_AREAS).map(cleanArea).filter(Boolean);
      capRadius(areas);
      const visible = b.visible === true;
      if (visible && !areas.length) return res.status(400).json({ error: 'Pro zobrazení na mapě nastav aspoň jednu oblast.' });
      await client.query('BEGIN');
      await client.query(`INSERT INTO user_people (user_id, visible, bio, updated_at) VALUES ($1,$2,$3, now())
        ON CONFLICT (user_id) DO UPDATE SET visible = EXCLUDED.visible, bio = EXCLUDED.bio, updated_at = now()`, [req.user.id, visible, clean(b.bio, MAX_BIO)]);
      await client.query('DELETE FROM user_areas WHERE user_id = $1', [req.user.id]);
      for (let i = 0; i < areas.length; i++) {
        const a = areas[i];
        await client.query('INSERT INTO user_areas (user_id, idx, label, lat, lng, radius_km) VALUES ($1,$2,$3,$4,$5,$6)', [req.user.id, i, a.label, a.lat, a.lng, a.radius_km]);
      }
      await client.query('COMMIT');
      res.json(await mine(req.user.id));
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch (e2) { /* nic */ }
      console.error(e); res.status(500).json({ error: 'Nastavení se nepodařilo uložit.' });
    } finally { client.release(); }
  });

  app.get('/api/people', whenReady, requireAuth, async (req, res) => {
    try {
      const r = await pool.query(`SELECT u.id, u.display_name AS nick, u.role, u.bike, p.bio, a.idx, a.label, a.lat, a.lng, a.radius_km
        FROM user_people p JOIN users u ON u.id = p.user_id AND u.is_approved = true
        JOIN user_areas a ON a.user_id = p.user_id
        WHERE p.visible = true ORDER BY u.id, a.idx LIMIT 1500`);
      const map = new Map();
      for (const x of r.rows) {
        if (!map.has(x.id)) map.set(x.id, { id: x.id, nick: x.nick, role: x.role, bike: x.bike || '', bio: x.bio, areas: [] });
        map.get(x.id).areas.push({ label: x.label, lat: x.lat, lng: x.lng, r: x.radius_km });
      }
      res.set('Cache-Control', 'private, max-age=120');
      res.json([...map.values()].map(p => { const m = maxRFor(p.areas.length); p.areas.forEach(a => { if (a.r > m) a.r = m; }); return p; }));
    } catch (e) { console.error(e); res.status(500).json({ error: 'Lidé se nepodařilo načíst.' }); }
  });
}

module.exports = { mount, cleanArea, maxRFor, capRadius, snap, MAX_AREAS, MIN_R, MAX_R };
