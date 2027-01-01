-- 004_race_signup – nový jezdec s platným kódem závodu nemusí čekat na schválení účtu. Zapíná admin u závodu, výchozí je vypnuto.
ALTER TABLE races ADD COLUMN IF NOT EXISTS code_approves BOOLEAN NOT NULL DEFAULT false;
