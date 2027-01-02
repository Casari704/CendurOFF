// ---------------------------------------------------------------
// CendurOFF Závod – vyhodnocení stopy. Jeden výpočet pro server (rozhoduje) i telefon (průběžný odhad).
//   score(pts, { points, route }) → { hits:[[číslo, čas]], percent, km, line:[[čas, km, %]], flags:[…], first, last }
//     pts    = [[čas ms, lat, lon, přesnost m], …], points = [{ no, lat, lon, radius }], route = [[lat, lon], …]
//     line   = vývoj po minutách, aby šel výsledek ukázat i zpožděný (at)
//     trasa navíc: loop = je to okruh (start a cíl u sebe), laps = [[začátek, konec, %]] dojetá kola,
//     now = { t0, percent, ready, delta } rozjeté kolo (ready = poslední kolo má konečný čas, delta = s proti minulému kolu)
//   at(result, čas) → výsledek, jak vypadal v daném čase
//   rank(rows, race) → seřazené řádky s pořadím
//   isLoop(route)
//
// Okruh: kolo začíná posledním odjezdem ze startu a končí příjezdem na start. Čas se bere v místě nejblíž startu,
// takže letmé kolo navazuje na předchozí a zastávka na startu se do žádného kola nepočítá.
//
// Bod i trasa se uznají podle vzdálenosti od úsečky mezi dvěma polohami. Přes výpadek GPS se úsečka
// nepočítá jako projetá, do kilometrů se ale započte vzdušnou čarou (vypnutí GPS nesmí km ubrat).
// ---------------------------------------------------------------
(function(root, make){ if(typeof module === 'object' && module.exports) module.exports = make(); else root.CendurRaceScore = make(); })(typeof self !== 'undefined' ? self : this, function(){
  const MAX_ACC = 80;          // m – nepřesnější poloha se nebere
  const STEP = 20;             // m – menší posun je chvění na místě, do km se nepočítá
  const JOIN_S = 20, JOIN_M = 50;   // polohy do 20 s nebo do 50 m od sebe = souvislá jízda
  const GAP_S = 90, GAP_M = 200;    // delší mezera s posunem = výpadek, upozornit admina
  const JUMP = 70;             // m/s – rychlejší přesun je chyba měření
  const FAST = 45;             // m/s (162 km/h) – nereálná rychlost, upozornit admina
  const NODE = 50, NODE_R = 35;     // m – trasa po 50 m, průjezd do 35 m
  const LOOP_GAP = 150, LOOP_MIN = 500;   // m – konec trasy do 150 m od začátku = okruh, kratší než 500 m se nebere
  const GATE = 50, BACK = 15;             // m – průjezd startem do 50 m; 15 m zpátky od nejbližšího místa = už odjíždí
  const KY = 111195, RAD = Math.PI / 180;

  function plane(lat0){ const kx = KY * Math.cos(lat0 * RAD); return (lat, lon) => [lon * kx, lat * KY]; }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function toSegment(p, a, b){
    const dx = b[0] - a[0], dy = b[1] - a[1], n = dx * dx + dy * dy;
    const t = n ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function nodesOf(route, xy){
    const r = route.map(p => xy(p[0], p[1])); if(!r.length) return [];
    const out = [r[0]]; let acc = 0;
    for(let i = 1; i < r.length; i++){
      const a = r[i - 1], b = r[i], d = dist(a, b); if(!d) continue;
      let t = NODE - acc;
      for(; t <= d; t += NODE) out.push([a[0] + (b[0] - a[0]) * t / d, a[1] + (b[1] - a[1]) * t / d]);
      acc = d - (t - NODE);
    }
    out.push(r[r.length - 1]); return out;
  }

  function isLoop(route){
    if(!route || route.length < 3) return false;
    const xy = plane(route[0][0]), r = route.map(p => xy(p[0], p[1])); let m = 0;
    for(let i = 1; i < r.length; i++) m += dist(r[i - 1], r[i]);
    return m >= LOOP_MIN && dist(r[0], r[r.length - 1]) <= Math.min(LOOP_GAP, m / 4);
  }
  // čas nejbližšího místa u startu: první přiblížení (příjezd), při čtení pozpátku poslední (odjezd)
  function nearest(list){
    let b = list[0], ok = false;
    for(const s of list){ if(s[1] < b[1]) b = s; else if(s[1] > b[1] + BACK || Math.abs(s[0] - b[0]) > 15000){ ok = true; break; } }
    return [b[0], ok];
  }
  function laps(nodes, gap, min){
    const gate = GATE + gap, near = nodes.map(n => dist(n, nodes[0]) <= gate), far = nodes.map(n => dist(n, nodes[0]) > gate + 60), home = near.filter(Boolean).length;
    const hit = new Float64Array(nodes.length).fill(-1), first = new Float64Array(nodes.length).fill(-1);   // naposledy projeto; poprvé v rozjetém kole
    const out = [], starts = []; let visit = null, open = null, prev = null, t0 = null, delta = null, from = 0;
    const cover = t => { let n = home; for(let i = 0; i < hit.length; i++) if(!near[i] && hit[i] >= t) n++; return n / nodes.length; };
    const pct = x => Math.floor(x * 1000) / 10;
    const begin = t => { t0 = t; first.fill(-1); delta = null; };
    return {
      hit(i, t){
        hit[i] = t; if(t0 == null || visit || first[i] >= 0) return; first[i] = t;
        if(prev && far[i] && prev.first[i] >= 0) delta = Math.round((t - t0 - (prev.first[i] - prev.t0)) / 1000);
      },
      move(a, b, ta, tb){
        const dx = b[0] - a[0], dy = b[1] - a[1], n = dx * dx + dy * dy, c = nodes[0];
        const k = n ? Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / n)) : 1, d = Math.hypot(a[0] + k * dx - c[0], a[1] + k * dy - c[1]);
        if(!visit){
          if(d > gate) return; visit = [];
          // příjezd na start: kolo platí od odjezdu, od kterého je projeto nejvíc trasy (při shodě od posledního)
          let best = null; for(let i = starts.length - 1; i >= from; i--){ const x = cover(starts[i]); if(!best || x > best.x + .03) best = { x, t:starts[i] }; }
          if(best && best.x * 100 >= min){ open = [best.t, tb, pct(best.x)]; out.push(open); from = starts.length; prev = { t0:best.t, first:first.slice() }; if(t0 !== best.t) prev = null; }
        }
        visit.push([ta + (tb - ta) * k, d]); const e = dist(b, c); if(n) visit.push([tb, e]);
        if(open) open[1] = nearest(visit)[0];
        if(e > gate + BACK){ const t = nearest(visit.slice().reverse())[0]; starts.push(t); if(t0 == null || from === starts.length - 1 || cover(t0) < .1 + home / nodes.length) begin(t); visit = open = null; }
      },
      end(){ return { laps:out.map(l => [Math.round(l[0]), Math.round(l[1]), l[2]]), now:{ t0:visit && (open || !starts.length || from === starts.length) ? (open ? open[1] : null) : t0, percent:visit && from === starts.length ? 0 : t0 == null ? 0 : pct(cover(t0)), ready:!open || nearest(visit)[1], delta:visit ? null : delta } }; }
    };
  }

  // vyhodí nepřesné polohy a skoky; skok se přijme, až když ho potvrdí tři polohy po sobě
  function cleanTrack(pts, xy, flags){
    const out = []; let wait = [];
    const sorted = pts.filter(p => p[3] == null || p[3] <= MAX_ACC).sort((a, b) => a[0] - b[0]);
    for(const p of sorted){
      const q = { t:p[0], xy:xy(p[1], p[2]), acc:p[3] || 0 }, last = out[out.length - 1];
      if(last && q.t === last.t) continue;
      const speed = (a, b) => Math.max(0, dist(a.xy, b.xy) - a.acc - b.acc) / Math.max(1, (b.t - a.t) / 1000);
      if(!last || speed(last, q) <= JUMP){ out.push(q); wait = []; continue; }
      if(wait.length && speed(wait[wait.length - 1], q) > JUMP) wait = [];
      wait.push(q);
      if(wait.length === 3){ flags.push({ type:'jump', t:wait[0].t, m:Math.round(dist(last.xy, wait[0].xy)) }); wait[0].jump = true; out.push(...wait); wait = []; }
    }
    return out;
  }

  function score(pts, race){
    const flags = [], pointsIn = race.points || [], route = race.route || [];
    const ref = pointsIn[0] ? pointsIn[0].lat : route[0] ? route[0][0] : pts[0] ? pts[0][1] : 0;
    const xy = plane(ref), tr = cleanTrack(pts, xy, flags);
    const targets = pointsIn.map(p => ({ no:p.no, r:p.radius, xy:xy(p.lat, p.lon), t:null }));
    const nodes = nodesOf(route, xy), done = new Uint8Array(nodes.length), grid = new Map(); let got = 0;
    const loop = isLoop(route), lap = loop ? laps(nodes, dist(nodes[0], nodes[nodes.length - 1]), race.min_percent || 80) : null;
    nodes.forEach((n, i) => { const k = Math.floor(n[0] / 100) + ':' + Math.floor(n[1] / 100); if(!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
    const pass = (a, b, t) => {
      for(const g of targets) if(g.t == null && toSegment(g.xy, a, b) <= g.r) g.t = t;
      if(!nodes.length) return;
      const x1 = Math.floor((Math.max(a[0], b[0]) + NODE_R) / 100), y1 = Math.floor((Math.max(a[1], b[1]) + NODE_R) / 100);
      for(let x = Math.floor((Math.min(a[0], b[0]) - NODE_R) / 100); x <= x1; x++) for(let y = Math.floor((Math.min(a[1], b[1]) - NODE_R) / 100); y <= y1; y++)
        for(const i of grid.get(x + ':' + y) || []) if((lap || !done[i]) && toSegment(nodes[i], a, b) <= NODE_R){ if(!done[i]){ done[i] = 1; got++; } if(lap) lap.hit(i, t); }
    };
    const pct = () => nodes.length ? Math.floor(got / nodes.length * 1000) / 10 : null;
    const line = []; let m = 0, anchor = tr[0], slow = tr[0], fastAt = -Infinity;
    tr.forEach((p, i) => {
      const a = tr[i - 1];
      if(!a){ pass(p.xy, p.xy, p.t); if(lap) lap.move(p.xy, p.xy, p.t, p.t); }
      else {
        const s = (p.t - a.t) / 1000, d = dist(a.xy, p.xy), joined = !p.jump && (s <= JOIN_S || d <= JOIN_M);
        pass(joined ? a.xy : p.xy, p.xy, p.t); if(lap) lap.move(joined ? a.xy : p.xy, p.xy, joined ? a.t : p.t, p.t);
        if(s > GAP_S && d > GAP_M) flags.push({ type:'gap', t:a.t, s:Math.round(s), m:Math.round(d) });
        const move = dist(anchor.xy, p.xy);
        if(move >= Math.max(STEP, Math.min(30, Math.max(p.acc, anchor.acc))) || !joined){ m += move; anchor = p; }
        if(!joined) slow = p;
        else if(p.t - slow.t >= 5000){
          const v = dist(slow.xy, p.xy) / ((p.t - slow.t) / 1000);
          if(v > FAST && p.t - fastAt > 60000){ flags.push({ type:'speed', t:p.t, kmh:Math.round(v * 3.6) }); fastAt = p.t; }
          slow = p;
        }
      }
      if(!line.length || p.t - line[line.length - 1][0] >= 60000 || i === tr.length - 1) line.push([p.t, Math.round(m) / 1000, pct()]);
    });
    flags.sort((a, b) => a.t - b.t);
    return Object.assign({ hits:targets.filter(g => g.t != null).sort((a, b) => a.t - b.t).map(g => [g.no, g.t]), percent:pct(), km:Math.round(m) / 1000, line, flags, first:tr.length ? tr[0].t : null, last:tr.length ? tr[tr.length - 1].t : null }, route.length ? { loop } : {}, lap ? lap.end() : {});
  }

  function at(r, t){
    if(!r || r.last == null || r.last <= t) return r;
    let x = null; for(const l of r.line){ if(l[0] > t) break; x = l; }
    return Object.assign({}, r, { hits:r.hits.filter(h => h[1] <= t), km:x ? x[1] : 0, percent:x ? x[2] : r.percent == null ? null : 0, last:x ? x[0] : null }, r.laps ? { laps:r.laps.filter(l => l[1] <= t) } : {});
  }

  // rows: { hits:počet, percent, km, seconds, riding, out, accepted, laps:počet kol (jen okruh) }; race: { type, timed, min_percent, total }
  function rank(rows, race){
    const orient = race.type === 'orientacni', timed = !orient && race.timed;
    const list = rows.map(r => Object.assign({}, r, { done: !r.out && (orient ? race.total > 0 && r.hits >= race.total : r.laps != null && timed ? r.laps > 0 || !!(r.accepted && !r.riding) : (r.accepted || r.percent >= race.min_percent) && !(timed && r.riding)) }));
    const km = r => r.km == null ? Infinity : Math.round(r.km * 100) / 100;
    const sub = (x, y) => x === y ? 0 : x - y;   // Infinity − Infinity
    const cmp = (a, b) => (!!a.out - !!b.out) || (b.done - a.done) ||
      (orient ? (b.hits - a.hits) || sub(km(a), km(b)) : timed && a.done ? a.seconds - b.seconds : (b.percent || 0) - (a.percent || 0));
    list.sort((a, b) => cmp(a, b) || (a.startNo || 1e9) - (b.startNo || 1e9));
    list.forEach((r, i) => {
      r.rank = !r.done || !(orient || timed) ? null : i && !list[i - 1].out && cmp(list[i - 1], r) === 0 ? list[i - 1].rank : i + 1;   // stejný výkon = stejné místo; bez všech bodů (nebo celé trasy) žádné místo
    });
    return list;
  }
  return { score, at, rank, isLoop };
});
