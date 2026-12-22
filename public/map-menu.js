// ---------------------------------------------------------------
// CendurOFF – společná nabídka „Změnit mapu a vrstvy“ (v5.296)
// Jedno místo pro Atlas, GPX planner i Roadbook editor: otevírání a umístění nabídky, její obsah i pořadí vrstev.
// Nová vrstva se přidává jen sem (do layers) a ukáže se v Atlasu i v plánovači.
// Zapnuté vrstvy se pamatují v zařízení a platí na všech stránkách.
// ---------------------------------------------------------------
(function(){
  // button = tlačítko vrstev, keep = další prvky, na které se klepnutím nabídka nezavírá,
  // side() = true → nabídka se otevře vedle tlačítka (jinak pod ním)
  function create({ button, keep, side }){
    document.body.insertAdjacentHTML('beforeend', '<div id="layer-menu" role="menu"><div class="layer-menu-title">Změnit mapu</div></div>');
    const el = document.getElementById('layer-menu');
    const isOpen = () => el.classList.contains('open');
    function place(){
      const r = button.getBoundingClientRect(), w = el.offsetWidth || 290, max = Math.max(8, window.innerWidth - w - 8), beside = !!(side && side());
      const top = Math.round(beside ? r.top : r.bottom + 8);
      Object.assign(el.style, {
        left: (beside ? Math.min(Math.round(r.right + 8), max) : Math.max(8, Math.min(Math.round(r.left), max))) + 'px',
        right: 'auto', top: top + 'px', maxHeight: Math.max(160, window.innerHeight - top - 8) + 'px', overflowY: 'auto'
      });
    }
    function open(){ place(); el.classList.add('open'); }
    function close(){ el.classList.remove('open'); }
    button.addEventListener('click', e => { e.stopPropagation(); if(isOpen()) close(); else open(); });
    document.addEventListener('click', e => { if(isOpen() && !el.contains(e.target) && !button.contains(e.target) && !(keep && keep.contains(e.target))) close(); });
    window.addEventListener('resize', () => { if(isOpen()) place(); });
    return { el, open, close };
  }

  // Změnit mapu + Zobrazené trasy
  function base(menu, baseCtl){
    baseCtl.renderMenu(menu.el);
    if(window.CendurHeader && CendurHeader.addScopeMenu) CendurHeader.addScopeMenu(menu.el);
  }

  // Na mapě zobrazit + Průhlednost tras
  // visible() = trasy, které jsou právě na mapě, nav() = jede navigace, pos() = poloha jezdce, user() = přihlášený, routes() = trasy podle id
  function layers(menu, { map, visible, nav, pos, user, routes, toast }){
    const m = menu.el;
    if(window.CendurFuel) CendurFuel.attach(map, m);
    if(window.CendurChko) CendurChko.attach(map, m);
    if(window.CendurOsmPoints) CendurOsmPoints.attach(map, m);
    if(window.CendurIssues) CendurIssues.addToggle(m);
    if(window.CendurPlaces){ CendurPlaces.addToggle(m); CendurPlaces.attach(map); }
    if(window.CendurRouteNumbers) CendurRouteNumbers.attach(map, m, visible, nav, pos);
    if(window.CendurGrid) CendurGrid.attach(map, m);
    if(window.CendurRouteAlpha) CendurRouteAlpha.attach(m);
    if(window.CendurIssues) CendurIssues.attach({ map, user, routes, pos, toast });
  }

  window.CendurMapMenu = { create, base, layers };
})();
