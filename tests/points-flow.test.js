// Tok bodů na jednoduché „databázi“ v paměti: start + zpětné body, stažení, slot, odměna, strop, vrácení odměny.
const test = require('node:test');
const assert = require('node:assert');
const points = require('../points-api');

function makeEnv() {
  const db = { cfg: {}, ledger: [], dl: [], users: { 1: { id: 1, role: 'user', is_approved: true, created_at: new Date('2020-01-01'), extra_slots: 0 }, 2: { id: 2, role: 'admin', is_approved: true, created_at: new Date('2020-01-01'), extra_slots: 0 } },
    routes: { 10: { id: 10, owner_id: 2, scope: 'online' }, 11: { id: 11, owner_id: 1, scope: 'online' }, 12: { id: 12, owner_id: 2, scope: 'personal' } }, seq: 1 };
  const pool = { async query(sql, p = []) {
    sql = sql.replace(/\s+/g, ' ').trim();
    if (/^CREATE/.test(sql)) return { rows: [] };
    if (/SELECT key, value FROM points_config/.test(sql)) return { rows: Object.entries(db.cfg).map(([key, value]) => ({ key, value })) };
    if (/SELECT value FROM points_config WHERE key='launch_at'/.test(sql)) return { rows: db.cfg.launch_at ? [{ value: db.cfg.launch_at }] : [] };
    if (/INSERT INTO points_config/.test(sql)) { db.cfg[p.length === 1 ? 'launch_at' : p[0]] = p[p.length - 1]; return { rows: [] }; }
    if (/FROM users WHERE id = \$1/.test(sql)) return { rows: db.users[p[0]] ? [db.users[p[0]]] : [] };
    if (/COALESCE\(SUM\(amount\),0\)::int AS b FROM points_ledger/.test(sql)) return { rows: [{ b: db.ledger.filter(l => l.user_id === p[0]).reduce((s, l) => s + l.amount, 0) }] };
    if (/SELECT 1 FROM points_ledger WHERE user_id=\$1 AND source='start'/.test(sql)) return { rows: db.ledger.filter(l => l.user_id === p[0] && l.source === 'start').length ? [{}] : [] };
    if (/INSERT INTO points_ledger/.test(sql)) {
      const [user_id, amount, source, note, ref] = p;
      if (ref != null && db.ledger.some(l => l.user_id === user_id && l.source === source && l.ref === ref)) { const e = new Error('dup'); e.code = '23505'; throw e; }
      db.ledger.push({ user_id, amount, source, note, ref }); return { rows: [] };
    }
    if (/SELECT COALESCE\(SUM\(amount\),0\)::int s FROM points_ledger/.test(sql)) return { rows: [{ s: db.ledger.filter(l => l.user_id === p[0] && l.amount > 0 && l.source.startsWith('earn_')).reduce((s, l) => s + l.amount, 0) }] };
    if (/SELECT amount, source, note, created_at FROM points_ledger/.test(sql)) return { rows: db.ledger.filter(l => l.user_id === p[0]).slice(-20) };
    if (/COUNT\(\*\)::int n/.test(sql)) return { rows: [{ n: 0 }] };
    if (/SELECT id, name, distance_km FROM routes WHERE owner_id=\$1 AND scope='personal'/.test(sql)) return { rows: [] };
    if (/FROM route_downloads/.test(sql) && /SELECT/.test(sql)) return { rows: db.dl.filter(d => d.user_id === p[0] && p[1].includes(d.route_id)).map(d => ({ route_id: d.route_id })) };
    if (/INSERT INTO route_downloads/.test(sql)) { db.dl.push({ user_id: p[0], route_id: p[1] }); return { rows: [] }; }
    if (/FROM routes WHERE id = ANY/.test(sql)) return { rows: p[0].map(i => db.routes[i]).filter(Boolean) };
    if (/UPDATE users SET extra_slots = extra_slots \+ 1/.test(sql)) { db.users[p[0]].extra_slots++; return { rows: [] }; }
    if (/SELECT user_id, amount FROM points_ledger WHERE source='earn_route'/.test(sql)) { const r = db.ledger.find(l => l.source === 'earn_route' && l.ref === p[0]); return { rows: r ? [r] : [] }; }
    throw new Error('Neznámý dotaz: ' + sql.slice(0, 90));
  } };
  const handlers = {};
  const app = { locals: {}, get: (u, ...h) => handlers['GET ' + u] = h, post: (u, ...h) => handlers['POST ' + u] = h, put: (u, ...h) => handlers['PUT ' + u] = h };
  points.mount(app, { pool, requireAuth: (q, s, n) => n(), optionalAuth: (q, s, n) => n(), isAdmin: () => false, atLeast: () => false });
  async function call(method, url, user, body) {
    const h = handlers[method + ' ' + url]; const req = { user, body: body || {}, params: {} };
    return new Promise(resolve => { const res = { status(c) { this.code = c; return this; }, json(d) { resolve({ code: this.code || 200, data: d }); } };
      let i = 0; const next = () => { const f = h[i++]; if (f.length >= 3) f(req, res, next); else Promise.resolve(f(req, res)); }; next(); });
  }
  return { db, app, call };
}

test('start 30 b + zpětné body jen jednou, stažení cizí trasy 10 b a podruhé zdarma', async () => {
  const { db, call } = makeEnv();
  const u = { id: 1, role: 'user' };
  let r = await call('GET', '/api/points/me', u);
  assert.strictEqual(r.data.balance, 30);
  r = await call('GET', '/api/points/me', u);
  assert.strictEqual(r.data.balance, 30);
  r = await call('POST', '/api/points/download', u, { routeIds: [10] });
  assert.strictEqual(r.data.charged, 10); assert.strictEqual(r.data.balance, 20);
  r = await call('POST', '/api/points/download', u, { routeIds: [10] });
  assert.strictEqual(r.data.charged, 0);
  r = await call('POST', '/api/points/download', u, { routeIds: [11] });   // vlastní
  assert.strictEqual(r.data.charged, 0);
  r = await call('POST', '/api/points/download', u, { routeIds: [12] });   // cizí osobní
  assert.strictEqual(r.data.charged, 0);
  assert.strictEqual(db.dl.length, 1);
});

test('málo bodů = 402 a nic se neúčtuje; slot stojí 30 b', async () => {
  const { call, db } = makeEnv();
  const u = { id: 1, role: 'user' };
  await call('GET', '/api/points/me', u);
  db.ledger.push({ user_id: 1, amount: -25, source: 'admin', note: 'x', ref: null });
  let r = await call('POST', '/api/points/download', u, { routeIds: [10] });
  assert.strictEqual(r.code, 402);
  r = await call('POST', '/api/points/slot', u);
  assert.strictEqual(r.code, 402);
  db.ledger.push({ user_id: 1, amount: 100, source: 'admin', note: 'x', ref: null });
  r = await call('POST', '/api/points/slot', u);
  assert.strictEqual(r.data.slots.extra, 1);
  assert.strictEqual(r.data.balance, 75);
});

test('admin se počítá jako ostatní (platí i sbírá); odměna má denní strop a vrací se při smazání', async () => {
  const { call, app, db } = makeEnv();
  let r = await call('POST', '/api/points/download', { id: 2, role: 'admin' }, { routeIds: [11] });
  assert.strictEqual(r.data.charged, 10);
  assert.strictEqual(await app.locals.points.award(2, 'route', null, 'x', 'r1'), 30);
  assert.strictEqual(await app.locals.points.award(1, 'route', null, 'x', 'route77'), 30);
  assert.strictEqual(await app.locals.points.award(1, 'route', null, 'x', 'route77'), 0);   // stejná trasa podruhé nic
  assert.strictEqual(await app.locals.points.award(1, 'event', 90, 'x', 'e1'), 70);        // strop 100 / den
  await app.locals.points.clawback(77);
  assert.strictEqual(db.ledger.filter(l => l.source === 'clawback')[0].amount, -30);
});

test('hodnost +100 a odznak +150 jsou jednorázové a mimo denní strop', async () => {
  const { call, app } = makeEnv();
  await call('GET', '/api/points/me', { id: 1, role: 'user' });
  assert.strictEqual(await app.locals.points.award(1, 'event', 100, 'x', 'e1'), 100);      // strop vyčerpán
  assert.strictEqual(await app.locals.points.award(1, 'rank', null, 'h', 'rank:rank:10'), 100);
  assert.strictEqual(await app.locals.points.award(1, 'rank', null, 'h', 'rank:rank:10'), 0); // podruhé nic
  assert.strictEqual(await app.locals.points.award(1, 'badge', null, 'o', 'badge:stopar'), 150);
});
