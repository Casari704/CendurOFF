// CendurOFF Závod – stránka pro jezdce: přihlášení do závodu, Start, záznam jízdy, splněné body, Hotovo, výsledky (race-ride-api.js)
(function(){
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const Store = window.CendurRaceStore, Score = window.CendurRaceScore;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const MAX_ACC = 80, MIN_STEP = 8, SEND_MS = 60000;
  const TYPE = { orientacni:'Orientační závod', trasa:'Trasa' };
  const raceId = Number(new URLSearchParams(location.search).get('id')) || 0;
  let user = null, race = null, ride = null, serverRide = null, me = null, pts = [], hits = new Set(), est = { km:0, percent:0 };
  let map = null, layer = null, othersLayer = null, line = null, arrow = null, follow = true, others = false;
  let gps = null, lastFix = null, gpsState = 'wait', wake = null, netBad = '', hiddenAt = 0, scoreAt = 0, fitted = false;

  // po přihlášení kódem vede cesta přes změnu hesla; settings.js se pak vrátí sem
  try{ sessionStorage.setItem('cenduroff.afterPw', 'zavod.html' + location.search); }catch(e){}

  function toast(m, ms){ const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => { t.style.display = 'none'; }, ms || 4000); }
  // chyba bez status = není signál
  async function api(url, body, method){
    const o = { credentials:'include', headers:{}, method:method || (body ? 'POST' : 'GET') };
    if(body){ o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    if(t) o.headers.Authorization = 'Bearer ' + t;
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 30000); o.signal = ctl.signal;
    let res, data = null;
    try{ res = await fetch(API_URL + url, o); try{ data = await res.json(); }catch(e){} }
    catch(e){ throw new Error('Není signál, zkus to za chvíli.'); } finally{ clearTimeout(to); }
    if(!res.ok){ const e = new Error((data && data.error) || 'Něco se pokazilo.'); e.status = res.status; e.data = data || {}; throw e; }
    return data;
  }
  async function busy(btn, fn){ if(btn.disabled) return; btn.disabled = true; try{ await fn(); }catch(e){ toast(e.message, 6000); } btn.disabled = false; }
  const orient = () => race.type === 'orientacni';
  const now = () => Date.now() + (ride ? ride.offset || 0 : 0);   // čas serveru, hodiny telefonu můžou jít špatně
  const active = () => !!(ride && ride.started && !ride.finishedAt && !ride.ended);
  const km = v => (+v || 0).toFixed(1).replace('.', ',');
  const dur = s => Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(Math.floor(s) % 60).padStart(2, '0');
  const day = s => s ? s.split('-').reverse().map(Number).join('. ') : '';
  const msg = html => { $('z-msg').innerHTML = html; $('z-msg').hidden = !html; };

  // ---------- spuštění ----------
  async function boot(){
    const saved = await Store.rides().catch(() => []);
    try{ user = await api('/api/auth/me'); }
    catch(e){
      const mine = saved.find(r => r.raceId === raceId && !r.ended && (!r.finishSent || !r.finishedAt));
      if(!mine){
        if(e.status === 401){ location.replace('index.html?next=' + encodeURIComponent('zavod.html' + location.search)); return; }
        return msg('<p>' + esc(e.message) + '</p><button class="z-sec" type="button" onclick="location.reload()">Zkusit znovu</button>');
      }
      ride = mine; race = mine.race; netBad = e.status === 401 ? 'login' : 'off';   // bez signálu se pokračuje z telefonu
    }
    if(user){ window.CendurHeader.setUser(user); if(user.mustChangePassword) return; }
    if(!raceId) return showList(saved);
    if(user) ride = saved.find(r => r.key === Store.keyOf(raceId, user.id)) || null;
    await load();
  }
  async function showList(saved){
    // seznam se ukáže vždy; jen rozjetá jízda se otevře sama, ať se zbytečně nepřeruší záznam
    const run = saved.find(r => r.key === Store.keyOf(r.raceId, user.id) && r.started && !r.finishedAt && !r.ended);
    if(run){ location.replace('zavod.html?id=' + run.raceId); return; }
    const list = (await api('/api/races')).sort((a, b) => (b.joined && b.state === 'open') - (a.joined && a.state === 'open'));
    msg('');
    $('z-list').hidden = false;
    $('z-list').innerHTML = '<h1>Závody</h1>' + (list.length ? list.map(r => '<a class="z-item" href="zavod.html?id=' + r.id + '"><div><b>' + esc(r.title) + '</b><span>' + TYPE[r.type] + ' · ' + esc(r.event_title) + ' ' + day(r.date_from) + '</span></div><span>' + (r.state === 'open' ? 'otevřený' : r.state === 'draft' ? 'připravuje se' : 'výsledky') + (r.joined ? ' · jsi přihlášený' : '') + '</span></a>').join('') : '<p>Zatím tu žádný závod není.</p>');
  }
  async function load(){
    if(user) try{
      race = await api('/api/races/' + raceId);
      if(race.joined){ me = await api('/api/races/' + raceId + '/me'); serverRide = me.ride; } else { me = null; serverRide = null; }
      if(ride && me){
        if(!serverRide && ride.started){ await Store.drop(ride.key); ride = null; }             // admin jízdu vynuloval
        else if(serverRide && serverRide.device !== ride.device) ride.ended = true;              // jede se na jiném telefonu
        else if(serverRide){
          if(ride.finishSent && !serverRide.finished){ ride.finishedAt = null; ride.finishSent = false; }   // admin vrátil jezdce na trasu
          ride.started = serverRide.started; ride.ended = race.state !== 'open'; if(race.points || race.route_points) ride.race = race; await Store.save(ride);
        }
      }
      netBad = '';
    }catch(e){
      if(e.status || !ride) return msg('<p>' + esc(e.message) + '</p><p><a href="zavod.html">Všechny závody</a></p>');
      race = ride.race; netBad = 'off';
    }
    msg(''); $('z-race').hidden = false;
    if(ride && ride.started && !pts.length){ pts = await Store.track(ride.key); rescore(true); }
    if(me && me.result) me.result.hits.forEach(n => hits.add(n));
    render();
    if(active()) startGps();
    if(ride) send();
    results();
  }

  // ---------- vykreslení ----------
  function render(){
    document.title = race.title + ' | CendurOFF Závod';
    $('z-title').textContent = race.title;
    $('z-sub').textContent = TYPE[race.type] + ' · ' + race.event_title + ' ' + day(race.date_from) + (race.start_no ? ' · startovní číslo ' + race.start_no : '');
    const on = active();
    $('z-back').hidden = on;   // během jízdy by odchod ze stránky přerušil záznam
    $('z-ride').hidden = !on; $('z-finish').hidden = !on; $('z-follow').hidden = !on; $('z-step').hidden = on;
    $('z-others').hidden = !(race.state === 'open' && (race.joined || race.live_public));
    const task = race.points || race.route_points;
    $('z-map-card').hidden = !task && $('z-others').hidden;
    if(!on) $('z-step').innerHTML = step();
    if(!$('z-map-card').hidden){ initMap(); drawTask(); }
    drawPoints(); stats();
  }
  function step(){
    if(race.joined && /^Jezdec \d+(-\d+)?$/.test(user ? user.displayName : '')) return '<h2>Vyber si přezdívku</h2><p>Pod ní tě uvidí ostatní závodníci.</p><form id="z-nick"><label class="z-field">Přezdívka<input name="nick" minlength="2" maxlength="40" required autocomplete="nickname"></label><button class="primary-btn z-big">Uložit přezdívku</button></form>';
    if(ride && ride.finishedAt && !ride.finishSent && !ride.ended) return '<h2>Jsi v cíli</h2><p class="z-warn">Čekám na signál, abych odeslal zbytek jízdy. Nech stránku otevřenou, nic se neztratí.</p>';
    if(serverRide && serverRide.finished || (ride && ride.finishSent)) return doneHtml();
    if(['closed', 'confirmed'].includes(race.state)) return serverRide ? doneHtml() : '<h2>Závod skončil</h2><p>Výsledky najdeš níž.</p>';
    if(!race.joined) return '<h2>Přihlášení do závodu</h2><form id="z-join">' + (race.needs_code ? '<label class="z-field">Kód závodu od pořadatele<input name="code" required maxlength="30" autocomplete="off" autocapitalize="characters"></label>' : '<p>Přihlášených jezdců: ' + race.entries + '</p>') + '<button class="primary-btn z-big">Přihlásit se</button></form>';
    if(race.state === 'draft') return '<h2>Jsi přihlášený</h2><p>Závod ještě není otevřený. Zadání se tu objeví samo, jakmile ho pořadatel otevře.</p>' + (race.start_no ? '' : '<button class="z-sec" type="button" data-do="leave">Odhlásit se ze závodu</button>');
    if(serverRide) return '<h2>Jízda běží na jiném telefonu</h2><p>Můžeš pokračovat na tomhle. Na tom druhém se záznam zastaví.</p><button class="primary-btn z-big" type="button" data-do="takeover">Pokračovat na tomto telefonu</button>';
    return '<h2>Před startem</h2>' +
      '<p class="z-warn"><b>Nech rozsvícený displej a tuhle stránku otevřenou.</b> Se zhasnutým displejem nebo v jiné aplikaci telefon polohu neukládá a body se neuznají. Dej telefon na nabíječku.</p>' +
      '<p>' + (orient() ? 'Projeď všechny body v libovolném pořadí. Cestu si hledáš sám. Vyhrává ten, kdo má všechny body a najel nejmíň kilometrů. Bez všech bodů nebudeš v pořadí.' : 'Projeď trasu podle čáry v mapě. Dokončeno máš od ' + race.min_percent + ' %.' + (race.timed ? ' Pořadí je podle času od Startu po Hotovo.' : '')) + '</p>' +
      '<form id="z-start"><label class="z-check"><input type="checkbox" name="rules" required><span>Dodržím předpisy, pojedu jen tam, kam se smí, a za jízdy nebudu klepat do telefonu.</span></label>' +
      '<label class="z-check"><input type="checkbox" name="location" required><span>Souhlasím, že ' + (race.live_public ? 'kdokoli na webu' : 'ostatní závodníci') + ' během jízdy uvidí moji přibližnou polohu se zpožděním 5 minut. Pořadatel ji vidí přesně a hned. Sdílení skončí po klepnutí na Hotovo nebo po ukončení závodu.</span></label>' +
      '<button class="primary-btn z-big">Start</button></form>';
  }
  function doneHtml(){
    const r = me && me.result;
    return '<h2>' + (race.state === 'confirmed' ? 'Konečný výsledek' : 'Jízda je uložená') + '</h2>' + (!r ? '<p>Výsledek se načítá…</p>' :
      (r.rank ? '<p class="z-place">' + r.rank + '. místo</p>' : r.status === 'mimo pořadí' ? '<p class="z-place">Mimo pořadí</p>' : orient() && !r.done ? '<p class="z-place">Bez umístění</p><p>Nemáš všechny body, chybí ' + (r.total - r.points) + '. V pořadí jsou jen jezdci se všemi body.</p>' : '') +
      '<p>' + (orient() ? 'Splněné body: <b>' + r.points + ' z ' + r.total + '</b>' : 'Projeto: <b>' + String(r.percent).replace('.', ',') + ' %</b>, ' + (r.done ? 'dokončeno' : 'nedokončeno')) + '<br>Ujeto: <b>' + km(r.km) + ' km</b>' + (r.seconds != null ? '<br>Čas: <b>' + dur(r.seconds) + '</b>' : '') + '</p>' +
      (race.state === 'confirmed' ? '' : '<p>Výsledky jsou průběžné, dokud je pořadatel nepotvrdí.</p>'));
  }
  function drawPoints(){
    const list = race.points; $('z-points').hidden = !list; if(!list) return;
    $('z-points').innerHTML = '<h2>Body</h2><ul class="z-pts">' + list.map(p => '<li class="' + (hits.has(p.no) ? 'ok' : '') + '"><i>' + (hits.has(p.no) ? '✓' : p.no) + '</i>' + esc(p.name) + (hits.has(p.no) ? '<span class="sr-only"> splněno</span>' : '') + '</li>').join('') + '</ul>';
  }
  function stats(){
    if(!active()) return;
    $('z-done').textContent = orient() ? hits.size + ' / ' + race.points.length : Math.floor(est.percent || 0) + ' %';
    $('z-done-l').textContent = orient() ? 'bodů' : 'trasy'; $('z-km').textContent = km(est.km); $('z-time').textContent = dur(Math.max(0, now() - ride.started) / 1000);
    const age = lastFix ? (Date.now() - lastFix.at) / 1000 : null;
    const g = age == null ? 'Hledám GPS…' : gpsState === 'lost' || gpsState === 'weak' ? 'Slabý signál GPS' : '';
    const n = netBad === 'login' ? 'Přihlášení vypršelo, jízda se dál ukládá v telefonu. V cíli se přihlas.' : netBad ? 'Bez signálu. Jízda se ukládá v telefonu a odešle se později.' : '';
    $('z-net').textContent = g || n || 'Zaznamenávám. Nech displej rozsvícený.'; $('z-net').classList.toggle('bad', !!(g || n));
  }

  // ---------- mapa ----------
  function initMap(){
    if(map){ map.invalidateSize(); return; }
    map = L.map('z-map').setView([49.9, 18.1], 11);
    const base = window.CendurMaps.attach(map, { toast }); $('z-base').onclick = () => base.toggle();
    layer = L.layerGroup().addTo(map); othersLayer = L.layerGroup().addTo(map);
    map.on('dragstart', () => setFollow(false));
  }
  function drawTask(){
    layer.clearLayers(); line = null; let box = [];
    if(race.route_points){ box = race.route_points.map(p => [p[0], p[1]]); window.CendurMaps.casing(map, L.polyline(box, { color:'#E0B94F', weight:6 }).addTo(layer), 395); }
    (race.points || []).forEach(p => {
      const ok = hits.has(p.no); box.push([p.lat, p.lon]);
      L.circle([p.lat, p.lon], { radius:p.radius, color:ok ? '#1F8A43' : '#C79A3E', weight:2, fillOpacity:.18, interactive:false }).addTo(layer);
      L.marker([p.lat, p.lon], { title:p.name, icon:L.divIcon({ className:'', iconSize:[34, 34], iconAnchor:[17, 17], html:'<div class="z-pin' + (ok ? ' ok' : '') + (p.no === drawTask.fresh ? ' new' : '') + '">' + p.no + '</div>' }) }).bindPopup(esc(p.no + '. ' + p.name) + (ok ? '<br><b>Splněno</b>' : '')).addTo(layer);
    });
    if(pts.length) line = L.polyline(pts.map(p => [p[1], p[2]]), { color:'#9C27B0', weight:4, opacity:.85, interactive:false }).addTo(layer);
    if(!fitted && box.length){ map.fitBounds(box, { padding:[30, 30], maxZoom:15 }); fitted = true; }
  }
  function setFollow(v){ follow = v; $('z-follow').setAttribute('aria-pressed', v); if(v && lastFix && map) map.setView([lastFix.lat, lastFix.lon], Math.max(map.getZoom(), 14)); }
  async function drawOthers(){
    if(!others || !race || race.state !== 'open') return;
    try{
      const d = await api('/api/races/' + raceId + '/live'); if(!others) return;
      othersLayer.clearLayers();
      d.riders.forEach(r => L.marker([r.lat, r.lon], { icon:L.divIcon({ className:'', iconSize:[0, 0], html:'<div class="z-rider">' + esc((r.startNo || '') + ' ' + (r.nick || '')) + ' · ' + Math.round(r.ageSeconds / 60) + ' min</div>' }) }).addTo(othersLayer));
      $('z-live-note').hidden = false; $('z-live-note').textContent = d.riders.length ? 'Jezdců na trase: ' + d.riders.length + '. ' + (d.delayMinutes ? 'Polohy jsou přibližné a nejméně ' + d.delayMinutes + ' minut staré.' : 'Jako admin vidíš přesné polohy bez zpoždění.') : 'Zatím tu nikdo není. Jezdci se ukážou asi 5 minut po startu.';
    }catch(e){ $('z-live-note').hidden = false; $('z-live-note').textContent = e.message; }
  }

  // ---------- záznam ----------
  async function wakeOn(){ try{ if(!wake && 'wakeLock' in navigator && document.visibilityState === 'visible'){ wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } }catch(e){} }
  function startGps(){
    wakeOn(); if(gps) return;
    arrow = window.CendurGPS.arrow(map);
    gps = window.CendurGPS.watch(onFix, e => { if(e && e.code === 1) toast('Povol stránce polohu v nastavení telefonu, jinak jízdu nejde zaznamenat.', 9000); }, { onStatus:s => { gpsState = s.state; } });
  }
  function stopGps(){ if(gps){ gps.stop(); gps = null; } if(arrow){ arrow.remove(); arrow = null; } if(wake) wake.release().catch(() => {}); }
  const metres = (a, b) => Math.hypot((a[1] - b[1]) * 111195, (a[2] - b[2]) * 111195 * Math.cos(a[1] * Math.PI / 180));
  function onFix(pos){
    const c = pos.coords; lastFix = { lat:c.latitude, lon:c.longitude, acc:c.accuracy, at:Date.now() };
    if(onFix.first){ const f = onFix.first; onFix.first = null; f(); }
    if(arrow) arrow.set([c.latitude, c.longitude], c.accuracy, c.heading);
    if(follow && map && active()) map.panTo([c.latitude, c.longitude], { animate:false });
    if(!active() || c.accuracy > MAX_ACC) return;
    const p = [now(), +c.latitude.toFixed(6), +c.longitude.toFixed(6), Math.round(c.accuracy)], last = pts[pts.length - 1];
    if(last && metres(last, p) < MIN_STEP && p[0] - last[0] < 60000) return;
    pts.push(p); if(line) line.addLatLng([p[1], p[2]]); else if(map) drawTask();
    Store.add(ride.key, p).catch(() => toast('Telefon nemá místo na uložení jízdy. Uvolni paměť.', 9000));
    if(orient()) newHits(Score.score(last ? [last, p] : [p], { points:race.points }).hits.map(h => h[0]));
    rescore();
  }
  function newHits(list){
    const fresh = list.filter(n => !hits.has(n)); if(!fresh.length) return;
    fresh.forEach(n => hits.add(n)); drawTask.fresh = fresh[fresh.length - 1]; drawTask(); drawTask.fresh = null; drawPoints(); stats();
    const all = hits.size === race.points.length, title = fresh.length > 1 ? 'Body ' + fresh.join(', ') + ' splněny' : 'Bod ' + fresh[0] + ' splněn';
    $('z-hit').innerHTML = '✓ ' + title + '<span>' + (all ? 'Máš všechny body! V cíli klepni na Hotovo.' : hits.size + ' z ' + race.points.length) + '</span>'; $('z-hit').hidden = false;
    clearTimeout(newHits.h); newHits.h = setTimeout(() => { $('z-hit').hidden = true; }, all ? 9000 : 5000);
    try{ navigator.vibrate && navigator.vibrate([250, 120, 250]); }catch(e){}
    try{ window.CendurSound.announce('gentle', all ? 'Máš všechny body.' : title); }catch(e){}
  }
  // odhad z celé stopy; u dlouhé jízdy se počítá řidčeji, ať telefon nebrzdí
  function rescore(force){
    const t = Date.now(); if(!force && t < scoreAt) return;
    est = Score.score(pts, { points:race.points, route:race.route_points }); est.hits.forEach(h => hits.add(h[0]));
    scoreAt = Date.now() + Math.max(3000, (Date.now() - t) * 30); stats();
  }

  async function begin(takeover){
    onFix.first = null; startGps();
    if(!lastFix){ toast('Hledám GPS. Vyjdi pod otevřené nebe.', 30000); await new Promise((ok, no) => { onFix.first = ok; setTimeout(() => no(new Error('GPS se nepodařilo najít. Zkontroluj, že má stránka povolenou polohu, a zkus to znovu.')), 60000); }).catch(e => { stopGps(); throw e; }); $('toast').style.display = 'none'; }
    const key = Store.keyOf(raceId, user.id);
    // označení telefonu se uloží dřív, než odejde Start: když se odpověď ztratí, další pokus pokračuje ve stejné jízdě
    if(!ride || takeover){ if(takeover) await Store.drop(key); ride = { key, raceId, userId:user.id, device:crypto.randomUUID(), started:null, offset:0, sent:0, pend:null, race }; await Store.save(ride); pts = []; }
    const r = await api('/api/races/' + raceId + '/start', { device:ride.device, rules:true, location:true, takeover:!!takeover }).catch(e => { stopGps(); throw e; });
    Object.assign(ride, { started:r.ride.started, offset:r.now - Date.now(), race }); serverRide = r.ride; await Store.save(ride);
    try{ navigator.storage && navigator.storage.persist && navigator.storage.persist(); }catch(e){}
    try{ window.CendurSound.unlock(); }catch(e){}
    hits = new Set(takeover && me && me.result ? me.result.hits : []); setFollow(true); render(); window.scrollTo(0, 0);
    if(lastFix) onFix({ coords:{ latitude:lastFix.lat, longitude:lastFix.lon, accuracy:lastFix.acc } });
  }

  // odeslání: nejdřív všechny dávky, teprve potom Hotovo
  let chain = Promise.resolve(), queued = 0;
  function send(){ if(queued > 1) return chain; queued++; chain = chain.then(sendAll).catch(() => {}).then(() => { queued--; }); return chain; }
  async function sendAll(){
    if(!ride || !ride.started) return;
    try{
      for(let b; (b = await Store.next(ride));){
        const r = await api('/api/races/' + raceId + '/track', { device:ride.device, seq:b.seq, points:b.points });
        await Store.sent(ride);
        if(r.moved && active()){ await end('Jízda pokračuje na jiném telefonu.'); break; }
        if(r.finished && active()){ await end('Jízda už je dokončená.'); break; }
        if(r.state !== 'open' && active()) await end('Pořadatel závod ukončil.');
      }
      if(ride.finishedAt && !ride.finishSent){ await api('/api/races/' + raceId + '/finish', { t:ride.finishedAt }); ride.finishSent = true; await Store.save(ride); await refreshMe(); }
      netBad = '';
    }catch(e){
      if(e.status === 409 && e.data.noRide){ await Store.drop(ride.key); ride = null; pts = []; hits.clear(); stopGps(); toast('Pořadatel tvoji jízdu vynuloval.', 8000); await load(); }
      else if(e.status === 409) await end(e.message);
      else netBad = e.status === 401 ? 'login' : 'off';
    }
    stats();
  }
  async function end(why){ ride.ended = true; await Store.save(ride).catch(() => {}); stopGps(); toast(why, 9000); await refreshMe().catch(() => {}); }
  async function refreshMe(){ race = await api('/api/races/' + raceId); if(race.joined){ me = await api('/api/races/' + raceId + '/me'); serverRide = me.ride; if(me.result) hits = new Set(me.result.hits); } render(); results(); }

  async function results(){
    if(!race || race.state === 'draft') return;
    try{
      const d = await api('/api/races/' + raceId + '/results'), o = d.type === 'orientacni', box = $('z-results');
      box.hidden = false;
      box.innerHTML = '<h2>' + (d.final ? 'Konečné výsledky' : 'Průběžné výsledky') + '</h2>' + (d.final ? '' : '<p class="z-note" style="padding:0">Celá tabulka, i tvůj řádek, má zpoždění ' + d.delayMinutes + ' minut.</p>') + (!d.results.length ? '<p>Zatím nikdo nevyjel.</p>' :
        '<div class="z-tab"><table><thead><tr><th class="n">' + (o || d.timed ? 'Místo' : '') + '</th><th>Jezdec</th><th class="n">' + (o ? 'Body' : 'Trasa') + '</th><th class="n">Km</th>' + (d.timed ? '<th class="n">Čas</th>' : '') + '<th>Stav</th></tr></thead><tbody>' + d.results.map(r =>
          '<tr' + (race.start_no && r.startNo === race.start_no ? ' class="me"' : '') + '><td class="n">' + (r.rank ? r.rank + '.' : o ? '–' : '') + '</td><td>' + esc((r.startNo ? r.startNo + ' · ' : '') + (r.nick || 'smazaný účet')) + '</td><td class="n">' + (o ? r.points + '/' + r.total : String(r.percent).replace('.', ',') + ' %') + '</td><td class="n">' + km(r.km) + '</td>' + (d.timed ? '<td class="n">' + (r.seconds != null ? dur(r.seconds) : '') + '</td>' : '') + '<td' + (/^nemá/.test(r.status) ? ' class="miss"' : '') + '>' + esc(r.done && !o && r.status !== 'na trase' ? 'dokončeno' : r.status) + '</td></tr>').join('') + '</tbody></table></div>');
    }catch(e){ /* bez signálu zůstane poslední tabulka */ }
  }

  // ---------- ovládání ----------
  $('z-step').addEventListener('submit', ev => {
    ev.preventDefault(); const f = ev.target, b = f.querySelector('button');
    busy(b, async () => {
      if(f.id === 'z-nick'){ await api('/api/auth/change-nick', { displayName:f.nick.value }); user = await api('/api/auth/me'); window.CendurHeader.setUser(user); render(); }
      else if(f.id === 'z-join'){ await api('/api/races/' + raceId + '/join', { code:f.code ? f.code.value : undefined }); await load(); toast('Jsi přihlášený do závodu.'); }
      else if(f.id === 'z-start') await begin(false);
    });
  });
  $('z-step').addEventListener('click', ev => {
    const b = ev.target.closest('[data-do]'); if(!b) return;
    busy(b, async () => { if(b.dataset.do === 'takeover') await begin(true); else if(confirm('Odhlásit se ze závodu?')){ await api('/api/races/' + raceId + '/join', null, 'DELETE'); await load(); } });
  });
  $('z-finish').addEventListener('click', ev => busy(ev.currentTarget, async () => {
    if(!confirm('Jsi v cíli? ' + (orient() ? 'Máš ' + hits.size + ' z ' + race.points.length + ' bodů. ' + (hits.size < race.points.length ? 'Bez všech bodů nebudeš v pořadí. ' : '') : 'Projel jsi ' + Math.floor(est.percent || 0) + ' % trasy. ') + 'Záznam tím skončí.')) return;
    ride.finishedAt = now(); await Store.save(ride); stopGps(); render(); window.scrollTo(0, 0); await send(); if(!ride || !ride.finishSent) render();
  }));
  $('z-follow').addEventListener('click', () => setFollow(!follow));
  $('z-others').addEventListener('click', () => { others = !others; $('z-others').setAttribute('aria-pressed', others); if(others) drawOthers(); else { othersLayer.clearLayers(); $('z-live-note').hidden = true; } });
  document.addEventListener('visibilitychange', () => {
    if(document.visibilityState === 'hidden'){ hiddenAt = Date.now(); if(active()) send(); return; }
    if(!active()) return;
    wakeOn(); const s = (Date.now() - hiddenAt) / 1000;
    if(hiddenAt && s > 20) toast('Stránka byla ' + (s < 90 ? Math.round(s) + ' s' : Math.round(s / 60) + ' min') + ' na pozadí. Poloha se mezitím nejspíš neukládala.', 9000);
  });
  window.addEventListener('online', () => send());
  setInterval(stats, 1000);
  setInterval(() => {
    if(!race || document.visibilityState !== 'visible' && !active()) return;
    if(ride) send();
    drawOthers();
    if(!active()) results();
    if(!active() && !ride && user && race.joined && ['draft', 'closed'].includes(race.state)) api('/api/races/' + raceId).then(r => { if(r.state !== race.state) load(); }).catch(() => {});
  }, SEND_MS);
  window.CendurZavod = { send, _state:() => ({ ride, pts, hits:[...hits], est }) };
  boot().catch(e => msg('<p>' + esc(e.message) + '</p>'));
})();
