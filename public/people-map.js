// ---------------------------------------------------------------
// CendurOFF – Web → Lidé (v5.109): mapa oblastí působnosti členů (OpenStreetMap, jen ČR, přiblížení 6–10)
// Klepnutím do mapy se ukáže, kdo tam jezdí. Oblasti různých lidí se překrývají (průhledná výplň).
// Data: GET /api/people (jedním dotazem, server je drží 2 min v mezipaměti prohlížeče).
// ---------------------------------------------------------------
(function(){
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const $ = id => document.getElementById(id);
  const P = window.CendurPeople;
  let map = null, layer = null, polys = [], people = [], me = null, built = false;

  async function api(url){
    const o = { credentials:'include' };
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    if(t) o.headers = { Authorization:'Bearer ' + t };
    const res = await fetch(API_URL + url, o);
    let d = null; try{ d = await res.json(); }catch(e){}
    if(!res.ok) throw new Error((d && d.error) || 'Něco se pokazilo.');
    return d;
  }
  const ROLE = { admin:'admin', moderator:'moderátor' };

  function cta(mine){
    const box = $('pm-cta'); if(!mine){ box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = mine.visible
      ? '<span>Jsi na mapě (' + mine.areas.length + (mine.areas.length === 1 ? ' oblast' : mine.areas.length < 5 ? ' oblasti' : ' oblastí') + ').</span><a href="nastaveni.html#oblasti">Upravit nebo skrýt</a>'
      : '<span>Zatím nejsi na mapě vidět. Zobraz se i ty, ať tě ostatní najdou a napíšou ti.</span><a class="pm-go" href="nastaveni.html#oblasti">Nastavit oblasti</a>';
  }

  function who(lat, lng){
    const hit = [];
    polys.forEach(x => { if(P.inside(x.poly, lat, lng) && !hit.some(h => h.p.id === x.p.id)) hit.push({ p:x.p }); });
    const box = $('pm-who');
    if(!hit.length){ box.innerHTML = '<p class="k-note">Tady zatím nikdo nejezdí.</p>'; return; }
    box.innerHTML = '<p class="k-note">Tady jezdí (' + hit.length + '):</p>' + hit.map(h => {
      const p = h.p, ar = p.areas.map(a => P.esc(a.label || 'oblast') + ' · ' + a.r + ' km').join(', ');
      return '<div class="pm-card"><i class="pm-dot" style="background:' + P.color(p.id) + '"></i><div class="pm-txt"><b>' + P.esc(p.nick) + '</b>' + (ROLE[p.role] ? ' <small>' + ROLE[p.role] + '</small>' : '') +
        (p.bio ? '<div>' + P.esc(p.bio) + '</div>' : '') + '<small>' + ar + '</small></div>' +
        (me && me.id === p.id ? '<span class="pm-me">to jsi ty</span>' : '<a class="k-btn pm-msg" href="komunita.html#zpravy-u=' + p.id + '">Napsat</a>') + '</div>';
    }).join('');
  }

  function draw(){
    layer.clearLayers(); polys = [];
    people.forEach(p => p.areas.forEach((a, i) => {
      const poly = P.shape(a.lat, a.lng, a.r, p.id * 10 + i), col = P.color(p.id);
      L.polygon(poly, { color:col, weight:1.5, fillColor:col, fillOpacity:0.17, interactive:false }).addTo(layer);
      polys.push({ poly, p });
    }));
  }

  async function open(user){
    me = user;
    const host = $('pm-map');
    if(!me){ host.innerHTML = '<p class="k-empty">Mapu Lidé vidí přihlášení členové. Přihlas se.</p>'; return; }
    try{
      const [, data] = await Promise.all([P.loadLeaflet(), api('/api/people')]);
      people = data;
      host.innerHTML = '';
      map = P.newMap(host); layer = L.layerGroup().addTo(map); built = true;
      draw();
      map.on('click', e => who(e.latlng.lat, e.latlng.lng));
      $('pm-who').innerHTML = people.length ? '<p class="k-note">Klepni do mapy a uvidíš, kdo tam jezdí.</p>' : '<p class="k-note">Zatím se nikdo nezobrazil. Buď první.</p>';
      api('/api/people/me').then(cta).catch(() => {});
      setTimeout(() => map.invalidateSize(), 50);
    }catch(e){ host.innerHTML = '<p class="k-empty">' + P.esc(e.message || 'Mapu se nepodařilo načíst.') + '</p>'; }
  }
  function show(){ if(built){ setTimeout(() => map.invalidateSize(), 50); api('/api/people/me').then(cta).catch(() => {}); } }

  window.CendurLide = { open, show };
})();
