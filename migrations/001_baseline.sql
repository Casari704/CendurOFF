-- 001_baseline – výchozí struktura databáze CendurOFF (web v5.184)
--
-- Vznikla mechanicky: záznam všech příkazů, které do v5.184 posílal server.js a moduly *-api.js
-- při startu a při prvním použití (CREATE TABLE IF NOT EXISTS, ALTER … IF NOT EXISTS, jednorázové
-- úpravy dat). Všechno je idempotentní – na ostré databázi, která už tuhle strukturu má, nic nezmění,
-- na prázdné ji celou založí. Tenhle soubor se už NIKDY nemění; další změny = nová migrace 002_…

-- ============================================================
-- server.js
-- ============================================================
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

-- (dřív v initDb) starší databáze bez sloupce is_approved: přidat a dosavadní účty schválit
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'is_approved') THEN
    ALTER TABLE users ADD COLUMN is_approved BOOLEAN NOT NULL DEFAULT false;
    UPDATE users SET is_approved = true;
  END IF;
END
$$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user';
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_requested_at TIMESTAMPTZ;
UPDATE users SET role = 'user' WHERE role = 'reporter';
ALTER TABLE users DROP COLUMN IF EXISTS can_report;
CREATE TABLE IF NOT EXISTS user_logins (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_user_logins_user ON user_logins(user_id, created_at);
ALTER TABLE routes ADD COLUMN IF NOT EXISTS gpx_updated_at TIMESTAMPTZ;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS route_type TEXT NOT NULL DEFAULT 'offroad';
ALTER TABLE routes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS deleted_by INTEGER;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS user_id INTEGER;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS description_by INTEGER;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'online';
ALTER TABLE users ADD COLUMN IF NOT EXISTS extra_slots INTEGER NOT NULL DEFAULT 0;

-- ============================================================
-- points-api.js
-- ============================================================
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

-- ============================================================
-- trasy-api.js
-- ============================================================
ALTER TABLE photos ADD COLUMN IF NOT EXISTS thumb TEXT;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS lon DOUBLE PRECISION;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS regions TEXT[];
ALTER TABLE routes ADD COLUMN IF NOT EXISTS regions_at TIMESTAMPTZ;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS shape TEXT;

-- ============================================================
-- merch-api.js
-- ============================================================
CREATE TABLE IF NOT EXISTS merch_store (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());

-- ============================================================
-- roadbook-api.js
-- ============================================================
CREATE TABLE IF NOT EXISTS roadbooks (
  id SERIAL PRIMARY KEY,
  route_id INTEGER NOT NULL UNIQUE REFERENCES routes(id) ON DELETE CASCADE,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  data JSONB NOT NULL,
  route_fp TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- admin-api.js
-- ============================================================
CREATE TABLE IF NOT EXISTS route_rides (
  id SERIAL PRIMARY KEY,
  route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coverage REAL,
  source TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_route_rides_route ON route_rides(route_id, created_at);
CREATE INDEX IF NOT EXISTS idx_route_rides_user ON route_rides(user_id, route_id, created_at);
CREATE TABLE IF NOT EXISTS user_logins (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_logins_user ON user_logins(user_id, created_at);

-- ============================================================
-- profile-api.js
-- ============================================================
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

-- ============================================================
-- posts-api.js
-- ============================================================
CREATE TABLE IF NOT EXISTS posts (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_posts_kind ON posts(kind, id DESC);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS route_id INTEGER;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS meta JSONB;
CREATE INDEX IF NOT EXISTS idx_posts_route ON posts(route_id) WHERE route_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS post_photos (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL DEFAULT 0,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_post_photos_post ON post_photos(post_id, pos);
CREATE TABLE IF NOT EXISTS post_comments (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_post_comments_post ON post_comments(post_id, id);
DELETE FROM posts WHERE kind = 'fotoreporty';

-- ============================================================
-- issues-api.js
-- ============================================================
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
UPDATE route_issues SET type = 'jine' WHERE type = 'zavada';

-- ============================================================
-- people-api.js
-- ============================================================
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
);

-- ============================================================
-- places-api.js
-- ============================================================
CREATE TABLE IF NOT EXISTS places (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'ostatni',
  locality TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lon DOUBLE PRECISION,
  description TEXT NOT NULL DEFAULT '',
  url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_places_cat ON places(category, id DESC);
UPDATE places SET category = 'ostatni' WHERE category IN ('vyhlidka', 'pamatka');
CREATE INDEX IF NOT EXISTS idx_places_pos ON places(lat, lon);
CREATE TABLE IF NOT EXISTS place_photos (
  id SERIAL PRIMARY KEY,
  place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL DEFAULT 0,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_place_photos_place ON place_photos(place_id, pos);
CREATE TABLE IF NOT EXISTS place_comments (
  id SERIAL PRIMARY KEY,
  place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_place_comments_place ON place_comments(place_id, id);

-- ============================================================
-- events-api.js
-- ============================================================
CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  place TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url TEXT,
  photo_mime TEXT,
  photo BYTEA,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE events ADD COLUMN IF NOT EXISTS date_from DATE;
ALTER TABLE events ADD COLUMN IF NOT EXISTS date_to DATE;
ALTER TABLE events ADD COLUMN IF NOT EXISTS photo_at TIMESTAMPTZ;
ALTER TABLE events ALTER COLUMN starts_at DROP NOT NULL;
UPDATE events SET date_from = (starts_at AT TIME ZONE 'Europe/Prague')::date, date_to = (starts_at AT TIME ZONE 'Europe/Prague')::date WHERE date_from IS NULL AND starts_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_events_from ON events(date_from);
CREATE TABLE IF NOT EXISTS event_photos (
  id SERIAL PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL DEFAULT 0,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_event_photos_event ON event_photos(event_id);
WITH old AS (SELECT id, photo_mime, photo FROM events WHERE photo IS NOT NULL),
ins AS (INSERT INTO event_photos (event_id, pos, mime, data) SELECT id, 0, photo_mime, photo FROM old)
UPDATE events SET photo = NULL, photo_mime = NULL WHERE id IN (SELECT id FROM old);
CREATE TABLE IF NOT EXISTS event_rsvps (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

-- ============================================================
-- messages-api.js
-- ============================================================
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
);

-- ============================================================
-- chat-api.js
-- ============================================================
CREATE TABLE IF NOT EXISTS chat_messages (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- region-api.js
-- ============================================================
CREATE TABLE IF NOT EXISTS region_cache (kind TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());

-- ============================================================
-- osm-api.js
-- ============================================================
CREATE TABLE IF NOT EXISTS route_terrain (route_id INTEGER PRIMARY KEY, hash TEXT NOT NULL, data TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS osm_cell (cell TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS route_osm (route_id INTEGER PRIMARY KEY, hash TEXT NOT NULL, gz BYTEA NOT NULL, bytes INTEGER NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS osm_roads (tile TEXT PRIMARY KEY, gz BYTEA NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
