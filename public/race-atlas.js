// ---------------------------------------------------------------
// CendurOFF Závod – jízda přímo v Atlasu (index.html?zavod=ID)
//   Mapa, podklady, vrstvy, hledání i navigace jsou z Atlasu (app.js). Tady je jen to, co přidává závod:
//   body nebo trasa závodu místo ostatních tras, okno před startem, lišta s body, km a časem, Hotovo.
//   app.js volá: open, routes, attach, onFix, onGpsError, onNav, active
// ---------------------------------------------------------------
(function(){
  const id = Number(new URLSearchParams(location.search).get('zavod')) || 0; if(!id) return;
  const { api, esc, km, dur, lapTime, diff } = window.CendurRaceRide, PAGE = 'zavod.html?id=' + id, LIVE_MS = 60000;
  document.body.classList.add('race-on');
  document.querySelector('main.mapwrap').insertAdjacentHTML('beforeend', '<div id="race-panel"></div><div id="race-card" hidden></div><div id="race-plan" hidden></div><button type="button" id="race-me" hidden>Zpět na mě</button><div class="z-hit" id="z-hit" role="alert" hidden></div><section id="race-start" hidden></section>');
  const $ = x => document.getElementById(x), panel = $('race-panel'), card = $('race-start');
  let startErr = '', track = null, A = null, layer = null, planLayer = null, planOn = false, plans = [[], []], cur = 0, cardNo = 0, others = null, line = null, edge = null, listOpen = false, showOthers = false, liveNote = '', cardSmall = false, lastFixAt = 0, hiddenAt = 0, leaving = false, waitFix = null, drawn = '', endNote = '';
  const toast = (m, ms) => A && A.toast(m, ms || 4000);
  const R = window.CendurRaceRide.create({ raceId:id, toast, onChange:() => { if(A) draw(); }, onHits, onEnd:why => { endNote = why; A.nav(false); toast(why, 9000); draw(); }, onReset:() => { leaving = true; location.replace(PAGE); } }), S = R.S;
  const task = () => S.race && (S.race.points || S.race.route_points);
  const leave = () => { leaving = true; location.href = PAGE; };

  async function open(){
    let r; try{ r = await R.open(); }catch(e){ leaving = true; location.replace(PAGE); return null; }
    if(r === 'login'){ location.replace('index.html?next=' + encodeURIComponent(PAGE)); return null; }
    if(S.user && S.user.mustChangePassword){ location.replace('nastaveni.html?zmena=1'); return null; }
    if(!task()){ location.replace(PAGE); return null; }   // ještě neotevřený nebo bez přihlášení
    return S.user || { id:S.ride.userId, username:'', displayName:'Jezdec', role:'user' };   // bez signálu se jede dál z telefonu
  }
  const again = () => !!(S.me && S.me.repeat && S.race.state === 'open' && !(S.ride && ((S.ride.finishedAt && !S.ride.finishSent) || S.ride.ended)));   // jde jet další pokus
  const routes = () => S.race.route_points ? [{ id, name:S.race.title, points:S.race.route_points, distance_km:S.race.route_km || 0, owner_display:'závod', route_type:'offroad' }] : [];

  // ---------- mapa ----------
  function attach(hooks){
    A = hooks; document.title = S.race.title + ' | CendurOFF Závod';
    planLayer = L.layerGroup().addTo(A.map); layer = L.layerGroup().addTo(A.map); others = L.layerGroup().addTo(A.map);
    try{ const p = JSON.parse(localStorage.getItem(PLAN_KEY)); if(p && p.plans){ plans = p.plans; cur = p.cur ? 1 : 0; } }catch(e){}
    cardSmall = again() && !new URLSearchParams(location.search).get('znovu');   // po dojetí je hlavní mapa s výsledkem, ne okno startu
    draw(true); drawPlan();
    A.map.on('click', e => { if(planOn) planAdd(e.originalEvent ? A.latLngAt(e.originalEvent.clientX, e.originalEvent.clientY) : e.latlng); else closePoint(); });
    const box = S.race.points ? S.race.points.map(p => [p.lat, p.lon]) : S.race.route_points.map(p => [p[0], p[1]]);
    if(box.length) setTimeout(() => track || A.map.fitBounds(box, { paddingTopLeft:[40, 110], paddingBottomRight:[40, card.hidden ? 60 : Math.min(card.offsetHeight + 30, innerHeight * .55)], maxZoom:15 }), 120);
    if(R.active()) A.nav(true);
    if(!S.pts.length && S.serverRide && S.serverRide.finished) ownTrack();
    A.map.on('zoomend', pinSize); pinSize();
    document.addEventListener('pointerdown', () => { try{ window.CendurSound.unlock(); }catch(e){} }, { once:true });
  }
  const pinSize = () => document.body.classList.toggle('race-far', A.map.getZoom() < 12.5);   // z dálky menší kolečka, ať se nepřekrývají
  // po dojetí vlastní stopa ze serveru, i když se jelo s jiným telefonem
  async function ownTrack(){
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    try{
      const r = await fetch((window.CENDUROFF_API_URL || 'https://api.cenduroff.cz') + '/api/races/' + id + '/my-gpx', { credentials:'include', headers:t ? { Authorization:'Bearer ' + t } : {} }); if(!r.ok) return;
      track = [...(await r.text()).matchAll(/<trkpt lat="([\d.-]+)" lon="([\d.-]+)"/g)].map(m => [+m[1], +m[2]]); drawTask(); if(track.length) A.map.fitBounds(L.latLngBounds(track).extend((S.race.points || []).map(x => [x.lat, x.lon])), { paddingTopLeft:[30, 125], paddingBottomRight:[30, 100], maxZoom:15 });
    }catch(e){ /* bez signálu zůstanou jen body */ }
  }
  function drawTask(fresh){
    layer.clearLayers(); line = edge = null;
    (S.race.points || []).forEach(p => {
      const ok = S.hits.has(p.no);
      L.circle([p.lat, p.lon], { radius:p.radius, color:ok ? '#14804A' : '#FF6600', weight:2, fillOpacity:.18, interactive:false }).addTo(layer);
      L.marker([p.lat, p.lon], { zIndexOffset:400, alt:p.no + '. ' + p.name, icon:L.divIcon({ className:'', iconSize:[36, 36], iconAnchor:[18, 18], html:'<div class="z-pin' + (ok ? ' ok' : '') + (p.no === fresh ? ' new' : '') + '">' + p.no + '</div>' }) })
        .on('click', () => planOn ? planAdd({ lat:p.lat, lng:p.lon }) : openPoint(p.no)).addTo(layer);
    });
    const own = S.pts.length ? S.pts.map(p => [p[1], p[2]]) : !R.active() && !(S.ride && S.ride.cancel) && track; if(!own || !own.length) return;
    edge = L.polyline(own, { color:window.CendurMaps.shade('#9C27B0'), weight:7, opacity:.9, interactive:false }).addTo(layer); line = L.polyline(own, { color:'#9C27B0', weight:4, interactive:false }).addTo(layer);
  }
  async function drawOthers(){
    if(!showOthers || S.race.state !== 'open') return;
    try{
      const d = await api('/api/races/' + id + '/live'); if(!showOthers) return;
      others.clearLayers();
      d.riders.forEach(r => L.marker([r.lat, r.lon], { interactive:false, icon:L.divIcon({ className:'', iconSize:[0, 0], html:'<div class="z-rider">' + esc((r.startNo || '') + ' ' + (r.nick || '')) + ' · ' + Math.round(r.ageSeconds / 60) + ' min</div>' }) }).addTo(others));
      liveNote = d.riders.length ? 'Jezdců na trase: ' + d.riders.length + '. ' + (d.delayMinutes ? 'Polohy jsou nejméně ' + d.delayMinutes + ' minut staré.' : 'Jako admin vidíš přesné polohy.') : 'Zatím tu nikdo není. Jezdci se ukážou asi 5 minut po startu.';
    }catch(e){ liveNote = e.message; }
    drawPanel(true);
  }

  // ---------- bod: jak je daleko a navigace k němu ----------
  const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * Math.cos(a[0] * Math.PI / 180));
  const far = m => m < 950 ? Math.round(m / 10) * 10 + ' m' : km(m / 1000) + ' km';
  const away = p => { const me = A && A.me(); return me ? metres(me, [p.lat, p.lon]) : null; };
  function openPoint(no){
    const p = S.race.points.find(x => x.no === no), c = $('race-card'); if(!p) return; cardNo = no; const d = away(p), ok = S.hits.has(no);
    c.innerHTML = '<button type="button" class="rc-x" data-pt="x" aria-label="Zavřít">×</button><b>' + p.no + '. ' + esc(p.name) + '</b><span>' + (ok ? '✓ Splněno' : d == null ? 'Zatím nesplněno' : 'Vzdušnou čarou <span id="rc-far">' + far(d) + '</span>') + '</span>' + (ok || card.classList.contains('full') ? '' : '<button type="button" class="rc-go" data-pt="go">Navigovat k bodu</button>');
    c.hidden = false; clearTimeout(openPoint.h); openPoint.h = setTimeout(closePoint, 15000);
  }
  function closePoint(){ cardNo = 0; $('race-card').hidden = true; }
  $('race-card').addEventListener('click', ev => {
    const b = ev.target.closest('[data-pt]'); if(!b) return; const p = S.race.points.find(x => x.no === cardNo); closePoint();
    if(b.dataset.pt === 'go' && p) A.goTo([p.lat, p.lon], 'Navigovat k bodu ' + p.no, p.name);
  });
  $('race-me').addEventListener('click', () => { A.back(); $('race-me').hidden = true; });

  // vejdou se nesplněné body a jezdec, pokud je poblízku (z domova by mapa byla moc oddálená)
  let viewAt = 0;
  function viewAll(){
    viewAt = Date.now();
    let l = (S.race.points || []).filter(p => !S.hits.has(p.no)).map(p => [p.lat, p.lon]); if(!l.length) l = (S.race.points || []).map(p => [p.lat, p.lon]).concat(S.race.route_points || []);
    const me = A.me(); if(me && Math.min(...l.map(p => metres(me, p))) < 15000) l.push(me.slice()); A.view(l, planOn && innerHeight > innerWidth ? 200 : 90, planOn && innerHeight <= innerWidth ? 330 : 50);
  }
  // ---------- plán cesty: jezdec si naťuká cestu a hned vidí kilometry; dvě varianty k porovnání ----------
  const PLAN_KEY = 'cenduroff.plan.' + id, planKm = pl => pl.reduce((m, p, i) => i ? m + metres(pl[i - 1], p) : 0, 0) / 1000;
  const planPoints = pl => (S.race.points || []).filter(p => pl.some(x => metres(x, [p.lat, p.lon]) <= p.radius)).map(p => p.no);
  function planSave(){ try{ localStorage.setItem(PLAN_KEY, JSON.stringify({ plans, cur })); }catch(e){} drawPlan(); }
  function planAdd(ll){
    let q = [ll.lat, ll.lng]; const z = A.map.latLngToContainerPoint(q);   // těsně vedle bodu = myslel bod
    (S.race.points || []).forEach(p => { if(z.distanceTo(A.map.latLngToContainerPoint([p.lat, p.lon])) < 28) q = [p.lat, p.lon]; });
    const last = plans[cur][plans[cur].length - 1]; if(last && metres(last, q) < 1) return;
    plans[cur].push(q.map(v => Math.round(v * 1e6) / 1e6)); planSave();
  }
  function planMode(on){
    planOn = on; document.body.classList.toggle('race-plan', on); closePoint(); listOpen = false; A.still(on); A.map.doubleClickZoom[on ? 'disable' : 'enable']();   // dva rychlé body po sobě nejsou přiblížení
    if(on && !plans[cur].length && R.active() && A.me()) plans[cur].push(A.me().slice());   // za jízdy se měří od jezdce
    drawPlan(); drawPanel(true); if(on) viewAll();
  }
  function drawPlan(){
    planLayer.clearLayers();
    plans.forEach((pl, i) => {
      if(!pl.length || (!planOn && i !== cur)) return; const on = i === cur;
      const c = on ? '#2F7DE1' : '#8FB0D8'; L.polyline(pl, { color:window.CendurMaps.shade(c, .5), weight:on ? 8 : 5, opacity:on ? .95 : .6, interactive:false }).addTo(planLayer); L.polyline(pl, { color:c, weight:on ? 4 : 3, dashArray:'10 7', interactive:false }).addTo(planLayer);
      if(planOn && on) pl.forEach(p => L.circleMarker(p, { radius:5, color:'#173E70', weight:2, fillColor:'#8FB0D8', fillOpacity:1, interactive:false }).addTo(planLayer));
    });
    const box = $('race-plan'); box.hidden = !planOn; if(!planOn) return;
    const pl = plans[cur], got = planPoints(pl), all = S.race.points || [], miss = all.filter(p => !got.includes(p.no) && !S.hits.has(p.no)).map(p => p.no);
    box.innerHTML = '<div class="pl-tabs" role="group" aria-label="Varianta cesty">' + plans.map((x, i) => '<button type="button" data-pl="' + i + '" aria-pressed="' + (i === cur) + '">Cesta ' + 'AB'[i] + '<b>' + (x.length > 1 ? km(planKm(x)) + ' km' : '–') + '</b></button>').join('') + '</div>' +
      '<p>' + (pl.length < 2 ? 'Ťukej do mapy podél cesty, kterou chceš jet. Hned uvidíš kilometry.' : !all.length ? 'Ťukni dál po cestě.' : miss.length ? 'V plánu chybí bod' + (miss.length > 1 ? 'y' : '') + ' ' + miss.join(', ') + '.' : 'Plán má všechny body.') + '</p>' +
      '<div class="pl-btns"><button type="button" data-pl="undo"' + (pl.length ? '' : ' disabled') + '>O krok zpět</button><button type="button" data-pl="clear"' + (pl.length ? '' : ' disabled') + '>Smazat</button><button type="button" class="rp-fin" data-pl="done">Zavřít plán</button></div>';
  }
  $('race-plan').addEventListener('click', ev => {
    const b = ev.target.closest('[data-pl]'); if(!b) return; const v = b.dataset.pl;
    if(v === 'done') return planMode(false);
    if(v === 'undo') plans[cur].pop(); else if(v === 'clear') plans[cur] = []; else cur = Number(v);
    planSave();
  });

  // ---------- lišta a okno před startem ----------
  function draw(force){
    const key = JSON.stringify([[...S.hits], S.race.state, R.active()]);
    if(force || key !== drawn){ drawn = key; drawTask(); drawPanel(true); drawCard(); } else drawPanel();
  }
  function note(){
    if(!R.active()) return '';
    if(!lastFixAt) return 'Hledám GPS…';
    if(S.netBad === 'login') return 'Přihlášení vypršelo. Jízda se dál ukládá v telefonu.';
    if(S.netBad) return 'Bez signálu. Jízda se ukládá v telefonu.';
    if(!R.loop()) return '';
    const n = R.laps().length; if(n && S.race.allow_repeat === false) return 'Kolo máš dojeté, klepni na Hotovo.';
    return !n && !(S.est.now && S.est.now.t0) ? 'Kolo se začne měřit, až projedeš startem.' : '';
  }
  function drawPanel(full){
    const on = R.active(), orient = R.orient(), loop = on && R.loop(); panel.classList.toggle('open', on || !card.classList.contains('full'));
    if(full || !panel.firstChild){
      panel.innerHTML = '<div class="rp-row"><div class="rp-stats"><div><b id="rp-done"></b><span>' + (orient ? 'bodů' : loop ? '<i id="rp-lap"></i>. kolo' : 'trasy') + '</span></div>' + (loop ? '<div><b id="rp-time"></b><span>čas kola</span></div><div><b id="rp-diff"></b><span>proti minulému</span></div>' : on ? '<div><b id="rp-km"></b><span>km</span></div><div><b id="rp-time"></b><span>čas</span></div>' : '') + '</div>' +
        '<div class="rp-btns"><button type="button" data-rp="list" aria-expanded="' + listOpen + '">' + (orient ? 'Body' : 'Víc') + ' <i>' + (listOpen ? '▴' : '▾') + '</i></button>' + (S.serverRide && S.serverRide.finished && !again() ? '' : '<button type="button" data-rp="plan">Plán</button>') + (on ? '<button type="button" class="rp-fin" data-rp="finish">Hotovo</button>' : '') + '</div></div><p id="rp-note" role="status"></p>' +
        (listOpen ? '<div class="rp-list">' + (loop ? lapList() : '') + (orient ? '<button type="button" data-rp="view">Ukázat všechny body</button><ul>' + S.race.points.map(p => Object.assign({ d:away(p) }, p)).sort((a, b) => S.hits.has(a.no) - S.hits.has(b.no) || (a.d || 0) - (b.d || 0) || a.no - b.no).map(p => '<li class="' + (S.hits.has(p.no) ? 'ok' : '') + '"><button type="button" data-rp="go" data-no="' + p.no + '"><i>' + (S.hits.has(p.no) ? '✓' : p.no) + '</i><span>' + esc(p.name) + '</span>' + (p.d != null && !S.hits.has(p.no) ? '<em>' + far(p.d) + '</em>' : '') + '</button></li>').join('') + '</ul>' : '') +
          (S.race.state === 'open' ? '<label><input type="checkbox" data-rp="others"' + (showOthers ? ' checked' : '') + '> Ukázat ostatní jezdce</label>' + (showOthers && liveNote ? '<p>' + esc(liveNote) + '</p>' : '') : '') + (on ? '<button type="button" class="rp-quit" data-rp="quit">Odstoupit a nic neuložit</button>' : '') + '</div>' : '');
    }
    const set = (i, v) => { const e = $(i); if(e && e.textContent !== v) e.textContent = v; };
    set('rp-done', orient ? S.hits.size + '/' + S.race.points.length : Math.floor(S.est.percent || (S.me && S.me.result && S.me.result.percent) || 0) + ' %');
    if(loop){
      const w = S.est.now || { percent:0 }, d = w.delta, e = $('rp-diff');
      set('rp-done', Math.floor(w.percent) + ' %'); set('rp-lap', String(R.laps().length + 1)); set('rp-time', w.t0 ? lapTime(Math.max(0, R.now() - w.t0) / 1000) : '–:––');
      set('rp-diff', d == null ? '–' : diff(d)); e.className = d == null || !d ? '' : d < 0 ? 'fast' : 'slow'; lapCheck();
    } else if(on){ set('rp-km', km(S.est.km)); set('rp-time', dur(Math.max(0, R.now() - S.ride.started) / 1000)); }
    const n = note(); set('rp-note', n); $('rp-note').hidden = !n;
  }
  // ---------- okruh: kola ----------
  function lapList(){
    const l = R.laps(); if(!l.length) return '<p>Kola se počítají sama, když projedeš startem. Do pořadí jde nejrychlejší.</p>'; const best = Math.min(...l);
    return '<table class="rp-laps"><tbody>' + l.map((s, i) => '<tr' + (s === best ? ' class="best"' : '') + '><td>' + (i + 1) + '. kolo</td><td>' + lapTime(s) + '</td><td>' + (i ? diff(s - l[i - 1]) : '') + '</td><td>' + (s === best ? 'nejrychlejší' : '') + '</td></tr>').reverse().join('') + '</tbody></table>';
  }
  // okno po dojetí kola; počká, až je čas konečný, nebo jezdec u startu zastaví
  let told = null, seenAt = 0;
  const spoken = s => { const u = (n, a, b, c) => n + ' ' + (n === 1 ? a : n < 5 && n ? b : c), m = Math.floor(s / 60), x = s % 60; return [m && u(m, 'minutu', 'minuty', 'minut'), (x || !m) && u(x, 'sekundu', 'sekundy', 'sekund')].filter(Boolean).join(' '); };
  function lapCheck(){
    const l = R.laps(), n = l.length; if(told == null || n < told){ told = n; seenAt = 0; } if(n === told) return;
    if(!seenAt) seenAt = Date.now(); if(!(S.est.now && S.est.now.ready) && Date.now() - seenAt < 6000) return;
    told = n; seenAt = 0; const s = l[n - 1], d = n > 1 ? s - l[n - 2] : null, top = n > 1 && s < Math.min(...l.slice(0, -1)), h = $('z-hit');
    const word = d == null ? '' : d ? 'O ' + spoken(Math.abs(d)) + (d < 0 ? ' rychlejší' : ' pomalejší') : 'Stejně rychlé';
    h.className = 'z-hit lap' + (d == null || !d ? '' : d < 0 ? ' fast' : ' slow'); h.style.top = Math.round(panel.getBoundingClientRect().bottom + 8) + 'px';
    h.innerHTML = '<small>' + n + '. kolo</small>' + lapTime(s) + '<span>' + (word ? word + (d ? ' než minulé' : ' jako minulé') : 'Další kolo už se měří.') + '</span>' + (d == null ? '' : '<em>' + (top ? 'Tvoje nejrychlejší kolo' : 'Nejrychlejší zatím ' + lapTime(Math.min(...l))) + '</em>');
    h.hidden = false; clearTimeout(onHits.h); onHits.h = setTimeout(() => { h.hidden = true; }, 9000); drawPanel(true);
    try{ navigator.vibrate && navigator.vibrate([250, 120, 250]); }catch(e){}
    try{ window.CendurSound.announce('gentle', n + '. kolo za ' + spoken(s) + '.' + (word ? ' ' + word + '.' : '')); }catch(e){}
  }
  function drawCard(){
    const r = S.race, on = R.active(), more = again(), can = r.joined && r.state === 'open' && (more || !S.serverRide && !(S.ride && !S.ride.cancel && (S.ride.finishedAt || S.ride.ended))), other = r.state === 'open' && S.serverRide && !S.serverRide.finished && !on && !(S.ride && S.ride.finishedAt);
    card.hidden = on; card.classList.toggle('full', !on && can && !cardSmall); if(on) return;
    const back = '<a class="rs-back" href="' + PAGE + '">‹ Zpět na závod</a>';
    card.innerHTML = can && cardSmall ? '<div class="rs-row">' + back + '<button type="button" class="primary-btn" data-rs="open">' + (more ? 'Jet znovu' : 'Start závodu') + '</button></div>' :
      can ? '<div class="rs-row">' + back + '<button type="button" class="rs-sec" data-rs="map">Prohlédnout mapu</button></div><h2>' + esc(r.title) + '</h2>' + (more ? '<p class="rs-more"><b>Jedeš znovu.</b> Dosavadní výsledek ti zůstane, počítá se ten lepší.</p>' : '') +
        '<p>' + (R.orient() ? 'Projeď všechny body v libovolném pořadí, cestu si hledáš sám. Vyhrává nejmíň kilometrů. Bez všech bodů nebudeš v pořadí.' : 'Projeď trasu podle čáry v mapě. Dokončeno máš od ' + r.min_percent + ' %.' + (R.loop() ? r.allow_repeat === false ? ' Je to okruh: měří se jedno kolo, od průjezdu startem do dalšího průjezdu.' : ' <b>Je to okruh, jeď kolik kol chceš.</b> Kola se měří sama při průjezdu startem a do pořadí jde nejrychlejší.' : r.timed ? ' Pořadí je podle času od Startu po Hotovo.' : '')) + '</p>' +
        '<p class="rs-warn"><b>Nech rozsvícený displej a tuhle stránku otevřenou,</b> jinak se body neuznají. Dej telefon na nabíječku.</p>' +
        '<form id="race-form"><label><input type="checkbox" name="rules" required><span>Dodržím předpisy, pojedu jen tam, kam se smí, a za jízdy nebudu klepat do telefonu.</span></label>' +
        '<label><input type="checkbox" name="location" required><span>Souhlasím, že ' + (r.live_public ? 'kdokoli na webu' : 'ostatní závodníci') + ' během jízdy uvidí moji přibližnou polohu se zpožděním 5 minut. Pořadatel ji vidí přesně a hned. Sdílení skončí po klepnutí na Hotovo nebo po ukončení závodu.</span></label>' +
        '<p class="rs-err" role="alert"' + (startErr ? '' : ' hidden') + '>' + esc(startErr) + '</p><button class="primary-btn rs-go">' + (startErr ? 'Zkusit znovu' : 'Start') + '</button></form>' :
      (endNote ? '<p>' + esc(endNote) + '</p>' : '') + '<div class="rs-row">' + back + (other ? '<button type="button" class="primary-btn" data-rs="takeover">Pokračovat na tomto telefonu</button>' : '') + '</div>';
    drawPanel();
  }
  async function busy(b, fn){ if(b.disabled) return; b.disabled = true; try{ await fn(); }catch(e){ toast(e.message, 7000); } b.disabled = false; }
  async function start(takeover){
    try{ window.CendurSound.unlock(); }catch(e){}
    A.nav(true);   // z klepnutí, ať telefon povolí kompas i zvuk
    try{
      if(!lastFixAt || Date.now() - lastFixAt > 15000){
        toast('Hledám GPS. Vyjdi pod otevřené nebe.', 20000);
        await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('GPS se nepodařilo najít. Zkontroluj, že má stránka povolenou polohu, a zkus to znovu.')), 60000); waitFix = { ok:() => { clearTimeout(t); ok(); }, no:e => { clearTimeout(t); no(e); } }; });
      }
      await R.begin(takeover);
    }catch(e){ if(!R.active()) A.nav(false); throw e; } finally{ waitFix = null; }
    endNote = ''; track = null; draw(true); toast('Jízda běží. Šťastnou cestu!', 3000); if(onFix.last) onFix(onFix.last);
  }
  card.addEventListener('submit', ev => { ev.preventDefault(); busy(ev.target.querySelector('.rs-go'), async () => {
    startErr = ''; try{ await start(false); }catch(e){ startErr = e.message; const x = card.querySelector('.rs-err'); if(x){ x.textContent = startErr; x.hidden = false; card.querySelector('.rs-go').textContent = 'Zkusit znovu'; x.scrollIntoView({ block:'nearest' }); } }
  }); });
  card.addEventListener('click', ev => {
    const b = ev.target.closest('[data-rs]'); if(!b) return;
    if(b.dataset.rs === 'takeover') busy(b, () => start(true)); else { cardSmall = b.dataset.rs === 'map'; drawCard(); }
  });
  panel.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-rp]'); if(!b) return;
    if(b.dataset.rp === 'list'){ listOpen = !listOpen; if(listOpen) $('z-hit').hidden = true; drawPanel(true); }
    else if(b.dataset.rp === 'go'){ const p = S.race.points.find(x => x.no === Number(b.dataset.no)); listOpen = false; drawPanel(true); A.look([p.lat, p.lon]); openPoint(p.no); }
    else if(b.dataset.rp === 'plan') planMode(!planOn);
    else if(b.dataset.rp === 'view'){ listOpen = false; drawPanel(true); viewAll(); }
    else if(b.dataset.rp === 'finish') finish();
    else if(b.dataset.rp === 'quit') quit();
  });
  panel.addEventListener('change', ev => { if(ev.target.dataset.rp !== 'others') return; showOthers = ev.target.checked; liveNote = ''; others.clearLayers(); if(showOthers) drawOthers(); else drawPanel(true); });
  function finish(){
    const loop = R.loop(), l = loop ? R.laps() : [];
    const miss = loop ? !l.length : R.orient() ? S.race.points.length - S.hits.size : Math.floor(S.est.percent || 0) < S.race.min_percent, rep = S.race.allow_repeat;
    window.CendurHeader.ask({ title:miss || loop ? 'Ukončit jízdu?' : 'Jsi v cíli?', msg:(R.orient() ? 'Máš ' + S.hits.size + ' z ' + S.race.points.length + ' bodů. ' + (miss ? 'Bez všech bodů nebudeš v pořadí. ' : '') : loop ? (l.length ? 'Dojetých kol: ' + l.length + ', nejrychlejší ' + lapTime(Math.min(...l)) + '. Rozjeté kolo se nezapočítá. ' : 'Ještě nemáš celé kolo. Platí, až znovu projedeš startem. ') : 'Projeto máš ' + Math.floor(S.est.percent || 0) + ' % trasy. ') + 'Záznam tím skončí.' + (rep ? ' Závod pak můžeš jet znovu, počítá se nejlepší výsledek.' : ''), choices:[
      ...(miss ? [{ label:'Jedu dál', cls:'atlas', fn:() => {} }] : []),
      { label:miss ? 'Ukončit a uložit výsledek' : loop ? 'Hotovo, uložit kola' : 'Hotovo, jsem v cíli', cls:miss ? 'rb' : 'atlas', fn:async () => { toast('Ukládám jízdu…', 8000); const done = R.finish(); A.nav(false); await Promise.race([done, new Promise(ok => setTimeout(ok, 8000))]); leave(); } },
      miss ? { label:'Odstoupit a nic neuložit', cls:'no', fn:quit } : { label:'Jedu dál', cls:'no', fn:() => {} } ] });
  }
  // odstoupení: omyl hned po startu se zruší rovnou, u rozjeté jízdy se ještě zeptá
  function quit(){
    const go = async () => { toast('Ruším jízdu…', 6000); listOpen = false; const done = R.cancel(); A.nav(false); cardSmall = true; await Promise.race([done, new Promise(ok => setTimeout(ok, 6000))]); draw(true); if(S.serverRide && S.serverRide.finished) ownTrack(); toast(S.ride && S.ride.cancel ? 'Jízda je zrušená. Ostatním zmizí, jakmile bude signál.' : 'Jízda je zrušená, nic se neuložilo.', 6000); };
    if(!S.hits.size && S.est.km < .3) return go();
    window.CendurHeader.ask({ title:'Opravdu odstoupit?', msg:'Smaže se celá tahle jízda, ' + km(S.est.km) + ' km' + (R.orient() ? ' a splněné body (' + S.hits.size + ')' : '') + '. Vrátit to nejde.', choices:[{ label:'Smazat jízdu', cls:'no', fn:go }, { label:'Jedu dál', cls:'atlas', fn:() => {} }] });
  }

  // ---------- poloha a splněné body ----------
  function onFix(pos){
    lastFixAt = Date.now(); onFix.last = pos; if(waitFix) waitFix.ok();
    if(A && !planOn && viewAt && Date.now() - viewAt > 10000 && A.rolling()){ viewAt = 0; A.back(); }   // rozjel se, mapa se vrátí k němu
    if(R.fix(pos)){ const p = S.pts[S.pts.length - 1]; if(line && S.pts.length > 1){ line.addLatLng([p[1], p[2]]); edge.addLatLng([p[1], p[2]]); } else drawTask(); }
  }
  function onGpsError(){ if(waitFix) waitFix.no(new Error('Povol stránce polohu v nastavení telefonu, jinak jízdu nejde zaznamenat.')); }
  function onHits(fresh, all){
    drawn = JSON.stringify([[...S.hits], S.race.state, R.active()]); drawTask(fresh[fresh.length - 1]); drawPanel(true);
    const title = fresh.length > 1 ? 'Body ' + fresh.join(', ') + ' splněny' : 'Bod ' + fresh[0] + ' splněn', h = $('z-hit');
    h.className = 'z-hit'; h.style.top = ''; h.innerHTML = '✓ ' + title + '<span>' + (all ? 'Máš všechny body! V cíli klepni na Hotovo.' : S.hits.size + ' z ' + S.race.points.length) + '</span>'; h.hidden = false;
    clearTimeout(onHits.h); onHits.h = setTimeout(() => { h.hidden = true; }, all ? 9000 : 5000);
    try{ navigator.vibrate && navigator.vibrate([250, 120, 250]); }catch(e){}
    try{ window.CendurSound.announce('gentle', all ? 'Máš všechny body.' : title); }catch(e){}
  }
  document.addEventListener('visibilitychange', () => {
    if(document.visibilityState === 'hidden'){ hiddenAt = Date.now(); if(R.active()) R.send(); return; }
    const s = (Date.now() - hiddenAt) / 1000;
    if(R.active() && hiddenAt && s > 20) toast('Stránka byla ' + (s < 90 ? Math.round(s) + ' s' : Math.round(s / 60) + ' min') + ' na pozadí. Poloha se mezitím nejspíš neukládala.', 9000);
  });
  window.addEventListener('beforeunload', e => { if(R.active() && !leaving){ e.preventDefault(); e.returnValue = ''; } });   // odchod by přerušil záznam
  window.addEventListener('online', () => R.send());
  setInterval(() => {
    if(!A) return; if(R.active()) drawPanel(); $('race-me').hidden = planOn || !A.away();
    const p = cardNo && S.race.points.find(x => x.no === cardNo), e = $('rc-far'); if(p && e && away(p) != null) e.textContent = far(away(p));
  }, 1000);
  setInterval(() => { if(!A) return; if(S.ride) R.send(); drawOthers(); }, LIVE_MS);
  window.CendurRaceAtlas = { id, open, routes, attach, onFix, onGpsError, active:R.active, planning:() => planOn, _send:R.send, _state:() => S };
})();
