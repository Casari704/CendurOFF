// ---------------------------------------------------------------
// CendurOFF – Lidé (v5.109): společné pomůcky pro nastavení oblastí i společnou mapu
//  - shape(): dokonalý kruh; addUser(): oblasti jednoho člověka jako jeden celek (sjednocení kruhů, v překryvu se výplň nesčítá)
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
  // vnější obrys sjednocení kružnic: jen ty části každé kružnice, které neleží uvnitř jiné (vrací pole lomených čar)
  function unionOutline(circ){
    const N = 180, lines = [];
    circ.forEach((c, i) => {
      const kx = kxAt(c.lat), on = [], pts = [];
      for(let k = 0; k < N; k++){
        const t = k / N * Math.PI * 2, p = [c.lat + Math.cos(t) * c.r / KY, c.lng + Math.sin(t) * c.r / kx];
        pts.push(p);
        on.push(!circ.some((d, j) => j !== i && distKm(p, [d.lat, d.lng]) < d.r - 1e-6 && !(Math.abs(d.r - c.r) < 1e-9 && d.lat === c.lat && d.lng === c.lng && j > i)));
      }
      if(on.every(Boolean)){ lines.push(pts.concat([pts[0]])); return; }
      if(!on.some(Boolean)) return;
      let start = 0; while(on[start]) start++;            // začátek ve skryté části, ať se úseky neláčou přes konec pole
      let cur = [];
      for(let q = 1; q <= N; q++){
        const k = (start + q) % N;
        if(on[k]){ cur.push(pts[k]); if(q === 1 || !on[(k + N - 1) % N]) cur.unshift(pts[(k + N - 1) % N]); }
        else if(cur.length){ cur.push(pts[k]); lines.push(cur); cur = []; }
      }
      if(cur.length) lines.push(cur);
    });
    return lines;
  }
  // vykreslí oblasti jednoho člověka jako jeden celek: společná průhledná výplň (bez sčítání v překryvu) + vnější obrys
  function addUser(map, layer, areas, color, key){
    const circ = areas.map(a => ({ lat:a.lat, lng:a.lng, r:a.radius_km || a.r }));
    let overlap = false;
    for(let i = 0; i < circ.length; i++) for(let j = i + 1; j < circ.length; j++) if(distKm([circ[i].lat, circ[i].lng], [circ[j].lat, circ[j].lng]) < circ[i].r + circ[j].r) overlap = true;
    let opt = { stroke:false, fillColor:color, fillOpacity:0.17, interactive:false };
    if(overlap){
      map._ppr = map._ppr || {};
      const name = 'pp' + key;
      if(!map._ppr[name]){
        const pane = map.createPane(name); pane.style.zIndex = 390; pane.style.opacity = 0.2; pane.style.pointerEvents = 'none';
        map._ppr[name] = L.svg({ pane:name });
      }
      opt = { stroke:false, fillColor:color, fillOpacity:1, interactive:false, renderer:map._ppr[name], pane:name };
    }
    circ.forEach(c => L.polygon(shape(c.lat, c.lng, c.r), opt).addTo(layer));
    unionOutline(circ).forEach(l => L.polyline(l, { color, weight:2, opacity:0.9, interactive:false, lineJoin:'round' }).addTo(layer));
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
    lp = new Promise((res, rej) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = LEAFLET + 'leaflet.min.css'; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = LEAFLET + 'leaflet.min.js'; s.onload = res; s.onerror = () => { lp = null; rej(new Error('Mapu se nepodařilo načíst.')); };
      document.body.appendChild(s);
    });
    return lp;
  }
  function newMap(el){
    const map = L.map(el, { minZoom: 6, maxZoom: 10, maxBounds: BOUNDS, maxBoundsViscosity: 0.9, zoomControl: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { minZoom: 6, maxZoom: 10, keepBuffer: 1, updateWhenIdle: true, attribution: '© OpenStreetMap' }).addTo(map);
    map.fitBounds([[48.5, 12.0], [51.1, 18.9]]);
    return map;
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  window.CendurPeople = { shape, inside, color, loadLeaflet, newMap, esc, addUser, unionOutline, BOUNDS };
})();
