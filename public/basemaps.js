// ---------------------------------------------------------------
// CendurOFF – podkladové mapy (v3.8), společné pro Atlas, GPX planner a Roadbook planner
//   osm  = OpenStreetMap standard (výchozí)
//   mapy = turistická mapa Mapy.com (REST API, klíč níže)
//   sat  = satelit: v ČR letecké snímky ČÚZK, pod nimi Esri (vidět za hranicemi)
// v3.9: klepnutí na tlačítko přepíná mezi „mapou“ (OSM nebo Mapy.com – vybírá se v nabídce
// po podržení tlačítka) a satelitem. Volba se pamatuje (stejný klíč v prohlížeči
// na všech stránkách). Když dlaždice Mapy.com nejdou (špatný klíč, došly kredity, výpadek),
// mapa se sama přepne na OpenStreetMap, aby nezůstala šedá.
// ---------------------------------------------------------------
(function(){
  const MAPY_KEY = 'n4wfb3viWHe2NhkIAEa3qhWcSj7YbJR3IQpz-1B3wsg';
  const STORE = 'baseMap', STORE_STREET = 'baseStreet';
  const ORDER = ['osm', 'mapy', 'sat'];
  const NAMES = { osm:'OpenStreetMap', mapy:'Turistická (Mapy.com)', sat:'Letecká' };
  // v4.38: vlastní kreslené ikony (emoji vypadaly na každém zařízení jinak)
  const SVG_MAP = '<svg class="bm-ico" viewBox="0 0 28 28" aria-hidden="true">' +
    '<path d="M3.5 7.2 10 4.5l8 2.8 6.5-2.7v16.2L18 23.5l-8-2.8-6.5 2.7z" fill="#FBF8EE" stroke="#1E2A1E" stroke-width="1.8" stroke-linejoin="round"/>' +
    '<path d="M10 4.5v16.2M18 7.3v16.2" stroke="#1E2A1E" stroke-width="1.5"/>' +
    '<path d="M10 4.5l8 2.8v16.2l-8-2.8z" fill="#0E3B2A" fill-opacity="0.28"/>' +
    '<path d="M5.5 17.5c2.5-1 3.5-4 6.5-4.2s3.5 2.4 6.2 1.6 3-4 4.3-5.4" fill="none" stroke="#A8572E" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="0.1 3.1"/>' +
    '</svg>';
  const SVG_SAT = '<svg class="bm-ico" viewBox="0 0 28 28" aria-hidden="true">' +
    '<g transform="rotate(-38 14 14)">' +
    '<rect x="-0.5" y="9.5" width="10" height="8.5" rx="1.2" fill="#0E3B2A" stroke="#1E2A1E" stroke-width="1.6"/>' +
    '<rect x="18.5" y="9.5" width="10" height="8.5" rx="1.2" fill="#0E3B2A" stroke="#1E2A1E" stroke-width="1.6"/>' +
    '<path d="M4.5 9.5v8.5M23.5 9.5v8.5M-0.5 13.75h10M18.5 13.75h10" stroke="#FBF8EE" stroke-width="1" stroke-opacity="0.85"/>' +
    '<path d="M9.5 13.75h1.6M16.9 13.75h1.6" stroke="#1E2A1E" stroke-width="1.6"/>' +
    '<rect x="10.8" y="8.6" width="6.4" height="10.3" rx="1.6" fill="#C79A3E" stroke="#1E2A1E" stroke-width="1.6"/>' +
    '<path d="M14 18.9v2.4" stroke="#1E2A1E" stroke-width="1.6" stroke-linecap="round"/>' +
    '<path d="M11.4 23.6a3.6 3.6 0 0 1 5.2 0" fill="none" stroke="#A8572E" stroke-width="1.6" stroke-linecap="round"/>' +
    '</g></svg>';
  const ICONS = { osm:SVG_MAP, mapy:SVG_MAP, sat:SVG_SAT };

  // náhledy v nabídce (malé kreslené dlaždice)
  const THUMB = {
    mapy:'<svg viewBox="0 0 56 40" aria-hidden="true"><rect width="56" height="40" fill="#E4EBCB"/><path d="M0 28 18 24 36 30 56 22v18H0z" fill="#CFDDB0"/><path d="M-2 12 24 20 58 6" stroke="#F4D35E" stroke-width="3.5" fill="none"/><path d="M6 36C16 28 24 34 32 26S46 22 54 14" stroke="#C0392B" stroke-width="1.6" fill="none" stroke-dasharray="3 2"/></svg>',
    osm:'<svg viewBox="0 0 56 40" aria-hidden="true"><rect width="56" height="40" fill="#F2EFE9"/><rect x="34" y="4" width="18" height="14" fill="#AAD3DF"/><rect x="4" y="22" width="22" height="14" fill="#C8E6B4"/><path d="M-2 18 58 22M24 -2 30 42" stroke="#fff" stroke-width="4" fill="none"/><path d="M-2 18 58 22" stroke="#F9B872" stroke-width="1.4" fill="none"/></svg>',
    sat:'<svg viewBox="0 0 56 40" aria-hidden="true"><rect width="56" height="40" fill="#46563A"/><path d="M0 0h24l-6 18H0z" fill="#5E7048"/><path d="M30 14 56 6v18H38z" fill="#7B6B48"/><path d="M0 30 20 26 34 40H0z" fill="#33442C"/><path d="M-2 22 58 34" stroke="#B9B39A" stroke-width="1.6" fill="none"/></svg>'
  };
  function get(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
  function put(k, v){ try{ localStorage.setItem(k, v); }catch(e){} }
  function loadStreet(){ return get(STORE_STREET) === 'mapy' ? 'mapy' : 'osm'; }
  function load(){
    const k = get(STORE);
    return k === 'sat' ? 'sat' : (k === 'mapy' || k === 'osm') ? k : loadStreet();
  }
  function save(k){ put(STORE, k); if(k !== 'sat') put(STORE_STREET, k); }

  function osmLayer(){
    return L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom:19, attribution:'© OpenStreetMap contributors' });
  }
  function satLayer(){
    return L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom:19, attribution:'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics' }),
      L.tileLayer('https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/{z}/{y}/{x}', { maxZoom:19, maxNativeZoom:20, attribution:'Ortofoto © ČÚZK' })
    ]);
  }
  // Mapy.com turistická; na displejích s vysokým rozlišením ostřejší (retina) dlaždice
  function mapyLayer(onFail){
    const size = (window.devicePixelRatio || 1) > 1.4 ? '256@2x' : '256';
    const tiles = L.tileLayer('https://api.mapy.com/v1/maptiles/outdoor/' + size + '/{z}/{x}/{y}?apikey=' + MAPY_KEY, {
      minZoom:0, maxZoom:19, maxNativeZoom:18, tileSize:256,
      attribution:'<a href="https://api.mapy.com/copyright" target="_blank" rel="noopener">© Seznam.cz a.s. a další</a>'
    });
    const group = L.layerGroup([tiles]);
    let ok = 0, bad = 0, failed = false;
    tiles.on('tileload', () => { ok++; });
    tiles.on('tileerror', () => {
      bad++;
      if(!failed && ok === 0 && bad >= 6){
        failed = true;
        group.removeLayer(tiles);
        group.addLayer(osmLayer());
        if(onFail) onFail();
      }
    });
    return group;
  }
  // logo Mapy.com (podmínka použití API) – vidět jen u jejich mapy
  const LogoCtl = L.Control.extend({
    options:{ position:'bottomleft' },
    onAdd(){
      const a = L.DomUtil.create('a', 'mapy-logo');
      a.href = 'https://mapy.com/'; a.target = '_blank'; a.rel = 'noopener';
      a.innerHTML = '<img src="https://api.mapy.com/img/api/logo.svg" alt="Mapy.com" width="100" height="25">';
      L.DomEvent.disableClickPropagation(a);
      return a;
    }
  });

  // map = Leaflet mapa; opt.onChange(k) po přepnutí; opt.toast(text) pro hlášky
  function attach(map, opt){
    opt = opt || {};
    const say = t => { if(opt.toast) opt.toast(t); };
    const layers = {
      osm: osmLayer(),
      mapy: mapyLayer(() => say('Mapy.com teď nejdou – zobrazuji OpenStreetMap.')),
      sat: satLayer()
    };
    const logo = new LogoCtl();
    let current = load();
    function show(k){
      layers[k].addTo(map);
      if(k === 'mapy') logo.addTo(map); else logo.remove();
    }
    show(current);
    const api = {
      get current(){ return current; },
      names: NAMES,
      street(){ return current === 'sat' ? loadStreet() : current; },
      other(){ return current === 'sat' ? api.street() : 'sat'; },
      icon(){ return ICONS[api.other()]; },              // tlačítko ukazuje, NA CO se přepne
      title(){ return 'Přepnout na: ' + NAMES[api.other()]; },
      set(k){
        if(!layers[k] || k === current) return;
        map.removeLayer(layers[current]);
        current = k; save(k); show(k);
        if(api._sync) api._sync();
        if(opt.onChange) opt.onChange(k);
      },
      // v3.9: volba mapy (OSM / Mapy.com / Satelit) jako první část nabídky vrstev
      renderMenu(menu){
        if(!menu || menu.querySelector('.base-opts')) return;
        const box = document.createElement('div');
        box.className = 'base-opts';
        box.innerHTML = ['mapy', 'osm', 'sat'].map(k => '<button type="button" class="layer-opt base-opt" data-base="' + k + '" role="menuitemradio"><span class="bm-thumb">' + THUMB[k] + '</span><span>' + NAMES[k] + '</span></button>').join('');
        const title = menu.querySelector('.layer-menu-title');
        if(title) title.after(box); else menu.prepend(box);
        const sync = () => box.querySelectorAll('[data-base]').forEach(b => {
          const on = b.dataset.base === current;
          b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on));
        });
        box.addEventListener('click', e => {
          const b = e.target.closest('[data-base]'); if(!b) return;
          api.set(b.dataset.base); sync();
          menu.classList.remove('open');
          say('Mapa: ' + NAMES[current]);
        });
        sync();
        api._menuSync = sync;
      },
      toggle(){ api.set(api.other()); say('Mapa: ' + NAMES[current]); },
      // tlačítko: klepnutí = přepnout; podržení (nebo pravé tlačítko) = opt.onMenu (benzínky, CHKO)
      bindButton(btn, onMenu){
        if(!btn) return;
        const sync = () => { btn.innerHTML = api.icon(); btn.title = api.title() + (onMenu ? ' · podržením výběr mapy, benzínky, CHKO' : ''); };
        sync();
        // společné klepnutí (public/zoom.js): klepnutí = přepnout, podržení = nabídka
        const doToggle = () => { api.toggle(); sync(); if(api._menuSync) api._menuSync(); };
        if(window.CendurZoom && window.CendurZoom.tap) window.CendurZoom.tap(btn, doToggle, { onLong: onMenu });
        else btn.addEventListener('click', e => { e.stopPropagation(); doToggle(); });
        api._sync = sync;
      }
    };
    return api;
  }

  // v5.259: velmi jemné tmavé obtažení čáry trasy (stejné jako v Atlasu), aby byla vidět i na světlé cestě.
  // Druhá čára sdílí body té první, leží v samostatné vrstvě pod trasami (z) a nereaguje na dotek.
  // Sama se zobrazuje, skrývá a sleduje změnu bodů i šířky.
  // v5.324: obrys trasy je tmavší odstín její vlastní barvy (nikdy bílý – to vypadá jako cesta v mapě)
  function shade(hex, f){
    const m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if(!m) return '#101810';
    return '#' + [0, 2, 4].map(i => Math.round(parseInt(m[1].substr(i, 2), 16) * (f || 0.62)).toString(16).padStart(2, '0')).join('');
  }
  function casing(map, line, z, extra, opacity){
    if(!line || line._casing || !map) return line;
    const paneName = 'casing-' + z;
    if(!map.getPane(paneName)){ const pn = map.createPane(paneName); pn.style.zIndex = z; pn.style.pointerEvents = 'none'; }
    const o = line.options || {};
    const cs = L.polyline(line.getLatLngs(), { pane: paneName, color: shade(o.color), weight:(o.weight || 4) + (extra || 3), opacity: opacity || 0.9, interactive:false, lineCap:'round', lineJoin:'round', dashArray: o.dashArray || null });
    line._casing = cs;
    const upd = () => { cs.setStyle({ color: shade(line.options.color), weight:(line.options.weight || 4) + (extra || 3), dashArray: line.options.dashArray || null }); };
    const setStyle = line.setStyle.bind(line);
    line.setStyle = function(s){ const r = setStyle(s); if(s && (s.color || s.weight != null || 'dashArray' in s)) upd(); if(s && s.opacity != null) cs.setStyle({ opacity:(opacity || 0.9) * Math.min(1, s.opacity / 0.95) }); return r; };
    const setLatLngs = line.setLatLngs.bind(line);
    line.setLatLngs = function(ll){ const r = setLatLngs(ll); cs.setLatLngs(line.getLatLngs()); return r; };
    line.on('add', () => { if(!map.hasLayer(cs)) cs.addTo(map); });
    line.on('remove', () => { if(map.hasLayer(cs)) map.removeLayer(cs); });
    if(map.hasLayer(line)) cs.addTo(map);
    return line;
  }

  window.CendurMaps = { attach, MAPY_KEY, ORDER, NAMES, casing, shade };
})();
