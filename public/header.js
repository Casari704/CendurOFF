// v5.191: výběr GPX přímo po klepnutí na „+ Nahrát trasu“ (mimo plánovač); soubor se předá plánovači přes sessionStorage
window.CendurPickGpx = function(){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.gpx'; inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.addEventListener('change', async ()=>{
    const f = inp.files && inp.files[0];
    inp.remove();
    if(!f) return;
    try{
      const text = await f.text();
      // IndexedDB (sessionStorage má limit ~5 MB a velké GPX se do něj nevejde)
      await new Promise((res, rej)=>{
        const rq = indexedDB.open('cenduroff-gpx', 1);
        rq.onupgradeneeded = ()=> rq.result.createObjectStore('p');
        rq.onerror = ()=> rej(rq.error);
        rq.onsuccess = ()=>{
          const tx = rq.result.transaction('p', 'readwrite');
          tx.objectStore('p').put({ name: f.name, text, t: Date.now() }, 'pending');
          tx.oncomplete = ()=>{ rq.result.close(); res(); };
          tx.onerror = ()=> rej(tx.error);
        };
      });
    }catch(e){}
    location.href = 'planovac.html?nahrat=1';
  });
  inp.click();
};
// ---------------------------------------------------------------
// Společná hlavička pro Atlas (index.html), Plánovač (planovac.html), Merch (komunita.html #merch)
// a od v2.0 i Roadbook editor / Roadbook NAVI. Stránky jsou v dlaždicovém menu přes celou obrazovku.
//
// Na stránce stačí prázdný <header class="topbar" data-page="atlas|planovac|merch"></header>
// a načíst tento skript (po public/config.js). Skript doplní:
//   - logo + název stránky u loga,
//   - dlaždice (v4.18): ATLAS (mapa, navigace, roadbook, stopař) | příprava: 1 GPX planner → 2 Roadbook editor
//     | Nastavení účtu · FAQ · Merch (aktivní stránka má zlatý obrys); Roadbook NAVI se spouští z Atlasu,
//   - tlačítko „+ Nahrát trasu“ (Atlas a GPX planner), „O projektu“ a tlačítko uživatele,
//   - okno „O projektu“ a okno „Nastavení účtu“ (změna hesla + odhlášení).
// Stránka pak zavolá CendurHeader.setUser(user) – nebo setUser(null) pro nepřihlášeného.
// Merch si přihlášení ověří sám (data-auth="auto").
// ---------------------------------------------------------------
(function(){
    const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz'; // prázdná/chybějící adresa = Railway
  const header = document.querySelector('header.topbar[data-page]');
  if(!header) return;
  const page = header.dataset.page;
  // v5.178: Můj účet a Admin mají pod hlavičkou stejné menu Navigace + Web jako Komunita (odkazy na záložky Webu), aby šlo rychle přeskočit jinam
  if(page === 'nastaveni' || page === 'admin'){
    try{
      const src = (document.currentScript && document.currentScript.src) || '', vq = src.indexOf('?') > -1 ? src.slice(src.indexOf('?')) : '';
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'public/komunita.css' + vq;
      const th = document.querySelector('link[href*="theme.css"]');       // před theme.css, aby motiv zůstal poslední
      if(th) th.parentNode.insertBefore(css, th); else document.head.appendChild(css);
      const TABS = [['aktuality','Aktuality'],['top10','TOP 10'],['trasy','Trasy'],['zpravy','Zprávy'],['lide','Lidé'],['recenze','Recenze'],['srazy','Akce'],['mista','Místa'],['merch','Merch'],['napoveda','Nápověda']];
      const wrap = document.createElement('div');
      wrap.className = 'k-wrap k-navbar';
      wrap.style.paddingBottom = '0';
      wrap.innerHTML = '<div class="k-apps" aria-label="Navigace"><span>Navigace:</span><a href="index.html?atlas=1">Atlas</a><a href="planovac.html">Plánovač</a><a href="roadbook-planner.html">Roadbook</a></div>' +
        '<nav class="k-tabs" aria-label="Web"><span class="k-nav-l">Web:</span>' + TABS.map(t => '<a class="k-tab" href="komunita.html#' + t[0] + '">' + t[1] + '</a>').join('') + '</nav>';
      header.insertAdjacentElement('afterend', wrap);
    }catch(e){}
  }
  // pořadí v nabídce: Atlas | Roadbook | Merch + FAQ (skupiny oddělené čárou)
  const PAGES = [
    { id:'atlas',    label:'Atlas',         href:'index.html?atlas=1' },
    { id:'planovac', label:'GPX planner', href:'planovac.html' }
  ];
  // stránky Roadbooku (v2.0)
  const MENU_PAGES = [
    { id:'roadbook',      label:'Roadbook editor',  href:'roadbook-planner.html' }
    // v4.26: Roadbook NAVI už není samostatná stránka – jízda podle roadbooku se otevírá v Atlasu (public/rb-ride.js)
  ];
  const HELP_PAGES = [
    { id:'komunita', label:'Web',      href:'komunita.html' },
    { id:'zpravy',   label:'Zprávy',        href:'komunita.html#zpravy' },
    { id:'merch', label:'Merch',          href:'komunita.html#merch' },
    { id:'faq',   label:'Nápověda', href:'komunita.html#napoveda' }
  ];
  // v2.9: Admin sekce není v Menu – je v okně uživatele (vedle „Odhlásit se“), jen pro adminy
  const ADMIN_PAGE = { id:'admin', label:'Admin sekce', href:'nastaveni.html#admin' };
  const ALL_PAGES = PAGES
    .concat(MENU_PAGES.map((p, i)=>Object.assign({ sep: i === 0 }, p)))
    .concat(HELP_PAGES.map((p, i)=>Object.assign({ sep: i === 0 }, p)));
  // v3.2: Nastavení účtu je samostatná stránka (nastaveni.html)
  const SETTINGS_PAGE = { id:'nastaveni', label:'Můj účet', href:'nastaveni.html' };
  const current = ALL_PAGES.find(p=>p.id===page) || (page === 'admin' ? ADMIN_PAGE : page === 'nastaveni' ? SETTINGS_PAGE : PAGES[0]);

  // v2.11: hlavička je jen tenký pruh – „← Zpět“ na dlaždice, název stránky a tlačítka stránky.
  // Všechny stránky, účet, FAQ a nahrání trasy jsou v dlaždicovém menu přes celou obrazovku.
  header.innerHTML = `
    <a class="brand-link" href="#" id="hdr-brand" title="Úvodní dlaždice">
      <img class="brand-logo" src="public/img/pms-logo.png" alt="">
      <span class="brand">CendurOFF <span class="brand-sub">${current.label}</span></span>
    </a>
    <div class="site-actions">
      ${page==='atlas' || page==='planovac' ? '<button class="btn solid hdr-up" id="open-upload" type="button">+ Nahrát<span class="hdr-up-l"> ' + (page==='planovac' ? 'GPX' : 'trasu') + '</span></button>' : ''}
      <a class="btn hdr-msg" id="hdr-msg" href="komunita.html#zpravy" title="Zprávy" aria-label="Zprávy" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg><span class="hdr-msg-n" id="hdr-msg-n" hidden></span></a>
      <button class="btn hdr-pts" id="hdr-pts" type="button" title="Tvoje body (kredity)" hidden></button>
      <button class="btn hdr-back" id="hdr-back" type="button" title="Úvodní dlaždice" aria-label="Zpět na úvodní dlaždice"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><defs><linearGradient id="hb-g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4C8A62"/><stop offset="1" stop-color="#26442F"/></linearGradient><linearGradient id="hb-g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8A7A3E"/><stop offset="1" stop-color="#3B3820"/></linearGradient><linearGradient id="hb-g3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5A7A66"/><stop offset="1" stop-color="#25352B"/></linearGradient><linearGradient id="hb-g4" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#D07A43"/><stop offset="1" stop-color="#8F4A26"/></linearGradient></defs><rect x="2.5" y="2.5" width="8.5" height="8.5" rx="2.2" fill="url(#hb-g1)"/><rect x="13" y="2.5" width="8.5" height="8.5" rx="2.2" fill="url(#hb-g2)"/><rect x="2.5" y="13" width="8.5" height="8.5" rx="2.2" fill="url(#hb-g3)"/><rect x="13" y="13" width="8.5" height="8.5" rx="2.2" fill="url(#hb-g4)"/></svg></button>
      <button class="btn" id="open-about" type="button" hidden>O projektu</button>
      <button class="btn user-btn hdr-wide" id="user-chip" type="button" hidden></button>
      <a class="btn hdr-wide" id="login-link" href="index.html${page==='atlas' ? '?atlas=1' : '?next=' + encodeURIComponent(current.href)}" hidden>Přihlásit se</a>
    </div>`;

  // --- dlaždicové menu přes celou obrazovku ---
  if(!document.getElementById('nav-menu-style')){
    document.head.insertAdjacentHTML('beforeend', `<style id="nav-menu-style">
      header.topbar{flex-wrap:nowrap;}
      .hdr-back{flex:none;display:inline-flex;align-items:center;justify-content:center;padding:6px 8px;background:linear-gradient(145deg,#25352B 0%,#1C2A20 55%,#162019 100%);border:1px solid rgba(199,154,62,.55);border-radius:8px;} .hdr-back svg{display:block;} .hdr-back:hover{border-color:#D9BC74;}
      .hdr-pts{flex:none;white-space:nowrap;font-weight:700;}
      .hdr-msg{flex:none;position:relative;display:inline-flex;align-items:center;justify-content:center;padding:6px 10px;}
      .hdr-msg[hidden]{display:none;}
      .hdr-msg-n{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 5px;border-radius:6px;background:#A8572E;color:#fff;font-size:var(--fs-xs);font-weight:800;line-height:18px;text-align:center;}
      .hdr-msg-n[hidden]{display:none;}
      .tm-s{position:relative;}
      /* v5.209: Web = jemně do zlatohnědé, Facebook = jemně do modré (stejné přechody a ohraničení jako ostatní dlaždice) */
      .tm-s.tm-web{background:linear-gradient(145deg,#3A3322 0%,#2B261A 55%,#211E15 100%);border-color:#5E5030;}
      .tm-s.tm-fb{background:linear-gradient(145deg,#25384F 0%,#1B2A3D 55%,#152131 100%);border-color:#36506F;}
      .tm-s[data-n]::after{content:attr(data-n);position:absolute;top:6px;right:8px;min-width:20px;height:20px;padding:0 6px;border-radius:7px;background:#A8572E;color:#fff;font-size:var(--fs-xs);font-weight:800;line-height:20px;text-align:center;}
      .hdr-up{flex:none;white-space:nowrap;}
      @media (max-width:760px){ .hdr-up-l{display:none;} }
      header.topbar .brand-link{min-width:0;overflow:hidden;}
      header.topbar .brand{overflow:hidden;text-overflow:ellipsis;}
      header.topbar .site-actions{flex-wrap:nowrap;margin-left:auto;}
      @media (max-width:760px){ header.topbar .hdr-wide{display:none !important;} header.topbar .site-actions{display:flex;} }
      #tile-menu{position:fixed;inset:0;z-index:5000;background:radial-gradient(75% 85% at 50% 22%,#22372A 0%,#19271E 48%,#101713 100%) #101713;color:#F1EEE2;display:none;
        padding:calc(env(safe-area-inset-top,0px) + 12px) calc(env(safe-area-inset-right,0px) + 12px) calc(env(safe-area-inset-bottom,0px) + 12px) calc(env(safe-area-inset-left,0px) + 12px);
        box-sizing:border-box;font-family:'Roboto',sans-serif;}
      #tile-menu.open{display:grid;}
      #tile-menu{grid-template-columns:1fr;grid-template-rows:auto auto 1fr auto 1fr auto;gap:10px;}
      .tm-head{display:flex;align-items:center;gap:10px;}
      .tm-head img{height:34px;border-radius:3px;}
      .tm-head b{font-family:'Exo 2',sans-serif;font-size:var(--fs-xl);font-weight:700;}
      .tm-head span{margin-left:auto;font-size:var(--fs-sm);color:#C9B87A;text-align:right;}
      .tm-head .tm-uv{margin-left:auto;display:flex;flex-direction:row;flex-wrap:wrap;justify-content:flex-end;align-items:baseline;gap:1px 10px;}
      .tm-head .tm-uv .tm-ver{order:1;} .tm-head .tm-uv #tm-user{order:2;}
      .tm-head .tm-uv span{margin-left:0;}
      .tm-ver{font-size:var(--fs-xs);color:#8E9A86;letter-spacing:0.02em;}
      .tm-ver a{color:#F5D36A;font-weight:700;text-decoration:none;}
      .tm-lbl{font-size:var(--fs-xs);letter-spacing:0.2em;color:#C79A3E;font-weight:700;margin:2px 2px -4px;}
      .tm-grp{display:grid;grid-template-columns:1fr 1fr;gap:10px;min-height:0;}
      .tm-tile{border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;
        gap:4px;padding:10px;text-decoration:none;font-family:'Exo 2',sans-serif;font-weight:800;font-size:var(--fs-lg);line-height:1.1;
        border:1px solid #3A5041;box-sizing:border-box;min-height:0;transition:filter .15s,border-color .15s;
        box-shadow:inset 0 1px 0 rgba(255,255,255,.04),0 6px 18px rgba(0,0,0,.22);}
      .tm-tile:hover,.tm-s:hover{border-color:#D9BC74;}
      .tm-tile small{font-family:'Roboto',sans-serif;font-weight:500;font-size:var(--fs-sm);color:#C3CBBE;}
      .tm-tile:active{filter:brightness(1.1);}
      .tm-an{background:linear-gradient(135deg,#2C523A 0%,#233D2D 50%,#1B2C21 100%);border-color:#6A8159;color:#F6F3E8;font-size:var(--fs-3xl);letter-spacing:0.18em;} .tm-an small{letter-spacing:normal;font-size:var(--fs-sm);} .tm-ap{background:linear-gradient(145deg,#25352B 0%,#1C2A20 55%,#162019 100%);color:#F6F3E8;}
      .tm-rp{background:linear-gradient(145deg,#3B3820 0%,#262B1C 55%,#191F17 100%);border-color:#6E6035;color:#F6F3E8;}
      .tm-grp.tm-one{grid-template-columns:1fr !important;}
      /* příprava: 1 → 2 (šipka mezi dlaždicemi) */
      .tm-steps{position:relative;}
      .tm-steps::after{content:'';position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:34px;height:34px;border-radius:50%;box-sizing:border-box;
        border:1px solid rgba(199,154,62,.6);box-shadow:0 0 0 4px rgba(16,23,19,.55),0 4px 10px rgba(0,0,0,.35);pointer-events:none;
        background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23E0C27A' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 8h11M9.5 4l4 4-4 4'/%3E%3C/svg%3E") center/16px 16px no-repeat,linear-gradient(145deg,#2B3326,#141D17);}
      .tm-tile .tm-n{display:inline-flex;align-items:center;justify-content:center;width:1.6em;height:1.6em;border-radius:50%;font-size:var(--fs-sm);
        background:rgba(199,154,62,.16);border:1px solid rgba(199,154,62,.45);box-sizing:border-box;color:#E0C27A;margin-bottom:2px;}
      .tm-side{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;}
      .tm-s{border-radius:8px;background:linear-gradient(145deg,#25352B 0%,#1C2A20 55%,#162019 100%);border:1px solid #34483A;color:#F1EEE2;display:flex;align-items:center;justify-content:center;transition:border-color .15s;letter-spacing:0.02em;
        text-align:center;padding:12px 8px;font-weight:700;font-size:var(--fs-md);text-decoration:none;font-family:inherit;cursor:pointer;min-height:48px;box-sizing:border-box;}
      /* na šířku: nahoře ATLAS přes dva sloupce, pod ním příprava (1 → 2); vpravo podélné dlaždice
         začínající ve stejné linii jako ATLAS */
      @media (orientation:landscape){
        #tile-menu.open{grid-template-columns:1fr 1fr minmax(150px,0.62fr);grid-template-rows:auto auto 1fr auto 1fr;gap:8px 10px;}
        .tm-head{grid-column:1 / -1;}
        .tm-col{display:contents;}
        .tm-col .tm-lbl{grid-column:1 / 3;margin:0 2px;}
        .tm-col .tm-grp{grid-column:1 / 3;grid-template-columns:1fr 1fr;}
        #tile-menu > .tm-col:nth-child(2) > .tm-lbl{grid-row:2;}
        #tile-menu > .tm-col:nth-child(2) > .tm-grp{grid-row:3;}
        #tile-menu > .tm-col:nth-child(3) > .tm-lbl{grid-row:4;}
        #tile-menu > .tm-col:nth-child(3) > .tm-grp{grid-row:5;}
        .tm-side{grid-column:3;grid-row:3 / 6;grid-template-columns:1fr;grid-auto-rows:1fr;}
      }
      /* velký displej (PC): větší a zvýrazněné logo */
      @media (min-width:900px) and (min-height:600px){
        .tm-head{gap:16px;margin-bottom:8px;}
        .tm-head img{height:84px;width:84px;object-fit:cover;border-radius:50%;border:2px solid rgba(199,154,62,.7);box-shadow:0 0 0 4px rgba(199,154,62,.12);}
        .tm-head b{font-size:2.3rem;letter-spacing:0.06em;}
      }
      @media (orientation:portrait){ .tm-col{display:contents;} }
    </style>`);
  }
  if(!document.getElementById('tile-menu')){
    const T = (cls, id, href, title, sub) =>
      `<a class="tm-tile ${cls}${id===page ? ' cur' : ''}" href="${href}" data-page="${id}">${title}${sub ? '<small>' + sub + '</small>' : ''}</a>`;
    document.body.insertAdjacentHTML('beforeend', `
<div id="tile-menu" role="dialog" aria-modal="true" aria-label="Menu CendurOFF">
  <div class="tm-head"><img src="public/img/pms-logo.png" alt=""><b>CendurOFF</b><div class="tm-uv"><span id="tm-user"></span><small class="tm-ver" id="tm-ver"></small>
</div></div>
  <div class="tm-col"><div class="tm-lbl">NAVIGACE</div><div class="tm-grp tm-one">
    ${T('tm-an','atlas','index.html','ATLAS','mapa, navigace, roadbook, stopař')}
  </div></div>
  <div class="tm-col"><div class="tm-lbl">PŘÍPRAVA TRASY</div><div class="tm-grp tm-steps">
    ${T('tm-ap','planovac','planovac.html','<span class="tm-n">1</span>GPX planner','naplánuj, uprav nebo nahraj trasu')}
    ${T('tm-rp','roadbook','roadbook-planner.html','<span class="tm-n">2</span>Roadbook editor','vytvoř k trase roadbook · jen na PC')}
  </div></div>
  <div class="tm-side">
    <button class="tm-s${page==='nastaveni' ? ' cur' : ''}" id="tm-account" type="button">Můj účet</button>
    <a class="tm-s tm-web${page==='komunita' ? ' cur' : ''}" href="komunita.html">Web</a>
    <a class="tm-s tm-fb" href="https://www.facebook.com/groups/1752507855311941" target="_blank" rel="noopener">Facebook</a>
    <a class="tm-s${page==='faq' ? ' cur' : ''}" href="komunita.html#napoveda">Nápověda</a>
  </div>
</div>`);
  }
  const tiles = document.getElementById('tile-menu');
  // v3.0: dlaždice jsou úvodní stránka webu i aplikace = index.html bez parametrů.
  // Atlas NAVI má adresu index.html?atlas=1 (sdílené odkazy ?trasa=… a přihlášení ?next=… vedou rovnou do Atlasu).
  const ATLAS_URL = 'index.html?atlas=1';
  const isHomeUrl = () => page === 'atlas' && !location.search && !location.hash;
  let user = null;   // přihlášený uživatel (nastaví setUser)
  let tilesPushed = false, tilesHome = false;
  function openTiles(){
    if(tiles.classList.contains('open')) return;
    tiles.classList.add('open');
    appVersionInfo();
    // tlačítko Zpět v telefonu zavře dlaždice (vrátí na stránku)
    try{ history.pushState({ cendurTiles: 1 }, ''); tilesPushed = true; }catch(e){}
  }
  // v5.288: nepřihlášený vidí místo dlaždic úvodní stránku (#uvod v index.html). Kdo má uložené přihlášení, dostane rovnou
  // dlaždice – i když server zrovna neodpovídá (telefon bez signálu).
  const uvod = page === 'atlas' ? document.getElementById('uvod') : null;
  const hasLogin = () => { try{ return !!localStorage.getItem('cenduroff.token'); }catch(e){ return false; } };
  function syncHome(){
    const lp = !!uvod && tilesHome && !user && !hasLogin();
    if(uvod) uvod.hidden = !lp;
    document.body.classList.toggle('uvod-on', lp);
    tiles.classList.toggle('open', tilesHome && !lp);
    tiles.classList.toggle('home', tilesHome && !lp);
  }
  if(uvod){
    uvod.addEventListener('click', e=>{
      const a = e.target.closest('[data-uv]'); if(!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if(a.dataset.uv === 'jak'){ e.preventDefault(); document.getElementById('uv-jak').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
      else if(a.dataset.uv === 'atlas'){ e.preventDefault(); leaveHomeToAtlas(); }
      else if(window.CendurLogin){ e.preventDefault(); window.CendurLogin(); }
    });
    // „Prohlížet trasy bez přihlášení“ na přihlašovací obrazovce vede z úvodní stránky do mapy
    const lc = document.getElementById('login-close');
    if(lc) lc.addEventListener('click', ()=>{ if(!uvod.hidden) leaveHomeToAtlas(); });
  }
  function openHome(){
    tilesHome = true; tilesPushed = false;
    syncHome();
    setTimeout(appVersionInfo, 400);
  }
  function closeTiles(fromPop){
    if(!tiles.classList.contains('open') || tilesHome) return;
    tiles.classList.remove('open');
    if(tilesPushed && !fromPop){ tilesPushed = false; try{ history.back(); }catch(e){} }
    tilesPushed = false;
  }
  // z úvodu (index.html) do Atlasu bez nového načítání stránky – Atlas už pod dlaždicemi běží
  function leaveHomeToAtlas(){
    tilesHome = false;
    syncHome();
    try{ history.pushState(null, '', ATLAS_URL); }catch(e){}
    window.dispatchEvent(new Event('resize'));
  }
  window.addEventListener('popstate', ()=>{
    if(isHomeUrl()){ openHome(); return; }            // Zpět v telefonu z Atlasu → úvodní dlaždice
    if(tiles.classList.contains('open')) closeTiles(true);
  });
  document.getElementById('hdr-back').addEventListener('click', openTiles);
  document.getElementById('hdr-brand').addEventListener('click', e=>{ e.preventDefault(); openTiles(); });
  // dlaždice aktuální stránky = jen zavřít menu
  tiles.querySelectorAll('[data-page]').forEach(a=>{
    if(a.dataset.page === 'atlas') a.setAttribute('href', ATLAS_URL);
    a.addEventListener('click', e=>{
      if(a.dataset.page !== page) return;
      e.preventDefault();
      if(tilesHome) leaveHomeToAtlas(); else closeTiles();
    });
  });
  tiles.querySelectorAll('a.tm-s').forEach(a=> a.addEventListener('click', e=>{
    if(a.classList.contains('cur')){ e.preventDefault(); closeTiles(); }
  }));
  // v5.190: „+ Nahrát trasu“ vede do plánovače (nahrává se tam)
  // v4.92: v plánovači „+ Nahrát GPX“ otevře soubor z zařízení do plánovače (neukládá se, dokud neklepneš na Uložit)
  if(page !== 'atlas'){
    const up = document.getElementById('open-upload');
    if(up) up.addEventListener('click', ()=>{
      const f = page === 'planovac' && document.getElementById('pl-gpx-file');
      if(f) f.click(); else window.CendurPickGpx();
    });
  }
  // v3.2: Nastavení účtu = samostatná stránka nastaveni.html
  document.getElementById('tm-account').addEventListener('click', ()=>{
    if(!user){ goLogin(); return; }
    if(page === 'nastaveni'){ closeTiles(); return; }
    location.href = 'nastaveni.html';
  });
  document.addEventListener('keydown', e=>{ if(e.key==='Escape' && tiles.classList.contains('open') && !document.querySelector('.modal-overlay.open')) closeTiles(); });

  // úvodní stránka: index.html bez parametrů = dlaždice
  if(isHomeUrl()) openHome();

  // --- okna (vloží se jen jednou) ---
  if(!document.getElementById('about-overlay')){
    document.body.insertAdjacentHTML('beforeend', `
<div class="modal-overlay" id="about-overlay">
  <div class="modal about-modal" role="dialog" aria-modal="true" aria-labelledby="about-title">
    <button class="detail-close" id="about-close" type="button" aria-label="Zavřít">×</button>
    <img class="about-logo" src="public/img/pms-logo.png" alt="CendurOFF">
    <h2 id="about-title">O projektu</h2>
    <p class="sub">CendurOFF vytvořila a spravuje parta <strong>Petrol Machine Silesia</strong> —
      skupina lidí, které baví offroad, enduro a objevování tras, které nenajdete na žádné
      turistické mapě.</p>
    <p class="sub">Cílem je vytvořit offroad atlas, kam si každý může nahrát vlastní GPX trasu, ukázat
      ji ostatním a přidat pár fotek z cesty.</p>
    <p class="sub">S připomínkami a nápady na vylepšení nás můžete kontaktovat na našem Facebooku
      <a href="https://www.facebook.com/PetrolMachineSilesia" target="_blank" rel="noopener">Petrol Machine Silesia</a>
      nebo na e-mailu <a href="mailto:petrol.machine@gmail.com">petrol.machine@gmail.com</a>.</p>
    <p class="sub about-soon">Pokud se ti náš projekt líbí, můžeš nás podpořit třeba nákupem
      <a href="komunita.html#merch">merche nebo samolepek CendurOFF</a>.</p>
  </div>
</div>`);
  }

  const aboutOverlay = document.getElementById('about-overlay');
  const userBtn = document.getElementById('user-chip');
  const loginLink = document.getElementById('login-link');
  // v4.2: přihlášení – v Atlasu nad mapou (window.CendurLogin z app.js), jinde přes Atlas a zpět sem
  function goLogin(){
    if(typeof window.CendurLogin === 'function'){ closeTiles(); window.CendurLogin(); return; }
    location.href = page === 'atlas' ? 'index.html?login=1' : 'index.html?next=' + encodeURIComponent(current.href);
  }
  if(loginLink) loginLink.addEventListener('click', e=>{ e.preventDefault(); goLogin(); });

  async function api(url, options){
    const o = Object.assign({ credentials:'include' }, options);
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    if(t) o.headers = Object.assign({}, o.headers, { Authorization: 'Bearer ' + t });
    const res = await fetch(API_URL + url, o);
    let data = null, isJson = false;
    try{ data = await res.json(); isJson = true; }catch(e){}
    if(!res.ok) throw new Error((data && data.error) || 'Něco se pokazilo.');
    if(!isJson) throw new Error('Server neodpověděl správně (zkus to prosím za chvíli).');
    return data;
  }
  function closeOnBackdrop(overlay){ overlay.addEventListener('click', e=>{ if(e.target===overlay) overlay.classList.remove('open'); }); }

  document.getElementById('open-about').addEventListener('click', ()=> aboutOverlay.classList.add('open'));
  document.getElementById('about-close').addEventListener('click', ()=> aboutOverlay.classList.remove('open'));
  closeOnBackdrop(aboutOverlay);

  userBtn.addEventListener('click', ()=>{
    if(!user) return;
    if(page !== 'nastaveni') location.href = 'nastaveni.html';
  });
  document.addEventListener('keydown', e=>{ if(e.key==='Escape') aboutOverlay.classList.remove('open'); });

  // v5.48: počet nepřečtených zpráv a upozornění (odznak u obálky v hlavičce a u dlaždice Web); dotaz jednou za minutu, jen když je stránka vidět
  const msgBtn = document.getElementById('hdr-msg'), msgN = document.getElementById('hdr-msg-n');
  let unreadT = 0;
  function setUnread(n){
    n = Number(n) || 0;
    if(msgN){ msgN.textContent = n > 99 ? '99+' : String(n); msgN.hidden = !n; }
    document.querySelectorAll('.tm-s[href="komunita.html"], .k-tab[data-tab="zpravy"]').forEach(kt => { if(n) kt.dataset.n = n > 99 ? '99+' : n; else delete kt.dataset.n; });
  }
  // v5.56: při vstupu do aplikace / na web vyskočí okno, že přibyly zprávy nebo upozornění (jen když je přibylo od posledního upozornění)
  const onZpravy = () => page === 'komunita' && /^#zpravy/.test(location.hash);
  const plural = (n, a, b, c) => n === 1 ? a : (n >= 2 && n <= 4 ? b : c);
  const ridingNow = () => document.body.classList.contains('nav-on') || !!document.querySelector('.rec-on') || !!(document.getElementById('nv-ride') && document.getElementById('nv-ride').classList.contains('open'));
  function promptUnread(d, tries){
    if(!user || !d) return;
    const key = 'cenduroff.msgPrompt.' + user.id; let last = 0;
    try{ last = Number(localStorage.getItem(key)) || 0; }catch(e){}
    const total = Number(d.total) || 0;
    if(total < last){ try{ localStorage.setItem(key, String(total)); }catch(e){} return; }   // něco přečetl
    if(!total || total === last || onZpravy()) { if(onZpravy()){ try{ localStorage.setItem(key, String(total)); }catch(e){} } return; }
    if(ridingNow()) return;
    if(askEl && !askEl.hidden){ if((tries || 0) < 3) setTimeout(() => promptUnread(d, (tries || 0) + 1), 6000); return; }
    try{ localStorage.setItem(key, String(total)); }catch(e){}
    const parts = [];
    if(d.dm) parts.push(d.dm + ' ' + plural(d.dm, 'nová zpráva', 'nové zprávy', 'nových zpráv'));
    if(d.notif) parts.push(d.notif + ' ' + plural(d.notif, 'nové upozornění', 'nová upozornění', 'nových upozornění'));
    ask({
      title: 'Máš nové zprávy',
      msg: 'Čeká na tebe ' + parts.join(' a ') + '.',
      yes: { label:'Otevřít zprávy', fn: () => { location.href = d.dm ? 'komunita.html#zpravy' : 'komunita.html#zpravy-notif'; } },
      no: { label:'Později' }
    });
  }
  async function refreshUnread(withPrompt){
    if(!user){ if(msgBtn) msgBtn.hidden = true; setUnread(0); return; }
    if(msgBtn) msgBtn.hidden = false;
    try{ const d = await api('/api/messages/unread'); setUnread(d.total); if(withPrompt === true) setTimeout(() => promptUnread(d), 3500); }catch(e){}
  }
  function startUnread(){
    refreshUnread(true);
    if(unreadT) return;
    unreadT = setInterval(() => { if(!document.hidden && user) refreshUnread(); }, 60000);
    document.addEventListener('visibilitychange', () => { if(!document.hidden && user) refreshUnread(true); });
  }

  // v5.50: text → bezpečné HTML s klikacími odkazy (http/https, www., holé domény); vždy do nového okna
  const LINK_RE = /(https?:\/\/[^\s<]+|www\.[^\s<]+|(?<![@\w.\/-])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:cz|com|eu|sk|de|org|net|pl|info|app|io)(?![\w-])(?:[\/?#][^\s<]*)?)/gi;
  function linkify(t){
    const s = String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
    return s.replace(LINK_RE, m => {
      let tail = ''; while(/[.,;:!?)\]]$/.test(m)){ tail = m.slice(-1) + tail; m = m.slice(0, -1); }
      if(!m) return tail;
      const href = /^https?:\/\//i.test(m) ? m : 'https://' + m;
      return '<a href="' + href + '" target="_blank" rel="noopener noreferrer nofollow">' + m + '</a>' + tail;
    });
  }

  // v5.12: počet bodů (kreditů) vedle tlačítka Zpět
  const ptsBtn = document.getElementById('hdr-pts');
  function setPoints(n, unlimited){
    if(!ptsBtn) return;
    if(n == null && !unlimited){ ptsBtn.hidden = true; return; }
    ptsBtn.textContent = unlimited ? '∞ b.' : n + ' b.';
    ptsBtn.hidden = false;
  }
  async function refreshPoints(){
    if(!user){ setPoints(null); return null; }
    try{ const d = await api('/api/points/me'); setPoints(d.balance, d.unlimited); return d; }catch(e){ return null; }
  }
  if(ptsBtn) ptsBtn.addEventListener('click', ()=>{ if(page !== 'nastaveni') location.href = 'nastaveni.html#body'; else { const c = document.getElementById('s-body'); if(c) c.scrollIntoView({ behavior:'smooth' }); } });

  // v5.14: které trasy se zobrazují – Atlas (sdílené) / Moje trasy (osobní) / Vše; volí se v hlavním menu, platí pro Atlas, plánovač i roadbook
  const SCOPE_KEY = 'cenduroff.scope';
  const SCOPE_NOTE = { atlas:'sdílené s ostatními', mine:'jen moje, nikdo jiný je nevidí', all:'veřejné i soukromé trasy dohromady' };
  function scopeMode(){
    if(!user) return 'atlas';
    let v = null; try{ v = localStorage.getItem(SCOPE_KEY); }catch(e){}
    return SCOPE_NOTE[v] ? v : 'atlas';
  }
  function filterScope(list){
    const m = scopeMode();
    if(m === 'all') return list;
    return list.filter(r => m === 'mine' ? r.scope === 'personal' : r.scope !== 'personal');
  }
  // v5.154: přepínač je v nabídce vrstev na mapě (Atlas, plánovač) a vedle výběru mapy v roadbooku; společný kód:
  //  CendurHeader.addScopeMenu(menu) – blok „Zobrazené trasy“ v nabídce vrstev;  CendurHeader.bindScopeSelect(select) – výběr (roadbook)
  const SCOPE_BTNS = [['atlas', 'Veřejné'], ['mine', 'Soukromé'], ['all', 'Vše']];
  const scopeBoxes = [], scopeSels = [];
  function showScope(){
    scopeBoxes.forEach(b => {
      b.hidden = !user;
      b.querySelectorAll('[data-scope]').forEach(x => { const on = x.dataset.scope === scopeMode(); x.classList.toggle('active', on); x.setAttribute('aria-checked', String(on)); });
    });
    scopeSels.forEach(sel => { sel.hidden = !user; sel.value = scopeMode(); });
  }
  function setScope(v){
    if(!SCOPE_NOTE[v] || v === scopeMode()) return;
    try{ localStorage.setItem(SCOPE_KEY, v); }catch(e){}
    showScope();
    window.dispatchEvent(new CustomEvent('cendur:scope'));
  }
  function addScopeMenu(menu){
    if(!menu || menu.querySelector('.scope-opts')) return;
    const box = document.createElement('div');
    box.className = 'scope-opts'; box.hidden = !user;
    box.innerHTML = '<div class="layer-menu-title layer-menu-sep2">Zobrazené trasy</div><div class="scope-row" role="group" aria-label="Které trasy zobrazit">' +
      SCOPE_BTNS.map(x => '<button type="button" class="scope-btn" data-scope="' + x[0] + '" role="menuitemradio">' + x[1] + '</button>').join('') + '</div>';
    const base = menu.querySelector('.base-opts');
    if(base) base.after(box); else menu.appendChild(box);
    box.addEventListener('click', e => { const b = e.target.closest('[data-scope]'); if(b) setScope(b.dataset.scope); });
    scopeBoxes.push(box); showScope();
  }
  function bindScopeSelect(sel){
    if(!sel || scopeSels.includes(sel)) return;
    sel.innerHTML = SCOPE_BTNS.map(x => '<option value="' + x[0] + '">' + x[1] + ' trasy</option>').join('');
    sel.addEventListener('change', () => setScope(sel.value));
    scopeSels.push(sel); showScope();
  }
  (function(){
    const st = document.createElement('style');
    st.textContent = '.scope-opts[hidden]{display:none;}.scope-row{display:flex;gap:4px;padding:2px 8px 6px;}.scope-btn{flex:1;padding:3px 0;border:1px solid var(--line,#e5dcc0);border-radius:5px;background:var(--surface,#fff);font:600 var(--fs-xs) Roboto,sans-serif;color:var(--ink,#1d2b1f);cursor:pointer;}.scope-btn.active{background:var(--moss,#4b6b4b);border-color:var(--moss,#4b6b4b);color:#fff;}';
    document.head.appendChild(st);
  })();

  // v5.30: body z pravidel – prvky s data-pts="klíč" a data-pts-tpl="text {p}" se samy vyplní aktuální hodnotou z adminu
  //  (jedna nepovinná cache v sessionStorage na 5 min)
  let ptsP = null;
  const bodu = n => n + ' ' + (n === 1 ? 'bod' : (n >= 2 && n <= 4) ? 'body' : 'bodů');
  function ptsRules(){
    if(ptsP) return ptsP;
    ptsP = (async () => {
      try{ const c = JSON.parse(sessionStorage.getItem('cenduroff.ptsrules') || 'null'); if(c && Date.now() - c.t < 300000) return c.r; }catch(e){}
      const r = await fetch((window.CENDUROFF_API_URL || '') + '/api/points/rules'); if(!r.ok) throw new Error('rules');
      const d = await r.json(); try{ sessionStorage.setItem('cenduroff.ptsrules', JSON.stringify({ t:Date.now(), r:d })); }catch(e){}
      return d;
    })().catch(() => { ptsP = null; return null; });
    return ptsP;
  }
  function fillPts(force){
    const els = document.querySelectorAll(force ? '[data-pts]' : '[data-pts]:not([data-pts-ok])'); if(!els.length) return;
    ptsRules().then(r => { if(!r) return; els.forEach(el => {
      const n = Number(r[el.dataset.pts]);
      el.dataset.ptsOk = '1';
      if(!n){ el.hidden = true; return; }
      el.textContent = (el.dataset.ptsTpl || '{p}').replace('{p}', bodu(n)).replace('{km}', r.reward_route_min_km || 0);
      el.hidden = false;
    }); });
  }
  { let q = 0; new MutationObserver(() => { if(!q){ q = 1; requestAnimationFrame(() => { q = 0; fillPts(false); }); } }).observe(document.documentElement, { childList:true, subtree:true });
    document.addEventListener('DOMContentLoaded', () => fillPts(false)); }
  // v5.212: jméno uživatele jako odkaz do Zpráv (konverzace s ním); u sebe samého a u smazaných účtů jen text
  function userLink(id, name, selfId){
    const n = String(name == null ? '' : name).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
    const me = selfId != null ? selfId : (user && user.id);
    id = Number(id);
    if(!id || !name || (me != null && Number(me) === id)) return n;
    return '<a class="u-link" href="komunita.html#zpravy-u=' + id + '" title="Napsat zprávu">' + n + '</a>';
  }
  function setUser(u){
    user = u || null;
    if(tilesHome) syncHome();
    showScope();
    if(user){ refreshPoints(); startUnread(); } else { setPoints(null); refreshUnread(); }
    if(user && user.mustChangePassword && page !== 'nastaveni'){ location.replace('nastaveni.html?zmena=1'); return; }   // v4.60: dočasné heslo
    userBtn.hidden = !user;
    loginLink.hidden = !!user;
    if(user) userBtn.textContent = user.displayName + ({ admin:' · admin', moderator:' · moderátor' }[user.role] || '');
    const tu = document.getElementById('tm-user');
    if(tu) tu.textContent = user ? user.displayName + ({ admin:' · admin', moderator:' · moderátor' }[user.role] || '') : '';
    const ta = document.getElementById('tm-account');
    if(ta) ta.textContent = user ? 'Můj účet' : 'Přihlásit se';
    window.dispatchEvent(new Event('resize')); // hlavička mohla změnit výšku (mobil)
  }

  // v4.20: verze v rohu úvodních dlaždic (web · aplikace) a kontrola nové verze aplikace pro Android
  //  nejnovější verzi říká download/app-version.json ({"version":"3.0"}) – mění se spolu s download/CendurOFF.apk
  // jiná doména (GitHub raw) → stáhne Chrome (i aplikace 3.0); název souboru je ve verzi: download/app-version.json → apk
  const APK_BASE = 'https://github.com/Casari704/CendurOFF/raw/main/download/';
  const apkUrl = d => APK_BASE + ((d && d.apk) || 'CendurOFF.apk');
  const verCmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for(let i = 0; i < Math.max(x.length, y.length); i++){ const d = (x[i] || 0) - (y[i] || 0); if(d) return d; } return 0; };
  function appVersionInfo(){
    const el = document.getElementById('tm-ver'); if(!el) return;
    let app = null; try{ if(window.CendurApp && window.CendurApp.version) app = String(window.CendurApp.version()); }catch(e){}
    const web = window.CENDUROFF_WEB_VERSION || '';
    el.textContent = 'web ' + web + (app ? ' · aplikace ' + app : '');
    if(!app) return;
    fetch('download/app-version.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => {
      if(!d || !d.version || verCmp(d.version, app) <= 0) return;
      el.innerHTML = '';
      el.append('web ' + web + ' · aplikace ' + app + ' · ');
      const a = document.createElement('a'); a.href = apkUrl(d); a.textContent = '⬆ nová ' + d.version; el.append(a);
      // nabídka jednou za verzi, jen na úvodních dlaždicích (ne při jízdě)
      let seen = null; try{ seen = localStorage.getItem('cenduroff.appUpdateAsked'); }catch(e){}
      if(seen === d.version || !tilesHome) return;
      try{ localStorage.setItem('cenduroff.appUpdateAsked', d.version); }catch(e){}
      ask({ title: 'Nová verze aplikace ' + d.version, msg: 'Máš verzi ' + app + '. Stáhni novou a nainstaluj ji přes starou – účet i nastavení zůstanou.',
        yes: { label: 'Stáhnout', fn: () => { location.href = apkUrl(d); } }, no: { label: 'Později' } });
    }).catch(() => {});
  }

  // v4.84: povinná aktualizace aplikace + odkazy ke stažení s aktuálním názvem souboru (data-apk)
  //  app-version.json: { "version":"3.3", "apk":"CendurOFF-3.3.apk", "min":"3.3" (volitelné; jinak platí version) }
  //  aplikace se starší verzí dostane okno bez možnosti pokračovat; bez signálu (nejde stáhnout JSON) se nic neblokuje
  (function enforceApp(){
    fetch('download/app-version.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => {
      if(!d || !d.version) return;
      document.querySelectorAll('a[data-apk]').forEach(a => { if(d.apk){ a.href = 'download/' + d.apk; if(a.classList.contains('f-dl')) a.textContent = '⬇ Stáhnout ' + d.apk; } });
      // v5.07: uvnitř aplikace WebView stažení z vlastní domény neotevře → stejně jako okno „Nová verze“ jdeme na GitHub (stáhne Chrome)
      document.querySelectorAll('a[data-apk]').forEach(a => a.addEventListener('click', e => {
        let inApp = false; try{ inApp = !!(window.CendurApp && window.CendurApp.version); }catch(x){}
        if(inApp){ e.preventDefault(); location.href = apkUrl(d); }
      }));
      let app = null; try{ if(window.CendurApp && window.CendurApp.version) app = String(window.CendurApp.version()); }catch(e){}
      if(!app || verCmp(d.min || d.version, app) <= 0) return;
      if(document.getElementById('c-force')) return;
      const el = document.createElement('div');
      el.id = 'c-force'; el.className = 'c-ask'; el.style.zIndex = '99999'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-modal', 'true');
      el.innerHTML = '<div class="c-ask-box"><b>Je potřeba aktualizovat aplikaci</b><p class="c-ask-msg"></p><div class="c-ask-row"><button type="button" class="c-ask-yes">Stáhnout aktualizaci</button></div></div>';
      el.querySelector('.c-ask-msg').textContent = 'Máš verzi ' + app + ', aktuální je ' + d.version + '. Stáhni novou a nainstaluj ji přes starou – účet i nastavení zůstanou.';
      el.querySelector('.c-ask-yes').addEventListener('click', () => { location.href = apkUrl(d); });
      document.body.appendChild(el);
    }).catch(() => {});
  })();

  // v4.3.1: sdílené potvrzovací okno (Atlas i Roadbook NAVI) – titulek, text, 1–2 tlačítka a křížek
  //  ask({ title, msg, icon, list:[{icon,name,desc}], yes:{label, fn}, no:{label, fn}, onClose })
  let askEl = null, askOpts = null, askAt = 0, askTimer = 0;
  function askClose(viaX){
    if(askTimer){ clearInterval(askTimer); askTimer = 0; }
    if(!askEl || askEl.hidden) return;
    askEl.hidden = true;
    const o = askOpts; askOpts = null;
    if(viaX && o && o.onClose) o.onClose();
  }
  function ask(o){
    if(!askEl){
      askEl = document.createElement('div');
      askEl.className = 'c-ask'; askEl.hidden = true;
      askEl.setAttribute('role', 'dialog'); askEl.setAttribute('aria-modal', 'true'); askEl.setAttribute('aria-labelledby', 'c-ask-t');
      askEl.innerHTML = '<div class="c-ask-box"><button type="button" class="c-ask-x" aria-label="Zavřít">×</button>' +
        '<div class="c-ask-icon" hidden></div><b id="c-ask-t"></b><p class="c-ask-msg"></p><ul class="c-ask-list" hidden></ul><div class="c-ask-choices" hidden></div><div class="c-ask-row"><button type="button" class="c-ask-yes"></button><button type="button" class="c-ask-no"></button></div></div>';
      document.body.appendChild(askEl);
      askEl.querySelector('.c-ask-x').addEventListener('click', () => askClose(true));
      // klik do tmavého pozadí zavře – ale ne „dojezd“ ťuknutí, které okno právě otevřelo
      askEl.addEventListener('click', e => { if(e.target === askEl && Date.now() - askAt > 600) askClose(true); });
      document.addEventListener('keydown', e => { if(e.key === 'Escape') askClose(true); });
      ['yes', 'no'].forEach(k => askEl.querySelector('.c-ask-' + k).addEventListener('click', () => {
        const fn = askOpts && askOpts[k] && askOpts[k].fn; askClose(false); if(fn) fn();
      }));
    }
    // nové okno nahradí případné otevřené (bez onClose toho starého)
    if(askTimer){ clearInterval(askTimer); askTimer = 0; }
    askOpts = o || {};
    askEl.querySelector('#c-ask-t').textContent = askOpts.title || '';
    askEl.querySelector('.c-ask-msg').textContent = askOpts.msg || '';
    // v4.4: velká ikona nahoře (odznaky) a seznam položek { icon, name, desc }
    const ic = askEl.querySelector('.c-ask-icon'); ic.hidden = !askOpts.icon; ic.textContent = askOpts.icon || '';
    const ul = askEl.querySelector('.c-ask-list'); const items = Array.isArray(askOpts.list) ? askOpts.list : [];
    ul.hidden = !items.length; ul.innerHTML = '';
    items.forEach(it => { const li = document.createElement('li'); li.innerHTML = '<span></span><div><b></b><small></small></div>';
      li.querySelector('span').textContent = it.icon || ''; li.querySelector('b').textContent = it.name || ''; li.querySelector('small').textContent = it.desc || ''; ul.appendChild(li); });
    askEl.classList.toggle('c-ask-badge', !!askOpts.icon);
    // v4.15: víc velkých voleb pod sebou / vedle sebe (na šířku) – choices:[{icon, label, sub, cls, fn}]
    const ch = askEl.querySelector('.c-ask-choices'); const chs = Array.isArray(askOpts.choices) ? askOpts.choices : [];
    ch.hidden = !chs.length; ch.innerHTML = '';
    chs.forEach(c => { const b = document.createElement('button'); b.type = 'button'; b.className = 'c-ask-ch' + (c.cls ? ' ' + c.cls : '');
      b.innerHTML = '<span class="c-ask-ch-i"></span><span class="c-ask-ch-t"><b></b><small></small></span>';
      b.querySelector('.c-ask-ch-i').textContent = c.icon || ''; b.querySelector('b').textContent = c.label || ''; b.querySelector('small').textContent = c.sub || '';
      b.addEventListener('click', () => { if(Date.now() - askAt < 350) return; askClose(false); if(c.fn) c.fn(); });
      ch.appendChild(b);
      // v4.15: odpočet v tlačítku („Ne · 10“) – po doběhnutí se okno samo zavře, jako by se klepnulo
      if(c.countdown > 0){
        let left = Math.round(c.countdown); const t = b.querySelector('b');
        const show = () => { t.textContent = (c.label || '') + ' · ' + left; };
        show();
        if(askTimer) clearInterval(askTimer);
        askTimer = setInterval(() => { left--; if(left > 0){ show(); return; } askClose(false); if(c.fn) c.fn(); }, 1000);
      } });
    // v4.85: řádky s titulkem a dvojicí tlačítek – rows:[{ title, sub, buttons:[{ label, cls, fn }] }] (+ závěrečné „Zrušit“ = cancel)
    const rows = Array.isArray(askOpts.rows) ? askOpts.rows : [];
    if(rows.length){
      ch.hidden = false; ch.innerHTML = '';
      rows.forEach(r => {
        const w = document.createElement('div'); w.className = 'c-ask-rw';
        const h = document.createElement('div'); h.className = 'c-ask-rw-h';
        const t = document.createElement('b'); t.textContent = r.title || ''; h.appendChild(t);
        if(r.sub){ const s = document.createElement('small'); s.textContent = r.sub; h.appendChild(s); }
        w.appendChild(h);
        const bs = document.createElement('div'); bs.className = 'c-ask-rw-b';
        (r.buttons || []).forEach(c => {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'c-ask-rwb' + (c.cls ? ' ' + c.cls : ''); b.textContent = c.label || '';
          b.addEventListener('click', () => { if(Date.now() - askAt < 350) return; askClose(false); if(c.fn) c.fn(); });
          bs.appendChild(b);
        });
        w.appendChild(bs); ch.appendChild(w);
      });
      const cb = document.createElement('button'); cb.type = 'button'; cb.className = 'c-ask-rwc'; cb.textContent = (askOpts.cancel && askOpts.cancel.label) || 'Zrušit';
      cb.addEventListener('click', () => { askClose(true); });
      ch.appendChild(cb);
    }
    askEl.classList.toggle('c-ask-rows', !!rows.length);
    askEl.classList.toggle('c-ask-multi', !!chs.length || !!rows.length);
    askEl.querySelector('.c-ask-row').hidden = !!chs.length || !!rows.length;
    const y = askEl.querySelector('.c-ask-yes'), n = askEl.querySelector('.c-ask-no');
    y.textContent = askOpts.yes ? askOpts.yes.label : 'OK';
    n.hidden = !askOpts.no; n.textContent = askOpts.no ? askOpts.no.label : '';
    askEl.querySelector('.c-ask-row').classList.toggle('one', !askOpts.no);
    askEl.hidden = false; askAt = Date.now();
    try{ ((chs.length || rows.length) ? ch.querySelector('button') : y).focus({ preventScroll:true }); }catch(e){}
  }
  const askOpen = () => !!(askEl && !askEl.hidden);

  window.CendurHeader = { userLink, addScopeMenu, bindScopeSelect, linkify, refreshUnread, ptsRules, bodu, scopeMode, filterScope, setPoints, refreshPoints, setUser, page, openTiles, closeTiles, ask, askClose: () => askClose(false), askOpen };

  if(header.dataset.auth === 'auto'){
    api('/api/auth/me').then(setUser).catch(()=> setUser(null));
  }
})();
