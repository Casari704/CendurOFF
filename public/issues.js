// ---------------------------------------------------------------
// CendurOFF – body a hlášení na trase (v5.68), Atlas
// - značky v mapě (od přiblížení 9), data se stahují jen pro aktuální záběr
// - v5.313: tlačítko „!“ hned uloží bod jako otazník; co tam je, doplní autor bodu nebo majitel trasy později
// - bod bez signálu čeká v telefonu (cenduroff.issues.queue) a odešle se sám; stejnou frontou jdou body ze Stopaře
// - „Nahlásit bod na trase“ v detailu trasy otevře celé okno (druh, popis, místo)
// - kdo smí hlásit, ověřuje server: kdo trasu projel, její autor, nebo kdo na ní právě je (GPS)
// ---------------------------------------------------------------
(function(){
  const API = () => window.CENDUROFF_API_URL || '';
  const UNSET = 'neurceno';
  const TYPES = { prekazka:'Překážka na trase', nebezpeci:'Nebezpečí', zajimavy:'Zajímavý úsek', nebezpecny:'Nebezpečný úsek', jine:'Jiné' };   // z čeho se vybírá
  const NAMES = Object.assign({ [UNSET]:'Zatím neurčeno', zavrena:'Zavřená cesta' }, TYPES);   // zavrena = jen starší hlášení
  const STATUS = { open:'nahlášeno', verified:'ověřeno' };
  const MAX_WORDS = 25, MAX_CHARS = 200, MIN_ZOOM = 9, NEAR_M = 300, SAME_M = 15;
  const QUEUE_KEY = 'cenduroff.issues.queue', RETRY_MS = 60000;
  let on = (() => { try{ return localStorage.getItem('cenduroff.issuesOn') !== '0'; }catch(e){ return true; } })();
  let map = null, ctx = null, layer = null, pendLayer = null, timer = 0, cacheKey = '', pickCleanup = null, syncToggle = null;
  let queueMem = [], flushing = false, skipped = false;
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
    if(!res.ok) throw Object.assign(new Error((d && d.error) || 'Něco se pokazilo.'), { status: res.status });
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
    const cls = it.type === UNSET ? ' unset' : it.type === 'zajimavy' ? ' nice' : it.status === 'verified' ? ' ver' : '';
    return L.divIcon({ className:'iss-marker', html:'<div class="iss-ico' + cls + (it.local ? ' wait' : '') + '">' + (it.type === UNSET ? '?' : it.type === 'zajimavy' ? '★' : '!') + '</div>', iconSize:[24, 24], iconAnchor:[12, 12], popupAnchor:[0, -11] });
  }
  const fmtDate = iso => { const d = new Date(iso); return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear(); };
  function popup(it, pop){
    const el = document.createElement('div'); el.className = 'iss-pop';
    const u = user();
    let h = '<b>' + esc(NAMES[it.type] || 'Bod na trase') + '</b><span class="iss-st ' + it.status + '">' + (STATUS[it.status] || '') + '</span>';
    if(it.text) h += '<p>' + esc(it.text) + '</p>';
    else if(it.type === UNSET && it.can_edit) h += '<p>Doplň, co tam je.</p>';
    h += '<small>' + esc(it.route_name) + ' · ' + esc(it.nick || 'smazaný účet') + ' · ' + fmtDate(it.created_at) + '</small>';
    if(it.confirms || it.rejects) h += '<small>Potvrdilo ' + it.confirms + ' · odmítlo ' + it.rejects + '</small>';
    let btns = '';
    const unset = it.type === UNSET;
    if(it.can_edit) btns += '<button type="button" data-edit="1"' + (unset ? ' class="on"' : '') + '>' + (unset ? 'Doplnit' : 'Upravit') + '</button>';
    if(u && !it.mine && !unset) btns += '<button type="button" data-v="confirm"' + (it.my_vote === 'confirm' ? ' class="on"' : '') + '>Potvrdit</button><button type="button" data-v="reject"' + (it.my_vote === 'reject' ? ' class="on"' : '') + '>Už neplatí</button>';
    if(it.can_manage && !unset){
      if(it.status !== 'verified') btns += '<button type="button" data-s="verified">Ověřeno</button>';
      if(it.type !== 'zajimavy') btns += '<button type="button" data-s="fixed">Vyřešeno</button>';
      btns += '<button type="button" data-s="rejected">Zamítnout</button>';
    }
    if(u && (it.mine || it.can_manage)) btns += '<button type="button" data-del="1" class="danger">Smazat</button>';
    if(btns) h += '<div class="iss-act">' + btns + '</div><div class="iss-err" hidden></div>';
    el.innerHTML = h;
    el.addEventListener('click', async e => {
      e.stopPropagation();   // v5.313: klepnutí nesmí dojít do mapy – po výměně obsahu by ho Leaflet bral jako klepnutí vedle a bublinu zavřel
      const b = e.target.closest('button'); if(!b) return;
      const err = el.querySelector('.iss-err'); if(err) err.hidden = true;
      if(b.dataset.edit){
        pop.setContent(formEl(it, {
          save: async (type, text) => { await call('/api/issues/' + it.id, { method:'PATCH', body: JSON.stringify({ type, text }) }); map.closePopup(); cacheKey = ''; load(); say('Bod uložen.'); },
          back: () => pop.setContent(popup(it, pop))
        }));
        return;
      }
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
  // formulář v bublině: druh + popis. Společný pro hlášení, body čekající na odeslání i body Stopaře
  // on = { save(type, text), back?(), del?(), note? }
  function formEl(it, on){
    const el = document.createElement('div'); el.className = 'iss-pop';
    const kinds = it.type === 'zavrena' ? Object.assign({ zavrena: NAMES.zavrena }, TYPES) : TYPES;
    el.innerHTML = '<b>Co tam je?</b>' + (on.note ? '<small>' + esc(on.note) + '</small>' : '') +
      '<div class="iss-types">' + Object.keys(kinds).map(k => '<button type="button" data-t="' + k + '"' + (k === it.type ? ' class="on"' : '') + '>' + kinds[k] + '</button>').join('') + '</div>' +
      '<textarea class="iss-text" rows="2" maxlength="' + MAX_CHARS + '" placeholder="Krátký popis (nejvýš ' + MAX_WORDS + ' slov)"></textarea><div class="iss-err" hidden></div>' +
      '<div class="iss-act"><button type="button" class="on" data-save="1">Uložit</button>' + (on.back ? '<button type="button" data-back="1">Zrušit</button>' : '') +
      (on.del ? '<button type="button" class="danger" data-del="1">Smazat</button>' : '') + '</div>';
    const ta = el.querySelector('textarea'), err = el.querySelector('.iss-err');
    const fail = m => { err.textContent = m; err.hidden = false; };
    ta.value = it.text || '';
    let type = it.type === UNSET ? '' : it.type;
    el.addEventListener('click', async e => {
      e.stopPropagation();
      const b = e.target.closest('button'); if(!b) return;
      if(b.dataset.t){ type = b.dataset.t; el.querySelectorAll('.iss-types button').forEach(x => x.classList.toggle('on', x === b)); }
      else if(b.dataset.back) on.back();
      else if(b.dataset.del) on.del();
      else if(b.dataset.save){
        const text = ta.value.replace(/\s+/g, ' ').trim();
        if(!type) return fail('Vyber, co tam je.');
        if(words(text) > MAX_WORDS) return fail('Popis může mít nejvýš ' + MAX_WORDS + ' slov.');
        if(type === 'jine' && text.length < 3) return fail('U druhu „Jiné“ napiš krátký popis.');
        b.disabled = true;
        try{ await on.save(type, text); }catch(ex){ fail(ex.message); b.disabled = false; }
      }
    });
    return el;
  }
  const POP = { minWidth: 200, maxWidth: 260 };
  function marker(it){
    const m = L.marker([it.lat, it.lng], { icon: icon(it), keyboard:false, zIndexOffset: 800 });
    m.bindPopup('', POP);
    // obsah se staví při každém otevření znovu (po zavření rozepsané úpravy zase začne detailem)
    m.on('popupopen', () => m.getPopup().setContent(popup(it, m.getPopup())));
    return m;
  }
  function render(list){ layer.clearLayers(); list.forEach(it => marker(it).addTo(layer)); }
  // je otevřená bublina některé značky? pak se značky nesmí překreslit – bublina by zmizela pod rukama
  const popupOpen = lay => { let o = false; lay.eachLayer(m => { if(m.isPopupOpen && m.isPopupOpen()) o = true; }); return o; };

  // ---------- body čekající na odeslání ----------
  // { key, uid, route_id, type, text, lat, lng, gps, quiet }
  function readQueue(){ try{ const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); if(Array.isArray(q)) queueMem = q; }catch(e){} return queueMem; }
  function writeQueue(q){ queueMem = q; try{ localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); }catch(e){} }
  function enqueue(items){
    const u = user(); if(!u) return;
    writeQueue(readQueue().concat(items.map((x, i) => Object.assign({ key: Date.now() + '-' + i + '-' + Math.random().toString(36).slice(2, 7), uid: u.id, type: UNSET, text: '', gps: null }, x))));
    drawQueue(); flush();
  }
  function drawQueue(){
    if(!pendLayer) return;
    if(popupOpen(pendLayer)) return;
    const u = user(); pendLayer.clearLayers();
    if(u) readQueue().filter(q => q.uid === u.id).forEach(q => {
      markLocal(q, {
        note: 'Čeká na odeslání (bez signálu).',
        save: (type, text) => {
          const all = readQueue(), x = all.find(y => y.key === q.key);
          if(!x) throw new Error('Bod se mezitím odeslal. Zavři okno a klepni na něj znovu.');
          x.type = type; x.text = text; writeQueue(all); map.closePopup(); drawQueue(); flush();
        },
        del: () => { writeQueue(readQueue().filter(y => y.key !== q.key)); map.closePopup(); drawQueue(); }
      }).addTo(pendLayer);
    });
  }
  // značka bodu, který je zatím jen v telefonu; klepnutím se rovnou otevře formulář
  function markLocal(it, on){
    const m = L.marker([it.lat, it.lng], { icon: icon(Object.assign({ local:true }, it)), keyboard:false, zIndexOffset: 850 });
    m.bindPopup('', POP);
    m.on('popupopen', () => m.getPopup().setContent(formEl(it, on)));
    return m;
  }
  async function flush(){
    const u = user();
    if(flushing || !map || !u || popupOpen(pendLayer)) return;
    flushing = true;
    let sent = 0;
    try{
      for(const q of readQueue().filter(x => x.uid === u.id)){
        try{
          await call('/api/issues', { method:'POST', body: JSON.stringify({ route_id: q.route_id, type: q.type, text: q.text, lat: q.lat, lng: q.lng, gps: q.gps }) });
          sent++;
        }catch(ex){
          // bez signálu, výpadek serveru, odhlášení nebo denní limit: bod zůstane v telefonu a zkusí se znovu
          if(!ex.status || ex.status >= 500 || ex.status === 401 || ex.status === 429) break;
          if(ex.status !== 409 || !q.quiet) say(ex.message, 5000);
        }
        writeQueue(readQueue().filter(x => x.key !== q.key));
      }
    }finally{ flushing = false; }
    if(sent){ cacheKey = ''; await load(); }
    drawQueue();
  }

  async function load(){
    if(!map || !on) return;
    if(map.getZoom() < MIN_ZOOM){ layer.clearLayers(); cacheKey = ''; return; }
    const b = map.getBounds(), r = v => v.toFixed(2);
    const key = [r(b.getSouth()), r(b.getWest()), r(b.getNorth()), r(b.getEast())].join(',');
    if(key === cacheKey) return;
    if(popupOpen(layer)){ skipped = true; return; }
    try{ const list = await call('/api/issues?bbox=' + [b.getSouth() - 0.01, b.getWest() - 0.01, b.getNorth() + 0.01, b.getEast() + 0.01].map(v => v.toFixed(4)).join(',')); if(popupOpen(layer)){ skipped = true; return; } cacheKey = key; render(list); }
    catch(e){ /* bez signálu – zkusí se při dalším pohybu mapy */ }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(load, 700); };

  // ---------- výběr místa klepnutím na trasu ----------
  function pickOnRoute(route, done){
    const list = Array.isArray(route) ? route : [route];
    if(pickCleanup) pickCleanup();
    const bar = document.createElement('div'); bar.className = 'iss-pickbar';
    bar.innerHTML = '<span>Klepni na trasu v mapě, kde má bod být</span><button type="button">Zrušit</button>';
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

  // ---------- okno „Nahlásit bod na trase“ ----------
  function report(route, startPos){
    const u = user();
    if(!u){ say('Pro hlášení bodu se přihlas.'); return; }
    if(!route || !Array.isArray(route.points)) return;
    if(route.scope && route.scope !== 'online'){ say('Body se hlásí jen u veřejných tras.'); return; }
    const gps = ctx.pos && ctx.pos();
    let loc = startPos || null;
    if(!loc && gps){ const s = snap(route.points, gps[0], gps[1]); if(s && s.dist <= NEAR_M) loc = { lat: s.lat, lng: s.lng }; }
    let type = '';
    const box = document.createElement('div'); box.className = 'iss-modal';
    box.innerHTML = '<div class="iss-box" role="dialog" aria-modal="true" aria-label="Nahlásit bod na trase"><button type="button" class="iss-x" aria-label="Zavřít">×</button>' +
      '<b class="iss-t">Nahlásit bod na trase</b><div class="iss-route"></div>' +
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
        close(); say('Bod je nahlášený, děkujeme.'); cacheKey = ''; load();
        map.setView([loc.lat, loc.lng], Math.max(map.getZoom(), 15));
      }catch(ex){ msg.textContent = ex.message; msg.hidden = false; send.disabled = false; }
    });
    drawLoc();
  }

  // v5.313: rychlé označení – bod je hned v mapě jako otazník, na nic se neptá
  function quickMark(route, at, gps){
    const near = readQueue().some(q => q.route_id === route.id && (snap([[q.lat, q.lng]], at.lat, at.lng) || {}).dist < SAME_M);
    if(near){ say('Na tomhle místě už bod máš.'); return; }
    if(!on){ on = true; try{ localStorage.setItem('cenduroff.issuesOn', '1'); }catch(e){} if(syncToggle) syncToggle(); applyVisible(); }
    enqueue([{ route_id: route.id, lat: at.lat, lng: at.lng, gps }]);
    say('Bod je označený. Co tam je, doplníš kdykoli klepnutím na otazník.', 4500);
  }
  // body ze Stopaře k právě uložené trase; vrací, kolik jich leží mimo trasu (po úpravě v plánovači)
  function queueMarks(routeId, marks, points, keepAll){
    const items = [];
    (marks || []).forEach(m => {
      const s = snap(points, m.lat, m.lng); if(!s) return;
      if(s.dist > 100 && !keepAll) return;
      items.push({ route_id: routeId, type: m.type || UNSET, text: m.text || '', lat: s.dist > 100 ? s.lat : m.lat, lng: s.dist > 100 ? s.lng : m.lng, quiet: true });
    });
    if(items.length) enqueue(items);
    return (marks || []).length - items.length;
  }

  // tlačítko „!“ u navigace: najde trasu, u které právě jsem
  function reportHere(){
    const u = user();
    if(!u){ say('Pro označení bodu se přihlas.'); return; }
    const p = ctx.pos && ctx.pos();
    const routes = Object.values(ctx.routes() || {}).filter(r => (!r.scope || r.scope === 'online' || r.owner_id === u.id) && Array.isArray(r.points));
    if(!p){   // bez GPS (počítač) – místo se vybere klepnutím na trasu v mapě
      pickOnRoute(routes, pk => { if(pk && pk.route) quickMark(pk.route, pk, null); });
      return;
    }
    let best = null;
    routes.forEach(r => { const s = snap(r.points, p[0], p[1]); if(s && s.dist <= NEAR_M && (!best || s.dist < best.s.dist)) best = { r, s }; });
    if(!best){
      if(window.CendurIssues.offRoute && window.CendurIssues.offRoute()) return;   // běží Stopař → bod se uloží do záznamu
      say('Nejsi poblíž žádné trasy. Bod nahlásíš v detailu trasy.', 4500); return;
    }
    quickMark(best.r, best.s, { lat: p[0], lng: p[1] });
  }

  async function focusFromUrl(){
    try{
      const u = new URL(location.href), id = Number(u.searchParams.get('problem'));
      if(!id) return;
      u.searchParams.delete('problem'); history.replaceState(null, '', u);
      const it = await call('/api/issues/' + id);
      if(it.status !== 'open' && it.status !== 'verified') return;
      map.setView([it.lat, it.lng], 16);
      setTimeout(() => { marker(it).addTo(layer).openPopup(); }, 600);
    }catch(e){}
  }

  function applyVisible(){
    if(!map || !layer) return;
    if(on){ if(!map.hasLayer(layer)) map.addLayer(layer); cacheKey = ''; load(); }
    else if(map.hasLayer(layer)) map.removeLayer(layer);
  }
  // zaškrtávátko „Body na trasách“ v nabídce podkladových map
  function addToggle(menu){
    if(!menu || menu.querySelector('#issues-toggle')) return;
    if(!menu.querySelector('.layer-menu-sep')) menu.insertAdjacentHTML('beforeend', '<div class="layer-menu-title layer-menu-sep">Na mapě zobrazit</div>');
    menu.insertAdjacentHTML('beforeend', '<button type="button" class="layer-opt layer-toggle" id="issues-toggle" role="menuitemcheckbox" aria-checked="false"><span class="layer-check"></span><span class="iss-ico">!</span><span>Body na trasách</span></button>');
    const b = menu.querySelector('#issues-toggle');
    const sync = () => { b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); };
    b.addEventListener('click', e => {
      e.stopPropagation();   // nabídka zůstane otevřená
      on = !on;
      try{ localStorage.setItem('cenduroff.issuesOn', on ? '1' : '0'); }catch(err){}
      sync(); applyVisible();
      say(on ? 'Body na trasách zobrazeny (od přiblížení ' + MIN_ZOOM + ').' : 'Body na trasách skryty.', 2200);
    });
    sync(); syncToggle = sync;
  }
  function refreshUi(){
    const b = document.getElementById('issue-btn'); if(b) b.hidden = !user();
    const d = document.getElementById('detail-issue');
    if(d) d.hidden = !user();
    drawQueue(); flush();
  }

  window.CendurIssues = {
    attach(c){
      if(map) return;
      ctx = c; map = c.map;
      layer = L.layerGroup(); if(on) layer.addTo(map);
      pendLayer = L.layerGroup().addTo(map);
      map.on('moveend', schedule);
      map.on('popupclose', () => setTimeout(() => {   // co se kvůli otevřené bublině odložilo
        if(skipped && !popupOpen(layer)){ skipped = false; cacheKey = ''; load(); }
        if(readQueue().length){ drawQueue(); flush(); }
      }, 0));
      window.addEventListener('online', flush);
      setInterval(() => { if(readQueue().length) flush(); }, RETRY_MS);
      load(); focusFromUrl();
      const b = document.getElementById('issue-btn');
      if(b) b.addEventListener('click', reportHere);
      refreshUi();
    },
    report, reportHere, refreshUi, snap, addToggle, markLocal, queueMarks, UNSET, TYPES, SAME_M, MAX_WORDS,
    offRoute: null   // nastaví Atlas: označí bod do záznamu Stopaře, vrací true, když záznam běží
  };
})();
