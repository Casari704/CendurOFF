const test = require('node:test'); const assert = require('node:assert');
const { safeLink, cleanText } = require('../messages-api');
test('zprávy: odkaz v upozornění jen vnitřní', () => {
  assert.strictEqual(safeLink('index.html?trasa=5'), 'index.html?trasa=5');
  assert.strictEqual(safeLink('https://evil.example/x'), null);
  assert.strictEqual(safeLink('javascript:alert(1)'), null);
  assert.strictEqual(safeLink('//evil.example'), null);
  assert.strictEqual(safeLink('a b'), null);
});
test('zprávy: cleanText ořezává a sjednocuje konce řádků', () => {
  assert.strictEqual(cleanText('  a\r\nb  ', 10), 'a\nb');
  assert.strictEqual(cleanText('x'.repeat(50), 5), 'xxxxx');
});
