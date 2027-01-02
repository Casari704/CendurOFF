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
    if(window.CendurPrechod) CendurPrechod.start('planovac.html?nahrat=1'); else location.href = 'planovac.html?nahrat=1';
  });
  inp.click();
};
// ---------------------------------------------------------------
// Společná hlavička pro Atlas (index.html), Plánovač (planovac.html), Merch (komunita.html #merch)
// a od v2.0 i Roadbook editor / Roadbook NAVI. Stránky jsou v MENU (v5.297: vysouvací seznam místo dlaždic).
//
// Na stránce stačí prázdný <header class="topbar" data-page="atlas|planovac|merch"></header>
// a načíst tento skript (po public/config.js). Skript doplní:
//   - logo + název stránky u loga,
//   - MENU: Úvod, Atlas, Přidat trasu, Přehled tras, Roadbook editor | Komunita, Facebook | Můj účet, dole Odhlásit se,
//   - tlačítko „+ Přidat trasu“ s volbou Nakreslit / Nahrát GPX (Atlas, Přehled tras) nebo „+ Nahrát GPX“ (plánovač) a „Přihlásit se“ (účet je v MENU),
//   - okno „O projektu“ a okno „Nastavení účtu“ (změna hesla).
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
      const TABS = [['aktuality','Aktuality'],['top10','TOP 10'],['trasy','Trasy'],['zpravy','Zprávy'],['lide','Lidé'],['recenze','Recenze'],['srazy','Akce'],['zavody','Závody'],['mista','Místa'],['merch','Merch'],['napoveda','Nápověda']];
      const wrap = document.createElement('div');
      wrap.className = 'k-wrap k-navbar';
      wrap.style.paddingBottom = '0';
      wrap.innerHTML = '<div class="k-apps" aria-label="Navigace"><span>Navigace:</span><a href="index.html?atlas=1">Atlas</a><a href="planovac.html">Nakreslit trasu</a><a href="roadbook-planner.html">Roadbook</a></div>' +
        '<nav class="k-tabs" aria-label="Komunita"><span class="k-nav-l">Komunita:</span>' + TABS.map(t => '<a class="k-tab" href="komunita.html#' + t[0] + '">' + t[1] + '</a>').join('') + '</nav>';
      header.insertAdjacentElement('afterend', wrap);
    }catch(e){}
  }
  // pořadí v nabídce: Atlas | Roadbook | Merch + FAQ (skupiny oddělené čárou)
  const PAGES = [
    { id:'atlas',    label:'Atlas',         href:'index.html?atlas=1' },
    { id:'planovac', label:'Plánovač', href:'planovac.html' },
    { id:'prehled',  label:'Přehled tras',  href:'prehled.html' }
  ];
  // stránky Roadbooku (v2.0)
  const MENU_PAGES = [
    { id:'roadbook',      label:'Roadbook editor',  href:'roadbook-planner.html' }
    // v4.26: Roadbook NAVI už není samostatná stránka – jízda podle roadbooku se otevírá v Atlasu (public/rb-ride.js)
  ];
  const HELP_PAGES = [
    { id:'komunita', label:'Komunita',      href:'komunita.html' },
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

  // v2.11: hlavička je jen tenký pruh – název stránky, tlačítka stránky a MENU.
  header.innerHTML = `
    <a class="brand-link" href="#" id="hdr-brand" title="Menu">
      <span class="brand"><span class="co-logo" role="img" aria-label="CendurOFF"><i aria-hidden="true">Cendur</i><i aria-hidden="true">OFF</i></span><span class="brand-sub">${current.label}</span></span>
    </a>
    <div class="site-actions">
      ${page==='atlas' || page==='planovac' || page==='prehled' ? '<button class="btn solid hdr-up" id="open-upload" type="button">' + (page==='planovac' ? '+ Nahrát<span class="hdr-up-l"> GPX</span>' : '+ Přidat<span class="hdr-up-l"> trasu</span> <span class="hdr-up-v" aria-hidden="true">▾</span>') + '</button>' : ''}
      <a class="btn hdr-msg" id="hdr-msg" href="komunita.html#zpravy" title="Zprávy" aria-label="Zprávy" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg><span class="hdr-msg-n" id="hdr-msg-n" hidden></span></a>
      <button class="btn hdr-pts" id="hdr-pts" type="button" title="Tvoje body (kredity)" hidden></button>
      <button class="btn hdr-menu" id="hdr-menu" type="button" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>MENU</span></button>
      <button class="btn" id="open-about" type="button" hidden>O projektu</button>
      <a class="btn hdr-wide" id="login-link" href="index.html${page==='atlas' ? '?atlas=1' : '?next=' + encodeURIComponent(current.href)}" hidden>Přihlásit se</a>
    </div>`;

  // --- MENU: panel vysunutý zprava (v5.297) ---
  if(!document.getElementById('nav-menu-style')){
    document.head.insertAdjacentHTML('beforeend', `<style id="nav-menu-style">
      header.topbar{flex-wrap:nowrap;}
      .hdr-menu{flex:none;display:inline-flex;align-items:center;gap:7px;font-weight:700;letter-spacing:.06em;border:1px solid rgba(255,255,255,0.38);} .hdr-menu svg{display:block;} .hdr-menu:hover{border-color:#F7F3E3;}
      @media (max-width:760px){ .hdr-menu svg{display:none;} .hdr-menu{letter-spacing:.03em;} }
      .hdr-pts{flex:none;white-space:nowrap;font-weight:700;}
      .hdr-msg{flex:none;position:relative;display:inline-flex;align-items:center;justify-content:center;padding:6px 10px;}
      .hdr-msg[hidden]{display:none;}
      .hdr-msg-n{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 5px;border-radius:0;background:#FF6600;color:#0B2B1F;font-size:var(--fs-xs);font-weight:800;line-height:18px;text-align:center;}
      .hdr-msg-n[hidden]{display:none;}
      .hdr-up{flex:none;white-space:nowrap;}
      @media (max-width:760px){ .hdr-up-l{display:none;} }
      header.topbar .brand-link{min-width:0;overflow:hidden;}
      header.topbar .brand{overflow:hidden;text-overflow:ellipsis;}
      header.topbar .site-actions{flex-wrap:nowrap;margin-left:auto;}
      @media (max-width:760px){ header.topbar .hdr-wide{display:none !important;} header.topbar .site-actions{display:flex;} }
      #site-menu{position:fixed;inset:0;z-index:5000;visibility:hidden;background:rgba(11,43,31,0);transition:background .18s,visibility 0s .18s;font-family:'Barlow',sans-serif;}
      #site-menu.open{visibility:visible;background:rgba(11,43,31,.55);transition:background .18s;}
      .sm-box{position:absolute;top:0;right:0;bottom:0;width:min(340px,88vw);box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;color:#FFFFFF;
        background:#0E3B2A;border-left:8px solid #FF6600;box-shadow:-10px 0 30px rgba(0,0,0,.4);
        padding:calc(env(safe-area-inset-top,0px) + 12px) calc(env(safe-area-inset-right,0px) + 12px) calc(env(safe-area-inset-bottom,0px) + 14px) 12px;
        transform:translateX(100%);transition:transform .18s ease-out;display:flex;flex-direction:column;}
      #site-menu.open .sm-box{transform:none;}
      @media (prefers-reduced-motion:reduce){ #site-menu,.sm-box{transition:none !important;} }
      .sm-head{display:flex;align-items:center;gap:10px;padding:0 0 10px 6px;}
      .sm-head .co-logo{font-size:23px;}
      .sm-head div{flex:1;min-width:0;}
      .sm-head #sm-user{display:block;margin-top:4px;font-size:var(--fs-sm);color:#CFDDD4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .sm-x{flex:none;width:44px;height:44px;border:0;border-radius:0;background:none;color:#FFFFFF;font-size:26px;line-height:1;cursor:pointer;}
      .sm-x:hover{background:rgba(255,255,255,.08);}
      .sm-sep{border:0;border-top:1px solid rgba(255,255,255,0.14);margin:7px 6px;width:auto;}
      .sm-i{display:flex;align-items:center;gap:13px;width:100%;min-height:48px;box-sizing:border-box;padding:6px 10px;border:0;border-radius:0;background:none;color:#FFFFFF;
        font:400 var(--fs-lg)/1.3 Anton,Impact,sans-serif;text-transform:uppercase;letter-spacing:.05em;text-align:left;text-decoration:none;cursor:pointer;}
      .sm-i svg{flex:none;width:22px;height:22px;fill:none;stroke:#F7F3E3;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;}
      .sm-i span{flex:1;min-width:0;} .sm-i small{display:block;margin-top:1px;font:500 var(--fs-sm)/1.3 'Barlow',sans-serif;text-transform:none;letter-spacing:0;color:#CFDDD4;}
      .sm-i:hover{background:rgba(255,255,255,.07);} .sm-i.cur{background:#F7F3E3;color:#0E3B2A;} .sm-i.cur svg{stroke:#0E3B2A;} .sm-i.cur small{color:#3E4B44;}
      .sm-i:focus-visible,.sm-x:focus-visible{outline:2px solid #F7F3E3;outline-offset:-2px;}
      .sm-i[data-n]::after{content:attr(data-n);min-width:20px;height:20px;padding:0 6px;box-sizing:border-box;border-radius:0;background:#FF6600;color:#0B2B1F;font-size:var(--fs-xs);line-height:20px;text-align:center;}
      .sm-out{margin-top:auto;} .sm-out[hidden]{display:none;} .sm-out:not([hidden]) + .sm-ver{margin-top:0;}
      .sm-ver{margin-top:auto;padding:12px 10px 0;font-size:var(--fs-xs);color:#CFDDD4;} .sm-ver a{color:#F7F3E3;font-weight:700;text-decoration:none;}
      @media (max-height:560px){ .sm-i{min-height:42px;padding:4px 10px;} }
      /* + Přidat trasu: Nakreslit / Nahrát GPX */
      .route-new-pop{position:fixed;z-index:5050;width:270px;box-sizing:border-box;padding:6px;border:0;border-top:5px solid #FF6600;border-radius:0;background:#fff;box-shadow:0 12px 32px rgba(0,0,0,.55);}
      /* v5.328: podnabídka je bílá, aby nesplývala se zeleným menu */
      .route-new-pop .sm-i{color:#0E3B2A;} .route-new-pop .sm-i svg{stroke:#0E3B2A;} .route-new-pop .sm-i small{color:#4F5B54;}
      .route-new-pop .sm-i:hover{background:#FFE3CF;} .route-new-pop .sm-i:focus-visible{outline-color:#0E3B2A;}
      .route-new-pop[hidden]{display:none;}
      body.uvod-in #uvod [data-uv="login"]{display:none !important;} body:not(.uvod-in) #uvod .uv-close{display:none !important;}
    </style>`);
  }
  const ICON = {
    atlas:'<path d="m9 4-6 2.5v13L9 17l6 3 6-2.5v-13L15 7 9 4zM9 4v13M15 7v13"/>', add:'<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    draw:'<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1zM14 7l3 3"/>', gpx:'<path d="M12 15V4M8 8l4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    prehled:'<path d="M5 19c0-6 14-4 14-14"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/>', roadbook:'<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4zM9 9h6M9 13h6"/>',
    komunita:'<circle cx="9" cy="8" r="3.2"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.2a3 3 0 0 1 0 5.6M17.5 14c2.1.7 3.5 2.5 3.5 5"/>',
   fb:'<path d="M14 21v-7h3l.5-3.5H14V8.3c0-1 .4-1.8 1.9-1.8h1.8V3.3A20 20 0 0 0 15 3.1c-2.7 0-4.5 1.6-4.5 4.7v2.7h-3V14h3v7z"/>',
    uvod:'<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>', odhlasit:'<path d="M14 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h8M10.5 12H21M17 8l4 4-4 4"/>', ucet:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/>'
  };
  const inner = (ic, title, sub) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[ic] + '</svg><span>' + title + (sub ? '<small>' + sub + '</small>' : '') + '</span>';
  const ATLAS_URL = 'index.html?atlas=1', UVOD_URL = 'index.html?uvod=1';
  if(!document.getElementById('site-menu')){
    const M = (id, ic, href, title, sub, ext) => '<a class="sm-i' + (id === page ? ' cur' : '') + '" data-page="' + id + '" href="' + href + '"' + (id === page ? ' aria-current="page"' : '') + (ext ? ' target="_blank" rel="noopener"' : '') + '>' + inner(ic, title, sub) + '</a>';
    document.body.insertAdjacentHTML('beforeend', `
<div id="site-menu" role="dialog" aria-modal="true" aria-label="Menu CendurOFF">
  <nav class="sm-box">
    <div class="sm-head"><div><span class="co-logo" role="img" aria-label="CendurOFF"><i aria-hidden="true">Cendur</i><i aria-hidden="true">OFF</i></span><span id="sm-user"></span></div><button class="sm-x" id="sm-close" type="button" aria-label="Zavřít menu">×</button></div>
    ${M('uvod','uvod',UVOD_URL,'Úvod','co je CendurOFF a jak funguje')}
    ${M('atlas','atlas',ATLAS_URL,'Atlas','mapa tras a navigace')}
    <button class="sm-i" id="menu-route-new" type="button">${inner('add','Přidat trasu','nakreslit nebo nahrát GPX')}</button>
    ${M('prehled','prehled','prehled.html','Přehled tras','celá síť s čísly na jedné mapě')}
    ${M('roadbook','roadbook','roadbook-planner.html','Roadbook editor','jen na počítači')}
    <hr class="sm-sep">
    ${M('komunita','komunita','komunita.html','Komunita','aktuality, zprávy, nápověda, merch')}
    ${M('zavod','prehled','komunita.html#zavody','Závody','přihlášení, jízda a výsledky')}
    ${M('fb','fb','https://www.facebook.com/groups/1752507855311941','Facebook','',true)}
    <hr class="sm-sep">
    <button class="sm-i${page==='nastaveni' ? ' cur' : ''}" id="sm-account" type="button">${inner('ucet','Můj účet')}</button>
    <button class="sm-i sm-out" id="sm-logout" type="button" hidden>${inner('odhlasit','Odhlásit se')}</button>
    <div class="sm-ver" id="sm-ver"></div>
  </nav>
</div>`);
  }
  const menu = document.getElementById('site-menu'), menuBtns = () => document.querySelectorAll('#hdr-menu,#menu-btn');
  let user = null;   // přihlášený uživatel (nastaví setUser)
  let menuPushed = false;
  const menuOpen = () => menu.classList.contains('open');
  function openMenu(){
    if(menuOpen()) return;
    closeAdd();
    menu.classList.add('open'); menuBtns().forEach(b => b.setAttribute('aria-expanded', 'true'));
    appVersionInfo();
    // tlačítko Zpět v telefonu zavře menu (vrátí na stránku)
    try{ history.pushState({ cendurMenu: 1 }, ''); menuPushed = true; }catch(e){}
  }
  function closeMenu(fromPop){
    if(!menuOpen()) return;
    menu.classList.remove('open'); menuBtns().forEach(b => b.setAttribute('aria-expanded', 'false'));
    if(menuPushed && !fromPop){ menuPushed = false; try{ history.back(); }catch(e){} }
    menuPushed = false;
  }

  // v5.297: index.html bez parametrů → přihlášený vidí rovnou mapu, nepřihlášený Úvod (#uvod v index.html).
  // Úvod si z menu otevře každý: index.html?uvod=1. Atlas má adresu index.html?atlas=1 (sdílené odkazy ?trasa=… vedou rovnou do něj).
  // Kdo má uložené přihlášení, dostane mapu hned – i když server zrovna neodpovídá (telefon bez signálu).
  const isHomeUrl = () => page === 'atlas' && !location.search && !location.hash;
  const isUvodUrl = () => page === 'atlas' && new URLSearchParams(location.search).get('uvod') === '1';
  const uvod = page === 'atlas' ? document.getElementById('uvod') : null;
  const hasLogin = () => { try{ return !!localStorage.getItem('cenduroff.token'); }catch(e){ return false; } };
  let home = '';   // '' = Atlas, 'auto' = Úvod jen pro nepřihlášené, 'uvod' = Úvod pro všechny
  function syncHome(){
    if(!uvod) return;
    const known = !!user || hasLogin(), show = home === 'uvod' || (home === 'auto' && !known);
    uvod.hidden = !show;
    document.body.classList.toggle('uvod-on', show);
    document.body.classList.toggle('uvod-in', known);
  }
  function setHome(v){ home = v; syncHome(); if(v) window.scrollTo(0, 0); }
  // z Úvodu do Atlasu bez nového načítání stránky – Atlas už pod ním běží
  function leaveHomeToAtlas(){
    setHome('');
    try{ history.pushState(null, '', ATLAS_URL); }catch(e){}
    window.dispatchEvent(new Event('resize'));
  }
  if(uvod){
    uvod.addEventListener('click', e=>{
      const a = e.target.closest('[data-uv]'); if(!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if(a.dataset.uv === 'jak'){ e.preventDefault(); document.getElementById('uv-jak').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
      else if(a.dataset.uv === 'atlas'){ e.preventDefault(); leaveHomeToAtlas(); }
      else if(window.CendurLogin){ e.preventDefault(); home = 'auto'; window.CendurLogin(); }   // po přihlášení rovnou mapa
    });
    // „Prohlížet trasy bez přihlášení“ na přihlašovací obrazovce vede z úvodní stránky do mapy
    const lc = document.getElementById('login-close');
    if(lc) lc.addEventListener('click', ()=>{ if(!uvod.hidden) leaveHomeToAtlas(); });
  }
  window.addEventListener('popstate', ()=>{
    closeMenu(true);
    setHome(isUvodUrl() ? 'uvod' : isHomeUrl() ? 'auto' : '');
  });
  menu.addEventListener('click', e=>{ if(e.target === menu) closeMenu(); });
  document.getElementById('sm-close').addEventListener('click', ()=> closeMenu());
  document.getElementById('hdr-menu').addEventListener('click', openMenu);
  document.getElementById('hdr-brand').addEventListener('click', e=>{ e.preventDefault(); openMenu(); });
  menu.querySelectorAll('a[data-page]').forEach(a=> a.addEventListener('click', e=>{
    if(e.ctrlKey || e.metaKey || e.shiftKey) return;
    if(a.dataset.page === 'uvod' && uvod){   // v Atlasu bez načítání stránky; položka historie po menu se využije pro Úvod
      e.preventDefault();
      const reuse = menuPushed; closeMenu(true);
      try{ history[reuse ? 'replaceState' : 'pushState'](null, '', UVOD_URL); }catch(x){}
      uvod.scrollTop = 0; setHome('uvod'); uvod.scrollTop = 0;
      return;
    }
    if(a.dataset.page === page){ e.preventDefault(); closeMenu(); }   // tahle stránka = jen zavřít menu
    else if(a.dataset.page === 'fb') closeMenu();
  }));

  // --- + Přidat trasu: Nakreslit novou / Nahrát GPX ---
  let addPop = null, addAnchor = null;
  function closeAdd(){ if(addPop && !addPop.hidden){ addPop.hidden = true; if(addAnchor) addAnchor.setAttribute('aria-expanded', 'false'); } }
  function placeAdd(){
    const r = addAnchor.getBoundingClientRect(), w = 270, h = addPop.offsetHeight;
    addPop.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    addPop.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - h - 8)) + 'px';
  }
  function openAdd(anchor){
    if(window.CendurPrechod && CendurPrechod.blocked()) return;
    if(!addPop){
      addPop = document.createElement('div'); addPop.className = 'route-new-pop'; addPop.hidden = true; addPop.setAttribute('role', 'menu');
      addPop.innerHTML = '<a class="sm-i" role="menuitem" href="planovac.html">' + inner('draw', 'Nakreslit novou', 'klikáním do mapy') + '</a>' +
        '<button class="sm-i" role="menuitem" type="button">' + inner('gpx', 'Nahrát GPX', 'soubor z telefonu nebo počítače') + '</button>';
      document.body.appendChild(addPop);
      addPop.querySelector('a').addEventListener('click', e=>{ closeAdd();
        if(page === 'planovac'){ e.preventDefault(); closeMenu(); }
        else if(window.CendurPrechod && !(e.ctrlKey || e.metaKey || e.shiftKey)){ e.preventDefault(); CendurPrechod.start('planovac.html'); }   // z Atlasu na stejné místo mapy
      });
      addPop.querySelector('button').addEventListener('click', ()=>{ closeAdd(); closeMenu(); pickGpx(); });
      document.addEventListener('click', e=>{ if(!addPop.contains(e.target) && !(addAnchor && addAnchor.contains(e.target))) closeAdd(); });
      window.addEventListener('resize', closeAdd);
    }
    if(!addPop.hidden){ closeAdd(); return; }
    addAnchor = anchor; anchor.setAttribute('aria-haspopup', 'true'); anchor.setAttribute('aria-expanded', 'true');
    addPop.hidden = false; placeAdd();
  }
  // v4.92: v plánovači se soubor otevře rovnou do plánu (neukládá se, dokud neklepneš na Uložit)
  function pickGpx(){ const f = page === 'planovac' && document.getElementById('pl-gpx-file'); if(f) f.click(); else window.CendurPickGpx(); }
  {
    const up = document.getElementById('open-upload');
    if(up) up.addEventListener('click', ()=>{ if(page === 'planovac') pickGpx(); else openAdd(up); });
    // pozor: označení se slovem „add“ (dřív sm-add) skrývaly některé blokátory reklam
    const sa = document.getElementById('menu-route-new'); sa.addEventListener('click', ()=> openAdd(sa));
  }
  // v3.2: Nastavení účtu = samostatná stránka nastaveni.html
  // v5.325: odhlášení je dole v menu (dřív v Můj účet → Nastavení); při jízdě a v kreslení se nejdřív zeptá
  async function logout(){
    try{ await api('/api/auth/logout', { method:'POST' }); }catch(e){}
    try{ localStorage.removeItem('cenduroff.token'); }catch(e){}
    location.href = 'index.html';
  }
  document.getElementById('sm-logout').addEventListener('click', ()=>{
    if(!ridingNow() && page !== 'planovac' && page !== 'roadbook'){ logout(); return; }
    closeMenu();
    ask({ title:'Odhlásit se?', msg: ridingNow() ? 'Právě běží navigace nebo záznam jízdy.' : 'Rozdělanou práci si nejdřív ulož.', yes:{ label:'Odhlásit se', fn:logout }, no:{ label:'Zůstat' } });
  });
  document.getElementById('sm-account').addEventListener('click', ()=>{
    if(!user){ goLogin(); return; }
    if(page === 'nastaveni'){ closeMenu(); return; }
    location.href = 'nastaveni.html';
  });
  document.addEventListener('keydown', e=>{
    if(e.key !== 'Escape' || document.querySelector('.modal-overlay.open')) return;
    if(addPop && !addPop.hidden) closeAdd(); else closeMenu();
  });

  if(isUvodUrl()) setHome('uvod'); else if(isHomeUrl()) setHome('auto');
  if(page === 'atlas') setTimeout(()=> appVersionInfo(true), 1500);   // nabídka nové verze aplikace po spuštění

  // --- okna (vloží se jen jednou) ---
  if(!document.getElementById('about-overlay')){
    document.body.insertAdjacentHTML('beforeend', `
<div class="modal-overlay" id="about-overlay">
  <div class="modal about-modal" role="dialog" aria-modal="true" aria-labelledby="about-title">
    <button class="detail-close" id="about-close" type="button" aria-label="Zavřít">×</button>
    <img class="about-logo" src="public/img/cenduroff-logo.png" alt="CendurOFF">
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
  const loginLink = document.getElementById('login-link');
  // v4.2: přihlášení – v Atlasu nad mapou (window.CendurLogin z app.js), jinde přes Atlas a zpět sem
  function goLogin(){
    if(typeof window.CendurLogin === 'function'){ closeMenu(); window.CendurLogin(); return; }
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

  document.addEventListener('keydown', e=>{ if(e.key==='Escape') aboutOverlay.classList.remove('open'); });

  // v5.48: počet nepřečtených zpráv a upozornění (odznak u obálky v hlavičce a u Komunity v menu); dotaz jednou za minutu, jen když je stránka vidět
  const msgBtn = document.getElementById('hdr-msg'), msgN = document.getElementById('hdr-msg-n');
  let unreadT = 0;
  function setUnread(n){
    n = Number(n) || 0;
    if(msgN){ msgN.textContent = n > 99 ? '99+' : String(n); msgN.hidden = !n; }
    document.querySelectorAll('#site-menu [data-page="komunita"], .k-tab[data-tab="zpravy"]').forEach(kt => { if(n) kt.dataset.n = n > 99 ? '99+' : n; else delete kt.dataset.n; });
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
    st.textContent = '.scope-opts[hidden]{display:none;}.scope-row{display:flex;gap:4px;padding:2px 8px 6px;}.scope-btn{flex:1;padding:3px 0;border:1px solid var(--line,#D2D2D2);border-radius:0;background:var(--surface,#fff);font:600 var(--fs-xs) Barlow,sans-serif;color:var(--ink,#12291F);cursor:pointer;}.scope-btn.active{background:var(--moss,#0E3B2A);border-color:var(--moss,#0E3B2A);color:#fff;}';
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
    // v5.304: transportní trasy (síť CendurOFF) přidává jen moderátor a admin – ostatním se ten typ v oknech nenabízí (hlídá to i server)
    document.documentElement.classList.toggle('may-network', !!user && (user.role === 'admin' || user.role === 'moderator'));
    syncHome();
    showScope();
    if(user){ refreshPoints(); startUnread(); } else { setPoints(null); refreshUnread(); }
    if(user && user.mustChangePassword && page !== 'nastaveni'){ location.replace('nastaveni.html?zmena=1'); return; }   // v4.60: dočasné heslo
    loginLink.hidden = !!user;
    const tu = document.getElementById('sm-user');
    if(tu) tu.textContent = user ? user.displayName + ({ admin:' · admin', moderator:' · moderátor' }[user.role] || '') : '';
    document.getElementById('sm-logout').hidden = !user;
    const ta = document.querySelector('#sm-account span');
    if(ta) ta.textContent = user ? 'Můj účet' : 'Přihlásit se';
    window.dispatchEvent(new Event('resize')); // hlavička mohla změnit výšku (mobil)
  }

  // v4.20: verze dole v menu (web · aplikace) a kontrola nové verze aplikace pro Android
  //  nejnovější verzi říká download/app-version.json ({"version":"3.0"}) – mění se spolu s download/CendurOFF.apk
  // jiná doména (GitHub raw) → stáhne Chrome (i aplikace 3.0); název souboru je ve verzi: download/app-version.json → apk
  const APK_BASE = 'https://github.com/Casari704/CendurOFF/raw/main/download/';
  const apkUrl = d => APK_BASE + ((d && d.apk) || 'CendurOFF.apk');
  const verCmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for(let i = 0; i < Math.max(x.length, y.length); i++){ const d = (x[i] || 0) - (y[i] || 0); if(d) return d; } return 0; };
  function appVersionInfo(offer){
    const el = document.getElementById('sm-ver'); if(!el) return;
    let app = null; try{ if(window.CendurApp && window.CendurApp.version) app = String(window.CendurApp.version()); }catch(e){}
    const web = window.CENDUROFF_WEB_VERSION || '';
    el.textContent = 'web ' + web + (app ? ' · aplikace ' + app : '');
    if(!app) return;
    fetch('download/app-version.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => {
      if(!d || !d.version || verCmp(d.version, app) <= 0) return;
      el.innerHTML = '';
      el.append('web ' + web + ' · aplikace ' + app + ' · ');
      const a = document.createElement('a'); a.href = apkUrl(d); a.textContent = '⬆ nová ' + d.version; el.append(a);
      // nabídka jednou za verzi, po spuštění (ne při jízdě)
      let seen = null; try{ seen = localStorage.getItem('cenduroff.appUpdateAsked'); }catch(e){}
      if(!offer || seen === d.version || ridingNow()) return;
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

  window.CendurHeader = { userLink, addScopeMenu, bindScopeSelect, linkify, refreshUnread, ptsRules, bodu, scopeMode, filterScope, setPoints, refreshPoints, setUser, page, openMenu, closeMenu, openAdd, ask, askClose: () => askClose(false), askOpen };

  // vypnutý modul Závody: položka v menu i záložka zmizí (správci závodů je vidí dál); ptá se nejvýš jednou za 10 minut
  (async () => {
    const KEY = 'cenduroff.zavody', who = hasLogin() ? 1 : 0; let m = null;
    try{ m = JSON.parse(sessionStorage.getItem(KEY)); }catch(e){}
    if(!m || m.who !== who || Date.now() - m.t > 600000) try{
      const r = await api('/api/races/module'); m = { off:!r.on && !r.manage, who, t:Date.now() }; sessionStorage.setItem(KEY, JSON.stringify(m));
    }catch(e){ /* bez signálu zůstane, co je */ }
    if(m && m.off) document.querySelectorAll('a[href$="#zavody"]').forEach(a => { a.hidden = true; a.style.display = 'none'; });
  })();

  if(header.dataset.auth === 'auto'){
    api('/api/auth/me').then(setUser).catch(()=> setUser(null));
  }
})();
