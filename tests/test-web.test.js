const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const security = require('../security');
const testWeb = require('../test-web');

async function run(env, fn) {
  const app = express(), on = testWeb.mount(app, env);
  app.use(security.originGuard(security.originList({})));
  app.post('/api/x', (req, res) => res.json({ ok: true }));
  const s = await new Promise(r => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  try { await fn('http://127.0.0.1:' + s.address().port, on); } finally { s.closeAllConnections(); s.close(); }
}

test('zkušební kopie: bez TEST_WEB server žádný web nedává', () => run({}, async (u, on) => {
  assert.equal(on, false);
  for (const p of ['/', '/zavod.html', '/public/config.js']) assert.equal((await fetch(u + p)).status, 404);
}));

test('zkušební kopie: web a API na jedné adrese, kód serveru ven nejde', () => run({ TEST_WEB: '1' }, async u => {
  for (const p of ['/', '/zavod.html', '/sw.js', '/public/zavod.js']) assert.equal((await fetch(u + p)).status, 200, p);
  for (const p of ['/server.js', '/package.json', '/migrations/003_races.sql', '/.env', '/public/../server.js', '/public/%2e%2e/server.js']) assert.equal((await fetch(u + p)).status, 404, p);
  const cfg = await (await fetch(u + '/public/config.js')).text();
  assert.ok(cfg.lastIndexOf('CENDUROFF_API_URL = location.origin') > cfg.indexOf('api.cenduroff.cz'));
  const http = require('http'), port = new URL(u).port;
  const post = origin => new Promise((ok, no) => http.request({ port, host: '127.0.0.1', path: '/api/x', method: 'POST', headers: { Host: 'zkouska.up.railway.app', Origin: origin } }, r => { r.resume(); ok(r.statusCode); }).on('error', no).end());
  assert.equal(await post('https://zkouska.up.railway.app'), 200);
  assert.equal(await post('https://cizi.cz'), 403);
}));
