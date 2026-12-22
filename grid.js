// ---------------------------------------------------------------
// CendurOFF – automatické číslování Cenduro a Offroad tras podle sítě (v5.290)
//
// Značka „O4/11“ = O + vodorovná čára POD trasou / svislá čára VLEVO od trasy,
// tedy čtverec nad vodorovnou čárou 4 a napravo od svislé čáry 11.
// Svislé čáry 1–13 (liché) jdou od západu na východ, vodorovné 2–8 (sudé) od jihu na sever.
// Polohy čar musí být stejné jako v public/grid-layer.js (hlídá to tests/grid.test.js).
//
// Trasa přes víc čtverců dostane ten, ve kterém vede nejvíc kilometrů. Trasa mimo síť značku nemá.
// Transportní trasy a spojnice (T, TCT, TET, TPT, TST, S, C + číslo) se nečíslují, ty pojmenovává admin.
// ---------------------------------------------------------------
const GRID = { lon0: 12.6, dlon: 1.0, vCount: 7, lats: [49.0, 49.5, 50.0, 50.5], north: 51.2, east: 19.6 };

// čtverec bodu: '4/11', nebo null mimo síť
function cellAt(lat, lon) {
  if (!(lat >= GRID.lats[0] && lat < GRID.north && lon >= GRID.lon0 && lon < GRID.east)) return null;
  let j = 0;
  while (j + 1 < GRID.lats.length && lat >= GRID.lats[j + 1]) j++;
  const i = Math.min(GRID.vCount - 1, Math.floor((lon - GRID.lon0) / GRID.dlon + 1e-9));
  return (2 + 2 * j) + '/' + (1 + 2 * i);
}

// čtverec trasy = kde vede nejvíc kilometrů; '' když je většina trasy mimo síť
function cellOf(points) {
  const pts = (Array.isArray(points) ? points : []).filter(p => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])));
  const km = new Map();
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1].map(Number), b = pts[i].map(Number);
    const dy = (b[0] - a[0]) * 111.32, dx = (b[1] - a[1]) * 111.32 * Math.cos((a[0] + b[0]) / 2 * Math.PI / 180);
    const d = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(d / 0.5));   // dlouhé rovné úseky po půl kilometru, ať se dělí na čáře
    for (let s = 0; s < n; s++) {
      const t = (s + 0.5) / n, c = cellAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) || '';
      km.set(c, (km.get(c) || 0) + d / n);
    }
  }
  let best = '', max = 0;
  for (const [c, v] of km) if (v > max) { max = v; best = c; }
  return best;
}

const O_CODE = /^O\s*\d{1,2}\s*\/\s*\d{1,2}(?:\s*-\s*\d{1,2}(?=\s|$))?(?=[\s\-–:]|$)\s*(?:[-–:]\s*)?/i;   // „O4/11 “, „O 4/11-2 “, „O4/11 - “
const NET_CODE = /^(?:TCT|TET|TPT|TST|T|S|C)\s*(?:PL\s*)?\d/i;
const stripCode = name => String(name || '').trim().replace(O_CODE, '').trim();

// název se správnou značkou podle typu trasy a čtverce
function codedName(name, type, cell) {
  const full = String(name || '').trim();
  if (NET_CODE.test(full)) return full;
  const base = stripCode(full);
  if (type === 'transport' || !cell) return base || full;
  return ('O' + cell + ' ' + base).trim();
}

// doplní značku trasám, které ještě nemají spočítaný čtverec (grid_code IS NULL): po nasazení jednou všechny
async function fillCodes(pool) {
  const ids = (await pool.query('SELECT id FROM routes WHERE grid_code IS NULL ORDER BY id')).rows;
  let renamed = 0;
  for (const { id } of ids) {
    const r = (await pool.query('SELECT name, route_type, points FROM routes WHERE id = $1', [id])).rows[0];
    if (!r) continue;
    const cell = cellOf(r.points), name = codedName(r.name, r.route_type || 'offroad', cell);
    const u = await pool.query('UPDATE routes SET grid_code = $1, name = $2 WHERE id = $3 AND name = $4 AND grid_code IS NULL', [cell, name, id, r.name]);
    if (u.rowCount && name !== r.name) { renamed++; console.log('Číslování tras: #' + id + ' „' + r.name + '“ → „' + name + '“'); }
  }
  return { checked: ids.length, renamed };
}

module.exports = { GRID, cellAt, cellOf, stripCode, codedName, fillCodes };
