// ---------------------------------------------------------------
// CendurOFF – vrstva „Síť tras (ČR)“ (v5.262)
// Pomocná síť pro číslování tras: svislé čáry 1–13 (liché, číslují se od západu na východ)
// a vodorovné čáry 2–8 (sudé, od jihu na sever). Buňka sítě se jmenuje podle své spodní a levé
// čáry, např. „4/11“ = nad vodorovnou 4 a napravo od svislé 11 (stejně číslují trasy: grid.js na serveru). Vrstva se kreslí jen na mapě (žádná data ze serveru), ve výchozím stavu je vypnutá.
// Polohy čar jsou na jednom místě níže (GRID) a dají se snadno upravit.
// ---------------------------------------------------------------
(function(){
  const GRID = {
    lon0: 12.6,                       // poloha svislé čáry č. 1 (° v. d.)
    dlon: 1.0,                        // vzdálenost sousedních svislých čar
    lats: [49.0, 49.5, 50.0, 50.5],   // vodorovné čáry 2, 4, 6, 8 (° s. š.), od jihu
    south: 48.4, north: 51.2, west: 11.9, east: 19.4   // rozsah kreslených čar
  };
  const KEY = 'cenduroff.gridOn';
  const COLOR = '#1E2A1E';
  const ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3v18M16 3v18M3 8h18M3 16h18" fill="none" stroke="#1E2A1E" stroke-width="1.8" stroke-linecap="round"/></svg>';
  let on = !/[?&]zavod=/.test(location.search) && (() => { try{ return localStorage.getItem(KEY) === '1'; }catch(e){ return false; } })();
  let map = null, group = null, vMarks = [], hMarks = [];
  const say = (m, ms) => { if(typeof window.toast === 'function') window.toast(m, ms); };

  const vLines = [];   // { n, lon }
  for(let i = 0; i < 7; i++) vLines.push({ n: 1 + 2 * i, lon: GRID.lon0 + i * GRID.dlon });
  const hLines = GRID.lats.map((lat, i) => ({ n: 2 + 2 * i, lat }));

  function label(txt, cls){
    return L.divIcon({ className: 'grid-mark', html: '<span class="' + cls + '">' + txt + '</span>', iconSize: [0, 0] });
  }
  function build(){
    group = L.layerGroup();
    if(!map.getPane('grid')){ const p = map.createPane('grid'); p.style.zIndex = 396; p.style.pointerEvents = 'none'; }
    const st = { pane: 'grid', color: COLOR, weight: 1.4, opacity: 0.55, dashArray: '7 6', interactive: false };
    vLines.forEach(v => L.polyline([[GRID.south, v.lon], [GRID.north, v.lon]], st).addTo(group));
    hLines.forEach(h => L.polyline([[h.lat, GRID.west], [h.lat, GRID.east]], st).addTo(group));
    const mk = (ll, html, cls) => L.marker(ll, { pane: 'grid', icon: label(html, cls), interactive: false, keyboard: false });
    // popisky čísel čar (posouvají se podle pohledu, aby byly vždy vidět)
    vMarks = vLines.map(v => ({ v, m: mk([GRID.north, v.lon], v.n, 'grid-lbl').addTo(group) }));
    hMarks = hLines.map(h => ({ h, m: mk([h.lat, GRID.west], h.n, 'grid-lbl').addTo(group) }));
    // názvy buněk (spodní/levá čára) uprostřed buněk
    vLines.forEach((v, i) => {
      const lon = i === vLines.length - 1 ? v.lon + GRID.dlon / 4 : v.lon + GRID.dlon / 2;
      hLines.forEach((h, j) => {
        const lat = j === hLines.length - 1 ? h.lat + 0.25 : h.lat + (hLines[j + 1].lat - h.lat) / 2;
        mk([lat, lon], h.n + '/' + v.n, 'grid-cell').addTo(group);
      });
    });
  }
  function reposition(){
    if(!map || !group || !map.hasLayer(group)) return;
    const b = map.getBounds(), size = map.getSize(), c = map.getCenter();
    const latV = map.containerPointToLatLng([0, Math.round(size.y * 0.3)]).lat;
    const k = Math.max(0, Math.min(vLines.length - 1, Math.floor((c.lng - GRID.lon0) / GRID.dlon)));
    const lonH = GRID.lon0 + k * GRID.dlon + GRID.dlon / 2;
    vMarks.forEach(o => { o.m.setLatLng([latV, o.v.lon]); o.m.setOpacity(o.v.lon >= b.getWest() && o.v.lon <= b.getEast() ? 1 : 0); });
    hMarks.forEach(o => { o.m.setLatLng([o.h.lat, lonH]); o.m.setOpacity(o.h.lat >= b.getSouth() && o.h.lat <= b.getNorth() ? 1 : 0); });
  }
  function apply(){
    if(!map) return;
    if(!group) build();
    if(on){ if(!map.hasLayer(group)) map.addLayer(group); reposition(); }
    else if(map.hasLayer(group)) map.removeLayer(group);
  }
  function addToggle(menu){
    if(!menu || menu.querySelector('#grid-toggle')) return;
    if(!menu.querySelector('.layer-menu-sep')) menu.insertAdjacentHTML('beforeend', '<div class="layer-menu-title layer-menu-sep">Na mapě zobrazit</div>');
    menu.insertAdjacentHTML('beforeend', '<button type="button" class="layer-opt layer-toggle" id="grid-toggle" role="menuitemcheckbox" aria-checked="false"><span class="layer-check"></span><span class="plc-ico">' + ICO + '</span><span>Síť tras (ČR)</span></button>');
    const b = menu.querySelector('#grid-toggle');
    const sync = () => { b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); };
    b.addEventListener('click', e => {
      e.stopPropagation();   // nabídka zůstane otevřená
      on = !on;
      try{ localStorage.setItem(KEY, on ? '1' : '0'); }catch(err){}
      sync(); apply();
      say(on ? 'Síť tras zobrazena.' : 'Síť tras skryta.', 1800);
    });
    sync();
  }
  window.CendurGrid = {
    attach(m, menu){
      if(map){ addToggle(menu); return; }
      map = m;
      map.on('move', reposition);
      addToggle(menu);
      apply();
    },
    GRID
  };
})();
