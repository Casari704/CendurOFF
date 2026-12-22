const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readMigrations, checksum } = require('../db/migrate');

// Proběhlé migrace se nesmí měnit – server by na ostré databázi nenaběhl.
// Tady jsou otisky všech migrací, které už jsou na produkci. Novou migraci sem přidej po nasazení.
const DEPLOYED = {
  1: '9b9c8ec487e7aa0908da4d5b41d0e0ba40ea6d6dd2c8d4fbdde8838ae6d2a47e',   // 001_baseline.sql (v5.185)
  2: '4e02484a79fb6f93ee0b22a647daecb8b244feb7a551b0ebec0a8ae244deb68a'   // 002_grid_code.sql (v5.290)
};

const tmp = files => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
  Object.entries(files).forEach(([n, s]) => fs.writeFileSync(path.join(d, n), s));
  return d;
};

test('nasazené migrace zůstaly beze změny', () => {
  const list = readMigrations();
  for (const [v, sum] of Object.entries(DEPLOYED)) {
    const m = list.find(x => x.version === Number(v));
    assert.ok(m, 'chybí migrace číslo ' + v);
    assert.strictEqual(m.checksum, sum, m.name + ' byla upravena – změnu dej do nové migrace');
  }
});
test('migrace jsou číslované vzestupně bez mezer', () => {
  const list = readMigrations();
  list.forEach((m, i) => assert.strictEqual(m.version, i + 1, 'čekal jsem číslo ' + (i + 1) + ', je ' + m.name));
});
test('kontrolní součet nezávisí na koncích řádků (Windows)', () => {
  assert.strictEqual(checksum('SELECT 1;\nSELECT 2;\n'), checksum('SELECT 1;\r\nSELECT 2;\r\n'));
});
test('riziková migrace se pozná podle -- @risky', () => {
  const d = tmp({ '001_a.sql': 'SELECT 1;', '002_b.sql': '-- @risky\nALTER TABLE x DROP COLUMN y;' });
  const [a, b] = readMigrations(d);
  assert.strictEqual(a.risky, false);
  assert.strictEqual(b.risky, true);
});
test('dvě migrace se stejným číslem se odmítnou', () => {
  assert.throws(() => readMigrations(tmp({ '002_a.sql': '', '002_b.sql': '' })), /stejné číslo/);
});
test('špatný název souboru se odmítne', () => {
  assert.throws(() => readMigrations(tmp({ '2_a.sql': '' })), /špatný název/);
});
