// ---------------------------------------------------------------
// CendurOFF – společné přibližování (+ / −) a indikátor úrovně přiblížení, v3.6 (v5.153: bez tlačítek +3 / −3)
// Používá Atlas NAVI, GPX planner i Roadbook NAVI.
//
//   CendurZoom.bind(map, { in1, out1 }, { min, max, after })
//     in1/out1          – tlačítka (element nebo id), chybějící se přeskočí
//     min/max           – meze přiblížení (výchozí 3 a 19)
//     after(z)          – zavolá se po změně (Atlas: znovu posadit šipku při sledování)
//
// Rychlé opakované klepnutí se sčítá (+3 +3 = +6) – počítá se od cílové úrovně
// právě běžící animace, ne od té staré.
// ---------------------------------------------------------------
(function(){
  // Leaflet během animace přiblížení další změnu ignoruje → cíl si držíme sami a po
  // doběhnutí animace ho případně dorovnáme
  function target(map){ return map._czBusy ? map._czTarget : map.getZoom(); }
  function apply(map, opt){
    const z = map._czTarget;
    if(z === map.getZoom()){ map._czBusy = false; return; }
    map._czBusy = true;
    clearTimeout(map._czTimer);
    const done = () => {
      clearTimeout(map._czTimer);
      map.off('zoomend', done);
      map._czBusy = false;
      if(typeof opt.after === 'function') opt.after(map.getZoom());
      if(map._czTarget !== map.getZoom()) apply(map, opt);
    };
    map.on('zoomend', done);
    map._czTimer = setTimeout(done, 900);   // pojistka, kdyby zoomend nepřišel
    // v4.48: vždy s animací – bez ní Leaflet zahodí všechny dlaždice a mapa na chvíli zešedne
    // (problikávání). Při sledování polohy se přibližuje kolem šipky (opt.anchor), takže zůstane na místě.
    const a = typeof opt.anchor === 'function' ? opt.anchor() : null;
    if(a) map.setZoomAround(a, z); else map.setZoom(z);
  }
  function by(map, d, opt){
    opt = opt || {};
    const min = opt.min != null ? opt.min : 3;
    const max = opt.max != null ? opt.max : 19;
    map._czTarget = Math.max(min, Math.min(max, Math.round(target(map)) + d));
    if(!map._czBusy) apply(map, opt);
    return map._czTarget;
  }
  // v3.9.1: SPOLEČNÉ klepnutí pro tlačítka na mapě (všechny stránky) – reaguje už na zvednutí
  // prstu nad tlačítkem, i když prst (v rukavici) při klepnutí trochu sjede; prohlížeč by takové
  // klepnutí jako „click“ zahodil. touch-action:none – prohlížeč dotyk nesmí vzít jako posun.
  //   CendurZoom.tap(el, fn)  – fn(e); opt.longMs + opt.onLong = podržení (např. nabídka mapy)
  function tap(el, fn, o){
    if(!el || el.dataset.czTap) return;
    el.dataset.czTap = '1';
    o = o || {};
    el.style.touchAction = 'none';
    let down = false, firedAt = 0, longT = null, longDone = false;
    el.addEventListener('pointerdown', () => {
      down = true; longDone = false;
      clearTimeout(longT);
      if(o.onLong) longT = setTimeout(() => { longDone = true; down = false; o.onLong(); }, o.longMs || 550);
    });
    el.addEventListener('pointercancel', () => { down = false; clearTimeout(longT); });
    el.addEventListener('pointerup', e => {
      clearTimeout(longT);
      if(!down) return;
      down = false;
      e.preventDefault();
      firedAt = Date.now();
      // v5.280: po klepnutí může tlačítko zmizet / odjet (zavření panelu) a dozvuk klepnutí (click) by pak trefil mapu pod ním
      // a vybral nějakou trasu → klik mimo tlačítko krátce po klepnutí se zahodí
      const px = e.clientX, py = e.clientY;
      const swallow = ev => { if(!el.contains(ev.target) && Math.hypot(ev.clientX - px, ev.clientY - py) < 40){ ev.stopPropagation(); ev.preventDefault(); } };
      document.addEventListener('click', swallow, true);
      setTimeout(() => document.removeEventListener('click', swallow, true), 700);
      fn(e);
    });
    el.addEventListener('contextmenu', e => { if(o.onLong){ e.preventDefault(); clearTimeout(longT); down = false; longDone = true; o.onLong(); } });
    el.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      if(longDone){ longDone = false; return; }
      if(Date.now() - firedAt < 700) return;      // už obslouženo přes pointerup
      fn(e);                                      // klávesnice, myš bez pointer událostí
    });
  }
  function bind(map, buttons, opt){
    const get = b => typeof b === 'string' ? document.getElementById(b) : b;
    [['in1', 1], ['out1', -1]].forEach(([k, d]) => {
      const el = get(buttons[k]);
      if(!el || el.dataset.czBound) return;
      el.dataset.czBound = '1';
      tap(el, () => {
        const m = typeof map === 'function' ? map() : map;
        if(m) by(m, d, typeof opt === 'function' ? opt() : opt);
      });
    });
  }
  // v5.153: drobný indikátor úrovně přiblížení (x10, x14 …) v rohu tlačítka „+“; CendurZoom.indicator(map, tlačítko nebo id)
  (function(){
    const st = document.createElement('style');
    st.textContent = '.zoom-ind-host{position:relative;}.zoom-ind{position:absolute;top:3px;left:0;right:0;text-align:center;font:700 var(--fs-xs)/1 system-ui,sans-serif;letter-spacing:0;opacity:.7;pointer-events:none;}';
    document.head.appendChild(st);
  })();
  function indicator(map, host){
    host = typeof host === 'string' ? document.getElementById(host) : host;
    if(!map || !host || host.querySelector('.zoom-ind')) return;
    const el = document.createElement('span');
    el.className = 'zoom-ind';
    el.setAttribute('aria-hidden', 'true');
    host.classList.add('zoom-ind-host');
    host.appendChild(el);
    const upd = () => { el.textContent = 'x' + Math.round(map.getZoom()); };
    map.on('zoom zoomend', upd);
    upd();
  }
  window.CendurZoom = { target, by, bind, tap, indicator };
})();
