// ---------------------------------------------------------------
// CendurOFF – hlášení problémů na trase (v5.68), Atlas
// - značky s vykřičníkem v mapě (od přiblížení 9), data se stahují jen pro aktuální záběr
// - tlačítko „!“ u ovládání navigace a „Nahlásit problém“ v detailu trasy
// - hlásit smí ten, kdo trasu projel (ověřuje server; GPS není potřeba); místo se vybere z polohy GPS nebo klepnutím na trasu
// ---------------------------------------------------------------
(function(){
  const API = () => window.CENDUROFF_API_URL || '';
  const TYPES = { prekazka:'Překážka', zavrena:'Zavřená cesta', jine:'Jiné' };
  const STATUS = { open:'nahlášeno', verified:'ověřeno' };
  const MAX_WORDS = 25, MAX_CHARS = 200, MIN_ZOOM = 9, NEAR_M = 300;
  let on = (() => { try{ return localStorage.getItem('cenduroff.issuesOn') !== '0'; }catch(e){ return true; } })();
  let map = null, ctx = null, layer = null, timer = 0, cacheKey = '', pickCleanup = null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const say = (m, ms) => (ctx && ctx.toast) ? ctx.toast(m, ms) : window.toast && window.toast(m, ms);
  const words = s => (String(s).match(/\S+/g) || []).length;
  const user = () => ctx && ctx.user ? ctx.user() : null;

  async function call(path, opt){
    const o = Object.assign({ credentials:'include', headers:{} }, opt || {});
    try{ const t = localStorage.getItem('cenduroff.token'); if(t) o.headers.Authorization = 'Bearer ' + t; }catch(e){}
    if(o.body && !o.headers['Content-Type']) o.headers['Content-Type'] = 'application/json';
    const res = await fetch(API() + path, o);
    let d = null; try{ d = await res.json(); }catch(e){}
    if(!res.ok) throw new Error((d && d.error) || 'Něco se pokazilo.');
    return d;
  }

  // nejbližší bod na trase (rovinná aproximace): { lat, lng, dist (m) }
  function snap(points, lat, lng){
    if(!Array.isArray(points) || !points.length) return null;
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
    let best = null;
    const test = (a, b) => {
      const ax = (a[1] - lng) * kx, ay = (a[0] - lat) * ky, bx = (b[1] - lng) * kx, by = (b[0] - lat) * ky;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const x = ax + t * dx, y = ay + t * dy, d = Math.hypot(x, y);
      if(!best || d < best.dist) best = { lat: lat + y / ky, lng: lng + x / kx, dist: d };
    };
    if(points.length === 1) test(points[0], points[0]);
    for(let i = 1; i < points.length; i++) test(points[i - 1], points[i]);
    return best;
  }

  // ---------- značky v mapě ----------
  function icon(it){
    return L.divIcon({ className:'iss-marker', html:'<div class="iss-ico' + (it.status === 'verified' ? ' ver' : '') + '">!</div>', iconSize:[24, 24], iconAnchor:[12, 12], popupAnchor:[0, -11] });
  }
  const fmtDate = iso => { const d = new Date(iso); return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear(); };
  function popup(it){
    const el = document.createElement('div'); el.className = 'iss-pop';
    const u = user();
    let h = '<b>' + esc(TYPES[it.type] || 'Problém') + '</b><span class="iss-st ' + it.status + '">' + (STATUS[it.status] || '') + '</span>';
    if(it.text) h += '<p>' + esc(it.text) + '</p>';
    h += '<small>' + esc(it.route_name) + ' · ' + esc(it.nick || 'smazaný účet') + ' · ' + fmtDate(it.created_at) + '</small>';
    if(it.confirms || it.rejects) h += '<small>Potvrdilo ' + it.confirms + ' · odmítlo ' + it.rejects + '</small>';
    let btns = '';
    if(u && !it.mine) btns += '<button type="button" data-v="confirm"' + (it.my_vote === 'confirm' ? ' class="on"' : '') + '>Potvrdit</button><button type="button" data-v="reject"' + (it.my_vote === 'reject' ? ' class="on"' : '') + '>Už neplatí</button>';
    if(it.can_manage){
      if(it.status !== 'verified') btns += '<button type="button" data-s="verified">Ověřeno</button>';
      btns += '<button type="button" data-s="fixed">Vyřešeno</button><button type="button" data-s="rejected">Zamítnout</button>';
    }
    if(u && it.mine) btns += '<button type="button" data-edit="1">Upravit</button>';
    if(u && (it.mine || it.can_manage)) btns += '<button type="button" data-del="1" class="danger">Smazat</button>';
    if(btns) h += '<div class="iss-act">' + btns + '</div><div class="iss-err" hidden></div>';
    el.innerHTML = h;
    el.addEventListener('click', async e => {
      const b = e.target.closest('button'); if(!b) return;
      const err = el.querySelector('.iss-err'); if(err) err.hidden = true;
      if(b.dataset.edit){ editForm(el, it); return; }
      try{
        if(b.dataset.v){
          const p = ctx.pos && ctx.pos();
          await call('/api/issues/' + it.id + '/vote', { method:'POST', body: JSON.stringify({ vote: b.dataset.v, gps: p ? { lat:p[0], lng:p[1] } : null }) });
          say(b.dataset.v === 'confirm' ? 'Děkujeme, potvrzeno.' : 'Děkujeme, zaznamenáno.');
        }else if(b.dataset.s){
          await call('/api/issues/' + it.id + '/status', { method:'POST', body: JSON.stringify({ status: b.dataset.s }) });
        }else if(b.dataset.del){
          await call('/api/issues/' + it.id, { method:'DELETE' });
        }
        map.closePopup(); cacheKey = ''; load();
      }catch(ex){ if(err){ err.textContent = ex.message; err.hidden = false; } else say(ex.message, 4000); }
    });
    return el;
  }
  // úprava vlastního hlášení přímo v bublině
  function editForm(el, it){
    el.innerHTML = '<div class="iss-types">' + Object.keys(TYPES).map(k => '<button type="button" data-t="' + k + '"' + (k === it.type ? ' class="on"' : '') + '>' + TYPES[k] + '</button>').join('') + '</div>' +
      '<textarea class="iss-text" rows="2" maxlength="' + MAX_CHARS + '" placeholder="Krátký popis"></textarea><div class="iss-err" hidden></div>' +
      '<div class="iss-act"><button type="button" data-save="1">Uložit</button><button type="button" data-back="1">Zrušit</button></div>';
    const ta = el.querySelector('textarea'); ta.value = it.text || '';
    let type = it.type;
    el.onclick = null;
    el.addEventListener('click', async e => {
      const b = e.target.closest('button'); if(!b) return; e.stopPropagation();
      if(b.dataset.t){ type = b.dataset.t; el.querySelectorAll('.iss-types button').forEach(x => x.classList.toggle('on', x === b)); }
      else if(b.dataset.back){ map.closePopup(); }
      else if(b.dataset.save){
        const text = ta.value.replace(/\s+/g, ' ').trim(), err = el.querySelector('.iss-err');
        if(words(text) > MAX_WORDS){ err.textContent = 'Popis může mít nejvýš ' + MAX_WORDS + ' slov.'; err.hidden = false; return; }
        try{ await call('/api/issues/' + it.id, { method:'PATCH', body: JSON.stringify({ type, text }) }); map.closePopup(); cacheKey = ''; load(); say('Hlášení upraveno.'); }
        catch(ex){ err.textContent = ex.message; err.hidden = false; }
      }
    });
  }
  function render(list){
    layer.clearLayers();
    list.forEach(it => { const m = L.marker([it.lat, it.lng], { icon: icon(it), keyboard:false, zIndexOffset: 800 }); m.bindPopup(() => popup(it), { minWidth: 200, maxWidth: 260 }); m.addTo(layer); });
  }
  async function load(){
    if(!map || !on) return;
    if(map.getZoom() < MIN_ZOOM){ layer.clearLayers(); cacheKey = ''; return; }
    const b = map.getBounds(), r = v => v.toFixed(2);
    const key = [r(b.getSouth()), r(b.getWest()), r(b.getNorth()), r(b.getEast())].join(',');
    if(key === cacheKey) return;
    try{ const list = await call('/api/issues?bbox=' + [b.getSouth() - 0.01, b.getWest() - 0.01, b.getNorth() + 0.01, b.getEast() + 0.01].map(v => v.toFixed(4)).join(',')); cacheKey = key; render(list); }
    catch(e){ /* bez signálu – zkusí se při dalším pohybu mapy */ }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(load, 700); };

  // ---------- výběr místa klepnutím na trasu ----------
  function pickOnRoute(route, done){
    const list = Array.isArray(route) ? route : [route];
    if(pickCleanup) pickCleanup();
    const bar = document.createElement('div'); bar.className = 'iss-pickbar';
    bar.innerHTML = '<span>Klepni na trasu v mapě, kde je problém</span><button type="button">Zrušit</button>';
    document.body.appendChild(bar);
    const el = map.getContainer();
    const onClick = ev => {
      ev.stopPropagation(); ev.preventDefault();
      const ll = map.mouseEventToLatLng(ev); let s = null, hit = null;
      // v5.269: měří se vůči přesným bodům trasy i vůči čáře, která je nakreslená na mapě (seznam tras), kdyby se lišily
      const cand = list.slice();
      try{ list.forEach(r => { const c = ctx && ctx.routes && ctx.routes()[r.id]; if(c && c !== r && Array.isArray(c.points) && c.points.length) cand.push(c); }); }catch(e){}
      cand.forEach(r => { const x = snap(r.points, ll.lat, ll.lng); if(x && (!s || x.dist < s.dist)){ s = x; hit = r; } });
      const tol = Math.max(40, 50 * 156543 * Math.cos(ll.lat * Math.PI / 180) / Math.pow(2, map.getZoom()));   // ~50 px od čáry, nejméně 40 m
      if(!s || s.dist > tol){ say(s ? 'Klepni blíž k trase (nejbližší bod je ' + Math.round(s.dist) + ' m daleko).' : 'Klepni blíž k trase.', 3000); return; }
      cleanup(); done({ lat: s.lat, lng: s.lng, route: hit });
    };
    function cleanup(){ el.removeEventListener('click', onClick, true); bar.remove(); pickCleanup = null; }
    bar.querySelector('button').addEventListener('click', () => { cleanup(); done(null); });
    el.addEventListener('click', onClick, true);
    pickCleanup = cleanup;
  }

  // ---------- okno „Nahlásit problém“ ----------
  function report(route, startPos){
    const u = user();
    if(!u){ say('Pro hlášení problému se přihlas.'); return; }
    if(!route || !Array.isArray(route.points)) return;
    if(route.scope && route.scope !== 'online'){ say('Problémy se hlásí jen u veřejných tras.'); return; }
    const gps = ctx.pos && ctx.pos();
    let loc = startPos || null;
    if(!loc && gps){ const s = snap(route.points, gps[0], gps[1]); if(s && s.dist <= NEAR_M) loc = { lat: s.lat, lng: s.lng }; }
    let type = '';
    const box = document.createElement('div'); box.className = 'iss-modal';
    box.innerHTML = '<div class="iss-box" role="dialog" aria-modal="true" aria-label="Nahlásit problém"><button type="button" class="iss-x" aria-label="Zavřít">×</button>' +
      '<b class="iss-t">Nahlásit problém</b><div class="iss-route"></div>' +
      '<div class="iss-types">' + Object.keys(TYPES).map(k => '<button type="button" data-t="' + k + '">' + TYPES[k] + '</button>').join('') + '</div>' +
      '<textarea class="iss-text" rows="2" maxlength="' + MAX_CHARS + '" placeholder="Krátký popis (nejvýš ' + MAX_WORDS + ' slov)"></textarea><div class="iss-cnt">0 / ' + MAX_WORDS + ' slov</div>' +
      '<div class="iss-loc"></div><div class="iss-msg" hidden></div>' +
      '<div class="iss-btns"><button type="button" class="iss-send">Odeslat</button><button type="button" class="iss-cancel">Zrušit</button></div></div>';
    document.body.appendChild(box);
    const q = s => box.querySelector(s), ta = q('.iss-text'), msg = q('.iss-msg'), send = q('.iss-send');
    q('.iss-route').textContent = route.name || '';
    const close = () => { box.remove(); };
    const drawLoc = () => {
      q('.iss-loc').innerHTML = (loc ? '<span class="ok">Místo na trase je vybrané.</span> ' : '<span>Místo zatím není vybrané.</span> ') + '<button type="button" class="iss-pick">' + (loc ? 'Změnit na mapě' : 'Vybrat na mapě') + '</button>';
      send.disabled = !loc || !type;
    };
    q('.iss-types').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if(!b) return; type = b.dataset.t; box.querySelectorAll('.iss-types button').forEach(x => x.classList.toggle('on', x === b)); drawLoc(); });
    ta.addEventListener('input', () => { const n = words(ta.value); q('.iss-cnt').textContent = n + ' / ' + MAX_WORDS + ' slov'; q('.iss-cnt').classList.toggle('over', n > MAX_WORDS); });
    q('.iss-loc').addEventListener('click', e => {
      if(!e.target.closest('.iss-pick')) return;
      box.hidden = true;
      pickOnRoute(route, p => { box.hidden = false; if(p) loc = p; drawLoc(); });
    });
    q('.iss-x').addEventListener('click', close); q('.iss-cancel').addEventListener('click', close);
    box.addEventListener('click', e => { if(e.target === box) close(); });
    send.addEventListener('click', async () => {
      const text = ta.value.replace(/\s+/g, ' ').trim();
      msg.hidden = true;
      if(words(text) > MAX_WORDS){ msg.textContent = 'Popis může mít nejvýš ' + MAX_WORDS + ' slov.'; msg.hidden = false; return; }
      if(type === 'jine' && text.length < 3){ msg.textContent = 'U druhu „Jiné“ napiš krátký popis.'; msg.hidden = false; return; }
      send.disabled = true;
      try{
        const p = ctx.pos && ctx.pos();
        await call('/api/issues', { method:'POST', body: JSON.stringify({ route_id: route.id, type, text, lat: loc.lat, lng: loc.lng, gps: p ? { lat:p[0], lng:p[1] } : null }) });
        close(); say('Problém je nahlášený, děkujeme.'); cacheKey = ''; load();
        map.setView([loc.lat, loc.lng], Math.max(map.getZoom(), 15));
      }catch(ex){ msg.textContent = ex.message; msg.hidden = false; send.disabled = false; }
    });
    drawLoc();
  }

  // rychlé hlášení u navigace: místo = moje poloha na trase, ptá se jen na druh (4 dlaždice, Zrušit s odpočtem)
  function quickReport(route, loc){
    const SEC = 8;
    const box = document.createElement('div'); box.className = 'iss-quick';
    box.innerHTML = '<div class="iss-qt">Nahlásit problém na mém místě</div><div class="iss-qgrid">' +
      Object.keys(TYPES).map(k => '<button type="button" data-t="' + k + '">' + TYPES[k] + '</button>').join('') +
      '<button type="button" class="iss-qcancel"></button></div>';
    document.body.appendChild(box);
    let left = SEC, timer = null;
    const cancelBtn = box.querySelector('.iss-qcancel');
    const close = () => { clearInterval(timer); box.remove(); };
    const tick = () => { cancelBtn.textContent = 'Zrušit (' + left + ')'; if(left-- <= 0) close(); };
    tick(); timer = setInterval(tick, 1000);
    cancelBtn.addEventListener('click', close);
    box.addEventListener('click', async e => {
      const b = e.target.closest('[data-t]'); if(!b) return;
      clearInterval(timer); box.querySelectorAll('button').forEach(x => x.disabled = true);
      try{
        const p = ctx.pos && ctx.pos();
        await call('/api/issues', { method:'POST', body: JSON.stringify({ route_id: route.id, type: b.dataset.t, text: '', lat: loc.lat, lng: loc.lng, gps: p ? { lat:p[0], lng:p[1] } : null }) });
        close(); say('Problém je nahlášený. Upravit nebo smazat ho půjde klepnutím na značku v mapě.', 5000); cacheKey = ''; load();
      }catch(ex){ close(); say(ex.message, 5000); }
    });
  }

  // tlačítko „!“ u navigace: najde trasu, u které právě jsem
  function reportHere(){
    const u = user();
    if(!u){ say('Pro hlášení problému se přihlas.'); return; }
    const p = ctx.pos && ctx.pos();
    const routes = Object.values(ctx.routes() || {}).filter(r => (!r.scope || r.scope === 'online') && Array.isArray(r.points));
    if(!p){   // bez GPS (počítač) – místo problému se vybere klepnutím na trasu v mapě
      pickOnRoute(routes, pk => { if(pk && pk.route) report(pk.route, { lat: pk.lat, lng: pk.lng }); });
      return;
    }
    let best = null;
    routes.forEach(r => { const s = snap(r.points, p[0], p[1]); if(s && s.dist <= NEAR_M && (!best || s.dist < best.s.dist)) best = { r, s }; });
    if(!best){ say('Nejsi poblíž žádné trasy. Problém nahlásíš v detailu trasy.', 4500); return; }
    quickReport(best.r, { lat: best.s.lat, lng: best.s.lng });
  }

  async function focusFromUrl(){
    try{
      const u = new URL(location.href), id = Number(u.searchParams.get('problem'));
      if(!id) return;
      u.searchParams.delete('problem'); history.replaceState(null, '', u);
      const it = await call('/api/issues/' + id);
      if(it.status !== 'open' && it.status !== 'verified') return;
      map.setView([it.lat, it.lng], 16);
      setTimeout(() => { L.marker([it.lat, it.lng], { icon: icon(it), keyboard:false }).addTo(layer).bindPopup(() => popup(it)).openPopup(); }, 600);
    }catch(e){}
  }

  function applyVisible(){
    if(!map || !layer) return;
    if(on){ if(!map.hasLayer(layer)) map.addLayer(layer); cacheKey = ''; load(); }
    else if(map.hasLayer(layer)) map.removeLayer(layer);
  }
  // zaškrtávátko „Problémy na trasách“ v nabídce podkladových map
  function addToggle(menu){
    if(!menu || menu.querySelector('#issues-toggle')) return;
    if(!menu.querySelector('.layer-menu-sep')) menu.insertAdjacentHTML('beforeend', '<div class="layer-menu-title layer-menu-sep">Na mapě zobrazit</div>');
    menu.insertAdjacentHTML('beforeend', '<button type="button" class="layer-opt layer-toggle" id="issues-toggle" role="menuitemcheckbox" aria-checked="false"><span class="layer-check"></span><span class="iss-ico">!</span><span>Problémy na trasách</span></button>');
    const b = menu.querySelector('#issues-toggle');
    const sync = () => { b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); };
    b.addEventListener('click', e => {
      e.stopPropagation();   // nabídka zůstane otevřená
      on = !on;
      try{ localStorage.setItem('cenduroff.issuesOn', on ? '1' : '0'); }catch(err){}
      sync(); applyVisible();
      say(on ? 'Problémy na trasách zobrazeny (od přiblížení ' + MIN_ZOOM + ').' : 'Problémy na trasách skryty.', 2200);
    });
    sync();
  }
  function refreshUi(){
    const b = document.getElementById('issue-btn'); if(b) b.hidden = !user();
    const d = document.getElementById('detail-issue');
    if(d) d.hidden = !user();
  }

  window.CendurIssues = {
    attach(c){
      if(map) return;
      ctx = c; map = c.map;
      layer = L.layerGroup(); if(on) layer.addTo(map);
      map.on('moveend', schedule);
      load(); focusFromUrl();
      const b = document.getElementById('issue-btn');
      if(b) b.addEventListener('click', reportHere);
      refreshUi();
    },
    report, reportHere, refreshUi, snap, addToggle
  };
})();
