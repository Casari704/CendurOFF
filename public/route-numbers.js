// ---------------------------------------------------------------
// CendurOFF – vrstva „Čísla tras“ v Atlasu (v5.291) a v plánovači (v5.296)
// Štítek s číslem (T02A, TPT 08B …) přímo na čáře, jen u transportních tras. Číslo se bere ze začátku názvu.
// Každá viditelná trasa má v aktuálním výřezu jeden štítek; štítky se nepřekrývají a nezajíždějí pod boční panely.
// Vrstva nic nestahuje, ve výchozím stavu je vypnutá.
//
// Bez ohledu na přepínač se čísla sama ukážou tam, kde se rozhoduje, kudy dál: při přiblížení (od AUTO_ZOOM) a vždy v navigaci
// u konců transportních tras, v místech, kde se dvě potkávají nebo kříží, a na ostatních trasách v dohledu. Štítek sedí kousek za tím místem na své trase,
// takže je vidět, která odbočka je která. V navigaci má přednost konec / křížení nejblíž jezdci.
// ---------------------------------------------------------------
(function(){
  const KEY = 'cenduroff.routeNumbers';
  const ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6.5" width="19" height="11" rx="2.5" fill="#fff" stroke="#1E7A3C" stroke-width="2"/><path d="M6.5 10h4M8.5 10v4.5M13.5 11l2-1v4.5" fill="none" stroke="#1E2A1E" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const RE = /^(TCT|TET|TPT|TST|T|S|C)\s*(PL\b\s*)?(\d{1,2})(?!\d)\s*([A-C](?![A-Za-zÀ-ž0-9]))?/i;
  let on = !/[?&]zavod=/.test(location.search) && (() => { try{ return localStorage.getItem(KEY) === '1'; }catch(e){ return false; } })();
  const AUTO_ZOOM = 12, STEP = 10;   // STEP = vzorkování čáry v pixelech
  let map = null, group = null, getRoutes = null, isNav = () => false, getPos = () => null, timer = 0, busy = false;
  const spots = {};   // id -> poslední místo štítku (dokud je vidět, zůstává, ať štítky při posouvání neskáčou)

  function codeOf(name){
    const m = RE.exec(String(name || '').trim());
    if(!m) return '';
    const s = m[1].toUpperCase();
    return s + (m[2] ? ' PL ' : s.length > 1 ? ' ' : '') + m[3] + (m[4] || '').toUpperCase();
  }
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  // viditelné kusy trasy jako body po STEP px; end = opravdový začátek / konec trasy
  function runsOf(r, size){
    const pad = 40, pts = r.points, runs = [];
    if(!r._numBox){ let s = 90, n = -90, w = 180, e = -180; pts.forEach(p => { if(p[0] < s) s = p[0]; if(p[0] > n) n = p[0]; if(p[1] < w) w = p[1]; if(p[1] > e) e = p[1]; }); r._numBox = [s, n, w, e]; }
    const b = map.getBounds().pad(.1), bb = r._numBox;
    if(bb[0] > b.getNorth() || bb[1] < b.getSouth() || bb[2] > b.getEast() || bb[3] < b.getWest()) return runs;
    const S = b.getSouth(), N = b.getNorth(), W = b.getWest(), E = b.getEast();
    let run = null, prev = null, prevIn = false;
    const isIn = q => q.x > -pad && q.y > -pad && q.x < size.x + pad && q.y < size.y + pad;
    for(let i = 0; i < pts.length; i++){
      const p = pts[i], rough = p[0] > S && p[0] < N && p[1] > W && p[1] < E;
      if(!rough && !prevIn){ prev = null; run = null; continue; }
      const q = map.latLngToContainerPoint([p[0], p[1]]), inn = isIn(q);
      if(inn || prevIn){
        if(!run){ run = []; runs.push(run); run.push({ x: q.x, y: q.y, end: i === 0 }); }
        else if(prev){
          const d = Math.hypot(q.x - prev.x, q.y - prev.y), n = Math.floor((run.rest + d) / STEP);
          for(let k = 1; k <= n && k < 400; k++){ const t = (k * STEP - run.rest) / d; run.push({ x: prev.x + (q.x - prev.x) * t, y: prev.y + (q.y - prev.y) * t }); }
          run.rest = run.rest + d - n * STEP;
        }
        if(run.rest == null) run.rest = 0;
        if(i === pts.length - 1) run.push({ x: q.x, y: q.y, end: true });
      }
      if(!inn) run = null;
      prev = q; prevIn = inn;
    }
    return runs;
  }

  // místa, kde se rozhoduje: konce tras a začátky / konce společných úseků dvou tras (i prosté křížení)
  function markNodes(list, size){
    const mpp = 40075016 * Math.cos(map.getCenter().lat * Math.PI / 180) / (256 * Math.pow(2, map.getZoom()));
    const near = Math.max(12, Math.min(40, 40 / mpp)), grid = new Map(), key = (x, y) => Math.floor(x / near) + ':' + Math.floor(y / near);
    list.forEach((o, id) => { o.runs = runsOf(o.r, size); o.runs.forEach(run => run.forEach(p => { const k = key(p.x, p.y); if(!grid.has(k)) grid.set(k, []); grid.get(k).push([id, p.x, p.y]); })); });
    list.forEach((o, id) => {
      o.nodes = [];
      o.runs.forEach(run => {
        run.forEach(p => {
          p.near = false;
          for(let dx = -1; dx <= 1 && !p.near; dx++) for(let dy = -1; dy <= 1 && !p.near; dy++)
            p.near = (grid.get(key(p.x + dx * near, p.y + dy * near)) || []).some(q => q[0] !== id && Math.hypot(q[1] - p.x, q[2] - p.y) <= near);
        });
        run.forEach((p, i) => { if(p.end || (i > 0 && p.near !== run[i - 1].near)) o.nodes.push({ run, i }); });
      });
    });
  }

  // v navigaci je mapa větší než displej, otočená a nakloněná (CSS transform) → kde na displeji bod mapy opravdu je
  function screenOf(){
    const el = map.getContainer(), cs = getComputedStyle(el), pr = (el.offsetParent || document.body).getBoundingClientRect();
    const m = new DOMMatrix(cs.transform === 'none' ? '' : cs.transform), org = cs.transformOrigin.split(' ').map(parseFloat);
    return p => { const q = m.transformPoint(new DOMPoint(p.x - org[0], p.y - org[1], 0, 1)); return { x: pr.left + el.offsetLeft + org[0] + q.x / q.w, y: pr.top + el.offsetTop + org[1] + q.y / q.w }; };
  }

  // štítek kousek od uzlu po trase, přednostně tam, kde už trasa vede sama
  function nodeSpot(o, focus, free, seen){
    const inView = n => seen(n.run[n.i], 0);
    const dist = n => Math.hypot(n.run[n.i].x - focus.x, n.run[n.i].y - focus.y);
    const nodes = o.nodes.filter(inView).sort((a, b) => dist(a) - dist(b)).slice(0, 12);
    for(const alone of [true, false]) for(const n of nodes) for(const k of [7, 6, 8, 5, 10, 12, 4, 3]) for(const dir of [1, -1]){
      const p = n.run[n.i + dir * k];
      if(p && !(alone && p.near) && free(p)) return p;
    }
    return null;
  }

  function draw(){
    timer = 0; drawnAt = Date.now();
    if(!map || !group) return;
    const nav = isNav(), auto = nav || map.getZoom() >= AUTO_ZOOM;
    busy = true;
    try{
      group.clearLayers();
      if(on || auto){
        const size = map.getSize(), mr = map.getContainer().getBoundingClientRect(), b = map.getBounds();
        const s = b.getSouth(), n = b.getNorth(), w = b.getWest(), e = b.getEast();
        // boční panely (seznam, detail) zakrývají kus mapy; v navigaci jsou schované a mapa je otočená
        const taken = nav ? [] : ['route-list', 'detail-panel'].map(id => document.getElementById(id)).filter(Boolean).map(el => el.getBoundingClientRect())
          .filter(r => r.width && r.height).map(r => ({ x: r.left - mr.left, y: r.top - mr.top, w: r.width, h: r.height }));
        const list = getRoutes().map(r => ({ r, code: r.route_type === 'transport' && Array.isArray(r.points) && r.points.length > 1 ? codeOf(r.name) : '' })).filter(o => o.code);
        const pos = nav && getPos(), focus = pos ? map.latLngToContainerPoint(pos) : { x: size.x / 2, y: size.y / 2 };
        // vidí jezdec / uživatel tohle místo? (m = okraj v px)
        const scr = nav ? screenOf() : null;
        const seenAt = (p, m) => { if(!scr) return p.x >= m && p.y >= m && p.x <= size.x - m && p.y <= size.y - m; const q = scr(p); return q.x >= m && q.x <= innerWidth - m && q.y >= m && q.y <= innerHeight - m; };
        if(auto){
          markNodes(list, size);
          // trasa, po které jezdec právě jede: číslo dostane až u konce nebo křížení; ostatní v dohledu hned
          list.forEach(o => { o.d = Infinity; o.runs.forEach(run => run.forEach(p => { const d = Math.hypot(p.x - focus.x, p.y - focus.y); if(d < o.d){ o.d = d; o.at = run; o.ai = run.indexOf(p); } })); });
        }
        const seenList = auto ? list.filter(o => o.d < Infinity) : [];
        const own = nav && pos ? seenList.reduce((a, o) => o.d < 40 && (!a || o.d < a.d) ? o : a, null) : null;
        const inside = p => p[0] > s && p[0] < n && p[1] > w && p[1] < e;
        list.forEach(o => {
          const id = o.r.id, bw = 20 + o.code.length * 8, bh = 28;
          const box = q => ({ x: q.x - bw / 2, y: q.y - bh / 2, w: bw, h: bh });
          const free = q => { const c = box(q); return c.x > 0 && c.y > 0 && c.x + c.w < size.x && c.y + c.h < size.y && (!nav || (seenAt(q, 30) && !(pos && Math.hypot(q.x - focus.x, q.y - focus.y) < 48))) && !taken.some(t => hit(c, t)); };
          const px = p => map.latLngToContainerPoint(p);
          let at = null;
          if(auto){ const q = nodeSpot(o, focus, free, seenAt); if(q) at = map.containerPointToLatLng([q.x, q.y]); }
          if(!at && auto && seenList.length > 1 && o !== own && o.d < Infinity){   // míjená trasa: co nejblíž středu / jezdci
            for(let k = 0; k <= 120 && !at; k++){ const q = o.at[o.ai + ((k + 1) >> 1) * (k % 2 ? 1 : -1)]; if(q && free(q)) at = map.containerPointToLatLng([q.x, q.y]); }
          }
          if(!at && on){
            if(spots[id] && inside(spots[id]) && free(px(spots[id]))) at = spots[id];
            else {
              const seen = o.r.points.filter(inside);
              for(let i = 0; i <= 24 && !at && seen.length; i++){   // od středu viditelné části ke krajům
                const f = .5 + ((i + 1) >> 1) * .04 * (i % 2 ? 1 : -1), p = seen[Math.min(seen.length - 1, Math.max(0, Math.round(f * (seen.length - 1))))];
                if(free(px([p[0], p[1]]))) at = [p[0], p[1]];
              }
            }
            if(at) spots[id] = at; else delete spots[id];
          }
          if(!at) return;
          taken.push(box(px(at)));
          L.marker(at, { pane: 'route-numbers', interactive: false, keyboard: false, icon: L.divIcon({ className: 'route-num', html: '<span>' + o.code + '</span>', iconSize: [0, 0] }) }).addTo(group);
        });
      }
    } finally { busy = false; }
  }
  // při jízdě se mapa hýbe pořád – štítky stačí přepočítat jednou za vteřinu
  let drawnAt = 0;
  const later = () => { if(!timer) timer = setTimeout(draw, isNav() ? Math.max(120, 1000 - (Date.now() - drawnAt)) : 120); };

  function addToggle(menu){
    if(!menu || menu.querySelector('#route-numbers-toggle')) return;
    if(!menu.querySelector('.layer-menu-sep')) menu.insertAdjacentHTML('beforeend', '<div class="layer-menu-title layer-menu-sep">Na mapě zobrazit</div>');
    menu.insertAdjacentHTML('beforeend', '<button type="button" class="layer-opt layer-toggle" id="route-numbers-toggle" role="menuitemcheckbox" aria-checked="false"><span class="layer-check"></span><span class="plc-ico">' + ICO + '</span><span>Čísla tras</span></button>');
    const b = menu.querySelector('#route-numbers-toggle');
    const sync = () => { b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); };
    b.addEventListener('click', e => {
      e.stopPropagation();   // nabídka zůstane otevřená
      on = !on;
      try{ localStorage.setItem(KEY, on ? '1' : '0'); }catch(err){}
      sync(); draw();
    });
    sync();
  }

  window.CendurRouteNumbers = {
    codeOf,
    // visible() vrátí trasy, které jsou právě na mapě; nav() = jede navigace; pos() = poloha jezdce
    attach(m, menu, visible, nav, pos){
      if(map) return;
      map = m; getRoutes = visible; if(nav) isNav = nav; if(pos) getPos = pos;
      const p = map.createPane('route-numbers'); p.style.zIndex = 445; p.style.pointerEvents = 'none';
      group = L.layerGroup().addTo(map);
      addToggle(menu);
      map.on('moveend zoomend resize', later);
      map.on('layeradd layerremove', e => { if(!busy && e.layer instanceof L.Polyline && !/^(pl-route|casing-449)$/.test(e.layer.options.pane)) later(); });   // filtr typů, skrytí trasy, nové načtení
      // otevření / zavření bočního panelu: až dojede animace, štítky se přeskládají
      const mo = new MutationObserver(() => setTimeout(later, 350));
      ['route-list', 'detail-panel'].forEach(id => { const el = document.getElementById(id); if(!el) return; mo.observe(el, { attributes: true, attributeFilter: ['class'] }); el.addEventListener('transitionend', e => { if(e.target === el) later(); }); });
      later();
    }
  };
})();
