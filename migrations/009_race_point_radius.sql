-- 009_race_point_radius – bod orientačního závodu jde uznat už od 5 m (dřív od 10 m)
ALTER TABLE race_points DROP CONSTRAINT IF EXISTS race_points_radius_m_check;
ALTER TABLE race_points ADD CONSTRAINT race_points_radius_m_check CHECK (radius_m BETWEEN 5 AND 500);
