// ---------------------------------------------------------------
// CendurOFF Merch (v5.25) – produkty merche upravitelné adminem přímo na webu
//  GET  /api/merch        → { products: [...] | null }   (null = nic neuloženo, web použije výchozí produkty)
//  PUT  /api/admin/merch  → { products: [...] }          (jen admin; uloží celý seznam najednou)
// Kategorie jsou pevné (CATS), produkty v nich si admin přidává, upravuje, řadí a maže.
// ---------------------------------------------------------------
const CATS = ['mikiny', 'cenduroff', 'ochranari', 'nightride', 'samolepky'];
const SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS merch_store (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());`;

const str = (v, max) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, max);
const IMG_PATH = /^public\/img\/merch\/[^<>"'\\]+$/;

function sanitize(list) {
  if (!Array.isArray(list)) throw new Error('Seznam produktů chybí.');
  if (list.length > 100) throw new Error('Příliš mnoho produktů.');
  const seen = new Set();
  return list.map((p, i) => {
    if (!p || typeof p !== 'object') throw new Error('Neplatný produkt.');
    const id = str(p.id, 40);
    if (!/^[\w-]{1,40}$/.test(id) || seen.has(id)) throw new Error('Neplatné ID produktu.');
    seen.add(id);
    if (!CATS.includes(p.cat)) throw new Error('Neplatná kategorie.');
    const name = str(p.name, 120);
    if (!name) throw new Error('Produkt #' + (i + 1) + ' nemá název.');
    const folder = str(p.folder, 60);
    if (folder && !/^[\w-]+$/.test(folder)) throw new Error('Složka s fotkami smí mít jen písmena, čísla, - a _.');
    const images = (Array.isArray(p.images) ? p.images : []).slice(0, 30).map(x => str(x, 200)).filter(x => IMG_PATH.test(x) && !x.includes('..'));
    const colors = (Array.isArray(p.colors) ? p.colors : []).slice(0, 12).map(c => ({ name: str(c && c.name, 80), hex: /^#[0-9a-f]{6}$/i.test(c && c.hex) ? c.hex : '#1C1C1C' })).filter(c => c.name);
    return {
      id, cat: p.cat, name,
      tag: str(p.tag, 60),
      desc: str(p.desc, 2000),
      bullets: (Array.isArray(p.bullets) ? p.bullets : []).slice(0, 12).map(x => str(x, 200)).filter(Boolean),
      sizes: str(p.sizes, 60),
      colors,
      price: str(p.price, 40),
      folder, images,
    };
  });
}

function mount(app, { pool, requireAuth, isAdmin }) {
  let ready = null;
  const whenReady = (req, res, next) => {
    if (!ready) ready = pool.query(SCHEMA_SQL).catch(err => { ready = null; throw err; });
    ready.then(() => next(), err => { console.error('Merch:', err); res.status(500).json({ error: 'Merch se nepodařilo načíst.' }); });
  };
  const adminOnly = (req, res, next) => isAdmin(req) ? next() : res.status(403).json({ error: 'Jen pro admina.' });

  app.get('/api/merch', whenReady, async (req, res) => {
    try {
      const r = await pool.query(`SELECT value FROM merch_store WHERE key = 'products'`);
      res.set('Cache-Control', 'no-cache');
      res.json({ products: r.rows[0] ? r.rows[0].value : null });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Chyba serveru.' }); }
  });

  app.put('/api/admin/merch', whenReady, requireAuth, adminOnly, async (req, res) => {
    let clean;
    try { clean = sanitize(req.body && req.body.products); } catch (e) { return res.status(400).json({ error: e.message }); }
    try {
      await pool.query(`INSERT INTO merch_store (key, value) VALUES ('products', $1::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify(clean)]);
      res.json({ products: clean });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Uložení se nepovedlo.' }); }
  });
}

module.exports = { mount, sanitize, CATS };
