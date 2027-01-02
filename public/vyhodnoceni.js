// CendurOFF Závod – vyhodnocení na jednom místě (vyhodnoceni.html?zavod=ID, moderátor a admin).
// Všechny stopy přes sebe, pořadí, mezičasy, upozornění, opravy, přehrání závodu a stažení GPX. Data: GET /api/admin/races/:id/tracks
(function(){
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz', id = Number(new URLSearchParams(location.search).get('zavod')) || 0;
  const $ = x => document.getElementById(x), esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const km = v => (+v || 0).toFixed(1).replace('.', ','), clock = t => new Date(t).toLocaleTimeString('cs-CZ', { hour:'2-digit', minute:'2-digit' });
  const dur = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const COLORS = ['#D32F2F', '#1565C0', '#2E7D32', '#8E24AA', '#E65100', '#00838F', '#C2185B', '#5D4037', '#3949AB', '#827717'];
  const color = i => COLORS[i] || 'hsl(' + Math.round(i * 137.5 % 360) + ' 75% ' + (i % 2 ? 32 : 42) + '%)';   // barva zůstává jezdci, i když se změní pořadí
  const FLAG = { gap:f => 'Výpadek GPS ' + Math.max(1, Math.round(f.s / 60)) + ' min, ' + km(f.m / 1000) + ' km', jump:f => 'Skok v poloze ' + km(f.m / 1000) + ' km', speed:f => 'Nereálná rychlost ' + f.kmh + ' km/h' };
  const STATE = { draft:'V přípravě', open:'Závod běží', closed:'Ukončený, výsledky čekají na potvrzení', confirmed:'Výsledky potvrzené' };
  let race = null, riders = [], map = null, layers = null, pins = null, rest = null, shown = null, sel = 0, play = null, fitted = false; const hideTry = new Set();
  const lines = new Map(), dots = new Map(), colors = new Map();

  function toast(m, ms){ const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => { t.style.display = 'none'; }, ms || 4000); }
  async function req(url, body){
    const o = { credentials:'include', headers:{}, method:body ? 'POST' : 'GET' }; if(body){ o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){} if(t) o.headers.Authorization = 'Bearer ' + t;
    let r; try{ r = await fetch(API_URL + url, o); }catch(e){ throw new Error('Není spojení, zkus to za chvíli.'); }
    if(!r.ok){ const d = await r.json().catch(() => null), e = new Error((d && d.error) || 'Něco se pokazilo.'); e.status = r.status; throw e; }
    return r;
  }
  const api = async (u, b) => (await req(u, b)).json(), AR = '/api/admin/races/' + id;
  async function busy(b, fn){ if(b.disabled) return; b.disabled = true; try{ await fn(); }catch(e){ toast(e.message, 6000); } b.disabled = false; }
  async function save(url, name){ const a = document.createElement('a'); a.href = URL.createObjectURL(await (await req(url)).blob()); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  const file = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'zavod';
  function ask(title, msg, yes, reason){
    const d = $('v-ask'), r = $('v-ask-r'); $('v-ask-t').textContent = title; $('v-ask-m').textContent = msg; $('v-ask-m').hidden = !msg; $('v-ask-y').textContent = yes; $('v-ask-l').hidden = !reason; r.required = !!reason; r.value = ''; d.returnValue = 'no';
    d.showModal(); return new Promise(ok => { d.onclose = () => ok(d.returnValue === 'yes' ? (reason ? r.value.trim() : true) : null); });
  }

  // ---------- načtení ----------
  const orient = () => race.type === 'orientacni', name = r => (r.start_no ? r.start_no + ' · ' : '') + (r.nick || r.full_name || 'smazaný účet'), has = r => r.track && r.track.length;
  async function load(){
    const d = await api(AR + '/tracks'); race = d.race; riders = d.riders;
    riders.forEach(r => { if(!colors.has(r.entry)) colors.set(r.entry, color(colors.size)); r.c = colors.get(r.entry); });
    riders.sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9) || !!b.started - !!a.started || !!a.out - !!b.out || (b.hits || 0) - (a.hits || 0) || (b.percent || 0) - (a.percent || 0) || (a.start_no || 1e9) - (b.start_no || 1e9));
    if(!shown) shown = new Set(riders.filter(has).map(r => r.entry)); else riders.forEach(r => { if(has(r) && !lines.has(r.entry)) shown.add(r.entry); });   // nově odstartovaní se ukážou sami
    document.title = race.title + ' | Vyhodnocení'; $('v-title').textContent = race.title; $('v-sub').textContent = STATE[race.state] + ' · vyjelo ' + riders.filter(r => r.started).length + ' z ' + riders.length + ' · ' + clock(d.now);
    $('v-back').href = 'komunita.html#zavody/' + id; $('v-f-done').textContent = orient() ? 'Se všemi body' : 'Dokončení';
    const b = $('v-state'); b.hidden = !['open', 'closed'].includes(race.state); b.textContent = race.state === 'open' ? 'Ukončit závod' : 'Potvrdit výsledky';
    setRange(); drawList(); await initMap(); drawMap();
  }

  // ---------- seznam ----------
  function drawList(){
    const on = riders.filter(r => r.started), off = riders.filter(r => !r.started);
    $('v-list').innerHTML = (!on.length ? '<p class="v-note">Zatím nikdo nevyjel. Stopy se tu objeví samy, jakmile první jezdec odstartuje.</p>' : '<ul>' + on.map(r => {
      const bad = r.out ? 'mimo pořadí' : orient() && r.status !== 'na trase' && r.hits < r.total ? 'nemá všechny body (chybí ' + (r.total - r.hits) + ')' : '';
      return '<li class="v-it' + (r.entry === sel ? ' on' : '') + '" style="--c:' + r.c + '"><div class="v-head"><label class="v-show"><input type="checkbox" data-show="' + r.entry + '"' + (shown.has(r.entry) ? ' checked' : '') + (has(r) ? '' : ' disabled') + ' aria-label="Ukázat stopu: ' + esc(name(r)) + '"><i></i></label>' +
        '<button type="button" class="v-pick" data-pick="' + r.entry + '" aria-expanded="' + (r.entry === sel) + '"><span class="v-rank">' + (r.rank ? r.rank + '.' : '–') + '</span><span><b>' + esc(name(r)) + '</b><small' + (bad ? ' class="bad"' : '') + '>' + esc((bad || r.status) + (r.again ? ', jede znovu' : '')) + (r.tries.length > 1 ? ' · pokusů ' + r.tries.length : '') + '</small>' + (r.flags && r.flags.length ? '<small>⚠ ' + r.flags.length + '× ke kontrole</small>' : '') + '</span>' +
        '<span class="v-num"><b>' + km(r.km) + ' km</b><small>' + (orient() ? r.hits + '/' + r.total + ' bodů' : String(r.percent).replace('.', ',') + ' %') + '</small>' + (r.seconds != null ? '<small>' + dur(r.seconds * 1000) + (r.laps ? ', kol ' + r.laps : '') + '</small>' : '') + '</span></button></div>' + (r.entry === sel ? detail(r) : '') + '</li>';
    }).join('') + '</ul>') + (off.length ? '<p class="v-note">Nevyjeli (' + off.length + '): ' + off.map(r => esc(name(r))).join(', ') + '</p>' : '') + (riders.some(r => r.deleted) ? '<p class="v-note">Podrobné stopy se mažou měsíc po závodě, výsledky zůstávají.</p>' : on.length ? '<p class="v-note">Podrobné stopy se mažou měsíc po závodě. Do té doby si stáhni GPX.</p>' : '');
  }
  const metres = (a, b) => Math.hypot((a[1] - b[1]) * 111195, (a[2] - b[2]) * 111195 * Math.cos(a[1] * Math.PI / 180));
  function kmBetween(tr, t0, t1){ let m = 0, a = null; for(const p of tr){ if(p[0] < t0) { a = p; continue; } if(p[0] > t1) break; if(!a) a = p; const d = metres(a, p); if(d >= 20){ m += d; a = p; } } return m / 1000; }
  function detail(r){
    const can = ['open', 'closed'].includes(race.state), fix = (k, t, no, c) => '<button type="button" class="v-btn ' + (c || '') + '" data-fix="' + k + '"' + (no ? ' data-no="' + no + '"' : '') + '>' + t + '</button>', f = r.fixes || {};
    let html = '<div class="v-det">';
    if(r.full_name || r.bike) html += '<p class="v-note">' + esc([r.full_name, r.bike].filter(Boolean).join(', ')) + '</p>';
    if(orient()){
      let prev = r.started; const hit = new Map(r.hitTimes), got = new Set(r.points || []), order = race.points.filter(p => got.has(p.no)).sort((a, b) => (hit.get(a.no) || Infinity) - (hit.get(b.no) || Infinity)), miss = race.points.filter(p => !got.has(p.no));
      html += '<table><thead><tr><th>Bod</th><th class="n">V kolik</th><th class="n">Úsek</th><th class="n">Km</th>' + (can ? '<th></th>' : '') + '</tr></thead><tbody>' + order.map(p => {
        const t = hit.get(p.no), leg = t ? '<td class="n">' + clock(t) + '</td><td class="n">' + dur(t - prev) + '</td><td class="n">' + (has(r) ? km(kmBetween(r.track, prev, t)) : '') + '</td>' : '<td class="n" colspan="3">uznal admin</td>'; if(t) prev = t;
        return '<tr><td><b>' + p.no + '</b> ' + esc(p.name) + '</td>' + leg + (can ? '<td class="n">' + fix('remove', 'Odebrat', p.no, 'v-mini') + '</td>' : '') + '</tr>';
      }).join('') + miss.map(p => '<tr class="miss"><td><b>' + p.no + '</b> ' + esc(p.name) + '</td><td class="n" colspan="3">' + ((f.remove || []).includes(p.no) ? 'odebral admin' : 'chybí') + '</td>' + (can ? '<td class="n">' + fix('add', 'Uznat', p.no, 'v-mini') + '</td>' : '') + '</tr>').join('') + '</tbody></table>';
    } else html += '<p class="v-note">Start ' + clock(r.started) + (r.finished ? ', cíl ' + clock(r.finished) : '') + ', projeto ' + String(r.percent).replace('.', ',') + ' %.' + (r.accepted ? ' Uznáno jako dokončené.' : '') + '</p>';
    if(r.flags && r.flags.length) html += '<ul class="v-flags">' + r.flags.slice(0, 30).map(x => '<li><button type="button" data-at="' + x.t + '">⚠ ' + clock(x.t) + ' ' + esc(FLAG[x.type](x)) + '</button></li>').join('') + '</ul>';
    if(r.lapTimes && r.lapTimes.length) html += '<h3 class="v-h3">Kola</h3><p class="v-note">' + r.lapTimes.map((s, i, l) => (i + 1) + '. ' + (s === Math.min(...l) ? '<b>' + dur(s * 1000) + ' nejrychlejší</b>' : dur(s * 1000))).join('<br>') + '</p>';
    if(r.tries.length > 1) html += '<h3 class="v-h3">Pokusy</h3><ul class="v-tries">' + r.tries.map(x => '<li' + (x.ride === r.ride ? ' class="best"' : '') + '><label><input type="checkbox" data-try="' + x.ride + '"' + (x.ride === r.ride || !hideTry.has(x.ride) ? ' checked' : '') + (x.ride === r.ride || !(x.track && x.track.length) ? ' disabled' : '') + '><span><b>' + x.n + '. pokus</b> ' + clock(x.started) + (x.ride === r.ride ? ', počítá se' : x.riding ? ', právě jede' : '') + '<small>' + km(x.km) + ' km, ' + (orient() ? x.hits + '/' + r.total + ' bodů' : String(x.percent).replace('.', ',') + ' %') + (x.seconds != null ? ', ' + dur(x.seconds * 1000) : '') + '</small></span></label>' + (x.ride !== r.ride && x.track && x.track.length ? '<button type="button" class="v-btn v-mini" data-gpx="' + r.entry + '" data-ride="' + x.ride + '" data-n="' + x.n + '">GPX</button>' : '') + '</li>').join('') + '</ul>';
    return html + '<div class="v-row">' + (has(r) ? '<button type="button" class="v-btn" data-gpx="' + r.entry + '">Stáhnout GPX</button>' : '') + (can ? (orient() ? '' : fix(r.accepted ? 'unaccept' : 'accept', r.accepted ? 'Zrušit uznání' : 'Uznat jako dokončené')) + (race.state === 'open' && r.finished && !r.again ? fix('unfinish', 'Vrátit na trasu') : '') + fix(r.out ? 'in' : 'out', r.out ? 'Vrátit do pořadí' : 'Vyřadit', 0, r.out ? '' : 'v-red') : '') + '</div></div>';
  }

  // ---------- mapa ----------
  async function initMap(){
    if(map) return; await window.CendurPeople.loadLeaflet();
    if(!window.CendurMaps) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'public/basemaps.js?v=' + window.CENDUROFF_WEB_VERSION; s.onload = ok; s.onerror = () => no(new Error('Mapu se nepodařilo načíst.')); document.body.appendChild(s); });   // až po Leafletu
    map = L.map('v-map', { renderer:L.canvas({ tolerance:8 }), preferCanvas:true, zoomControl:false, zoomSnap:.5 }).setView([49.9, 18.1], 11); L.control.zoom({ position:'bottomright' }).addTo(map);
    const base = window.CendurMaps.attach(map, { toast }); $('v-base').addEventListener('click', () => base.toggle());
    pins = L.layerGroup().addTo(map); rest = L.layerGroup().addTo(map); layers = L.layerGroup().addTo(map);
  }
  function drawMap(){
    pins.clearLayers(); layers.clearLayers(); lines.clear(); dots.clear(); const box = [];
    if(race.route.length){ L.polyline(race.route, { color:window.CendurMaps.shade('#FF6600'), weight:10, opacity:.55, interactive:false }).addTo(pins); L.polyline(race.route, { color:'#FF6600', weight:6, opacity:.55, interactive:false }).addTo(pins); race.route.forEach(p => box.push(p)); }
    race.points.forEach(p => { box.push([p.lat, p.lon]); L.circle([p.lat, p.lon], { radius:p.radius, color:'#0E3B2A', weight:2, fillOpacity:.1, interactive:false }).addTo(pins); L.marker([p.lat, p.lon], { title:p.name, icon:L.divIcon({ className:'', iconSize:[28, 28], iconAnchor:[14, 14], html:'<div class="v-pin">' + p.no + '</div>' }) }).addTo(pins); });
    riders.filter(has).forEach(r => {
      const ll = r.track.map(p => [p[1], p[2]]); ll.forEach(p => box.push(p));
      const line = L.polyline(ll, { color:r.c, weight:4, opacity:.85 }).on('click', () => pick(r.entry, true));
      window.CendurMaps.casing(map, line, 399);
      const dot = L.marker(ll[0], { interactive:false, zIndexOffset:600, icon:L.divIcon({ className:'', iconSize:[0, 0], html:'<div class="v-rider" style="--c:' + r.c + '">' + esc(r.start_no || r.nick || '') + '</div>' }) });
      lines.set(r.entry, line); dots.set(r.entry, dot);
    });
    paint(); if(!fitted && box.length){ fitted = true; map.invalidateSize(); map.fitBounds(box, { padding:[30, 30], maxZoom:16 }); }
  }
  // podle výběru a času přehrání nastaví, co je vidět
  function paint(){
    const on = riders.filter(has), key = !shown.size ? 'none' : on.every(r => shown.has(r.entry)) ? 'all' : on.every(r => shown.has(r.entry) === !!r.done) ? 'done' : '';   // který výběr právě platí
    document.querySelectorAll('.v-seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === key));
    const t = now(), full = t == null;
    riders.forEach(r => {
      const l = lines.get(r.entry), d = dots.get(r.entry); if(!l) return;
      if(!shown.has(r.entry)){ l.remove(); d.remove(); return; }
      const dim = sel && sel !== r.entry; l.setStyle({ opacity:dim ? .25 : .9, weight:sel === r.entry ? 6 : 4 });
      if(full){ if(l.cut){ l.setLatLngs(r.track.map(p => [p[1], p[2]])); l.cut = false; } d.remove(); }
      else {
        const at = $('v-sync').checked ? r.started + t : t, tr = r.track; let a = 0, b = tr.length; while(a < b){ const m = (a + b) >> 1; if(tr[m][0] <= at) a = m + 1; else b = m; }
        const p = tr[Math.max(0, a - 1)], q = tr[a], k = q && a && q[0] - p[0] < 120000 ? (at - p[0]) / (q[0] - p[0]) : 0, pos = [p[1] + (q ? (q[1] - p[1]) * k : 0), p[2] + (q ? (q[2] - p[2]) * k : 0)];
        l.setLatLngs(a ? tr.slice(0, a).map(x => [x[1], x[2]]).concat([pos]) : [pos]); l.cut = true; d.setLatLng(pos); if(!map.hasLayer(d)) d.addTo(layers); d.setOpacity(dim ? .4 : 1);
      }
      if(!map.hasLayer(l)) l.addTo(layers);
    });
    if(sel && lines.has(sel)) lines.get(sel).bringToFront();
    rest.clearLayers(); const r = full && riders.find(x => x.entry === sel);   // další pokusy vybraného jezdce čárkovaně
    if(r && shown.has(sel)) r.tries.filter(x => x.track && x.track.length && !hideTry.has(x.ride)).forEach(x => window.CendurMaps.casing(map, L.polyline(x.track.map(p => [p[1], p[2]]), { color:r.c, weight:3, dashArray:'9 8', interactive:false }).addTo(rest), 399));
  }
  function pick(entry, scroll){ sel = sel === entry && !scroll ? 0 : entry; if(sel) shown.add(sel); drawList(); paint(); if(scroll){ const x = document.querySelector('.v-it.on'); if(x) x.scrollIntoView({ block:'nearest' }); } }

  // ---------- přehrání ----------
  let t0 = 0, t1 = 1, replay = false;
  const now = () => replay ? t0 + (t1 - t0) * $('v-t').value / 1000 : null;
  function setRange(){
    const on = riders.filter(has); $('v-play').hidden = !on.length; if(!on.length) return;
    const last = r => r.track[r.track.length - 1][0], sync = $('v-sync').checked;
    t0 = sync ? 0 : Math.min(...on.map(r => r.started)); t1 = Math.max(t0 + 1000, ...on.map(r => sync ? last(r) - r.started : last(r))); showClock();
  }
  function showClock(){ const t = now(); $('v-clock').textContent = t == null ? 'celé' : $('v-sync').checked ? dur(t) : clock(t); }
  function stop(){ cancelAnimationFrame(play); play = null; $('v-go').textContent = '▶ Přehrát'; }
  function go(){
    const s = $('v-t'); replay = true; if(+s.value >= 1000) s.value = 0; $('v-go').textContent = '❚❚ Pauza';
    let at = now(), prev = performance.now(), drawn = 0;
    const step = ts => {
      at += (ts - prev) * $('v-speed').value; prev = ts; const v = (at - t0) / (t1 - t0) * 1000;
      if(v >= 1000){ s.value = 1000; replay = false; stop(); paint(); showClock(); return; }
      s.step = 'any'; s.value = v; if(ts - drawn > 80){ drawn = ts; paint(); showClock(); } play = requestAnimationFrame(step);
    };
    play = requestAnimationFrame(ts => { prev = ts; step(ts); });
  }
  $('v-go').addEventListener('click', () => play ? stop() : go());
  $('v-t').addEventListener('input', () => { if(play) stop(); replay = +$('v-t').value < 1000; paint(); showClock(); });
  $('v-sync').addEventListener('change', () => { setRange(); paint(); });

  // ---------- ovládání ----------
  $('v-list').addEventListener('change', ev => { const t = Number(ev.target.dataset.try); if(t){ if(ev.target.checked) hideTry.delete(t); else hideTry.add(t); return paint(); } const e = Number(ev.target.dataset.show); if(!e) return; if(ev.target.checked) shown.add(e); else shown.delete(e); paint(); });
  $('v-list').addEventListener('click', ev => {
    const b = ev.target.closest('button'), r = riders.find(x => x.entry === sel); if(!b) return;
    if(b.dataset.pick) pick(Number(b.dataset.pick));
    else if(b.dataset.gpx) busy(b, () => save(AR + '/gpx?entry=' + r.entry + (b.dataset.ride ? '&ride=' + b.dataset.ride : ''), file(name(r)) + (b.dataset.n ? '-pokus-' + b.dataset.n : '') + '.gpx'));
    else if(b.dataset.at){ const p = r.track.reduce((a, x) => Math.abs(x[0] - b.dataset.at) < Math.abs(a[0] - b.dataset.at) ? x : a); map.setView([p[1], p[2]], 16); }
    else if(b.dataset.fix) busy(b, async () => {
      const no = Number(b.dataset.no) || undefined, reason = await ask(b.textContent + (no ? ' bod ' + no : '') + ': ' + name(r), '', b.textContent, true); if(!reason) return;
      await api(AR + '/entries/' + r.entry + '/fix', { kind:b.dataset.fix, pointNo:no, reason }); await load(); toast('Oprava je uložená.');
    });
  });
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-v]'); if(!b || !race) return; const v = b.dataset.v;
    if(v === 'zip') busy(b, () => save(AR + '/gpx', 'gpx-' + file(race.title) + '.zip'));
    else if(v === 'xlsx') busy(b, () => save(AR + '/export', 'vysledky-' + file(race.title) + '.xlsx'));
    else { shown = new Set(v === 'none' ? [] : riders.filter(r => has(r) && (v === 'all' || r.done)).map(r => r.entry)); if(sel && !shown.has(sel)) sel = 0; drawList(); paint(); }
  });
  $('v-state').addEventListener('click', ev => busy(ev.currentTarget, async () => {
    const to = race.state === 'open' ? 'closed' : 'confirmed', riding = riders.filter(r => r.status === 'na trase' || r.again).length;
    if(!await ask(to === 'closed' ? 'Ukončit závod?' : 'Potvrdit výsledky?', to === 'closed' ? (riding ? 'Na trase je ještě ' + riding + ' jezdců, záznam jim skončí. ' : '') + 'Výsledky pak ještě můžeš opravit.' : 'Výsledky budou konečné a uvidí je všichni. Další data z telefonů už se nepřijmou.', to === 'closed' ? 'Ukončit závod' : 'Potvrdit výsledky')) return;
    await api(AR + '/state', { state:to }); await load(); toast(to === 'closed' ? 'Závod je ukončený.' : 'Výsledky jsou potvrzené.');
  }));
  const start = () => load().catch(e => { const login = e.status === 401 || e.status === 403; $('v-list').innerHTML = '<p class="v-note">' + esc(login ? 'Vyhodnocení vidí jen moderátor a admin. Přihlas se svým účtem.' : e.message) + '</p>' + (login ? '<a class="v-back" href="index.html?next=' + encodeURIComponent('vyhodnoceni.html?zavod=' + id) + '">Přihlásit se</a>' : ''); });
  start(); setInterval(() => { if(race && race.state === 'open' && document.visibilityState === 'visible' && !play && !replay && !$('v-ask').open) load().catch(() => {}); }, 60000);
})();
