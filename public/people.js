// ---------------------------------------------------------------
// CendurOFF – Lidé (v5.109): společné pomůcky pro nastavení oblastí i společnou mapu
//  - shape(): dokonalý kruh; addUser(): oblasti jednoho člověka jako jeden plynulý celek (smoothUnion)
//  - inside(): leží bod uvnitř křivky?
//  - loadLeaflet(): Leaflet se stáhne až když je potřeba (stránky ho jinak nemají)
//  - baseLayer(): OpenStreetMap jen pro ČR a přiblížení 6–10 (málo dlaždic, drží je prohlížeč)
// ---------------------------------------------------------------
(function(){
  const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
  const BOUNDS = [[48.2, 11.7], [51.3, 19.2]];   // ČR s malou rezervou
  const PALETTE = ['#C0392B', '#1E88E5', '#2E7D32', '#8E24AA', '#EF6C00', '#00838F', '#6D4C41', '#AD1457', '#5D6D1E', '#3949AB'];

  const KY = 110.57, kxAt = lat => 111.32 * Math.cos(lat * Math.PI / 180);
  // dokonalý kruh o poloměru rKm (v km) jako mnohoúhelník
  function shape(lat, lng, rKm){
    const n = 90, kx = kxAt(lat), out = [];
    for(let i = 0; i < n; i++){ const t = i / n * Math.PI * 2; out.push([lat + Math.cos(t) * rKm / KY, lng + Math.sin(t) * rKm / kx]); }
    return out;
  }
  const distKm = (a, b) => { const kx = kxAt((a[0] + b[0]) / 2); return Math.hypot((a[0] - b[0]) * KY, (a[1] - b[1]) * kx); };
  // Vyhlazené sjednocení kruhů: pole vzdálenosti s plynulým minimem (smin) + marching squares.
  // Vrací okruhy [lat,lng][] – kruhy se v místě styku plynule slijí, bez ostrých úhlů.
  function smoothUnion(circ, k){
    const lat0 = circ.reduce((s, c) => s + c.lat, 0) / circ.length, lng0 = circ.reduce((s, c) => s + c.lng, 0) / circ.length, kx = kxAt(lat0);
    const cs = circ.map(c => ({ x:(c.lng - lng0) * kx, y:(c.lat - lat0) * KY, r:c.r }));
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    cs.forEach(c => { x0 = Math.min(x0, c.x - c.r); x1 = Math.max(x1, c.x + c.r); y0 = Math.min(y0, c.y - c.r); y1 = Math.max(y1, c.y + c.r); });
    const h = Math.max(0.35, Math.max(x1 - x0, y1 - y0) / 140), pad = 2 * h;
    x0 -= pad; y0 -= pad;
    const nx = Math.ceil((x1 - x0 + pad) / h) + 1, ny = Math.ceil((y1 - y0 + pad) / h) + 1;
    const f = (x, y) => {
      let v = null;
      for(const c of cs){ const d = Math.hypot(x - c.x, y - c.y) - c.r; if(v === null) v = d; else { const q = Math.max(k - Math.abs(v - d), 0) / k; v = Math.min(v, d) - q * q * k / 4; } }
      return v;
    };
    const val = []; for(let j = 0; j <= ny; j++){ const row = []; for(let i = 0; i <= nx; i++) row.push(f(x0 + i * h, y0 + j * h)); val.push(row); }
    const pts = {}, adj = {};
    const edge = (e, i, j) => {   // 0 spodní, 1 pravá, 2 horní, 3 levá
      let id, ai, aj, bi, bj;
      if(e === 0){ id = 'x' + i + ',' + j; ai = i; aj = j; bi = i + 1; bj = j; }
      else if(e === 1){ id = 'y' + (i + 1) + ',' + j; ai = i + 1; aj = j; bi = i + 1; bj = j + 1; }
      else if(e === 2){ id = 'x' + i + ',' + (j + 1); ai = i; aj = j + 1; bi = i + 1; bj = j + 1; }
      else { id = 'y' + i + ',' + j; ai = i; aj = j; bi = i; bj = j + 1; }
      if(!pts[id]){ const fa = val[aj][ai], fb = val[bj][bi], t = fa / (fa - fb); pts[id] = [(x0 + (ai + (bi - ai) * t) * h), (y0 + (aj + (bj - aj) * t) * h)]; }
      return id;
    };
    const link = (u, v) => { (adj[u] = adj[u] || []).push(v); (adj[v] = adj[v] || []).push(u); };
    const T = [[], [[3,0]], [[0,1]], [[3,1]], [[1,2]], [[3,0],[1,2]], [[0,2]], [[3,2]], [[2,3]], [[0,2]], [[0,1],[2,3]], [[1,2]], [[1,3]], [[0,1]], [[3,0]], []];
    for(let j = 0; j < ny; j++) for(let i = 0; i < nx; i++){
      const m = (val[j][i] < 0 ? 1 : 0) | (val[j][i + 1] < 0 ? 2 : 0) | (val[j + 1][i + 1] < 0 ? 4 : 0) | (val[j + 1][i] < 0 ? 8 : 0);
      T[m].forEach(p => link(edge(p[0], i, j), edge(p[1], i, j)));
    }
    const seen = {}, rings = [];
    Object.keys(adj).forEach(id0 => {
      if(seen[id0]) return;
      const ring = []; let prev = null, cur = id0;
      while(cur && !seen[cur]){
        seen[cur] = 1; const p = pts[cur]; ring.push([lat0 + p[1] / KY, lng0 + p[0] / kx]);
        const nb = adj[cur]; let nxt = null;
        for(const n of nb) if(n !== prev && !seen[n]) { nxt = n; break; }
        prev = cur; cur = nxt;
      }
      if(ring.length > 2) rings.push(ring);
    });
    return rings;
  }
  // vykreslí oblasti jednoho člověka jako jeden celek; kruhy, které se dotýkají nebo překrývají, se plynule slijí
  function addUser(map, layer, areas, color, key){
    const circ = areas.map(a => ({ lat:a.lat, lng:a.lng, r:a.radius_km || a.r }));
    const par = circ.map((_, i) => i), root = i => par[i] === i ? i : (par[i] = root(par[i]));
    const kOf = cs => Math.min(15, Math.max(3, 0.6 * Math.min.apply(null, cs.map(c => c.r)))), K = kOf(circ);
    for(let i = 0; i < circ.length; i++) for(let j = i + 1; j < circ.length; j++) if(distKm([circ[i].lat, circ[i].lng], [circ[j].lat, circ[j].lng]) < circ[i].r + circ[j].r + K * 0.5) par[root(i)] = root(j);
    const groups = {}; circ.forEach((c, i) => (groups[root(i)] = groups[root(i)] || []).push(c));
    const st = { color, weight:2, opacity:0.9, fillColor:color, fillOpacity:0.2, interactive:false, lineJoin:'round' };
    Object.keys(groups).forEach(g => {
      const grp = groups[g];
      if(grp.length === 1) L.polygon(shape(grp[0].lat, grp[0].lng, grp[0].r), st).addTo(layer);
      else {
        L.polygon(smoothUnion(grp, kOf(grp)), st).addTo(layer);
      }
    });
  }
  function inside(poly, lat, lng){
    let c = false;
    for(let i = 0, j = poly.length - 1; i < poly.length; j = i++){
      const a = poly[i], b = poly[j];
      if((a[0] > lat) !== (b[0] > lat) && lng < (b[1] - a[1]) * (lat - a[0]) / (b[0] - a[0]) + a[1]) c = !c;
    }
    return c;
  }
  const color = id => PALETTE[Math.abs(Number(id) || 0) % PALETTE.length];

  let lp = null;
  function loadLeaflet(){
    if(window.L) return Promise.resolve();
    if(lp) return lp;
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = LEAFLET + 'leaflet.min.css'; document.head.appendChild(css);
    // v5.251: při selhání (pomalá síť) se zkusí až 3x, mapa tak nezůstane prázdná
    const attempt = n => new Promise(res => {
      const s = document.createElement('script'); let done = false;
      const end = ok => { if(done) return; done = true; clearTimeout(t); if(!ok) s.remove(); res(ok); };
      const t = setTimeout(() => end(false), 10000);
      s.onload = () => end(true); s.onerror = () => end(false);
      s.src = LEAFLET + 'leaflet.min.js'; document.body.appendChild(s);
    }).then(ok => (ok || n >= 2) ? ok : new Promise(r => setTimeout(r, 700)).then(() => attempt(n + 1)));
    lp = attempt(0).then(ok => { if(!ok){ lp = null; throw new Error('Mapu se nepodařilo načíst.'); } });
    return lp;
  }
  function newMap(el){
    const map = L.map(el, { minZoom: 6, maxZoom: 10, maxBounds: BOUNDS, maxBoundsViscosity: 0.9, zoomControl: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { minZoom: 6, maxZoom: 10, keepBuffer: 1, updateWhenIdle: true, attribution: '© OpenStreetMap' }).addTo(map);
    map.fitBounds([[48.5, 12.0], [51.1, 18.9]]);
    return map;
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  window.CendurPeople = { shape, inside, color, loadLeaflet, newMap, esc, addUser, smoothUnion, BOUNDS };
})();
