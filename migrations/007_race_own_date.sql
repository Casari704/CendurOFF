-- 007_race_own_date – závod už nepatří k akci: má vlastní datum, místo a popis. Akce v Komunitě zůstanou, jak jsou.
ALTER TABLE races
  ADD COLUMN IF NOT EXISTS date_from DATE,
  ADD COLUMN IF NOT EXISTS date_to DATE,
  ADD COLUMN IF NOT EXISTS place TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
UPDATE races r SET date_from = e.date_from, date_to = e.date_to, place = e.place FROM events e WHERE e.id = r.event_id AND r.date_from IS NULL;
ALTER TABLE races ALTER COLUMN date_from SET NOT NULL, ALTER COLUMN date_to SET NOT NULL;
ALTER TABLE races DROP COLUMN event_id;
