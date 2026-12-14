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
test('merch: body a kategorie', () => {
  const { sanitizeCats } = require('../merch-api');
  assert.strictEqual(sanitize([Object.assign({}, base, { points:'500' })])[0].points, 500);
  assert.strictEqual(sanitize([Object.assign({}, base, { points:-5 })])[0].points, 0);
  const c = sanitizeCats({ cenduroff:{ title:' Nový ', intro:'x' }, hack:{ title:'a' }, ochranari:{ title:'' } });
  assert.deepStrictEqual(c, { cenduroff:{ title:'Nový', intro:'x' } });
});

test('složka smí být vnořená, předpona merch/ se odstraní, ../ ne', () => {
  assert.strictEqual(sanitize([Object.assign({}, base, { folder:'cenduroff/gold' })])[0].folder, 'cenduroff/gold');
  assert.strictEqual(sanitize([Object.assign({}, base, { folder:'/cenduroff/' })])[0].folder, 'cenduroff');
  assert.strictEqual(sanitize([Object.assign({}, base, { folder:'merch/ochranari' })])[0].folder, 'ochranari');
  assert.strictEqual(sanitize([Object.assign({}, base, { folder:'public/img/merch/cenduroff/gold' })])[0].folder, 'cenduroff/gold');
  assert.throws(() => sanitize([Object.assign({}, base, { folder:'a/../b' })]));
});
