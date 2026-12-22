// ---------------------------------------------------------------
// CendurOFF – živá mapa a čísla na úvodní stránce pro nepřihlášené (v5.292)
// Bere trasy, které Atlas pod úvodní stránkou stejně načítá (událost cendur:routes), takže nepřibývá žádný dotaz na server.
// Dokud se nevykreslí (nebo když podklad nejde načíst), je vidět uložený obrázek uvod-mapa.jpg.
// ---------------------------------------------------------------
(function(){
  const uvod = document.getElementById('uvod'), img = document.getElementById('uv-map-img');
  if(!uvod || !img || !window.CendurNet) return;
  let routes = null, map = null, net = null, cv = null, box = null;

  const km = list => list.reduce((a, r) => a + (Number(r.distance_km) || 0), 0);
  function numbers(){
    const put = (id, v) => { const el = document.getElementById(id), n = Math.round(v / 100) * 100; if(el && n > 0) el.textContent = String(n).replace(/\B(?=(\d{3})+$)/g, '\u00A0') + ' km'; };
    put('uv-km-all', km(routes)); put('uv-km-net', km(routes.filter(isNet)));
  }
  const isNet = r => r.route_type === 'transport' && Array.isArray(r.points) && r.points.length > 1;

  function draw(){
    if(!map) return;
    const s = map.getSize(), dpr = window.devicePixelRatio || 1;
    if(!s.x || !s.y) return;
    cv.width = s.x * dpr; cv.height = s.y * dpr;
    net.render(cv.getContext('2d'), s.x, s.y, dpr);
  }
  function fit(){
    const b = L.latLngBounds([]);
    routes.filter(isNet).forEach(r => r.points.forEach((p, i) => { if(i % 5 === 0 || i === r.points.length - 1) b.extend([p[0], p[1]]); }));
    if(b.isValid()) map.fitBounds(b, { padding: map.getSize().x < 500 ? [12, 12] : [26, 26], animate: false });
  }
  function show(){
    if(!routes || uvod.hidden || !routes.some(isNet)) return;
    if(!map){
      box = document.createElement('div'); box.className = 'uv-map'; box.setAttribute('aria-hidden', 'true');
      box.innerHTML = '<div class="uv-map-l"></div><canvas></canvas>';
      img.parentNode.insertBefore(box, img.nextSibling);
      cv = box.querySelector('canvas');
      map = L.map(box.firstChild, { zoomControl:false, attributionControl:false, zoomSnap:0.1, zoomAnimation:false, fadeAnimation:false, dragging:false, touchZoom:false, scrollWheelZoom:false, doubleClickZoom:false, boxZoom:false, keyboard:false });
      map.setView([50, 17.5], 6);
      const tiles = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom:16 }).addTo(map);
      let ok = false;
      tiles.on('tileload', () => { ok = true; });
      tiles.on('load', () => { if(ok) box.classList.add('on'); });
      net = CendurNet.create(map, { routes: () => routes.filter(isNet), prefixes: () => CendurNet.PREFIXES, only: () => false, numbers: () => true, hidden: () => false });
      new ResizeObserver(() => { if(uvod.hidden) return; map.invalidateSize({ pan:false }); fit(); draw(); }).observe(box);
      if(document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
    }
    fit(); draw();
  }
  window.addEventListener('cendur:routes', e => {
    routes = (e.detail || []).filter(r => r.scope !== 'personal');
    if(!routes.length) return;
    numbers(); show();
  });
  new MutationObserver(show).observe(uvod, { attributes:true, attributeFilter:['hidden'] });   // návrat na úvod tlačítkem Zpět
})();
