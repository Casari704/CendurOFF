// ---------------------------------------------------------------
// CendurOFF – databázové migrace (v5.185)
//
// Struktura databáze se mění VÝHRADNĚ číslovanými soubory ve složce migrations/:
//   migrations/001_baseline.sql, 002_neco.sql, 003_…
// Každá migrace proběhne právě jednou, celá v jedné transakci (buď celá, nebo vůbec).
// Které už proběhly, eviduje tabulka schema_migrations (číslo, název, kontrolní součet, čas).
//
// Pravidla:
//  - Proběhlou migraci nikdy neupravuj. Server pozná změnu podle kontrolního součtu a nenaběhne.
//    Oprava = nová migrace s dalším číslem.
//  - Riziková migrace (maže sloupce/tabulky, přepisuje data) má v souboru řádek
//      -- @risky
//    a neproběhne, dokud v Railway nenastavíš proměnnou MIGRATE_ALLOW_RISKY na její číslo
//    (např. MIGRATE_ALLOW_RISKY=7). Předtím udělej zálohu v admin sekci. Po nasazení proměnnou smaž.
//
// Použití:
//  - server.js volá migrate(pool) při startu, ještě než začne přijímat požadavky;
//    když migrace selže, server nenaběhne (lepší než běžet s napůl změněnou databází)
//  - ručně:  npm run migrate          (spustí čekající migrace)
//            npm run migrate:status   (jen vypíše stav)
// ---------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = path.join(__dirname, '..', 'migrations');
const LOCK_KEY = 7461001;        // pg_advisory_lock – dvě instance serveru nemigrují naráz
const FILE_RE = /^(\d{3,})_([a-z0-9_-]+)\.sql$/i;

// CRLF -> LF, ať součet nezávisí na tom, na jakém systému se soubor uložil
const checksum = sql => crypto.createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');

function readMigrations(dir = DIR) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  const list = [], seen = new Map();
  for (const f of files) {
    if (!f.endsWith('.sql')) continue;
    const m = f.match(FILE_RE);
    if (!m) throw new Error(`Migrace ${f}: špatný název (má být 001_popis.sql)`);
    const version = parseInt(m[1], 10);
    if (seen.has(version)) throw new Error(`Migrace ${f} a ${seen.get(version)} mají stejné číslo ${version}`);
    seen.set(version, f);
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    list.push({ version, name: f, sql, checksum: checksum(sql), risky: /^\s*--\s*@risky\b/m.test(sql) });
  }
  return list.sort((a, b) => a.version - b.version);
}

const TABLE_SQL = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  duration_ms INTEGER
)`;

// Porovná soubory s tabulkou schema_migrations. Nic nemění.
async function plan(client, files) {
  await client.query(TABLE_SQL);
  const rows = (await client.query('SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version')).rows;
  const applied = new Map(rows.map(r => [r.version, r]));
  const changed = files.filter(f => applied.has(f.version) && applied.get(f.version).checksum !== f.checksum);
  const pending = files.filter(f => !applied.has(f.version));
  const unknown = rows.filter(r => !files.some(f => f.version === r.version));   // v DB, ale ne v kódu (starší nasazení)
  return { applied: rows, pending, changed, unknown };
}

async function migrate(pool, opts = {}) {
  const log = opts.log || (m => console.log(m));
  const allowRisky = String(opts.allowRisky != null ? opts.allowRisky : (process.env.MIGRATE_ALLOW_RISKY || ''));
  const files = opts.files || readMigrations(opts.dir);
  const client = await pool.connect();
  let locked = false;
  try {
    await client.query("SET client_min_messages = warning");
    await client.query("SET lock_timeout = '20s'");   // radši selhat, než donekonečna čekat na zámek tabulky
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    locked = true;
    const p = await plan(client, files);
    if (p.changed.length) {
      throw new Error('Už proběhlá migrace byla upravena: ' + p.changed.map(f => f.name).join(', ') +
        '. Proběhlé migrace se nemění – vrať soubor do původní podoby a změnu dej do nové migrace.');
    }
    if (p.unknown.length) log('Migrace: databáze má novější migrace, než zná tenhle kód: ' + p.unknown.map(r => r.name).join(', '));
    if (!p.pending.length) { log('Migrace: databáze je aktuální (' + p.applied.length + ' proběhlých).'); return { ran: [] }; }
    const ran = [];
    for (const m of p.pending) {
      if (m.risky && allowRisky !== String(m.version)) {
        throw new Error(`Migrace ${m.name} je označená jako riziková. Udělej zálohu (admin sekce → Záloha) ` +
          `a pak nastav na Railway proměnnou MIGRATE_ALLOW_RISKY=${m.version}. Po nasazení ji smaž.`);
      }
      const t0 = Date.now();
      for (let attempt = 1; ; attempt++) {
        try {
          await client.query('BEGIN');
          await client.query(m.sql);
          await client.query('INSERT INTO schema_migrations (version, name, checksum, duration_ms) VALUES ($1, $2, $3, $4)',
            [m.version, m.name, m.checksum, Date.now() - t0]);
          await client.query('COMMIT');
          break;
        } catch (e) {
          await client.query('ROLLBACK').catch(() => {});
          // tabulku drží jiné spojení (běžící stará instance při nasazení, záloha…) → chvíli počkat a zkusit znovu
          if (e.code === '55P03' && attempt < (opts.retries || 4)) {
            log(`Migrace: ${m.name} čeká na uvolnění tabulky (pokus ${attempt})…`);
            await new Promise(r => setTimeout(r, opts.retryMs || 5000));
            continue;
          }
          e.message = `Migrace ${m.name} selhala (nic z ní se neuložilo): ${e.message}`;
          throw e;
        }
      }
      log(`Migrace: ${m.name} proběhla (${Date.now() - t0} ms).`);
      ran.push(m.name);
    }
    return { ran };
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    await client.query('RESET lock_timeout; RESET client_min_messages').catch(() => {});   // spojení se vrací do poolu aplikace
    client.release();
  }
}

async function status(pool, opts = {}) {
  const files = opts.files || readMigrations(opts.dir);
  const client = await pool.connect();
  try { return await plan(client, files); } finally { client.release(); }
}

module.exports = { migrate, status, readMigrations, checksum, LOCK_KEY };

// ---- příkazová řádka: node db/migrate.js [status] ----
if (require.main === module) {
  const { Pool } = require('pg');
  const url = process.env.DATABASE_URL;
  if (!url) { console.error('Chybí DATABASE_URL.'); process.exit(1); }
  const pool = new Pool({ connectionString: url, ssl: /sslmode=require/.test(url) || process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false });
  const onlyStatus = process.argv[2] === 'status';
  (onlyStatus ? status(pool).then(p => {
    p.applied.forEach(r => console.log('  hotovo   ' + r.name + '  ' + new Date(r.applied_at).toISOString()));
    p.pending.forEach(f => console.log('  čeká     ' + f.name + (f.risky ? '  (riziková)' : '')));
    p.changed.forEach(f => console.log('  ZMĚNĚNÁ  ' + f.name));
    p.unknown.forEach(r => console.log('  neznámá  ' + r.name));
  }) : migrate(pool))
    .then(() => pool.end())
    .catch(e => { console.error(e.message); pool.end(); process.exit(1); });
}
