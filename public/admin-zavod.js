// CendurOFF Admin – Závody: založení závodu, nahrání závodníků z tabulky a jednorázové kódy k tisku (races-api.js)
(function(){
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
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

  async function loadRaces(pick){
    races = await api('/api/admin/races');
    raceId = pick || (races.some(r => r.id === raceId) ? raceId : (races[0] || {}).id || 0);
    $('rc-sel').innerHTML = races.length ? races.map(r => '<option value="' + r.id + '"' + (r.id === raceId ? ' selected' : '') + '>' + esc(r.title + ' · ' + TYPE[r.type] + ' · ' + r.event_title + ' ' + day(r.date_from)) + '</option>').join('') : '<option value="">Zatím žádný závod</option>';
    await openRace();
  }
  async function openRace(){
    file = null; codes = []; $('rc-preview').innerHTML = ''; $('rc-codes').innerHTML = ''; $('rc-entries').innerHTML = '';
    $('rc-detail').hidden = !raceId;
    race = null; setDirty(false);
    if(!raceId) return;
    const id = raceId, r = await api('/api/admin/races/' + id);
    if(id !== raceId) return;
    race = r; pts = r.points.map(p => Object.assign({}, p));
    await showEditor(); await loadEntries();
  }

  // ---------- nastavení závodu, mapa a stav ----------
  const setDirty = v => { dirty = v; $('rc-dirty').textContent = v ? 'Máš neuložené změny.' : ''; };
  const when = d => new Date(d).toLocaleString('cs-CZ', { day:'numeric', month:'numeric', hour:'2-digit', minute:'2-digit' });
  const leaveOk = () => !dirty || confirm('Neuložené změny závodu se ztratí. Pokračovat?');
  async function showEditor(){
    const draft = race.state === 'draft', trasa = race.type === 'trasa', btn = (s, t, c) => '<button class="a-btn ' + (c || '') + '" type="button" data-state="' + s + '">' + t + '</button>';
    $('rc-badge').textContent = STATE[race.state]; $('rc-badge').dataset.s = race.state;
    $('rc-state-info').textContent = draft ? 'Zadání zatím vidí jen admin.' : race.state === 'open' ? 'Od ' + when(race.opened_at) + ' zadání vidí přihlášení jezdci.' : race.closed_at ? 'Ukončený ' + when(race.closed_at) + '.' : '';
    $('rc-state-btns').innerHTML = draft ? btn('open', 'Otevřít závod', 'green') + btn('delete', 'Smazat závod', 'red') : race.state === 'open' ? btn('closed', 'Ukončit závod', 'red') + btn('draft', 'Vrátit do přípravy') : race.state === 'closed' ? btn('open', 'Znovu otevřít') : '';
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
    $('rc-save-row').hidden = !draft;
    $('rc-map-hint').textContent = trasa ? '' : draft ? 'Klepnutím do mapy přidáš bod, tažením ho posuneš. Kroužek ukazuje, na jakou vzdálenost se bod uzná.' : 'Body jdou měnit jen v přípravě závodu.';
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
    base = window.CendurMaps.attach(map, { toast }); layer = L.layerGroup().addTo(map);
    map.on('click', e => {
      if(!race || race.state !== 'draft' || race.type !== 'orientacni') return;
      const no = pts.reduce((m, p) => Math.max(m, p.no || 0), 0) + 1;
      pts.push({ no, name:'Bod ' + no, lat:e.latlng.lat, lon:e.latlng.lng, radius:35 }); setDirty(true); renderPoints(); drawMap();
    });
  }
  function drawMap(fit){
    if(!map) return;
    map.invalidateSize(); layer.clearLayers(); let box = [];
    if(race.type === 'trasa'){
      box = (race.route_points || []).map(p => [p[0], p[1]]);
      if(box.length > 1) L.polyline(box, { color:'#C79A3E', weight:5 }).addTo(layer);
    } else pts.forEach(p => {
      const ring = L.circle([p.lat, p.lon], { radius:p.radius || 35, color:'#2F5D3A', weight:2, fillOpacity:.15, interactive:false }).addTo(layer);
      const m = L.marker([p.lat, p.lon], { draggable:race.state === 'draft', title:p.name, icon:L.divIcon({ className:'', iconSize:[30, 30], iconAnchor:[15, 15], html:'<div class="rc-pin">' + esc(p.no || '?') + '</div>' }) }).addTo(layer);
      m.on('drag', () => ring.setLatLng(m.getLatLng()));
      m.on('dragend', () => { const l = m.getLatLng(); p.lat = l.lat; p.lon = l.lng; setDirty(true); });
      box.push([p.lat, p.lon]);
    });
    if(fit && box.length) map.fitBounds(box, { padding:[30, 30], maxZoom:15 });
  }
  function renderPoints(){
    if(race.type === 'trasa') return;
    const ro = race.state === 'draft' ? '' : ' disabled';
    $('rc-points').innerHTML = !pts.length ? '<p class="a-note">Zatím žádný bod.</p>' : '<div class="rc-tab"><table class="a-t"><thead><tr><th>Číslo</th><th>Název</th><th>Uznat do (m)</th><th></th></tr></thead><tbody>' + pts.map((p, i) =>
      '<tr data-i="' + i + '"><td><input data-f="no" aria-label="Číslo bodu" type="number" min="1" max="9999" value="' + esc(p.no) + '"' + ro + '></td><td><input data-f="name" aria-label="Název bodu" maxlength="80" value="' + esc(p.name) + '"' + ro + '></td><td><input data-f="radius" aria-label="Uznat do metrů" type="number" min="10" max="500" value="' + esc(p.radius) + '"' + ro + '></td><td><button class="a-btn" type="button" data-pt="show">Ukázat</button>' +
      (ro ? '' : '<button class="a-btn red" type="button" data-pt="del">Smazat</button>') + '</td></tr>').join('') + '</tbody></table></div>';
  }
  async function saveRace(){
    const id = raceId;
    await api('/api/admin/races/' + id, { title:$('rc-e-title').value, timed:$('rc-timed').checked, minPercent:Number($('rc-min').value), routeId:Number($('rc-route').value) || null, points:pts }, 'PUT');
    setDirty(false);
  }
  async function changeState(to){
    const name = '„' + race.title + '“';
    if(!confirm(to === 'delete' ? 'Smazat závod ' + name + ' i s přihlášenými jezdci? Účty jezdcům zůstanou.' : to === 'closed' ? 'Ukončit závod ' + name + '? Nevyužité kódy přestanou platit.' :
      to === 'draft' ? 'Vrátit závod ' + name + ' do přípravy? Jezdci přestanou zadání vidět, ale kdo ho už otevřel, ten ho zná.' : race.state === 'closed' ? 'Znovu otevřít závod ' + name + '? Nevyužité kódy je potřeba vytvořit znovu.' : 'Otevřít závod ' + name + '? Přihlášení jezdci hned uvidí zadání.')) return;
    if(to === 'delete'){ await api('/api/admin/races/' + raceId, null, 'DELETE'); setDirty(false); raceId = 0; await loadRaces(); return toast('Závod je smazaný.'); }
    if(to === 'open' && dirty){ if(!$('rc-edit').reportValidity()) return; await saveRace(); }
    await api('/api/admin/races/' + raceId + '/state', { state:to }); setDirty(false); await loadRaces(raceId); toast('Stav závodu: ' + STATE[to] + '.');
  }
  async function loadEntries(){
    const id = raceId, list = await api('/api/admin/races/' + id + '/entries');
    if(id !== raceId) return;   // mezitím přepnutý závod
    const pending = list.filter(x => x.pending);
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
      codes.map(x => '<section><header><div><h1>' + esc(race.title) + '</h1>' + esc(x.name) + '</div><div class="no">' + esc(x.startNo || '') + '</div></header><p>Přihlas se na <b>cenduroff.cz</b><br>E-mail: ' + esc(x.email) + '</p><p class="code">' + esc(x.code) + '</p><p><small>Kód napiš místo hesla. Platí, dokud si nenastavíš vlastní heslo.</small></p></section>').join('') + '</main></body></html>');
    w.document.close(); w.focus(); w.print();
  }

  const readFile = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('Soubor se nepodařilo přečíst.')); r.readAsDataURL(f); });

  function bind(){
    $('rc-sel').addEventListener('change', () => { if(!leaveOk()){ $('rc-sel').value = raceId; return; } raceId = Number($('rc-sel').value); openRace().catch(e => toast(e.message)); });
    window.addEventListener('beforeunload', e => { if(dirty) e.preventDefault(); });
    $('rc-base').addEventListener('click', () => { if(base) base.toggle(); });
    $('rc-edit').addEventListener('submit', ev => { ev.preventDefault(); busy(ev.target.querySelector('[type=submit]'), async () => { await saveRace(); await loadRaces(raceId); toast('Závod je uložený.'); }); });
    $('rc-edit').addEventListener('input', ev => {
      setDirty(true); $('rc-timed-warn').hidden = !$('rc-timed').checked;
      const f = ev.target.dataset.f, tr = ev.target.closest('tr'); if(!f || !tr) return;
      pts[tr.dataset.i][f] = f === 'name' ? ev.target.value : Number(ev.target.value); drawMap();
    });
    $('rc-route').addEventListener('change', () => busy($('rc-route'), async () => {
      const id = Number($('rc-route').value), to = race; to.route_points = null;
      if(id) to.route_points = (await api('/api/routes/' + id)).route.points;
      if(to === race) drawMap(true);
    }));
    $('rc-new-open').addEventListener('click', ev => busy(ev.currentTarget, async () => {
      const ev2 = (await api('/api/events')).events;
      if(!ev2.length) throw new Error('Nejdřív přidej akci v Komunitě, závod patří k ní.');
      $('rc-event').innerHTML = ev2.map(e => '<option value="' + e.id + '">' + esc(e.title + ' · ' + day(e.date_from)) + '</option>').join('');
      $('rc-new').hidden = false; $('rc-title').focus();
    }));
    $('rc-new-cancel').addEventListener('click', () => { $('rc-new').hidden = true; });
    $('rc-new').addEventListener('submit', ev => { ev.preventDefault(); busy(ev.target.querySelector('[type=submit]'), async () => {
      const r = await api('/api/admin/races', { eventId:Number($('rc-event').value), title:$('rc-title').value, type:$('rc-type').value });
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
      else if(b.dataset.state) busy(b, () => changeState(b.dataset.state));
      else if(b.dataset.pt){
        const i = Number(b.closest('tr').dataset.i);
        if(b.dataset.pt === 'show'){ map.setView([pts[i].lat, pts[i].lon], 16); $('rc-map').scrollIntoView({ block:'center' }); }
        else { pts.splice(i, 1); setDirty(true); renderPoints(); drawMap(); }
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
    try{ await loadRaces(); }catch(e){ toast(e.message); }
  };
})();
