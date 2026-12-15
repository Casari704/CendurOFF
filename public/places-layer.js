// ---------------------------------------------------------------
// CendurOFF – vrstva „Zajímavá místa“ v Atlasu (v5.135)
// - žlutá hvězdička = místo přidané uživateli v Komunitě → Místa (jen ta, která mají souřadnice)
// - ve výchozím stavu vypnuto; zapíná se v nabídce map. Data se stahují jen pro aktuální záběr
//   (od přiblížení 9, po 700 ms klidu mapy), max. 300 značek, bez fotek a komentářů
// ---------------------------------------------------------------
(function(){
  const API = () => window.CENDUROFF_API_URL || '';
  const CATS = { vyhlidka:'Vyhlídka', obcerstveni:'Občerstvení', terenni:'Terénní zajímavost', pamatka:'Památka', priroda:'Příroda', opustene:'Opuštěné místo', ostatni:'Ostatní' };
  const MIN_ZOOM = 9;
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 6.1 6.7.8-4.9 4.6 1.3 6.6L12 17.4l-6 3.3 1.3-6.6L2.4 9.5l6.7-.8z" fill="#FACC15" stroke="#B45309" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  let on = (() => { try{ return localStorage.getItem('cenduroff.placesOn') === '1'; }catch(e){ return false; } })();
  let map = null, layer = null, timer = 0, cacheKey = '';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const say = (m, ms) => { if(typeof window.toast === 'function') window.toast(m, ms); };

  function icon(){
    return L.divIcon({ className:'plc-marker', html:'<div class="plc-star">' + STAR + '</div>', iconSize:[26, 26], iconAnchor:[13, 13], popupAnchor:[0, -12] });
  }
  function popup(p){
    const el = document.createElement('div'); el.className = 'plc-pop';
    let h = '<b>' + esc(p.name) + '</b><small>' + esc(CATS[p.category] || 'Místo') + (p.locality ? ' · ' + esc(p.locality) : '') + '</small>';
    if(p.description) h += '<p>' + esc(p.description) + (p.description.length >= 160 ? '…' : '') + '</p>';
    h += '<a href="komunita.html#mista">Všechna místa v Komunitě</a>';
    el.innerHTML = h;
    return el;
  }
  function render(list){
    layer.clearLayers();
    (list || []).forEach(p => {
      if(!isFinite(p.lat) || !isFinite(p.lon)) return;
      L.marker([p.lat, p.lon], { icon: icon(), keyboard:false, title: p.name }).addTo(layer).bindPopup(() => popup(p), { maxWidth: 260 });
    });
  }
  async function load(){
    if(!map || !on) return;
    if(map.getZoom() < MIN_ZOOM){ layer.clearLayers(); cacheKey = ''; return; }
    const b = map.getBounds(), r = v => v.toFixed(2);
    const key = [r(b.getSouth()), r(b.getWest()), r(b.getNorth()), r(b.getEast())].join(',');
    if(key === cacheKey) return;
    try{
      const q = [b.getSouth() - 0.01, b.getWest() - 0.01, b.getNorth() + 0.01, b.getEast() + 0.01].map(v => v.toFixed(4)).join(',');
      const res = await fetch(API() + '/api/places/map?bbox=' + q);
      if(!res.ok) return;
      const list = await res.json(); cacheKey = key; render(list);
    }catch(e){ /* bez signálu – zkusí se při dalším pohybu mapy */ }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(load, 700); };
  function applyVisible(){
    if(!map || !layer) return;
    if(on){ if(!map.hasLayer(layer)) map.addLayer(layer); cacheKey = ''; load(); }
    else if(map.hasLayer(layer)) map.removeLayer(layer);
  }

  // přepínač „Zajímavá místa“ v nabídce podkladových map
  function addToggle(menu){
    if(!menu || menu.querySelector('#places-toggle')) return;
    if(!menu.querySelector('.layer-menu-sep')) menu.insertAdjacentHTML('beforeend', '<div class="layer-menu-title layer-menu-sep">Na mapě zobrazit</div>');
    menu.insertAdjacentHTML('beforeend', '<button type="button" class="layer-opt layer-toggle" id="places-toggle" role="menuitemcheckbox" aria-checked="false"><span class="layer-check"></span><span class="plc-ico">' + STAR + '</span><span>Zajímavá místa</span></button>');
    const b = menu.querySelector('#places-toggle');
    const sync = () => { b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); };
    b.addEventListener('click', e => {
      e.stopPropagation();   // nabídka zůstane otevřená
      on = !on;
      try{ localStorage.setItem('cenduroff.placesOn', on ? '1' : '0'); }catch(err){}
      sync(); applyVisible();
      say(on ? 'Zajímavá místa zobrazena (od přiblížení ' + MIN_ZOOM + ').' : 'Zajímavá místa skryta.', 2200);
    });
    sync();
  }

  window.CendurPlaces = {
    attach(m){
      if(map) return;
      map = m; layer = L.layerGroup(); if(on) layer.addTo(map);
      map.on('moveend', schedule);
      load();
    },
    addToggle
  };
})();
