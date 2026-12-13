// ---------------------------------------------------------------
// CendurOFF – Lidé (v5.109): společné pomůcky pro nastavení oblastí i společnou mapu
//  - shape(): nepravidelná křivka kolem středu (průměrně o poloměru r), pro stejné seed vždy stejná
//  - inside(): leží bod uvnitř křivky?
//  - loadLeaflet(): Leaflet se stáhne až když je potřeba (stránky ho jinak nemají)
//  - baseLayer(): OpenStreetMap jen pro ČR a přiblížení 6–10 (málo dlaždic, drží je prohlížeč)
// ---------------------------------------------------------------
(function(){
  const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
  const BOUNDS = [[48.2, 11.7], [51.3, 19.2]];   // ČR s malou rezervou
  const PALETTE = ['#C0392B', '#1E88E5', '#2E7D32', '#8E24AA', '#EF6C00', '#00838F', '#6D4C41', '#AD1457', '#5D6D1E', '#3949AB'];

  function rng(seed){   // mulberry32
    let a = (seed >>> 0) + 0x6D2B79F5;
    return function(){ a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function shape(lat, lng, rKm, seed){
    const R = rng(seed || 1), n = 72;
    const k = [[2, 0.07], [3, 0.055], [5, 0.03]].map(([m, amp]) => [m, amp * (0.6 + 0.8 * R()), R() * Math.PI * 2]);
    const kx = 111.32 * Math.cos(lat * Math.PI / 180), ky = 110.57, out = [];
    for(let i = 0; i < n; i++){
      const t = i / n * Math.PI * 2;
      let f = 1; k.forEach(([m, a, ph]) => { f += a * Math.sin(m * t + ph); });
      const r = rKm * f;
      out.push([lat + Math.cos(t) * r / ky, lng + Math.sin(t) * r / kx]);
    }
    return out;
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

  window.CendurPeople = { shape, inside, color, loadLeaflet, newMap, esc, BOUNDS };
})();
