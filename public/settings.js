// ---------------------------------------------------------------
// CendurOFF – Nastavení účtu (nastaveni.html), v3.2
// ---------------------------------------------------------------
(function(){
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const $ = id => document.getElementById(id);

  function toast(msg, ms){
    const t = $('toast'); t.textContent = msg; t.style.display = 'block';
    clearTimeout(toast._h); toast._h = setTimeout(() => { t.style.display = 'none'; }, ms || 3000);
  }
  async function api(url, options){
    const o = Object.assign({ credentials:'include' }, options);
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    if(t) o.headers = Object.assign({}, o.headers, { Authorization:'Bearer ' + t });
    const res = await fetch(API_URL + url, o);
    let data = null; try{ data = await res.json(); }catch(e){}
    if(!res.ok) throw new Error((data && data.error) || 'Něco se pokazilo.');
    return data;
  }

  // ---------- body (v5.12) ----------
  const SRC = { start:'Startovní kredit', backfill:'Zpětně za aktivity', download:'Stažení tras', slot:'Slot soukromých tras', admin:'Úprava adminem', clawback:'Vrácená odměna',
    earn_route:'Nová trasa', earn_photo:'Fotka', earn_review:'Recenze', earn_place:'Místo', earn_event:'Akce', bonus_rank:'Nová hodnost', bonus_badge:'Nový odznak' };
  // ---------- sloty soukromých tras ----------
  const escH = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
  async function renderSlots(sl, price){
    const box = $('s-slot-list'); if(!box) return;
    let items = sl.routes;   // v5.227: seznam přichází z /api/points/me (jen trasy, které slot opravdu zabírají; záznamy jízd ne)
    if(!items){ items = []; try{ const r = await api('/api/trasy?scope=personal&limit=100&sort=new'); items = (r && r.items) || []; }catch(e){} }
    const n = Math.max(sl.limit, items.length);
    const SHOW = 4, open = box.dataset.all === '1';   // v5.227: napřed 4 řádky, zbytek po „Zobrazit další“
    let h = '';
    for(let i = 0; i < n; i++){
      const r = items[i];
      const hid = !open && i >= SHOW ? ' hidden' : '';
      h += r
        ? '<a class="s-slot"' + hid + ' href="komunita.html#trasy/' + r.id + '"><i>' + (i + 1) + '</i><span>' + escH(r.name) + '</span>' + (r.distance_km ? '<small>' + Math.round(r.distance_km) + ' km</small>' : '') + '</a>'
        : '<div class="s-slot empty"' + hid + '><i>' + (i + 1) + '</i><span>Volný slot</span></div>';
    }
    if(!open && n > SHOW) h += '<button class="s-slot more" id="s-slot-more" type="button"><i>…</i><span>Zobrazit další</span><small>' + (n - SHOW) + '</small></button>';
    h += '<button class="s-slot buy" id="s-slot-buy" type="button"><i>+</i><span>Koupit další slot</span><small>' + price + ' b.</small></button>';
    box.innerHTML = h;
  }
  async function loadPoints(){
    if(!$('s-pts')) return;   // starší uložená verze stránky bez sekce Body
    try{
      const d = await api('/api/points/me');
      if(window.CendurHeader) window.CendurHeader.setPoints(d.balance, d.unlimited);
      $('s-pts').textContent = d.unlimited ? 'Neomezeně' : d.balance + ' b.';
      $('s-pts-note').textContent = d.unlimited ? 'Admin a moderátor stahují zdarma.' : 'Stažení cizí trasy stojí ' + d.price + ' b. Vlastní trasy stahuješ zdarma.';
      renderSlots(d.slots, d.slotPrice);
      const ul = $('s-pts-hist'); ul.innerHTML = '';
      d.history.slice(0, 15).forEach(h => { const li = document.createElement('li'); li.className = 's-row'; li.innerHTML = '<span></span><b></b>'; li.firstChild.textContent = (h.note || SRC[h.source] || h.source) + ' · ' + new Date(h.created_at).toLocaleDateString('cs-CZ'); li.lastChild.textContent = (h.amount > 0 ? '+' : '') + h.amount + ' b.'; ul.appendChild(li); });
      if(!d.history.length){ const li = document.createElement('li'); li.className = 's-row'; li.innerHTML = '<span>Zatím nic.</span>'; ul.appendChild(li); }
    }catch(e){ $('s-pts').textContent = '—'; }
  }
  async function loadWays(){
    const ul = $('s-pts-ways'); if(!ul || !window.CendurHeader) return;
    const c = await window.CendurHeader.ptsRules(); if(!c) return; const b = window.CendurHeader.bodu;
    const row = (k, t) => c[k] > 0 ? '<li class="s-row"><span>' + t.replace(/:?\s*\{p\}/, '') + '</span><b>' + b(c[k]) + '</b></li>' : '';
    ul.innerHTML = '<li class="s-grp">Získáš</li>' +
      row('reward_route', 'Přidání nové veřejné trasy (od ' + (c.reward_route_min_km || 0) + ' km): {p}') + row('reward_photo', 'Přidání fotky k trase: {p}') + row('reward_review', 'Napsání recenze trasy (od 10 slov): {p}') +
      row('reward_place', 'Přidání nového místa: {p}') + row('reward_event', 'Přidání nové akce: {p}') + row('reward_rank', 'Získání nové hodnosti: {p}') + row('reward_badge', 'Získání nového odznaku: {p}') +
      (c.daily_cap > 0 ? '<li class="s-hint">Maximálně ' + b(c.daily_cap) + ' denně (hodnosti a odznaky se nepočítají).</li>' : '') +
      '<li class="s-grp">Utratíš</li>' + row('download_price', 'Stažení cizí trasy: {p}') + row('slot_price', 'Další slot soukromých tras: {p}') + (c.slots_free ? '<li class="s-row"><span>Tras v soukromých trasách zdarma</span><b>' + c.slots_free + '</b></li>' : '');
  }
  document.addEventListener('click', async e => {
    if(e.target && e.target.closest && e.target.closest('#s-slot-more')){ $('s-slot-list').dataset.all = '1'; $('s-slot-list').querySelectorAll('[hidden]').forEach(x => x.hidden = false); e.target.closest('#s-slot-more').remove(); return; }
    if(!e.target || !e.target.closest || !e.target.closest('#s-slot-buy')) return;
    try{ await api('/api/points/slot', { method:'POST' }); toast('Slot přidán.'); loadPoints(); }catch(err){ toast(err.message, 4000); }
  });

  // ---------- záložky: Osobní informace / Nastavení / Admin (v5.236) ----------
  let me = null, canAdmin = false, adminState = '';
  const ALIAS = { odznaky:'s-ach-card', body:'s-body', sloty:'s-slots-card', 'osobni-informace':'osobni' };
  function route(){
    if(me && me.mustChangePassword){ showTab('nastaveni'); return; }
    let h = decodeURIComponent((location.hash || '').replace(/^#/, '')); h = ALIAS[h] || h;
    let tab = 'osobni', scrollId = '';
    if(h === 'osobni' || h === 'nastaveni' || h === 'admin') tab = h;
    else if(h){ const el = document.getElementById(h), p = el && el.closest('.s-panel'); if(p){ tab = p.id.slice(2); scrollId = h; } }
    showTab(tab, scrollId);
  }
  function showTab(tab, scrollId){
    if(tab === 'admin' && !canAdmin) tab = 'osobni';
    document.querySelectorAll('.s-tab').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    document.querySelectorAll('.s-panel').forEach(p => { p.hidden = p.id !== 'p-' + tab; });
    if(tab === 'admin') loadAdmin();
    if(scrollId) setTimeout(() => { const el = $(scrollId); if(el) el.scrollIntoView({ block:'start' }); }, 60);
  }
  function loadScript(src){ return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src + '?v=' + window.CENDUROFF_WEB_VERSION; s.onload = ok; s.onerror = () => fail(new Error('Nepodařilo se načíst ' + src)); document.head.appendChild(s); }); }
  async function loadAdmin(){
    if(adminState) return; adminState = 'loading';
    try{
      const v = '?v=' + window.CENDUROFF_WEB_VERSION;
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'public/admin.css' + v; document.head.appendChild(l);
      const r = await fetch('public/admin-body.html' + v); if(!r.ok) throw new Error('Obsah Adminu se nepodařilo načíst.');
      $('a-main').innerHTML = await r.text();
      await loadScript('public/thumb.js'); await loadScript('public/admin.js'); await loadScript('public/admin-zavod.js');
      adminState = 'ready'; window.CendurAdminInit(me); window.CendurAdminZavod(me);
    }catch(e){ adminState = ''; $('a-msg').textContent = e.message || 'Admin se nepodařilo načíst.'; }
  }
  document.getElementById('s-tabs').addEventListener('click', e => { const b = e.target.closest && e.target.closest('.s-tab'); if(b && location.hash !== '#' + b.dataset.tab) location.hash = b.dataset.tab; else if(b) route(); });
  window.addEventListener('hashchange', route);

  // ---------- účet ----------
  async function boot(){
    let user = null;
    try{ user = await api('/api/auth/me'); }catch(e){}
    if(!user){ location.replace('index.html?next=' + encodeURIComponent('nastaveni.html')); return; }
    document.body.classList.remove('auth-pending');
    if(window.CendurHeader) window.CendurHeader.setUser(user);
    loadPoints(); loadWays();
    $('s-name').textContent = user.displayName;
    $('s-role').textContent = ({ admin:'administrátor', moderator:'moderátor' }[user.role] || 'uživatel') + (user.username && user.username.toLowerCase() !== String(user.displayName).toLowerCase() ? ' · přihlašovací jméno ' + user.username : '');
    me = user; canAdmin = user.role === 'admin' || user.role === 'moderator';
    document.querySelector('.s-tab-adm').hidden = !canAdmin;
    route();
    // v4.60: přihlášen dočasným heslem od admina → rovnou formulář pro nové heslo
    if(user.mustChangePassword){
      showTab('nastaveni');   // v5.249: formulář hesla je v záložce Nastavení – bez přepnutí by zůstal skrytý
      setPw(true);
      $('cp-msg').textContent = 'Přihlásil ses dočasným heslem nebo kódem k závodu. Do „Současné heslo“ ho napiš ještě jednou a nastav si vlastní. Do té doby se ostatní stránky (i zprávy) neotevřou.';
      setTimeout(() => $('s-pw').scrollIntoView({ block:'center' }), 60);
    }
    loadProfile();
  }

  // ---------- plánovač: podklad pro hledání cesty (v4.7) ----------
  const PL_KEY = 'cenduroff.planner.settings';
  function plGet(){ try{ return JSON.parse(localStorage.getItem(PL_KEY) || '{}') || {}; }catch(e){ return {}; } }
  function showEngine(){
    const eng = plGet().engine === 'osm' ? 'osm' : 'mapy';
    document.querySelectorAll('[data-engine]').forEach(b => { const on = b.dataset.engine === eng; b.classList.toggle('primary', on); b.setAttribute('aria-pressed', on); });
    $('s-eng-note').textContent = eng === 'mapy' ? 'Mapy.com – drží se turistických stezek' : 'OpenStreetMap (BRouter) – víc lesních a polních cest';
  }
  document.querySelectorAll('[data-engine]').forEach(b => b.addEventListener('click', () => {
    const st = plGet(); st.engine = b.dataset.engine;
    try{ localStorage.setItem(PL_KEY, JSON.stringify(st)); }catch(e){}
    showEngine(); toast('Plánovač bude hledat cestu podle ' + (st.engine === 'mapy' ? 'Mapy.com' : 'OpenStreetMap') + '.');
  }));
  showEngine();

  // ---------- přiblížení při navigaci (v5.179) ----------
  const NAVZ = { '18':['Blíž (18)', 'asi 230 m před šipkou, pro pomalý technický terén'], '17':['Střední (17)', 'asi 450 m před šipkou'], '16':['Dál (16)', 'asi 900 m před šipkou, malé odbočky splývají'], 'auto':['Automaticky', 'Střední, nad 55 km/h o úroveň dál'] };
  function navzGet(){ let v = null; try{ v = localStorage.getItem('cenduroff.navzoom'); }catch(e){} return NAVZ[v] ? v : '17'; }
  function showNavz(){
    const v = navzGet();
    document.querySelectorAll('[data-navz]').forEach(b => { const on = b.dataset.navz === v; b.classList.toggle('primary', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    $('s-navz-note').textContent = NAVZ[v][0] + ' – ' + NAVZ[v][1];
  }
  document.querySelectorAll('[data-navz]').forEach(b => b.addEventListener('click', () => {
    try{ localStorage.setItem('cenduroff.navzoom', b.dataset.navz); }catch(e){}
    showNavz();
  }));
  showNavz();

  // ---------- profil jezdce (v4.3) ----------
  const R = window.CendurRider;
  function showProfile(p){
    if(!R) return;
    const b = R.badgeFor(p.km);
    $('s-badge-icon').textContent = b.icon;
    $('s-badge-name').textContent = b.name + ' · hodnost ' + b.level + '/' + R.BADGES.length;
    $('s-km').textContent = 'najeto ' + R.fmtKm(p.km);
    $('s-prog-bar').style.width = b.pct + '%';
    $('s-next').textContent = b.next ? 'do hodnosti ' + b.next.icon + ' ' + b.next.name + ' zbývá ' + R.fmtKm(b.toNext) : 'nejvyšší hodnost – klobouk dolů!';
    $('s-badge-list').innerHTML = R.BADGES.map((x, i) => '<li class="' + (p.km >= x.km ? 'got' : '') + '"><span>' + x.icon + '</span> <b>' + x.name + '</b> <small>od ' + R.fmtKm(x.km) + '</small></li>').join('');
  }
  // v4.4: sběratelské odznaky – získané nahoře, u ostatních postup
  function showAchievements(p){
    if(!R || !R.achievements) return;
    const list = R.achievements(p.stats, p.earned).sort((a, b) => (b.got - a.got) || (b.pct - a.pct));
    const got = list.filter(a => a.got).length;
    $('s-ach-count').textContent = got + ' z ' + list.length;
    // v5.229: kompaktní seznam – jeden řádek na odznak, klepnutím se rozbalí popis a postup
    $('s-ach').innerHTML = list.map(a => {
      const st = a.got ? '✓' : (a.parts.length === 1 ? a.parts[0].cur + '/' + a.parts[0].need : Math.round(a.pct) + ' %');
      return '<div class="s-ach-i' + (a.got ? ' got' : '') + '" tabindex="0" role="button" aria-expanded="false">' +
        '<span class="s-ach-ic">' + a.icon + '</span><b>' + a.name + '</b><small>' + a.desc + '</small><em>' + st + '</em>' +
        '<div class="s-ach-more">' + (a.got ? 'Získáno.' : a.parts.map(x => x.cur + '/' + x.need + ' ' + x.label).join(' · ') + '<div class="s-prog"><i style="width:' + a.pct + '%"></i></div>') + '</div></div>';
    }).join('');
  }
  document.addEventListener('click', e => { const r = e.target && e.target.closest && e.target.closest('.s-ach-i'); if(r){ const o = r.classList.toggle('open'); r.setAttribute('aria-expanded', o); } });
  document.addEventListener('keydown', e => { if((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('s-ach-i')){ e.preventDefault(); e.target.click(); } });
  async function loadProfile(){
    try{
      const p = await api('/api/profile');
      $('s-bike').value = p.bike || '';
      showProfile(p); showAchievements(p);
      if(location.hash === '#odznaky') setTimeout(() => { const el = $('s-ach-card'); if(el) el.scrollIntoView({ block:'start' }); }, 50);
    }catch(e){ $('s-km').textContent = 'profil se nepodařilo načíst'; }
  }
  $('s-bike-form').addEventListener('submit', async e => {
    e.preventDefault();
    try{
      const r = await api('/api/profile', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ bike: $('s-bike').value }) });
      $('s-bike').value = r.bike || '';
      toast(r.bike ? 'Motorka uložena: ' + r.bike : 'Motorka smazána.');
    }catch(err){ toast(err.message || 'Uložení se nepovedlo.'); }
  });
  $('s-logout').addEventListener('click', async () => {
    try{ await api('/api/auth/logout', { method:'POST' }); }catch(e){}
    try{ localStorage.removeItem('cenduroff.token'); }catch(e){}
    location.href = 'index.html';
  });

  // ---------- zvuky ----------
  const S = window.CendurSound;
  function renderSnd(){
    const on = S ? S.enabled() : true;
    $('s-snd').setAttribute('aria-checked', on ? 'true' : 'false');
    $('s-snd-note').textContent = !on ? 'vypnuto – navigace je potichu'
      : (S && !S.hasVoice() ? 'jemný zvuk, gong a bzučák (tenhle telefon nemá český hlas)' : 'jemný zvuk před instrukcí, gong při vyjetí z trasy, bzučák u nebezpečí, hlas telefonu');
  }
  $('s-snd').addEventListener('click', () => {
    if(!S) return;
    const on = !S.enabled();
    S.setEnabled(on);
    renderSnd();
    if(on) S.announce('gong', 'Zvuky jsou zapnuté.');
  });
  const TEST_TEXT = { gentle: 'Za devadesát metrů ostře vpravo.', buzzer: 'Za sto metrů vlevo, nebezpečí.', gong: 'Jsi mimo trasu.' };
  document.querySelectorAll('[data-test]').forEach(b => b.addEventListener('click', () => {
    if(!S) return;
    if(!S.enabled()){ toast('Zvuky jsou vypnuté – zapni je přepínačem nahoře.'); return; }
    S.announce(b.dataset.test, TEST_TEXT[b.dataset.test]);
  }));
  // české hlasy se v prohlížeči načítají se zpožděním
  if('speechSynthesis' in window){ try{ speechSynthesis.onvoiceschanged = renderSnd; }catch(e){} }
  renderSnd();
  setTimeout(renderSnd, 1500);

  // ---------- přezdívka ----------
  const nform = $('s-nick');
  function setNick(open){
    nform.hidden = !open;
    $('s-nick-open').hidden = open;
    $('s-nick-open').setAttribute('aria-expanded', open ? 'true' : 'false');
    if(open){ nform.reset(); $('cn-msg').textContent = ''; $('cn-msg').className = 's-msg'; $('cn-nick').value = $('s-name').textContent; $('cn-nick').focus(); $('cn-nick').select(); }
  }
  $('s-nick-open').addEventListener('click', () => setNick(true));
  $('s-nick-cancel').addEventListener('click', () => setNick(false));
  nform.addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('cn-msg'), nick = $('cn-nick').value.trim().replace(/\s+/g, ' ');
    msg.className = 's-msg';
    if(nick.length < 2){ msg.textContent = 'Přezdívka musí mít aspoň 2 znaky.'; return; }
    msg.textContent = 'Ukládám…';
    try{
      const d = await api('/api/auth/change-nick', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ displayName: nick }) });
      $('s-name').textContent = d.displayName;
      msg.className = 's-msg ok'; msg.textContent = 'Přezdívka byla změněna.';
      setTimeout(() => setNick(false), 1200);
    }catch(err){ msg.textContent = err.message || 'Přezdívku se nepodařilo změnit.'; }
  });

  // ---------- heslo ----------
  const form = $('s-pw');
  function setPw(open){
    form.hidden = !open;
    $('s-pw-open').hidden = open;
    $('s-pw-open').setAttribute('aria-expanded', open ? 'true' : 'false');
    if(open){ form.reset(); $('cp-msg').textContent = ''; $('cp-msg').className = 's-msg'; $('cp-current').focus(); }
  }
  $('s-pw-open').addEventListener('click', () => setPw(true));
  $('s-pw-cancel').addEventListener('click', () => setPw(false));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('cp-msg');
    const cur = $('cp-current').value, next = $('cp-new').value, conf = $('cp-confirm').value;
    msg.className = 's-msg';
    if(next.length < 4){ msg.textContent = 'Nové heslo musí mít alespoň 4 znaky.'; return; }
    if(next !== conf){ msg.textContent = 'Nová hesla se neshodují.'; return; }
    msg.textContent = 'Ukládám…';
    try{
      const done = await api('/api/auth/change-password', { method:'POST', headers:{ 'Content-Type':'application/json' },
        body: JSON.stringify({ currentPassword: cur, newPassword: next }) });
      if(done.token) try{ localStorage.setItem('cenduroff.token', done.token); }catch(e){}   // první vlastní heslo odhlásilo starší přihlášení, server poslal nové
      msg.className = 's-msg ok'; msg.textContent = 'Heslo bylo změněno.';
      if(me) me.mustChangePassword = false;   // v5.249: dál už jde normálně přepínat záložky
      let back = null; try{ back = done.token && sessionStorage.getItem('cenduroff.afterPw'); sessionStorage.removeItem('cenduroff.afterPw'); }catch(e){}
      if(back && /^zavod\.html(\?id=\d+)?$/.test(back)){ setTimeout(() => location.replace(back), 900); return; }   // závodník s kódem pokračuje k závodu
      setTimeout(() => setPw(false), 1200);
    }catch(err){ msg.textContent = err.message || 'Heslo se nepodařilo změnit.'; }
  });

  // ---------- aplikace ----------
  let ver = 'web ' + (window.CENDUROFF_WEB_VERSION || '3.2');
  try{ if(window.CendurApp && window.CendurApp.version) ver += ' · aplikace pro Android ' + window.CendurApp.version(); }catch(e){}
  $('s-ver').textContent = ver;

  boot();
})();
