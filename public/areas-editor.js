// ---------------------------------------------------------------
// CendurOFF – Nastavení → Oblasti působnosti (v5.109)
// Až 3 oblasti (město + poloměr 5–50 km) s živým náhledem na malé mapě (OpenStreetMap, ČR, přiblížení 6–10).
// Body v mapě jdou tahat myší/prstem. Mapa se stáhne až po rozbalení sekce. Hledání města: Nominatim (zdarma), jen po klepnutí na „Najít“.
// ---------------------------------------------------------------
(function(){
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const $ = id => document.getElementById(id);
  const P = window.CendurPeople;
  if(!$('ob-det') || !P) return;
  const MIN_R = 5;
  // největší poloměr podle počtu oblastí: 1 → 40 km, 2 → 30 km, 3 → 20 km
  const maxR = () => { const n = areas.filter(Boolean).length; return n <= 1 ? 40 : n === 2 ? 30 : 20; };
  let me = null, areas = [null, null, null], visible = false, active = 0, map = null, layer = null, loaded = false, mapReady = false;

  async function api(url, options){
    const o = Object.assign({ credentials:'include' }, options);
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    o.headers = Object.assign({}, o.headers, t ? { Authorization:'Bearer ' + t } : {});
    const res = await fetch(API_URL + url, o);
    let d = null; try{ d = await res.json(); }catch(e){}
    if(!res.ok) throw new Error((d && d.error) || 'Něco se pokazilo.');
    return d;
  }
  const msg = (t, bad) => { const m = $('ob-msg'); m.textContent = t || ''; m.style.color = bad ? '#B3261E' : ''; };
  const setVis = v => { visible = v; $('ob-vis').setAttribute('aria-checked', String(v)); $('ob-vis').classList.toggle('on', v); };

  function apply(d){
    setVis(!!d.visible);
    $('ob-bio').value = d.bio || '';
    areas = [null, null, null];
    (d.areas || []).slice(0, 3).forEach((a, i) => { areas[i] = { label:a.label || '', lat:a.lat, lng:a.lng, radius_km:a.radius_km }; });
  }

  // ---------- mapa ----------
  let shapes = null, pins = [];
  const pinIcon = (i, on, col) => L.divIcon({ className:'ob-pin-w', iconSize:[28, 28], iconAnchor:[14, 14], html:'<div class="ob-pin' + (on ? ' on' : '') + '" style="background:' + col + '">' + (i + 1) + '</div>' });
  function drawShapes(){
    shapes.clearLayers();
    const list = areas.filter(Boolean);
    if(list.length) P.addUser(map, shapes, list, P.color(me ? me.id : 1), 'me');
  }
  function drawPins(){
    layer.clearLayers(); pins = [];
    const col = P.color(me ? me.id : 1);
    areas.forEach((a, i) => {
      if(!a) return;
      const m = L.marker([a.lat, a.lng], { draggable:true, icon:pinIcon(i, i === active, col), zIndexOffset: i === active ? 1000 : 0, keyboard:false }).addTo(layer);
      m.on('mousedown touchstart dragstart', () => setActive(i));
      m.on('drag', () => { const ll = m.getLatLng(); areas[i].lat = ll.lat; areas[i].lng = ll.lng; drawShapes(); });
      m.on('dragend', () => { areas[i].label = 'Vybráno v mapě'; renderRows(); });
      pins[i] = m;
    });
  }
  function draw(fit){
    if(!mapReady) return;
    drawShapes(); drawPins();
    if(fit){
      const pts = []; areas.forEach(a => { if(a) P.shape(a.lat, a.lng, a.radius_km).forEach(p => pts.push(p)); });
      if(pts.length) map.fitBounds(pts, { padding:[16, 16], maxZoom:9 });
    }
  }
  // přepnutí aktivní oblasti bez překreslení řádků a mapy (jen zvýraznění)
  function setActive(i){
    if(active === i) return;
    active = i;
    Array.prototype.forEach.call($('ob-rows').children, (r, k) => r.classList.toggle('on', k === i));
    if(mapReady){ const col = P.color(me ? me.id : 1); pins.forEach((m, k) => { if(m){ m.setIcon(pinIcon(k, k === i, col)); m.setZIndexOffset(k === i ? 1000 : 0); } }); }
  }
  async function openMap(){
    if(mapReady || loaded) return; loaded = true;
    try{
      await P.loadLeaflet();
      $('ob-map').innerHTML = '';
      map = P.newMap($('ob-map')); shapes = L.layerGroup().addTo(map); layer = L.layerGroup().addTo(map); mapReady = true;
      map.on('click', e => {
        const r = areas[active] ? areas[active].radius_km : 20;
        areas[active] = { label: areas[active] ? areas[active].label : '', lat:e.latlng.lat, lng:e.latlng.lng, radius_km:r };
        if(!areas[active].label) areas[active].label = 'Vybráno v mapě';
        renderRows(); draw(false);
      });
      setTimeout(() => { map.invalidateSize(); draw(true); }, 50);
    }catch(e){ loaded = false; $('ob-map').innerHTML = '<p class="s-hint">' + P.esc(e.message) + '</p>'; }
  }

  // ---------- řádky ----------
  function renderRows(){
    const box = $('ob-rows'); box.innerHTML = '';
    const mx = maxR();
    areas.forEach(a => { if(a && a.radius_km > mx) a.radius_km = mx; });
    areas.forEach((a, i) => {
      const row = document.createElement('div'); row.className = 'ob-row' + (i === active ? ' on' : ''); row.dataset.i = i;
      row.innerHTML = '<div class="ob-top"><b>' + (i + 1) + '</b><input type="text" class="ob-city" maxlength="60" placeholder="Město nebo místo" autocomplete="off" value="' + P.esc(a ? a.label : '') + '">' +
        '<button type="button" class="s-btn ob-find">Najít</button>' + (a ? '<button type="button" class="s-btn ob-del" title="Odebrat oblast">×</button>' : '') + '</div>' +
        '<ul class="ob-res" hidden></ul>' +
        '<div class="ob-rad"><input type="range" class="ob-r" min="' + MIN_R + '" max="' + mx + '" step="1" value="' + (a ? a.radius_km : Math.min(20, mx)) + '"' + (a ? '' : ' disabled') + '><span class="ob-rv">' + (a ? a.radius_km + ' km' : 'nenastaveno') + '</span></div>';
      box.appendChild(row);
    });
  }
  async function find(i){
    const row = $('ob-rows').children[i], q = row.querySelector('.ob-city').value.trim(), ul = row.querySelector('.ob-res');
    if(q.length < 2) return;
    ul.hidden = false; ul.innerHTML = '<li class="ob-wait">Hledám…</li>';
    try{
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=cs&countrycodes=cz,sk,pl,de,at&q=' + encodeURIComponent(q));
      const list = await r.json();
      if(!list.length){ ul.innerHTML = '<li class="ob-wait">Nic nenalezeno.</li>'; return; }
      ul.innerHTML = list.map((x, k) => '<li><button type="button" data-k="' + k + '">' + P.esc((x.display_name || '').split(',').slice(0, 3).join(',')) + '</button></li>').join('');
      ul._list = list;
    }catch(e){ ul.innerHTML = '<li class="ob-wait">Hledání se nepovedlo.</li>'; }
  }

  $('ob-rows').addEventListener('click', e => {
    const row = e.target.closest('.ob-row'); if(!row) return;
    const i = Number(row.dataset.i);
    if(e.target.closest('.ob-find')){ setActive(i); find(i); return; }
    if(e.target.closest('.ob-del')){ areas[i] = null; renderRows(); draw(false); return; }
    const pick = e.target.closest('.ob-res button');
    if(pick){
      const x = ($('ob-rows').children[i].querySelector('.ob-res')._list || [])[Number(pick.dataset.k)];
      if(x){
        const lbl = (x.name || (x.display_name || '').split(',')[0] || '').slice(0, 60);
        areas[i] = { label:lbl, lat:Number(x.lat), lng:Number(x.lon), radius_km: areas[i] ? areas[i].radius_km : 20 };
        active = i; renderRows(); draw(true);
      }
      return;
    }
    setActive(i);
  });
  $('ob-rows').addEventListener('input', e => {
    if(!e.target.classList.contains('ob-r')) return;
    const i = Number(e.target.closest('.ob-row').dataset.i); if(!areas[i]) return;
    areas[i].radius_km = Number(e.target.value);
    e.target.closest('.ob-row').querySelector('.ob-rv').textContent = areas[i].radius_km + ' km';
    setActive(i); drawShapes();   // živý náhled
  });
  $('ob-rows').addEventListener('keydown', e => { if(e.key === 'Enter' && e.target.classList.contains('ob-city')){ e.preventDefault(); const i = Number(e.target.closest('.ob-row').dataset.i); setActive(i); find(i); } });

  $('ob-vis').addEventListener('click', () => {
    setVis(!visible);
    if(visible && !areas.some(Boolean)){ $('ob-det').open = true; msg('Nastav aspoň jednu oblast a ulož.'); }
    else msg('Ulož změnu tlačítkem Uložit.');
  });
  $('ob-det').addEventListener('toggle', () => { if($('ob-det').open) openMap(); });

  $('ob-save').addEventListener('click', async () => {
    const list = areas.filter(Boolean);
    if(visible && !list.length){ msg('Pro zobrazení na mapě nastav aspoň jednu oblast.', true); return; }
    $('ob-save').disabled = true; msg('Ukládám…');
    try{
      const d = await api('/api/people/me', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ visible, bio: $('ob-bio').value, areas: list }) });
      apply(d); active = 0; renderRows(); draw(true);
      msg(d.visible ? 'Uloženo. Na mapě Lidé tě ostatní uvidí.' : 'Uloženo. Na mapě Lidé nejsi vidět.');
    }catch(e){ msg(e.message, true); }
    finally{ $('ob-save').disabled = false; }
  });

  (async function init(){
    try{ me = await api('/api/auth/me'); }catch(e){ return; }
    try{ apply(await api('/api/people/me')); }catch(e){ /* server ještě nenasazen – editor zůstane prázdný */ }
    renderRows();
    if(location.hash === '#oblasti'){ $('ob-det').open = true; $('oblasti').scrollIntoView(); }
  })();
})();
