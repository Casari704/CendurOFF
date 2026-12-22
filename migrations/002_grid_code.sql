-- v5.290: čtverec sítě, ve kterém trasa vede ('4/11'; '' = mimo síť; NULL = ještě nespočítáno, doplní grid.js po startu serveru)
ALTER TABLE routes ADD COLUMN IF NOT EXISTS grid_code TEXT;
