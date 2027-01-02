// CendurOFF Admin – Závody: založení závodu, nahrání závodníků z tabulky a jednorázové kódy k tisku (races-api.js)
(function(){
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const HERE = location.host.replace(/^www\./, '') + '/zavod.html';   // adresa pro jezdce (ve zkušební kopii jiná)
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function api(url, body, method){
    const o = { credentials:'include', headers:{}, method:method || (body ? 'POST' : 'GET') };
    if(body){ o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    if(t) o.headers.Authorization = 'Bearer ' + t;
    const res = await fetch(API_URL + url, o);
    let data = null; try{ data = await res.json(); }catch(e){}
    if(!res.ok) throw new Error((data && data.error) || 'Něco se pokazilo.');
    return data;
  }
  const TYPE = { orientacni:'Orientační závod', trasa:'Trasa' };
  const ACTION = { new:'nový účet', join:'účet už má, jen přihlásit', update:'upravit údaje', same:'beze změny', error:'chyba, přeskočí se' };
  const day = s => s ? s.split('-').reverse().map(Number).join('. ') : '';
  const STATE = { draft:'V přípravě', open:'Otevřený', closed:'Ukončený', confirmed:'Výsledky potvrzené' };
  let races = [], raceId = 0, file = null, codes = [], race = null, pts = [], dirty = false, map = null, layer = null, base = null, routes = null;

  function toast(m){ const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => { t.style.display = 'none'; }, 4000); }
  // po dobu běhu nejde tlačítko stisknout podruhé
  async function busy(btn, fn){ if(btn.disabled) return; btn.disabled = true; try{ await fn(); }catch(e){ toast(e.message); } btn.disabled = false; }

  const label = r => r.title + ' · ' + TYPE[r.type] + ' · ' + r.event_title + ' ' + day(r.date_from);
  async function loadRaces(pick){
    races = await api('/api/admin/races');
    raceId = pick || (races.some(r => r.id === raceId) ? raceId : (races[0] || {}).id || 0);
    $('rc-sel').innerHTML = races.length ? races.map(r => '<option value="' + r.id + '"' + (r.id === raceId ? ' selected' : '') + '>' + esc(label(r)) + '</option>').join('') : '<option value="">Zatím žádný závod</option>';
    await openRace();
  }
  async function openRace(){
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
        '<td class="num">' + (orient ? r.hits + '/' + r.total : String(r.percent).replace('.', ',') + ' %' + (r.accepted ? ' (uznáno)' : '')) + '</td><td class="num">' + km(r.km) + '</td><td>' + clock(r.started) + '</td><td>' + clock(r.finished) + '</td><td>' + dur(r.seconds) + '</td><td>' + (r.last ? 'před ' + Math.max(0, Math.round((d.now - r.last) / 60000)) + ' min' : 'žádná') + '</td><td>' + (r.flags.length ? '<span class="rc-flag">' + r.flags.length + '×</span>' : '') + '</td><td><button class="a-btn" type="button" data-rider="' + r.entry + '">Detail</button></td>') + '</tr>').join('') + '</tbody></table></div>';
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
  async function exportTable(){
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    const r = await fetch(API_URL + '/api/admin/races/' + raceId + '/export', { credentials:'include', headers:t ? { Authorization:'Bearer ' + t } : {} });
    if(!r.ok) throw new Error('Tabulku se nepodařilo stáhnout.');
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'vysledky-' + race.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-') + '.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  async function findUsers(){
    const list = await api('/api/admin/races/' + raceId + '/candidates?q=' + encodeURIComponent($('rc-q').value));
    $('rc-cand').innerHTML = !list.length ? '<p class="a-note">Nikdo další nenalezen.</p>' : '<div class="rc-tab"><table class="a-t"><tbody>' + list.map(u => '<tr><td><label class="rc-inline"><input type="checkbox" value="' + u.id + '"> ' + esc(u.nick) + '</label></td><td>' + esc(u.email) + '</td><td>' + esc(u.bike || '') + '</td></tr>').join('') + '</tbody></table></div><p><button class="a-btn green" type="button" id="rc-add">Přidat vybrané</button></p>';
  }

  // ---------- nastavení závodu, mapa a stav ----------
  // změny zadání se ukládají samy chvíli po poslední úpravě
  let saveT = 0, ver = 0;
  const savedText = (t, bad) => { const x = $('rc-dirty'); x.textContent = t; x.classList.toggle('bad', !!bad); };
  const setDirty = v => { clearTimeout(saveT); dirty = v; if(v){ ver++; savedText('Ukládám…'); saveT = setTimeout(autosave, 900); } else savedText(''); };
  async function autosave(){
    if(!dirty || !race) return;
    try{ await saveRace(); const o = $('rc-sel').selectedOptions[0], r = races.find(x => x.id === raceId); if(r && o && !dirty){ r.title = $('rc-e-title').value; o.textContent = label(r); } }
    catch(e){ savedText('Neuloženo: ' + e.message, true); }
  }
  // Vrátit změnu: předchozí podoby bodů
  let hist = [];
  const snap = () => { const s = JSON.stringify(pts); if(hist[hist.length - 1] !== s) hist.push(s); if(hist.length > 60) hist.shift(); $('rc-undo').disabled = hist.length < 2; };
  function undo(){ if(hist.length < 2) return; hist.pop(); pts = JSON.parse(hist[hist.length - 1]); $('rc-undo').disabled = hist.length < 2; insertAt = null; setDirty(true); renderPoints(); drawMap(); }
  function tab(name){ document.querySelectorAll('.rc-tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === name)); document.querySelectorAll('#rc-detail > [data-pane]').forEach(p => { p.hidden = p.dataset.pane !== name; });
    if(name !== 'people' && map){ const w = document.querySelector('.rc-map-w'); if(name === 'board' && race && race.state !== 'draft') $('rc-rider').before(w); else if(name === 'edit') $('rc-points').before(w); drawMap(true); } }
  const when = d => new Date(d).toLocaleString('cs-CZ', { day:'numeric', month:'numeric', hour:'2-digit', minute:'2-digit' });
  const leaveOk = () => !dirty || confirm('Neuložené změny závodu se ztratí. Pokračovat?');
  async function showEditor(){
    const draft = race.state === 'draft', trasa = race.type === 'trasa', btn = (s, t, c) => '<button class="a-btn ' + (c || '') + '" type="button" data-state="' + s + '">' + t + '</button>';
    $('rc-badge').textContent = STATE[race.state]; $('rc-badge').dataset.s = race.state;
    $('rc-state-info').textContent = draft ? 'Zadání zatím vidí jen admin.' : race.state === 'open' ? 'Od ' + when(race.opened_at) + ' zadání vidí přihlášení jezdci.' : race.closed_at ? 'Ukončený ' + when(race.closed_at) + '.' : '';
    $('rc-state-btns').innerHTML = draft ? btn('open', 'Otevřít závod', 'green') + btn('delete', 'Smazat závod', 'red') : race.state === 'open' ? btn('closed', 'Ukončit závod', 'red') + btn('draft', 'Vrátit do přípravy') : race.state === 'closed' ? btn('confirmed', 'Potvrdit výsledky', 'green') + btn('open', 'Znovu otevřít') : btn('closed', 'Zrušit potvrzení');
    if(openRider.line){ openRider.line.remove(); openRider.line = null; } if(ridersLayer) ridersLayer.clearLayers(); $('rc-rider').hidden = true;
    $('rc-e-title').value = race.title;
    $('rc-trasa').hidden = !trasa; $('rc-points').hidden = trasa; $('rc-min').disabled = !trasa;
    $('rc-min').value = race.min_percent; $('rc-timed').checked = race.timed; $('rc-timed-warn').hidden = !race.timed;
    if(trasa){
      if(draft && !routes) routes = await api('/api/admin/race-routes');
      const list = draft ? routes : [];
      $('rc-route').innerHTML = '<option value="">Vyber trasu</option>' + list.map(r => '<option value="' + r.id + '">' + esc(r.name) + ' · ' + km(r.km) + '</option>').join('') +
        (race.route_name && !list.some(r => r.id === race.route_id) ? '<option value="' + (race.route_id || '') + '">' + esc(race.route_name) + ' · ' + km(race.route_km) + '</option>' : '');
      $('rc-route').value = race.route_id || ''; if(!draft) $('rc-route').selectedIndex = $('rc-route').options.length - 1;
    }
    $('rc-edit').querySelectorAll('input,select').forEach(x => { if(x.id !== 'rc-min' || trasa) x.disabled = !draft; });
    $('rc-map-hint').textContent = trasa ? '' : draft ? 'Klepnutím do mapy přidáš bod, tažením ho posuneš. Kroužek ukazuje, na jakou vzdálenost se bod uzná.' : 'Závod je otevřený. Body jdou měnit jen v přípravě, vrátíš ho tam tlačítkem nahoře.'; $('rc-undo').hidden = !draft || trasa;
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
    if(race.type === 'orientacni' && race.state === 'draft') $('rc-map-hint').textContent = insertAt == null ? 'Klepnutím do mapy přidáš bod na konec, tažením ho posuneš. Tlačítkem + vložíš nový bod před vybraný. Pořadí změníš přepsáním čísla.' : 'Klepni do mapy, kde má být nový bod. Dostane číslo ' + (insertAt + 1) + ' a další se posunou.';
    $('rc-map-hint').classList.toggle('rc-arm', insertAt != null);
    if(race.type === 'trasa') return;
    const ro = race.state === 'draft' ? '' : ' disabled';
    $('rc-points').innerHTML = !pts.length ? '<p class="a-note">Zatím žádný bod.</p>' : '<div class="rc-tab"><table class="a-t"><thead><tr><th>Číslo</th><th>Název</th><th title="Na jakou vzdálenost se bod uzná">Do metrů</th><th></th></tr></thead><tbody>' + pts.map((p, i) =>
      '<tr data-i="' + i + '"><td><input data-f="no" aria-label="Číslo bodu" type="number" min="1" max="9999" value="' + esc(p.no) + '"' + ro + '></td><td><input data-f="name" aria-label="Název bodu" maxlength="80" value="' + esc(p.name) + '"' + ro + '></td><td><input data-f="radius" aria-label="Uznat do metrů" type="number" min="10" max="500" value="' + esc(p.radius) + '"' + ro + '></td><td><button class="a-btn" type="button" data-pt="show" title="Ukázat v mapě" aria-label="Ukázat v mapě">◎</button>' +
      (ro ? '' : '<button class="a-btn" type="button" data-pt="ins" aria-pressed="' + (insertAt === i) + '" title="Vložit nový bod před tenhle" aria-label="Vložit nový bod před tenhle">+</button><button class="a-btn red" type="button" data-pt="del" title="Smazat bod" aria-label="Smazat bod">×</button>') + '</td></tr>').join('') + '</tbody></table></div>';
  }
  async function saveRace(){
    const id = raceId, v = ver;
    if($('rc-e-title').value.trim().length < 3) throw new Error('napiš název závodu (aspoň 3 znaky).');
    await api('/api/admin/races/' + id, { title:$('rc-e-title').value, timed:$('rc-timed').checked, minPercent:Number($('rc-min').value), routeId:Number($('rc-route').value) || null, points:pts }, 'PUT');
    if(id === raceId && v === ver){ setDirty(false); savedText('✓ Uloženo'); }   // mezitím další úprava se uloží zvlášť
  }
  async function changeState(to){
    const name = '„' + race.title + '“';
    if(!confirm(to === 'delete' ? 'Smazat závod ' + name + ' i s přihlášenými jezdci? Účty jezdcům zůstanou.' : to === 'confirmed' ? 'Potvrdit výsledky závodu ' + name + '? Budou konečné a další data z telefonů už se nepřijmou.' : race.state === 'confirmed' ? 'Zrušit potvrzení? Výsledky budou zase průběžné a půjdou opravit.' : to === 'closed' ? 'Ukončit závod ' + name + '? Nevyužité kódy přestanou platit.' :
      to === 'draft' ? 'Vrátit závod ' + name + ' do přípravy? Jezdci přestanou zadání vidět, ale kdo ho už otevřel, ten ho zná.' : race.state === 'closed' ? 'Znovu otevřít závod ' + name + '? Nevyužité kódy je potřeba vytvořit znovu.' : 'Otevřít závod ' + name + '? Přihlášení jezdci hned uvidí zadání.')) return;
    if(to === 'delete'){ await api('/api/admin/races/' + raceId, null, 'DELETE'); setDirty(false); raceId = 0; await loadRaces(); return toast('Závod je smazaný.'); }
    if(to === 'open' && dirty){ await saveRace(); }
    await api('/api/admin/races/' + raceId + '/state', { state:to }); setDirty(false); await loadRaces(raceId); toast('Stav závodu: ' + STATE[to] + '.');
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
    const race = races.find(r => r.id === raceId) || {};
    w.document.write('<!DOCTYPE html><html lang="cs"><head><meta charset="UTF-8"><title>Kódy jezdců</title><style>@page{size:A4;margin:10mm}*{box-sizing:border-box}body{margin:0;font:11pt Arial,sans-serif;color:#000}' +
      'main{display:grid;grid-template-columns:1fr 1fr}section{border:1px dashed #888;padding:5mm;height:55mm;break-inside:avoid;overflow:hidden}header{display:flex;justify-content:space-between;gap:4mm}h1{font-size:12pt;margin:0}.no{font-size:22pt;font-weight:700;line-height:1}' +
      'p{margin:2mm 0 0;overflow-wrap:anywhere}.code{font:700 19pt monospace;letter-spacing:1px}small{font-size:9pt}</style></head><body><main>' +
      codes.map(x => '<section><header><div><h1>' + esc(race.title) + '</h1>' + esc(x.name) + '</div><div class="no">' + esc(x.startNo || '') + '</div></header><p>Přihlas se na <b>' + esc(HERE) + '</b><br>E-mail: ' + esc(x.email) + '</p><p class="code">' + esc(x.code) + '</p><p><small>Kód napiš místo hesla. Platí, dokud si nenastavíš vlastní heslo.</small></p></section>').join('') + '</main></body></html>');
    w.document.close(); w.focus(); w.print();
  }

  const readFile = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('Soubor se nepodařilo přečíst.')); r.readAsDataURL(f); });

  function evNew(){ const n = $('rc-event').value === 'new'; $('rc-ev-new').hidden = !n; ['rc-ev-title', 'rc-ev-from', 'rc-ev-place'].forEach(x => { $(x).required = n; }); }
  function bind(){
    $('rc-sel').addEventListener('change', () => { if(!leaveOk()){ $('rc-sel').value = raceId; return; } raceId = Number($('rc-sel').value); openRace().catch(e => toast(e.message)); });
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
    $('rc-event').addEventListener('change', evNew);
    $('rc-edit').addEventListener('input', ev => {
      if(ev.target.closest('#c-search')) return;   // hledání místa v mapě
      setDirty(true); $('rc-timed-warn').hidden = !$('rc-timed').checked;
      const f = ev.target.dataset.f, tr = ev.target.closest('tr'); if(!f || !tr) return;
      if(f === 'no') return;   // přesun až po dopsání čísla
      pts[tr.dataset.i][f] = f === 'name' ? ev.target.value : Number(ev.target.value); drawMap();
    });
    $('rc-edit').addEventListener('change', ev => {
      const tr = ev.target.closest('tr'); if(ev.target.dataset.f !== 'no' || !tr) return;
      const i = Number(tr.dataset.i), n = Math.round(Number(ev.target.value)), to = n >= 1 ? Math.min(n, pts.length) - 1 : i;
      pts.splice(to, 0, pts.splice(i, 1)[0]); insertAt = null; pointsChanged();
    });
    $('rc-edit').addEventListener('change', ev => { if(['name', 'radius'].includes(ev.target.dataset.f)) snap(); });
    $('rc-route').addEventListener('change', () => busy($('rc-route'), async () => {
      const id = Number($('rc-route').value), to = race; to.route_points = null;
      if(id) to.route_points = (await api('/api/routes/' + id)).route.points;
      if(to === race) drawMap(true);
    }));
    $('rc-new-open').addEventListener('click', ev => busy(ev.currentTarget, async () => {
      const ev2 = (await api('/api/events')).events;
      $('rc-event').innerHTML = ev2.map(e => '<option value="' + e.id + '">' + esc(e.title + ' · ' + day(e.date_from)) + '</option>').join('') + '<option value="new">+ Nová akce</option>'; evNew();
      $('rc-new').hidden = false; $('rc-title').focus();
    }));
    $('rc-new-cancel').addEventListener('click', () => { $('rc-new').hidden = true; });
    $('rc-new').addEventListener('submit', ev => { ev.preventDefault(); busy(ev.target.querySelector('[type=submit]'), async () => {
      let eventId = Number($('rc-event').value);
      if($('rc-event').value === 'new'){ eventId = (await api('/api/events', { title:$('rc-ev-title').value, dateFrom:$('rc-ev-from').value, dateTo:$('rc-ev-to').value || $('rc-ev-from').value, place:$('rc-ev-place').value })).id; $('rc-event').insertAdjacentHTML('afterbegin', '<option value="' + eventId + '">' + esc($('rc-ev-title').value) + '</option>'); $('rc-event').value = eventId; evNew(); }   // když další krok selže, akce se nezaloží podruhé
      const r = await api('/api/admin/races', { eventId, title:$('rc-title').value, type:$('rc-type').value });
      if(!leaveOk()) return; $('rc-new').reset(); $('rc-new').hidden = true; await loadRaces(r.id); toast('Závod je založený.');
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
      else if(b.dataset.out) busy(b, async () => { if(confirm('Odhlásit jezdce ze závodu? Účet mu zůstane.')){ await api('/api/admin/races/' + raceId + '/entries/' + b.dataset.out, null, 'DELETE'); await loadEntries(); } });
      else if(b.id === 'rc-commit') busy(b, async () => {
        const c = (await api('/api/admin/races/' + raceId + '/import', { file, commit:true })).counts;
        file = null; $('rc-preview').innerHTML = ''; await loadEntries(); toast('Uloženo. Nových účtů: ' + c.new + ', jen přihlášených: ' + c.join + '.');
      });
      else if(b.dataset.codes || b.dataset.one){
        if(b.dataset.codes === 'all' && !confirm('Dřív vytištěné kódy přestanou platit. Vytvořit všechny znovu?')) return;
        busy(b, async () => { codes = await api('/api/admin/races/' + raceId + '/codes', b.dataset.one ? { entryId:Number(b.dataset.one) } : { mode:b.dataset.codes }); showCodes(); await loadEntries(); $('rc-codes').scrollIntoView({ block:'nearest' }); });
      }
    });
  }
  window.CendurAdminZavod = async function(user){
    if(!user || user.role !== 'admin' || !$('a-race-sec')) return;
    $('a-race-sec').hidden = false; bind();
    const want = Number(new URLSearchParams(location.search).get('zavod')) || 0;   // odkaz Upravit závod
    try{ await loadRaces(want); if(want) $('a-race-sec').scrollIntoView(); }catch(e){ toast(e.message); }
  };
})();
