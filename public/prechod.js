// ---------------------------------------------------------------
// CendurOFF – plynulý přechod Atlas ↔ plánovač (v5.300)
// Atlas i plánovač zůstávají samostatné stránky, předají si ale polohu mapy a trasu, takže to vypadá jako přepnutí režimu:
//   Atlas → start(url, id)  uloží výřez mapy (a upravovanou trasu) a otevře plánovač na stejném místě
//   plánovač → back({ route, msg })  vrátí se na stejné místo v Atlasu, otevře trasu a ukáže hlášku
// Stav je v sessionStorage (jen v tomhle okně prohlížeče).
// ---------------------------------------------------------------
window.CendurPrechod = (function(){
  const IN = 'cendur.edit', OUT = 'cendur.back', LOST = 'cendur.lost';
  const get = k => { try{ return JSON.parse(sessionStorage.getItem(k) || 'null'); }catch(e){ return null; } };
  const put = (k, v) => { try{ if(v) sessionStorage.setItem(k, JSON.stringify(v)); else sessionStorage.removeItem(k); }catch(e){} };

  // Výřez = místo uprostřed okna (ne uprostřed mapy): mapa má na každé stránce jinou velikost, na displeji se ale nesmí pohnout.
  const offset = map => { const r = map.getContainer().getBoundingClientRect(); return [window.innerWidth / 2 - r.left, window.innerHeight / 2 - r.top]; };
  function viewOf(map){ const c = map.containerPointToLatLng(offset(map)); return { c:[c.lat, c.lng], z:map.getZoom() }; }
  function apply(map, v){
    if(!v || !Array.isArray(v.c) || !isFinite(v.c[0]) || !isFinite(v.c[1]) || !isFinite(v.z)) return false;
    const s = map.getSize(), o = offset(map), p = map.project(v.c, v.z);
    map.setView(map.unproject([p.x + s.x / 2 - o[0], p.y + s.y / 2 - o[1]], v.z), v.z, { animate:false });
    return true;
  }

  let atlas = null;   // Atlas sem dá { map(), busy() }
  // jede se nebo se nahrává → do úprav se nejde, ať se jízda omylem nepřeruší
  function blocked(){
    if(!atlas || !atlas.busy()) return false;
    if(window.CendurHeader) CendurHeader.ask({ title:'Teď jedeš', msg:'Kreslit a upravovat trasy jde až po ukončení navigace a záznamu jízdy.', yes:{ label:'Rozumím' } });
    return true;
  }
  function remember(id){ const m = atlas && atlas.map(); put(IN, m ? { id: id || null, v: viewOf(m) } : null); }
  const mark = url => atlas ? url + (url.includes('?') ? '&' : '?') + 'od=atlas' : url;
  function start(url, id){ remember(id); location.href = mark(url); }

  // plánovač: přišel jsem z Atlasu? (platí i po obnovení stránky, ne po otevření plánovače odjinud)
  function enter(){
    const q = new URLSearchParams(location.search), nav = (performance.getEntriesByType('navigation')[0] || {}).type;
    const c = get(IN), id = Number(q.get('trasa')) || 0;
    if(c && (q.get('od') === 'atlas' ? !(id && c.id && id !== Number(c.id)) : nav !== 'navigate')) return c;
    put(IN, null); return null;
  }
  function back(map, o){
    const id = o && o.route;
    put(IN, null); put(OUT, { v: viewOf(map), route: id || null, msg: (o && o.msg) || '' }); put(LOST, o && o.lost ? { id: id || null, d: o.lost } : null);
    location.replace('index.html?atlas=1' + (id ? '&trasa=' + id : ''));
  }
  function arrived(){ const b = get(OUT); put(OUT, null); const l = get(LOST); put(LOST, null); if(b && l) offerUndo(l); return b; }
  // plánování ukončené bez uložení: Atlas chvíli nabízí návrat, neptá se předem
  function offerUndo(l){
    const el = document.createElement('div'); el.className = 'toast pr-undo'; el.setAttribute('role', 'status');
    el.innerHTML = '<span>Změny se neuložily</span><button type="button">Vrátit</button>';
    el.querySelector('button').addEventListener('click', () => {
      if(blocked()) return;
      try{ localStorage.setItem('cenduroff.planner.draft', JSON.stringify(l.d)); }catch(e){}
      start('planovac.html?vratit=1' + (l.id ? '&trasa=' + l.id : ''), l.id);
    });
    document.body.appendChild(el); setTimeout(() => el.remove(), 8000);
  }

  return { attachAtlas: a => { atlas = a; }, blocked, start, mark, remember, enter, back, arrived, viewOf, apply };
})();
