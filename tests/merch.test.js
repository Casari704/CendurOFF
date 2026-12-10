const test = require('node:test'); const assert = require('node:assert');
const { sanitize } = require('../merch-api');
const base = { id:'a1', cat:'cenduroff', name:' Triko ', price:'700 kč' };
test('merch sanitize: základ a ořezání', () => {
  const [p] = sanitize([Object.assign({ colors:[{ name:'Černá', hex:'zle' }], images:['public/img/merch/x/a.png','http://evil/x.png','public/img/merch/../a.png'] }, base)]);
  assert.strictEqual(p.name, 'Triko'); assert.strictEqual(p.colors[0].hex, '#1C1C1C'); assert.deepStrictEqual(p.images, ['public/img/merch/x/a.png']);
});
test('merch sanitize: chyby', () => {
  assert.throws(() => sanitize([Object.assign({}, base, { cat:'roleplay' })]));
  assert.throws(() => sanitize([Object.assign({}, base, { name:'  ' })]));
  assert.throws(() => sanitize([base, base]));
  assert.throws(() => sanitize([Object.assign({}, base, { folder:'../x' })]));
  assert.throws(() => sanitize('x'));
});
