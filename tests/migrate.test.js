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
  2: '4e02484a79fb6f93ee0b22a647daecb8b244feb7a551b0ebec0a8ae244deb68a',   // 002_grid_code.sql (v5.290)
  3: '13358ce47ff9825b668244bdcbcd1ce79a51f27465db6869d1ab9c1a9939c2d6',   // 003_races.sql (v5.337)
  4: '68ce7cd11b94f0a453afb5f2214a14ea57e4d31c9e57bbbd63ec780a256a15b1',   // 004_race_signup.sql (v5.337)
  5: '558d6ca6af28dd74660af61f7a8c5f627c0d8dd7f92a35ed0907a04c9f12a83e',   // 005_race_repeat.sql (v5.337)
  6: 'bcb824ec184accf35626d5baf9c6a49a6d0b7b82c6cc0739825d6a181bb45889',   // 006_app_settings.sql (v5.337)
  7: '3347b6e87127c2efd4afc95363ddc31f8ba28b3ce5bd27864c1081852cea3dee',   // 007_race_own_date.sql (v5.337)
  8: '9df250475da4b5a25a158b4a7f4b92922ba5d4efe9fa8ef31168d3254f27247c',   // 008_race_always_timed.sql (v5.337)
  9: 'dff57317026ae113ace8174fd12d56c058ef90fb62e9eb6a09568c2725b9a648'   // 009_race_point_radius.sql (v5.341)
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
