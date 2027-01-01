// CendurOFF Závod – záložka Závody v Komunitě: seznam (#zavody), detail s pořadím a přihlášením (#zavody/ID).
// Samotná jízda běží v mapě Atlasu (race-atlas.js, index.html?zavod=ID). Krátká adresa zavod.html?id=ID vede sem.
(function(){
  const { api, esc, km, dur } = window.CendurRaceRide;
  const $ = id => document.getElementById(id), root = $('zv-root');
  const TICK_MS = 60000, TYPE = { orientacni:'Orientační závod', trasa:'Trasa' }, STATE = { draft:'Připravuje se', open:'Právě běží', closed:'Průběžné výsledky', confirmed:'Konečné výsledky' };
  const LOGIN = id => 'index.html?next=' + encodeURIComponent('zavod.html' + (id ? '?id=' + id : ''));
  let raceId = 0, R = null, S = null, shown = '', turn = 0;

  function toast(m, ms){ let t = $('zv-toast'); if(!t){ t = document.createElement('div'); t.id = 'zv-toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => { t.style.display = 'none'; }, ms || 4000); }
  async function busy(btn, fn){ if(btn.disabled) return; btn.disabled = true; try{ await fn(); }catch(e){ toast(e.message, 6000); } btn.disabled = false; }
  const day = s => s ? s.split('-').reverse().map(Number).join('. ') : '';
  const days = r => day(r.date_from) + (r.date_to && r.date_to !== r.date_from ? ' až ' + day(r.date_to) : '');
  const chip = s => '<span class="z-chip z-' + s + '">' + STATE[s] + '</span>';
  const failed = (e, back) => { root.innerHTML = '<section class="z-card"><p>' + esc(e.message) + '</p><button class="z-sec" type="button" data-do="retry">Zkusit znovu</button>' + (back ? ' <a class="z-sec" href="#zavody">Všechny závody</a>' : '') + '</section>'; };

  // sub = číslo závodu, nebo prázdné pro seznam
  async function show(sub){
    const n = ++turn; raceId = Number(sub) || 0; R = S = null; shown = '';
    root.innerHTML = '<p class="k-empty">Načítám…</p>';
    try{ await (raceId ? openRace(n) : list(n)); }catch(e){ if(n === turn) failed(e, !!raceId); }
  }
  async function list(n){
    const all = await api('/api/races'); if(n !== turn) return;
    const run = await window.CendurRaceRide.current(), order = { open:0, draft:1, closed:2, confirmed:3 };
    all.sort((a, b) => order[a.state] - order[b.state] || (b.joined - a.joined));
    root.innerHTML = (run ? '<section class="z-card z-run"><p><b>Máš rozjetý závod ' + esc(run.race.title) + '.</b></p><a class="primary-btn z-big z-link" href="index.html?zavod=' + run.raceId + '">Zpátky na trasu</a></section>' : '') +
      (all.length ? '<div class="z-list">' + all.map(r => '<a class="z-card z-item" href="#zavody/' + r.id + '"><div><b>' + esc(r.title) + '</b><span>' + TYPE[r.type] + ' · ' + esc(r.event_title) + ' · ' + days(r) + '</span><span>Přihlášených jezdců: ' + r.entries + (r.joined ? ' · <strong>jsi přihlášený</strong>' : '') + '</span></div>' + chip(r.state) + '</a>').join('') + '</div>' : '<p class="k-empty">Zatím tu žádný závod není.</p>');
  }
  async function openRace(n){
    const r0 = window.CendurRaceRide.create({ raceId, toast, guest:true, onChange:() => { if(n === turn && R && S.race) render(); }, onReset:() => { if(n === turn) show(raceId); } });
    await r0.open(); if(n !== turn) return;
    R = r0; S = R.S;
    root.innerHTML = '<a class="z-back" href="#zavody">‹ Všechny závody</a><div id="z-race"><section class="z-card z-head"><h1 id="z-title"></h1><p id="z-sub"></p></section><section class="z-card" id="z-step"></section><section class="z-card" id="z-results" hidden></section><section class="z-card" id="z-points" hidden></section></div>';
    render(); results();
  }

  // ---------- vykreslení ----------
  function render(){
    const race = S.race;
    $('z-title').textContent = race.title;
    $('z-sub').innerHTML = chip(race.state) + ' ' + esc(TYPE[race.type] + ' · ' + race.event_title + ' · ' + days(race) + (race.start_no ? ' · startovní číslo ' + race.start_no : '')) + (S.user && S.user.role === 'admin' ? '<span class="z-adm"><a class="z-sec" href="vyhodnoceni.html?zavod=' + raceId + '">Vyhodnocení</a> <a class="z-sec" href="nastaveni.html?zavod=' + raceId + '#admin">Upravit závod</a></span>' : '');
    const html = step(); if(html !== shown){ shown = html; $('z-step').innerHTML = html; }   // rozepsaný formulář se zbytečně nepřepíše
    drawPoints();
  }
  async function myGpx(){
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    const r = await fetch((window.CENDUROFF_API_URL || 'https://api.cenduroff.cz') + '/api/races/' + raceId + '/my-gpx', { credentials:'include', headers:t ? { Authorization:'Bearer ' + t } : {} });
    if(!r.ok) throw new Error(((await r.json().catch(() => null)) || {}).error || 'GPX se nepodařilo stáhnout.');
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'zavod-' + raceId + '.gpx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const mapBtn = (t, cls) => '<a class="' + (cls || 'z-sec') + '" href="index.html?zavod=' + raceId + '">' + t + '</a>';
  function step(){
    const { race, ride, serverRide, user } = S;
    if(R.active()) return '<h2>Jsi na trase</h2><p>Jízda se zaznamenává jen v otevřené mapě závodu.</p>' + mapBtn('Zpátky na trasu', 'primary-btn z-big z-link');
    if(!user && !ride) return ['closed', 'confirmed'].includes(race.state) ? '<h2>Závod skončil</h2><p>Pořadí najdeš níž.</p>' : '<h2>Chceš jet?</h2><p>Nejdřív se přihlas ke svému účtu.</p><a class="primary-btn z-big z-link" href="' + LOGIN(raceId) + '">Přihlásit se k účtu</a>';
    if(race.joined && /^Jezdec \d+(-\d+)?$/.test(user ? user.displayName : '')) return '<h2>Vyber si přezdívku</h2><p>Pod ní tě uvidí ostatní závodníci.</p><form id="z-nick"><label class="z-field">Přezdívka<input name="nick" minlength="2" maxlength="40" required autocomplete="nickname"></label><button class="primary-btn z-big">Uložit přezdívku</button></form>';
    if(ride && ride.finishedAt && !ride.finishSent && !ride.ended) return '<h2>Jsi v cíli</h2><p class="z-warn">Čekám na signál, abych odeslal zbytek jízdy. Nech stránku otevřenou, nic se neztratí.</p>' + (S.netBad === 'login' ? '<p><a href="' + LOGIN(raceId) + '">Přihlas se</a>, přihlášení mezitím vypršelo.</p>' : '');
    if(serverRide && serverRide.finished || (ride && ride.finishSent)) return doneHtml();
    if(['closed', 'confirmed'].includes(race.state)) return serverRide ? doneHtml() : '<h2>Závod skončil</h2><p>Výsledky najdeš níž.</p>';
    if(!race.joined) return '<h2>Přihlášení do závodu</h2><form id="z-join">' + (race.needs_code ? '<label class="z-field">Kód závodu od pořadatele<input name="code" required maxlength="30" autocomplete="off" autocapitalize="characters"></label>' : '<p>Přihlášených jezdců: ' + race.entries + '</p>') + '<button class="primary-btn z-big">Přihlásit se</button></form>';
    if(race.state === 'draft') return '<h2>Jsi přihlášený</h2><p>Závod ještě není otevřený. Zadání se tu objeví samo, jakmile ho pořadatel otevře.</p>' + (race.start_no ? '' : '<button class="z-sec" type="button" data-do="leave">Odhlásit se ze závodu</button>');
    return '<h2>' + (serverRide ? 'Jízda běží na jiném telefonu' : 'Závod je otevřený') + '</h2><p>' + (serverRide ? 'V mapě můžeš pokračovat na tomhle telefonu.' : 'V mapě uvidíš ' + (R.orient() ? 'body' : 'trasu') + ' závodu a odstartuješ. Jede se s navigací jako v Atlasu.') + '</p>' + mapBtn('Otevřít závod v mapě', 'primary-btn z-big z-link');
  }
  function doneHtml(){
    const r = S.me && S.me.result, race = S.race;
    return '<h2>' + (race.state === 'confirmed' ? 'Konečný výsledek' : 'Jízda je uložená') + '</h2>' + (!r ? '<p>Výsledek se načítá…</p>' :
      (r.rank ? '<p class="z-place">' + r.rank + '. místo</p>' : r.status === 'mimo pořadí' ? '<p class="z-place">Mimo pořadí</p>' : R.orient() && !r.done ? '<p class="z-place">Bez umístění</p><p>Nemáš všechny body, chybí ' + (r.total - r.points) + '. V pořadí jsou jen jezdci se všemi body.</p>' : '') +
      '<p>' + (R.orient() ? 'Splněné body: <b>' + r.points + ' z ' + r.total + '</b>' : 'Projeto: <b>' + String(r.percent).replace('.', ',') + ' %</b>, ' + (r.done ? 'dokončeno' : 'nedokončeno')) + '<br>Ujeto: <b>' + km(r.km) + ' km</b>' + (r.seconds != null ? '<br>Čas: <b>' + dur(r.seconds) + '</b>' : '') + '</p>' +
      (race.state === 'confirmed' ? '' : '<p>Výsledky jsou průběžné, dokud je pořadatel nepotvrdí.</p>')) + (race.points || race.route_points ? '<p>' + mapBtn('Ukázat v mapě') + ' <button type="button" class="z-sec" data-do="gpx">Stáhnout moje GPX</button></p>' : '');
  }
  function drawPoints(){
    const list = S.race.points, hits = S.hits; $('z-points').hidden = !list; if(!list) return;
    $('z-points').innerHTML = '<h2>Body</h2><ul class="z-pts">' + list.map(p => '<li class="' + (hits.has(p.no) ? 'ok' : '') + '"><i>' + (hits.has(p.no) ? '✓' : p.no) + '</i>' + esc(p.name) + (hits.has(p.no) ? '<span class="sr-only"> splněno</span>' : '') + '</li>').join('') + '</ul>';
  }
  async function results(){
    const n = turn, race = S && S.race; if(!race || race.state === 'draft') return;
    try{
      const d = await api('/api/races/' + raceId + '/results'), o = d.type === 'orientacni', box = $('z-results'); if(n !== turn || !box) return;
      box.hidden = false;
      box.innerHTML = '<h2>' + (d.final ? 'Konečné pořadí' : 'Průběžné pořadí') + '</h2>' + (d.final ? '' : '<p class="z-note">Celá tabulka, i tvůj řádek, má zpoždění ' + d.delayMinutes + ' minut. Obnovuje se sama, naposledy v ' + new Date().toLocaleTimeString('cs-CZ', { hour:'2-digit', minute:'2-digit' }) + '.</p>') + (!d.results.length ? '<p>Zatím nikdo nevyjel.</p>' :
        '<div class="z-tab"><table><thead><tr><th class="n">' + (o || d.timed ? 'Místo' : '') + '</th><th>Jezdec</th><th class="n">' + (o ? 'Body' : 'Trasa') + '</th><th class="n">Km</th>' + (d.timed ? '<th class="n">Čas</th>' : '') + '<th>Stav</th></tr></thead><tbody>' + d.results.map(r =>
          '<tr' + (race.start_no && r.startNo === race.start_no ? ' class="me"' : '') + '><td class="n">' + (r.rank ? r.rank + '.' : o ? '–' : '') + '</td><td>' + esc((r.startNo ? r.startNo + ' · ' : '') + (r.nick || 'smazaný účet')) + '</td><td class="n">' + (o ? r.points + '/' + r.total : String(r.percent).replace('.', ',') + ' %') + '</td><td class="n">' + km(r.km) + '</td>' + (d.timed ? '<td class="n">' + (r.seconds != null ? dur(r.seconds) : '') + '</td>' : '') + '<td' + (/^nemá/.test(r.status) ? ' class="miss"' : '') + '>' + esc(r.done && !o && r.status !== 'na trase' ? 'dokončeno' : r.status) + '</td></tr>').join('') + '</tbody></table></div>');
    }catch(e){ /* bez signálu zůstane poslední tabulka */ }
  }

  // ---------- ovládání ----------
  root.addEventListener('submit', ev => {
    ev.preventDefault(); const f = ev.target, b = f.querySelector('button');
    busy(b, async () => {
      if(f.id === 'z-nick'){ await api('/api/auth/change-nick', { displayName:f.nick.value }); S.user = await api('/api/auth/me'); window.CendurHeader.setUser(S.user); render(); }
      else if(f.id === 'z-join'){ await api('/api/races/' + raceId + '/join', { code:f.code ? f.code.value : undefined }); await R.load(); results(); toast('Jsi přihlášený do závodu.'); }
    });
  });
  root.addEventListener('click', ev => {
    const b = ev.target.closest('[data-do]'); if(!b) return;
    if(b.dataset.do === 'retry') return show(raceId);
    if(b.dataset.do === 'gpx') return busy(b, myGpx);
    busy(b, async () => { if(confirm('Odhlásit se ze závodu?')){ await api('/api/races/' + raceId + '/join', null, 'DELETE'); await R.load(); } });
  });
  window.addEventListener('online', () => { if(R) R.send(); });
  setInterval(async () => {
    if(root.offsetParent === null || document.visibilityState !== 'visible' || !R || !S.race) return;
    const n = turn; if(S.ride) R.send();
    try{ const r = await api('/api/races/' + raceId); if(n !== turn) return; if(r.state !== S.race.state || r.joined !== S.race.joined) await R.load(); }catch(e){}
    results();
  }, TICK_MS);
  window.CendurZavody = { show };
})();
