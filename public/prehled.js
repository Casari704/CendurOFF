// CendurOFF – přehledová mapka tras s „čísly silnic“ (v5.259)
// Načte veřejné trasy, z názvu vezme kód (TCT 07, T1, C12, TET PL 03 …) a vykreslí ho jako štítek na trase.
// Kreslení je vlastní (plátno nad mapou), takže stejný výsledek jde uložit do PNG.
(function(){
  'use strict';
  const API = window.CENDUROFF_API_URL || '';
  const $ = id => document.getElementById(id);
  const msg = $('pv-msg'), cv = $('pv-cv');

  const map = L.map('pv-map', { zoomControl:true, zoomAnimation:false, fadeAnimation:false, markerZoomAnimation:false, zoomSnap:0.25, attributionControl:true, preferCanvas:true });
  map.setView([49.9, 17.5], 7);

  const BASES = {
    gray: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom:18, maxNativeZoom:16, crossOrigin:true, attribution:'Tiles © Esri' }),
    esri: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Physical_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom:12, maxNativeZoom:8, crossOrigin:true, attribution:'Tiles © Esri' }),
    osm:  () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom:19, crossOrigin:true, attribution:'© OpenStreetMap' })
  };
  let baseLayer = null;
  function setBase(k){ if(baseLayer) map.removeLayer(baseLayer); baseLayer = BASES[k](); baseLayer.addTo(map); try{ localStorage.setItem('pv.base', k); }catch(e){} }
  let routes = [];

  const net = CendurNet.create(map, { routes: () => routes, prefixes: () => $('pv-pre').value, only: () => $('pv-only').checked, numbers: () => $('pv-num').checked, hidden: t => typeOff.has(t) });
  const { render, typeOf } = net;

  // ---------- filtr typů (v5.283) – jako v Atlasu: klepnutím se typ skryje / zobrazí; platí i pro PNG ----------
  const typeOff = new Set(), typesEl = $('pv-types');
  typesEl.innerHTML = CendurDiff.ORDER.map(t => '<button type="button" class="dif-flt on" data-t="' + t + '" aria-pressed="true" title="Zobrazit / skrýt: ' + CendurDiff.LABEL[t] + '">' + CendurDiff.img(t) + '<span class="dif-flt-t">' + CendurDiff.LABEL[t] + ' <small></small></span></button>').join('');
  typesEl.addEventListener('click', e => {
    const b = e.target.closest('[data-t]'); if(!b) return;
    const t = b.dataset.t, on = typeOff.has(t);
    if(on) typeOff.delete(t); else typeOff.add(t);
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    later();
  });
  function typeCounts(){ typesEl.querySelectorAll('[data-t]').forEach(b => { b.querySelector('small').textContent = routes.filter(r => typeOf(r) === b.dataset.t).length; }); }

  let hot = null, last = null;   // v5.285: trasa pod myší a poslední vykreslení (pro hledání trasy pod myší)
  function redraw(){
    const s = map.getSize(), dpr = window.devicePixelRatio || 1;
    cv.width = s.x * dpr; cv.height = s.y * dpr; cv.style.width = s.x + 'px'; cv.style.height = s.y + 'px';
    const st = render(cv.getContext('2d'), s.x, s.y, dpr, hot);
    last = { drawn: st.drawn, placed: st.placed, dpr };
    $('pv-info').textContent = routes.length ? (st.routes + ' tras, ' + st.labels + ' s označením' + (st.hidden ? ' · ' + st.hidden + ' štítků se nevešlo, přibliž mapu' : '')) : '';
  }
  let raf = 0;
  const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(redraw); };
  map.on('move zoom resize', later);
  // v5.284: lišta se po načtení může zalomit na víc řádků – mapa i plátno se přizpůsobí zbylé výšce (jinak posuvníky okna)
  if(window.ResizeObserver) new ResizeObserver(() => map.invalidateSize({ pan:false })).observe($('pv-wrap'));

  // ---------- najetí myší (v5.285): trasa pod myší (čára nebo její štítek) zmodrá a ukáže se její název ----------
  const tip = $('pv-tip'), HIT = 6;
  function routeAt(x, y){
    if(!last) return null;
    const X = x * last.dpr, Y = y * last.dpr;
    const box = last.placed.find(b => X >= b.x && X <= b.x + b.w && Y >= b.y && Y <= b.y + b.h);
    if(box) return box.r;
    let best = null, bd = HIT * HIT;
    for(const d of last.drawn){
      const p = d.pts;
      for(let i = 2; i < p.length; i += 2){
        const ax = p[i - 2], ay = p[i - 1], dx = p[i] - ax, dy = p[i + 1] - ay, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
        const ex = ax + t * dx - x, ey = ay + t * dy - y, q = ex * ex + ey * ey;
        if(q <= bd){ bd = q; best = d.x.r; }   // při shodě vyhrává trasa kreslená výš
      }
    }
    return best;
  }
  function setHot(r, p){
    if(r !== hot){
      hot = r; later();
      tip.hidden = !r; tip.textContent = '';
      if(r){ const b = document.createElement('b'); b.textContent = r.name || ''; tip.append(b, document.createElement('br'), CendurDiff.LABEL[typeOf(r)]); }
    }
    if(r && p){
      const s = map.getSize(), w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = Math.max(4, p.x + 14 + w > s.x ? p.x - 14 - w : p.x + 14) + 'px';
      tip.style.top = Math.max(4, Math.min(s.y - h - 4, p.y - h / 2)) + 'px';
    }
  }
  map.on('mousemove', e => { if(!map.dragging.moving()) setHot(routeAt(e.containerPoint.x, e.containerPoint.y), e.containerPoint); });
  map.on('mouseout dragstart zoomstart', () => setHot(null));

  // ---------- uložení PNG ----------
  function save(){
    const s = map.getSize(), k = Number($('pv-size').value) || 1;
    const out = document.createElement('canvas'); out.width = s.x * k; out.height = s.y * k;
    const ctx = out.getContext('2d'); ctx.fillStyle = '#DDE6D0'; ctx.fillRect(0, 0, out.width, out.height);
    const box = $('pv-map').getBoundingClientRect();
    document.querySelectorAll('#pv-map .leaflet-tile-pane img.leaflet-tile').forEach(img => {
      if(!img.complete || !img.naturalWidth) return;
      const r = img.getBoundingClientRect();
      ctx.drawImage(img, (r.left - box.left) * k, (r.top - box.top) * k, r.width * k, r.height * k);
    });
    render(ctx, s.x, s.y, k);
    ctx.font = (11 * k) + 'px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillStyle = 'rgba(30,42,30,.75)';
    ctx.fillText('CendurOFF · cenduroff.cz · podklad: ' + (baseLayer.options.attribution || '').replace(/<[^>]+>/g, ''), out.width - 8 * k, out.height - 6 * k);
    try{
      out.toBlob(b => {
        if(!b){ alert('Obrázek se nepodařilo vytvořit.'); return; }
        const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'cenduroff-prehled-tras.png';
        document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      }, 'image/png');
    }catch(e){ alert('Tento podklad nedovolil uložení obrázku. Zkus jiný podklad (Světlý nebo OpenStreetMap).'); }
  }

  // ---------- spuštění ----------
  $('pv-save').addEventListener('click', save);
  ['pv-pre', 'pv-only', 'pv-num'].forEach(id => $(id).addEventListener('input', later));
  $('pv-base').addEventListener('change', () => { setBase($('pv-base').value); });
  try{ const b = localStorage.getItem('pv.base'); if(b && BASES[b]) $('pv-base').value = b; const p = localStorage.getItem('pv.pre'); if(p) $('pv-pre').value = p; }catch(e){}
  $('pv-pre').addEventListener('change', () => { try{ localStorage.setItem('pv.pre', $('pv-pre').value); }catch(e){} });
  setBase($('pv-base').value);

  fetch(API + '/api/routes').then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then(list => {
    routes = (list || []).filter(r => r.scope === 'online' && Array.isArray(r.points) && r.points.length > 1);
    if(!routes.length){ msg.textContent = 'Nejsou žádné trasy.'; return; }
    msg.hidden = true;
    typeCounts();
    const b = L.latLngBounds([]); routes.forEach(r => r.points.forEach((p, i) => { if(i % 5 === 0) b.extend([p[0], p[1]]); }));
    map.fitBounds(b, { padding:[30, 30] });
    redraw();
  }).catch(e => { msg.textContent = 'Trasy se nepodařilo načíst. ' + (e && e.message ? e.message : ''); });
})();
