// ---------------------------------------------------------------
// CendurOFF Body (v5.12) – kredity za přínos a stahování tras, osobní/online atlas
//
//  - points_config: všechny hodnoty (ceny, odměny, limity) upravuje admin
//  - points_ledger: každá změna zůstatku je řádek (nic se nepřepisuje potichu)
//  - users.extra_slots: dokoupené sloty osobního atlasu (routes.scope = 'personal')
//  - route_downloads: stažená trasa zůstane zdarma napořád
//  - admin a moderátor se počítají stejně jako ostatní členové (od v5.33)
//
// Připojení: require('./points-api').mount(app, { pool, requireAuth, optionalAuth, isAdmin, atLeast });
// ---------------------------------------------------------------

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS points_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS points_ledger (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  source TEXT NOT NULL,
  note TEXT,
  ref TEXT,
  by_user INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_points_ledger_user ON points_ledger(user_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_points_ledger_ref ON points_ledger(user_id, source, ref) WHERE ref IS NOT NULL;
CREATE TABLE IF NOT EXISTS route_downloads (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, route_id)
);
`;

// výchozí hodnoty; admin je mění v administraci (záložka Body)
const DEFAULTS = {
  start_credit: 30,        // jednorázově každému schválenému členu
  download_price: 10,      // cena stažení cizí trasy
  slots_free: 3,           // trasy v osobním atlasu zdarma
  slot_price: 30,          // cena dalšího slotu osobního atlasu
  reward_route: 30,        // nová trasa do online atlasu
  reward_route_min_km: 3,  // nejkratší trasa, za kterou se platí
  reward_photo: 2,         // fotka k trase
  reward_review: 1,        // recenze s textem
  reward_place: 3,         // nové místo
  reward_event: 5,         // nová akce
  reward_rank: 100,        // nová hodnost (jednorázově)
  reward_badge: 150,       // nový odznak (jednorázově)
  daily_cap: 100,          // nejvíc automatických bodů za den
};
const KEYS = Object.keys(DEFAULTS);

function haversineM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Je nová trasa „odvozená“ (složená / vystřižená z existujících)? Vzorek ≤ 40 bodů, ≥ 70 % do 50 m od cizí trasy.
function similarToExisting(points, others) {
  if (!Array.isArray(points) || points.length < 2) return false;
  const step = Math.max(1, Math.floor(points.length / 40));
  const sample = [];
  for (let i = 0; i < points.length; i += step) sample.push(points[i]);
  let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
  sample.forEach(p => { minLat = Math.min(minLat, p[0]); maxLat = Math.max(maxLat, p[0]); minLon = Math.min(minLon, p[1]); maxLon = Math.max(maxLon, p[1]); });
  const pad = 0.002;
  const near = others.filter(pts => pts.some(p => p[0] >= minLat - pad && p[0] <= maxLat + pad && p[1] >= minLon - pad && p[1] <= maxLon + pad));
  if (!near.length) return false;
  let hit = 0;
  for (const s of sample) {
    let ok = false;
    for (const pts of near) {
      const st = Math.max(1, Math.floor(pts.length / 2000));
      for (let i = 0; i < pts.length; i += st) {
        if (Math.abs(pts[i][0] - s[0]) < 0.0007 && Math.abs(pts[i][1] - s[1]) < 0.0012 && haversineM(s, pts[i]) <= 50) { ok = true; break; }
      }
      if (ok) break;
    }
    if (ok) hit++;
  }
  return hit / sample.length >= 0.7;
}

function mount(app, { pool, requireAuth, optionalAuth, isAdmin, atLeast }) {
  let ready = null;
  function ensure() {
    if (!ready) {
      ready = pool.query(SCHEMA_SQL).catch(err => { ready = null; console.error('Body: tabulky se nepodařilo založit:', err); throw err; });
    }
    return ready;
  }
  (app.locals.cendurSchemas = app.locals.cendurSchemas || []).push(() => ensure());
  const whenReady = (req, res, next) => ensure().then(() => next(), () => res.status(500).json({ error: 'Body nejsou připravené.' }));
  const adminOnly = (req, res, next) => isAdmin(req) ? next() : res.status(403).json({ error: 'Jen pro admina.' });

  async function config() {
    const c = Object.assign({}, DEFAULTS);
    const r = await pool.query('SELECT key, value FROM points_config');
    r.rows.forEach(x => { if (x.key in DEFAULTS && Number.isFinite(Number(x.value))) c[x.key] = Number(x.value); });
    return c;
  }
  // v5.33: admin a moderátor se počítají stejně jako ostatní (sbírají i utrácejí body); body si admin upraví v administraci
  const staff = () => false;
  async function userRow(id) {
    const r = await pool.query('SELECT id, role, is_approved, created_at, extra_slots FROM users WHERE id = $1', [id]);
    return r.rows[0];
  }
  async function balance(id) {
    return (await pool.query('SELECT COALESCE(SUM(amount),0)::int AS b FROM points_ledger WHERE user_id = $1', [id])).rows[0].b;
  }
  async function add(userId, amount, source, note, ref, by) {
    try {
      await pool.query('INSERT INTO points_ledger (user_id, amount, source, note, ref, by_user) VALUES ($1,$2,$3,$4,$5,$6)',
        [userId, Math.round(amount), source, note || null, ref == null ? null : String(ref), by || null]);
      return true;
    } catch (e) {
      if (e && e.code === '23505') return false;   // stejná odměna už byla vyplacená
      throw e;
    }
  }

  // Zpětné body za dosavadní aktivity – jednou na člena, při prvním zjištění (viz ensureStart).
  async function backfill(userId, cfg) {
    const q = async (sql) => { try { return (await pool.query(sql, [userId])).rows[0].n; } catch (e) { return 0; } };
    const routes = await q(`SELECT COUNT(*)::int n FROM routes WHERE owner_id=$1 AND deleted_at IS NULL AND COALESCE(source,'gpx')<>'record' AND distance_km >= ${Number(cfg.reward_route_min_km) || 0}`);
    const photos = await q(`SELECT COUNT(*)::int n FROM photos p JOIN routes r ON r.id=p.route_id AND r.deleted_at IS NULL WHERE p.user_id=$1 AND r.owner_id<>$1`);
    const ownPh = await q(`SELECT COUNT(*)::int n FROM photos p JOIN routes r ON r.id=p.route_id AND r.deleted_at IS NULL WHERE r.owner_id=$1 AND (p.user_id=$1 OR p.user_id IS NULL)`);
    const reviews = await q(`SELECT COUNT(*)::int n FROM reviews WHERE user_id=$1 AND length(trim(text)) > 0`);
    const places = await q(`SELECT COUNT(*)::int n FROM places WHERE user_id=$1`);
    const events = await q(`SELECT COUNT(*)::int n FROM events WHERE user_id=$1`);
    const parts = [
      [routes * cfg.reward_route, routes + '× trasa'],
      [(photos + ownPh) * cfg.reward_photo, (photos + ownPh) + '× fotka'],
      [reviews * cfg.reward_review, reviews + '× recenze'],
      [places * cfg.reward_place, places + '× místo'],
      [events * cfg.reward_event, events + '× akce'],
    ].filter(p => p[0] > 0);
    const total = parts.reduce((s, p) => s + p[0], 0);
    if (total > 0) await add(userId, total, 'backfill', 'Zpětně za dosavadní aktivity: ' + parts.map(p => p[1]).join(', '), 'once');
    return total;
  }

  // Startovní kredit (každý schválený člen jednou) + zpětné body pro členy z doby před zavedením bodů.
  async function ensureStart(userId) {
    const u = await userRow(userId);
    if (!u || !u.is_approved || staff(u.role)) return;
    const has = await pool.query(`SELECT 1 FROM points_ledger WHERE user_id=$1 AND source='start'`, [userId]);
    if (has.rows.length) return;
    const cfg = await config();
    const added = await add(userId, cfg.start_credit, 'start', 'Startovní kredit', 'once');
    if (!added) return;
    let cut = (await pool.query(`SELECT value FROM points_config WHERE key='launch_at'`)).rows[0];
    if (!cut) {
      await pool.query(`INSERT INTO points_config (key, value) VALUES ('launch_at', $1) ON CONFLICT (key) DO NOTHING`, [new Date().toISOString()]);
      cut = (await pool.query(`SELECT value FROM points_config WHERE key='launch_at'`)).rows[0];
    }
    if (new Date(u.created_at) < new Date(cut.value)) await backfill(userId, cfg);
  }

  async function earnedToday(userId) {
    return (await pool.query(`SELECT COALESCE(SUM(amount),0)::int s FROM points_ledger WHERE user_id=$1 AND amount>0 AND created_at > now() - interval '24 hours' AND source LIKE 'earn_%'`, [userId])).rows[0].s;
  }

  // Odměna za přínos. Vrací počet připsaných bodů (0 = nic).
  async function award(userId, kind, amount, note, ref) {
    try {
      await ensure();
      const u = await userRow(userId);
      if (!u || !u.is_approved || staff(u.role)) return 0;
      const cfg = await config();
      let amt = Math.round(Number(amount != null ? amount : cfg['reward_' + kind]) || 0);
      if (amt <= 0) return 0;
      if (kind === 'rank' || kind === 'badge') {   // jednorázové bonusy se do denního stropu nepočítají
        return (await add(userId, amt, 'bonus_' + kind, note, ref)) ? amt : 0;
      }
      const room = cfg.daily_cap - await earnedToday(userId);
      if (room <= 0) return 0;
      amt = Math.min(amt, room);
      return (await add(userId, amt, 'earn_' + kind, note, ref)) ? amt : 0;
    } catch (e) { console.error('Body: odměnu se nepodařilo připsat:', e); return 0; }
  }
  async function clawback(routeId, note) {
    try {
      await ensure();
      const r = (await pool.query(`SELECT user_id, amount FROM points_ledger WHERE source='earn_route' AND ref=$1`, ['route' + routeId])).rows[0];
      if (r && r.amount > 0 && await add(r.user_id, -r.amount, 'clawback', note || 'Trasa smazána – odměna vrácena', 'route' + routeId)) return r.amount;
    } catch (e) { console.error(e); }
    return 0;
  }
  app.locals.points = { clawback, award, ensureStart, balance, config };

  // Trasa nahraná do online atlasu: odměna, pokud není odvozená / duplicitní.
  app.locals.pointsForRoute = async function (routeId, derived) {
    try {
      await ensure();
      const r = (await pool.query('SELECT id, owner_id, name, points, distance_km, scope, source FROM routes WHERE id=$1', [routeId])).rows[0];
      if (!r || r.scope !== 'online' || r.source === 'record' || derived === true) return 0;
      const cfg = await config();
      if (r.distance_km < cfg.reward_route_min_km) return 0;
      const others = (await pool.query(`SELECT points FROM routes WHERE id<>$1 AND (deleted_at IS NULL OR deleted_at > now() - interval '30 days') AND scope='online'`, [routeId])).rows.map(x => x.points);
      if (similarToExisting(r.points, others)) return 0;
      return await award(r.owner_id, 'route', null, 'Nová trasa: ' + r.name, 'route' + r.id);
    } catch (e) { console.error(e); return 0; }
  };

  // ---------------- uživatel ----------------
  async function slotInfo(userId, cfg) {
    const u = await userRow(userId);
    const used = (await pool.query(`SELECT COUNT(*)::int n FROM routes WHERE owner_id=$1 AND scope='personal' AND deleted_at IS NULL AND COALESCE(source,'gpx')<>'record'`, [userId])).rows[0].n;
    return { used, limit: cfg.slots_free + (u ? u.extra_slots : 0), extra: u ? u.extra_slots : 0 };
  }
  app.locals.slotInfo = async (userId) => { await ensure(); return slotInfo(userId, await config()); };

  app.get('/api/points/me', whenReady, requireAuth, async (req, res) => {
    try {
      await ensureStart(req.user.id);
      const cfg = await config();
      const unlimited = staff(req.user.role);
      const hist = (await pool.query('SELECT amount, source, note, created_at FROM points_ledger WHERE user_id=$1 ORDER BY id DESC LIMIT 20', [req.user.id])).rows;
      res.json({
        balance: await balance(req.user.id), unlimited,
        price: cfg.download_price, slotPrice: cfg.slot_price, slots: await slotInfo(req.user.id, cfg),
        history: hist,
      });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Body se nepodařilo načíst.' }); }
  });

  // Pravidla pro nápovědu (FAQ je generuje z toho, co je právě nastavené).
  app.get('/api/points/rules', whenReady, async (req, res) => {
    try { res.json(await config()); } catch (e) { res.status(500).json({ error: 'Pravidla se nepodařilo načíst.' }); }
  });

  // v5.140: které trasy už má uživatel zaplacené + aktuální cena (tlačítka „Stáhnout GPX“ v Atlasu ukazují cenu předem)
  app.get('/api/points/paid', whenReady, requireAuth, async (req, res) => {
    try {
      const cfg = await config();
      const ids = (await pool.query('SELECT route_id FROM route_downloads WHERE user_id=$1', [req.user.id])).rows.map(x => x.route_id);
      res.set('Cache-Control', 'no-store');
      res.json({ ids, price: cfg.download_price, unlimited: staff(req.user.role) });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Zaplacené trasy se nepodařilo načíst.' }); }
  });

  // Stažení tras: vlastní, už stažené a staff zdarma; ostatní za download_price.
  app.post('/api/points/download', whenReady, requireAuth, async (req, res) => {
    try {
      const ids = (Array.isArray(req.body.routeIds) ? req.body.routeIds : []).map(Number).filter(Number.isInteger).slice(0, 200);
      if (!ids.length) return res.status(400).json({ error: 'Žádná trasa.' });
      await ensureStart(req.user.id);
      const cfg = await config();
      const rs = (await pool.query(`SELECT id, owner_id, scope FROM routes WHERE id = ANY($1) AND deleted_at IS NULL`, [ids])).rows;
      const free = staff(req.user.role);
      const got = new Set((await pool.query('SELECT route_id FROM route_downloads WHERE user_id=$1 AND route_id = ANY($2)', [req.user.id, ids])).rows.map(x => x.route_id));
      const pay = rs.filter(r => (r.scope === 'online' || r.owner_id === req.user.id) && r.owner_id !== req.user.id && !got.has(r.id));
      const cost = free ? 0 : pay.length * cfg.download_price;
      const bal = await balance(req.user.id);
      if (cost > bal) return res.status(402).json({ error: 'Nemáš dost bodů (potřeba ' + cost + ', máš ' + bal + ').', need: cost, balance: bal });
      if (cost > 0) await add(req.user.id, -cost, 'download', 'Stažení tras: ' + pay.length + '×', null);
      for (const r of pay) await pool.query('INSERT INTO route_downloads (user_id, route_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.user.id, r.id]);
      res.json({ ok: rs.map(r => r.id), charged: cost, balance: await balance(req.user.id) });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Stažení se nepodařilo vyúčtovat.' }); }
  });

  // Koupě dalšího slotu osobního atlasu.
  app.post('/api/points/slot', whenReady, requireAuth, async (req, res) => {
    try {
      await ensureStart(req.user.id);
      const cfg = await config();
      const bal = await balance(req.user.id);
      if (!staff(req.user.role) && bal < cfg.slot_price) return res.status(402).json({ error: 'Nemáš dost bodů (potřeba ' + cfg.slot_price + ', máš ' + bal + ').', need: cfg.slot_price, balance: bal });
      if (!staff(req.user.role)) await add(req.user.id, -cfg.slot_price, 'slot', 'Další slot osobního atlasu', null);
      await pool.query('UPDATE users SET extra_slots = extra_slots + 1 WHERE id=$1', [req.user.id]);
      res.json({ balance: await balance(req.user.id), slots: await slotInfo(req.user.id, cfg) });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Slot se nepodařilo koupit.' }); }
  });

  // ---------------- admin ----------------
  app.get('/api/admin/points/config', whenReady, requireAuth, adminOnly, async (req, res) => {
    try { res.json({ config: await config(), defaults: DEFAULTS }); } catch (e) { res.status(500).json({ error: 'Nastavení se nepodařilo načíst.' }); }
  });
  app.put('/api/admin/points/config', whenReady, requireAuth, adminOnly, async (req, res) => {
    try {
      const body = req.body || {};
      for (const k of KEYS) {
        if (body[k] == null) continue;
        const v = Math.round(Number(body[k]));
        if (!Number.isFinite(v) || v < 0 || v > 100000) return res.status(400).json({ error: 'Neplatná hodnota: ' + k });
        await pool.query('INSERT INTO points_config (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, String(v)]);
      }
      res.json({ config: await config() });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Nastavení se nepodařilo uložit.' }); }
  });
  app.get('/api/admin/points/users', whenReady, requireAuth, adminOnly, async (req, res) => {
    try {
      const us = (await pool.query(`SELECT id FROM users WHERE is_approved = true AND role NOT IN ('admin','moderator')`)).rows;
      for (const u of us) await ensureStart(u.id);   // nově schválení dostanou start hned
      const r = await pool.query(`SELECT u.id, u.display_name, u.username, u.role, u.extra_slots,
          COALESCE((SELECT SUM(amount) FROM points_ledger l WHERE l.user_id = u.id),0)::int AS balance
        FROM users u WHERE u.is_approved = true ORDER BY u.display_name`);
      res.json(r.rows);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Uživatele se nepodařilo načíst.' }); }
  });
  app.get('/api/admin/points/users/:id', whenReady, requireAuth, adminOnly, async (req, res) => {
    try {
      const r = await pool.query('SELECT amount, source, note, created_at, by_user FROM points_ledger WHERE user_id=$1 ORDER BY id DESC LIMIT 100', [Number(req.params.id)]);
      res.json(r.rows);
    } catch (e) { res.status(500).json({ error: 'Historii se nepodařilo načíst.' }); }
  });
  // Ruční úprava zůstatku (+/−) s poznámkou; vždy nový řádek v historii.
  app.post('/api/admin/points/users/:id/adjust', whenReady, requireAuth, adminOnly, async (req, res) => {
    try {
      const amount = Math.round(Number(req.body.amount));
      const note = String(req.body.note || '').trim().slice(0, 200);
      if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 100000) return res.status(400).json({ error: 'Zadej nenulový počet bodů.' });
      const id = Number(req.params.id);
      if (!(await userRow(id))) return res.status(404).json({ error: 'Uživatel nenalezen.' });
      await add(id, amount, 'admin', note || 'Ruční úprava', null, req.user.id);
      res.json({ balance: await balance(id) });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Úprava se nepodařila.' }); }
  });
  app.post('/api/admin/points/users/:id/slots', whenReady, requireAuth, adminOnly, async (req, res) => {
    try {
      const n = Math.round(Number(req.body.extra));
      if (!Number.isFinite(n) || n < 0 || n > 1000) return res.status(400).json({ error: 'Neplatný počet.' });
      await pool.query('UPDATE users SET extra_slots=$1 WHERE id=$2', [n, Number(req.params.id)]);
      res.json({ extra: n });
    } catch (e) { res.status(500).json({ error: 'Sloty se nepodařilo upravit.' }); }
  });
  app.get('/api/admin/points/summary', whenReady, requireAuth, adminOnly, async (req, res) => {
    try {
      const r = await pool.query(`SELECT COALESCE(SUM(amount) FILTER (WHERE amount>0),0)::int AS issued, COALESCE(-SUM(amount) FILTER (WHERE amount<0),0)::int AS spent FROM points_ledger`);
      res.json(r.rows[0]);
    } catch (e) { res.status(500).json({ error: 'Souhrn se nepodařilo načíst.' }); }
  });
}

module.exports = { mount, DEFAULTS, _test: { similarToExisting } };
