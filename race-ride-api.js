// ---------------------------------------------------------------
// CendurOFF – Závody: jízda, živá mapa, výsledky a opravy (připojuje races-api.js)
//   POST /api/races/:id/start    – { device, rules:true, location:true, takeover, again } → jízda; stejný telefon dostane tutéž,
//                                  again:true po dokončení založí další pokus (races.allow_repeat), počítá se nejlepší
//   POST /api/races/:id/cancel   – { device } odstoupení: rozjetá jízda se smaže i se stopou, v deníku zůstane jen zmínka
//   POST /api/races/:id/track    – { device, seq, points:[[čas ms, lat, lon, přesnost]] }
//   POST /api/races/:id/finish   – { t, device }
//   GET  /api/races/:id/me       – vlastní výsledek hned, bez zpoždění
//   GET  /api/races/:id/live     – polohy jezdců (ostatním zaokrouhlené a o 5 minut zpožděné, adminovi přesné)
//   GET  /api/races/:id/results  – veřejné pořadí; průběžné výsledky jsou zpožděné stejně jako mapa
//   GET  /api/admin/races/:id/board, /log, /export; GET …/entries/:entry/track; POST …/entries/:entry/fix
//   GET  /api/admin/races/:id/tracks – všichni jezdci i se stopami (vyhodnoceni.html); …/gpx → ZIP všech, …/gpx?entry= → jeden
//   GET  /api/races/:id/my-gpx   – vlastní stopa jezdce
//   PUT  /api/admin/races/:id/live – { public }; …/repeat – { allow }
// Výsledek počítá server ze stopy (public/race-score.js), telefon ukazuje jen odhad.
// ---------------------------------------------------------------
const { score, at, rank } = require('./public/race-score');
const { xlsxBuild, zipBuild } = require('./export-zip');

const DELAY_MS = 5 * 60 * 1000;
const REFRESH_MS = 60 * 1000;      // průběžné výsledky se přepočítají nejvýš jednou za minutu
const MAX_BATCH = 2000;
const KEEP = `interval '1 month'`; // podrobná stopa se smaže měsíc po závodě

function mount(app, { pool, admin, requireAuth, optionalAuth, withRace, moduleOn, fail, idOf, clean }) {
  const ms = d => d ? new Date(d).getTime() : null;
  const expired = async (db, race) => (await db.query(`SELECT 1 FROM races WHERE id = $1 AND date_to + ${KEEP} < now()`, [race.id])).rows[0];
  // jízda, které se požadavek týká: pokus daného telefonu, jinak ta rozjetá, jinak poslední
  const rideOf = async (db, raceId, userId, device) => (await db.query(`SELECT d.*, x.id AS entry FROM race_entries x LEFT JOIN race_rides d ON d.entry_id = x.id WHERE x.race_id = $1 AND x.user_id = $2
    ORDER BY (d.device IS NOT DISTINCT FROM $3::text) DESC, (d.finished_at IS NULL) DESC, d.id DESC LIMIT 1`, [raceId, userId, device || ''])).rows[0];
  const rideOut = d => d && d.id ? { started: ms(d.started_at), finished: ms(d.finished_at), device: d.device } : null;

  // ---------- výpočet ----------
  async function taskOf(race, q = pool) {
    if (race.type === 'trasa') return { route: race.route_points || [], points: [], min_percent: race.min_percent };
    return { points: (await q.query('SELECT no, lat, lon, radius_m AS radius FROM race_points WHERE race_id = $1 ORDER BY no', [race.id])).rows };
  }
  async function compute(ride, task, q = pool) {
    const rows = (await q.query('SELECT pts FROM race_track WHERE ride_id = $1 ORDER BY t0', [ride.id])).rows;
    if (!rows.length && ride.result) return;      // stopa už je smazaná (nebo obnova ze zálohy), výsledek zůstává
    const { now, ...r } = score([].concat(...rows.map(x => x.pts)), task);   // now = rozjeté kolo, to zajímá jen telefon
    await q.query('UPDATE race_rides SET result = $2, result_rev = $3 WHERE id = $1', [ride.id, JSON.stringify(r), ride.rev]);
  }
  const STALE = `SELECT d.id, d.rev, d.result IS NOT NULL AS result FROM race_rides d JOIN race_entries x ON x.id = d.entry_id JOIN races r ON r.id = x.race_id
    WHERE x.race_id = $1 AND (d.rev <> d.result_rev OR (r.type = 'trasa' AND d.rev > 0 AND NOT d.result ? 'loop')) AND d.track_deleted_at IS NULL`;   // bez „loop“ = spočteno před zavedením kol
  const running = new Map();   // závod → { at, p }
  function refresh(race, force) {
    if (!['open', 'closed'].includes(race.state)) return Promise.resolve();
    const last = running.get(race.id);
    if (last && (last.busy || (!force && Date.now() - last.at < REFRESH_MS))) return force && last.busy ? last.p.catch(() => {}).then(() => refresh(race, true)) : last.p;
    const job = { at: Date.now(), busy: true };
    job.p = (async () => {
      const stale = (await pool.query(STALE, [race.id])).rows;
      if (!stale.length) return;
      const task = await taskOf(race);
      for (const d of stale) { await compute(d, task); await new Promise(r => setImmediate(r)); }   // mezi jezdci pustit ostatní požadavky
    })().finally(() => { job.busy = false; });
    running.set(race.id, job);
    return job.p;
  }

  // Pořadí. view: 'admin' = vše čerstvé; číslo přihlášení = čerstvý jen on; null = všichni zpoždění
  async function standings(race, view, q = pool) {
    const total = race.type === 'orientacni' ? (await q.query('SELECT COUNT(*)::int AS n FROM race_points WHERE race_id = $1', [race.id])).rows[0].n : null;
    const list = (await q.query(`SELECT x.id AS entry, x.start_no, u.display_name AS nick, d.id AS ride, d.started_at, d.finished_at, d.result, d.fixes
      FROM race_entries x JOIN race_rides d ON d.entry_id = x.id LEFT JOIN users u ON u.id = x.user_id WHERE x.race_id = $1 ORDER BY d.id`, [race.id])).rows;
    const limit = Date.now() - DELAY_MS, cfg = { type: race.type, timed: race.timed, min_percent: race.min_percent, total };
    const outs = new Set(list.filter(x => x.fixes && x.fixes.out).map(x => x.entry));   // vyřazený je jezdec, ne jen jeden pokus
    const all = rank(list.map(x => {
      const fresh = view === 'admin' || view === x.entry || race.state === 'confirmed', end = ms(x.finished_at);
      const r = (fresh ? x.result : at(x.result, limit)) || { hits: [], percent: race.type === 'trasa' ? 0 : null, km: 0, last: null, flags: [] };
      const riding = race.state === 'open' && (!end || (!fresh && end > limit));
      const fix = x.fixes || {}, hits = new Set(r.hits.map(h => h[0]));
      (fix.add || []).forEach(n => hits.add(n)); (fix.remove || []).forEach(n => hits.delete(n));
      // okruh: čas je nejrychlejší dojeté kolo; když závod nejde opakovat, platí jen první
      const laps = r.laps ? (race.allow_repeat ? r.laps : r.laps.slice(0, 1)).map(l => Math.round((l[1] - l[0]) / 1000)) : null;
      return { entry: x.entry, ride: x.ride, lapTimes: laps, laps: laps ? laps.length : null, startNo: x.start_no, nick: x.nick || null, hits: hits.size, points: [...hits].sort((a, b) => a - b), total, percent: r.percent, km: Math.round(r.km * 100) / 100,
        seconds: laps && laps.length ? Math.min(...laps) : riding || (laps && !fix.accepted) ? null : Math.max(0, Math.round(((end || r.last || ms(x.started_at)) - ms(x.started_at)) / 1000)),
        riding, out: outs.has(x.entry), accepted: !!fix.accepted, started: ms(x.started_at), finished: end, last: r.last, flags: r.flags || [] };
    }), cfg);
    // z pokusů jezdce se počítá nejlepší dokončený; rozjetý jen tehdy, když jiný nemá
    const best = new Map();
    for (const x of all) { const b = best.get(x.entry); if (!b || (b.riding && !(b.laps && b.done) && !x.riding)) best.set(x.entry, x); }
    return rank([...best.values()].map(b => {
      const tries = all.filter(x => x.entry === b.entry).sort((x, y) => x.ride - y.ride);
      return Object.assign(b, { again: !b.riding && tries.some(x => x.riding), tries: tries.map((x, i) => ({ ride: x.ride, n: i + 1, started: x.started, finished: x.finished, km: x.km, hits: x.hits, percent: x.percent, seconds: x.seconds, lapTimes: x.lapTimes, riding: x.riding })) });
    }), cfg);
  }
  const countedOf = async (race, entry, q = pool) => (await standings(race, 'admin', q)).find(x => x.entry === entry) || null;
  // dojel bez všech bodů: výsledek zůstává vidět, ale musí být jasné, proč nemá místo (platí i pro web Cendurka)
  const missing = r => r.total && !r.out && !r.riding && !r.done ? 'nemá všechny body (chybí ' + (r.total - r.hits) + ')' : '';
  const pub = (race, r) => Object.assign({ rank: r.rank, startNo: r.startNo, nick: r.nick, done: r.done, status: r.out ? 'mimo pořadí' : r.riding ? 'na trase' : missing(r) || 'v cíli', km: r.km },
    race.type === 'orientacni' ? { points: r.hits, total: r.total } : { percent: r.percent }, race.type === 'trasa' && race.timed ? { seconds: r.seconds } : {}, r.laps != null ? { laps: r.laps } : {}, r.again ? { again: true } : {});
  const raceBy = async id => (await pool.query('SELECT * FROM races WHERE id = $1', [idOf(id)])).rows[0];

  // ---------- jezdec ----------
  app.post('/api/races/:id/start', requireAuth, (req, res) => withRace(req, res, 'Start se nepovedl, zkus to znovu.', async (db, race) => {
    const b = req.body || {}, device = clean(b.device, 40);
    if (device.length < 8) return { code: 400, error: 'Chybí označení telefonu.' };
    const d = await rideOf(db, race.id, req.user.id);
    if (!d) return { code: 403, error: 'Nejdřív se přihlas do závodu.' };
    if (race.state !== 'open') return { code: 409, error: 'Závod není otevřený.' };
    if (d.finished_at && !(race.allow_repeat && b.again === true)) return { code: 409, error: 'Závod už máš dokončený.' };
    if (d.id && !d.finished_at) {
      if (d.device === device) return { ride: rideOut(d), now: Date.now() };
      if (b.takeover !== true) return { code: 409, error: 'Jízda běží na jiném telefonu.' };
      const t = (await db.query('UPDATE race_rides SET device = $2, device_since = now() WHERE id = $1 RETURNING *', [d.id, device])).rows[0];
      return { ride: rideOut(t), now: Date.now() };
    }
    if (b.rules !== true || b.location !== true) return { code: 400, error: 'Před startem potvrď pravidla i sdílení polohy.' };
    if (!(await moduleOn())) return { code: 409, error: 'Závody jsou teď vypnuté.' };
    if (await expired(db, race)) return { code: 409, error: 'Závod už dávno skončil, odstartovat nejde.' };
    if ((await db.query(`SELECT 1 FROM race_rides WHERE entry_id = $1 AND (fixes->>'out')::boolean LIMIT 1`, [d.entry])).rows[0]) return { code: 409, error: 'Pořadatel tě vyřadil z pořadí, znovu odstartovat nejde.' };
    const other = (await db.query(`SELECT r.title FROM race_rides d JOIN race_entries x ON x.id = d.entry_id JOIN races r ON r.id = x.race_id
      WHERE x.user_id = $1 AND d.finished_at IS NULL AND r.state = 'open'`, [req.user.id])).rows[0];
    if (other) return { code: 409, error: 'Nejdřív dokonči závod „' + other.title + '“.' };
    const t = (await db.query('INSERT INTO race_rides (entry_id, device) VALUES ($1, $2) RETURNING *', [d.entry, device])).rows[0];
    return { ride: rideOut(t), now: Date.now() };
  }));

  // odstoupení: po jízdě nezůstane stopa ani výsledek, dřívější pokusy se nemění
  app.post('/api/races/:id/cancel', requireAuth, (req, res) => withRace(req, res, 'Odstoupení se nepovedlo uložit.', async (db, race) => {
    const device = clean(req.body && req.body.device, 40), d = await rideOf(db, race.id, req.user.id, device);
    if (!d || !d.id || d.finished_at || d.device !== device) return { ok: true };   // už zrušená, nebo se jede na jiném telefonu
    if (!['open', 'closed'].includes(race.state)) return { code: 409, error: 'Výsledky už jsou potvrzené.' };
    if (d.fixes && d.fixes.out) return { code: 409, error: 'Pořadatel tě vyřadil z pořadí, jízda zůstává uložená.' };
    await db.query('DELETE FROM race_rides WHERE id = $1', [d.id]);
    await db.query(`INSERT INTO race_log (race_id, entry_id, start_no, kind, reason, by_user) SELECT $1, id, start_no, 'cancel', $3, $4 FROM race_entries WHERE id = $2`,
      [race.id, d.entry, 'Jízda zrušená po ' + Math.max(0, Math.round((Date.now() - ms(d.started_at)) / 60000)) + ' min', req.user.id]);
    return { ok: true };
  }));

  const num = (v, max) => typeof v === 'number' && Math.abs(v) <= max;
  app.post('/api/races/:id/track', requireAuth, async (req, res) => {
    const b = req.body || {}, device = clean(b.device, 40), seq = Number(b.seq);
    if (device.length < 8 || !Number.isSafeInteger(seq) || seq < 0 || !Array.isArray(b.points) || b.points.length > MAX_BATCH) return res.status(400).json({ error: 'Neplatná dávka stopy.' });
    let db;
    try {
      db = await pool.connect();
      await db.query('BEGIN');
      // sdílený zámek: dávky se navzájem nebrzdí, ale potvrzení výsledků počká, až se uloží
      const race = (await db.query('SELECT id, state, closed_at FROM races WHERE id = $1 FOR SHARE', [idOf(req.params.id)])).rows[0];
      const d = race && await rideOf(db, race.id, req.user.id, device);
      const stop = !d || !d.id ? 'Jízda neexistuje.' : !['open', 'closed'].includes(race.state) ? 'Výsledky už jsou potvrzené.' : d.track_deleted_at ? 'Stopa už je smazaná.' : null;
      if (stop) { await db.query('ROLLBACK'); return res.status(409).json({ error: stop, stop: true, noRide: !d || !d.id }); }
      const from = ms(d.started_at) - 2000;
      const to = Math.min(Date.now() + 60000, ms(race.closed_at) || Infinity, ms(d.finished_at) || Infinity, d.device === device ? Infinity : ms(d.device_since));
      const pts = b.points.filter(p => Array.isArray(p) && num(p[0], 1e14) && num(p[1], 90) && num(p[2], 180) && p[0] >= from && p[0] <= to)
        .map(p => [Math.round(p[0]), p[1], p[2], num(p[3], 1e5) ? Math.round(p[3]) : null]).sort((x, y) => x[0] - y[0]);
      if (pts.length) {
        const ins = await db.query('INSERT INTO race_track (ride_id, device, seq, t0, t1, pts) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING', [d.id, device, seq, pts[0][0], pts[pts.length - 1][0], JSON.stringify(pts)]);
        if (ins.rowCount) await db.query('UPDATE race_rides SET rev = rev + 1 WHERE id = $1', [d.id]);
      }
      await db.query('COMMIT');
      res.json({ ok: true, state: race.state, finished: !!d.finished_at, moved: d.device !== device });
    } catch (e) {
      if (db) await db.query('ROLLBACK').catch(() => {});
      fail(res, e, 'Stopu se nepodařilo uložit.');
    } finally { if (db) db.release(); }
  });

  app.post('/api/races/:id/finish', requireAuth, (req, res) => withRace(req, res, 'Dokončení se nepovedlo uložit.', async (db, race) => {
    const d = await rideOf(db, race.id, req.user.id, clean(req.body && req.body.device, 40)), t = Number(req.body && req.body.t);
    if (!d || !d.id) return { code: 409, error: 'Jízda neexistuje.' };
    if (d.finished_at) return { ride: rideOut(d) };
    if (!['open', 'closed'].includes(race.state)) return { code: 409, error: 'Výsledky už jsou potvrzené.' };
    const end = Math.max(ms(d.started_at), Math.min(Number.isFinite(t) ? t : Date.now(), Date.now(), ms(race.closed_at) || Infinity));
    return { ride: rideOut((await db.query('UPDATE race_rides SET finished_at = $2 WHERE id = $1 RETURNING *', [d.id, new Date(end)])).rows[0]) };
  }));

  app.get('/api/races/:id/me', requireAuth, async (req, res) => {
    try {
      const race = await raceBy(req.params.id), d = race && await rideOf(pool, race.id, req.user.id);
      if (!d) return res.status(404).json({ error: 'V závodě nejsi přihlášený.' });
      if (['open', 'closed'].includes(race.state)) { const old = (await pool.query(STALE + ' AND x.id = $2', [race.id, d.entry])).rows; if (old.length) { const task = await taskOf(race); for (const x of old) await compute(x, task); } }
      const mine = d.id && race.state !== 'draft' ? (await standings(race, d.entry)).find(x => x.entry === d.entry) : null;
      const now = mine && !d.finished_at ? (mine.ride === d.id ? mine.points : ((await pool.query('SELECT result FROM race_rides WHERE id = $1', [d.id])).rows[0].result || { hits: [] }).hits.map(h => h[0])) : null;
      res.set('Cache-Control', 'no-store');
      res.json({ now: Date.now(), state: race.state, ride: rideOut(d), tries: mine ? mine.tries.length : 0, currentHits: now,   // body rozjeté jízdy; result je pokus, který se počítá
        repeat: !!(race.state === 'open' && race.allow_repeat && d.finished_at && !mine.out), result: mine ? Object.assign(pub(race, mine), { hits: mine.points, seconds: mine.seconds, lapTimes: mine.lapTimes }) : null });
    } catch (e) { fail(res, e, 'Výsledek se nepodařilo načíst.'); }
  });

  // ---------- živá mapa ----------
  app.get('/api/races/:id/live', optionalAuth, async (req, res) => {
    try {
      const race = await raceBy(req.params.id);
      if (!race || race.state === 'draft') return res.status(404).json({ error: 'Závod nenalezen.' });
      const me = req.user ? (await pool.query(`SELECT u.role, EXISTS(SELECT 1 FROM race_entries x WHERE x.race_id = $2 AND x.user_id = u.id) AS joined FROM users u WHERE u.id = $1`, [req.user.id, race.id])).rows[0] : null;
      const boss = !!me && ['admin', 'moderator'].includes(me.role);
      if (!boss && !race.live_public && !(me && me.joined)) return res.status(403).json({ error: 'Mapu jezdců vidí jen přihlášení do závodu.' });
      const now = Date.now(), limit = boss ? now + 60000 : now - DELAY_MS;
      const r = race.state !== 'open' ? [] : (await pool.query(`SELECT x.id AS entry, x.start_no, u.display_name AS nick, t.pts FROM race_rides d JOIN race_entries x ON x.id = d.entry_id LEFT JOIN users u ON u.id = x.user_id
        JOIN LATERAL (SELECT pts FROM race_track k WHERE k.ride_id = d.id AND k.t0 <= $2 ORDER BY k.t0 DESC LIMIT 1) t ON true
        WHERE x.race_id = $1 AND d.finished_at IS NULL`, [race.id, limit])).rows;
      const rough = v => Math.round(v * 1000) / 1000;   // asi 100 m
      res.set('Cache-Control', 'no-store');
      res.json({ delayMinutes: boss ? 0 : DELAY_MS / 60000, riders: r.map(x => {
        const p = x.pts.filter(q => q[0] <= limit && (q[3] == null || q[3] <= 80)).pop();
        return p && Object.assign({ startNo: x.start_no, nick: x.nick, lat: boss ? p[1] : rough(p[1]), lon: boss ? p[2] : rough(p[2]), ageSeconds: Math.max(0, Math.round((now - p[0]) / 1000)) }, boss ? { entry: x.entry } : {});
      }).filter(Boolean) });
    } catch (e) { fail(res, e, 'Polohy se nepodařilo načíst.'); }
  });

  // ---------- veřejné výsledky ----------
  app.get('/api/races/:id/results', async (req, res) => {
    try {
      const race = await raceBy(req.params.id);
      if (!race || race.state === 'draft') return res.status(404).json({ error: 'Závod nenalezen.' });
      await refresh(race);
      let rows;
      if (race.state === 'confirmed' && race.final) {
        // potvrzené výsledky jsou uložené napevno, jen přezdívka se bere aktuální (po smazání účtu zmizí)
        const nick = new Map((await pool.query('SELECT x.id, u.display_name AS nick FROM race_entries x LEFT JOIN users u ON u.id = x.user_id WHERE x.race_id = $1', [race.id])).rows.map(x => [x.id, x.nick]));
        rows = race.final.map(({ entry, ...x }) => Object.assign(x, { nick: nick.get(entry) || null }));
      } else rows = (await standings(race, null)).map(x => pub(race, x));
      res.set('Cache-Control', 'public, max-age=30');
      res.json({ id: race.id, title: race.title, type: race.type, timed: race.timed, minPercent: race.type === 'trasa' ? race.min_percent : undefined, state: race.state, final: race.state === 'confirmed', delayMinutes: race.state === 'confirmed' ? 0 : DELAY_MS / 60000, results: rows });
    } catch (e) { fail(res, e, 'Výsledky se nepodařilo načíst.'); }
  });

  // ---------- admin ----------
  async function board(race) {
    await refresh(race, true);
    const done = new Map((await standings(race, 'admin')).map(x => [x.entry, x]));
    return (await pool.query(`SELECT x.id AS entry, x.start_no, x.full_name, x.bike, u.display_name AS nick, u.username AS email FROM race_entries x LEFT JOIN users u ON u.id = x.user_id WHERE x.race_id = $1 ORDER BY x.start_no NULLS LAST, x.id`, [race.id])).rows
      .map(x => Object.assign({ status: 'nevyjel' }, x, done.has(x.entry) ? Object.assign({}, done.get(x.entry), { status: done.get(x.entry).out ? 'mimo pořadí' : done.get(x.entry).riding ? 'na trase' : done.get(x.entry).finished ? 'v cíli' : 'bez Hotovo' }) : {}));
  }
  app.get('/api/admin/races/:id/board', admin, async (req, res) => {
    try {
      const race = await raceBy(req.params.id);
      if (!race) return res.status(404).json({ error: 'Závod nenalezen.' });
      res.set('Cache-Control', 'no-store'); res.json({ now: Date.now(), livePublic: race.live_public, riders: await board(race) });
    } catch (e) { fail(res, e, 'Přehled jezdců se nepodařilo načíst.'); }
  });

  app.get('/api/admin/races/:id/entries/:entry/track', admin, async (req, res) => {
    try {
      const race = await raceBy(req.params.id), c = race && await countedOf(race, idOf(req.params.entry)), d = c && (await pool.query('SELECT * FROM race_rides WHERE id = $1', [c.ride])).rows[0];
      if (!d) return res.json({ track: [], hits: [], flags: [] });
      const pts = [].concat(...(await pool.query('SELECT pts FROM race_track WHERE ride_id = $1 ORDER BY t0', [d.id])).rows.map(x => x.pts)).filter(p => p[3] == null || p[3] <= 80).sort((a, b) => a[0] - b[0]);
      const step = Math.ceil(pts.length / 6000) || 1;
      res.set('Cache-Control', 'no-store');
      res.json({ track: pts.filter((p, i) => i % step === 0 || i === pts.length - 1).map(p => p.slice(0, 3)), hits: d.result ? d.result.hits : [], flags: d.result ? d.result.flags : [], fixes: d.fixes, deleted: !!d.track_deleted_at });
    } catch (e) { fail(res, e, 'Stopu se nepodařilo načíst.'); }
  });

  // ---------- stopy na jednom místě a GPX ----------
  const trackOf = async rideId => [].concat(...(await pool.query('SELECT pts FROM race_track WHERE ride_id = $1 ORDER BY t0', [rideId])).rows.map(x => x.pts)).filter(p => p[3] == null || p[3] <= 80).sort((a, b) => a[0] - b[0]);
  app.get('/api/admin/races/:id/tracks', admin, async (req, res) => {
    try {
      const race = await raceBy(req.params.id);
      if (!race) return res.status(404).json({ error: 'Závod nenalezen.' });
      const points = (await pool.query('SELECT no, name, lat, lon, radius_m AS radius FROM race_points WHERE race_id = $1 ORDER BY no', [race.id])).rows;
      const riders = await board(race);
      const rides = new Map((await pool.query('SELECT d.id, d.entry_id, d.result, d.fixes, d.track_deleted_at FROM race_rides d JOIN race_entries x ON x.id = d.entry_id WHERE x.race_id = $1', [race.id])).rows.map(d => [d.id, d]));
      const most = Math.max(600, Math.min(4000, Math.floor(120000 / Math.max(1, rides.size))));   // celá mapa se musí vejít i do telefonu
      const short = async id => { const pts = await trackOf(id), step = Math.ceil(pts.length / most) || 1; return pts.filter((p, i) => i % step === 0 || i === pts.length - 1).map(p => [p[0], Math.round(p[1] * 1e5) / 1e5, Math.round(p[2] * 1e5) / 1e5]); };
      for (const r of riders) {
        const d = rides.get(r.ride); if (!d) continue;
        Object.assign(r, { track: await short(d.id), hitTimes: d.result ? d.result.hits : [], fixes: d.fixes, deleted: !!d.track_deleted_at });
        for (const x of r.tries) if (x.ride !== r.ride) x.track = await short(x.ride);   // ostatní pokusy jezdce
      }
      res.set('Cache-Control', 'no-store');
      res.json({ now: Date.now(), race: { id: race.id, title: race.title, type: race.type, state: race.state, timed: race.timed, min_percent: race.min_percent, points, route: race.route_points || [] }, riders });
    } catch (e) { fail(res, e, 'Stopy se nepodařilo načíst.'); }
  });
  const gpx = (race, r, pts, points) => {
    const x = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])), name = [r.start_no, r.nick || r.full_name, r.of > 1 ? '(pokus ' + r.n + ')' : ''].filter(Boolean).join(' ');
    return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="CendurOFF" xmlns="http://www.topografix.com/GPX/1/1">\n' + points.map(p => '  <wpt lat="' + p.lat + '" lon="' + p.lon + '"><name>' + x(p.no + '. ' + p.name) + '</name></wpt>\n').join('') +
      '  <trk><name>' + x(race.title + ' – ' + name) + '</name><trkseg>\n' + pts.map(p => '    <trkpt lat="' + p[1] + '" lon="' + p[2] + '"><time>' + new Date(p[0]).toISOString() + '</time></trkpt>\n').join('') + '  </trkseg></trk>\n</gpx>\n';
  };
  const fileName = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'jezdec';
  const sendGpx = (res, name, body) => { res.set({ 'Content-Type': 'application/gpx+xml', 'Content-Disposition': 'attachment; filename="' + name + '.gpx"', 'Cache-Control': 'no-store' }); res.send(body); };
  const ridesOf = (raceId, where, arg) => pool.query(`SELECT d.id, x.id AS entry, x.start_no, x.full_name, u.display_name AS nick, row_number() OVER (PARTITION BY x.id ORDER BY d.id)::int AS n, count(*) OVER (PARTITION BY x.id)::int AS of
    FROM race_rides d JOIN race_entries x ON x.id = d.entry_id LEFT JOIN users u ON u.id = x.user_id WHERE x.race_id = $1 ${where} ORDER BY x.start_no NULLS LAST, x.id, d.id`, arg === undefined ? [raceId] : [raceId, arg]).then(r => r.rows);
  const pointsOf = async race => race.type === 'orientacni' ? (await pool.query('SELECT no, name, lat, lon FROM race_points WHERE race_id = $1 ORDER BY no', [race.id])).rows : [];
  app.get('/api/admin/races/:id/gpx', admin, async (req, res) => {
    try {
      const race = await raceBy(req.params.id);
      if (!race) return res.status(404).json({ error: 'Závod nenalezen.' });
      const points = await pointsOf(race), one = req.query.entry, files = [], ride = one && (idOf(req.query.ride) || ((await countedOf(race, idOf(one))) || {}).ride);   // ride = konkrétní pokus, jinak ten, který se počítá
      for (const r of await ridesOf(race.id, one ? 'AND x.id = $2' : '', one ? idOf(one) : undefined)) {
        if (one && r.id !== ride) continue;
        const pts = await trackOf(r.id); if (!pts.length) continue;
        files.push({ name: fileName([r.start_no ? String(r.start_no).padStart(3, '0') : '', r.nick || r.full_name || 'jezdec-' + r.entry, r.of > 1 ? 'pokus-' + r.n : ''].filter(Boolean).join('-')), data: gpx(race, r, pts, points) });
      }
      if (!files.length) return res.status(404).json({ error: 'Žádná stopa k stažení tu není.' });
      if (one) return sendGpx(res, files[0].name, files[0].data);
      const seen = new Set(); files.forEach((f, i) => { let n = f.name; if (seen.has(n)) n += '-' + (i + 1); seen.add(n); f.name = n + '.gpx'; });
      res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="gpx-' + race.id + '.zip"', 'Cache-Control': 'no-store' });
      res.send(zipBuild(files));
    } catch (e) { fail(res, e, 'GPX se nepodařilo vytvořit.'); }
  });
  app.get('/api/races/:id/my-gpx', requireAuth, async (req, res) => {
    try {
      const race = await raceBy(req.params.id);
      if (!race) return res.status(404).json({ error: 'Závod nenalezen.' });
      const mine = await ridesOf(race.id, 'AND x.user_id = $2', req.user.id), c = mine[0] && await countedOf(race, mine[0].entry), r = c && mine.find(x => x.id === c.ride), pts = r ? await trackOf(r.id) : [];
      if (!pts.length) return res.status(404).json({ error: 'Tvoje stopa tu není.' });
      sendGpx(res, fileName(race.title), gpx(race, r, pts, []));
    } catch (e) { fail(res, e, 'GPX se nepodařilo vytvořit.'); }
  });

  app.post('/api/admin/races/:id/entries/:entry/fix', admin, (req, res) => withRace(req, res, 'Opravu se nepodařilo uložit.', async (db, race) => {
    const b = req.body || {}, reason = clean(b.reason, 300), kind = b.kind, no = Number(b.pointNo);
    if (!['open', 'closed'].includes(race.state)) return { code: 409, error: race.state === 'confirmed' ? 'Výsledky jsou potvrzené. Nejdřív potvrzení zruš.' : 'Závod ještě není otevřený.' };
    if (reason.length < 3) return { code: 400, error: 'Napiš důvod opravy.' };
    const c = await countedOf(race, idOf(req.params.entry), db);   // opravuje se pokus, který se počítá
    const d = c && (await db.query('SELECT d.*, x.start_no FROM race_rides d JOIN race_entries x ON x.id = d.entry_id WHERE d.id = $1 FOR UPDATE OF d', [c.ride])).rows[0];
    if (!d) return { code: 409, error: 'Jezdec ještě nevyjel.' };
    const f = Object.assign({ add: [], remove: [] }, d.fixes), without = (a, n) => a.filter(x => x !== n);
    if (kind === 'add' || kind === 'remove') {
      if (!(await db.query('SELECT 1 FROM race_points WHERE race_id = $1 AND no = $2', [race.id, Number.isInteger(no) ? no : 0])).rows[0]) return { code: 400, error: 'Takový bod v závodě není.' };
      f.add = without(f.add, no); f.remove = without(f.remove, no); f[kind].push(no);
    } else if (kind === 'out' || kind === 'in') f.out = kind === 'out';
    else if ((kind === 'accept' || kind === 'unaccept') && race.type === 'trasa') f.accepted = kind === 'accept';
    else if (kind === 'unfinish' && c.again) return { code: 409, error: 'Jezdec už jede další pokus.' };
    else if (kind === 'unfinish' && race.state === 'open' && d.finished_at) await db.query('UPDATE race_rides SET finished_at = NULL WHERE id = $1', [d.id]);
    else if (kind !== 'reset') return { code: 400, error: 'Neznámá oprava.' };
    if (kind === 'reset') await db.query('DELETE FROM race_rides WHERE entry_id = $1', [d.entry_id]);
    else if (kind === 'in') await db.query(`UPDATE race_rides SET fixes = fixes - 'out' WHERE entry_id = $1`, [d.entry_id]);
    else await db.query('UPDATE race_rides SET fixes = $2 WHERE id = $1', [d.id, JSON.stringify(f)]);
    await db.query('INSERT INTO race_log (race_id, entry_id, start_no, kind, point_no, reason, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [race.id, d.entry_id, d.start_no, kind, kind === 'add' || kind === 'remove' ? no : null, reason, req.user.id]);
    return { ok: true };
  }));

  app.get('/api/admin/races/:id/log', admin, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      res.json((await pool.query(`SELECT l.entry_id AS entry, l.start_no, l.kind, l.point_no, l.reason, l.created_at, u.display_name AS by FROM race_log l LEFT JOIN users u ON u.id = l.by_user WHERE l.race_id = $1 ORDER BY l.id DESC LIMIT 1000`, [idOf(req.params.id)])).rows);
    } catch (e) { fail(res, e, 'Deník se nepodařilo načíst.'); }
  });

  // zveřejnit mapu jde jen před prvním startem: kdo už jede, souhlasil jen se sdílením mezi závodníky
  app.put('/api/admin/races/:id/live', admin, (req, res) => withRace(req, res, 'Nastavení mapy se nepodařilo uložit.', async (db, race) => {
    const on = !!req.body && req.body.public === true;
    if (on && !race.live_public && (await db.query('SELECT 1 FROM race_rides d JOIN race_entries x ON x.id = d.entry_id WHERE x.race_id = $1 LIMIT 1', [race.id])).rows[0]) return { code: 409, error: 'Někdo už odstartoval a souhlasil jen se sdílením mezi závodníky. Mapu jde zveřejnit jen před prvním startem.' };
    await db.query('UPDATE races SET live_public = $2 WHERE id = $1', [race.id, on]);
    return { ok: true };
  }));

  // opakování jde zapnout i vypnout kdykoli; už odjeté pokusy zůstanou
  app.put('/api/admin/races/:id/repeat', admin, (req, res) => withRace(req, res, 'Nastavení se nepodařilo uložit.', async (db, race) => {
    await db.query('UPDATE races SET allow_repeat = $2 WHERE id = $1', [race.id, !!req.body && req.body.allow === true]);
    return { ok: true };
  }));

  app.get('/api/admin/races/:id/export', admin, async (req, res) => {
    try {
      const race = await raceBy(req.params.id);
      if (!race) return res.status(404).json({ error: 'Závod nenalezen.' });
      const orient = race.type === 'orientacni', d = v => v ? new Date(v) : null, FLAG = { gap: 'výpadek GPS', jump: 'skok v poloze', speed: 'nereálná rychlost' };
      const rows = (await board(race)).sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9) || (!!b.done - !!a.done) || (!!a.out - !!b.out) || (b.hits || 0) - (a.hits || 0) || (b.percent || 0) - (a.percent || 0));
      const log = (await pool.query(`SELECT l.*, u.display_name AS by FROM race_log l LEFT JOIN users u ON u.id = l.by_user WHERE l.race_id = $1 ORDER BY l.id`, [race.id])).rows;
      const buf = xlsxBuild([{ name: race.state === 'confirmed' ? 'Konečné výsledky' : 'Průběžné výsledky',
        columns: ['Pořadí', 'Startovní číslo', 'Jméno', 'Přezdívka', 'E-mail', 'Motorka', 'Stav', 'Dokončeno', orient ? 'Splněných bodů' : 'Projeto %', 'Km', 'Start', 'Cíl', 'Čas', 'Splněné body', ...(orient ? [] : ['Kol', 'Časy kol (s)']), 'Pokusů', 'Upozornění'].map((title, i) => ({ title, width: [2, 3, 4, 5].includes(i) ? 24 : 14 })),
        rows: rows.map(x => [x.rank || null, x.start_no, x.full_name, x.nick, x.email, x.bike, x.status + (x.started && missing(x) ? ', ' + missing(x) : ''), x.started ? !!x.done : null, x.started ? (orient ? x.hits : x.percent) : null, x.started ? x.km : null, d(x.started), d(x.finished),
          x.seconds == null ? null : [x.seconds / 3600, x.seconds / 60 % 60, x.seconds % 60].map(n => String(Math.floor(n)).padStart(2, '0')).join(':'), x.points ? x.points.join(', ') : null, ...(orient ? [] : [x.laps == null ? null : x.laps, x.lapTimes ? x.lapTimes.join(', ') : null]), x.tries ? x.tries.length : null, [...new Set((x.flags || []).map(f => FLAG[f.type]))].join(', ')]) },
      { name: 'Deník oprav', columns: ['Kdy', 'Startovní číslo', 'Co', 'Bod', 'Důvod', 'Kdo'].map(title => ({ title, width: 20 })), rows: log.map(l => [d(l.created_at), l.start_no, l.kind, l.point_no, l.reason, l.by]) }]);
      res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="vysledky-' + race.id + '.xlsx"', 'Cache-Control': 'no-store' });
      res.send(buf);
    } catch (e) { fail(res, e, 'Tabulku se nepodařilo vytvořit.'); }
  });

  // ---------- úklid: podrobné stopy měsíc po závodě, výsledky zůstanou ----------
  async function cleanup() {
    const old = (await pool.query(`SELECT d.id, d.rev, d.result_rev, d.result IS NOT NULL AS result, x.race_id FROM race_rides d JOIN race_entries x ON x.id = d.entry_id JOIN races r ON r.id = x.race_id
      WHERE d.track_deleted_at IS NULL AND r.date_to + ${KEEP} < now() AND d.started_at + ${KEEP} < now()`)).rows;
    for (const d of old) {
      if (d.rev !== d.result_rev) await compute(d, await taskOf(await raceBy(d.race_id)));
      await pool.query('WITH x AS (DELETE FROM race_track WHERE ride_id = $1) UPDATE race_rides SET track_deleted_at = now() WHERE id = $1', [d.id]);
    }
    if (old.length) console.log('Závody: smazané podrobné stopy ' + old.length + ' jízd');
  }
  app.locals.raceCleanup = cleanup;
  const tidy = () => cleanup().catch(e => console.error('Závody, úklid stop:', e.message));
  if (app.locals.dbReady) app.locals.dbReady.then(tidy).catch(() => {}); else setTimeout(tidy, 60000).unref();
  setInterval(tidy, 12 * 3600 * 1000).unref();

  // potvrzení: všechno dopočítat a výsledky uložit napevno. Běží v transakci se zamčeným závodem, proto jen přes db:
  // dávky stopy, které čekají na zámek, můžou držet všechna ostatní spojení
  return { async finalRows(race, db) {
    const task = await taskOf(race, db);
    for (const d of (await db.query(STALE, [race.id])).rows) await compute(d, task, db);
    return (await standings(race, 'admin', db)).map(x => Object.assign(pub(race, x), { nick: undefined, entry: x.entry }));
  } };
}

module.exports = { mount, DELAY_MS };
