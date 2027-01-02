// CendurOFF Závod – správa závodu v Komunitě → Závody (moderátor a admin): založení, zadání, jezdci a kódy, průběh a opravy (races-api.js).
// Stahuje ji zavod.js při otevření #zavody/novy nebo #zavody/ID/upravit: CendurZavodSprava.open(ID nebo 0, { admin }) a leave().
(function(){
  const { api, esc } = window.CendurRaceRide, { toast, busy, ask, changeState:confirmState, download } = window.CendurZavody;
  const HERE = location.host.replace(/^www\./, '') + '/zavod.html';   // adresa pro jezdce (ve zkušební kopii jiná)
  const $ = id => document.getElementById(id);
  const TYPE = { orientacni:'Orientační závod', trasa:'Trasa' };
  const ACTION = { new:'nový účet', join:'účet už má, jen přihlásit', update:'upravit údaje', same:'beze změny', error:'chyba, přeskočí se' };
  const day = s => s ? s.split('-').reverse().map(Number).join('. ') : '';
  const STATE = { draft:'V přípravě', open:'Otevřený', closed:'Ukončený', confirmed:'Výsledky potvrzené' };
  let isAdmin = false, raceId = 0, file = null, codes = [], race = null, pts = [], dirty = false, map = null, layer = null, base = null, routes = null;

  async function openRace(){
    $('rc-new').hidden = !!raceId;
    file = null; codes = []; $('rc-preview').innerHTML = ''; $('rc-codes').innerHTML = ''; $('rc-entries').innerHTML = '';
    $('rc-detail').hidden = !raceId;
    race = null; setDirty(false);
    if(!raceId) return;
    const id = raceId, r = await api('/api/admin/races/' + id), same = openRace.last === id; openRace.last = id;
    if(id !== raceId) return;
    race = r; pts = r.points.map(p => Object.assign({}, p)); hist = []; snap();
    $('rc-join-code').value = r.join_code || ''; joinInfo(); $('rc-cand').innerHTML = ''; rider = 0;
    await showEditor(); await loadEntries(); await loadBoard();
    if(!same || race.state !== openRace.state) tab(race.state === 'draft' ? 'edit' : board.some(r => r.started) || race.state !== 'open' ? 'board' : 'people'); openRace.state = race.state;
  }

  // ---------- průběh, výsledky a opravy ----------
  let board = null, rider = 0, riderData = null;
  const FLAG = { gap:f => 'Výpadek GPS ' + Math.round(f.s / 60) + ' min, ' + (f.m / 1000).toFixed(1).replace('.', ',') + ' km', jump:f => 'Skok v poloze ' + (f.m / 1000).toFixed(1).replace('.', ',') + ' km', speed:f => 'Nereálná rychlost ' + f.kmh + ' km/h' };
  const KIND = { add:'Uznaný bod', remove:'Odebraný bod', out:'Vyřazení', in:'Zpět do pořadí', accept:'Uznáno jako dokončené', unaccept:'Zrušené uznání', unfinish:'Vrácen na trasu', reset:'Vynulovaná jízda', cancel:'Odstoupení jezdce', state:'Stav závodu' };
  const clock = t => t ? new Date(t).toLocaleTimeString('cs-CZ', { hour:'2-digit', minute:'2-digit' }) : '–';
  const dur = s => s == null ? '–' : Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  const joinInfo = () => { $('rc-approves').checked = !!race.code_approves; $('rc-link').value = location.origin + location.pathname.replace(/[^/]*$/, '') + 'zavod.html?id=' + race.id + (race.join_code ? '&kod=' + encodeURIComponent(race.join_code) : ''); $('rc-join-info').textContent = (race.join_code ? 'Členové se přihlásí na ' + HERE + ' kódem ' + race.join_code + '.' : 'Na ' + HERE + ' se může přihlásit kdokoli se schváleným účtem.') + ' Lidé z tabulky a lidé, které přidáš, kód závodu nepotřebují.'; };
  async function loadBoard(){
    $('rc-board-w').hidden = race.state === 'draft'; $('rc-board-no').hidden = race.state !== 'draft'; $('rc-eval').href = 'vyhodnoceni.html?zavod=' + raceId;
    const id = raceId, d = await api('/api/admin/races/' + id + '/board'); if(id !== raceId) return;
    board = d.riders; $('rc-public').checked = d.livePublic; $('rc-repeat').checked = race.allow_repeat; $('rc-t-board').textContent = race.state === 'draft' ? '' : board.filter(r => r.started).length + ' vyjelo';
    if(race.state === 'draft') return;
    const n = s => board.filter(r => r.status === s).length, orient = race.type === 'orientacni';
    $('rc-board-info').textContent = (race.state === 'confirmed' ? 'konečné' : 'průběžné') + ' · nevyjelo ' + n('nevyjel') + ' · na trase ' + n('na trase') + ' · v cíli ' + n('v cíli') + (n('bez Hotovo') ? ' · bez Hotovo ' + n('bez Hotovo') : '') + ' · ' + clock(d.now);
    const list = board.slice().sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9) || !!b.started - !!a.started || !!a.out - !!b.out || (b.hits || 0) - (a.hits || 0) || (b.percent || 0) - (a.percent || 0) || (a.start_no || 1e9) - (b.start_no || 1e9));
    $('rc-board').innerHTML = !list.length ? '<p class="a-note">Zatím nikdo není přihlášený.</p>' : '<div class="rc-tab"><table class="a-t"><thead><tr><th class="num">Pořadí</th><th class="num">Číslo</th><th>Jezdec</th><th>Stav</th><th class="num">' + (orient ? 'Body' : 'Trasa') + '</th><th class="num">Km</th><th>Start</th><th>Cíl</th><th>Čas</th><th>Poslední poloha</th><th>Upozornění</th><th></th></tr></thead><tbody>' + list.map(r =>
      '<tr' + (r.entry === rider ? ' class="rc-on"' : '') + '><td class="num">' + (r.rank || '–') + '</td><td class="num">' + (r.start_no || '–') + '</td><td>' + esc(r.nick || 'smazaný účet') + (r.full_name ? '<br><small>' + esc(r.full_name) + '</small>' : '') + '</td><td>' + esc(r.status + (r.again ? ', jede znovu' : '')) + (r.tries && r.tries.length > 1 ? '<br><small>pokusů ' + r.tries.length + '</small>' : '') + (orient && r.started && r.status !== 'na trase' && !r.out && r.hits < r.total ? '<br><small class="rc-miss">nemá všechny body (chybí ' + (r.total - r.hits) + ')</small>' : '') + '</td>' + (!r.started ? '<td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>' :
        '<td class="num">' + (orient ? r.hits + '/' + r.total : String(r.percent).replace('.', ',') + ' %' + (r.accepted ? ' (uznáno)' : '')) + '</td><td class="num">' + km(r.km) + '</td><td>' + clock(r.started) + '</td><td>' + clock(r.finished) + '</td><td>' + dur(r.seconds) + (r.laps ? '<small> nejrychlejší z ' + r.laps + '</small>' : '') + '</td><td>' + (r.last ? 'před ' + Math.max(0, Math.round((d.now - r.last) / 60000)) + ' min' : 'žádná') + '</td><td>' + (r.flags.length ? '<span class="rc-flag">' + r.flags.length + '×</span>' : '') + '</td><td><button class="a-btn" type="button" data-rider="' + r.entry + '">Detail</button></td>') + '</tr>').join('') + '</tbody></table></div>';
    await drawRiders(); if(rider) await openRider(rider);
    const log = await api('/api/admin/races/' + id + '/log');
    $('rc-log').innerHTML = !log.length ? '<p class="a-note">Zatím prázdný.</p>' : '<div class="rc-tab"><table class="a-t"><tbody>' + log.map(l => '<tr><td>' + when(l.created_at) + '</td><td>' + (l.start_no ? 'Jezdec ' + l.start_no : '') + '</td><td>' + esc(KIND[l.kind] || l.kind) + (l.point_no ? ' ' + l.point_no : '') + '</td><td style="white-space:normal">' + esc(l.reason) + '</td><td>' + esc(l.by || '–') + '</td></tr>').join('') + '</tbody></table></div>';
  }
  // přesné polohy všech na trase, stopa vybraného jezdce
  let ridersLayer = null;
  async function drawRiders(){
    if(!map) return; if(!ridersLayer) ridersLayer = L.layerGroup().addTo(map);
    const live = race.state === 'open' ? (await api('/api/races/' + raceId + '/live')).riders : [];
    ridersLayer.clearLayers();
    live.forEach(r => L.marker([r.lat, r.lon], { zIndexOffset:500, icon:L.divIcon({ className:'', iconSize:[0, 0], html:'<div class="rc-live">' + esc((r.startNo || '') + ' ' + (r.nick || '')) + ' · ' + Math.round(r.ageSeconds / 60) + ' min</div>' }) }).addTo(ridersLayer));
  }
  async function openRider(entry){
    const r = board.find(x => x.entry === entry), box = $('rc-rider'); if(!r || !r.started){ rider = 0; box.hidden = true; return; }
    rider = entry; const d = riderData = await api('/api/admin/races/' + raceId + '/entries/' + entry + '/track'); if(rider !== entry) return;
    if(openRider.line) openRider.line.remove();
    if(map && d.track.length){ openRider.line = L.polyline(d.track.map(p => [p[1], p[2]]), { color:'#9C27B0', weight:4, interactive:false }).addTo(map); window.CendurMaps.casing(map, openRider.line, 399); }
    const can = ['open', 'closed'].includes(race.state), b = (k, t, no, c) => '<button class="a-btn ' + (c || '') + '" type="button" data-fix="' + k + '"' + (no ? ' data-no="' + no + '"' : '') + '>' + t + '</button>', hit = new Map(d.hits);
    box.hidden = false; box.className = 'rc-rider';
    box.innerHTML = '<h3 class="a-sub">' + esc((r.start_no ? r.start_no + ' · ' : '') + (r.nick || '')) + ' <small>' + esc(r.full_name || '') + '</small></h3><p>' + (d.deleted ? 'Podrobná stopa je smazaná, výsledek zůstal.' : d.track.length ? 'Stopa je fialově v mapě. ' : 'Telefon zatím žádnou polohu neposlal. ') + '</p>' +
      (race.type === 'orientacni' ? '<div class="rc-tab"><table class="a-t"><tbody>' + race.points.map(p => { const ok = r.points.includes(p.no), fixed = (d.fixes.add || []).includes(p.no) ? ' (uznal admin)' : (d.fixes.remove || []).includes(p.no) ? ' (odebral admin)' : ''; return '<tr><td class="num">' + p.no + '</td><td>' + esc(p.name) + '</td><td>' + (ok ? '✓ ' + (hit.has(p.no) ? clock(hit.get(p.no)) : '') : 'nesplněno') + fixed + '</td><td>' + (can ? b(ok ? 'remove' : 'add', ok ? 'Odebrat' : 'Uznat', p.no) : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
      (d.flags.length ? '<ul class="rc-sum">' + d.flags.slice(0, 30).map(f => '<li><button class="a-btn" type="button" data-at="' + f.t + '">' + clock(f.t) + '</button> ' + esc(FLAG[f.type](f)) + '</li>').join('') + '</ul>' : '') +
      '<p>' + (can ? (race.type === 'trasa' ? b(r.accepted ? 'unaccept' : 'accept', r.accepted ? 'Zrušit uznání' : 'Uznat jako dokončené') : '') + b(r.out ? 'in' : 'out', r.out ? 'Vrátit do pořadí' : 'Vyřadit', 0, r.out ? '' : 'red') + (race.state === 'open' && r.finished ? b('unfinish', 'Vrátit na trasu') : '') + b('reset', 'Vynulovat jízdu', 0, 'red') : '') + '<button class="a-btn" type="button" data-rider-close="1">Zavřít detail</button></p>';
    document.querySelectorAll('#rc-board tr.rc-on').forEach(x => x.classList.remove('rc-on')); const row = document.querySelector('[data-rider="' + entry + '"]'); if(row) row.closest('tr').classList.add('rc-on');
  }
  async function fixRider(kind, no){
    const reason = prompt(KIND[kind] + (no ? ' ' + no : '') + (kind === 'reset' ? ': smažou se všechny pokusy jezdce i s výsledkem a bude moct odstartovat znovu' : '') + '. Důvod (zapíše se do deníku):'); if(!reason) return;
    await api('/api/admin/races/' + raceId + '/entries/' + rider + '/fix', { kind, pointNo:no, reason }); toast('Oprava je uložená.'); await loadBoard();
  }
  const exportTable = () => download('/api/admin/races/' + raceId + '/export', 'vysledky-' + race.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-') + '.xlsx');
  async function findUsers(){
    const list = await api('/api/admin/races/' + raceId + '/candidates?q=' + encodeURIComponent($('rc-q').value));
    $('rc-cand').innerHTML = !list.length ? '<p class="a-note">Nikdo další nenalezen.</p>' : '<div class="rc-tab"><table class="a-t"><tbody>' + list.map(u => '<tr><td><label class="rc-inline"><input type="checkbox" value="' + u.id + '"> ' + esc(u.nick) + '</label></td><td>' + esc(u.email) + '</td><td>' + esc(u.bike || '') + '</td></tr>').join('') + '</tbody></table></div><p><button class="a-btn green" type="button" id="rc-add">Přidat vybrané</button></p>';
  }

  // ---------- nastavení závodu, mapa a stav ----------
  // změny zadání se ukládají samy chvíli po poslední úpravě
  let saveT = 0, ver = 0;
  const savedText = (t, bad) => { const x = $('rc-dirty'); x.textContent = t; x.classList.toggle('bad', !!bad); };
  const setDirty = v => { clearTimeout(saveT); dirty = v; if(v){ ver++; savedText('Ukládám…'); saveT = setTimeout(autosave, 900); } else savedText(''); };
  // bod se špatnou hodnotou se označí přímo v tabulce; vrátí první z nich
  function badPoint(){
    const bad = p => !String(p.name).trim() ? 'name' : !Number.isInteger(p.radius) || p.radius < 5 || p.radius > 500 ? 'radius' : null, ori = race.type === 'orientacni' && race.state === 'draft'; let first = null;
    $('rc-points').querySelectorAll('tr[data-i]').forEach(tr => { const p = pts[tr.dataset.i], f = ori && p && bad(p); tr.querySelectorAll('input').forEach(x => { const on = !!f && x.dataset.f === f; x.classList.toggle('bad', on); x.setAttribute('aria-invalid', on); if(on && !first) first = { input:x, text:'Bod ' + p.no + ': ' + (f === 'name' ? 'doplň název.' : 'uznat jde na 5 až 500 m od bodu.') }; }); });
    const n = $('rc-pt-note'); if(n){ const tiny = ori ? pts.filter(p => p.radius >= 5 && p.radius < 15).map(p => p.no) : []; n.className = first ? 'rc-pt-bad' : 'a-note'; n.textContent = first ? first.text : tiny.length ? 'Bod' + (tiny.length > 1 ? 'y ' : ' ') + tiny.join(', ') + ': GPS v telefonu se běžně plete o 3 až 10 m, takže se průjezd nemusí vždy uznat. Spolehlivější je aspoň 15 m.' : ''; n.hidden = !n.textContent; }
    return first;
  }
  async function autosave(){
    if(!dirty || !race) return;
    try{ await saveRace(); }
    catch(e){ savedText('Neuloženo: ' + e.message, true); }
  }
  // Vrátit změnu: předchozí podoby bodů
  let hist = [];
  const snap = () => { const s = JSON.stringify(pts); if(hist[hist.length - 1] !== s) hist.push(s); if(hist.length > 60) hist.shift(); $('rc-undo').disabled = hist.length < 2; };
  function undo(){ if(hist.length < 2) return; hist.pop(); pts = JSON.parse(hist[hist.length - 1]); $('rc-undo').disabled = hist.length < 2; insertAt = null; setDirty(true); renderPoints(); drawMap(); }
  function tab(name){ document.querySelectorAll('.rc-tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === name)); document.querySelectorAll('#rc-detail > [data-pane]').forEach(p => { p.hidden = p.dataset.pane !== name; });
    if(name !== 'people' && map){ const w = document.querySelector('.rc-map-w'); if(name === 'board' && race && race.state !== 'draft') $('rc-rider').before(w); else if(name === 'edit') $('rc-points').before(w); drawMap(true); } }
  const when = d => new Date(d).toLocaleString('cs-CZ', { day:'numeric', month:'numeric', hour:'2-digit', minute:'2-digit' });
  async function showEditor(){
    const draft = race.state === 'draft', trasa = race.type === 'trasa', ran = race.rides > 0 || ['closed', 'confirmed'].includes(race.state), btn = (s, t, c) => '<button class="a-btn ' + (c || '') + '" type="button" data-state="' + s + '">' + t + '</button>';
    $('rc-badge').textContent = STATE[race.state]; $('rc-badge').dataset.s = race.state;
    $('rc-state-info').textContent = draft ? 'Zadání zatím vidí jen správci.' : race.state === 'open' ? 'Od ' + when(race.opened_at) + ' zadání vidí přihlášení jezdci.' : race.closed_at ? 'Ukončený ' + when(race.closed_at) + '.' : '';
    const back = ran ? (isAdmin ? btn('wipe', 'Zrušit závod a upravit', 'red') : '') : btn('draft', 'Vrátit do přípravy');   // s jízdami jde zpátky jen zrušením (smaže výsledky), to smí jen admin
    $('rc-state-btns').innerHTML = draft ? btn('open', 'Otevřít závod', 'green big') + btn('delete', 'Smazat závod', 'red') : race.state === 'open' ? btn('closed', 'Ukončit závod', 'green') + back : race.state === 'closed' ? btn('confirmed', 'Potvrdit výsledky', 'green') + btn('open', 'Znovu otevřít') + back : btn('closed', 'Zrušit potvrzení') + back;
    $('rc-lock').hidden = draft; $('rc-lock').innerHTML = draft ? '' : '<span>' + (ran ? 'Závod už běžel, proto je zadání zamčené. ' + (isAdmin ? 'Když ho zrušíš, výsledky se smažou, závod upravíš a otevřeš znovu.' : 'Zrušit ho a upravit může jen admin.') : 'Závod je otevřený, zadání jde měnit jen v přípravě. Zatím nikdo nevyjel, takže ho můžeš v klidu vrátit.') + '</span>' + back;
    $('rc-name').textContent = race.title; $('rc-w-from').value = race.date_from; $('rc-w-to').value = race.date_to; $('rc-w-place').value = race.place; $('rc-w-desc').value = race.description; whenDirty = false;
    if(openRider.line){ openRider.line.remove(); openRider.line = null; } if(ridersLayer) ridersLayer.clearLayers(); $('rc-rider').hidden = true;
    $('rc-e-title').value = race.title;
    $('rc-trasa').hidden = !trasa; $('rc-points').hidden = trasa; $('rc-min').disabled = !trasa;
    $('rc-min').value = race.min_percent;
    if(trasa){
      if(draft && !routes) routes = await api('/api/admin/race-routes');
      const list = draft ? routes : [];
      $('rc-route').innerHTML = '<option value="">Vyber trasu</option>' + list.map(r => '<option value="' + r.id + '">' + esc(r.name) + ' · ' + km(r.km) + '</option>').join('') +
        (race.route_name && !list.some(r => r.id === race.route_id) ? '<option value="' + (race.route_id || '') + '">' + esc(race.route_name) + ' · ' + km(race.route_km) + '</option>' : '');
      $('rc-route').value = race.route_id || ''; if(!draft) $('rc-route').selectedIndex = $('rc-route').options.length - 1;
    }
    $('rc-edit').querySelectorAll('input,select,textarea').forEach(x => { if('when' in x.dataset) x.disabled = false; else if(x.id !== 'rc-min' || trasa) x.disabled = !draft; });
    $('rc-map-hint').textContent = trasa ? '' : draft ? 'Klepnutím do mapy přidáš bod, tažením ho posuneš. Kroužek ukazuje, na jakou vzdálenost se bod uzná.' : ''; $('rc-undo').hidden = !draft || trasa;
    insertAt = null; if(draft && !trasa && pts.some((p, i) => p.no !== i + 1)){ renumber(); setDirty(true); }   // mezery v číslech z dřívějška
    renderPoints(); await initMap(); drawMap(true);
  }
  const km = v => (+v || 0).toFixed(1).replace('.', ',') + ' km';
  const addScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src + '?v=' + window.CENDUROFF_WEB_VERSION; s.onload = ok; s.onerror = () => no(new Error('Mapu se nepodařilo načíst.')); document.body.appendChild(s); });
  async function initMap(){
    if(map) return;
    await window.CendurPeople.loadLeaflet();
    if(!window.CendurMaps) await addScript('public/basemaps.js');
    if(map) return;
    map = L.map('rc-map').setView([49.9, 18.1], 11);   // okolí Dolního Benešova
    if(!window.CendurSearch) await addScript('public/placesearch.js').catch(() => {});
    if(window.CendurSearch) window.CendurSearch.init({ map, button:$('rc-search') }); else $('rc-search').hidden = true;
    base = window.CendurMaps.attach(map, { toast }); layer = L.layerGroup().addTo(map);
    map.on('click', e => {
      if(!race || race.state !== 'draft' || race.type !== 'orientacni') return;
      const i = insertAt == null ? pts.length : insertAt;
      pts.splice(i, 0, { no:0, name:'Bod 0', lat:e.latlng.lat, lon:e.latlng.lng, radius:35 }); insertAt = null; pointsChanged();
    });
  }
  function drawMap(fit){
    if(!map) return;
    map.invalidateSize(); layer.clearLayers(); let box = [];
    if(race.type === 'trasa'){
      box = (race.route_points || []).map(p => [p[0], p[1]]);
      $('rc-loop').textContent = window.CendurRaceScore.isLoop(box) ? 'Trasa je okruh. Kola se měří sama při průjezdu startem a do pořadí jde nejrychlejší kolo. Kdo nemá dojeté celé kolo, nemá umístění.' : 'Pořadí je podle času od startu do cíle. Kdo projede méně procent trasy, nemá umístění.';
      if(box.length > 1) { L.polyline(box, { color:window.CendurMaps.shade('#FF6600'), weight:8, interactive:false }).addTo(layer); L.polyline(box, { color:'#FF6600', weight:5 }).addTo(layer); }
    } else pts.forEach(p => {
      const ring = L.circle([p.lat, p.lon], { radius:p.radius || 35, color:'#FF6600', weight:2, fillOpacity:.15, interactive:false }).addTo(layer);
      const m = L.marker([p.lat, p.lon], { draggable:race.state === 'draft', title:p.name, icon:L.divIcon({ className:'', iconSize:[30, 30], iconAnchor:[15, 15], html:'<div class="rc-pin">' + esc(p.no || '?') + '</div>' }) }).addTo(layer);
      m.on('drag', () => ring.setLatLng(m.getLatLng()));
      m.on('dragend', () => { const l = m.getLatLng(); p.lat = l.lat; p.lon = l.lng; snap(); setDirty(true); });
      box.push([p.lat, p.lon]);
    });
    if(fit && box.length) map.fitBounds(box, { padding:[30, 30], maxZoom:15 });
  }
  // čísla bodů jdou vždy po sobě podle pořadí v tabulce; název „Bod 5“ se mění s číslem, vlastní název zůstane
  let insertAt = null;
  function renumber(){ pts.forEach((p, i) => { if(p.name === 'Bod ' + p.no) p.name = 'Bod ' + (i + 1); p.no = i + 1; }); }
  function pointsChanged(){ renumber(); snap(); setDirty(true); renderPoints(); drawMap(); }
  function renderPoints(){
    $('rc-t-edit').textContent = race.type === 'orientacni' ? pts.length + (pts.length === 1 ? ' bod' : pts.length > 1 && pts.length < 5 ? ' body' : ' bodů') : '';
    if(race.type === 'orientacni' && race.state === 'draft') $('rc-map-hint').textContent = insertAt == null ? 'Klepnutím do mapy přidáš bod na konec, tažením ho posuneš. Tlačítkem + vložíš nový bod před vybraný. Pořadí změníš v tabulce přetažením bodu za číslo. Oranžový kroužek ukazuje, jak blízko musí jezdec dojet, aby se bod uznal.' : 'Klepni do mapy, kde má být nový bod. Dostane číslo ' + (insertAt + 1) + ' a další se posunou.';
    $('rc-map-hint').classList.toggle('rc-arm', insertAt != null);
    if(race.type === 'trasa') return;
    const ro = race.state === 'draft' ? '' : ' disabled';
    const top = ($('rc-points').querySelector('.rc-tab') || {}).scrollTop || 0;
    $('rc-points').innerHTML = !pts.length ? '<p class="a-note">Zatím žádný bod.</p>' : '<div class="rc-tab"><table class="a-t"><thead><tr><th>Pořadí</th><th>Název</th><th title="Jak blízko k bodu musí jezdec dojet, aby se uznal">Uznat do (m)</th><th></th></tr></thead><tbody>' + pts.map((p, i) =>
      '<tr data-i="' + i + '"><td>' + (ro ? '<b class="rc-no">' + p.no + '</b>' : '<button type="button" class="rc-grip" data-grip title="Přetáhni a změníš pořadí" aria-label="Bod ' + p.no + ', přetáhni nebo posuň šipkami nahoru a dolů"><i aria-hidden="true"></i><b class="rc-no">' + p.no + '</b></button>') + '</td><td><input data-f="name" aria-label="Název bodu" maxlength="80" value="' + esc(p.name) + '"' + ro + '></td><td><input data-f="radius" aria-label="Uznat do metrů" type="number" min="5" max="500" value="' + esc(p.radius) + '"' + ro + '></td><td><button class="a-btn" type="button" data-pt="show" title="Ukázat v mapě" aria-label="Ukázat v mapě">◎</button>' +
      (ro ? '' : '<button class="a-btn" type="button" data-pt="ins" aria-pressed="' + (insertAt === i) + '" title="Vložit nový bod před tenhle" aria-label="Vložit nový bod před tenhle">+</button><button class="a-btn red" type="button" data-pt="del" title="Smazat bod" aria-label="Smazat bod">×</button>') + '</td></tr>').join('') + '</tbody></table></div><p id="rc-pt-note" role="status" hidden></p>'; if(top) $('rc-points').querySelector('.rc-tab').scrollTop = top; badPoint();
  }
  // přetažení bodu v tabulce; tažený řádek zůstává na místě v dokumentu a přeskupují se ostatní, jinak by dotyk skončil
  function moveTo(from, to){ if(to < 0 || to >= pts.length || to === from) return; pts.splice(to, 0, pts.splice(from, 1)[0]); insertAt = null; pointsChanged(); }
  function drag(ev, grip){
    if(ev.button) return; ev.preventDefault(); grip.focus({ preventScroll:true });
    const row = grip.closest('tr'), body = row.parentNode, box = body.closest('.rc-tab'), from = Number(row.dataset.i), ptr = ev.pointerId; let y = ev.clientY, raf = 0;
    row.classList.add('rc-drag'); document.body.classList.add('rc-dragging');
    const mid = r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; };
    const place = () => {
      for(let r; (r = row.nextElementSibling) && y > mid(r);) body.insertBefore(r, row);
      for(let r; (r = row.previousElementSibling) && y < mid(r);) body.insertBefore(r, row.nextElementSibling);
      [...body.children].forEach((r, i) => { r.querySelector('.rc-no').textContent = i + 1; });
    };
    // u kraje tabulky nebo okna se posouvá sama
    const scroll = () => {
      const b = box.getBoundingClientRect(), up = Math.max(b.top, 70) + 36, down = Math.min(b.bottom, innerHeight) - 36, d = y < up ? -9 : y > down ? 9 : 0;
      if(d){ const was = box.scrollTop; box.scrollTop += d; if(box.scrollTop === was && (d < 0 ? b.top < 70 : b.bottom > innerHeight)) scrollBy(0, d); place(); }
      raf = requestAnimationFrame(scroll);
    };
    const move = e => { if(e.pointerId === ptr){ y = e.clientY; place(); } };
    const stop = ok => {
      cancelAnimationFrame(raf); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); removeEventListener('keydown', esc1, true); document.body.classList.remove('rc-dragging');
      const to = [...body.children].indexOf(row); if(!body.isConnected) return; if(ok && to !== from) moveTo(from, to); else renderPoints(); focusGrip(ok ? to : from);
    };
    const up = e => { if(e.pointerId === ptr) stop(true); }, cancel = e => { if(e.pointerId === ptr) stop(false); }, esc1 = e => { if(e.key === 'Escape'){ e.stopPropagation(); stop(false); } };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel); addEventListener('keydown', esc1, true); raf = requestAnimationFrame(scroll);
  }
  const focusGrip = i => { const g = $('rc-points').querySelectorAll('[data-grip]')[i]; if(g) g.focus({ preventScroll:true }); };
  let whenDirty = false;
  async function saveRace(){
    const id = raceId, v = ver;
    if(whenDirty){
      await api('/api/admin/races/' + id + '/info', { dateFrom:$('rc-w-from').value, dateTo:$('rc-w-to').value < $('rc-w-from').value ? $('rc-w-from').value : $('rc-w-to').value, place:$('rc-w-place').value, description:$('rc-w-desc').value }, 'PUT');
      if(id !== raceId) return; whenDirty = v !== ver; if($('rc-w-to').value < $('rc-w-from').value && v === ver) $('rc-w-to').value = $('rc-w-from').value;
    }
    if(race.state === 'draft'){
      if($('rc-e-title').value.trim().length < 3) throw new Error('napiš název závodu (aspoň 3 znaky).');
      const bad = badPoint(); if(bad) throw Object.assign(new Error(bad.text), { input:bad.input });
      await api('/api/admin/races/' + id, { title:$('rc-e-title').value, minPercent:Number($('rc-min').value), routeId:Number($('rc-route').value) || null, points:pts }, 'PUT');
      if(id === raceId) $('rc-name').textContent = race.title = $('rc-e-title').value.trim();
    }
    if(id === raceId && v === ver){ setDirty(false); savedText('✓ Uloženo'); }   // mezitím další úprava se uloží zvlášť
  }
  async function changeState(to){
    // chyba v bodu se ukáže u něj, ne v hlášce dole
    if(to !== 'delete' && dirty) try{ await saveRace(); }catch(e){ if(!e.input) throw e; savedText('Neuloženo: ' + e.message, true); tab('edit'); e.input.scrollIntoView({ block:'center' }); e.input.focus(); return; }
    if(!await confirmState(race, to)) return;
    setDirty(false); if(to === 'delete'){ raceId = 0; location.hash = '#zavody'; return; }
    await openRace();
    if(to === 'wipe'){ tab('edit'); $('a-race-sec').scrollIntoView(); }
  }
  async function loadEntries(){
    const id = raceId, list = await api('/api/admin/races/' + id + '/entries');
    if(id !== raceId) return;   // mezitím přepnutý závod
    const pending = list.filter(x => x.pending);
    $('rc-t-people').textContent = list.length;
    $('rc-count').textContent = list.length ? list.length + ' celkem, z toho ' + pending.length + ' čeká na první přihlášení' : 'zatím nikdo';
    $('rc-code-btns').hidden = !pending.length || !race || !['draft', 'open'].includes(race.state);
    document.querySelector('[data-codes="missing"]').hidden = !pending.some(x => !x.code_at);
    document.querySelector('[data-codes="all"]').hidden = !pending.some(x => x.code_at);
    $('rc-entries').innerHTML = !list.length ? '' : '<div class="rc-tab"><table class="a-t"><thead><tr><th class="num">Číslo</th><th>Jméno</th><th>Přezdívka</th><th>E-mail</th><th>Motorka</th><th>Účet</th><th></th></tr></thead><tbody>' +
      list.map(x => '<tr><td class="num">' + (x.start_no || '–') + '</td><td>' + esc(x.full_name || '–') + '</td><td>' + esc(x.nick || '–') + '</td><td>' + esc(x.email || 'účet smazán') + '</td><td>' + esc(x.bike || '–') + '</td><td>' +
        (!x.email ? '–' : !x.approved ? 'čeká na schválení' : !x.pending ? 'vlastní heslo' : (x.code_at ? 'kód vytvořen ' : 'bez kódu ') + '<button class="a-btn" type="button" data-one="' + x.id + '">' + (x.code_at ? 'Nový kód' : 'Vytvořit kód') + '</button>') + '</td><td><button class="a-btn" type="button" data-no="' + x.id + '" data-now="' + (x.start_no || '') + '">Číslo</button>' + (race && race.state === 'draft' ? '<button class="a-btn" type="button" data-out="' + x.id + '">Odhlásit</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>';
  }

  function showPreview(r){
    const c = r.counts, ok = c.new + c.join + c.update;
    $('rc-preview').innerHTML = '<ul class="rc-sum"><li><b>' + c.new + '</b> nových účtů</li><li><b>' + c.join + '</b> účet už má, jen se přihlásí do závodu (heslo ani přezdívka se nezmění)</li>' +
      (c.update ? '<li><b>' + c.update + '</b> už je v závodě, upraví se údaje</li>' : '') + (c.same ? '<li><b>' + c.same + '</b> beze změny</li>' : '') + '<li><b>' + c.error + '</b> řádků s chybou, ty se přeskočí</li></ul>' +
      '<div class="rc-tab"><table class="a-t"><thead><tr><th class="num">Řádek</th><th class="num">Číslo</th><th>Jméno</th><th>E-mail</th><th>Motorka</th><th>Co se stane</th></tr></thead><tbody>' +
      r.rows.slice().sort((a, b) => (b.action === 'error') - (a.action === 'error') || a.line - b.line).map(x => '<tr' + (x.error ? ' class="err"' : '') + '><td class="num">' + x.line + '</td><td class="num">' + (x.startNo || '–') + '</td><td>' + esc(x.name) + '</td><td>' + esc(x.email) + '</td><td>' + esc(x.bike) + '</td><td>' +
        esc(x.error || ACTION[x.action]) + (x.waiting ? ' (účet čeká na tvoje schválení)' : '') + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p>' + (ok ? '<button class="a-btn green" type="button" id="rc-commit">Uložit ' + ok + ' závodníků</button>' : 'Není co uložit. ') + '<button class="a-btn" type="button" id="rc-drop">Zavřít náhled</button></p>';
  }
  function showCodes(){
    $('rc-codes').innerHTML = !codes.length ? '' : '<p class="rc-warn">Kódy se ukážou jen teď. Vytiskni je, než stránku zavřeš. Starší kódy těchhle jezdců už neplatí.</p>' +
      '<div class="rc-tab"><table class="a-t"><thead><tr><th class="num">Číslo</th><th>Jméno</th><th>E-mail</th><th>Kód</th></tr></thead><tbody>' +
      codes.map(x => '<tr><td class="num">' + (x.startNo || '–') + '</td><td>' + esc(x.name) + '</td><td>' + esc(x.email) + '</td><td class="rc-code">' + esc(x.code) + '</td></tr>').join('') +
      '</tbody></table></div><p><button class="a-btn green" type="button" id="rc-print">Vytisknout lístky (' + codes.length + ')</button></p>';
  }
  function printCodes(){
    const w = window.open('', '_blank'); if(!w){ toast('Prohlížeč zablokoval okno s tiskem, povol ho pro tuhle stránku.'); return; }
    w.document.write('<!DOCTYPE html><html lang="cs"><head><meta charset="UTF-8"><title>Kódy jezdců</title><style>@page{size:A4;margin:10mm}*{box-sizing:border-box}body{margin:0;font:11pt Arial,sans-serif;color:#000}' +
      'main{display:grid;grid-template-columns:1fr 1fr}section{border:1px dashed #888;padding:5mm;height:55mm;break-inside:avoid;overflow:hidden}header{display:flex;justify-content:space-between;gap:4mm}h1{font-size:12pt;margin:0}.no{font-size:22pt;font-weight:700;line-height:1}' +
      'p{margin:2mm 0 0;overflow-wrap:anywhere}.code{font:700 19pt monospace;letter-spacing:1px}small{font-size:9pt}</style></head><body><main>' +
      codes.map(x => '<section><header><div><h1>' + esc(race.title) + '</h1>' + esc(x.name) + '</div><div class="no">' + esc(x.startNo || '') + '</div></header><p>Přihlas se na <b>' + esc(HERE) + '</b><br>E-mail: ' + esc(x.email) + '</p><p class="code">' + esc(x.code) + '</p><p><small>Kód napiš místo hesla. Platí, dokud si nenastavíš vlastní heslo.</small></p></section>').join('') + '</main></body></html>');
    w.document.close(); w.focus(); w.print();
  }

  const readFile = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('Soubor se nepodařilo přečíst.')); r.readAsDataURL(f); });

  function bind(){
    window.addEventListener('beforeunload', e => { if(dirty) e.preventDefault(); });
    $('rc-board-load').addEventListener('click', ev => busy(ev.currentTarget, loadBoard));
    $('rc-export').addEventListener('click', ev => busy(ev.currentTarget, exportTable));
    $('rc-join').addEventListener('submit', ev => { ev.preventDefault(); busy(ev.target.querySelector('button'), async () => { const r = await api('/api/admin/races/' + raceId + '/join-code', { code:$('rc-join-code').value, approves:$('rc-approves').checked }, 'PUT'); race.join_code = r.joinCode; race.code_approves = r.approves; $('rc-join-code').value = race.join_code || ''; joinInfo(); toast('Kód závodu je uložený.'); }); });
    $('rc-repeat').addEventListener('change', async () => { const x = $('rc-repeat'); x.disabled = true; try{ await api('/api/admin/races/' + raceId + '/repeat', { allow:x.checked }, 'PUT'); race.allow_repeat = x.checked; }catch(e){ x.checked = !x.checked; toast(e.message); } x.disabled = false; });
    $('rc-public').addEventListener('change', async () => { const x = $('rc-public'); x.disabled = true; try{ await api('/api/admin/races/' + raceId + '/live', { public:x.checked }, 'PUT'); }catch(e){ x.checked = !x.checked; toast(e.message); } x.disabled = false; });
    $('rc-link-copy').addEventListener('click', async () => { const x = $('rc-link'); x.select(); try{ await navigator.clipboard.writeText(x.value); }catch(e){ document.execCommand('copy'); } toast('Odkaz je zkopírovaný, pošli ho jezdcům.'); });
    $('rc-find').addEventListener('submit', ev => { ev.preventDefault(); busy(ev.target.querySelector('button'), findUsers); });
    // běžící závod se sám obnovuje, jen když je Admin vidět a nic se v něm nepíše
    setInterval(() => { if(race && race.state === 'open' && document.visibilityState === 'visible' && $('rc-board-w').offsetParent) loadBoard().catch(() => {}); }, 60000);
    $('rc-base').addEventListener('click', () => { if(base) base.toggle(); });
    $('rc-undo').addEventListener('click', undo);
    document.querySelector('.rc-tabs').addEventListener('click', ev => { const b = ev.target.closest('[data-tab]'); if(b) tab(b.dataset.tab); });
    $('rc-edit').addEventListener('input', ev => {
      if(ev.target.closest('#c-search')) return;   // hledání místa v mapě
      if('when' in ev.target.dataset) whenDirty = true;
      setDirty(true);
      const f = ev.target.dataset.f, tr = ev.target.closest('tr'); if(!f || !tr) return;
      pts[tr.dataset.i][f] = f === 'name' ? ev.target.value : Number(ev.target.value); drawMap();
    });
    $('rc-points').addEventListener('pointerdown', ev => { const g = ev.target.closest('[data-grip]'); if(g) drag(ev, g); });
    $('rc-points').addEventListener('keydown', ev => {
      const g = ev.target.closest('[data-grip]'), d = ev.key === 'ArrowUp' ? -1 : ev.key === 'ArrowDown' ? 1 : 0; if(!g || !d) return;
      ev.preventDefault(); const i = Number(g.closest('tr').dataset.i), to = Math.max(0, Math.min(pts.length - 1, i + d)); moveTo(i, to); focusGrip(to);
      const r = $('rc-points').querySelectorAll('tr[data-i]')[to]; if(r) r.scrollIntoView({ block:'nearest' });
    });
    $('rc-edit').addEventListener('change', ev => { if(['name', 'radius'].includes(ev.target.dataset.f)) snap(); });
    $('rc-route').addEventListener('change', () => busy($('rc-route'), async () => {
      const id = Number($('rc-route').value), to = race; to.route_points = null;
      if(id) to.route_points = (await api('/api/routes/' + id)).route.points;
      if(to === race) drawMap(true);
    }));
    $('rc-new').addEventListener('submit', ev => { ev.preventDefault(); busy(ev.target.querySelector('[type=submit]'), async () => {
      const type = ev.target.querySelector('[name=rc-type]:checked').value;
      const r = await api('/api/admin/races', { title:$('rc-title').value, type, dateFrom:$('rc-ev-from').value, dateTo:$('rc-ev-to').value, place:$('rc-ev-place').value, description:$('rc-ev-desc').value });
      $('rc-new').reset(); toast(type === 'trasa' ? 'Závod je založený. Vyber trasu.' : 'Závod je založený. Přidej body do mapy.'); location.hash = '#zavody/' + r.id + '/upravit';
    }); });
    $('rc-file-open').addEventListener('click', () => $('rc-file').click());
    $('rc-file').addEventListener('change', () => { const f = $('rc-file').files[0]; $('rc-file').value = ''; if(!f) return; busy($('rc-file-open'), async () => {
      $('rc-preview').innerHTML = ''; file = null;
      if(f.size > 5e6) throw new Error('Tabulka je moc velká (nejvýš 5 MB).');
      const data = await readFile(f), r = await api('/api/admin/races/' + raceId + '/import', { file:data, commit:false });
      file = data; showPreview(r);
    }); });
    $('a-race-sec').addEventListener('click', ev => {
      const b = ev.target.closest('button'); if(!b) return;
      if(b.id === 'rc-drop'){ file = null; $('rc-preview').innerHTML = ''; }
      else if(b.id === 'rc-print') printCodes();
      else if(b.id === 'rc-add') busy(b, async () => {
        const userIds = [...document.querySelectorAll('#rc-cand input:checked')].map(x => Number(x.value));
        const r = await api('/api/admin/races/' + raceId + '/entries', { userIds }); toast('Přidáno jezdců: ' + r.added + '.'); await findUsers(); await loadEntries(); await loadBoard();
      });
      else if(b.dataset.rider) busy(b, async () => { await openRider(Number(b.dataset.rider)); if(openRider.line) map.fitBounds(openRider.line.getBounds(), { padding:[30, 30], maxZoom:15 }); $('rc-rider').scrollIntoView({ block:'nearest' }); });
      else if(b.dataset.riderClose){ rider = 0; $('rc-rider').hidden = true; if(openRider.line){ openRider.line.remove(); openRider.line = null; } }
      else if(b.dataset.fix) busy(b, () => fixRider(b.dataset.fix, Number(b.dataset.no) || undefined));
      else if(b.dataset.at){ const p = riderData.track.reduce((m, q) => !m || Math.abs(q[0] - b.dataset.at) < Math.abs(m[0] - b.dataset.at) ? q : m, null); if(p && map){ map.setView([p[1], p[2]], 15); $('rc-map').scrollIntoView({ block:'center' }); } }
      else if(b.dataset.state) busy(b, () => changeState(b.dataset.state));
      else if(b.dataset.pt){
        const i = Number(b.closest('tr').dataset.i);
        if(b.dataset.pt === 'show'){ map.setView([pts[i].lat, pts[i].lon], 16); $('rc-map').scrollIntoView({ block:'center' }); }
        else if(b.dataset.pt === 'ins'){ insertAt = insertAt === i ? null : i; renderPoints(); if(insertAt != null) $('rc-map-hint').scrollIntoView({ block:'start', behavior:'smooth' }); }
        else { pts.splice(i, 1); insertAt = null; pointsChanged(); }
      }
      else if(b.dataset.no) busy(b, async () => {
        const no = prompt('Startovní číslo:', b.dataset.now || ''); if(!no) return;
        await api('/api/admin/races/' + raceId + '/entries/' + b.dataset.no, { startNo:Number(no) }, 'PUT'); await loadEntries();
      });
      else if(b.dataset.out) busy(b, async () => { if(await ask({ title:'Odhlásit jezdce?', text:'Ze závodu zmizí, účet mu zůstane.', yes:'Odhlásit jezdce' })){ await api('/api/admin/races/' + raceId + '/entries/' + b.dataset.out, null, 'DELETE'); await loadEntries(); } });
      else if(b.id === 'rc-commit') busy(b, async () => {
        const c = (await api('/api/admin/races/' + raceId + '/import', { file, commit:true })).counts;
        file = null; $('rc-preview').innerHTML = ''; await loadEntries(); toast('Uloženo. Nových účtů: ' + c.new + ', jen přihlášených: ' + c.join + '.');
      });
      else if(b.dataset.codes || b.dataset.one){
        busy(b, async () => { if(b.dataset.codes === 'all' && !await ask({ title:'Vytvořit všechny kódy znovu?', text:'Dřív vytištěné kódy přestanou platit.', yes:'Vytvořit znovu' })) return; codes = await api('/api/admin/races/' + raceId + '/codes', b.dataset.one ? { entryId:Number(b.dataset.one) } : { mode:b.dataset.codes }); showCodes(); await loadEntries(); $('rc-codes').scrollIntoView({ block:'nearest' }); });
      }
    });
  }
  let bound = false;
  async function open(id, mod){
    if(!bound){ bind(); bound = true; } isAdmin = mod.admin; raceId = id; $('rc-back').href = '#zavody' + (id ? '/' + id : ''); $('rc-back').textContent = id ? '‹ Zpátky na závod' : '‹ Zpátky na závody';
    await openRace(); if(id) return;
    $('rc-title').focus();
  }
  // odchod ze správy: poslední úprava se ještě uloží
  async function leave(){ if(dirty && race) await saveRace().catch(e => toast('Poslední změna se neuložila: ' + e.message, 9000)); setDirty(false); raceId = 0; race = null; openRace.last = 0; }
  window.CendurZavodSprava = { open, leave };
})();
