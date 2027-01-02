// ---------------------------------------------------------------
// CendurOFF – závody v Atlasu: cílová vlaječka v místě závodu a detail závodu v panelu, kde se jinak otevírá detail trasy
// - poloha je jen přibližná (střed bodů nebo začátek trasy na kilometr), přesné zadání vidí jezdci až po otevření závodu
// - dokud je detail závodu otevřený, ostatní trasy a značky v mapě zmizí; jezdec závodu vidí jeho body nebo trasu
// - obsah panelu je stejný jako v Komunitě → Závody (zavod.js), stáhne se až po klepnutí na vlaječku
// app.js volá attach({ map, panel(), nav() }); odkaz index.html?zavod-info=ID otevře detail rovnou
// ---------------------------------------------------------------
(function(){
  const PARAM = 'zavod-info', KEY = 'cenduroff.racesOff';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const FLAG = '<svg viewBox="0 0 40 44" width="40" height="44" aria-hidden="true"><path d="M6 3v40" stroke="#0E3B2A" stroke-width="4" stroke-linecap="round"/><path d="M8 4h28l-5 9 5 9H8z" fill="#fff" stroke="#0E3B2A" stroke-width="2.5" stroke-linejoin="round"/><path d="M9 5h6v5.5H9zM21 5h6v5.5h-6zM15 10.5h6V16h-6zM27 10.5h4.5L31 13l1.5 3H27zM9 16h6v5H9zM21 16h6v5h-6z" fill="#12291F"/></svg>';
  let o = null, layer = null, task = null, races = [], groups = [], opened = 0, turn = 0, libs = null, on = true;
  try{ on = localStorage.getItem(KEY) !== '1'; }catch(e){}

  async function load(){
    const R = window.CendurRaceRide; if(!R) return;
    let list; try{ list = await R.api('/api/races'); }catch(e){ return; }   // bez signálu Atlas funguje dál, jen bez vlaječek
    const order = r => r.state === 'open' ? (r.ridden ? 2 : 0) : { draft:1, closed:3, confirmed:4 }[r.state];   // stejně jako v záložce Závody
    races = list.filter(r => r.area).sort((a, b) => order(a) - order(b)); place();
  }
  // vidět jsou všechny závody, i dojeté; kde by se vlaječky v daném přiblížení překrývaly, je jedna a pod ní názvy všech
  function place(){
    const px = r => o.map.latLngToContainerPoint(r.area); groups = [];
    races.forEach(r => { const g = groups.find(x => { const d = px(x.races[0]).subtract(px(r)); return Math.abs(d.x) < 150 && Math.abs(d.y) < 70; }); if(g) g.races.push(r); else groups.push({ at:r.area, races:[r] }); });
    layer.clearLayers();
    groups.forEach(g => L.marker(g.at, { alt:'Závody: ' + g.races.map(r => r.title).join(', '), zIndexOffset:600, icon:L.divIcon({ className:'race-flag', iconSize:[40, 44], iconAnchor:[6, 43],
      html:FLAG + '<div>' + g.races.map(r => '<b data-race="' + r.id + '" title="' + esc(r.title) + '">' + esc(r.title) + (r.ridden ? ' ✓' : '') + '</b>').join('') + '</div>' }) })
      .on('click', e => { const b = e.originalEvent && e.originalEvent.target.closest && e.originalEvent.target.closest('[data-race]'); if(!o.nav()) open(b ? Number(b.dataset.race) : g.races[0].id); }).addTo(layer));
  }
  const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src + '?v=' + window.CENDUROFF_WEB_VERSION; s.onload = ok; s.onerror = () => no(new Error('Detail závodu se nepodařilo načíst.')); document.body.appendChild(s); });
  function getLibs(){
    return libs || (libs = (async () => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'public/zavod.css?v=' + window.CENDUROFF_WEB_VERSION; document.head.appendChild(l);
      await script('public/zavod.js');
    })().catch(e => { libs = null; throw e; }));
  }
  function url(id){ try{ const u = new URL(location.href); if(id) u.searchParams.set(PARAM, id); else u.searchParams.delete(PARAM); history.replaceState(null, '', u); }catch(e){} }

  async function open(id){
    const box = o.panel(), n = ++turn;   // zavře případný detail trasy (a tím i předchozí závod)
    opened = id; url(id); document.body.classList.add('race-detail'); box.innerHTML = '<div class="empty-note">Načítání…</div>';
    const g = groups.find(x => x.races.some(r => r.id === id)); if(g) look(L.latLngBounds([g.at]), 12);
    try{
      await getLibs(); if(n !== turn) return;
      box.innerHTML = (g && g.races.length > 1 ? '<div class="race-pick" role="group" aria-label="Závody na tomhle místě">' + g.races.map(r => '<button type="button" data-race="' + r.id + '" aria-pressed="' + (r.id === id) + '">' + esc(r.title) + '</button>').join('') + '</div>' : '') + '<div class="race-box"></div>';
      const pick = box.querySelector('.race-pick'); if(pick) pick.addEventListener('click', ev => { const b = ev.target.closest('[data-race]'); if(b && Number(b.dataset.race) !== opened) open(Number(b.dataset.race)); });
      let fitted = false;
      await window.CendurZavody.mount(box.querySelector('.race-box'), id, { onRace:(race, hits) => { if(n === turn) fitted = draw(race, hits, !fitted) || fitted; } });
    }catch(e){ if(n === turn) box.innerHTML = '<div class="empty-note">' + esc(e.message) + '</div>'; }
  }
  // mapa se posune do volné části vedle panelu
  function look(box, zoom){
    const w = innerWidth, p = document.getElementById('detail-panel').offsetWidth, l = document.getElementById('route-list'), left = l && !l.classList.contains('collapsed') ? l.offsetWidth : 0;
    o.map.fitBounds(box, { paddingTopLeft:[w - p - left > 260 ? left + 50 : 30, 90], paddingBottomRight:[w - p > 260 ? p + 30 : 30, 40], maxZoom:zoom });
  }
  // zadání vidí jen jezdec otevřeného závodu (jinak ho server nepošle)
  function draw(race, hits, fit){
    task.clearLayers(); const line = (race.route_points || []).map(p => [p[0], p[1]]), pts = race.points || [];
    document.body.classList.toggle('race-task', line.length > 1 || pts.length > 0);
    if(line.length > 1){ L.polyline(line, { pane:'race-info', color:window.CendurMaps.shade('#FF6600'), weight:8, interactive:false }).addTo(task); L.polyline(line, { pane:'race-info', color:'#FF6600', weight:5, interactive:false }).addTo(task); }
    pts.forEach(p => L.marker([p.lat, p.lon], { pane:'race-info', interactive:false, icon:L.divIcon({ className:'', iconSize:[30, 30], iconAnchor:[15, 15], html:'<div class="race-dot' + (hits.has(p.no) ? ' ok' : '') + '">' + p.no + '</div>' }) }).addTo(task));
    const all = line.concat(pts.map(p => [p.lat, p.lon])); if(!all.length) return false;
    if(fit) look(L.latLngBounds(all), 15); return true;
  }
  function closed(){ if(!opened) return; opened = 0; turn++; url(0); task.clearLayers(); document.body.classList.remove('race-detail', 'race-task'); load(); }   // počet jezdců i stav se mezitím mohly změnit

  function addToggle(menu){
    if(!menu || menu.querySelector('#races-toggle')) return;
    menu.insertAdjacentHTML('beforeend', '<button type="button" class="layer-opt layer-toggle" id="races-toggle" role="menuitemcheckbox"><span class="layer-check"></span><span class="layer-txt"><b>Závody</b></span></button>');
    const b = menu.querySelector('#races-toggle'), sync = () => { b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); };
    b.addEventListener('click', e => { e.stopPropagation(); on = !on; try{ localStorage.setItem(KEY, on ? '0' : '1'); }catch(err){} sync(); if(on) layer.addTo(o.map); else layer.remove(); });
    sync();
  }
  async function attach(x){
    if(o) return; o = x;
    o.map.createPane('race-info').style.zIndex = 470; layer = L.layerGroup(); if(on) layer.addTo(o.map); task = L.layerGroup().addTo(o.map);
    o.map.on('zoomend', () => { if(!opened) place(); });   // otevřený detail drží svou skupinu
    window.addEventListener('cendur:detail-close', closed);
    const want = Number(new URLSearchParams(location.search).get(PARAM)) || 0;
    await load(); if(groups.length || want) addToggle(document.getElementById('layer-menu')); if(want) open(want);
  }
  window.CendurRaceFlags = { attach };
})();
