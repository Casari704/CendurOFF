// CendurOFF Závod – velké panely závodů: přihlášení, start, výsledek i pořadí na jednom místě.
//   Komunita → Závody: #zavody (všechny), #zavody/ID (jeden celý), #zavody/novy a #zavody/ID/upravit (správa, zavod-sprava.js, moderátor a admin).
//   Atlas: CendurZavody.mount(prvek, závod, { atlas:true }) ukáže tentýž panel místo detailu trasy (race-flags.js).
// Samotná jízda běží v mapě Atlasu (race-atlas.js, index.html?zavod=ID). Krátká adresa zavod.html?id=ID vede sem.
(function(){
  const { api, esc, km, dur, lapTime, diff } = window.CendurRaceRide;
  const $ = id => document.getElementById(id);
  const TICK_MS = 60000, TOP = 5, OPEN_DONE = 2, TYPE = { orientacni:'Orientační závod', trasa:'Trasa' }, STATE = { draft:'Připravuje se', open:'Právě běží', closed:'Průběžné výsledky', confirmed:'Konečné výsledky' };
  const LOGIN = id => 'index.html?next=' + encodeURIComponent('zavod.html' + (id ? '?id=' + id : ''));
  const CTRL = { draft:'Otevřít závod', open:'Ukončit závod', closed:'Potvrdit výsledky' }, NEXT = { draft:'open', open:'closed', closed:'confirmed' };
  let mod = { on:true, manage:false, admin:false }, panels = [];

  function toast(m, ms){ let t = $('zv-toast'); if(!t){ t = document.createElement('div'); t.id = 'zv-toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => { t.style.display = 'none'; }, ms || 4000); }
  async function busy(btn, fn){ if(btn.disabled) return; btn.disabled = true; try{ await fn(); }catch(e){ toast(e.message, 6000); } btn.disabled = false; }
  const day = s => s ? s.split('-').reverse().map(Number).join('. ') : '';
  const days = r => day(r.date_from) + (r.date_to && r.date_to !== r.date_from ? ' až ' + day(r.date_to) : '');
  const plain = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const chip = x => '<span class="z-chip z-' + x + '">' + STATE[x] + '</span>';
  const link = t => window.CendurHeader && window.CendurHeader.linkify ? window.CendurHeader.linkify(t) : esc(t);
  const finished = r => ['closed', 'confirmed'].includes(r.state);

  // okno s otázkou místo confirm(): vrátí true, když se potvrdí; check = text, který se musí zaškrtnout; extra = tlačítko navíc { text, run }
  function ask(o){
    return new Promise(ok => {
      const d = document.createElement('dialog'); d.className = 'z-ask' + (o.red ? ' red' : '');
      d.innerHTML = '<form method="dialog"><h2>' + esc(o.title) + '</h2>' + (o.html || '<p>' + esc(o.text) + '</p>') + (o.extra ? '<p><button class="z-sec" type="button" data-x="extra">' + esc(o.extra.text) + '</button></p>' : '') +
        (o.check ? '<label class="z-check"><input type="checkbox"> ' + esc(o.check) + '</label>' : '') + '<div class="z-ask-b"><button class="z-sec" value="no">' + esc(o.no || 'Zpět') + '</button><button class="primary-btn" value="yes"' + (o.check ? ' disabled' : '') + '>' + esc(o.yes) + '</button></div></form>';
      const c = d.querySelector('.z-check input'); if(c) c.addEventListener('change', () => { d.querySelector('[value=yes]').disabled = !c.checked; });
      const x = d.querySelector('[data-x]'); if(x) x.addEventListener('click', () => busy(x, o.extra.run));
      d.addEventListener('close', () => { ok(d.returnValue === 'yes'); d.remove(); }); document.body.appendChild(d); d.showModal();
    });
  }
  async function download(url, name){
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    const r = await fetch((window.CENDUROFF_API_URL || 'https://api.cenduroff.cz') + url, { credentials:'include', headers:t ? { Authorization:'Bearer ' + t } : {} });
    if(!r.ok) throw new Error(((await r.json().catch(() => null)) || {}).error || 'Soubor se nepodařilo stáhnout.');
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  // změna stavu závodu i s otázkou; volá panel i správa. Vrátí true, když proběhla.
  async function changeState(race, to){
    const n = '„' + race.title + '“', A = '/api/admin/races/' + race.id;
    const Q = to === 'wipe' ? { title:'Zrušit závod a začít znovu?', red:true, yes:'Smazat výsledky a upravit závod', no:'Nechat být', check:'Rozumím, výsledky nepůjdou obnovit.',
        html:'<p>Závod ' + esc(n) + ' se vrátí do přípravy. Pak ho upravíš a znovu otevřeš.</p><ul><li><b>Smaže se:</b> ' + (race.rides ? 'všechny jízdy (' + race.rides + '), stopy a výsledky' : 'dosavadní průběh') + '. Kdo je právě na trase, tomu se záznam ukončí.</li><li><b>Zůstane:</b> body nebo trasa, přihlášení jezdci a jejich startovní čísla.</li></ul>',
        extra:race.rides ? { text:'Nejdřív stáhnout výsledky (Excel)', run:() => download(A + '/export', 'vysledky-zavodu-' + race.id + '.xlsx') } : null }
      : to === 'delete' ? { title:'Smazat závod?', red:true, yes:'Smazat závod', text:'Závod ' + n + ' zmizí i s přihláškami. Účty jezdcům zůstanou.' }
      : to === 'confirmed' ? { title:'Potvrdit výsledky?', yes:'Potvrdit výsledky', text:'Výsledky závodu ' + n + ' budou konečné a další data z telefonů už se nepřijmou.' }
      : race.state === 'confirmed' ? { title:'Zrušit potvrzení?', yes:'Zrušit potvrzení', text:'Výsledky budou zase průběžné a půjdou opravit.' }
      : to === 'closed' ? { title:'Ukončit závod?', yes:'Ukončit závod', text:'V závodě ' + n + ' už nikdo neodstartuje. Nevyužité kódy jezdců přestanou platit.' }
      : to === 'draft' ? { title:'Vrátit do přípravy?', yes:'Vrátit do přípravy', text:'Jezdci přestanou zadání závodu ' + n + ' vidět, ale kdo ho už otevřel, ten ho zná.' }
      : race.state === 'closed' ? { title:'Znovu otevřít závod?', yes:'Znovu otevřít', text:'Jezdci budou moct zase startovat. Nevyužité kódy je potřeba vytvořit znovu.' }
      : { title:'Otevřít závod?', yes:'Otevřít závod', text:'Přihlášení jezdci hned uvidí zadání závodu ' + n + ' a můžou odstartovat.' };
    if(!await ask(Q)) return false;
    if(to === 'delete') await api(A, null, 'DELETE'); else await api(A + '/state', to === 'wipe' ? { state:'draft', wipe:true } : { state:to });
    toast(to === 'delete' ? 'Závod je smazaný.' : to === 'wipe' ? 'Závod je zpátky v přípravě. Uprav ho a znovu otevři.' : to === 'draft' ? 'Závod je zpátky v přípravě.' : { open:'Závod je otevřený.', closed:'Závod je ukončený.', confirmed:'Výsledky jsou potvrzené.' }[to], 6000);
    return true;
  }

  // ---------- jeden panel ----------
  // o = { full:true celý závod na vlastní stránce, atlas:true v detailu v Atlasu, closed:true jen hlavička, dokud se neotevře, onRace(závod, splněné body) }
  function panel(race0, o){
    const raceId = race0.id, root = document.createElement('article'); root.className = 'z-race' + (o.full ? ' z-full' : '') + (o.atlas ? ' z-atlas' : ''); root.dataset.race = raceId;
    const q = x => root.querySelector(x);
    let R = null, S = { race:race0, hits:new Set() }, shown = '', gone = false, isNew = true, wants = !!o.full;
    root.innerHTML = '<header class="z-head"></header>' + '<div class="z-body"' + (o.closed ? ' hidden' : '') + '><section class="z-step"><p class="z-note">Načítám…</p></section><section class="z-results"></section><section class="z-points" hidden></section></div><footer class="z-adm" hidden></footer>';
    const alive = () => !gone && root.isConnected;

    // dlouhý popis je v seznamu a v Atlasu zkrácený, celý se rozbalí
    const descHtml = t => !t ? '' : !o.full && (t.length > 320 || t.split('\n').length > 5) ? '<details class="z-desc"><summary><span>' + esc(t.slice(0, 200).split('\n').slice(0, 3).join(' ')) + '…</span> <b>Celý popis</b></summary><p>' + link(t) + '</p></details>' : '<p class="z-desc">' + link(t) + '</p>';
    function headHtml(){
      const r = S.race, fact = (t, v) => v ? '<div><dt>' + t + '</dt><dd>' + esc(v) + '</dd></div>' : '', t = plain(r.title).includes(plain(TYPE[r.type])) ? '' : TYPE[r.type];
      const name = o.full || o.atlas ? esc(r.title) : '<a href="#zavody/' + raceId + (mod.manage ? '/upravit' : '') + '">' + esc(r.title) + '</a>';
      return '<div class="z-top"><h2>' + name + '</h2>' + chip(r.state) + '</div>' + '<dl class="z-facts">' + fact('Kdy', days(r)) + fact('Kde', r.place) + fact('Typ', t) + fact('Přihlášených', String(r.entries)) + fact('Tvoje číslo', r.start_no ? String(r.start_no) : '') + '</dl>' + descHtml(r.description);
    }
    function admin(){
      const r = S.race, f = q('.z-adm'); f.hidden = !mod.manage; if(!mod.manage) return;
      const page = o.atlas ? 'komunita.html' : '';
      const html = '<b>Správa</b><a class="z-sec" href="' + page + '#zavody/' + raceId + '/upravit">' + (r.state === 'draft' ? 'Upravit závod' : 'Spravovat závod') + '</a>' + (NEXT[r.state] ? '<button class="z-sec" type="button" data-do="state" data-to="' + NEXT[r.state] + '">' + CTRL[r.state] + '</button>' : '') + (r.state === 'draft' ? '' : '<a class="z-sec" href="vyhodnoceni.html?zavod=' + raceId + '">Vyhodnocení</a>');
      if(f.dataset.h !== html){ f.dataset.h = html; f.innerHTML = html; }
    }
    function render(){
      const h = headHtml(); if(q('.z-head').dataset.h !== h){ q('.z-head').dataset.h = h; q('.z-head').innerHTML = h; }
      admin(); if(!R) return;
      const html = step(); if(html !== shown){ shown = html; q('.z-step').innerHTML = html; }   // rozepsaný formulář se zbytečně nepřepíše
      if(S.race.state === 'draft') q('.z-results').innerHTML = HOW();
      drawPoints(); if(o.onRace) o.onRace(S.race, S.hits);
    }
    async function load(){
      const body = q('.z-body'); body.hidden = false; const more = q('[data-do=more]'); if(more) more.remove();
      if(!R) R = window.CendurRaceRide.create({ raceId, toast, guest:true, onChange:() => { if(alive() && S.race) render(); }, onReset:() => { if(alive()) again(); } });
      S = R.S;
      try{ await R.open(); if(!alive()) return; render(); await results(); }
      catch(e){ if(!alive()) return; if(!S.race) S.race = race0; R = null; shown = ''; q('.z-step').innerHTML = '<p>' + esc(e.message) + '</p><button class="z-sec" type="button" data-do="retry">Zkusit znovu</button>'; }
    }
    async function again(){ R = null; shown = ''; race0 = await api('/api/races/' + raceId).catch(() => race0); if(alive()) load(); }
    const myGpx = () => download('/api/races/' + raceId + '/my-gpx', 'zavod-' + raceId + '.gpx');
    const mapBtn = (t, cls) => '<a class="' + (cls || 'z-sec') + '" href="index.html?zavod=' + raceId + '">' + t + '</a>';
    function step(){
      const { race, ride, serverRide, user } = S;
      if(R.active()) return '<h2>Jsi na trase</h2><p>Jízda se zaznamenává jen v otevřené mapě závodu.</p>' + mapBtn('Zpátky na trasu', 'primary-btn z-big z-link');
      if(!user && !ride) return ['closed', 'confirmed'].includes(race.state) ? '<h2>Závod skončil</h2><p>Pořadí najdeš v tabulce.</p>' : guestHtml();
      if(race.joined && /^Jezdec \d+(-\d+)?$/.test(user ? user.displayName : '')) return '<h2>Vyber si přezdívku</h2><p>Pod ní tě uvidí ostatní závodníci.</p><form class="z-form" data-form="nick"><label class="z-field">Přezdívka<input name="nick" minlength="2" maxlength="40" required autocomplete="nickname"></label><button class="primary-btn z-big">Uložit přezdívku</button></form>';
      if(ride && ride.finishedAt && !ride.finishSent && !ride.ended) return '<h2>Jsi v cíli</h2><p class="z-warn">Čekám na signál, abych odeslal zbytek jízdy. Nech stránku otevřenou, nic se neztratí.</p>' + (S.netBad === 'login' ? '<p><a href="' + LOGIN(raceId) + '">Přihlas se</a>, přihlášení mezitím vypršelo.</p>' : '');
      if(serverRide && serverRide.finished || (ride && ride.finishSent)) return doneHtml();
      if(['closed', 'confirmed'].includes(race.state)) return serverRide ? doneHtml() : '<h2>Závod skončil</h2><p>Výsledky najdeš v tabulce.</p>';
      if(!race.joined) return steps(1) + '<h2>Přihlas se do závodu</h2><form class="z-form" data-form="join">' + codeField() + '<p class="z-err" role="alert" hidden></p><button class="primary-btn z-big">Přihlásit se do závodu</button></form>' + how();
      if(race.state === 'draft') return steps(2) + '<h2>Jsi přihlášený</h2><p>Závod ještě není otevřený. Zadání se tu objeví samo, jakmile ho pořadatel otevře.</p>' + (race.start_no ? '' : '<button class="z-sec" type="button" data-do="leave">Odhlásit se ze závodu</button>') + how();
      return steps(2) + '<h2>' + (serverRide ? 'Jízda běží na jiném telefonu' : 'Závod je otevřený') + '</h2><p>' + (serverRide ? 'V mapě můžeš pokračovat na tomhle telefonu.' : 'V mapě uvidíš ' + (R.orient() ? 'body' : 'trasu') + ' závodu a odstartuješ. Jede se s navigací jako v Atlasu.') + '</p>' + mapBtn('Otevřít závod v mapě', 'primary-btn z-big z-link') + (serverRide ? '' : how());
    }
    // ---------- přihlášení na jednom místě: účet i závod v jednom formuláři ----------
    const steps = n => '<ol class="z-steps" aria-label="Kde jsi">' + ['Účet', 'Přihláška', 'Jízda'].map((t, i) => '<li class="' + (i < n ? 'ok' : i === n ? 'now' : '') + '"' + (i === n ? ' aria-current="step"' : '') + '><i>' + (i < n ? '✓' : i + 1) + '</i>' + t + '</li>').join('') + '</ol>';
    // v přípravě místo pořadí, jinak sbalené pod tlačítkem
    const how = () => S.race.state === 'draft' ? '' : HOW();
    const HOW = () => '<details class="z-how"' + (S.race.state === 'draft' ? ' open' : '') + '><summary>Jak to bude probíhat</summary><ol>' + (R.orient() ? '<li>Otevřeš závod v mapě a naplánuješ si cestu přes všechny body. Pořadí bodů je na tobě.</li><li>Klepneš na Start. Telefon sám pozná, že jsi u bodu, a bod zezelená.</li><li>V cíli klepneš na Hotovo. Vyhrává, kdo má všechny body a nejmíň kilometrů.</li>' : '<li>Otevřeš závod v mapě a klepneš na Start.</li><li>Jedeš podle čáry, telefon počítá, kolik trasy máš.</li><li>' + (R.loop() ? 'Je to okruh, kola se měří sama při průjezdu startem. Až dojezdíš, klepneš na Hotovo a do pořadí jde nejrychlejší kolo.' : 'V cíli klepneš na Hotovo. Vyhrává nejrychlejší, kdo projel aspoň ' + S.race.min_percent + ' % trasy.' + (S.race.route_points ? '' : ' Na okruhu se kola měří sama a platí nejrychlejší.')) + '</li>') + (S.race.allow_repeat ? '<li>Když se jízda nepovede, můžeš jet znovu. Počítá se nejlepší výsledek.</li>' : '') + '</ol><p class="z-note">Potřebuješ telefon s GPS, držák a nabíječku. Displej musí zůstat rozsvícený.</p></details>';
    const savedCode = () => { try{ return sessionStorage.getItem('cenduroff.raceCode.' + raceId) || ''; }catch(e){ return ''; } };
    const codeField = () => S.race.needs_code ? '<label class="z-field">Kód závodu<input name="code" required maxlength="30" autocomplete="off" autocapitalize="characters" value="' + esc(savedCode()) + '"><small>Dostaneš ho od pořadatele.</small></label>' : '';
    function guestHtml(){
      if(!wants) return steps(0) + '<h2>Chci jet</h2><p>Stačí přezdívka, e-mail a heslo. Kdo účet má, jen se přihlásí.</p><button class="primary-btn z-big" type="button" data-do="want">Přihlásit se do závodu</button>' + how();
      return steps(0) + '<h2>Chci jet</h2><div class="z-seg" role="group" aria-label="Máš účet?"><button type="button" data-do="new" aria-pressed="' + isNew + '">Jsem tu poprvé</button><button type="button" data-do="old" aria-pressed="' + !isNew + '">Už mám účet</button></div>' +
        '<form class="z-form" data-form="acc">' + (isNew ? '<label class="z-field">Přezdívka<input name="nick" minlength="2" maxlength="40" required autocomplete="nickname"><small>Pod ní tě uvidí ostatní závodníci.</small></label>' : '') +
        '<label class="z-field">E-mail<input name="mail" type="' + (isNew ? 'email' : 'text') + '" inputmode="email" required autocomplete="username" autocapitalize="off" spellcheck="false"></label>' +
        '<label class="z-field">' + (isNew ? 'Zvol si heslo' : 'Heslo nebo kód z lístku') + '<input name="pass" type="password" minlength="4" required autocomplete="' + (isNew ? 'new' : 'current') + '-password"></label>' + (isNew || savedCode() ? codeField() : '') +
        '<p class="z-err" role="alert" hidden></p><button class="primary-btn z-big">' + (isNew ? 'Vytvořit účet a přihlásit se' : 'Přihlásit se') + '</button></form>' +
        (isNew && !S.race.code_approves ? '<p class="z-note">Nový účet nejdřív schválí pořadatel. Pak se sem vrať a přihlas se.</p>' : '') + how();
    }
    async function account(f){
      const err = f.querySelector('.z-err'), say = m => { err.textContent = m; err.hidden = false; }, code = f.code ? f.code.value.trim() : '';
      err.hidden = true; if(code) try{ sessionStorage.setItem('cenduroff.raceCode.' + raceId, code); }catch(e){}
      try{
        const mail = f.mail.value.trim(), u = isNew ? await api('/api/auth/register', { username:mail, password:f.pass.value, displayName:f.nick.value, raceId, raceCode:code }) : await api('/api/auth/login', { username:mail, password:f.pass.value });
        if(u.approved === false){ isNew = false; q('.z-step').innerHTML = steps(0) + '<h2>Účet čeká na schválení</h2><p>Pořadatel už o tobě ví. Až účet schválí, vrať se na tuhle stránku a přihlas se.</p><button class="z-sec" type="button" data-do="old">Přihlásit se</button>'; return; }
        if(u.token) try{ localStorage.setItem('cenduroff.token', u.token); }catch(e){}
        if(u.mustChangePassword){ try{ sessionStorage.setItem('cenduroff.afterPw', 'zavod.html?id=' + raceId); }catch(e){} location.replace('nastaveni.html?zmena=1'); return; }
        if(!isNew && (code || !S.race.needs_code)) await api('/api/races/' + raceId + '/join', { code }).catch(() => {});   // když kód nesedí, zeptá se na něj další krok
        location.reload();
      }catch(e){ say(e.message); err.scrollIntoView({ block:'nearest' }); }
    }
    function doneHtml(){
      const r = S.me && S.me.result, race = S.race;
      return '<h2>' + (race.state === 'confirmed' ? 'Konečný výsledek' : 'Jízda je uložená') + '</h2>' + (!r ? '<p>Výsledek se načítá…</p>' :
        (r.rank ? '<p class="z-place">' + r.rank + '. místo</p>' : r.status === 'mimo pořadí' ? '<p class="z-place">Mimo pořadí</p>' : R.orient() && !r.done ? '<p class="z-place">Bez umístění</p><p>Nemáš všechny body, chybí ' + (r.total - r.points) + '. V pořadí jsou jen jezdci se všemi body.</p>' : !R.orient() && !r.done && r.laps === 0 ? '<p class="z-place">Bez umístění</p><p>Nemáš dojeté celé kolo. Platí, až znovu projedeš startem.</p>' : !R.orient() && !r.done ? '<p class="z-place">Bez umístění</p><p>V pořadí jsou jen jezdci, kteří projeli aspoň ' + race.min_percent + ' % trasy.</p>' : '') +
        '<p>' + (R.orient() ? 'Splněné body: <b>' + r.points + ' z ' + r.total + '</b>' : 'Projeto: <b>' + String(r.percent).replace('.', ',') + ' %</b>, ' + (r.done ? 'dokončeno' : 'nedokončeno')) + '<br>Ujeto: <b>' + km(r.km) + ' km</b>' + (r.seconds != null ? '<br>' + (r.laps ? 'Nejrychlejší kolo: <b>' + lapTime(r.seconds) : 'Čas: <b>' + dur(r.seconds)) + '</b>' : '') + (S.me.tries > 1 ? '<br>Pokusů: <b>' + S.me.tries + '</b>, počítá se nejlepší' : '') + '</p>' + (r.lapTimes && r.lapTimes.length > 1 ? '<ol class="z-laps">' + r.lapTimes.map((s, i, l) => '<li' + (s === Math.min(...l) ? ' class="best"' : '') + '><span>' + (i + 1) + '. kolo</span><b>' + lapTime(s) + '</b><small>' + (i ? diff(s - l[i - 1]) : '') + '</small></li>').join('') + '</ol>' : '') +
        (race.state === 'confirmed' ? '' : '<p>Výsledky jsou průběžné, dokud je pořadatel nepotvrdí.</p>')) + (S.me && S.me.repeat ? '<p><a class="primary-btn z-big z-link" href="index.html?zavod=' + raceId + '&znovu=1">Jet znovu</a></p><p class="z-note">Dosavadní výsledek ti zůstane, počítá se ten lepší.</p>' : '') + (race.points || race.route_points ? '<p>' + mapBtn('Ukázat v mapě') + ' <button type="button" class="z-sec" data-do="gpx">Stáhnout moje GPX</button></p>' : '');
    }
    function drawPoints(){
      const list = S.race.points, hits = S.hits; q('.z-points').hidden = !list; if(!list) return;
      q('.z-points').innerHTML = '<h2>Body <small>' + hits.size + ' z ' + list.length + '</small></h2><div class="z-bar"><i style="width:' + Math.round(hits.size / Math.max(1, list.length) * 100) + '%"></i></div><ul class="z-pts">' + list.map(p => '<li class="' + (hits.has(p.no) ? 'ok' : '') + '"><i>' + (hits.has(p.no) ? '✓' : p.no) + '</i>' + esc(p.name) + (hits.has(p.no) ? '<span class="sr-only"> splněno</span>' : '') + '</li>').join('') + '</ul>';
    }
    async function results(){
      const race = S.race; if(!race || race.state === 'draft') return;
      try{
        const d = await api('/api/races/' + raceId + '/results'), ori = d.type === 'orientacni', box = q('.z-results'); if(!alive()) return;
        const all = d.results, mine = all.find(r => race.start_no && r.startNo === race.start_no), list = o.full || all.length <= TOP + 1 ? all : all.slice(0, TOP).concat(mine && all.indexOf(mine) >= TOP ? [mine] : []);   // vlastní řádek je vidět vždy
        box.innerHTML = '<h2>' + (d.final ? 'Konečné pořadí' : 'Průběžné pořadí') + '</h2>' + (d.final ? '' : '<p class="z-note">Celá tabulka, i tvůj řádek, má zpoždění ' + d.delayMinutes + ' minut. Obnovuje se sama, naposledy v ' + new Date().toLocaleTimeString('cs-CZ', { hour:'2-digit', minute:'2-digit' }) + '.</p>') + (!all.length ? '<p>Zatím nikdo nevyjel.</p>' :
          '<div class="z-tab"><table><thead><tr><th class="n">' + (ori || d.timed ? 'Místo' : '') + '</th><th>Jezdec</th><th class="n">' + (ori ? 'Body' : 'Trasa') + '</th><th class="n">Km</th>' + (d.timed ? '<th class="n">Čas</th>' : '') + '</tr></thead><tbody>' + list.map(r =>
            '<tr' + (race.start_no && r.startNo === race.start_no ? ' class="me"' : '') + '><td class="n">' + (r.rank ? r.rank + '.' : ori ? '–' : '') + '</td><td>' + esc((r.startNo ? r.startNo + ' · ' : '') + (r.nick || 'smazaný účet')) + '<small' + (/^nemá|^mimo/.test(r.status) ? ' class="miss"' : '') + '>' + esc((!ori && !/^mimo|^na trase/.test(r.status) ? (r.laps != null ? (r.laps ? 'kol: ' + r.laps : 'bez celého kola') : r.done ? 'dokončeno' : 'nedokončeno') : r.status + (r.laps ? ', kol: ' + r.laps : '')) + (r.again ? ', jede znovu' : '')) + '</small></td><td class="n">' + (ori ? r.points + '/' + r.total : String(r.percent).replace('.', ',') + ' %') + '</td><td class="n">' + km(r.km) + '</td>' + (d.timed ? '<td class="n">' + (r.seconds != null ? dur(r.seconds) : '') + '</td>' : '') + '</tr>').join('') + '</tbody></table></div>' + (list.length < all.length ? '<a class="z-sec" href="' + (o.atlas ? 'komunita.html' : '') + '#zavody/' + raceId + '">Celé pořadí (' + all.length + ')</a>' : ''));
      }catch(e){ /* bez signálu zůstane poslední tabulka */ }
    }

    // ---------- ovládání panelu ----------
    root.addEventListener('submit', ev => {
      const f = ev.target, kind = f.dataset.form; if(!kind) return; ev.preventDefault();
      busy(f.querySelector('button'), async () => {
        if(kind === 'acc') return account(f);
        if(kind === 'nick'){ await api('/api/auth/change-nick', { displayName:f.nick.value }); S.user = await api('/api/auth/me'); window.CendurHeader.setUser(S.user); return render(); }
        try{ await api('/api/races/' + raceId + '/join', { code:f.code ? f.code.value : undefined }); }catch(e){ const x = f.querySelector('.z-err'); x.textContent = e.message; x.hidden = false; return; }
        await R.load(); results(); toast('Jsi přihlášený do závodu.');
      });
    });
    root.addEventListener('click', ev => {
      const b = ev.target.closest('[data-do]'); if(!b) return; const k = b.dataset.do;
      if(k === 'more' || k === 'retry') return load();
      if(k === 'want' || k === 'new' || k === 'old'){ wants = true; if(k !== 'want') isNew = k === 'new'; shown = guestHtml(); q('.z-step').innerHTML = shown; q('.z-step input').focus({ preventScroll:true }); return; }
      if(k === 'gpx') return busy(b, myGpx);
      if(k === 'state') return busy(b, async () => { if(await changeState(S.race, b.dataset.to)){ S.race = await api('/api/races/' + raceId); render(); if(R) await load(); } });
      if(k === 'leave') busy(b, async () => { if(await ask({ title:'Odhlásit se ze závodu?', text:'Přihlásit se můžeš zase kdykoli, než závod začne.', yes:'Odhlásit se' })){ await api('/api/races/' + raceId + '/join', null, 'DELETE'); await R.load(); } });
    });
    async function tick(){
      if(!R || !S.race || root.offsetParent === null) return; if(S.ride) R.send();
      try{ const r = await api('/api/races/' + raceId); if(!alive()) return; if(r.state !== S.race.state || r.joined !== S.race.joined) await R.load(); else if(r.entries !== S.race.entries){ S.race.entries = r.entries; render(); } }catch(e){}
      results();
    }
    render(); if(o.closed) q('.z-head').insertAdjacentHTML('beforeend', '<button class="z-sec" type="button" data-do="more">Ukázat výsledky</button>');
    return { root, load, tick, send:() => { if(R) R.send(); }, stop:() => { gone = true; root.remove(); } };
  }
  const drop = () => { panels.forEach(p => p.stop()); panels = []; };
  window.addEventListener('online', () => panels.forEach(p => p.send()));
  setInterval(() => { if(document.visibilityState === 'visible') panels.forEach(p => p.tick()); }, TICK_MS);

  // ---------- záložka Závody ----------
  const root = $('zv-root'); let turn = 0;
  async function show(sub){
    const n = ++turn, [a, b] = String(sub || '').split('/'), raceId = Number(a) || 0;
    root.parentElement.classList.toggle('z-one', !!sub); drop(); await manage.leave();
    if(a === 'novy' || b === 'upravit') return manage(raceId, n);
    root.hidden = false; root.innerHTML = '<p class="k-empty">Načítám…</p>';
    try{
      mod = await api('/api/races/module').catch(() => mod); if(n !== turn) return;
      if(raceId) await one(raceId, n); else await list(n);
    }catch(e){ if(n === turn) root.innerHTML = '<section class="z-card"><p>' + esc(e.message) + '</p><button class="z-sec" type="button" data-zv="retry">Zkusit znovu</button>' + (raceId ? ' <a class="z-sec" href="#zavody">Všechny závody</a>' : '') + '</section>'; }
  }
  async function one(raceId, n){
    const race = await api('/api/races/' + raceId); if(n !== turn) return;
    root.innerHTML = '<a class="z-back" href="#zavody">‹ Všechny závody</a>';
    const p = panel(race, { full:true }); panels = [p]; root.appendChild(p.root); p.load();
  }
  async function list(n){
    const [all, run] = await Promise.all([api('/api/races'), window.CendurRaceRide.current()]); if(n !== turn) return;
    const order = r => r.state === 'open' ? (r.ridden ? 2 : 0) : { draft:1, closed:3, confirmed:4 }[r.state];   // otevřené, chystané, projeté, uzavřené; nejbližší napřed, uzavřené od posledního
    all.sort((a, b) => order(a) - order(b) || (finished(a) ? -1 : 1) * (a.date_from < b.date_from ? -1 : a.date_from > b.date_from ? 1 : 0));
    root.innerHTML = (mod.on ? '' : '<section class="z-card z-run"><p><b>Závody jsou vypnuté.</b> ' + (mod.manage ? 'Vidí je jen moderátoři a admin.' : 'Teď se žádné nepořádají.') + '</p></section>') +
      (run ? '<section class="z-card z-run"><p><b>Máš rozjetý závod ' + esc(run.race.title) + '.</b></p><a class="primary-btn z-big z-link" href="index.html?zavod=' + run.raceId + '">Zpátky na trasu</a></section>' : '') +
      (mod.manage ? '<a class="z-new" href="#zavody/novy"><b>+ Založit závod</b><span>Vidí jen moderátor a admin</span></a>' : '') +
      (mod.admin ? '<p class="z-mod"><span>' + (mod.on ? 'Závody vidí všichni.' : 'Závody jsou skryté.') + '</span><button class="z-sec" type="button" data-zv="' + (mod.on ? 'off' : 'on') + '">' + (mod.on ? 'Vypnout závody na webu' : 'Zapnout závody na webu') + '</button></p>' : '') +
      '<div class="z-list"></div>' + (!all.length && mod.on ? '<p class="k-empty">Zatím tu žádný závod není.</p>' : '');
    let done = 0; panels = all.map(r => panel(r, { closed:finished(r) && ++done > OPEN_DONE }));
    const box = root.querySelector('.z-list'); panels.forEach((p, i) => { box.appendChild(p.root); if(!p.root.querySelector('.z-body').hidden) p.load(); });
  }
  if(root) root.addEventListener('click', ev => {
    const b = ev.target.closest('[data-zv]'); if(!b) return; const k = b.dataset.zv;
    if(k === 'retry') return window.dispatchEvent(new HashChangeEvent('hashchange'));
    busy(b, async () => {
      if(k === 'off' && !await ask({ title:'Vypnout závody?', text:'Záložka Závody i vlaječky v Atlasu zmizí všem kromě moderátorů a admina. Kdo je právě na trase, ten v klidu dojede. Nic se nesmaže a závody můžeš kdykoli zase zapnout.', yes:'Vypnout závody' })) return;
      await api('/api/races/module', { on:k === 'on' }, 'PUT'); try{ sessionStorage.removeItem('cenduroff.zavody'); }catch(e){} toast(k === 'on' ? 'Závody jsou zapnuté.' : 'Závody jsou vypnuté.'); show('');
    });
  });
  // správa závodu se stáhne, až když ji moderátor nebo admin otevře
  let toolP = null;
  async function manage(raceId, n){
    root.hidden = false; root.innerHTML = '<p class="k-empty">Načítám…</p>';
    try{
      mod = await api('/api/races/module'); if(n !== turn) return;
      if(!mod.manage){ root.innerHTML = '<section class="z-card"><p>Závody spravuje jen moderátor a admin.</p><a class="z-sec" href="#zavody">Všechny závody</a></section>'; return; }
      if(!toolP) toolP = (async () => {
        const v = '?v=' + window.CENDUROFF_WEB_VERSION, l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'public/zavod-sprava.css' + v; document.head.appendChild(l);
        const r = await fetch('public/zavod-sprava.html' + v); if(!r.ok) throw new Error('Správu závodů se nepodařilo načíst.');
        const box = document.createElement('div'); box.id = 'zv-sprava'; box.hidden = true; box.innerHTML = await r.text(); root.after(box);
        if(!window.CendurPeople) await new Promise((ok, no) => { const x = document.createElement('script'); x.src = 'public/people.js' + v; x.onload = ok; x.onerror = () => no(new Error('Mapu se nepodařilo načíst.')); document.body.appendChild(x); });
        await new Promise((ok, no) => { const x = document.createElement('script'); x.src = 'public/zavod-sprava.js' + v; x.onload = ok; x.onerror = () => no(new Error('Správu závodů se nepodařilo načíst.')); document.body.appendChild(x); });
      })().catch(e => { toolP = null; throw e; });
      await toolP; if(n !== turn) return;
      root.hidden = true; $('zv-sprava').hidden = false; await window.CendurZavodSprava.open(raceId, mod);
    }catch(e){ if(n !== turn) return; manage.leave(); root.hidden = false; root.innerHTML = '<section class="z-card"><p>' + esc(e.message) + '</p><a class="z-sec" href="#zavody">Všechny závody</a></section>'; }
  }
  manage.leave = async () => { const b = $('zv-sprava'); if(!b || b.hidden) return; b.hidden = true; await window.CendurZavodSprava.leave(); };

  // panel v Atlasu; vrátí objekt se stop()
  async function mount(el, raceId, o){
    mod = await api('/api/races/module').catch(() => mod);
    const race = await api('/api/races/' + raceId), p = panel(race, Object.assign({ atlas:true }, o)); drop(); panels = [p]; el.innerHTML = ''; el.appendChild(p.root); p.load(); return p;
  }
  window.CendurZavody = { show, mount, ask, toast, busy, changeState, download, day, days };
})();
