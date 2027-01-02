-- 003_races – Závody (Orientační závod a Trasa) a jezdci přihlášení do závodu.
-- Migrace jen přidává; dosavadním účtům nic nemění (výchozí hodnoty).

-- token_version: po první změně dočasného hesla/kódu se zvýší a starší přihlášení k účtu přestanou platit
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
-- import_pending: účet založený z tabulky závodníků, ke kterému si majitel ještě nenastavil vlastní heslo
ALTER TABLE users ADD COLUMN IF NOT EXISTS import_pending BOOLEAN NOT NULL DEFAULT false;
-- kdy byl naposledy vytvořen jednorázový kód (samotný kód se neukládá, jen jeho otisk v password_hash)
ALTER TABLE users ADD COLUMN IF NOT EXISTS import_code_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS races (
  id SERIAL PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE RESTRICT,   -- akci se závodem nejde smazat
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('orientacni', 'trasa')),
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'open', 'closed', 'confirmed')),
  timed BOOLEAN NOT NULL DEFAULT false,                                 -- pořadí podle času (jen Trasa)
  min_percent INTEGER NOT NULL DEFAULT 80 CHECK (min_percent BETWEEN 1 AND 100),
  route_id INTEGER REFERENCES routes(id) ON DELETE SET NULL,
  route_name TEXT,                                                      -- kopie trasy z okamžiku otevření: pozdější
  route_points JSONB,                                                   -- úprava nebo smazání trasy závod nezmění
  route_km REAL,
  join_code TEXT,                                                       -- kód pro vlastní přihlášení; NULL = kdokoli se schváleným účtem
  live_public BOOLEAN NOT NULL DEFAULT false,                           -- mapu jezdců vidí i nepřihlášení
  final JSONB,                                                          -- potvrzené výsledky
  opened_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_races_event ON races(event_id);

CREATE TABLE IF NOT EXISTS race_points (
  id SERIAL PRIMARY KEY,
  race_id INTEGER NOT NULL REFERENCES races(id) ON DELETE CASCADE,
  no INTEGER NOT NULL CHECK (no > 0),
  name TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  radius_m INTEGER NOT NULL DEFAULT 35 CHECK (radius_m BETWEEN 10 AND 500),
  UNIQUE (race_id, no)
);

CREATE TABLE IF NOT EXISTS race_entries (
  id SERIAL PRIMARY KEY,
  race_id INTEGER NOT NULL REFERENCES races(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,   -- po smazání účtu zůstane jen startovní číslo
  start_no INTEGER CHECK (start_no > 0),
  full_name TEXT,                                            -- vidí jen admin
  bike TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (race_id, user_id),
  CONSTRAINT uq_race_entries_no UNIQUE (race_id, start_no) DEFERRABLE INITIALLY DEFERRED   -- prohození dvou čísel v jedné tabulce
);
CREATE INDEX IF NOT EXISTS idx_race_entries_user ON race_entries(user_id);

-- jízda jezdce v závodě (jedna na přihlášení)
CREATE TABLE IF NOT EXISTS race_rides (
  id SERIAL PRIMARY KEY,
  entry_id INTEGER NOT NULL UNIQUE REFERENCES race_entries(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  consent_at TIMESTAMPTZ NOT NULL DEFAULT now(),   -- souhlas s pravidly a se sdílením polohy
  device TEXT NOT NULL,                            -- telefon, který právě zaznamenává
  device_since TIMESTAMPTZ NOT NULL DEFAULT now(),
  rev INTEGER NOT NULL DEFAULT 0,                  -- zvýší se s každou přijatou dávkou stopy…
  result_rev INTEGER NOT NULL DEFAULT -1,          -- …a result platí pro tuhle verzi
  result JSONB,
  fixes JSONB NOT NULL DEFAULT '{}',               -- opravy admina: { add:[čísla], remove:[čísla], out, accepted }
  track_deleted_at TIMESTAMPTZ
);
-- podrobná stopa po dávkách; maže se měsíc po akci a nepatří do zálohy
CREATE TABLE IF NOT EXISTS race_track (
  ride_id INTEGER NOT NULL REFERENCES race_rides(id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  seq BIGINT NOT NULL,
  t0 BIGINT NOT NULL,
  t1 BIGINT NOT NULL,
  pts JSONB NOT NULL,                              -- [[čas ms, lat, lon, přesnost m], …]
  PRIMARY KEY (ride_id, device, seq)               -- opakovaně poslaná dávka se neuloží dvakrát
);
CREATE INDEX IF NOT EXISTS idx_race_track_time ON race_track(ride_id, t0);
-- deník: kdo, kdy a proč změnil výsledek nebo stav závodu
CREATE TABLE IF NOT EXISTS race_log (
  id SERIAL PRIMARY KEY,
  race_id INTEGER NOT NULL REFERENCES races(id) ON DELETE CASCADE,
  entry_id INTEGER REFERENCES race_entries(id) ON DELETE SET NULL,
  start_no INTEGER,
  kind TEXT NOT NULL,
  point_no INTEGER,
  reason TEXT,
  by_user INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_race_log_race ON race_log(race_id, id);
