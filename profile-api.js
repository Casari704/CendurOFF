// ---------------------------------------------------------------
// CendurOFF – profil jezdce, odznaky a hlášení chyb (v4.3, odznaky v4.4)
//
//  - profil jezdce: motorka (volný text) a najeté km – počítají se ze skutečné polohy GPS
//    při navigaci (Atlas NAVI, Roadbook NAVI) a při záznamu jízdy; odznaky podle km
//    počítá web (public/rider.js)
//  - hlášení chyb: web na všech stránkách zachytí chybu skriptu a pošle ji sem;
//    admin je vidí v admin.html („Chyby z telefonů“)
//
// Do server.js se připojuje jedním řádkem (v try/catch – chyba modulu nesmí shodit server):
//   require('./profile-api').mount(app, { pool, requireAuth, optionalAuth, isAdmin });
// ---------------------------------------------------------------

const PROFILE_SCHEMA_SQL = `
ALTER TABLE users ADD COLUMN IF NOT EXISTS bike TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS ride_m DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS ride_m_at TIMESTAMPTZ;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS user_id INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS badges_seen JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS badges_earned JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE TABLE IF NOT EXISTS client_errors (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  page TEXT,
  message TEXT NOT NULL,
  stack TEXT,
  ua TEXT,
  app_version TEXT,
  web_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_client_errors_created ON client_errors(created_at);
`;

const BIKE_MAX = 60;
const KM_MAX_PER_REQUEST_M = 20000;   // jedno odeslání nejvýš 20 km
const KM_MAX_SPEED_MS = 60;           // a nejvýš ~216 km/h od minulého odeslání
const ERR_PER_IP_PER_MIN = 20;
const ERR_KEEP_DAYS = 60;

// ---------------------------------------------------------------
// v4.4: odznaky – server spočítá čísla, web (public/rider.js) z nich určí odznaky a postup.
// „Projel“ = záznam v route_rides (aspoň 20 % trasy, nejvýš 1× za 24 h – stejně jako počet projetí);
// v4.5: u „projel X tras“ a Dakaristy se počítá i opakované projetí stejné trasy (po 24 h).
// „Někdo jiný“ = jiný schválený člen než majitel odznaku.
// v5.45: odznaky a hodnosti za obsah (vlastní trasy, záznamy, fotky, recenze) se počítají jen z veřejného atlasu (scope='online');
//        najeté km a projeté trasy se počítají ze všeho (jízda je skutečná i po soukromé trase).
// ---------------------------------------------------------------
async function riderStats(pool, uid){
  const t = await pool.query(`SELECT to_regclass('public.route_rides') IS NOT NULL AS rr, to_regclass('public.roadbooks') IS NOT NULL AS rb`);
  const hasRR = t.rows[0].rr, hasRB = t.rows[0].rb && t.rows[0].rr;
  const z = '0';
  const q = `
    WITH my AS (SELECT id FROM routes WHERE owner_id = $1 AND deleted_at IS NULL AND scope = 'online'),
    ok AS (SELECT id FROM users WHERE is_approved = true AND id <> $1)
    SELECT
      (SELECT ride_m FROM users WHERE id = $1) AS ride_m,
      (SELECT COUNT(*) FROM my) AS own_routes,
      (SELECT COUNT(*) FROM routes WHERE owner_id = $1 AND deleted_at IS NULL AND scope = 'online' AND source = 'record') AS rec_routes,
      (SELECT COUNT(DISTINCT p.route_id) FROM photos p JOIN routes r ON r.id = p.route_id AND r.deleted_at IS NULL AND r.scope = 'online'
         WHERE COALESCE(p.user_id, r.owner_id) = $1) AS photo_routes,
      ${hasRR ? `(SELECT COUNT(*) FROM route_rides rr JOIN routes r ON r.id = rr.route_id AND r.deleted_at IS NULL WHERE rr.user_id = $1)` : z} AS ridden,
      ${hasRR ? `(SELECT COUNT(DISTINCT rr.route_id) FROM route_rides rr JOIN my ON my.id = rr.route_id JOIN ok ON ok.id = rr.user_id)` : z} AS own_ridden_by_others,
      ${hasRR ? `(SELECT COUNT(*) FROM route_rides rr JOIN routes r ON r.id = rr.route_id AND r.deleted_at IS NULL WHERE rr.user_id = $1 AND rr.source = 'roadbook')` : z} AS rb_rides,
      ${hasRR ? `(SELECT COUNT(*) FROM route_rides rr WHERE rr.user_id = $1 AND EXTRACT(MONTH FROM rr.created_at AT TIME ZONE 'Europe/Prague') IN (11,12,1,2))` : z} AS winter_rides,
      ${hasRR ? `(SELECT COUNT(*) FROM reviews v JOIN routes r ON r.id = v.route_id AND r.deleted_at IS NULL AND r.scope = 'online'
                   WHERE v.user_id = $1 AND EXISTS (SELECT 1 FROM route_rides rr WHERE rr.user_id = $1 AND rr.route_id = v.route_id))` : z} AS reviews_ridden,
      ${hasRR ? `(SELECT COUNT(*) FROM (
                   SELECT DISTINCT ON (rr.route_id) rr.route_id, rr.user_id
                   FROM route_rides rr JOIN routes r ON r.id = rr.route_id AND r.deleted_at IS NULL
                   JOIN users u ON u.id = rr.user_id AND u.is_approved = true
                   WHERE rr.user_id <> r.owner_id
                   ORDER BY rr.route_id, rr.created_at, rr.id) f WHERE f.user_id = $1)` : z} AS pioneer,
      ${hasRB ? `(SELECT COUNT(DISTINCT b.route_id) FROM roadbooks b JOIN routes r ON r.id = b.route_id AND r.deleted_at IS NULL
                   WHERE b.status = 'ready' AND (r.owner_id = $1 OR b.updated_by = $1)
                   AND EXISTS (SELECT 1 FROM route_rides rr JOIN ok ON ok.id = rr.user_id WHERE rr.route_id = b.route_id AND rr.source = 'roadbook'))` : z} AS rb_author`;
  const r = (await pool.query(q, [uid])).rows[0] || {};
  const n = k => Number(r[k]) || 0;
  return {
    km: Math.round((Number(r.ride_m) || 0) / 100) / 10,
    ownRoutes: n('own_routes'), recRoutes: n('rec_routes'), photoRoutes: n('photo_routes'),
    ridden: n('ridden'), ownRiddenByOthers: n('own_ridden_by_others'), rbRides: n('rb_rides'),
    winterRides: n('winter_rides'), reviewsRidden: n('reviews_ridden'), pioneer: n('pioneer'), rbAuthor: n('rb_author')
  };
}

// v4.5.1: získané odznaky se ukládají natrvalo k profilu (id → datum získání) – pozdější změny
// (smazaná trasa, jiný vlastník, smazaná fotka…) je už nevezmou. Podmínky musí odpovídat public/rider.js.
const RANK_KM = [10, 100, 500, 1500, 5000];
const BADGE_RULES = {
  stopar:    s => s.recRoutes >= 2,
  fotograf:  s => s.photoRoutes >= 2,
  ledoborec: s => s.winterRides >= 1,
  dakarista: s => s.rbRides >= 2,
  recenzent: s => s.reviewsRidden >= 5,
  prukopnik: s => s.pioneer >= 1,
  pruvodce:  s => s.ownRoutes >= 5 && s.ridden >= 5 && s.ownRiddenByOthers >= 1,
  kartograf: s => s.ownRoutes >= 10 && s.ownRiddenByOthers >= 8,
  rbautor:   s => s.rbAuthor >= 1
};
let awardHook = null;   // nastaví mount(): připíše body za novou hodnost / odznak
async function riderBadges(pool, uid){
  const stats = await riderStats(pool, uid);
  const now = [];
  RANK_KM.forEach(k => { if (stats.km >= k) now.push('rank:' + k); });
  Object.keys(BADGE_RULES).forEach(id => { if (BADGE_RULES[id](stats)) now.push(id); });
  const cur = await pool.query('SELECT badges_earned FROM users WHERE id = $1', [uid]);
  let earned = (cur.rows[0] && cur.rows[0].badges_earned) || {};
  if (typeof earned === 'string') { try { earned = JSON.parse(earned); } catch (e) { earned = {}; } }
  const add = {};
  now.forEach(id => { if (!earned[id]) add[id] = new Date().toISOString(); });
  if (Object.keys(add).length) {
    await pool.query('UPDATE users SET badges_earned = badges_earned || $2::jsonb WHERE id = $1', [uid, JSON.stringify(add)]);
    Object.assign(earned, add);
    if (awardHook) for (const id of Object.keys(add)) { try { await awardHook(uid, id.startsWith('rank:') ? 'rank' : 'badge', id); } catch (e) { console.error(e); } }
  }
  return { stats, earned };
}

function cut(v, n){ return v == null ? null : String(v).slice(0, n); }

function mount(app, { pool, requireAuth, optionalAuth, isAdmin }) {
  awardHook = async (uid, kind, id) => { if (app.locals.points) await app.locals.points.award(uid, kind, null, kind === 'rank' ? 'Nová hodnost' : 'Nový odznak', kind + ':' + id); };
  let ready = null;
  function ensure() {
    if (!ready) {
      ready = pool.query(PROFILE_SCHEMA_SQL).catch(err => { ready = null; console.error('Profil: tabulky se nepodařilo připravit:', err); throw err; });
    }
    return ready;
  }
  (app.locals.cendurSchemas = app.locals.cendurSchemas || []).push(() => ensure());   // v4.16: kvůli obnově zálohy

  const whenReady = (req, res, next) => ensure().then(() => next(), () => res.status(500).json({ error: 'Databáze není připravená.' }));
  const adminOnly = (req, res, next) => isAdmin(req) ? next() : res.status(403).json({ error: 'Jen pro admina.' });

  // ---------------- profil jezdce ----------------
  app.get('/api/profile', whenReady, requireAuth, async (req, res) => {
    try {
      const r = await pool.query('SELECT id, username, display_name, bike, ride_m, badges_seen FROM users WHERE id = $1', [req.user.id]);
      const u = r.rows[0];
      if (!u) return res.status(404).json({ error: 'Účet nenalezen.' });
      const { stats, earned } = await riderBadges(pool, u.id);
      res.json({ id: u.id, username: u.username, displayName: u.display_name, bike: u.bike || '', km: stats.km, stats, earned, seen: Array.isArray(u.badges_seen) ? u.badges_seen : [] });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Profil se nepodařilo načíst.' }); }
  });

  app.put('/api/profile', whenReady, requireAuth, async (req, res) => {
    try {
      const bike = String((req.body && req.body.bike) || '').replace(/\s+/g, ' ').trim().slice(0, BIKE_MAX);
      await pool.query('UPDATE users SET bike = $2 WHERE id = $1', [req.user.id, bike || null]);
      res.json({ ok: true, bike });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Profil se nepodařilo uložit.' }); }
  });

  // v4.4: odznaky, o kterých už uživatel dostal okno „Nový odznak“ (aby vyskočilo jen jednou za účet)
  app.post('/api/profile/seen', whenReady, requireAuth, async (req, res) => {
    try {
      const ids = (Array.isArray(req.body && req.body.ids) ? req.body.ids : [])
        .map(x => String(x).slice(0, 40)).filter(x => /^[a-z]+(:\d+)?$/.test(x)).slice(0, 50);
      const r = await pool.query(
        `UPDATE users SET badges_seen = (SELECT COALESCE(jsonb_agg(DISTINCT v), '[]'::jsonb) FROM jsonb_array_elements_text(badges_seen || $2::jsonb) v)
         WHERE id = $1 RETURNING badges_seen`, [req.user.id, JSON.stringify(ids)]);
      res.json({ seen: r.rows[0] ? r.rows[0].badges_seen : [] });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Nepodařilo se uložit.' }); }
  });

  // najeté metry (web je posílá po dávkách); strop podle času od minulého odeslání
  app.post('/api/profile/km', whenReady, requireAuth, async (req, res) => {
    try {
      const m = Number(req.body && req.body.meters);
      if (!Number.isFinite(m) || m <= 0) return res.status(400).json({ error: 'Neplatná vzdálenost.' });
      const r = await pool.query(
        `UPDATE users SET
           ride_m = ride_m + LEAST($2::double precision, $3::double precision,
             GREATEST(30, EXTRACT(EPOCH FROM (now() - COALESCE(ride_m_at, now() - interval '5 minutes')))) * $4::double precision),
           ride_m_at = now()
         WHERE id = $1
         RETURNING ride_m`,
        [req.user.id, m, KM_MAX_PER_REQUEST_M, KM_MAX_SPEED_MS]
      );
      if (!r.rows[0]) return res.status(404).json({ error: 'Účet nenalezen.' });
      res.json({ km: Math.round(r.rows[0].ride_m / 100) / 10 });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Kilometry se nepodařilo uložit.' }); }
  });

  // veřejný profil jezdce (autor trasy v detailu) – jen jméno, motorka a km
  app.get('/api/riders/:id', whenReady, async (req, res) => {
    try {
      const r = await pool.query('SELECT id, display_name, bike, ride_m FROM users WHERE id = $1 AND is_approved = true', [Number(req.params.id)]);
      const u = r.rows[0];
      if (!u) return res.status(404).json({ error: 'Jezdec nenalezen.' });
      const { stats, earned } = await riderBadges(pool, u.id);
      res.json({ id: u.id, displayName: u.display_name, bike: u.bike || '', km: stats.km, stats, earned });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Profil se nepodařilo načíst.' }); }
  });

  // ---------------- v4.62: Komunita – žebříčky (veřejné; žádné e-maily, jen přezdívky) ----------------
  // výsledek se na 10 minut uloží do paměti, aby veřejné načítání nezatěžovalo databázi
  const commCache = {};
  const cached = async (key, fn) => {
    const c = commCache[key];
    if (c && Date.now() - c.t < 600000) return c.v;
    const v = await fn(); commCache[key] = { t: Date.now(), v }; return v;
  };
  app.get('/api/community/users', whenReady, async (req, res) => {
    try {
      res.json(await cached('users', async () => {
      const u = await pool.query('SELECT id, display_name, role FROM users WHERE is_approved = true');
      const out = [];
      for (const row of u.rows) {
        try {
          const b = await riderBadges(pool, row.id);
          out.push({ id: row.id, nick: row.display_name, role: row.role || 'user', stats: b.stats, earned: b.earned });
        } catch (e) { console.error(e); }
      }
      return out;
      }));
    } catch (e) { console.error(e); res.status(500).json({ error: 'Žebříček uživatelů se nepodařilo načíst.' }); }
  });
  app.get('/api/community/routes', whenReady, async (req, res) => {
    try {
      res.json(await cached('routes', async () => { const r = await pool.query(
        `SELECT r.id, r.name, r.distance_km, r.route_type, u.display_name AS author,
                (SELECT COUNT(*)::int FROM route_rides rr WHERE rr.route_id = r.id) AS rides,
                (SELECT COUNT(DISTINCT rr.user_id)::int FROM route_rides rr WHERE rr.route_id = r.id) AS riders,
                (SELECT ROUND(AVG(stars)::numeric, 1)::float FROM ratings x WHERE x.route_id = r.id) AS stars,
                (SELECT COUNT(*)::int FROM ratings x WHERE x.route_id = r.id) AS votes
         FROM routes r JOIN users u ON u.id = r.owner_id
         WHERE r.deleted_at IS NULL AND r.scope = 'online'
         ORDER BY rides DESC, stars DESC NULLS LAST, r.created_at DESC
         LIMIT 10`); return r.rows; }));
    } catch (e) { console.error(e); res.status(500).json({ error: 'Žebříček tras se nepodařilo načíst.' }); }
  });

  // ---------------- v4.99: Recenze v Komunitě ----------------
  // Položka = dvojice (trasa, uživatel), která má textovou recenzi a/nebo hvězdičky. „rode“ = uživatel trasu projel.
  app.get('/api/community/reviews', whenReady, async (req, res) => {
    try {
      const t = await pool.query(`SELECT to_regclass('public.route_rides') IS NOT NULL AS rr`);
      const rode = t.rows[0].rr ? 'EXISTS (SELECT 1 FROM route_rides rr WHERE rr.route_id = p.route_id AND rr.user_id = p.user_id)' : 'false';
      const where = ['r.deleted_at IS NULL', "r.scope = 'online'", 'u.is_approved = true'], args = [];
      const route = Number(req.query.route), stars = Number(req.query.stars);
      if (Number.isInteger(route) && route > 0) { args.push(route); where.push('p.route_id = $' + args.length); }
      if (Number.isInteger(stars) && stars >= 1 && stars <= 5) { args.push(stars); where.push('rt.stars = $' + args.length); }
      if (req.query.text === '1') where.push('rv.text IS NOT NULL');
      const sort = req.query.sort === 'best' ? 'rt.stars DESC NULLS LAST, ts DESC'
                 : req.query.sort === 'worst' ? 'rt.stars ASC NULLS LAST, ts DESC' : 'ts DESC';
      const off = Math.max(0, Math.min(5000, Number(req.query.offset) || 0));
      const LIM = 15;
      args.push(LIM + 1, off);
      const q = `
        WITH p AS (SELECT route_id, user_id FROM reviews UNION SELECT route_id, user_id FROM ratings)
        SELECT p.route_id, p.user_id, r.name AS route_name, r.route_type, u.display_name AS nick, u.role,
               COALESCE(u.ride_m, 0) AS ride_m,
               rt.stars, rv.text, GREATEST(rv.updated_at, rt.updated_at) AS ts, ${rode} AS rode
        FROM p
        JOIN routes r ON r.id = p.route_id
        JOIN users u ON u.id = p.user_id
        LEFT JOIN reviews rv ON rv.route_id = p.route_id AND rv.user_id = p.user_id
        LEFT JOIN ratings rt ON rt.route_id = p.route_id AND rt.user_id = p.user_id
        WHERE ${where.join(' AND ')}
        ORDER BY ${sort}
        LIMIT $${args.length - 1} OFFSET $${args.length}`;
      const r = await pool.query(q, args);
      const items = r.rows.slice(0, LIM).map(x => { x.km = Math.round((Number(x.ride_m) || 0) / 100) / 10; delete x.ride_m; return x; });
      res.json({ items, more: r.rows.length > LIM });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Recenze se nepodařilo načíst.' }); }
  });
  // lehký seznam tras (bez bodů) pro filtr, psaní recenze a „trasy čekající na recenzi“
  app.get('/api/community/route-list', whenReady, async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT r.id, r.name, r.owner_id, r.route_type, r.distance_km,
                (SELECT COUNT(*)::int FROM ratings x WHERE x.route_id = r.id) AS votes,
                (SELECT COUNT(*)::int FROM reviews x WHERE x.route_id = r.id) AS texts
         FROM routes r WHERE r.deleted_at IS NULL AND r.scope = 'online' ORDER BY r.name`);
      r.rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'cs', { sensitivity: 'base', numeric: true }));
      res.json(r.rows);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Seznam tras se nepodařilo načíst.' }); }
  });

  // ---------------- hlášení chyb z webu ----------------
  const hits = new Map();   // ip -> [časy] (omezení počtu hlášení)
  app.post('/api/errors', whenReady, optionalAuth, async (req, res) => {
    try {
      const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
      const now = Date.now();
      const list = (hits.get(ip) || []).filter(t => now - t < 60000);
      if (list.length >= ERR_PER_IP_PER_MIN) return res.status(429).json({ error: 'Moc hlášení.' });
      list.push(now); hits.set(ip, list);
      if (hits.size > 5000) hits.clear();
      const b = req.body || {};
      const message = cut(b.message, 500);
      if (!message) return res.status(400).json({ error: 'Chybí text chyby.' });
      await pool.query(
        `INSERT INTO client_errors (user_id, page, message, stack, ua, app_version, web_version)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [req.user ? req.user.id : null, cut(b.page, 200), message, cut(b.stack, 4000), cut(b.ua || req.headers['user-agent'], 300), cut(b.appVersion, 20), cut(b.webVersion, 20)]
      );
      // úklid starých hlášení (občas)
      if (Math.random() < 0.05) pool.query(`DELETE FROM client_errors WHERE created_at < now() - interval '${ERR_KEEP_DAYS} days'`).catch(() => {});
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Hlášení se nepodařilo uložit.' }); }
  });

  // přehled pro admina: chyby seskupené podle textu (za 30 dní)
  app.get('/api/admin/errors', whenReady, requireAuth, adminOnly, async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT e.message,
                COUNT(*)::int AS count,
                COUNT(DISTINCT COALESCE(e.user_id::text, e.ua))::int AS devices,
                MAX(e.created_at) AS last_at,
                MIN(e.created_at) AS first_at,
                (ARRAY_AGG(DISTINCT e.page))[1:5] AS pages,
                (ARRAY_AGG(e.stack ORDER BY e.created_at DESC))[1] AS stack,
                (ARRAY_AGG(e.ua ORDER BY e.created_at DESC))[1] AS ua,
                (ARRAY_AGG(e.web_version ORDER BY e.created_at DESC))[1] AS web_version,
                (ARRAY_AGG(e.app_version ORDER BY e.created_at DESC))[1] AS app_version,
                (ARRAY_AGG(DISTINCT u.display_name) FILTER (WHERE u.display_name IS NOT NULL))[1:5] AS users
         FROM client_errors e LEFT JOIN users u ON u.id = e.user_id
         WHERE e.created_at > now() - interval '30 days'
         GROUP BY e.message
         ORDER BY MAX(e.created_at) DESC
         LIMIT 200`
      );
      res.json(r.rows);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Chyby se nepodařilo načíst.' }); }
  });

  app.delete('/api/admin/errors', whenReady, requireAuth, adminOnly, async (req, res) => {
    try {
      const msg = req.query && req.query.message;
      if (msg) await pool.query('DELETE FROM client_errors WHERE message = $1', [String(msg)]);
      else await pool.query('DELETE FROM client_errors');
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Smazání se nepovedlo.' }); }
  });
}

module.exports = { mount, PROFILE_SCHEMA_SQL, riderStats, riderBadges };
