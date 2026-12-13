// ---------------------------------------------------------------
// CendurOFF – Komunita (komunita.html), v4.62: TOP uživatelé a TOP trasy
// Data: /api/community/users a /api/community/routes (veřejné)
// ---------------------------------------------------------------
(function(){
  const API = () => window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const R = window.CendurRider;
  const lk = t => (window.CendurHeader && window.CendurHeader.linkify) ? window.CendurHeader.linkify(t) : esc(t);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const num = n => (Number(n) || 0).toLocaleString('cs-CZ');
  let me = null, meId = null;
  const roleTag = r => ({ admin:' (admin)', moderator:' (moderátor)', reporter:' (reporter)' }[r] || '');
  const isMod = () => !!(me && (me.role === 'admin' || me.role === 'moderator'));

  async function api(path){
    const o = { credentials:'include' };
    try{ const t = localStorage.getItem('cenduroff.token'); if(t) o.headers = { Authorization:'Bearer ' + t }; }catch(e){}
    const res = await fetch(API() + path, o);
    let data = null; try{ data = await res.json(); }catch(e){}
    if(!res.ok){ const err = new Error((data && data.error) || 'Něco se pokazilo.'); err.status = res.status; throw err; }
    return data;
  }
  function fail(box, e){ box.innerHTML = '<p class="k-empty">' + esc(e.message) + '</p>'; }

  // ---------- TOP uživatelé ----------
  function renderUsers(list){
    const box = document.getElementById('k-users-box');
    const rows = list.map(u => {
      const st = u.stats || {};
      const rank = R ? R.badgeFor(st.km) : null;
      const ach = R ? R.achievements(st, u.earned).filter(a => a.got) : [];
      return { id:u.id, nick:u.nick, tag:roleTag(u.role), km:Number(st.km) || 0, ridden:st.ridden || 0, own:st.ownRoutes || 0, rank, ach };
    }).sort((a, b) => (b.km - a.km) || (b.ach.length - a.ach.length) || String(a.nick).localeCompare(String(b.nick), 'cs'));
    if(!rows.length){ box.innerHTML = '<p class="k-empty">Zatím tu nikdo není.</p>'; return; }
    rows.length = Math.min(rows.length, 10);
    box.innerHTML = '<table class="k-t"><thead><tr><th class="num">#</th><th>Nick</th><th class="num">Najeto</th><th>Hodnost</th><th>Odznaky</th><th class="num">Projeté trasy</th><th class="num">Přidané trasy</th></tr></thead><tbody>' +
      rows.map((u, i) => '<tr class="' + (i === 0 ? 'top1 ' : '') + (u.id === meId ? 'me' : '') + '"><td class="pos num">' + (i + 1) + '.</td><td class="nick">' + esc(u.nick) + esc(u.tag) + '</td>' +
        '<td class="num big">' + (R ? R.fmtKm(u.km) : num(u.km) + ' km') + '</td>' +
        '<td>' + (u.rank ? u.rank.icon + ' ' + esc(u.rank.name) : '') + '</td>' +
        '<td class="k-ach">' + (u.ach.length ? u.ach.map(a => '<span title="' + esc(a.name) + '">' + a.icon + '</span>').join('') : '—') + '</td>' +
        '<td class="num">' + num(u.ridden) + '</td><td class="num">' + num(u.own) + '</td></tr>').join('') +
      '</tbody></table>';
  }

  // ---------- TOP trasy ----------
  const TYPE = { transport:'Transport', cenduro:'Cenduro', offroad:'Offroad' };
  function renderRoutes(list){
    const box = document.getElementById('k-routes-box');
    const rows = list.slice().sort((a, b) => ((b.rides || 0) - (a.rides || 0)) || ((b.stars || 0) - (a.stars || 0))).slice(0, 10);
    if(!rows.length){ box.innerHTML = '<p class="k-empty">Zatím tu nejsou žádné trasy.</p>'; return; }
    box.innerHTML = '<table class="k-t"><thead><tr><th class="num">#</th><th>Trasa</th><th>Autor</th><th>Typ</th><th class="num">Délka</th><th class="num">Projetí</th><th class="num">Jezdců</th><th class="num">Hodnocení</th></tr></thead><tbody>' +
      rows.map((r, i) => '<tr class="' + (i === 0 ? 'top1' : '') + '"><td class="pos num">' + (i + 1) + '.</td><td class="rname"><a href="index.html?atlas=1&trasa=' + encodeURIComponent(r.id) + '">' + esc(r.name) + '</a></td>' +
        '<td>' + esc(r.author) + '</td><td>' + esc(TYPE[r.route_type] || '') + '</td><td class="num">' + num(Math.round((r.distance_km || 0) * 10) / 10) + ' km</td>' +
        '<td class="num big">' + num(r.rides) + '</td><td class="num">' + num(r.riders) + '</td>' +
        '<td class="num">' + (r.votes ? '★ ' + String(r.stars).replace('.', ',') + ' <small>(' + r.votes + ')</small>' : '—') + '</td></tr>').join('') +
      '</tbody></table>';
  }

  async function load(){
    const ub = document.getElementById('k-users-box'), rb = document.getElementById('k-routes-box');
    try{ me = await api('/api/auth/me'); meId = me && me.id; }catch(e){ me = null; /* nepřihlášený – žebříčky vidí také */ }
    showTab();
    api('/api/community/users').then(renderUsers).catch(e => fail(ub, e));
    api('/api/community/routes').then(renderRoutes).catch(e => fail(rb, e));
  }

  // ---------- záložky (podružné menu) ----------
  const tabs = Array.from(document.querySelectorAll('.k-tab[data-tab]'));
  const panels = Array.from(document.querySelectorAll('.k-panel'));
  let curTab = null, loaded = false;
  function askLogin(){
    const go = () => { location.href = 'index.html?next=' + encodeURIComponent('komunita.html'); };
    if(window.CendurHeader && window.CendurHeader.ask) window.CendurHeader.ask({ title:'Chat je pro přihlášené', msg:'Do chatu se dostanou jen přihlášení členové.', yes:{ label:'Přihlásit se', fn:go } });
    else go();
  }
  function showTab(){
    let id = (location.hash || '').slice(1), sub = '';
    if(id.indexOf('napoveda-') === 0){ sub = id.slice(9); id = 'napoveda'; }   // #napoveda-<oddíl> otevře konkrétní část nápovědy
    if(!tabs.some(t => t.dataset.tab === id)) id = tabs[0].dataset.tab;
    // chat je jen pro přihlášené – nepřihlášený ho neotevře (server ho stejně nepustí)
    if(id === 'chat' && loaded && !me){ askLogin(); id = curTab && curTab !== 'chat' ? curTab : tabs[0].dataset.tab; try{ history.replaceState(null, '', '#' + id); }catch(e){} }
    if(id === 'chat' && !loaded) id = tabs[0].dataset.tab;   // než se ví, kdo je přihlášený
    curTab = id;
    tabs.forEach(t => { const on = t.dataset.tab === id; t.classList.toggle('active', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); if(on) t.scrollIntoView({ block:'nearest', inline:'center' }); });
    panels.forEach(p => { p.hidden = p.id !== id; });
    chatActive(id === 'chat' && !!me);
    if(loaded && (id === 'aktuality' || id === 'fotoreporty')) openPosts(id);
    if(loaded && id === 'srazy') openEvents();
    if(loaded && id === 'mista') openPlaces();
    if(loaded && id === 'recenze') openReviews();
    if(id === 'merch') openMerch();
    if(id === 'napoveda') openHelp(sub);
  }
  // nápověda se stáhne až při prvním otevření záložky
  let helpP = null;
  function openHelp(sub){
    const box = document.querySelector('#napoveda .f-body');
    if(!helpP){
      const cur = document.querySelector('script[src*="komunita.js"]');
      const v = cur && cur.src.indexOf('?') > -1 ? cur.src.slice(cur.src.indexOf('?')) : '';
      helpP = fetch('public/faq-body.html' + v).then(r => { if(!r.ok) throw 0; return r.text(); }).then(t => { box.innerHTML = t; box.querySelectorAll('details').forEach(d => { d.open = false; }); })
        .catch(() => { helpP = null; box.innerHTML = '<p class="k-empty">Nápovědu se nepodařilo načíst. Zkus to prosím znovu.</p>'; });
    }
    helpP.then(() => {
      if(!sub) return;
      const el = document.getElementById('faq-' + sub); if(!el) return;
      const d = el.tagName === 'DETAILS' ? el : el.querySelector('details');
      if(d){ d.open = true; const p = d.parentElement.closest('details'); if(p) p.open = true; }
      el.scrollIntoView();
    });
  }
  // merch se načte (skripty i data ze serveru) až při prvním otevření záložky
  let merchOn = false;
  function openMerch(){
    if(!merchOn){
      merchOn = true;
      const cur = document.querySelector('script[src*="komunita.js"]');
      const v = cur && cur.src.indexOf('?') > -1 ? cur.src.slice(cur.src.indexOf('?')) : '';
      const load = src => new Promise(res => { const s = document.createElement('script'); s.src = src + v; s.onload = s.onerror = res; document.body.appendChild(s); });
      load('public/merch-gallery.js').then(() => load('public/merch.js'));
    }
    // galerie v dosud skryté záložce neznaly svoji šířku
    setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
  }
  window.addEventListener('hashchange', showTab);

  // ---------- chat ----------
  const msgsEl = document.getElementById('k-msgs'), textEl = document.getElementById('k-text'), errEl = document.getElementById('k-err');
  let lastId = 0, timer = 0, chatLoaded = false, sending = false;
  const pad = n => String(n).padStart(2, '0');
  function fmtTime(iso){
    const d = new Date(iso), now = new Date();
    const hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    return d.toDateString() === now.toDateString() ? hm : d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + hm;
  }
  function msgEl(m){
    const row = document.createElement('div');
    row.className = 'k-msg' + (m.user_id === meId ? ' mine' : ''); row.dataset.id = m.id;
    const head = document.createElement('div'); head.className = 'k-mh';
    const nick = document.createElement('b'); nick.textContent = (m.nick || 'smazaný účet') + roleTag(m.role);
    const time = document.createElement('span'); time.textContent = fmtTime(m.created_at);
    head.appendChild(nick); head.appendChild(time);
    if(m.user_id === meId || isMod()){
      const del = document.createElement('button'); del.type = 'button'; del.className = 'k-del'; del.textContent = 'Smazat'; del.dataset.del = m.id; head.appendChild(del);
    }
    const body = document.createElement('div'); body.className = 'k-mt'; body.innerHTML = lk(m.text);
    row.appendChild(head); row.appendChild(body);
    return row;
  }
  function addMessages(list, first){
    if(first) msgsEl.innerHTML = '';
    if(!list.length){ if(first) msgsEl.innerHTML = '<p class="k-empty">Zatím tu nikdo nenapsal. Začni první.</p>'; return; }
    const near = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 80;
    const empty = msgsEl.querySelector('.k-empty'); if(empty) empty.remove();
    list.forEach(m => { if(!msgsEl.querySelector('[data-id="' + m.id + '"]')){ msgsEl.appendChild(msgEl(m)); } if(m.id > lastId) lastId = m.id; });
    if(first || near) msgsEl.scrollTop = msgsEl.scrollHeight;
  }
  async function poll(){
    if(document.hidden || !me) return;
    try{
      const list = await api('/api/chat' + (lastId ? '?after=' + lastId : ''));
      addMessages(list, !chatLoaded); chatLoaded = true; errEl.textContent = '';
    }catch(e){ if(!chatLoaded) msgsEl.innerHTML = '<p class="k-empty">' + esc(e.message) + '</p>'; }
  }
  // zprávy se načtou při otevření a pak každých 20 s, jen když je chat vidět (šetří data i baterii)
  function chatActive(on){
    clearInterval(timer); timer = 0;
    if(!on) return;
    poll();
    timer = setInterval(poll, 20000);
  }
  document.addEventListener('visibilitychange', () => { if(!document.hidden && timer) poll(); });
  document.getElementById('k-send').addEventListener('submit', async e => {
    e.preventDefault();
    const text = textEl.value.trim();
    if(!text || sending) return;
    sending = true; errEl.textContent = '';
    try{
      const o = { method:'POST', credentials:'include', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ text }) };
      try{ const t = localStorage.getItem('cenduroff.token'); if(t) o.headers.Authorization = 'Bearer ' + t; }catch(e2){}
      const res = await fetch(API() + '/api/chat', o);
      const data = await res.json().catch(() => null);
      if(!res.ok) throw new Error((data && data.error) || 'Zprávu se nepodařilo odeslat.');
      textEl.value = ''; textEl.style.height = '';
      addMessages([data], false); msgsEl.scrollTop = msgsEl.scrollHeight;
    }catch(err){ errEl.textContent = err.message; }
    finally{ sending = false; textEl.focus(); }
  });
  textEl.addEventListener('keydown', e => { if(e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); document.getElementById('k-send').requestSubmit(); } });
  textEl.addEventListener('input', () => { textEl.style.height = 'auto'; textEl.style.height = Math.min(textEl.scrollHeight, 140) + 'px'; });
  msgsEl.addEventListener('click', async e => {
    const b = e.target.closest('[data-del]'); if(!b) return;
    try{
      const o = { method:'DELETE', credentials:'include', headers:{} };
      try{ const t = localStorage.getItem('cenduroff.token'); if(t) o.headers.Authorization = 'Bearer ' + t; }catch(e2){}
      const res = await fetch(API() + '/api/chat/' + encodeURIComponent(b.dataset.del), o);
      if(!res.ok){ const d = await res.json().catch(() => null); throw new Error((d && d.error) || 'Smazání se nepovedlo.'); }
      const row = msgsEl.querySelector('[data-id="' + b.dataset.del + '"]'); if(row) row.remove();
    }catch(err){ errEl.textContent = err.message; }
  });


  // ---------- články: Aktuality a Články (v4.64) ----------
  const MAXP = { aktuality:4, fotoreporty:12 };
  const posts = {};   // kind -> { loaded, oldest, more, perm, files:[dataURL], editId }
  const MONTHS = ['ledna','února','března','dubna','května','června','července','srpna','září','října','listopadu','prosince'];
  function fmtDate(iso){ const d = new Date(iso); return d.getDate() + '. ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }
  async function send(method, path, body){
    const o = { method, credentials:'include', headers:{ 'Content-Type':'application/json' } };
    try{ const t = localStorage.getItem('cenduroff.token'); if(t) o.headers.Authorization = 'Bearer ' + t; }catch(e){}
    if(body) o.body = JSON.stringify(body);
    const res = await fetch(API() + path, o);
    const data = await res.json().catch(() => null);
    if(!res.ok) throw new Error((data && data.error) || 'Něco se pokazilo.');
    return data;
  }
  // společný souhrn karty (náhled + řádky), podrobnosti se rozbalí klepnutím – stejně u článků, míst i akcí
  const cPlural = n => n === 0 ? 'Bez komentářů' : n + (n === 1 ? ' komentář' : n < 5 ? ' komentáře' : ' komentářů');
  function cardSum(thumbSrc, phHtml, title, rows, excerpt){
    const sum = document.createElement('div'); sum.className = 'k-ni k-esum'; sum.setAttribute('role', 'button'); sum.tabIndex = 0; sum.setAttribute('aria-expanded', 'false');
    const th = document.createElement('span'); th.className = 'k-nth';
    if(thumbSrc){ const im = document.createElement('img'); im.loading = 'lazy'; im.decoding = 'async'; im.alt = ''; im.src = thumbSrc; th.appendChild(im); }
    else{ th.classList.add('ph'); th.innerHTML = phHtml; }
    const tx = document.createElement('span'); tx.className = 'k-nt';
    const h = document.createElement('b'); h.textContent = title; tx.appendChild(h);
    rows.forEach(r => {
      const l = document.createElement('span'); l.className = 'k-nl';
      if(r[0]){ l.appendChild(document.createTextNode(r[0] + ': ')); const v = document.createElement('strong'); v.textContent = r[1]; if(r[2]) v.className = r[2]; l.appendChild(v); }
      else{ l.textContent = r[1]; if(r[2]) l.classList.add(r[2]); }   // řádek bez popisku
      tx.appendChild(l);
    });
    if(excerpt){ const x = document.createElement('span'); x.className = 'k-nx'; x.textContent = excerpt; tx.appendChild(x); }
    sum.appendChild(th); sum.appendChild(tx);
    return sum;
  }
  function collapseCard(art, sum){
    const det = document.createElement('div'); det.className = 'k-edet'; det.hidden = true;
    while(art.firstChild) det.appendChild(art.firstChild);
    art.appendChild(sum); art.appendChild(det);
    return art;
  }
  function toggleCard(art){
    const det = art.querySelector(':scope > .k-edet'), on = det.hidden;
    det.hidden = !on; art.classList.toggle('open', on);
    art.querySelector(':scope > .k-esum').setAttribute('aria-expanded', on ? 'true' : 'false');
  }
  document.addEventListener('keydown', e => { const s = e.target.closest && e.target.closest('.k-esum'); if(s && (e.key === 'Enter' || e.key === ' ') && !s.parentNode.classList.contains('k-event')){ e.preventDefault(); s.click(); } });
  // v5.10: náhled trasy z uložených bodů (čistá čára, žádná mapa ani stahování navíc) – pro automatické novinky o nových trasách
  function routeSvg(prev){
    if(!prev || !prev.d) return '';
    const pad = 9, S = Math.max(prev.w, prev.h) + pad * 2, ox = (S - prev.w) / 2, oy = (S - prev.h) / 2;
    const pts = prev.d.split(' ').map(q => q.split(',').map(Number)).map(q => [(q[0] + ox).toFixed(1), (q[1] + oy).toFixed(1)]);
    if(pts.length < 2) return '';
    const a = pts[0], b = pts[pts.length - 1];
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + S.toFixed(1) + ' ' + S.toFixed(1) + '"><rect width="100%" height="100%" fill="#e7eddc"/>' +
      '<polyline points="' + pts.map(q => q.join(',')).join(' ') + '" fill="none" stroke="#fff" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<polyline points="' + pts.map(q => q.join(',')).join(' ') + '" fill="none" stroke="#c4561a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + a[0] + '" cy="' + a[1] + '" r="4.4" fill="#2f7d32" stroke="#fff" stroke-width="1.6"/><circle cx="' + b[0] + '" cy="' + b[1] + '" r="4.4" fill="#b3261e" stroke="#fff" stroke-width="1.6"/></svg>';
  }
  const routeSvgUri = prev => { const v = routeSvg(prev); return v ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(v) : ''; };
  function postEl(kind, p){
    const art = document.createElement('article'); art.className = 'k-post'; art.dataset.id = p.id; art.dataset.photos = JSON.stringify(p.photos || []);
    art.dataset.title = p.title;
    const meta = document.createElement('div'); meta.className = 'k-pmeta';
    meta.textContent = (p.nick || 'smazaný účet') + roleTag(p.role) + ' · ' + fmtDate(p.created_at) + (p.updated_at ? ' · upraveno' : '');
    if(me && (isMod() || p.user_id === meId)){
      const ed = document.createElement('button'); ed.type = 'button'; ed.className = 'k-del k-edit'; ed.textContent = 'Upravit'; ed.dataset.edit = p.id;
      const del = document.createElement('button'); del.type = 'button'; del.className = 'k-del'; del.textContent = 'Smazat'; del.dataset.delpost = p.id;
      meta.appendChild(ed); meta.appendChild(del);
    }
    art.appendChild(meta);
    const t = document.createElement('div'); t.className = 'k-ptext'; t.innerHTML = lk(p.text); art.appendChild(t);
    if(p.photos && p.photos.length){
      const g = document.createElement('div'); g.className = 'k-pgal' + (p.photos.length === 1 ? ' one' : '');
      p.photos.forEach(id => {
        const a = document.createElement('a'); a.href = API() + '/api/posts/photo/' + id; a.className = 'k-ph'; a.dataset.photo = '1';
        const im = document.createElement('img'); im.loading = 'lazy'; im.decoding = 'async'; im.alt = p.title; im.src = a.href;
        a.appendChild(im); g.appendChild(a);
      });
      art.appendChild(g);
    }
    const rUri = p.route_id && p.meta ? routeSvgUri(p.meta.prev) : '';
    if(p.route_id){
      const rl = document.createElement('a'); rl.className = 'k-rlink'; rl.href = 'index.html?trasa=' + p.route_id;
      if(rUri){ const im = document.createElement('img'); im.alt = 'Náhled trasy'; im.src = rUri; rl.appendChild(im); }
      const tx = document.createElement('span'); tx.textContent = 'Zobrazit trasu v Atlasu'; rl.appendChild(tx);
      art.appendChild(rl);
    }
    const cb = document.createElement('button'); cb.type = 'button'; cb.className = 'k-cbtn'; cb.dataset.comments = p.id;
    cb.textContent = 'Komentáře (' + (p.comments || 0) + ')';
    art.appendChild(cb);
    const cs = document.createElement('div'); cs.className = 'k-comments'; cs.hidden = true; art.appendChild(cs);
    const d = new Date(p.created_at);
    const rm = p.route_id && p.meta ? p.meta : null;
    const sum = cardSum(p.photos && p.photos.length ? API() + '/api/posts/photo/' + p.photos[0] : rUri, '<b>' + d.getDate() + '</b><small>' + MON[d.getMonth()] + '</small>', p.title,
      [['', d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear()],
       ...(rm ? [['', String(rm.km).replace('.', ',') + ' km' + (rm.sot != null ? ' · šotolina ' + rm.sot + ' %' : '')]] : []),
       ['', cPlural(p.comments || 0), 'k-ccnt']],
      String(p.text || '').replace(/\s+/g, ' ').slice(0, 140));
    return collapseCard(art, sum);
  }
  // komentáře se načtou až po rozkliknutí (šetří data)
  function commentEl(c){
    const row = document.createElement('div'); row.className = 'k-cm'; row.dataset.cid = c.id;
    const head = document.createElement('div'); head.className = 'k-mh';
    const nick = document.createElement('b'); nick.textContent = (c.nick || 'smazaný účet') + roleTag(c.role);
    const time = document.createElement('span'); time.textContent = fmtTime(c.created_at);
    head.appendChild(nick); head.appendChild(time);
    if(c.user_id === meId || isMod()){ const del = document.createElement('button'); del.type = 'button'; del.className = 'k-del'; del.textContent = 'Smazat'; del.dataset.delcm = c.id; head.appendChild(del); }
    const t = document.createElement('div'); t.className = 'k-mt'; t.innerHTML = lk(c.text);
    row.appendChild(head); row.appendChild(t);
    return row;
  }
  function setCount(art, n){ const b = art.querySelector('.k-cbtn'); if(b) b.textContent = 'Komentáře (' + n + ')'; const c = art.querySelector('.k-ccnt'); if(c) c.textContent = cPlural(n); }
  async function toggleComments(art, path){
    const box = art.querySelector('.k-comments');
    if(!box.hidden){ box.hidden = true; return; }
    box.hidden = false;
    if(box.dataset.loaded) return;
    box.innerHTML = '<p class="k-empty">Načítám…</p>';
    try{
      const list = await api(path || ('/api/posts/' + art.dataset.id + '/comments'));
      box.innerHTML = '';
      const lst = document.createElement('div'); lst.className = 'k-clist';
      list.forEach(c => lst.appendChild(commentEl(c)));
      if(!list.length) lst.innerHTML = '<p class="k-empty">Zatím bez komentářů.</p>';
      box.appendChild(lst);
      if(me){
        const f = document.createElement('form'); f.className = 'k-cform';
        f.innerHTML = '<textarea class="k-in" rows="2" maxlength="1000" placeholder="Napiš komentář…" aria-label="Komentář" required></textarea><button class="k-btn" type="submit">Odeslat</button><div class="k-err" role="alert"></div>';
        box.appendChild(f);
      }else{
        const a = document.createElement('p'); a.className = 'k-note'; a.innerHTML = '<a href="index.html?next=komunita.html">Přihlas se</a>, pokud chceš komentovat.'; box.appendChild(a);
      }
      box.dataset.loaded = '1';
    }catch(e){ box.innerHTML = '<p class="k-empty">' + esc(e.message) + '</p>'; }
  }
  async function loadPosts(kind, more){
    const st = posts[kind], box = document.getElementById('k-posts-' + kind), btn = document.getElementById('k-more-' + kind);
    try{
      const d = await api('/api/posts?kind=' + kind + (more && st.oldest ? '&before=' + st.oldest : ''));
      if(!more) box.innerHTML = '';
      d.posts.forEach(p => { box.appendChild(postEl(kind, p)); st.oldest = p.id; });
      if(!box.children.length) box.innerHTML = '<p class="k-empty">Zatím tu nic není.</p>';
      btn.hidden = !d.more;
    }catch(e){ if(!more) fail(box, e); }
  }
  async function openPosts(kind){
    if(!posts[kind]) posts[kind] = { files:[], old:[], oldest:0, editId:0 };
    const st = posts[kind];
    if(!st.loaded){
      st.loaded = true;
      loadPosts(kind, false);
      if(me){ try{ const perm = await api('/api/posts/perm'); st.perm = !!perm[kind]; }catch(e){ st.perm = false; } }
      document.getElementById('k-bar-' + kind).hidden = !st.perm;
    }
  }
  // zmenšení fotky v prohlížeči (max 1600 px, JPEG) – šetří data i místo na serveru
  async function shrink(file){
    const bmp = await createImageBitmap(file).catch(() => null);
    if(!bmp) throw new Error('Soubor ' + file.name + ' nejde otevřít jako obrázek.');
    const sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    if(bmp.close) bmp.close();
    let q = 0.82, url = c.toDataURL('image/jpeg', q);
    while(url.length > 1900000 && q > 0.4){ q -= 0.1; url = c.toDataURL('image/jpeg', q); }
    return url;
  }
  function drawThumbs(kind){
    const f = document.getElementById('k-form-' + kind), st = posts[kind];
    const th = f.querySelector('.k-thumbs'); th.innerHTML = '';
    st.old.forEach((id, i) => {
      const w = document.createElement('div'); w.className = 'k-th';
      const im = document.createElement('img'); im.src = API() + '/api/posts/photo/' + id; im.alt = '';
      const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.dataset.rmold = i; x.setAttribute('aria-label', 'Odebrat fotku');
      w.appendChild(im); w.appendChild(x); th.appendChild(w);
    });
    st.files.forEach((u, i) => {
      const w = document.createElement('div'); w.className = 'k-th';
      const im = document.createElement('img'); im.src = u; im.alt = '';
      const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.dataset.rm = i; x.setAttribute('aria-label', 'Odebrat fotku');
      w.appendChild(im); w.appendChild(x); th.appendChild(w);
    });
    const n = st.old.length + st.files.length;
    f.querySelector('.k-fhint').textContent = n ? n + ' / ' + MAXP[kind] : 'Nejvýš ' + MAXP[kind] + ' fotek';
  }
  function closeForm(kind){
    const f = document.getElementById('k-form-' + kind), st = posts[kind];
    f.hidden = true; f.reset(); st.files = []; st.old = []; st.editId = 0; f.querySelector('.k-err').textContent = '';
    f.querySelector('.k-files').hidden = false; f.querySelector('button[type=submit]').textContent = 'Publikovat';
    drawThumbs(kind);
  }
  ['aktuality', 'fotoreporty'].forEach(kind => {
    const f = document.getElementById('k-form-' + kind), box = document.getElementById('k-posts-' + kind);
    document.getElementById('k-more-' + kind).addEventListener('click', () => loadPosts(kind, true));
    document.querySelector('[data-new="' + kind + '"]').addEventListener('click', () => { closeForm(kind); f.hidden = false; drawThumbs(kind); f.title.focus(); });
    f.querySelector('[data-cancel]').addEventListener('click', () => closeForm(kind));
    f.photos.addEventListener('change', async () => {
      const st = posts[kind], err = f.querySelector('.k-err'); err.textContent = '';
      const list = Array.from(f.photos.files); f.photos.value = '';
      for(const file of list){
        if(st.old.length + st.files.length >= MAXP[kind]){ err.textContent = 'Nejvýš ' + MAXP[kind] + ' fotek.'; break; }
        try{ st.files.push(await shrink(file)); }catch(e){ err.textContent = e.message; }
      }
      drawThumbs(kind);
    });
    f.querySelector('.k-thumbs').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if(!b) return; posts[kind].files.splice(Number(b.dataset.rm), 1); drawThumbs(kind); });
    f.querySelector('.k-thumbs').addEventListener('click', e => { const b = e.target.closest('[data-rmold]'); if(!b) return; posts[kind].old.splice(Number(b.dataset.rmold), 1); drawThumbs(kind); });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const st = posts[kind], err = f.querySelector('.k-err'), btn = f.querySelector('button[type=submit]');
      err.textContent = ''; btn.disabled = true;
      try{
        if(st.editId) await send('PUT', '/api/posts/' + st.editId, { title:f.title.value, text:f.text.value, keep:st.old, photos:st.files });
        else await send('POST', '/api/posts', { kind, title:f.title.value, text:f.text.value, photos:st.files });
        closeForm(kind); st.oldest = 0; await loadPosts(kind, false);
      }catch(e2){ err.textContent = e2.message; }
      finally{ btn.disabled = false; }
    });
    box.addEventListener('submit', async e => {
      const f = e.target.closest('.k-cform'); if(!f) return;
      e.preventDefault();
      const art = f.closest('.k-post'), ta = f.querySelector('textarea'), err = f.querySelector('.k-err'), btn = f.querySelector('button');
      if(!ta.value.trim()) return;
      err.textContent = ''; btn.disabled = true;
      try{
        const c = await send('POST', '/api/posts/' + art.dataset.id + '/comments', { text:ta.value });
        const lst = art.querySelector('.k-clist'); const em = lst.querySelector('.k-empty'); if(em) em.remove();
        lst.appendChild(commentEl(c)); ta.value = ''; setCount(art, lst.querySelectorAll('.k-cm').length);
      }catch(e2){ err.textContent = e2.message; }
      finally{ btn.disabled = false; }
    });
    box.addEventListener('click', async e => {
      const st = posts[kind];
      const sm = e.target.closest('.k-esum'); if(sm){ toggleCard(sm.parentNode); return; }
      const cb = e.target.closest('[data-comments]');
      if(cb){ toggleComments(cb.closest('.k-post')); return; }
      const dc = e.target.closest('[data-delcm]');
      if(dc){
        try{
          await send('DELETE', '/api/posts/comments/' + dc.dataset.delcm);
          const art = dc.closest('.k-post'); dc.closest('.k-cm').remove();
          const n = art.querySelectorAll('.k-cm').length; setCount(art, n);
          if(!n) art.querySelector('.k-clist').innerHTML = '<p class="k-empty">Zatím bez komentářů.</p>';
        }catch(e2){ alert(e2.message); }
        return;
      }
      const ph = e.target.closest('[data-photo]');
      if(ph){ e.preventDefault(); lightbox(ph.href); return; }
      const ed = e.target.closest('[data-edit]');
      if(ed){
        const art = ed.closest('.k-post'); closeForm(kind);
        f.title.value = art.dataset.title; f.text.value = art.querySelector('.k-ptext').textContent;
        st.editId = Number(ed.dataset.edit); st.old = JSON.parse(art.dataset.photos || '[]'); drawThumbs(kind); f.querySelector('button[type=submit]').textContent = 'Uložit změny';
        f.hidden = false; f.scrollIntoView({ block:'nearest' }); f.title.focus(); return;
      }
      const dl = e.target.closest('[data-delpost]');
      if(dl){
        const go = async () => { try{ await send('DELETE', '/api/posts/' + dl.dataset.delpost); const a = dl.closest('.k-post'); if(a) a.remove(); if(!box.children.length) box.innerHTML = '<p class="k-empty">Zatím tu nic není.</p>'; }catch(e2){ alert(e2.message); } };
        if(window.CendurHeader && window.CendurHeader.ask) window.CendurHeader.ask({ title:'Smazat článek?', msg:'Článek i s fotkami zmizí.', yes:{ label:'Smazat', fn:go } });
        else if(confirm('Smazat článek?')) go();
      }
    });
  });
  function lightbox(src){
    const o = document.createElement('div'); o.className = 'k-lb'; o.innerHTML = '<img alt="">'; o.firstChild.src = src;
    const close = () => { o.remove(); document.removeEventListener('keydown', key); };
    const key = ev => { if(ev.key === 'Escape') close(); };
    o.addEventListener('click', close); document.addEventListener('keydown', key); document.body.appendChild(o);
  }


  // ---------- Akce (v4.69) ----------
  const ev = { loaded:false, editId:0, files:[], old:[], pastOff:0 };
  const dayOf = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); return new Date(+m[1], +m[2] - 1, +m[3]); };
  const whenFmt = e => {
    const a = dayOf(e.date_from), b = dayOf(e.date_to || e.date_from);
    if(a.getTime() === b.getTime()) return a.toLocaleDateString('cs-CZ', { weekday:'short', day:'numeric', month:'numeric', year:'numeric' });
    const d = x => x.getDate() + '. ' + (x.getMonth() + 1) + '.';
    return a.getFullYear() === b.getFullYear() ? d(a) + ' – ' + d(b) + ' ' + b.getFullYear() : d(a) + ' ' + a.getFullYear() + ' – ' + d(b) + ' ' + b.getFullYear();
  };
  const eEl = id => document.getElementById(id);
  const goingTxt = n => n === 0 ? 'Zatím nikdo' : n + (n === 1 ? ' účastník' : n < 5 ? ' účastníci' : ' účastníků');
  function mapLink(place, name){ return 'index.html?misto=' + encodeURIComponent(place) + (name ? '&nazev=' + encodeURIComponent(name) : ''); }
  function eventEl(e, past){
    const art = document.createElement('article'); art.className = 'k-post k-event'; art.dataset.eid = e.id; art.id = 'sraz-' + e.id;
    art.dataset.ev = JSON.stringify({ title:e.title, photos:e.photos || [], date_from:e.date_from, date_to:e.date_to, place:e.place, description:e.description, url:e.url });
    // souhrn (vždy vidět): náhled, název, termín, místo, počet přihlášených; klepnutím se karta rozbalí
    const sum = document.createElement('div'); sum.className = 'k-ni k-esum'; sum.setAttribute('role', 'button'); sum.tabIndex = 0; sum.setAttribute('aria-expanded', 'false');
    const th = document.createElement('span'); th.className = 'k-nth';
    if(e.photos && e.photos.length){ const im = document.createElement('img'); im.loading = 'lazy'; im.decoding = 'async'; im.alt = ''; im.src = API() + '/api/events/photo/' + e.photos[0]; th.appendChild(im); }
    else { const d = dayOf(e.date_from); th.classList.add('ph'); th.innerHTML = '<b>' + d.getDate() + '</b><small>' + MON[d.getMonth()] + '</small>'; }
    const tx = document.createElement('span'); tx.className = 'k-nt';
    const h = document.createElement('b'); h.textContent = e.title; tx.appendChild(h);
    [['Termín', past ? whenFmt(e) : whenRel(e), ''], ['Místo', e.place, ''], [past ? 'Zúčastnilo se' : 'Přihlášeno', plural(e.going), 'k-cnt']].forEach(r => {
      const l = document.createElement('span'); l.className = 'k-nl'; l.appendChild(document.createTextNode(r[0] + ': '));
      const v = document.createElement('strong'); v.textContent = r[1]; if(r[2]) v.className = r[2]; l.appendChild(v); tx.appendChild(l);
    });
    sum.appendChild(th); sum.appendChild(tx); art.appendChild(sum);
    // podrobnosti (rozbalí se)
    const det = document.createElement('div'); det.className = 'k-edet'; det.hidden = true; art.appendChild(det);
    const pl = document.createElement('div'); pl.className = 'k-eplace';
    pl.appendChild(document.createTextNode(e.place + ' · '));
    const ml = document.createElement('a'); ml.href = mapLink(e.place, e.title); ml.textContent = 'na mapě'; pl.appendChild(ml);
    det.appendChild(pl);
    const meta = document.createElement('div'); meta.className = 'k-pmeta';
    meta.textContent = 'Přidal ' + (e.nick || 'smazaný účet') + roleTag(e.role);
    if(me && (isMod() || e.user_id === meId)){
      const ed = document.createElement('button'); ed.type = 'button'; ed.className = 'k-del k-edit'; ed.textContent = 'Upravit'; ed.dataset.eedit = e.id;
      const del = document.createElement('button'); del.type = 'button'; del.className = 'k-del'; del.textContent = 'Smazat'; del.dataset.edel = e.id;
      meta.appendChild(ed); meta.appendChild(del);
    }
    det.appendChild(meta);
    if(e.description){ const t = document.createElement('div'); t.className = 'k-ptext'; t.innerHTML = lk(e.description); det.appendChild(t); }
    if(e.url){ const p = document.createElement('p'); p.className = 'k-elink'; const a = document.createElement('a'); a.href = e.url; a.target = '_blank'; a.rel = 'noopener nofollow'; a.textContent = e.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60); p.appendChild(a); det.appendChild(p); }
    if(e.photos && e.photos.length){
      const g = document.createElement('div'); g.className = 'k-pgal' + (e.photos.length === 1 ? ' one' : '');
      e.photos.forEach(id => {
        const a = document.createElement('a'); a.href = API() + '/api/events/photo/' + id; a.className = 'k-ph'; a.dataset.photo = '1';
        const im = document.createElement('img'); im.loading = 'lazy'; im.decoding = 'async'; im.alt = e.title; im.src = a.href; a.appendChild(im); g.appendChild(a);
      });
      det.appendChild(g);
    }
    const bar = document.createElement('div'); bar.className = 'k-ebar2';
    if(!past){
      const jn = document.createElement('button'); jn.type = 'button'; jn.className = 'k-btn k-join' + (e.joined ? ' on' : ''); jn.dataset.join = e.id; jn.textContent = e.joined ? 'Zúčastním se ✓' : 'Zúčastním se'; bar.appendChild(jn);
    }
    const gl = document.createElement('button'); gl.type = 'button'; gl.className = 'k-cbtn k-going'; gl.dataset.going = e.id; gl.dataset.n = e.going; gl.textContent = (past ? 'Zúčastnili se: ' : 'Jedou: ') + goingTxt(e.going).toLowerCase();
    bar.appendChild(gl); det.appendChild(bar);
    const gb = document.createElement('div'); gb.className = 'k-comments k-glist'; gb.hidden = true; det.appendChild(gb);
    return art;
  }
  const MON = ['led','úno','bře','dub','kvě','čvn','čvc','srp','zář','říj','lis','pro'];
  const plural = n => n + (n === 1 ? ' motorkář' : n >= 2 && n <= 4 ? ' motorkáři' : ' motorkářů');
  function whenRel(e){
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const a = dayOf(e.date_from), b = dayOf(e.date_to || e.date_from), day = 86400000;
    const single = a.getTime() === b.getTime();
    if(a <= t && t <= b){ return single ? 'Dnes' : 'Probíhá do ' + b.getDate() + '. ' + (b.getMonth() + 1) + '.'; }
    if(single && a.getTime() - t.getTime() === day) return 'Zítra';
    return whenFmt(e);
  }
  function renderNext(list){
    const box = eEl('k-next');
    if(!list.length){ box.innerHTML = '<p class="k-empty">Zatím není naplánovaná žádná akce.</p>'; return; }
    box.innerHTML = '<table class="k-t k-tn"><tbody>' + list.slice(0, 5).map(e =>
      '<tr><td class="k-nd">' + esc(whenFmt(e)) + '</td><td class="nick"><a href="#srazy" data-jump="' + e.id + '">' + esc(e.title) + '</a></td><td class="k-np">' + esc(e.place) + '</td><td class="num">' + esc(goingTxt(e.going)) + '</td></tr>').join('') + '</tbody></table>';
  }
  async function loadEvents(){
    const box = eEl('k-events');
    try{
      const d = await api('/api/events');
      renderNext(d.events);
      box.innerHTML = '';
      d.events.forEach(e => box.appendChild(eventEl(e, false)));
      if(!d.events.length) box.innerHTML = '<p class="k-empty">Zatím tu nic není. Přidej první akci.</p>';
    }catch(e){ fail(box, e); eEl('k-next').innerHTML = ''; }
  }
  async function loadPast(more){
    const box = eEl('k-events-past'), btn = eEl('k-epast-more');
    if(!more){ ev.pastOff = 0; box.innerHTML = ''; }
    try{
      const d = await api('/api/events?past=1&offset=' + ev.pastOff);
      d.events.forEach(e => box.appendChild(eventEl(e, true)));
      ev.pastOff += d.events.length;
      if(!box.children.length) box.innerHTML = '<p class="k-empty">Žádné proběhlé akce.</p>';
      btn.hidden = !d.more;
    }catch(e){ fail(box, e); }
  }
  function openEvents(){
    if(ev.loaded) return;
    ev.loaded = true;
    eEl('k-ebar').hidden = !me;
    loadEvents();
  }
  function eClose(){
    const f = eEl('k-eform'); f.hidden = true; f.reset(); ev.files = []; ev.old = []; ev.editId = 0;
    f.querySelector('.k-err').textContent = ''; f.querySelector('.k-thumbs').innerHTML = '';
    f.querySelector('.k-files').hidden = false; f.classList.remove('k-editing'); f.querySelector('button[type=submit]').textContent = 'Přidat akci';
    f.querySelector('.k-fhint').textContent = 'Nejvýš 3 fotky, první je hlavní';
  }
  (function(){
    const f = eEl('k-eform');
    eEl('k-enew').addEventListener('click', () => { eClose(); f.hidden = false; f.title.focus(); });
    eEl('k-ecancel').addEventListener('click', eClose);
    eEl('k-epast').addEventListener('click', () => { eEl('k-epast').hidden = true; loadPast(false); });
    eEl('k-epast-more').addEventListener('click', () => loadPast(true));
    // až 3 fotky, první je hlavní (náhled karty)
    function drawEThumb(){
      const th = f.querySelector('.k-thumbs'); th.innerHTML = '';
      const add = (src, attr, i) => {
        const w = document.createElement('div'); w.className = 'k-th';
        const im = document.createElement('img'); im.src = src; im.alt = '';
        const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.dataset[attr] = i; x.setAttribute('aria-label', 'Odebrat fotku');
        w.appendChild(im); w.appendChild(x); th.appendChild(w);
      };
      ev.old.forEach((id, i) => add(API() + '/api/events/photo/' + id, 'rmold', i));
      ev.files.forEach((u, i) => add(u, 'rm', i));
      const n = ev.old.length + ev.files.length;
      f.querySelector('.k-fhint').textContent = n ? n + ' / 3 (první je hlavní)' : 'Nejvýš 3 fotky, první je hlavní';
    }
    f.querySelector('.k-thumbs').addEventListener('click', e => {
      const b = e.target.closest('[data-rm],[data-rmold]'); if(!b) return;
      if(b.dataset.rmold != null) ev.old.splice(Number(b.dataset.rmold), 1); else ev.files.splice(Number(b.dataset.rm), 1);
      drawEThumb();
    });
    f.photos.addEventListener('change', async () => {
      const err = f.querySelector('.k-err'); err.textContent = '';
      const list = Array.from(f.photos.files); f.photos.value = '';
      for(const file of list){
        if(ev.old.length + ev.files.length >= 3){ err.textContent = 'Nejvýš 3 fotky.'; break; }
        try{ ev.files.push(await shrink(file)); }catch(e){ err.textContent = e.message; }
      }
      drawEThumb();
    });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const err = f.querySelector('.k-err'), btn = f.querySelector('button[type=submit]');
      err.textContent = ''; btn.disabled = true;
      try{
        const body = { title:f.title.value, dateFrom:f.dfrom.value, dateTo:f.dto.value, place:f.place.value, description:f.description.value, url:f.url.value };
        body.photos = ev.files;
        if(ev.editId){ body.keep = ev.old; await send('PUT', '/api/events/' + ev.editId, body); }
        else await send('POST', '/api/events', body);
        eClose(); await loadEvents();
      }catch(e2){ err.textContent = e2.message; }
      finally{ btn.disabled = false; }
    });
    function setOpen(art, on){
      art.querySelector('.k-edet').hidden = !on;
      const s = art.querySelector('.k-esum'); s.setAttribute('aria-expanded', on ? 'true' : 'false'); art.classList.toggle('open', on);
    }
    eEl('srazy').addEventListener('keydown', e => { const s = e.target.closest && e.target.closest('.k-esum'); if(s && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); s.click(); } });
    async function onClick(e){
      const jmp = e.target.closest('[data-jump]');
      if(jmp){ e.preventDefault(); const t = eEl('sraz-' + jmp.dataset.jump); if(t){ setOpen(t, true); t.scrollIntoView({ behavior:'smooth', block:'start' }); } return; }
      const ph = e.target.closest('[data-photo]');
      if(ph){ e.preventDefault(); lightbox(ph.href); return; }
      const art = e.target.closest('.k-event'); if(!art) return;
      if(e.target.closest('.k-esum')){ setOpen(art, art.querySelector('.k-edet').hidden); return; }
      const jn = e.target.closest('[data-join]');
      if(jn){
        if(!me){ askLoginFor('Účast se potvrzuje po přihlášení.'); return; }
        const on = !jn.classList.contains('on');
        try{
          const d = await send(on ? 'POST' : 'DELETE', '/api/events/' + art.dataset.eid + '/join');
          jn.classList.toggle('on', d.joined); jn.textContent = d.joined ? 'Zúčastním se ✓' : 'Zúčastním se';
          const g = art.querySelector('.k-going'); g.dataset.n = d.going; g.textContent = 'Jedou: ' + goingTxt(d.going).toLowerCase(); art.querySelector('.k-cnt').textContent = plural(d.going);
          const gb = art.querySelector('.k-glist'); gb.dataset.loaded = ''; if(!gb.hidden) { gb.hidden = true; }
          loadNextOnly();
        }catch(e2){ alert(e2.message); }
        return;
      }
      const go = e.target.closest('[data-going]');
      if(go){
        const gb = art.querySelector('.k-glist');
        if(!gb.hidden){ gb.hidden = true; return; }
        gb.hidden = false;
        if(gb.dataset.loaded) return;
        gb.innerHTML = '<p class="k-empty">Načítám…</p>';
        try{ const names = await api('/api/events/' + art.dataset.eid + '/going'); gb.innerHTML = names.length ? '<p class="k-gnames"></p>' : '<p class="k-empty">Zatím nikdo.</p>'; if(names.length) gb.firstChild.textContent = names.join(', '); gb.dataset.loaded = '1'; }
        catch(e2){ gb.innerHTML = '<p class="k-empty">' + esc(e2.message) + '</p>'; }
        return;
      }
      const ed = e.target.closest('[data-eedit]');
      if(ed){
        const d = JSON.parse(art.dataset.ev); eClose();
        f.title.value = d.title; f.dfrom.value = d.date_from; f.dto.value = d.date_to && d.date_to !== d.date_from ? d.date_to : ''; f.place.value = d.place; f.description.value = d.description || ''; f.url.value = d.url || '';
        ev.editId = Number(ed.dataset.eedit); ev.old = (d.photos || []).slice(); ev.files = []; drawEThumb(); f.classList.add('k-editing'); f.querySelector('button[type=submit]').textContent = 'Uložit změny';
        f.hidden = false; f.scrollIntoView({ block:'nearest' }); f.title.focus(); return;
      }
      const dl = e.target.closest('[data-edel]');
      if(dl){
        const run = async () => { try{ await send('DELETE', '/api/events/' + dl.dataset.edel); art.remove(); loadNextOnly(); }catch(e2){ alert(e2.message); } };
        if(window.CendurHeader && window.CendurHeader.ask) window.CendurHeader.ask({ title:'Smazat akci?', msg:'Akce zmizí i s potvrzenými účastmi.', yes:{ label:'Smazat', fn:run } });
        else if(confirm('Smazat akci?')) run();
      }
    }
    eEl('srazy').addEventListener('click', onClick);
  })();
  async function loadNextOnly(){ try{ const d = await api('/api/events'); renderNext(d.events); }catch(e){} }
  function askLoginFor(msg){
    const go = () => { location.href = 'index.html?next=' + encodeURIComponent('komunita.html#srazy'); };
    if(window.CendurHeader && window.CendurHeader.ask) window.CendurHeader.ask({ title:'Přihlášení', msg, yes:{ label:'Přihlásit se', fn:go } });
    else go();
  }


  // ---------- Místa (v4.70) ----------
  const PCATS = { vyhlidka:'Vyhlídka', obcerstveni:'Občerstvení', terenni:'Terénní zajímavost', pamatka:'Památka', priroda:'Příroda', opustene:'Opuštěné místo', ostatni:'Ostatní' };
  const pl = { loaded:false, cat:'', oldest:0, editId:0, files:[], old:[] };
  function pmapLink(p){
    const nm = '&nazev=' + encodeURIComponent(p.name || '');
    return p.lat != null ? 'index.html?bod=' + p.lat + ',' + p.lon + nm : 'index.html?misto=' + encodeURIComponent(p.locality) + nm;
  }
  function placeEl(p){
    const art = document.createElement('article'); art.className = 'k-post k-place'; art.dataset.pid = p.id; art.dataset.photos = JSON.stringify(p.photos || []);
    art.dataset.pl = JSON.stringify({ name:p.name, category:p.category, locality:p.locality, lat:p.lat, lon:p.lon, description:p.description, url:p.url });
    const loc = document.createElement('div'); loc.className = 'k-eplace';
    if(p.locality) loc.appendChild(document.createTextNode(p.locality + ' · '));
    const ml = document.createElement('a'); ml.href = pmapLink(p); ml.textContent = 'na mapě'; loc.appendChild(ml);
    if(p.lat != null){ const c = document.createElement('span'); c.className = 'k-coords'; c.textContent = ' · ' + Number(p.lat).toFixed(5) + ', ' + Number(p.lon).toFixed(5); loc.appendChild(c); }
    art.appendChild(loc);
    const meta = document.createElement('div'); meta.className = 'k-pmeta';
    meta.textContent = 'Přidal ' + (p.nick || 'smazaný účet') + roleTag(p.role) + ' · ' + fmtDate(p.created_at);
    if(me && (isMod() || p.user_id === meId)){
      const ed = document.createElement('button'); ed.type = 'button'; ed.className = 'k-del k-edit'; ed.textContent = 'Upravit'; ed.dataset.pedit = p.id;
      const del = document.createElement('button'); del.type = 'button'; del.className = 'k-del'; del.textContent = 'Smazat'; del.dataset.pdel = p.id;
      meta.appendChild(ed); meta.appendChild(del);
    }
    art.appendChild(meta);
    if(p.description){ const t = document.createElement('div'); t.className = 'k-ptext'; t.innerHTML = lk(p.description); art.appendChild(t); }
    if(p.url){ const q = document.createElement('p'); q.className = 'k-elink'; const a = document.createElement('a'); a.href = p.url; a.target = '_blank'; a.rel = 'noopener nofollow'; a.textContent = p.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60); q.appendChild(a); art.appendChild(q); }
    if(p.photos && p.photos.length){
      const g = document.createElement('div'); g.className = 'k-pgal' + (p.photos.length === 1 ? ' one' : '');
      p.photos.forEach(id => {
        const a = document.createElement('a'); a.href = API() + '/api/places/photo/' + id; a.className = 'k-ph'; a.dataset.photo = '1';
        const im = document.createElement('img'); im.loading = 'lazy'; im.decoding = 'async'; im.alt = p.name; im.src = a.href; a.appendChild(im); g.appendChild(a);
      });
      art.appendChild(g);
    }
    const cb = document.createElement('button'); cb.type = 'button'; cb.className = 'k-cbtn'; cb.dataset.pcomments = p.id; cb.textContent = 'Komentáře (' + (p.comments || 0) + ')'; art.appendChild(cb);
    const cs = document.createElement('div'); cs.className = 'k-comments'; cs.hidden = true; art.appendChild(cs);
    const sum = cardSum(p.photos && p.photos.length ? API() + '/api/places/photo/' + p.photos[0] : '', '<small>' + esc(PCATS[p.category] || 'Ostatní') + '</small>', p.name,
      [['', (PCATS[p.category] || 'Ostatní') + ((p.locality || p.lat != null) ? ' · ' + (p.locality || Number(p.lat).toFixed(4) + ', ' + Number(p.lon).toFixed(4)) : '')], ['', cPlural(p.comments || 0), 'k-ccnt']],
      String(p.description || '').replace(/\s+/g, ' ').slice(0, 140));
    return collapseCard(art, sum);
  }
  async function loadPlaces(more){
    const box = eEl('k-places'), btn = eEl('k-pmore');
    try{
      const d = await api('/api/places?' + (pl.cat ? 'cat=' + pl.cat + '&' : '') + (more && pl.oldest ? 'before=' + pl.oldest : ''));
      if(!more){ box.innerHTML = ''; pl.oldest = 0; }
      d.places.forEach(p => { box.appendChild(placeEl(p)); pl.oldest = p.id; });
      if(!box.children.length) box.innerHTML = '<p class="k-empty">Zatím tu nic není.' + (pl.cat ? '' : ' Přidej první místo.') + '</p>';
      btn.hidden = !d.more;
    }catch(e){ if(!more) fail(box, e); }
  }
  function drawPThumbs(){
    const f = eEl('k-pform'), th = f.querySelector('.k-thumbs'); th.innerHTML = '';
    pl.old.forEach((id, i) => {
      const w = document.createElement('div'); w.className = 'k-th';
      const im = document.createElement('img'); im.src = API() + '/api/places/photo/' + id; im.alt = '';
      const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.dataset.rmold = i; x.setAttribute('aria-label', 'Odebrat fotku');
      w.appendChild(im); w.appendChild(x); th.appendChild(w);
    });
    pl.files.forEach((u, i) => {
      const w = document.createElement('div'); w.className = 'k-th';
      const im = document.createElement('img'); im.src = u; im.alt = '';
      const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.dataset.rm = i; x.setAttribute('aria-label', 'Odebrat fotku');
      w.appendChild(im); w.appendChild(x); th.appendChild(w);
    });
    const n = pl.old.length + pl.files.length;
    f.querySelector('.k-fhint').textContent = n ? n + ' / 4' : 'Nejvýš 4 fotky';
  }
  function pClose(){
    const f = eEl('k-pform'); f.hidden = true; f.reset(); pl.files = []; pl.old = []; pl.editId = 0;
    f.querySelector('.k-err').textContent = ''; f.querySelector('.k-files').hidden = false; f.classList.remove('k-editing'); f.querySelector('button[type=submit]').textContent = 'Přidat místo'; drawPThumbs();
  }
  function parseCoords(v){
    v = String(v || '').trim(); if(!v) return { lat:'', lon:'' };
    const m = v.replace(/[°NEne]/g, ' ').replace(/,/g, ' ').match(/-?\d+(?:\.\d+)?/g);
    if(!m || m.length !== 2) return null;
    return { lat:m[0], lon:m[1] };
  }
  async function openPlaces(){
    if(pl.loaded) return;
    pl.loaded = true;
    eEl('k-pbar').hidden = !me;
    loadPlaces(false);
  }
  (function(){
    const f = eEl('k-pform'), chips = eEl('k-pcats');
    f.category.innerHTML = Object.keys(PCATS).map(k => '<option value="' + k + '">' + PCATS[k] + '</option>').join('');
    chips.innerHTML = '<button type="button" class="k-chip on" data-cat="">Vše</button>' + Object.keys(PCATS).map(k => '<button type="button" class="k-chip" data-cat="' + k + '">' + PCATS[k] + '</button>').join('');
    chips.addEventListener('click', e => {
      const b = e.target.closest('[data-cat]'); if(!b) return;
      pl.cat = b.dataset.cat; chips.querySelectorAll('.k-chip').forEach(c => c.classList.toggle('on', c === b));
      eEl('k-places').innerHTML = '<p class="k-empty">Načítám…</p>'; loadPlaces(false);
    });
    eEl('k-pnew').addEventListener('click', () => { pClose(); f.hidden = false; drawPThumbs(); f.name.focus(); });
    eEl('k-pcancel').addEventListener('click', pClose);
    eEl('k-pmore').addEventListener('click', () => loadPlaces(true));
    f.photos.addEventListener('change', async () => {
      const err = f.querySelector('.k-err'); err.textContent = '';
      const list = Array.from(f.photos.files); f.photos.value = '';
      for(const file of list){
        if(pl.old.length + pl.files.length >= 4){ err.textContent = 'Nejvýš 4 fotky.'; break; }
        try{ pl.files.push(await shrink(file)); }catch(e){ err.textContent = e.message; }
      }
      drawPThumbs();
    });
    f.querySelector('.k-thumbs').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if(!b) return; pl.files.splice(Number(b.dataset.rm), 1); drawPThumbs(); });
    f.querySelector('.k-thumbs').addEventListener('click', e => { const b = e.target.closest('[data-rmold]'); if(!b) return; pl.old.splice(Number(b.dataset.rmold), 1); drawPThumbs(); });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const err = f.querySelector('.k-err'), btn = f.querySelector('button[type=submit]');
      err.textContent = '';
      const c = parseCoords(f.coords.value);
      if(!c){ err.textContent = 'Souřadnice zadej jako dvě čísla, např. 50.5123, 15.4321.'; return; }
      btn.disabled = true;
      try{
        const body = { name:f.name.value, category:f.category.value, locality:f.locality.value, lat:c.lat, lon:c.lon, description:f.description.value, url:f.url.value };
        if(pl.editId){ body.keep = pl.old; body.photos = pl.files; await send('PUT', '/api/places/' + pl.editId, body); }
        else{ body.photos = pl.files; await send('POST', '/api/places', body); }
        pClose(); await loadPlaces(false);
      }catch(e2){ err.textContent = e2.message; }
      finally{ btn.disabled = false; }
    });
    const box = eEl('k-places');
    box.addEventListener('submit', async e => {
      const cf = e.target.closest('.k-cform'); if(!cf) return;
      e.preventDefault();
      const art = cf.closest('.k-place'), ta = cf.querySelector('textarea'), err = cf.querySelector('.k-err'), btn = cf.querySelector('button');
      if(!ta.value.trim()) return;
      err.textContent = ''; btn.disabled = true;
      try{
        const c = await send('POST', '/api/places/' + art.dataset.pid + '/comments', { text:ta.value });
        const lst = art.querySelector('.k-clist'); const em = lst.querySelector('.k-empty'); if(em) em.remove();
        lst.appendChild(commentEl(c)); ta.value = ''; setCount(art, lst.querySelectorAll('.k-cm').length);
      }catch(e2){ err.textContent = e2.message; }
      finally{ btn.disabled = false; }
    });
    box.addEventListener('click', async e => {
      const ph = e.target.closest('[data-photo]');
      if(ph){ e.preventDefault(); lightbox(ph.href); return; }
      const art = e.target.closest('.k-place'); if(!art) return;
      const sm = e.target.closest('.k-esum'); if(sm){ toggleCard(art); return; }
      const cb = e.target.closest('[data-pcomments]');
      if(cb){ toggleComments(art, '/api/places/' + art.dataset.pid + '/comments'); return; }
      const dc = e.target.closest('[data-delcm]');
      if(dc){
        try{
          await send('DELETE', '/api/places/comments/' + dc.dataset.delcm);
          dc.closest('.k-cm').remove();
          const n = art.querySelectorAll('.k-cm').length; setCount(art, n);
          if(!n) art.querySelector('.k-clist').innerHTML = '<p class="k-empty">Zatím bez komentářů.</p>';
        }catch(e2){ alert(e2.message); }
        return;
      }
      const ed = e.target.closest('[data-pedit]');
      if(ed){
        const d = JSON.parse(art.dataset.pl); pClose();
        f.name.value = d.name; f.category.value = d.category; f.locality.value = d.locality || '';
        f.coords.value = d.lat != null ? d.lat + ', ' + d.lon : ''; f.description.value = d.description || ''; f.url.value = d.url || '';
        pl.editId = Number(ed.dataset.pedit); pl.old = JSON.parse(art.dataset.photos || '[]'); drawPThumbs(); f.classList.add('k-editing'); f.querySelector('button[type=submit]').textContent = 'Uložit změny';
        f.hidden = false; f.scrollIntoView({ block:'nearest' }); f.name.focus(); return;
      }
      const dl = e.target.closest('[data-pdel]');
      if(dl){
        const run = async () => { try{ await send('DELETE', '/api/places/' + dl.dataset.pdel); art.remove(); }catch(e2){ alert(e2.message); } };
        if(window.CendurHeader && window.CendurHeader.ask) window.CendurHeader.ask({ title:'Smazat místo?', msg:'Místo zmizí i s fotkami a komentáři.', yes:{ label:'Smazat', fn:run } });
        else if(confirm('Smazat místo?')) run();
      }
    });
  })();

  // ---------- Recenze (v4.99) ----------
  // Položka = hodnocení (hvězdičky) a/nebo komentář jednoho člena k jedné trase; „Projel/a“ = člen trasu skutečně projel.
  const rv = { loaded:false, offset:0, routes:[], stars:'', route:'', sort:'new', text:true, s:0, editing:false };
  const rvStars = n => '<span class="k-rs" aria-label="' + n + ' z 5">' + '★'.repeat(n) + '<i>' + '★'.repeat(5 - n) + '</i></span>';
  const rvDate = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear(); };
  function rvLogin(msg){
    const go = () => { location.href = 'index.html?next=' + encodeURIComponent('komunita.html#recenze'); };
    if(window.CendurHeader && window.CendurHeader.ask) window.CendurHeader.ask({ title:'Přihlášení', msg, yes:{ label:'Přihlásit se', fn:go } });
    else go();
  }
  function reviewEl(it){
    const art = document.createElement('article'); art.className = 'k-review' + (it.user_id === meId ? ' mine' : '');
    art.dataset.route = it.route_id; art.dataset.user = it.user_id;
    const rank = R ? R.badgeFor(it.km) : null;
    let h = '<div class="k-rv-route"><a href="index.html?atlas=1&trasa=' + encodeURIComponent(it.route_id) + '">' + esc(it.route_name) + '</a>' +
      (it.stars ? rvStars(it.stars) : '') + '<span class="k-rv-date">' + esc(rvDate(it.ts)) + '</span></div>' +
      '<div class="k-rv-head"><b>' + esc(it.nick) + esc(roleTag(it.role)) + '</b>' +
      (rank ? '<span class="k-rv-rank" title="' + esc(rank.name) + '">' + rank.icon + '</span>' : '') +
      (it.rode ? '<span class="k-rv-rode" title="Tuto trasu projel/a s navigací nebo záznamem v CendurOFF">Projel/a</span>' : '') + '</div>';
    if(it.text) h += '<div class="k-rv-text"></div>';
    if(it.user_id === meId || isMod()){
      h += '<div class="k-rv-act">' + (it.user_id === meId ? '<button type="button" class="k-linkbtn" data-redit>Upravit</button>' : '') +
           (it.text ? '<button type="button" class="k-linkbtn k-danger" data-rdel>Smazat komentář</button>' : '') + '</div>';
    }
    art.innerHTML = h;
    if(it.text) art.querySelector('.k-rv-text').innerHTML = lk(it.text);
    art._it = it;
    return art;
  }
  async function loadReviews(more){
    const box = eEl('k-reviews'), btn = eEl('k-rmore');
    if(!more){ rv.offset = 0; }
    const q = '?offset=' + rv.offset + (rv.stars ? '&stars=' + rv.stars : '') + (rv.route ? '&route=' + rv.route : '') + '&sort=' + rv.sort + (rv.text ? '&text=1' : '');
    try{
      const d = await api('/api/community/reviews' + q);
      if(!more) box.innerHTML = '';
      d.items.forEach(it => box.appendChild(reviewEl(it)));
      rv.offset += d.items.length;
      if(!box.children.length) box.innerHTML = '<p class="k-empty">Žádné recenze podle tohoto filtru.</p>';
      btn.hidden = !d.more;
    }catch(e){ if(!more) fail(box, e); }
  }
  function drawTodo(){
    const box = eEl('k-rtodo'), list = eEl('k-rtodo-list');
    const todo = rv.routes.filter(r => !r.votes && !r.texts && r.owner_id !== meId).slice(0, 8);
    box.hidden = !todo.length; list.innerHTML = '';
    todo.forEach(r => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'k-todo-i'; b.dataset.todo = r.id;
      b.innerHTML = '<b></b><small>' + esc(num(Math.round((r.distance_km || 0) * 10) / 10)) + ' km · ohodnotit</small>';
      b.querySelector('b').textContent = r.name; list.appendChild(b);
    });
  }
  function drawRStars(){
    const box = eEl('k-rstars');
    box.innerHTML = [1, 2, 3, 4, 5].map(n => '<button type="button" class="k-star' + (n <= rv.s ? ' on' : '') + '" data-s="' + n + '" aria-label="' + n + ' z 5">★</button>').join('') +
      (rv.s ? '<button type="button" class="k-linkbtn" data-s="0">zrušit hvězdičky</button>' : '');
  }
  function rWords(t){ return String(t || '').trim().split(/\s+/).filter(Boolean).length; }
  function rOpen(routeId, it){
    if(!me){ rvLogin('Recenze mohou psát jen přihlášení členové.'); return; }
    const f = eEl('k-rform');
    f.route.innerHTML = '<option value="">Vyber trasu…</option>' + rv.routes.map(r => '<option value="' + r.id + '">' + esc(r.name) + '</option>').join('');
    f.route.value = routeId ? String(routeId) : ''; f.route.disabled = !!it;
    f.text.value = it && it.text ? it.text : ''; rv.s = it && it.stars ? it.stars : 0; rv.editing = !!it;
    eEl('k-rcount').textContent = rWords(f.text.value) + ' / 200 slov'; drawRStars();
    f.querySelector('.k-err').textContent = ''; f.hidden = false; f.scrollIntoView({ block:'nearest' });
  }
  function rClose(){ const f = eEl('k-rform'); f.hidden = true; f.reset(); f.route.disabled = false; rv.s = 0; rv.editing = false; }
  async function openReviews(){
    if(rv.loaded) return;
    rv.loaded = true;
    try{ rv.routes = await api('/api/community/route-list'); }catch(e){ rv.routes = []; }
    eEl('k-rroute').innerHTML = '<option value="">Všechny trasy</option>' + rv.routes.map(r => '<option value="' + r.id + '">' + esc(r.name) + '</option>').join('');
    eEl('k-rstarsf').innerHTML = '<button type="button" class="k-chip on" data-st="">Vše</button>' + [5, 4, 3, 2, 1].map(n => '<button type="button" class="k-chip" data-st="' + n + '">' + n + ' ★</button>').join('');
    drawTodo();
    loadReviews(false);
  }
  (function(){
    const f = eEl('k-rform');
    eEl('k-rnew').addEventListener('click', () => rOpen(0, null));
    eEl('k-rcancel').addEventListener('click', rClose);
    eEl('k-rtodo-list').addEventListener('click', e => { const b = e.target.closest('[data-todo]'); if(b) rOpen(b.dataset.todo, null); });
    eEl('k-rstars').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if(!b) return; rv.s = Number(b.dataset.s); drawRStars(); });
    f.text.addEventListener('input', () => { eEl('k-rcount').textContent = rWords(f.text.value) + ' / 200 slov'; });
    eEl('k-rstarsf').addEventListener('click', e => {
      const b = e.target.closest('[data-st]'); if(!b) return;
      rv.stars = b.dataset.st; eEl('k-rstarsf').querySelectorAll('.k-chip').forEach(c => c.classList.toggle('on', c === b)); loadReviews(false);
    });
    eEl('k-rroute').addEventListener('change', e => { rv.route = e.target.value; loadReviews(false); });
    eEl('k-rsort').addEventListener('change', e => { rv.sort = e.target.value; loadReviews(false); });
    eEl('k-rtext').addEventListener('change', e => { rv.text = e.target.checked; loadReviews(false); });
    eEl('k-rmore').addEventListener('click', () => loadReviews(true));
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const err = f.querySelector('.k-err'); err.textContent = '';
      const id = Number(f.route.value), text = f.text.value.trim();
      if(!id){ err.textContent = 'Vyber trasu.'; return; }
      if(!rv.s && !text){ err.textContent = 'Dej aspoň hvězdičky nebo napiš komentář.'; return; }
      if(rWords(text) > 200){ err.textContent = 'Komentář může mít nejvýš 200 slov.'; return; }
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      try{
        if(rv.s) await send('PUT', '/api/routes/' + id + '/rating', { stars:rv.s });
        if(text) await send('PUT', '/api/routes/' + id + '/review', { text });
        rClose();
        rv.routes = await api('/api/community/route-list').catch(() => rv.routes); drawTodo();
        loadReviews(false);
      }catch(e2){ err.textContent = e2.message; }
      btn.disabled = false;
    });
    eEl('k-reviews').addEventListener('click', e => {
      const art = e.target.closest('.k-review'); if(!art) return;
      if(e.target.closest('[data-redit]')) { rOpen(art._it.route_id, art._it); return; }
      if(e.target.closest('[data-rdel]')){
        const it = art._it;
        const run = async () => { try{ await send('DELETE', '/api/routes/' + it.route_id + '/review' + (it.user_id === meId ? '' : '?userId=' + it.user_id)); loadReviews(false); }catch(e2){ alert(e2.message); } };
        if(window.CendurHeader && window.CendurHeader.ask) window.CendurHeader.ask({ title:'Smazat komentář?', msg:'Hvězdičky zůstanou, smaže se jen text.', yes:{ label:'Smazat', fn:run } });
        else if(confirm('Smazat komentář?')) run();
      }
    });
  })();

  showTab();
  load().then(() => { loaded = true; showTab(); });
})();
