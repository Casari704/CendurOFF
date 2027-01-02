-- 005_race_repeat – jezdec může závod jet víckrát, počítá se nejlepší pokus. Opakování vypíná admin u závodu, výchozí je zapnuto.
ALTER TABLE races ADD COLUMN IF NOT EXISTS allow_repeat BOOLEAN NOT NULL DEFAULT true;
-- dřív jedna jízda na přihlášení; teď jich může být víc, ale rozjetá jen jedna
ALTER TABLE race_rides DROP CONSTRAINT IF EXISTS race_rides_entry_id_key;
CREATE INDEX IF NOT EXISTS idx_race_rides_entry ON race_rides(entry_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_race_rides_running ON race_rides(entry_id) WHERE finished_at IS NULL;
