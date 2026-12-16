const path = require('path');
const express = require('express');
const cors = require('cors'); // <--- PŘIDÁNO CORS
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { Pool } = require('pg');
const security = require('./security');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-secret-change-me';
const MAX_PHOTO_BYTES = 3 * 1024 * 1024; // 3 MB per photo
const MAX_PHOTOS_PER_ROUTE = 3;

if (!process.env.JWT_SECRET) {
  console.error('POZOR: proměnná JWT_SECRET není nastavená – používá se veřejně známé výchozí tajemství. Nastav ji v Railway (Variables) na dlouhý náhodný text.');
}
if (!process.env.DATABASE_URL) {
  console.error('Chybí proměnná prostředí DATABASE_URL. Přidej do Railway projektu PostgreSQL plugin.');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('sslmode=require')
    ? { rejectUnauthorized: false }
    : (process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false)
});

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  is_approved BOOLEAN NOT NULL DEFAULT false,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS routes (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  points JSONB NOT NULL,
  distance_km REAL NOT NULL,
  elev_gain_m REAL NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  gpx_updated_at TIMESTAMPTZ,
  route_type TEXT NOT NULL DEFAULT 'offroad'
);

CREATE TABLE IF NOT EXISTS photos (
  id SERIAL PRIMARY KEY,
  route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  data_url TEXT NOT NULL,
  is_main BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ratings (
  route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stars SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (route_id, user_id)
);

-- Textové recenze: jedna recenze na uživatele a trasu (opakované uložení = úprava té stávající).
CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY,
  route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (route_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_routes_owner ON routes(owner_id);
CREATE INDEX IF NOT EXISTS idx_photos_route ON photos(route_id);
CREATE INDEX IF NOT EXISTS idx_reviews_route ON reviews(route_id);
`;

async function initDb() {
  await pool.query(SCHEMA_SQL);

  // Bezpečná migrace pro už běžící databázi, která sloupec is_approved ještě nemá:
  // přidá ho a všechny DOSAVADNÍ účty rovnou označí za schválené, ať nikoho
  // stávajícího tahle změna neodhlásí / nezablokuje.
  const col = await pool.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'is_approved'`
  );
  if (col.rows.length === 0) {
    await pool.query(`ALTER TABLE users ADD COLUMN is_approved BOOLEAN NOT NULL DEFAULT false`);
    await pool.query(`UPDATE users SET is_approved = true`);
    console.log('Migrace: sloupec is_approved přidán, stávající účty byly automaticky schváleny.');
  }

  // Úroveň účtu: 'user' (běžný člen) nebo 'admin' (může upravovat a mazat trasy, fotky
  // i recenze všech). Všechny dosavadní účty dostanou 'user'; admina nastavíš v DB
  // (viz README: UPDATE users SET role = 'admin' WHERE username = '...').
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'`);
  // v2.9: kdy se uživatel naposledy přihlásil (zadal heslo) a kdy byl naposledy aktivní na webu / v aplikaci
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ`);
  // v4.60: reset hesla – dočasné heslo od admina (nutno změnit) a žádost „Zapomněl jsem heslo“
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_requested_at TIMESTAMPTZ`);
  // v5.65: role Reporter byla zrušena (sloužila jen k psaní Článků) – tito uživatelé jsou běžní uživatelé
  await pool.query(`UPDATE users SET role = 'user' WHERE role = 'reporter'`);
  await pool.query(`ALTER TABLE users DROP COLUMN IF EXISTS can_report`);
  await pool.query(`CREATE TABLE IF NOT EXISTS user_logins (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_user_logins_user ON user_logins(user_id, created_at)`);

  // Datum posledního nahrazení GPX souboru (NULL = GPX se od nahrání trasy neměnilo).
  await pool.query('ALTER TABLE routes ADD COLUMN IF NOT EXISTS gpx_updated_at TIMESTAMPTZ');

  // Typ trasy: transport / cenduro / offroad. Dosavadní trasy dostanou 'offroad'
  // (na mapě byly doteď všechny červené, takže se pro ně nic nezmění).
  await pool.query(`ALTER TABLE routes ADD COLUMN IF NOT EXISTS route_type TEXT NOT NULL DEFAULT 'offroad'`);

  // v2.5: smazané trasy zůstávají v archivu (vidí je jen admin)
  await pool.query('ALTER TABLE routes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ');
  await pool.query('ALTER TABLE routes ADD COLUMN IF NOT EXISTS deleted_by INTEGER');
  // v4.4: odkud trasa je – 'record' = ze záznamu jízdy v Atlasu (odznak Stopař), 'gpx' = nahraný soubor
  await pool.query('ALTER TABLE routes ADD COLUMN IF NOT EXISTS source TEXT');
  // v4.5: doplňování tras ostatními členy – kdo nahrál fotku / doplnil popis (vlastník trasy je pořád nadřazený)
  await pool.query('ALTER TABLE photos ADD COLUMN IF NOT EXISTS user_id INTEGER');
  await pool.query('ALTER TABLE routes ADD COLUMN IF NOT EXISTS description_by INTEGER');

  // v5.12: osobní / online atlas a dokoupené sloty osobního atlasu
  await pool.query(`ALTER TABLE routes ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'online'`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS extra_slots INTEGER NOT NULL DEFAULT 0`);

  console.log('Databázové schéma je připravené.');
}

const app = express();
app.set('trust proxy', 1);   // za proxy Railway: req.ip je skutečná adresa návštěvníka (limity)

// ---------------------------------------------------------------
// NASTAVENÍ CORS (POVOLENÍ PRO VERCEL FRONTEND)
// ---------------------------------------------------------------
// v4.58: jen naše weby (cenduroff.cz, GitHub Pages, localhost); další jdou přidat proměnnou CORS_ORIGINS
const ALLOWED_ORIGINS = security.originList(process.env);
const blockedSeen = new Set();
function logBlockedOrigin(origin) {
  if (!blockedSeen.has(origin)) { blockedSeen.add(origin); console.warn('CORS: zablokována adresa ' + origin + ' (povol ji v proměnné CORS_ORIGINS, pokud je to tvůj web)'); }
}
app.use(cors(security.corsOptions(ALLOWED_ORIGINS, logBlockedOrigin)));
app.use(security.originGuard(ALLOWED_ORIGINS, logBlockedOrigin));

app.use(express.json({ limit: '8mb' })); // GPX body dorazí jako JSON pole bodů
app.use(cookieParser());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES + 1024 }
});

// ---------------------------------------------------------------
// Pomocné funkce
// ---------------------------------------------------------------
function haversine(a, b) {
  const R = 6371000, toRad = d => d * Math.PI / 180;
  const dLat = toRad(b[0] - a[0]), dLon = toRad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function computeStats(points) {
  let dist = 0, gain = 0;
  for (let i = 1; i < points.length; i++) {
    dist += haversine(points[i - 1], points[i]);
    const d = (points[i][2] || 0) - (points[i - 1][2] || 0);
    if (d > 0) gain += d;
  }
  return { distanceKm: dist / 1000, elevGainM: gain };
}
// v4.49: trasa bez výšek (typicky záznam jízdy z telefonu) → výšky z modelu terénu (elevation.js)
const elevation = require('./elevation');
async function statsWithElevation(points) {
  let pts = points;
  try {
    const f = await elevation.fillElevation(points, 15000);
    if (f !== points && elevation.hasElevation(f)) pts = f;
  } catch (e) { console.error('výšky při uložení:', e.message); }
  const st = computeStats(pts);
  if (pts !== points) st.elevGainM = elevation.gainOf(pts);
  st.points = pts;
  return st;
}

const ROUTE_TYPES = ['transport', 'cenduro', 'offroad'];
// v5.156: trasa delší než 300 km jde uložit jen do soukromého atlasu (nahrání, záznam, plánovač, přepsání i zveřejnění)
const MAX_ROUTE_KM = 300;
function tooLong(points, scope) {
  if (scope === 'personal') return null;
  const km = computeStats(points).distanceKm;
  return km > MAX_ROUTE_KM ? { error: 'Trasa má ' + km.toFixed(0) + ' km. Trasy delší než ' + MAX_ROUTE_KM + ' km jde uložit jen do soukromého atlasu.', tooLong: true, km: Math.round(km) } : null;
}

function signToken(user) {
  return jwt.sign({ id: user.id, username: user.username, displayName: user.display_name }, JWT_SECRET, { expiresIn: '30d' });
}

function setAuthCookie(res, token) {
  // UPRAVENO: pro komunikaci Vercel (Frontend) -> Railway (Backend)
  res.cookie('token', token, {
    httpOnly: true,
    sameSite: 'none', // Důležité pro cross-site cookies mezi různými doménami
    secure: true,    // Musí být true, pokud je sameSite 'none'
    maxAge: 30 * 24 * 60 * 60 * 1000
  });
}

// Přihlašovací token: z hlavičky "Authorization: Bearer …" (web si ho drží v prohlížeči – funguje
// i tam, kde prohlížeč blokuje cookies cizích domén, např. anonymní okno nebo Safari), jinak z cookie.
function tokenFrom(req) {
  const h = req.headers && req.headers.authorization;
  if (h && /^Bearer\s+/i.test(h)) return h.replace(/^Bearer\s+/i, '').trim();
  return req.cookies && req.cookies.token;
}

// „naposledy aktivní“ – zapisuje se nejvýš jednou za 10 minut na uživatele (šetří databázi)
const seenAt = new Map();
function touchSeen(userId) {
  const now = Date.now();
  if (now - (seenAt.get(userId) || 0) < 10 * 60 * 1000) return;
  seenAt.set(userId, now);
  pool.query('UPDATE users SET last_seen_at = now() WHERE id = $1', [userId]).catch(e => console.error(e));
}

async function requireAuth(req, res, next) {
  const token = tokenFrom(req);
  if (!token) return res.status(401).json({ error: 'Nejste přihlášen(a).' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
  } catch (e) {
    return res.status(401).json({ error: 'Přihlášení vypršelo, přihlaste se prosím znovu.' });
  }
  try {
    // roli čteme vždy čerstvě z databáze - změna role v DB platí hned, bez nového přihlášení
    const r = await pool.query('SELECT role, display_name FROM users WHERE id = $1', [req.user.id]);
    if (!r.rows[0]) return res.status(401).json({ error: 'Účet už neexistuje.' });
    req.user.role = ROLES.includes(r.rows[0].role) ? r.rows[0].role : 'user';
    req.user.displayName = r.rows[0].display_name;   // přezdívku čteme také čerstvě (v4.65: jde změnit)
    touchSeen(req.user.id);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Nepodařilo se ověřit účet.' });
  }
  next();
}

function isAdmin(req) {
  return !!(req.user && req.user.role === 'admin');
}
// úrovně účtu – user < moderator < admin (nepřihlášený je host)
const ROLES = ['user', 'moderator', 'admin'];
const roleRank = r => Math.max(0, ROLES.indexOf(r));
function atLeast(req, role) {
  return !!req.user && roleRank(req.user.role) >= roleRank(role);
}
// smí uživatel upravovat/mazat věc, jejímž vlastníkem je ownerId? (vlastník nebo admin)
function canEdit(req, ownerId) {
  return !!req.user && (ownerId === req.user.id || isAdmin(req));
}

// Jako requireAuth, ale nepřihlášeného nevyhodí - jen nevyplní req.user.
function optionalAuth(req, res, next) {
  const token = tokenFrom(req);
  if (token) {
    try { req.user = jwt.verify(token, JWT_SECRET); touchSeen(req.user.id); } catch (e) { /* neplatný token = jako nepřihlášený */ }
  }
  next();
}

// Průměr a počet hodnocení trasy + hodnocení konkrétního uživatele (nebo null).
async function ratingSummary(routeId, userId) {
  const agg = await pool.query(
    'SELECT AVG(stars)::float AS rating_avg, COUNT(*)::int AS rating_count FROM ratings WHERE route_id = $1',
    [routeId]
  );
  let myRating = null;
  if (userId != null) {
    const mine = await pool.query('SELECT stars FROM ratings WHERE route_id = $1 AND user_id = $2', [routeId, userId]);
    if (mine.rows[0]) myRating = mine.rows[0].stars;
  }
  return { rating_avg: agg.rows[0].rating_avg, rating_count: agg.rows[0].rating_count, my_rating: myRating };
}

// Počet slov - stejné pravidlo jako na frontendu (oddělovač = libovolný bílý znak).
function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}
const MAX_REVIEW_WORDS = 200;
const MAX_REVIEW_CHARS = 4000; // bezpečnostní pojistka na délku i při "slovech" bez mezer

// Všechny recenze k trase (nejnovější/naposledy upravené první) + jméno autora.
async function reviewsForRoute(routeId) {
  const result = await pool.query(
    `SELECT rv.id, rv.user_id, rv.text, rv.created_at, rv.updated_at, u.display_name AS author_display
     FROM reviews rv JOIN users u ON u.id = rv.user_id
     WHERE rv.route_id = $1
     ORDER BY rv.updated_at DESC`,
    [routeId]
  );
  return result.rows;
}

// ---------------------------------------------------------------
// Auth
// ---------------------------------------------------------------
app.post('/api/auth/register', async (req, res) => {
  try {
    // v4.9: přihlašovací jméno = e-mail, zobrazované jméno = přezdívka (sloupce zůstávají stejné)
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const displayName = String(req.body.displayName || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username) || username.length > 200) {
      return res.status(400).json({ error: 'Zadej platný e-mail – bude to tvoje přihlašovací jméno.' });
    }
    if (displayName.length < 2) {
      return res.status(400).json({ error: 'Zadej přezdívku (aspoň 2 znaky) – pod ní tě uvidí ostatní.' });
    }
    if (password.length < 4) {
      return res.status(400).json({ error: 'Heslo musí mít aspoň 4 znaky.' });
    }
    const existing = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
    if (existing.rows.length) {
      return res.status(409).json({ error: 'Tento e-mail už je zaregistrovaný. Zkus se přihlásit.' });
    }
    const nickTaken = await pool.query('SELECT id FROM users WHERE lower(display_name) = lower($1)', [displayName]);
    if (nickTaken.rows.length) {
      return res.status(409).json({ error: 'Tuhle přezdívku už někdo má – vyber si jinou.' });
    }
    // úplně první registrovaný účet v celé databázi se považuje za majitele projektu
    // a schvaluje se automaticky, aby nedošlo k patové situaci "nikdo nemůže schválit nikoho"
    const countResult = await pool.query('SELECT COUNT(*)::int AS n FROM users');
    const isFirstUser = countResult.rows[0].n === 0;
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      'INSERT INTO users (username, password_hash, display_name, is_approved) VALUES ($1,$2,$3,$4) RETURNING id, username, display_name, is_approved, role',
      [username, hash, displayName, isFirstUser]
    );
    const user = result.rows[0];
    if (!user.is_approved) {
      // v5.123: admini dostanou upozornění na novou registraci čekající na schválení
      notifyAdmins(user.id, 'user', 'Nová registrace čeká na schválení: ' + (user.display_name || user.username) + ' (' + user.username + ').', 'admin.html');
      return res.status(201).json({
        approved: false,
        message: 'Registrace přijata. Účet teď čeká na schválení administrátorem, pak se budeš moct přihlásit.'
      });
    }
    pool.query('UPDATE users SET last_login_at = now(), last_seen_at = now() WHERE id = $1', [user.id]).catch(e => console.error(e));
    pool.query('INSERT INTO user_logins (user_id) VALUES ($1)', [user.id]).catch(e => console.error(e));
    const token = signToken(user);
    setAuthCookie(res, token);
    res.json({ id: user.id, username: user.username, displayName: user.display_name, approved: true, role: user.role || 'user', token });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Registrace se nepovedla.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const result = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
    const user = result.rows[0];
    if (!user) return res.status(401).json({ error: 'Účet nenalezen. Zkuste "Vytvořit účet".' });
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Nesprávné heslo.' });
    if (!user.is_approved) {
      return res.status(403).json({ error: 'Účet ještě čeká na schválení administrátorem.' });
    }
    pool.query('UPDATE users SET last_login_at = now(), last_seen_at = now() WHERE id = $1', [user.id]).catch(e => console.error(e));
    pool.query('INSERT INTO user_logins (user_id) VALUES ($1)', [user.id]).catch(e => console.error(e));
    const token = signToken(user);
    setAuthCookie(res, token);
    res.json({ id: user.id, username: user.username, displayName: user.display_name, approved: true, role: user.role || 'user', ownRoutes: await ownRoutes(user.id), mustChangePassword: !!user.must_change_password, token });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Přihlášení se nepovedlo.' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('token', { sameSite: 'none', secure: true });
  res.json({ ok: true });
});

// v4.73: počet nahraných tras (odemyká stahování GPX)
async function ownRoutes(id) {
  try { return (await pool.query('SELECT COUNT(*)::int AS n FROM routes WHERE owner_id = $1 AND deleted_at IS NULL', [id])).rows[0].n; } catch (e) { return 0; }
}

app.get('/api/auth/me', requireAuth, async (req, res) => {
  let must = false;
  try { const r = await pool.query('SELECT must_change_password FROM users WHERE id = $1', [req.user.id]); must = !!(r.rows[0] && r.rows[0].must_change_password); } catch (e) {}
  res.json({ id: req.user.id, username: req.user.username, displayName: req.user.displayName, role: req.user.role, ownRoutes: await ownRoutes(req.user.id), mustChangePassword: must });
});

// v4.60: „Zapomněl jsem heslo“ – jen zapíše žádost, admin v administraci nastaví dočasné heslo.
// Odpověď je vždy stejná (nezjistí se, jestli e-mail v databázi je); nejvýš 5 žádostí za hodinu z jedné adresy.
const forgotHits = new Map();
app.post('/api/auth/forgot', async (req, res) => {
  try {
    const ip = req.ip || 'neznama', now = Date.now();
    let h = forgotHits.get(ip);
    if (!h || now >= h.reset) { h = { n: 0, reset: now + 3600000 }; forgotHits.set(ip, h); }
    if (++h.n > 5) return res.status(429).json({ error: 'Příliš mnoho žádostí, zkus to později.' });
    if (forgotHits.size > 5000) { for (const [k, v] of forgotHits) if (now >= v.reset) forgotHits.delete(k); }
    const username = String(req.body.username || '').trim().toLowerCase();
    if (username) {
      await pool.query(
        `UPDATE users SET reset_requested_at = now()
         WHERE username = $1 AND is_approved = true AND (reset_requested_at IS NULL OR reset_requested_at < now() - interval '1 hour')`, [username]);
    }
    res.json({ ok: true, message: 'Žádost je odeslána. Administrátor ti pošle dočasné heslo.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Žádost se nepodařilo odeslat.' });
  }
});

app.post('/api/auth/change-nick', requireAuth, async (req, res) => {
  try {
    const nick = String(req.body.displayName || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (nick.length < 2) return res.status(400).json({ error: 'Přezdívka musí mít aspoň 2 znaky.' });
    const taken = await pool.query('SELECT id FROM users WHERE lower(display_name) = lower($1) AND id <> $2', [nick, req.user.id]);
    if (taken.rows.length) return res.status(409).json({ error: 'Tuhle přezdívku už někdo má – vyber si jinou.' });
    await pool.query('UPDATE users SET display_name = $1 WHERE id = $2', [nick, req.user.id]);
    res.json({ ok: true, displayName: nick });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Přezdívku se nepodařilo změnit.' });
  }
});

app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  try {
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Vyplňte současné i nové heslo.' });
    if (newPassword.length < 4) return res.status(400).json({ error: 'Nové heslo musí mít alespoň 4 znaky.' });
    const result = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    const user = result.rows[0];
    if (!user) return res.status(404).json({ error: 'Účet nenalezen.' });
    const ok = await bcrypt.compare(currentPassword, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Současné heslo není správně.' });
    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password_hash = $1, must_change_password = false, reset_requested_at = NULL WHERE id = $2', [hash, req.user.id]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Heslo se nepodařilo změnit.' });
  }
});

// ---------------------------------------------------------------
// Trasy
// ---------------------------------------------------------------
// v5.12: osobní trasy vidí jen vlastník a admin – hlídá to jedno místo pro VŠECHNY endpointy /api/routes/:id/… a roadbooky
async function routeGuard(req, res, next) {
  try {
    const id = Number(req.params.id || req.params.routeId);
    if (!Number.isInteger(id)) return next();
    const r = (await pool.query('SELECT owner_id, scope FROM routes WHERE id = $1', [id])).rows[0];
    if (!r || r.scope !== 'personal') return next();
    if (!req.user || (req.user.id !== r.owner_id && !isAdmin(req))) return res.status(404).json({ error: 'Trasa nenalezena.' });
    if (req.baseUrl.startsWith('/api/roadbooks') && req.method !== 'GET' && req.method !== 'DELETE')
      return res.status(400).json({ error: 'Roadbook jde vytvořit jen u trasy ve veřejném atlasu.' });
    next();
  } catch (e) { console.error(e); res.status(500).json({ error: 'Chyba serveru.' }); }
}
app.use('/api/routes/:id', optionalAuth, routeGuard);
app.use('/api/roadbooks/:routeId', optionalAuth, routeGuard);

app.get('/api/routes', optionalAuth, async (req, res) => {
  try {
    const uid = req.user ? req.user.id : 0;
    const result = await pool.query(
      `SELECT r.id, r.name, r.description, r.points, r.distance_km, r.elev_gain_m, r.created_at, r.gpx_updated_at, r.route_type,
              r.scope, u.id AS owner_id, u.display_name AS owner_display,
              rt.rating_avg, COALESCE(rt.rating_count, 0) AS rating_count
       FROM routes r JOIN users u ON u.id = r.owner_id
       LEFT JOIN (
         SELECT route_id, AVG(stars)::float AS rating_avg, COUNT(*)::int AS rating_count
         FROM ratings GROUP BY route_id
       ) rt ON rt.route_id = r.id
       WHERE r.deleted_at IS NULL AND (r.scope = 'online' OR r.owner_id = $1 OR $2::boolean)
       ORDER BY r.created_at DESC`,
      [uid, isAdmin(req)]
    );
    res.json(result.rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Trasy se nepodařilo načíst.' });
  }
});

app.get('/api/routes/:id', optionalAuth, async (req, res) => {
  try {
    const routeResult = await pool.query(
      `SELECT r.id, r.name, r.description, r.points, r.distance_km, r.elev_gain_m, r.created_at, r.gpx_updated_at, r.route_type, r.scope,
              u.id AS owner_id, u.display_name AS owner_display,
              r.description_by, (SELECT display_name FROM users WHERE id = r.description_by) AS description_by_display
       FROM routes r JOIN users u ON u.id = r.owner_id
       WHERE r.id = $1 AND r.deleted_at IS NULL`,
      [req.params.id]
    );
    const route = routeResult.rows[0];
    if (!route) return res.status(404).json({ error: 'Trasa nenalezena.' });
    // v5.143: soukromou trasu (a její fotky) vidí jen majitel a admin
    if (route.scope === 'personal' && !(req.user && (Number(req.user.id) === Number(route.owner_id) || isAdmin(req)))) return res.status(404).json({ error: 'Trasa nenalezena.' });
    // v5.149: has_thumb – klient si podle něj sám dodělá chybějící náhled (sloupec thumb zakládá trasy-api)
    const photoSql = col => `SELECT p.id, p.data_url, p.is_main, p.user_id, ${col} pu.display_name AS user_display
       FROM photos p LEFT JOIN users pu ON pu.id = p.user_id
       WHERE p.route_id = $1 ORDER BY p.created_at ASC`;
    let photosResult;
    try { photosResult = await pool.query(photoSql('(p.thumb IS NOT NULL) AS has_thumb, p.lat, p.lon,'), [req.params.id]); }
    catch (e) { photosResult = await pool.query(photoSql(''), [req.params.id]); }
    Object.assign(route, await ratingSummary(route.id, req.user ? req.user.id : null));
    const reviews = await reviewsForRoute(route.id);
    // v4.58: do webu se pustí jen bezpečné obrázky (starší záznamy s podezřelým obsahem se vynechají)
    const photos = photosResult.rows.filter(p => security.isSafeDataUrl(p.data_url));
    res.json({ route, photos, reviews });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Trasu se nepodařilo načíst.' });
  }
});

// v5.107: admini dostávají upozornění, když někdo přidá (nebo zveřejní) či smaže trasu ve veřejném atlasu
async function notifyAdmins(exceptId, type, text, link) {
  try {
    if (!app.locals.notify) return;
    const a = await pool.query(`SELECT id FROM users WHERE role = 'admin' AND is_approved = true`);
    for (const r of a.rows) if (r.id !== exceptId) await app.locals.notify(r.id, type, text, link);
  } catch (e) { console.error('Upozornění adminům:', e.message); }
}

app.post('/api/routes', requireAuth, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();
    const points = Array.isArray(req.body.points) ? req.body.points : [];
    if (!name) return res.status(400).json({ error: 'Zadejte název trasy.' });
    if (points.length < 2) return res.status(400).json({ error: 'GPX soubor neobsahuje použitelnou trasu.' });
    const routeType = req.body.routeType == null ? 'offroad' : String(req.body.routeType);
    if (!ROUTE_TYPES.includes(routeType)) return res.status(400).json({ error: 'Neznámý typ trasy.' });
    let clean = points
      .map(p => [Number(p[0]), Number(p[1]), p[2] == null ? null : Number(p[2])])
      .filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    const scope = req.body.scope === 'personal' ? 'personal' : 'online';
    if (scope === 'personal' && req.body.fromRecording !== true && app.locals.slotInfo) {
      const sl = await app.locals.slotInfo(req.user.id);
      if (sl.used >= sl.limit) return res.status(409).json({ error: 'Soukromý atlas je plný (' + sl.used + '/' + sl.limit + '). Kup další slot za body, nebo trasu zveřejni ve veřejném atlasu.', slotsFull: true, slots: sl });
    }
    const longMsg = tooLong(clean, scope);
    if (longMsg) return res.status(400).json(longMsg);
    const stats = await statsWithElevation(clean);
    clean = stats.points;
    const result = await pool.query(
      `INSERT INTO routes (owner_id, name, description, points, distance_km, elev_gain_m, route_type, source, scope)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id, name, description, points, distance_km, elev_gain_m, created_at, gpx_updated_at, route_type, scope`,
      [req.user.id, name, description, JSON.stringify(clean), stats.distanceKm, stats.elevGainM, routeType, req.body.fromRecording === true ? 'record' : 'gpx', scope]
    );
    const route = result.rows[0];
    route.owner_id = req.user.id;
    route.owner_display = req.user.displayName;
    // v5.12: body za novou trasu v online atlasu (ne za odvozené / duplicitní)
    route.pointsAwarded = (scope === 'online' && req.body.fromRecording !== true && app.locals.pointsForRoute)
      ? await app.locals.pointsForRoute(route.id, req.body.derived === true) : 0;
    res.status(201).json(route);
    // v5.10: automatická novinka v Komunitě (záznamy jízd ze Stopaře a osobní trasy se nehlásí)
    if (scope === 'online' && req.body.fromRecording !== true && app.locals.announceRoute) app.locals.announceRoute(route.id);
    if (scope === 'online') notifyAdmins(req.user.id, 'route', (req.user.displayName || 'Někdo') + ' přidal(a) novou trasu „' + route.name + '“ (' + (Number(route.distance_km) || 0).toFixed(1) + ' km).', 'index.html?trasa=' + route.id);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Trasu se nepodařilo uložit.' });
  }
});

// v5.12: zveřejnění osobní trasy v online atlasu (jen jedním směrem; zpět vrací jen admin)
app.post('/api/routes/:id/publish', requireAuth, async (req, res) => {
  try {
    const r = (await pool.query('SELECT owner_id, scope FROM routes WHERE id = $1 AND deleted_at IS NULL', [req.params.id])).rows[0];
    if (!r) return res.status(404).json({ error: 'Trasa nenalezena.' });
    if (!canEdit(req, r.owner_id)) return res.status(403).json({ error: 'Trasu může zveřejnit jen vlastník.' });
    if (r.scope === 'online') return res.json({ scope: 'online', pointsAwarded: 0 });
    const km = Number((await pool.query('SELECT distance_km FROM routes WHERE id = $1', [req.params.id])).rows[0].distance_km) || 0;
    if (km > MAX_ROUTE_KM) return res.status(400).json({ error: 'Trasa má ' + km.toFixed(0) + ' km. Trasy delší než ' + MAX_ROUTE_KM + ' km jde mít jen v soukromém atlasu.' });
    await pool.query(`UPDATE routes SET scope = 'online' WHERE id = $1`, [req.params.id]);
    const pts = app.locals.pointsForRoute ? await app.locals.pointsForRoute(Number(req.params.id), req.body && req.body.derived === true) : 0;
    res.json({ scope: 'online', pointsAwarded: pts });
    if (app.locals.announceRoute) app.locals.announceRoute(Number(req.params.id));
    const pr = (await pool.query('SELECT id, name, distance_km FROM routes WHERE id = $1', [req.params.id])).rows[0];
    if (pr) notifyAdmins(req.user.id, 'route', (req.user.displayName || 'Někdo') + ' zveřejnil(a) trasu „' + pr.name + '“ (' + (Number(pr.distance_km) || 0).toFixed(1) + ' km).', 'index.html?trasa=' + pr.id);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Trasu se nepodařilo zveřejnit.' }); }
});
// v5.152: vrácení do soukromého atlasu – majitel (strhne se odměna za zveřejnění, zabere soukromý slot) nebo admin (bez stržení)
app.post('/api/routes/:id/unpublish', requireAuth, async (req, res) => {
  try {
    const r = (await pool.query('SELECT owner_id, scope, source FROM routes WHERE id = $1 AND deleted_at IS NULL', [req.params.id])).rows[0];
    if (!r) return res.status(404).json({ error: 'Trasa nenalezena.' });
    const owner = Number(r.owner_id) === Number(req.user.id);
    if (!owner && !isAdmin(req)) return res.status(403).json({ error: 'Trasu může vrátit jen majitel.' });
    if (r.scope === 'personal') return res.json({ scope: 'personal', pointsRevoked: 0 });
    if (owner && r.source !== 'record' && app.locals.slotInfo) {
      const sl = await app.locals.slotInfo(req.user.id);
      if (sl.used >= sl.limit) return res.status(409).json({ error: 'Soukromý atlas je plný (' + sl.used + '/' + sl.limit + '). Kup další slot za body, nebo jinou soukromou trasu smaž.', slotsFull: true, slots: sl });
    }
    await pool.query(`UPDATE routes SET scope = 'personal' WHERE id = $1`, [req.params.id]);
    let revoked = 0;
    if (owner && app.locals.points) revoked = await app.locals.points.clawback(Number(req.params.id), 'Trasa vrácena do soukromého atlasu – odměna vrácena');
    try { await pool.query(`DELETE FROM posts WHERE route_id = $1 AND kind = 'aktuality'`, [req.params.id]); } catch (e) { /* novinky nemusí existovat */ }   // novinka by ukazovala na soukromou trasu
    res.json({ scope: 'personal', pointsRevoked: revoked });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Trasu se nepodařilo vrátit.' }); }
});

// ---------------------------------------------------------------
// Úprava trasy (vlastník)
// ---------------------------------------------------------------
app.patch('/api/routes/:id', requireAuth, async (req, res) => {
  try {
    const routeResult = await pool.query('SELECT owner_id, scope FROM routes WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
    const route = routeResult.rows[0];
    if (!route) return res.status(404).json({ error: 'Trasa nenalezena.' });
    if (!canEdit(req, route.owner_id)) return res.status(403).json({ error: 'Trasu může upravovat jen vlastník (nebo admin).' });

    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();
    if (!name) return res.status(400).json({ error: 'Zadejte název trasy.' });
    // typ trasy je nepovinný - když nepřijde (např. při nahrazení GPX), zůstane dosavadní
    const routeType = req.body.routeType == null ? null : String(req.body.routeType);
    if (routeType !== null && !ROUTE_TYPES.includes(routeType)) return res.status(400).json({ error: 'Neznámý typ trasy.' });

    // volitelné: pokud přijde i nová sada bodů (znovu nahraná GPX), přepočítat i statistiky
    if (Array.isArray(req.body.points) && req.body.points.length >= 2) {
      let clean = req.body.points
        .map(p => [Number(p[0]), Number(p[1]), p[2] == null ? null : Number(p[2])])
        .filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
      const longMsg = tooLong(clean, route.scope);
      if (longMsg) return res.status(400).json(longMsg);
      const stats = await statsWithElevation(clean);
      clean = stats.points;
      const result = await pool.query(
        `UPDATE routes SET name=$1, description=$2, points=$3, distance_km=$4, elev_gain_m=$5, gpx_updated_at=now(),
           route_type=COALESCE($7, route_type)
         WHERE id=$6
         RETURNING id, name, description, points, distance_km, elev_gain_m, created_at, gpx_updated_at, route_type`,
        [name, description, JSON.stringify(clean), stats.distanceKm, stats.elevGainM, req.params.id, routeType]
      );
      return res.json(result.rows[0]);
    }

    const result = await pool.query(
      `UPDATE routes SET name=$1, description=$2, route_type=COALESCE($4, route_type),
         description_by = CASE WHEN description IS DISTINCT FROM $2 THEN NULL ELSE description_by END
       WHERE id=$3
       RETURNING id, name, description, points, distance_km, elev_gain_m, created_at, gpx_updated_at, route_type`,
      [name, description, req.params.id, routeType]
    );
    res.json(result.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Trasu se nepodařilo upravit.' });
  }
});

// ---------------------------------------------------------------
// v4.5: doplnění popisu cizí trasy – jen když popis chybí (nebo ho doplnil právě on);
// vlastník trasy ho může kdykoli přepsat (pak se z něj stane popis vlastníka)
// ---------------------------------------------------------------
app.put('/api/routes/:id/description', requireAuth, async (req, res) => {
  try {
    const rr = await pool.query('SELECT owner_id, description, description_by FROM routes WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
    const route = rr.rows[0];
    if (!route) return res.status(404).json({ error: 'Trasa nenalezena.' });
    const text = String(req.body.description || '').trim().slice(0, 5000);
    const empty = !String(route.description || '').trim();
    if (canEdit(req, route.owner_id)) {
      await pool.query('UPDATE routes SET description = $2, description_by = NULL WHERE id = $1', [req.params.id, text]);
      return res.json({ ok: true, description: text, description_by: null });
    }
    if (!empty && route.description_by !== req.user.id) return res.status(403).json({ error: 'Trasa už popis má – měnit ho může jen její vlastník.' });
    await pool.query('UPDATE routes SET description = $2, description_by = $3 WHERE id = $1', [req.params.id, text, text ? req.user.id : null]);
    res.json({ ok: true, description: text, description_by: text ? req.user.id : null });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Popis se nepodařilo uložit.' });
  }
});

// v5.105: hodnotit a psát recenze smí jen ten, kdo trasu projel (route_rides); moderátor a admin odkudkoli
async function mayRate(req, routeId) {
  if (atLeast(req, 'moderator')) return true;
  const r = await pool.query('SELECT 1 FROM route_rides WHERE route_id = $1 AND user_id = $2 LIMIT 1', [routeId, req.user.id]);
  return r.rows.length > 0;
}
const NOT_RIDDEN_MSG = 'Hodnotit a psát recenze můžeš jen u tras, které jsi projel(a). Tuhle trasu zatím nemáš projetou.';

// ---------------------------------------------------------------
// Hodnocení tras (1-5 hvězdiček, jedno hodnocení na uživatele a trasu)
// ---------------------------------------------------------------
app.put('/api/routes/:id/rating', requireAuth, async (req, res) => {
  try {
    const routeId = Number(req.params.id);
    const stars = Number(req.body.stars);
    if (!Number.isInteger(routeId)) return res.status(404).json({ error: 'Trasa nenalezena.' });
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      return res.status(400).json({ error: 'Hodnocení musí být 1 až 5 hvězdiček.' });
    }
    const routeResult = await pool.query('SELECT id, owner_id, name FROM routes WHERE id = $1 AND deleted_at IS NULL', [routeId]);
    if (!routeResult.rows[0]) return res.status(404).json({ error: 'Trasa nenalezena.' });
    if (!(await mayRate(req, routeId))) return res.status(403).json({ error: NOT_RIDDEN_MSG });
    // vložit, nebo přepsat dosavadní hodnocení téhož uživatele
    await pool.query(
      `INSERT INTO ratings (route_id, user_id, stars) VALUES ($1,$2,$3)
       ON CONFLICT (route_id, user_id) DO UPDATE SET stars = EXCLUDED.stars, updated_at = now()`,
      [routeId, req.user.id, stars]
    );
    res.json(await ratingSummary(routeId, req.user.id));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Hodnocení se nepodařilo uložit.' });
  }
});

app.delete('/api/routes/:id/rating', requireAuth, async (req, res) => {
  try {
    const routeId = Number(req.params.id);
    if (!Number.isInteger(routeId)) return res.status(404).json({ error: 'Trasa nenalezena.' });
    await pool.query('DELETE FROM ratings WHERE route_id = $1 AND user_id = $2', [routeId, req.user.id]);
    res.json(await ratingSummary(routeId, req.user.id));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Hodnocení se nepodařilo odebrat.' });
  }
});

// ---------------------------------------------------------------
// Recenze tras (text, max 200 slov, jedna recenze na uživatele a trasu)
// ---------------------------------------------------------------
app.put('/api/routes/:id/review', requireAuth, async (req, res) => {
  try {
    const routeId = Number(req.params.id);
    if (!Number.isInteger(routeId)) return res.status(404).json({ error: 'Trasa nenalezena.' });
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Napište text recenze.' });
    if (text.length > MAX_REVIEW_CHARS) return res.status(400).json({ error: 'Recenze je příliš dlouhá.' });
    const words = countWords(text);
    if (words > MAX_REVIEW_WORDS) {
      return res.status(400).json({ error: `Recenze může mít nejvýš ${MAX_REVIEW_WORDS} slov (teď ${words}).` });
    }
    const routeResult = await pool.query('SELECT id, owner_id, name FROM routes WHERE id = $1 AND deleted_at IS NULL', [routeId]);
    if (!routeResult.rows[0]) return res.status(404).json({ error: 'Trasa nenalezena.' });
    if (!(await mayRate(req, routeId))) return res.status(403).json({ error: NOT_RIDDEN_MSG });
    const hadReview = (await pool.query('SELECT 1 FROM reviews WHERE route_id = $1 AND user_id = $2', [routeId, req.user.id])).rows.length > 0;
    // vložit, nebo přepsat dosavadní recenzi téhož uživatele k téže trase
    await pool.query(
      `INSERT INTO reviews (route_id, user_id, text) VALUES ($1,$2,$3)
       ON CONFLICT (route_id, user_id) DO UPDATE SET text = EXCLUDED.text, updated_at = now()`,
      [routeId, req.user.id, text]
    );
    // v5.12: bod za recenzi s textem (aspoň 10 slov, jednou na trasu a uživatele)
    if (app.locals.points && text.split(/\s+/).filter(Boolean).length >= 10) await app.locals.points.award(req.user.id, 'review', null, 'Recenze trasy', 'review' + routeId);
    // v5.48: upozornění majiteli trasy (jen u nové recenze, ne při úpravě a ne u vlastní trasy)
    const rt = routeResult.rows[0];
    if (!hadReview && rt.owner_id && rt.owner_id !== req.user.id && app.locals.notify) {
      await app.locals.notify(rt.owner_id, 'review', (req.user.displayName || 'Někdo') + ' přidal(a) recenzi k tvé trase „' + rt.name + '“.', 'index.html?trasa=' + routeId);
    }
    res.json({ reviews: await reviewsForRoute(routeId) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Recenzi se nepodařilo uložit.' });
  }
});

app.delete('/api/routes/:id/review', requireAuth, async (req, res) => {
  try {
    const routeId = Number(req.params.id);
    if (!Number.isInteger(routeId)) return res.status(404).json({ error: 'Trasa nenalezena.' });
    // admin může smazat i cizí recenzi: DELETE /api/routes/:id/review?userId=123
    let targetUserId = req.user.id;
    if (req.query.userId != null && Number(req.query.userId) !== req.user.id) {
      if (!atLeast(req, 'moderator')) return res.status(403).json({ error: 'Cizí recenzi může smazat jen moderátor nebo admin.' });
      targetUserId = Number(req.query.userId);
      if (!Number.isInteger(targetUserId)) return res.status(400).json({ error: 'Neplatný uživatel.' });
    }
    await pool.query('DELETE FROM reviews WHERE route_id = $1 AND user_id = $2', [routeId, targetUserId]);
    res.json({ reviews: await reviewsForRoute(routeId) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Recenzi se nepodařilo smazat.' });
  }
});

// ---------------------------------------------------------------
// Fotky
// ---------------------------------------------------------------
app.post('/api/routes/:id/photos', requireAuth, upload.single('photo'), async (req, res) => {
  try {
    const routeResult = await pool.query('SELECT owner_id FROM routes WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
    const route = routeResult.rows[0];
    if (!route) return res.status(404).json({ error: 'Trasa nenalezena.' });
    // v4.5: fotky může doplnit kterýkoli přihlášený člen (do 3 fotek); vlastník je může smazat a vybrat hlavní
    if (!req.file) return res.status(400).json({ error: 'Nahrajte obrázek.' });
    if (req.file.size > MAX_PHOTO_BYTES) return res.status(400).json({ error: 'Obrázek je příliš velký (max 3 MB).' });

    const countResult = await pool.query('SELECT COUNT(*)::int AS n FROM photos WHERE route_id = $1', [req.params.id]);
    if (countResult.rows[0].n >= MAX_PHOTOS_PER_ROUTE) {
      return res.status(400).json({ error: 'Trasa už má maximální počet fotek (3).' });
    }
    // v4.58: typ se pozná z obsahu souboru (ne z hlavičky od klienta) a smí být jen obrázek
    const imgType = security.detectImageType(req.file.buffer);
    if (!imgType) return res.status(400).json({ error: 'Nahrát jde jen obrázek (JPEG, PNG, WebP nebo GIF).' });
    const dataUrl = `data:${imgType};base64,${req.file.buffer.toString('base64')}`;
    const makeMain = countResult.rows[0].n === 0;
    const inserted = await pool.query(
      'INSERT INTO photos (route_id, data_url, is_main, user_id) VALUES ($1,$2,$3,$4) RETURNING id, data_url, is_main, user_id',
      [req.params.id, dataUrl, makeMain, req.user.id]
    );
    // v5.12: odměna za fotku k trase (max. 3 odměněné na trasu)
    if (app.locals.points && countResult.rows[0].n < 3) await app.locals.points.award(req.user.id, 'photo', null, 'Fotka k trase', 'photo' + req.params.id + '_' + countResult.rows[0].n);   // v5.106: odměna podle pořadí fotky na trase, ne podle id – smazání a nahrání znovu body nezdvojí
    res.status(201).json(inserted.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Fotku se nepodařilo nahrát.' });
  }
});

app.patch('/api/routes/:id/photos/:photoId/main', requireAuth, async (req, res) => {
  try {
    const routeResult = await pool.query('SELECT owner_id FROM routes WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
    const route = routeResult.rows[0];
    if (!route) return res.status(404).json({ error: 'Trasa nenalezena.' });
    if (!canEdit(req, route.owner_id)) return res.status(403).json({ error: 'Hlavní fotku může měnit jen vlastník trasy (nebo admin).' });
    await pool.query('UPDATE photos SET is_main = (id = $1) WHERE route_id = $2', [req.params.photoId, req.params.id]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Nepodařilo se nastavit hlavní fotku.' });
  }
});

app.delete('/api/routes/:id/photos/:photoId', requireAuth, async (req, res) => {
  try {
    const routeResult = await pool.query('SELECT owner_id FROM routes WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
    const route = routeResult.rows[0];
    if (!route) return res.status(404).json({ error: 'Trasa nenalezena.' });
    const photoResult = await pool.query('SELECT is_main, user_id FROM photos WHERE id = $1 AND route_id = $2', [req.params.photoId, req.params.id]);
    if (!photoResult.rows[0]) return res.status(404).json({ error: 'Fotka nenalezena.' });
    // v4.5: smazat smí vlastník trasy, admin, nebo ten, kdo fotku nahrál
    if (!canEdit(req, route.owner_id) && photoResult.rows[0].user_id !== req.user.id) return res.status(403).json({ error: 'Fotku může smazat jen vlastník trasy nebo ten, kdo ji nahrál.' });
    const wasMain = photoResult.rows[0].is_main;
    await pool.query('DELETE FROM photos WHERE id = $1', [req.params.photoId]);
    if (wasMain) {
      const remaining = await pool.query('SELECT id FROM photos WHERE route_id = $1 ORDER BY created_at ASC LIMIT 1', [req.params.id]);
      if (remaining.rows[0]) await pool.query('UPDATE photos SET is_main = true WHERE id = $1', [remaining.rows[0].id]);
    }
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Fotku se nepodařilo smazat.' });
  }
});

// ---------------------------------------------------------------
// Smazání trasy
// ---------------------------------------------------------------
app.delete('/api/routes/:id', requireAuth, async (req, res) => {
  try {
    const routeResult = await pool.query('SELECT owner_id, name, scope FROM routes WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
    const route = routeResult.rows[0];
    if (!route) return res.status(404).json({ error: 'Trasa nenalezena.' });
    if (!canEdit(req, route.owner_id)) return res.status(403).json({ error: 'Trasu může smazat jen vlastník (nebo admin).' });
    // v2.5: trasa se nemaže doopravdy – jen se schová (archiv pro admina, odkud ji může
    // stáhnout, obnovit nebo smazat natrvalo; viz admin-api.js)
    await pool.query('UPDATE routes SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [req.params.id, req.user.id]);
    if (app.locals.points) app.locals.points.clawback(Number(req.params.id));   // v5.12: odměna za smazanou trasu se vrací
    res.json({ ok: true });
    if (route.scope === 'online') notifyAdmins(req.user.id, 'route', (req.user.displayName || 'Někdo') + ' smazal(a) trasu „' + route.name + '“ (je v archivu administrace).', 'admin.html');
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Trasu se nepodařilo smazat.' });
  }
});

// ---------------------------------------------------------------
// v4.58: mapová data (OSM, benzínky/CHKO, povrch a roadbook z OSM) – nepřihlášený smí omezeně,
// po vyčerpání limitu se mu ukáže přihlášení (frontend pozná odpověď s needsLogin).
// ---------------------------------------------------------------
function isLoggedIn(req) {
  const t = tokenFrom(req);
  if (!t) return false;
  try { jwt.verify(t, JWT_SECRET); return true; } catch (e) { return false; }
}
const mapDataLimit = security.anonLimiter({ windowMs: 60 * 60 * 1000, max: 400, isLoggedIn });
app.use('/api/osm/status', requireAuth, (req, res, next) => isAdmin(req) ? next() : res.status(403).json({ error: 'Jen pro admina.' }));   // spouští dotazy na cizí servery
app.use('/api/osm', mapDataLimit);
app.use('/api/region', mapDataLimit);
app.use('/api/routes/:id/osm', mapDataLimit);
app.use('/api/routes/:id/terrain', mapDataLimit);

// ---------------------------------------------------------------
// Roadbook (v2.0) – samostatný modul s vlastní tabulkou a endpointy /api/roadbooks/...
// ---------------------------------------------------------------
try {
  require('./points-api').mount(app, { pool, requireAuth, optionalAuth, isAdmin, atLeast });
} catch (e) {
  console.error('Body: modul se nepodařilo připojit:', e);
}
try {
  require('./trasy-api').mount(app, { pool, requireAuth, optionalAuth, isAdmin, atLeast });
} catch (e) {
  console.error('Trasy: modul se nepodařilo připojit:', e);
}
try {
  require('./merch-api').mount(app, { pool, requireAuth, isAdmin });
} catch (e) {
  console.error('Merch: modul se nepodařilo připojit:', e);
}
require('./roadbook-api').mount(app, { pool, requireAuth, optionalAuth, canEdit });
// Admin (v2.5) – archiv smazaných tras a statistiky projetí tras
require('./admin-api').mount(app, { pool, requireAuth, isAdmin, atLeast });
// Profil jezdce a hlášení chyb (v4.3) – samostatný modul; kdyby selhal, zbytek serveru běží dál
try {
  require('./profile-api').mount(app, { pool, requireAuth, optionalAuth, isAdmin });
} catch (e) {
  console.error('Profil/chyby: modul se nepodařilo připojit:', e);
}
// Aktuality v Komunitě (v4.64)
try {
  require('./posts-api').mount(app, { pool, requireAuth, optionalAuth, isAdmin, atLeast });
} catch (e) {
  console.error('Články: modul se nepodařilo připojit:', e);
}
// Hlášení problémů na trase (v5.68)
try {
  require('./issues-api').mount(app, { pool, requireAuth, optionalAuth, isAdmin, atLeast });
} catch (e) {
  console.error('Hlášení problémů: modul se nepodařilo připojit:', e);
}
// Lidé – oblasti působnosti členů na mapě (v5.109)
try {
  require('./people-api').mount(app, { pool, requireAuth });
} catch (e) {
  console.error('Lidé: modul se nepodařilo připojit:', e);
}
// Místa v Komunitě (v4.70)
try {
  require('./places-api').mount(app, { pool, requireAuth, atLeast });
} catch (e) {
  console.error('Místa: modul se nepodařilo připojit:', e);
}
// Akce v Komunitě (v4.69)
try {
  require('./events-api').mount(app, { pool, requireAuth, optionalAuth, atLeast });
} catch (e) {
  console.error('Akce: modul se nepodařilo připojit:', e);
}
// Zprávy a upozornění (v5.48)
try {
  require('./messages-api').mount(app, { pool, requireAuth });
} catch (e) {
  console.error('Zprávy: modul se nepodařilo připojit:', e);
}
// Skupinový chat v Komunitě (v4.63)
try {
  require('./chat-api').mount(app, { pool, requireAuth, isAdmin, atLeast });
} catch (e) {
  console.error('Chat: modul se nepodařilo připojit:', e);
}
// Záloha a obnova databáze (v4.16) – jen admin
try {
  require('./backup-api').mount(app, { pool, requireAuth, isAdmin });
} catch (e) {
  console.error('Záloha: modul se nepodařilo připojit:', e);
}
// CHKO a benzínky pro celou oblast (v4.12) – server je drží pro všechny a obnovuje jednou za týden
try {
  require('./region-api').mount(app, { pool });
} catch (e) {
  console.error('Region: modul se nepodařilo připojit:', e);
}
// Výšky k trasám bez nadmořské výšky (v4.49)
try {
  require('./elevation').mount(app, { pool });
} catch (e) {
  console.error('Výšky: modul se nepodařilo připojit:', e);
}
// Povrch tras, brody a závory z OpenStreetMap (v4.35)
try {
  require('./osm-api').mount(app, { pool });
} catch (e) {
  console.error('OSM: modul se nepodařilo připojit:', e);
}

// ---------------------------------------------------------------
// Handlery pro API chybějící cesty & statické soubory
// ---------------------------------------------------------------
app.use('/api', (req, res) => res.status(404).json({ error: 'Neznámý endpoint.' }));

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError || err) {
    return res.status(400).json({ error: 'Soubor se nepodařilo zpracovat (možná je moc velký).' });
  }
  next(err);
});

initDb()
  .then(() => {
    app.listen(PORT, () => console.log(`CendurOFF backend běží na portu ${PORT}`));
  })
  .catch(err => {
    console.error('Nepodařilo se připojit k databázi:', err);
    process.exit(1);
  });
