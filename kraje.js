// ---------------------------------------------------------------
// CendurOFF – v kterých krajích trasa leží (v5.146)
// Hranice krajů: © ČÚZK, INSPIRE – Územní správní jednotky (CC BY 4.0), zjednodušené na ~300 m (kraje-data.json,
// zdroj: github.com/siwekm/czech-geojson). Hranice jsou přibližné, u samé hranice kraje se může lišit pár set metrů.
// regionsFor(points) -> pole kódů krajů (např. ['CZ71','CZ72']); trasa mimo ČR vrací [].
// Trasa patří do kraje, pokud v něm leží aspoň 2 vzorkované body (cca 400 m trasy) – drobný šum u hranice se nepočítá.
// ---------------------------------------------------------------
const DATA = require('./kraje-data.json');

const KRAJE = {};
DATA.forEach(k => { KRAJE[k.code] = k.name; });

// předpočítané obálky pro rychlé vyloučení
const SHAPES = DATA.map(k => {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  k.polys.forEach(p => p[0].forEach(([x, y]) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }));
  return { code: k.code, polys: k.polys, box: [x0, y0, x1, y1] };
});

function inRing(x, y, ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
// kraj bodu [lat, lon] nebo null (mimo ČR)
function regionAt(lat, lon) {
  for (const s of SHAPES) {
    if (lon < s.box[0] || lon > s.box[2] || lat < s.box[1] || lat > s.box[3]) continue;
    for (const p of s.polys) if (inRing(lon, lat, p[0]) && !p.slice(1).some(h => inRing(lon, lat, h))) return s.code;
  }
  return null;
}
function regionsFor(points) {
  if (!Array.isArray(points) || !points.length) return [];
  const step = Math.max(1, Math.floor(points.length / 400));
  const count = {}; let n = 0;
  for (let i = 0; i < points.length; i += step) {
    const p = points[i]; if (!p || !isFinite(p[0]) || !isFinite(p[1])) continue;
    n++; const c = regionAt(p[0], p[1]); if (c) count[c] = (count[c] || 0) + 1;
  }
  const need = n < 20 ? 1 : 2;
  return Object.keys(count).filter(c => count[c] >= need).sort();
}

module.exports = { KRAJE, regionAt, regionsFor };
