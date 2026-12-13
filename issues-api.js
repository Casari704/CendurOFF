// ---------------------------------------------------------------
// CendurOFF – hlášení problémů na trase (v5.68)
// Hlásit smí jen ten, kdo trasu projel (route_rides) nebo je autorem trasy / správce – GPS ani blízkost trasy není potřeba (jde to i z počítače).
// Potvrdit / odmítnout cizí hlášení smí i ten, kdo je u trasy (GPS ≤ 300 m).
// Místo problému musí ležet na trase (≤ 120 m). Hlášení vidí všichni jako značku v mapě, dokud není vyřešené / zamítnuté.
//   GET    /api/issues?bbox=jih,západ,sever,východ  → otevřená a ověřená hlášení v záběru mapy
//   GET    /api/issues/:id                          → jedno hlášení (odkaz z upozornění)
//   POST   /api/issues                              → { route_id, type, text, lat, lng, gps?:{lat,lng} }
//   POST   /api/issues/:id/vote                     → { vote:'confirm'|'reject', gps? }   (kdo tam je / projel)
//   POST   /api/issues/:id/status                   → { status:'verified'|'fixed'|'rejected' }  (autor trasy, moderátor, admin)
//   DELETE /api/issues/:id                          → autor hlášení nebo správce trasy
// Autor trasy a admin dostanou upozornění (zprávy → Upozornění), autor hlášení dostane upozornění o rozhodnutí.
// ---------------------------------------------------------------
const TYPES = { prekazka: 'Překážka', zavrena: 'Zavřená cesta', jine: 'Jiné' };
const STATUSES = ['verified', 'fixed', 'rejected'];
const STATUS_TXT = { verified: 'ověřeno', fixed: 'vyřešeno', rejected: 'zamítnuto' };
const MAX_WORDS = 25, MAX_CHARS = 200;
const NEAR_GPS_M = 300, ON_ROUTE_M = 120, DUP_M = 150, PER_DAY = 10;
const AUTO_REJECT = 3;   // tolik odmítnutí (a víc než potvrzení) skryje hlášení samo

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS route_issues (
  id SERIAL PRIMARY KEY,
  route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_route_issues_route ON route_issues (route_id, status);
CREATE INDEX IF NOT EXISTS idx_route_issues_pos ON route_issues (lat, lng);
CREATE TABLE IF NOT EXISTS route_issue_votes (
  issue_id INTEGER NOT NULL REFERENCES route_issues(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vote TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (issue_id, user_id)
);
UPDATE route_issues SET type = 'jine' WHERE type = 'zavada';`;

function cleanText(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
const words = s => (String(s).match(/\S+/g) || []).length;

// vzdálenost bodu od lomené čáry v metrech (rovinná aproximace stačí na stovky metrů)
function distToRouteM(points, lat, lng) {
  if (!Array.isArray(points) || !points.length) return Infinity;
  const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
  let best = Infinity;
  const px = (p) => (p[1] - lng) * kx, py = (p) => (p[0] - lat) * ky;
  for (let i = 0; i < points.length; i++) {
    const ax = px(points[i]), ay = py(points[i]);
    if (i === 0) { best = Math.min(best, Math.hypot(ax, ay)); continue; }
    const bx = px(points[i - 1]), by = py(points[i - 1]);
    const dx = ax - bx, dy = ay - by, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(bx * dx + by * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(bx + t * dx, by + t * dy));
  }
  return best;
}
const validPos = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

function mount(app, { pool, requireAuth, optionalAuth, isAdmin, atLeast }) {
  let ready = null;
  function ensure() {
    if (!ready) ready = pool.query(SCHEMA_SQL).catch(err => { ready = null; console.error('Hlášení problémů: tabulky se nepodařilo založit:', err); throw err; });
    return ready;
  }
  (app.locals.cendurSchemas = app.locals.cendurSchemas || []).push(() => ensure());
  const whenReady = (req, res, next) => ensure().then(() => next(), () => res.status(500).json({ error: 'Hlášení nejsou připravená.' }));
  const notify = (...a) => { try { if (app.locals.notify) return app.locals.notify(...a); } catch (e) { /* upozornění nesmí shodit akci */ } };

  const isManager = (req, route) => !!req.user && (route.owner_id === req.user.id || atLeast(req, 'moderator'));
  // smí uživatel k trase něco hlásit / potvrzovat? autor trasy, ten kdo ji projel, nebo je u ní (GPS)
  async function eligible(req, route, gps, rideOnly) {
    if (route.owner_id === req.user.id || atLeast(req, 'moderator')) return true;   // správci mohou hlásit odkudkoli (třeba z počítače bez GPS)
    const r = await pool.query('SELECT 1 FROM route_rides WHERE route_id = $1 AND user_id = $2 LIMIT 1', [route.id, req.user.id]);
    if (r.rows.length) return true;
    if (rideOnly) return false;
    return !!(gps && validPos(Number(gps.lat), Number(gps.lng)) && distToRouteM(route.points, Number(gps.lat), Number(gps.lng)) <= NEAR_GPS_M);
  }
  const loadRoute = async id => (await pool.query(`SELECT id, owner_id, name, points FROM routes WHERE id = $1 AND deleted_at IS NULL AND scope = 'online'`, [id])).rows[0];

  const SELECT = `SELECT i.id, i.route_id, i.type, i.text, i.lat, i.lng, i.status, i.created_at, i.user_id, rt.name AS route_name, rt.owner_id,
      u.display_name AS nick,
      (SELECT COUNT(*) FROM route_issue_votes v WHERE v.issue_id = i.id AND v.vote = 'confirm')::int AS confirms,
      (SELECT COUNT(*) FROM route_issue_votes v WHERE v.issue_id = i.id AND v.vote = 'reject')::int AS rejects,
      (SELECT vote FROM route_issue_votes v WHERE v.issue_id = i.id AND v.user_id = $1) AS my_vote
    FROM route_issues i JOIN routes rt ON rt.id = i.route_id LEFT JOIN users u ON u.id = i.user_id`;
  const shape = (req, x) => ({
    id: x.id, route_id: x.route_id, route_name: x.route_name, type: x.type, text: x.text, lat: x.lat, lng: x.lng, status: x.status,
    created_at: x.created_at, nick: x.nick, confirms: x.confirms, rejects: x.rejects, my_vote: x.my_vote || null,
    mine: !!(req.user && x.user_id === req.user.id), can_manage: isManager(req, x)
  });

  app.get('/api/issues', whenReady, optionalAuth, async (req, res) => {
    try {
      const b = String(req.query.bbox || '').split(',').map(Number);
      if (b.length !== 4 || b.some(n => !Number.isFinite(n))) return res.status(400).json({ error: 'Chybí oblast mapy.' });
      const [s, w, n, e] = b;
      if ((n - s) > 3 || (e - w) > 5) return res.json([]);   // příliš velký záběr
      const r = await pool.query(SELECT + ` WHERE i.status IN ('open','verified') AND rt.deleted_at IS NULL AND rt.scope = 'online'
        AND i.lat BETWEEN $2 AND $3 AND i.lng BETWEEN $4 AND $5 ORDER BY i.id DESC LIMIT 300`, [req.user ? req.user.id : 0, s, n, w, e]);
      res.set('Cache-Control', 'no-store');
      res.json(r.rows.map(x => shape(req, x)));
    } catch (e) { console.error(e); res.status(500).json({ error: 'Hlášení se nepodařilo načíst.' }); }
  });

  app.get('/api/issues/:id', whenReady, optionalAuth, async (req, res) => {
    try {
      const r = await pool.query(SELECT + ' WHERE i.id = $2', [req.user ? req.user.id : 0, Number(req.params.id)]);
      if (!r.rows[0]) return res.status(404).json({ error: 'Hlášení nenalezeno.' });
      res.json(shape(req, r.rows[0]));
    } catch (e) { console.error(e); res.status(500).json({ error: 'Hlášení se nepodařilo načíst.' }); }
  });

  app.post('/api/issues', whenReady, requireAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const type = String(b.type || ''), text = cleanText(b.text, MAX_CHARS + 1);
      if (!TYPES[type]) return res.status(400).json({ error: 'Vyber druh problému.' });
      if (text.length > MAX_CHARS || words(text) > MAX_WORDS) return res.status(400).json({ error: 'Popis může mít nejvýš ' + MAX_WORDS + ' slov.' });
      const lat = Number(b.lat), lng = Number(b.lng);
      if (!validPos(lat, lng)) return res.status(400).json({ error: 'Chybí místo problému.' });
      const route = await loadRoute(Number(b.route_id));
      if (!route) return res.status(404).json({ error: 'Trasa nenalezena.' });
      if (distToRouteM(route.points, lat, lng) > ON_ROUTE_M) return res.status(400).json({ error: 'Místo musí ležet na trase.' });
      if (!(await eligible(req, route, null, true))) return res.status(403).json({ error: 'Problém můžeš nahlásit jen na trase, kterou jsi projel(a). Tuhle trasu zatím nemáš projetou.' });
      const day = await pool.query(`SELECT COUNT(*)::int AS n FROM route_issues WHERE user_id = $1 AND created_at > now() - interval '24 hours'`, [req.user.id]);
      if (day.rows[0].n >= PER_DAY) return res.status(429).json({ error: 'Dnes jsi nahlásil(a) hodně problémů, zkus to zítra.' });
      const dup = await pool.query(`SELECT lat, lng FROM route_issues WHERE route_id = $1 AND user_id = $2 AND status IN ('open','verified')`, [route.id, req.user.id]);
      const kx = 111320 * Math.cos(lat * Math.PI / 180);
      if (dup.rows.some(d => Math.hypot((d.lng - lng) * kx, (d.lat - lat) * 110540) < DUP_M)) return res.status(409).json({ error: 'Na tomhle místě už máš problém nahlášený.' });
      const ins = await pool.query('INSERT INTO route_issues (route_id, user_id, type, text, lat, lng) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [route.id, req.user.id, type, text, lat, lng]);
      const id = ins.rows[0].id;
      // upozornění: autor trasy a všichni admini (kromě toho, kdo hlásí)
      const adm = await pool.query(`SELECT id FROM users WHERE role = 'admin' AND is_approved = true`);
      const to = new Set([route.owner_id].concat(adm.rows.map(x => x.id)));
      to.delete(req.user.id);
      const msg = (req.user.displayName || 'Někdo') + ' nahlásil(a) problém na trase „' + route.name + '“: ' + TYPES[type] + (text ? ' – ' + text : '') + '.';
      for (const uid of to) if (uid) await notify(uid, 'issue', msg, 'index.html?trasa=' + route.id + '&problem=' + id);
      res.status(201).json({ id });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Problém se nepodařilo nahlásit.' }); }
  });

  app.post('/api/issues/:id/vote', whenReady, requireAuth, async (req, res) => {
    try {
      const vote = String(req.body && req.body.vote || '');
      if (vote !== 'confirm' && vote !== 'reject') return res.status(400).json({ error: 'Neplatná volba.' });
      const q = await pool.query(`SELECT i.id, i.user_id, i.status, rt.id AS rid, rt.owner_id, rt.points FROM route_issues i JOIN routes rt ON rt.id = i.route_id WHERE i.id = $1 AND rt.deleted_at IS NULL`, [Number(req.params.id)]);
      const it = q.rows[0];
      if (!it || (it.status !== 'open' && it.status !== 'verified')) return res.status(404).json({ error: 'Hlášení už není aktivní.' });
      if (it.user_id === req.user.id) return res.status(400).json({ error: 'Vlastní hlášení potvrzovat nejde.' });
      if (!(await eligible(req, { id: it.rid, owner_id: it.owner_id, points: it.points }, req.body && req.body.gps))) {
        return res.status(403).json({ error: 'Potvrdit nebo odmítnout může jen ten, kdo trasu projel nebo je u ní.' });
      }
      await pool.query(`INSERT INTO route_issue_votes (issue_id, user_id, vote) VALUES ($1,$2,$3)
        ON CONFLICT (issue_id, user_id) DO UPDATE SET vote = EXCLUDED.vote, created_at = now()`, [it.id, req.user.id, vote]);
      const c = (await pool.query(`SELECT COUNT(*) FILTER (WHERE vote = 'confirm')::int AS c, COUNT(*) FILTER (WHERE vote = 'reject')::int AS r FROM route_issue_votes WHERE issue_id = $1`, [it.id])).rows[0];
      if (c.r >= AUTO_REJECT && c.r > c.c) await pool.query(`UPDATE route_issues SET status = 'rejected', resolved_at = now() WHERE id = $1 AND status IN ('open','verified')`, [it.id]);
      res.json({ ok: true, confirms: c.c, rejects: c.r });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Hlas se nepodařilo uložit.' }); }
  });

  app.post('/api/issues/:id/status', whenReady, requireAuth, async (req, res) => {
    try {
      const status = String(req.body && req.body.status || '');
      if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Neplatný stav.' });
      const q = await pool.query(`SELECT i.id, i.user_id, i.type, rt.id AS rid, rt.name, rt.owner_id FROM route_issues i JOIN routes rt ON rt.id = i.route_id WHERE i.id = $1`, [Number(req.params.id)]);
      const it = q.rows[0];
      if (!it) return res.status(404).json({ error: 'Hlášení nenalezeno.' });
      if (!isManager(req, it)) return res.status(403).json({ error: 'Stav smí měnit autor trasy, moderátor nebo admin.' });
      await pool.query('UPDATE route_issues SET status = $2, resolved_by = $3, resolved_at = now() WHERE id = $1', [it.id, status, req.user.id]);
      if (it.user_id && it.user_id !== req.user.id) {
        await notify(it.user_id, 'issue', 'Tvoje hlášení (' + TYPES[it.type] + ') na trase „' + it.name + '“ je ' + STATUS_TXT[status] + '.', 'index.html?trasa=' + it.rid);
      }
      res.json({ ok: true, status });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Stav se nepodařilo změnit.' }); }
  });

  // úprava vlastního hlášení (druh, popis) – jen autor hlášení
  app.patch('/api/issues/:id', whenReady, requireAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const type = String(b.type || ''), text = cleanText(b.text, MAX_CHARS + 1);
      if (!TYPES[type]) return res.status(400).json({ error: 'Vyber druh problému.' });
      if (text.length > MAX_CHARS || words(text) > MAX_WORDS) return res.status(400).json({ error: 'Popis může mít nejvýš ' + MAX_WORDS + ' slov.' });
      const q = await pool.query('SELECT id, user_id, status FROM route_issues WHERE id = $1', [Number(req.params.id)]);
      const it = q.rows[0];
      if (!it) return res.status(404).json({ error: 'Hlášení nenalezeno.' });
      if (it.user_id !== req.user.id) return res.status(403).json({ error: 'Upravit ho smí jen autor hlášení.' });
      await pool.query('UPDATE route_issues SET type = $2, text = $3 WHERE id = $1', [it.id, type, text]);
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Hlášení se nepodařilo upravit.' }); }
  });

  app.delete('/api/issues/:id', whenReady, requireAuth, async (req, res) => {
    try {
      const q = await pool.query(`SELECT i.id, i.user_id, rt.owner_id FROM route_issues i JOIN routes rt ON rt.id = i.route_id WHERE i.id = $1`, [Number(req.params.id)]);
      const it = q.rows[0];
      if (!it) return res.status(404).json({ error: 'Hlášení nenalezeno.' });
      if (it.user_id !== req.user.id && !isManager(req, it)) return res.status(403).json({ error: 'Smazat ho smí jen autor hlášení nebo správce trasy.' });
      await pool.query('DELETE FROM route_issues WHERE id = $1', [it.id]);
      res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Hlášení se nepodařilo smazat.' }); }
  });
}

module.exports = { mount, distToRouteM, cleanText, words, TYPES };
