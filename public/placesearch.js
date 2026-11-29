// ---------------------------------------------------------------
// CendurOFF – hledání míst (v5.09), společné pro Atlas i Plánovač
//  hledá najednou v Mapy.com (geocode) a v OpenStreetMap (Nominatim), nezávisle na zvoleném podkladu;
//  u výsledku je malý příznak zdroje (Mapy / OSM, u shody v obou oba). Hledá se až po Enter / „Hledat“
//  (šetří data, Nominatim našeptávání zakazuje). Souřadnice „50.12, 17.34“ se berou přímo.
//  Použití: CendurSearch.init({ map, button, onSelect(místo) })  → { clearPin, close }
//  místo = { name, sub, lat, lng, zoom, src:[…] }; po výběru se mapa přiblíží a zobrazí se špendlík.
// ---------------------------------------------------------------
(function(){
  const MAPY_API = 'https://api.mapy.com/v1';
  const key = () => (window.CendurMaps && window.CendurMaps.MAPY_KEY) || '';
  const esc = s => (s || '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const norm = t => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  function dist(a, b){
    const R = 6371000, r = d => d * Math.PI / 180, dl = r(b[0] - a[0]), dn = r(b[1] - a[1]);
    const s = Math.sin(dl / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dn / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  async function mapySearch(map, q){
    if(!key()) return [];
    const c = map.getCenter();
    const r = await fetch(MAPY_API + '/geocode?lang=cs&limit=6&query=' + encodeURIComponent(q) +
      '&preferNear=' + c.lng.toFixed(5) + ',' + c.lat.toFixed(5) + '&apikey=' + encodeURIComponent(key()));
    if(!r.ok) throw new Error('Mapy.com ' + r.status);
    const j = await r.json();
    return (j.items || []).filter(i => i.position).map(i => ({
      name: i.name || i.label || q, sub: [i.label, i.location].filter(Boolean).join(' · '),
      lat: i.position.lat, lng: i.position.lon,
      zoom: /^regional\.(country|region)/.test(i.type || '') ? 9 : /^regional\.municipality/.test(i.type || '') ? 13 : 16,
      src: ['Mapy']
    }));
  }
  async function osmSearch(map, q){
    const b = map.getBounds();
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=cs&q=' + encodeURIComponent(q) +
      '&viewbox=' + [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()].map(v => v.toFixed(5)).join(','));
    if(!r.ok) throw new Error('OSM ' + r.status);
    return (await r.json()).map(i => {
      const parts = (i.display_name || '').split(', ');
      const bb = i.boundingbox && i.boundingbox.map(Number);
      const span = bb ? Math.max(bb[1] - bb[0], bb[3] - bb[2]) : 0;
      return { name: i.name || parts[0] || q, sub: parts.slice(1, 4).join(', '), lat: Number(i.lat), lng: Number(i.lon),
        zoom: span > 3 ? 7 : span > 0.5 ? 10 : span > 0.08 ? 13 : 16, src: ['OSM'] };
    });
  }
  // stejné místo z obou zdrojů (do 300 m a shodný začátek názvu) = jeden řádek se dvěma příznaky
  function merge(a, b){
    const out = a.slice();
    b.forEach(o => {
      const dup = out.find(m => !m.src.includes('OSM') && dist([m.lat, m.lng], [o.lat, o.lng]) < 300 &&
        (norm(m.name).startsWith(norm(o.name)) || norm(o.name).startsWith(norm(m.name))));
      if(dup) dup.src.push('OSM'); else out.push(o);
    });
    return out.slice(0, 10);
  }

  function init(opts){
    const map = opts.map, btn = opts.button;
    const el = document.createElement('div');
    el.id = 'c-search'; el.hidden = true; if(opts.className) el.className = opts.className;
    el.innerHTML = '<form id="c-search-form" autocomplete="off"><input id="c-search-q" type="search" enterkeyhint="search" ' +
      'placeholder="Město, místo nebo souřadnice" aria-label="Hledat místo"><button type="submit">Hledat</button>' +
      '<button type="button" id="c-search-x" aria-label="Zavřít hledání">×</button></form><div id="c-search-res" role="listbox"></div>';
    (map.getContainer().parentElement || document.body).appendChild(el);
    const q = el.querySelector('#c-search-q'), res = el.querySelector('#c-search-res');
    let pin = null, seq = 0;

    function clearPin(){ if(pin){ pin.remove(); pin = null; } }
    function close(){ el.hidden = true; res.innerHTML = ''; seq++; document.body.classList.remove('c-search-open'); }
    function open(){ el.hidden = false; document.body.classList.add('c-search-open'); q.focus(); q.select(); }
    btn.addEventListener('click', () => el.hidden ? open() : close());
    el.querySelector('#c-search-x').addEventListener('click', close);
    q.addEventListener('keydown', e => { if(e.key === 'Escape') close(); });

    function draw(list, note){
      res.innerHTML = '';
      if(!list.length){ res.innerHTML = '<div class="c-sr-msg">' + esc(note || 'Nic nenalezeno.') + '</div>'; return; }
      list.forEach(m => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'c-sr';
        b.innerHTML = '<span class="c-sr-t"><b>' + esc(m.name) + '</b><small>' + esc(m.sub || '') + '</small></span>' +
          m.src.map(t => '<span class="c-sr-tag">' + t + '</span>').join('');
        b.addEventListener('click', () => {
          map.closePopup && map.closePopup();
          map.setView([m.lat, m.lng], Math.max(m.zoom || 14, 5));
          clearPin();
          pin = L.marker([m.lat, m.lng], { icon: L.divIcon({ className:'', html:'<div class="c-sr-pin"></div>', iconSize:[18,18], iconAnchor:[9,9] }),
            interactive:false, keyboard:false, zIndexOffset:900 }).addTo(map);
          if(window.matchMedia('(max-width:760px)').matches) close();   // na telefonu uvolnit mapu
          if(opts.onSelect) opts.onSelect(m);
        });
        res.appendChild(b);
      });
      if(note){ const n = document.createElement('div'); n.className = 'c-sr-msg'; n.textContent = note; res.appendChild(n); }
    }

    el.querySelector('#c-search-form').addEventListener('submit', async e => {
      e.preventDefault();
      const text = q.value.trim();
      if(!text) return;
      const my = ++seq;
      const co = text.match(/^\s*(-?\d{1,2}(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:[.,]\d+)?)\s*$/);
      if(co){
        const lat = Number(co[1].replace(',', '.')), lng = Number(co[2].replace(',', '.'));
        if(Math.abs(lat) <= 90 && Math.abs(lng) <= 180){ draw([{ name: lat.toFixed(5) + ', ' + lng.toFixed(5), sub:'Souřadnice', lat, lng, zoom:16, src:[] }]); return; }
      }
      res.innerHTML = '<div class="c-sr-msg">Hledám…</div>';
      const [a, b] = await Promise.allSettled([mapySearch(map, text), osmSearch(map, text)]);
      if(my !== seq) return;   // mezitím nové hledání / zavřeno
      const bad = [a.status === 'rejected', b.status === 'rejected'];
      const list = merge(a.status === 'fulfilled' ? a.value : [], b.status === 'fulfilled' ? b.value : []);
      draw(list, bad[0] && bad[1] ? 'Hledání se nepodařilo, zkus to znovu.' :
        bad[0] || bad[1] ? ('Hledání v ' + (bad[0] ? 'Mapy.com' : 'OpenStreetMap') + ' se nepodařilo' + (list.length ? ' – ukázáno jen z druhého zdroje.' : '.')) : '');
    });

    return { clearPin, close };
  }
  window.CendurSearch = { init };
})();
