// ---------------------------------------------------------------
// CendurOFF – záložka Trasy v Komunitě (v5.142), etapa 1: seznam tras + detail trasy
// - seznam: lehký dotaz /api/trasy (bez bodů trasy a bez celých fotek), karty po 20, filtry a řazení
// - detail: /api/routes/:id (mapa, výškový profil, statistiky, fotky, popis, hodnocení a recenze), stažení GPX, sdílení
// - mapa je OpenStreetMap (zdarma); Leaflet se stáhne až při otevření detailu
// - adresa: komunita.html#trasy (seznam) a #trasy/<id> (detail)
// ---------------------------------------------------------------
(function(){
  const API = window.CENDUROFF_API_URL || '';
  const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
  const TYPES = { transport:{ label:'Transportní', color:'#00C853', edge:'#007C33' }, cenduro:{ label:'Cenduro', color:'#FF8800', edge:'#9E5400' }, offroad:{ label:'Offroad', color:'#FF1744', edge:'#9E0E2A' } };
  const SORTS = [['new', 'Nejnovější'], ['rating', 'Nejlépe hodnocené'], ['long', 'Nejdelší'], ['climb', 'Nejvíc stoupání']];
  const KRAJE = { CZ10:'Praha', CZ20:'Středočeský', CZ31:'Jihočeský', CZ32:'Plzeňský', CZ41:'Karlovarský', CZ42:'Ústecký', CZ51:'Liberecký', CZ52:'Královéhradecký',
    CZ53:'Pardubický', CZ63:'Vysočina', CZ64:'Jihomoravský', CZ71:'Olomoucký', CZ72:'Zlínský', CZ80:'Moravskoslezský' };
  const PAGE = 20, MAX_WORDS = 200;

  const VQ = (document.currentScript && document.currentScript.src.indexOf('?') > -1) ? document.currentScript.src.slice(document.currentScript.src.indexOf('?')) : '';
  let me = null, root = null, st = { scope:'atlas', kraj:'', q:'', type:'', sort:'new', offset:0, total:0, busy:false };
  let map = null, mapMarker = null, paid = null;   // paid = { ids:Set, price, free }
  let seq = 0;                                      // zahodí odpověď, když se mezitím otevřela jiná trasa

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const num = (v, d) => Number(v).toFixed(d == null ? 1 : d).replace('.', ',');
  const day = v => v ? new Date(v).toLocaleDateString('cs-CZ', { day:'numeric', month:'numeric', year:'numeric' }) : '';
  const typeOf = r => TYPES[r && r.route_type] ? r.route_type : 'offroad';
  const token = () => { try{ return localStorage.getItem('cenduroff.token'); }catch(e){ return null; } };
  async function api(url, opt){
    const o = Object.assign({ credentials:'include' }, opt), t = token();
    if(t) o.headers = Object.assign({}, o.headers, { Authorization:'Bearer ' + t });
    const res = await fetch(API + url, o);
    let d = null; try{ d = await res.json(); }catch(e){}
    if(!res.ok) throw new Error((d && d.error) || 'Něco se nepovedlo.');
    return d;
  }
  // doplňkové skripty (společné pomůcky, správa trasy…) se stahují až když je detail potřebuje
  const libs = {};
  function lib(name){ return libs[name] || (libs[name] = new Promise(res => { const s = document.createElement('script'); s.src = 'public/' + name + VQ; s.onload = s.onerror = () => res(); document.body.appendChild(s); })); }
  // stav roadbooku ke všem trasám (jako v Atlasu: jeden dotaz, drží 5 minut)
  let rbP = null, rbAt = 0, ridesP = null;
  function rbStates(){
    if(rbP && Date.now() - rbAt < 300000) return rbP;
    rbAt = Date.now();
    rbP = fetch(API + '/api/roadbooks').then(x => x.ok ? x.json() : []).then(list => {
      const m = {};
      (Array.isArray(list) ? list : []).forEach(x => { m[x.route_id] = x.state || (x.stale ? 'check' : x.status === 'ready' ? 'ready' : 'draft'); });
      return m;
    }).catch(() => { rbP = null; return {}; });
    return rbP;
  }
  const json = (method, body) => ({ method, headers:{ 'Content-Type':'application/json' }, body: JSON.stringify(body || {}) });
  const stars = n => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));

  // ---------- seznam ----------
  function buildList(){
    root.innerHTML =
      '<div class="tr-filters">' +
        (me ? '<select class="k-in tr-scope" aria-label="Které trasy zobrazit"><option value="atlas">Veřejné trasy</option><option value="mine">Soukromé trasy</option><option value="all">Vše</option></select>' : '') +
        '<select class="k-in tr-kraj" aria-label="Kraj"><option value="">Všechny kraje</option>' + Object.keys(KRAJE).map(k => '<option value="' + k + '">' + (k === 'CZ10' || k === 'CZ63' ? KRAJE[k] : KRAJE[k] + ' kraj') + '</option>').join('') + '<option value="none">Mimo ČR</option></select>' +
        '<select class="k-in tr-type" aria-label="Typ trasy"><option value="">Všechny typy</option>' + Object.keys(TYPES).map(k => '<option value="' + k + '">' + TYPES[k].label + '</option>').join('') + '</select>' +
        '<select class="k-in tr-sort" aria-label="Řazení">' + SORTS.map(s => '<option value="' + s[0] + '">' + s[1] + '</option>').join('') + '</select>' +
      '</div>' +
      '<input class="k-in tr-q" type="search" placeholder="Hledat podle názvu" maxlength="60">' +
      '<div class="tr-count" aria-live="polite"></div>' +
      '<div class="tr-list"></div>' +
      '<div class="k-morewrap"><button class="k-btn tr-more" type="button" hidden>Načíst další</button></div>';
    let t = 0;
    root.querySelector('.tr-q').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { st.q = e.target.value.trim(); loadList(true); }, 400); });
    root.querySelector('.tr-sort').addEventListener('change', e => { st.sort = e.target.value; loadList(true); });
    root.querySelector('.tr-kraj').addEventListener('change', e => { st.kraj = e.target.value; loadList(true); });
    root.querySelector('.tr-type').addEventListener('change', e => { st.type = e.target.value; loadList(true); });
    root.querySelector('.tr-more').addEventListener('click', () => loadList(false));
    const sc = root.querySelector('.tr-scope');
    if(sc) sc.addEventListener('change', () => {
      st.scope = sc.value; syncScope(); loadList(true);
      // stejná volba jako na úvodní obrazovce: uloží se do téhož místa a přepíše se i výběr v nabídce
      const hs = document.getElementById('tm-scope'); if(hs){ hs.value = st.scope; hs.dispatchEvent(new Event('change')); }
    });
    root.querySelector('.tr-q').value = st.q; root.querySelector('.tr-sort').value = st.sort; root.querySelector('.tr-kraj').value = st.kraj;   // po návratu z detailu zůstane filtr
    root.querySelector('.tr-type').value = st.type;
    syncScope();
    loadList(true);
  }
  const SCOPE_API = { atlas:'online', mine:'personal', all:'all' };
  const SCOPE_NOTE = { atlas:'Trasy sdílené s ostatními. Klepnutím na trasu otevřeš její detail.', mine:'Tvoje soukromé trasy, nikdo jiný je nevidí.', all:'Veřejné i soukromé trasy dohromady.' };
  function syncScope(){
    const sc = root.querySelector('.tr-scope'); if(sc) sc.value = st.scope;
  }
  // v5.149 samoléčení: fotce bez náhledu (výpadek při nahrání) ho dodělá ten, kdo na to má právo (autor, majitel trasy, admin)
  async function healThumbs(r, photos){
    try{
      if(!me) return;
      const ok = p => me.role === 'admin' || Number(p.user_id) === Number(me.id) || Number(r.owner_id) === Number(me.id);
      const miss = photos.filter(p => p.has_thumb === false && ok(p)).slice(0, 3);
      if(!miss.length) return;
      if(!window.CendurThumb) await new Promise(res => { const s = document.createElement('script'); s.src = 'public/thumb.js' + VQ; s.onload = s.onerror = res; document.body.appendChild(s); });
      if(!window.CendurThumb) return;
      for(const p of miss){
        try{
          const blob = await (await fetch(p.data_url)).blob();
          await api('/api/photos/' + p.id + '/thumb', { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ data: await CendurThumb.make(blob) }) });
        }catch(e){}
      }
    }catch(e){}
  }
  // tvar trasy místo fotky: shape = "x,y x,y …" ve čtverci 0–200
  function shapeBox(shape, color){
    const a = shape.split(' '), f = a[0].split(','), l = a[a.length - 1].split(',');
    return '<div class="tr-c-img tr-c-shape"><svg viewBox="-10 -10 220 220" aria-hidden="true"><polyline points="' + shape + '" fill="none" stroke="' + color + '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + f[0] + '" cy="' + f[1] + '" r="7" fill="#0E3B2A"/><circle cx="' + l[0] + '" cy="' + l[1] + '" r="7" fill="#b33"/></svg></div>';
  }
  function card(r){
    const ty = TYPES[typeOf(r)];
    const rating = r.rating_count > 0 ? '<span>Hodnocení: <b>★ ' + num(r.rating_avg) + '</b> (' + r.rating_count + ')</span>' : '';
    const media = r.thumb_id ? '<img class="tr-c-img" loading="lazy" alt="" src="' + API + '/api/photos/' + r.thumb_id + '/thumb">' : r.shape ? shapeBox(r.shape, ty.color) : '';
    // v5.333: stejná stavba jako karta aktuality – obrázek vlevo, název, řádky údajů
    return '<a class="tr-card" href="#trasy/' + r.id + '">' + media + '<div class="tr-c-info">' +
      '<div class="tr-c-name">' + esc(r.name) + '</div>' +
      '<div class="tr-c-l tr-c-type">' + (window.CendurDiff ? CendurDiff.img(typeOf(r)) : '<span class="tr-dot" style="background:' + ty.color + '"></span>') + '<span>' + ty.label + (r.scope === 'personal' ? ' · soukromá' : '') + (r.regions && r.regions.length ? ' · ' + r.regions.map(k => KRAJE[k] || k).join(', ') : '') + '</span></div>' +
      '<div class="tr-c-l"><span>Délka: <b>' + num(r.distance_km) + ' km</b></span>' +
        (r.elev_gain_m != null ? '<span>Převýšení: <b>' + Math.round(r.elev_gain_m) + ' m</b></span>' : '') + rating + '</div>' +
      '<div class="tr-c-l"><span>Autor: <b>' + esc(r.owner_display) + '</b></span></div></div>' +
    '</a>';
  }
  async function loadList(reset){
    // v5.162: nový seznam má přednost před rozběhnutým načítáním (jinak mohl zůstat prázdný)
    if(st.busy && !reset) return; st.busy = true;
    const my = st.seq = (st.seq || 0) + 1;
    const box = root.querySelector('.tr-list'), more = root.querySelector('.tr-more'), cnt = root.querySelector('.tr-count');
    if(reset){ st.offset = 0; box.innerHTML = '<p class="k-empty">Načítám…</p>'; }
    try{
      const q = '?scope=' + (SCOPE_API[st.scope] || 'online') + '&limit=' + PAGE + '&offset=' + st.offset + '&sort=' + st.sort + (st.type ? '&type=' + st.type : '') + (st.kraj ? '&kraj=' + st.kraj : '') + (st.q ? '&q=' + encodeURIComponent(st.q) : '');
      const d = await api('/api/trasy' + q);
      if(my !== st.seq) return;
      if(reset) box.innerHTML = '';
      box.insertAdjacentHTML('beforeend', d.items.map(card).join(''));
      st.offset += d.items.length; st.total = d.total;
      cnt.textContent = (d.total ? d.total + ' ' + (d.total === 1 ? 'trasa' : d.total < 5 ? 'trasy' : 'tras') + ' · ' : '') + (SCOPE_NOTE[st.scope] || SCOPE_NOTE.atlas);
      if(!d.total) box.innerHTML = '<p class="k-empty">' + (st.scope === 'mine' && !st.q && !st.type && !st.kraj ? 'Zatím nemáš žádné soukromé trasy.' : 'Žádná trasa neodpovídá hledání.') + '</p>';
      more.hidden = st.offset >= d.total;
    }catch(e){ if(my !== st.seq) return; if(reset){ box.innerHTML = '<p class="k-empty">' + esc(e.message) + '</p>'; more.hidden = true; cnt.textContent = ''; } }
    st.busy = false;
  }

  // ---------- detail ----------
  // v5.251: načtení Leaflet se při selhání (pomalá síť, CDN) zkusí znovu, aby mapa nezůstala prázdná
  let lfp = null;
  function loadLeaflet(){
    if(window.L) return Promise.resolve();
    if(lfp) return lfp;
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = LEAFLET + 'leaflet.min.css'; document.head.appendChild(l);
    const attempt = n => new Promise(res => {
      const s = document.createElement('script'); let done = false;
      const end = ok => { if(done) return; done = true; clearTimeout(t); if(ok) return res(true); s.remove(); res(false); };
      const t = setTimeout(() => end(false), 10000);
      s.onload = () => end(true); s.onerror = () => end(false);
      s.src = LEAFLET + 'leaflet.min.js'; document.body.appendChild(s);
    }).then(ok => (ok || n >= 2) ? ok : new Promise(r => setTimeout(r, 700)).then(() => attempt(n + 1)));
    lfp = attempt(0).then(ok => { if(!ok) lfp = null; return ok; });
    return lfp;
  }
  const hav = (a, b) => { const R = 6371, rad = Math.PI / 180, dl = (b[0] - a[0]) * rad, dn = (b[1] - a[1]) * rad;
    const h = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

  function profile(points){
    // kumulativní vzdálenost (km) a výška (m); body bez výšky se přeskočí
    const out = []; let d = 0;
    for(let i = 0; i < points.length; i++){
      if(i) d += hav(points[i - 1], points[i]);
      const e = points[i][2];
      if(e != null && isFinite(e)) out.push([d, +e, points[i][0], points[i][1]]);
    }
    return { pts: out, total: d };
  }
  function drawProfile(cv, pr, color){
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
    const es = pr.pts.map(p => p[1]), lo = Math.min(...es), hi = Math.max(...es), span = Math.max(hi - lo, 10);
    const X = d => 34 + d / (pr.total || 1) * (W - 40), Y = e => 8 + (1 - (e - lo) / span) * (H - 22);
    g.fillStyle = 'rgba(14,59,42,.25)'; g.strokeStyle = color; g.lineWidth = 2;
    g.beginPath(); g.moveTo(X(pr.pts[0][0]), H - 14);
    pr.pts.forEach(p => g.lineTo(X(p[0]), Y(p[1])));
    g.lineTo(X(pr.pts[pr.pts.length - 1][0]), H - 14); g.closePath(); g.fill();
    g.beginPath(); pr.pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.stroke();
    g.fillStyle = '#4F5B54'; g.font = '11px sans-serif'; g.textAlign = 'right';
    g.fillText(Math.round(hi) + ' m', 30, 16); g.fillText(Math.round(lo) + ' m', 30, H - 16);
    g.textAlign = 'right'; g.fillText(num(pr.total) + ' km', W - 2, H - 2);
    return { X, Y };
  }

  function tracksToGPX(name, pts){
    const esc2 = s => String(s).replace(/[<>&]/g, c => ({ '<':'&lt;', '>':'&gt;', '&':'&amp;' }[c]));
    const seg = pts.map(p => '<trkpt lat="' + p[0] + '" lon="' + p[1] + '">' + (p[2] != null && isFinite(p[2]) ? '<ele>' + p[2] + '</ele>' : '') + (p[3] ? '<time>' + new Date(p[3]).toISOString() + '</time>' : '') + '</trkpt>').join('');
    return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="CendurOFF" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>' + esc2(name || 'trasa') + '</name><trkseg>' + seg + '</trkseg></trk>\n</gpx>';
  }
  function saveGPX(name, pts){
    const blob = new Blob([tracksToGPX(name, pts)], { type:'application/gpx+xml' }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = (String(name || 'trasa').trim().replace(/[^a-z0-9_\-]+/gi, '_') || 'trasa') + '.gpx';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // cena stažení: null = bez údaje (vlastní trasa, správce, nepřihlášený), 0 = už zaplaceno, jinak body
  function costOf(r){
    if(!me || !paid || paid.free) return null;
    if(Number(r.owner_id) === Number(me.id)) return null;
    return paid.ids.has(Number(r.id)) ? 0 : paid.price;
  }
  const dlText = r => { const c = costOf(r); return 'Stáhnout GPX' + (c == null ? '' : c === 0 ? ' · zaplaceno' : ' · ' + c + ' b.'); };

  function lightbox(src){
    const o = document.createElement('div'); o.className = 'tr-lb'; o.innerHTML = '<img alt="" src="' + src + '">';
    o.addEventListener('click', () => o.remove()); document.body.appendChild(o);
  }

  async function detail(id){
    const my = ++seq;
    if(map){ map.remove(); map = null; mapMarker = null; }
    root.innerHTML = '<a class="tr-back" href="#trasy">← Všechny trasy</a><p class="k-empty">Načítám trasu…</p>';
    let d;
    try{ d = (await Promise.all([api('/api/routes/' + id), lib('route-utils.js')]))[0]; }
    catch(e){ root.innerHTML = '<a class="tr-back" href="#trasy">← Všechny trasy</a><p class="k-empty">' + esc(e.message) + '</p>'; return; }
    if(my !== seq) return;
    const r = d.route, photos = d.photos || [], ty = TYPES[typeOf(r)];
    const pts = Array.isArray(r.points) ? r.points : [];
    const pr = profile(pts);
    const es = pr.pts.map(p => p[1]);
    let loss = 0; for(let i = 1; i < es.length; i++) if(es[i] < es[i - 1]) loss += es[i - 1] - es[i];
    const mine = me && Number(r.owner_id) === Number(me.id);
    const cl = window.CendurRoute ? CendurRoute.computeClimbs(pts) : null;   // Ø stoupání a nejprudší úsek jako v Atlasu
    const stat = (k, v) => '<div><span>' + k + '</span><b>' + v + '</b></div>';
    root.innerHTML =
      '<a class="tr-back" href="#trasy">← Všechny trasy</a>' +
      '<div class="tr-d-top">' + (window.CendurDiff ? CendurDiff.img(typeOf(r)) : '<span class="tr-dot" style="background:' + ty.color + '"></span>') + ty.label + (r.scope === 'personal' ? ' · soukromá' : '') + '<a class="tr-rb" hidden></a></div>' +
      '<h3 class="tr-d-name">' + esc(r.name) + '</h3>' +
      '<div class="tr-d-by">Autor ' + (window.CendurHeader && CendurHeader.userLink ? CendurHeader.userLink(r.owner_id, r.owner_display) : esc(r.owner_display)) + ' · přidáno ' + day(r.created_at) + (r.gpx_updated_at ? ' · GPX aktualizováno ' + day(r.gpx_updated_at) : '') + '</div>' +
      '<div class="tr-d-rider"></div><div class="tr-d-ridden" hidden></div>' +
      (r.description ? '<div class="tr-desc tr-d-desc">' + esc(r.description).replace(/\n/g, '<br>') + (r.description_by && Number(r.description_by) !== Number(r.owner_id) && r.description_by_display ? '<div class="tr-desc-by">Popis doplnil(a) ' + esc(r.description_by_display) + '</div>' : '') + '</div>' : '') +
      '<div class="tr-d-stats">' + stat('Vzdálenost', num(r.distance_km) + ' km') +
        (r.elev_gain_m != null ? stat('Převýšení +', Math.round(r.elev_gain_m) + ' m') : '') +
        (cl ? stat('Ø stoupání', (cl.biggest ? cl.avgGrade.toFixed(0) : 0) + ' %') + stat('Nejprudší úsek', Math.round(cl.maxGrade) + ' %') : '') +
        (es.length > 1 ? stat('Klesání', Math.round(loss) + ' m') + stat('Nejvyšší bod', Math.round(Math.max(...es)) + ' m') + stat('Nejnižší bod', Math.round(Math.min(...es)) + ' m') : '') +
        '<div class="tr-d-rate"><span>Hodnocení</span><b></b></div></div>' +
      '<div class="tr-surf"></div>' +
      '<div class="tr-d-act"><button class="k-btn tr-dl" type="button">' + dlText(r) + '</button>' +
        '<button class="k-btn k-ghost tr-share" type="button">Sdílet odkaz</button>' +
        '<a class="k-btn k-ghost tr-atlas" href="index.html?trasa=' + r.id + '">Otevřít v Atlasu</a>' +
        '<span class="tr-msg" role="status" aria-live="polite"></span></div>' +
      '<div class="tr-d-act tr-d-go">' +
        '<a class="k-btn k-ghost" href="index.html?trasa=' + r.id + '&akce=navigovat">Navigovat</a>' +
        '<a class="k-btn k-ghost tr-go-rb" href="index.html?trasa=' + r.id + '&akce=roadbook" hidden>Roadbook</a>' +
        '<a class="k-btn k-ghost" href="index.html?trasa=' + r.id + '&akce=dojet">Dojet na trasu</a>' +
        (r.scope === 'personal' || !me ? '' : '<a class="k-btn k-ghost" href="index.html?trasa=' + r.id + '&akce=problem">Nahlásit problém</a>') +
      '</div>' +
      '<div class="tr-map" id="tr-map"></div>' +
      (es.length > 1 ? '<canvas class="tr-prof" aria-label="Výškový profil"></canvas><div class="tr-prof-read"> </div>' : '') +
      (photos.length ? '<h4 class="tr-h">Fotky</h4><div class="tr-photos">' + photos.map(p => '<div class="tr-ph" data-id="' + p.id + '"><div class="tr-ph-box"><img loading="lazy" alt="" src="' + p.data_url + '"><span class="tr-ph-n" hidden></span>' + (p.is_main ? '<span class="tr-ph-main">HLAVNÍ</span>' : '') + '</div>' + (p.user_id && Number(p.user_id) !== Number(r.owner_id) && p.user_display ? '<div class="tr-ph-by">Foto: ' + esc(p.user_display) + '</div>' : '') + '<div class="tr-ph-act"></div><div class="tr-ph-own"></div></div>').join('') + '</div><p class="tr-msg tr-ph-msg"></p>' : '') +
      '<h4 class="tr-h">Hodnocení a recenze</h4><div class="tr-rv"></div>' +
      '<div class="tr-own"></div>';
    window.scrollTo(0, 0);

    const msg = root.querySelector('.tr-msg'), say = t => { msg.textContent = t || ''; };
    // hodnocení (průměr)
    const rateBox = root.querySelector('.tr-d-rate b');
    const showAvg = (avg, cnt) => { rateBox.innerHTML = cnt > 0 ? '★ ' + num(avg) + ' <small>(' + cnt + ')</small>' : 'zatím bez hodnocení'; };
    showAvg(r.rating_avg, r.rating_count);

    // stažení
    const dlBtn = root.querySelector('.tr-dl');
    if(me){ api('/api/points/paid').then(p => { if(my !== seq) return; paid = { ids:new Set((p.ids || []).map(Number)), price:Number(p.price) || 0, free:!!p.unlimited || !(Number(p.price) > 0) }; dlBtn.textContent = dlText(r); }).catch(() => {}); }
    dlBtn.addEventListener('click', async () => {
      if(!me){ say('Stahování GPX je pro přihlášené.'); return; }
      dlBtn.disabled = true; say('');
      try{
        const pay = await api('/api/points/download', json('POST', { routeIds:[r.id] }));
        if(paid && !mine) paid.ids.add(Number(r.id));
        if(window.CendurHeader && window.CendurHeader.refreshPoints) window.CendurHeader.refreshPoints();
        dlBtn.textContent = dlText(r);
        saveGPX(r.name, pts);
        if(pay && pay.charged > 0) say('Staženo za ' + pay.charged + ' b. Zůstatek ' + pay.balance + ' b.');
      }catch(e){ say(e.message + ' Body získáš přidáním veřejných tras, míst a akcí.'); }
      dlBtn.disabled = false;
    });
    root.querySelector('.tr-share').addEventListener('click', async () => {
      const url = location.origin + location.pathname.replace(/[^/]*$/, '') + 'komunita.html#trasy/' + r.id;
      try{ if(navigator.share){ await navigator.share({ title:r.name, url }); return; } }catch(e){ if(e && e.name === 'AbortError') return; }
      try{ await navigator.clipboard.writeText(url); say('Odkaz zkopírován.'); }catch(e){ say(url); }
    });
    root.querySelectorAll('.tr-photos img').forEach(im => im.addEventListener('click', () => lightbox(im.src)));
    healThumbs(r, photos);

    // hodnocení a recenze i výškový profil se vykreslí hned, mapa (Leaflet z CDN) až se stáhne
    renderReviews(r, d.reviews || [], showAvg, my);
    const cv = root.querySelector('.tr-prof');
    if(cv){
      const read = root.querySelector('.tr-prof-read');
      drawProfile(cv, pr, ty.color);
      const hover = ev => {
        const rc = cv.getBoundingClientRect(), x = (ev.clientX - rc.left - 34) / (rc.width - 40) * pr.total;
        let best = pr.pts[0]; for(const p of pr.pts){ if(Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p; }
        read.textContent = num(best[0]) + ' km · ' + Math.round(best[1]) + ' m n. m.';
        if(!map || !window.L) return;
        if(!mapMarker) mapMarker = L.circleMarker([best[2], best[3]], { radius:6, color:'#fff', weight:2, fillColor:'#1E88E5', fillOpacity:1 }).addTo(map); else mapMarker.setLatLng([best[2], best[3]]);
      };
      cv.addEventListener('pointermove', hover); cv.addEventListener('pointerdown', hover);
      window.addEventListener('resize', () => { if(my === seq && cv.isConnected) drawProfile(cv, pr, ty.color); });
    }
    if(pts.length > 1){
      await loadLeaflet(); if(my !== seq) return;
    }
    if(pts.length > 1 && window.L){
      map = L.map('tr-map', { scrollWheelZoom:false });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom:19, attribution:'© OpenStreetMap' }).addTo(map);
      const ll = pts.map(p => [p[0], p[1]]);
      L.polyline(ll, { color:ty.edge, weight:8, opacity:.9, interactive:false }).addTo(map);   // v5.324: obtah vždy tmavším odstínem trasy, nikdy bíle
      const line = L.polyline(ll, { color:ty.color, weight:5, opacity:.95 }).addTo(map);
      L.circleMarker(ll[0], { radius:7, color:'#fff', weight:2, fillColor:'#2E7D32', fillOpacity:1 }).addTo(map);
      L.circleMarker(ll[ll.length - 1], { radius:7, color:'#fff', weight:2, fillColor:'#C62828', fillOpacity:1 }).addTo(map);
      map.fitBounds(line.getBounds(), { padding:[20, 20] });
    }else{
      const m = root.querySelector('.tr-map');
      if(m && pts.length > 1){
        m.innerHTML = '<div class="tr-map-fail">Mapu se nepodařilo načíst. <button type="button" class="k-btn">Zkusit znovu</button></div>';
        m.querySelector('button').onclick = () => { m.innerHTML = '<div class="tr-map-fail">Načítám mapu…</div>'; loadLeaflet().then(() => { if(my === seq && window.L) detail(id); else if(my === seq) m.querySelector('.tr-map-fail').textContent = 'Mapu se nepodařilo načíst. Zkontroluj připojení.'; }); };
      }else if(m) m.remove();
    }
    photoPos(r, photos, my);
    loadSurface(r.id, my, 0);
    info(r, my);
    if(me){
      await Promise.all([lib('thumb.js'), lib('exif-gps.js'), lib('trasy-edit.js')]); if(my !== seq) return;
      if(window.CendurTrasyEdit) CendurTrasyEdit.mount({ root, r, photos, me, api, json, day, num, lib, reload:() => { if(my !== seq) return; const y = window.scrollY; detail(r.id).then(() => window.scrollTo(0, y)); } });
    }
  }

  // ---------- stav roadbooku, projeto, hodnost autora ----------
  function info(r, my){
    const RB = { ready:'Roadbook ready', check:'Roadbook ke kontrole', draft:'Roadbook rozpracovaný', auto:'Bez roadbooku' };
    rbStates().then(m => {
      if(my !== seq) return;
      const st = m[r.id] || 'auto', chip = root.querySelector('.tr-rb');
      if(chip){ chip.className = 'tr-rb rb-' + st; chip.innerHTML = '<i></i>' + RB[st] + (st === 'auto' ? '' : ' ›'); if(st !== 'auto') chip.href = 'index.html?trasa=' + r.id + '&akce=roadbook'; chip.hidden = false; }
      const go = root.querySelector('.tr-go-rb'); if(go && st !== 'auto') go.hidden = false;
    });
    if(me){
      if(!ridesP) ridesP = api('/api/me/rides').catch(() => { ridesP = null; return []; });
      ridesP.then(rows => {
        if(my !== seq) return;
        const x = (rows || []).find(v => Number(v.route_id) === Number(r.id)), el = root.querySelector('.tr-d-ridden');
        if(x && el){ el.hidden = false; el.textContent = 'Projeto' + (x.n > 1 ? ' ' + x.n + '×' : '') + (x.last ? ' · naposledy ' + day(x.last) : ''); }
      });
    }
    if(r.owner_id && window.CendurRider){
      fetch(API + '/api/riders/' + encodeURIComponent(r.owner_id)).then(x => x.ok ? x.json() : null).then(p => {
        const el = root.querySelector('.tr-d-rider');
        if(my !== seq || !p || !el) return;
        const b = CendurRider.badgeFor(p.km);
        const got = (CendurRider.achievements ? CendurRider.achievements(p.stats, p.earned) : []).filter(a => a.got);
        el.innerHTML = '<span class="tr-pill" title="' + esc(b.name + ' – najeto ' + CendurRider.fmtKm(p.km)) + '">' + b.icon + ' ' + esc(b.name) + '</span>' +
          (got.length ? '<span class="tr-pill tr-ach">' + got.map(a => '<span title="' + esc(a.name + ' – ' + a.desc) + '">' + a.icon + '</span>').join('') + '</span>' : '') +
          (p.bike ? '<span class="tr-pill tr-bike">' + esc(p.bike) + '</span>' : '');
      }).catch(() => {});
    }
  }

  // ---------- povrch trasy (asfalt / šotolina / hlína) ----------
  const SURF = [ ['asfalt','Asfalt','sf-asf'], ['sotolina','Šotolina','sf-sot'], ['hlina','Hlína a ostatní','sf-hli'], ['nezname','Mimo cesty v mapě','sf-unk'] ];
  async function loadSurface(id, my, tries){
    const box = root.querySelector('.tr-surf'); if(!box) return;
    if(!tries) box.innerHTML = '<p class="tr-msg">Zjišťuji povrch z mapy…</p>';
    try{
      const tk = token();   // soukromé trasy server vrátí jen přihlášenému majiteli, proto i tady hlavička s tokenem
      const res = await fetch(API + '/api/routes/' + id + '/terrain', { credentials:'include', headers: tk ? { Authorization:'Bearer ' + tk } : {} });
      if(my !== seq) return;
      if(res.status === 202){
        if(tries < 24) setTimeout(() => { if(my === seq) loadSurface(id, my, tries + 1); }, 5000);
        else box.innerHTML = '<p class="tr-msg">Povrch se zatím nepodařilo zjistit.</p>';
        return;
      }
      if(!res.ok) throw new Error('x');
      const t = (await res.json()).data || {}, sf = t.surface || {}, pct = k => Math.round((sf[k] || 0) * 100);
      const bar = SURF.filter(x => (sf[x[0]] || 0) > 0.004).map(x => '<i class="' + x[2] + '" style="width:' + ((sf[x[0]] || 0) * 100).toFixed(1) + '%" title="' + x[1] + ' ' + pct(x[0]) + ' %"></i>').join('');
      const leg = SURF.filter(x => x[0] !== 'nezname' || pct('nezname') > 0).map(x => '<span><i class="' + x[2] + '"></i>' + x[1] + ' <b>' + pct(x[0]) + ' %</b></span>').join('');
      box.innerHTML = '<div class="surf-bar">' + bar + '</div><div class="surf-legend">' + leg + '</div>';
      // v5.214: brody a závory v přehledu nahoře mezi ostatními čísly (před Hodnocením)
      const stats = root.querySelector('.tr-d-stats'), rate = stats && stats.querySelector('.tr-d-rate');
      if(stats && !stats.querySelector('.tr-st-obst')){
        [['Brody', t.fords]].forEach(x => {
          const d = document.createElement('div'); d.className = 'tr-st-obst';
          d.innerHTML = '<span>' + x[0] + '</span><b>' + (Number(x[1]) || 0) + '</b>';
          stats.insertBefore(d, rate || null);
        });
      }
    }catch(e){ if(my === seq && box) box.innerHTML = '<p class="tr-msg">Povrch teď nejde zjistit.</p>'; }
  }

  // ---------- místa fotek na mapě (v5.151) ----------
  function photoPos(r, photos, my){
    if(!photos.length) return;
    const canEdit = p => !!me && (me.role === 'admin' || Number(p.user_id) === Number(me.id) || Number(r.owner_id) === Number(me.id));
    const msg = root.querySelector('.tr-ph-msg'), markers = {};
    let placing = null;
    const say = t => { if(msg) msg.textContent = t || ''; };
    const has = p => p.lat != null && p.lon != null;
    function draw(){
      let n = 0;
      photos.forEach(p => {
        const el = root.querySelector('.tr-ph[data-id="' + p.id + '"]'); if(!el) return;
        const badge = el.querySelector('.tr-ph-n'), act = el.querySelector('.tr-ph-act');
        if(markers[p.id]){ markers[p.id].remove(); delete markers[p.id]; }
        if(has(p)){
          n++; badge.hidden = false; badge.textContent = n;
          if(map && window.L){
            markers[p.id] = L.marker([p.lat, p.lon], { icon:L.divIcon({ className:'', html:'<div class="tr-pm">' + n + '</div>', iconSize:[24, 24], iconAnchor:[12, 12] }) }).addTo(map);
            markers[p.id].on('click', () => lightbox(p.data_url));
          }
        }else badge.hidden = true;
        act.innerHTML = canEdit(p) && map ? '<button type="button" class="tr-lnk" data-a="set">' + (placing === p.id ? 'Zrušit' : has(p) ? 'Změnit místo' : 'Místo na mapě') + '</button>' + (has(p) ? '<button type="button" class="tr-lnk" data-a="del">Odebrat místo</button>' : '') : '';
      });
    }
    async function save(p, lat, lon){
      try{
        await api('/api/photos/' + p.id + '/pos', json('PUT', { lat, lon }));
        p.lat = lat; p.lon = lon;
      }catch(e){ say(e.message); }
    }
    function stop(){ placing = null; if(map) map.getContainer().style.cursor = ''; if(map) map.off('click', onMap); }
    async function onMap(e){
      const p = photos.find(x => x.id === placing); stop();
      if(p){ await save(p, +e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)); say(''); }
      draw();
    }
    root.querySelectorAll('.tr-ph-act').forEach(box => box.addEventListener('click', async e => {
      const b = e.target.closest('button'); if(!b) return;
      const p = photos.find(x => String(x.id) === box.parentNode.dataset.id); if(!p) return;
      if(b.dataset.a === 'del'){ await save(p, null, null); draw(); return; }
      if(placing === p.id){ stop(); say(''); draw(); return; }
      stop(); placing = p.id; map.getContainer().style.cursor = 'crosshair'; map.on('click', onMap);
      say('Klepni na mapu na místo, kde byla fotka pořízena.'); draw();
      map.getContainer().scrollIntoView({ block:'center', behavior:'smooth' });
    }));
    draw();
  }

  // ---------- hodnocení a recenze ----------
  async function renderReviews(r, reviews, showAvg, my){
    const box = root.querySelector('.tr-rv'); if(!box) return;
    let can = false, myStars = null;
    if(me){
      try{ can = (await api('/api/trasy/' + r.id + '/me')).can_rate; }catch(e){}
      myStars = r.my_rating == null ? null : Number(r.my_rating);
      if(my !== seq) return;
    }
    const list = rs => rs.length ? rs.map(v =>
      '<div class="tr-review"><div class="tr-rv-h"><b>' + esc(v.author_display) + '</b> <small>' + day(v.updated_at || v.created_at) + '</small></div><p>' + esc(v.text).replace(/\n/g, '<br>') + '</p></div>').join('')
      : '<p class="k-empty">Zatím žádná recenze.</p>';
    let html = '';
    if(!me) html += '<p class="k-note">Hodnotit a psát recenze mohou přihlášení členové, kteří trasu projeli.</p>';
    else if(!can) html += '<p class="k-note">Hodnotit a psát recenze můžeš jen u tras, které jsi projel(a).</p>';
    else{
      const mineRv = reviews.find(v => Number(v.user_id) === Number(me.id));
      html += '<div class="tr-form"><div class="tr-stars" role="radiogroup" aria-label="Tvoje hodnocení">' +
        [1, 2, 3, 4, 5].map(n => '<button type="button" class="tr-star' + (myStars >= n ? ' on' : '') + '" data-n="' + n + '" aria-label="' + n + ' z 5">★</button>').join('') + '</div>' +
        '<textarea class="k-in tr-text" rows="3" maxlength="2000" placeholder="Recenze: jaká byla cesta, na co si dát pozor (max. ' + MAX_WORDS + ' slov)">' + esc(mineRv ? mineRv.text : '') + '</textarea>' +
        '<div class="k-fbtns"><button class="k-btn tr-save" type="button">Uložit recenzi</button>' + (mineRv ? '<button class="k-btn k-ghost tr-del" type="button">Smazat recenzi</button>' : '') +
        '<span class="tr-msg tr-fmsg" role="status"></span></div></div>';
    }
    box.innerHTML = html + '<div class="tr-rv-list">' + list(reviews) + '</div>';
    const fm = box.querySelector('.tr-fmsg'), say = t => { if(fm) fm.textContent = t || ''; };
    box.querySelectorAll('.tr-star').forEach(b => b.addEventListener('click', async () => {
      const n = Number(b.dataset.n);
      try{
        const s = await api('/api/routes/' + r.id + '/rating', json('PUT', { stars:n }));
        myStars = s.my_rating; r.my_rating = myStars; showAvg(s.rating_avg, s.rating_count);
        box.querySelectorAll('.tr-star').forEach(x => x.classList.toggle('on', Number(x.dataset.n) <= myStars)); say('Hodnocení uloženo.');
      }catch(e){ say(e.message); }
    }));
    const save = box.querySelector('.tr-save'), del = box.querySelector('.tr-del');
    if(save) save.addEventListener('click', async () => {
      const t = box.querySelector('.tr-text').value.trim();
      if(!t){ say('Napiš text recenze.'); return; }
      const w = t.split(/\s+/).filter(Boolean).length; if(w > MAX_WORDS){ say('Recenze může mít nejvýš ' + MAX_WORDS + ' slov (teď ' + w + ').'); return; }
      try{ const x = await api('/api/routes/' + r.id + '/review', json('PUT', { text:t })); renderReviews(r, x.reviews, showAvg, my); }catch(e){ say(e.message); }
    });
    if(del) del.addEventListener('click', async () => {
      try{ const x = await api('/api/routes/' + r.id + '/review', { method:'DELETE' }); renderReviews(r, x.reviews || reviews.filter(v => Number(v.user_id) !== Number(me.id)), showAvg, my); }catch(e){ say(e.message); }
    });
  }

  // ---------- vstup z komunita.js ----------
  window.CendurTrasy = {
    show(user, sub){
      me = user || null;
      st.scope = me && window.CendurHeader && window.CendurHeader.scopeMode ? window.CendurHeader.scopeMode() : 'atlas';
      root = document.getElementById('tr-root'); if(!root) return;
      const id = parseInt(sub, 10);
      if(id > 0){ detail(id); return; }
      seq++; if(map){ map.remove(); map = null; mapMarker = null; }
      if(!root.querySelector('.tr-list') || (root.querySelector('.tr-scope') ? !me : !!me)) buildList();   // po přihlášení se výběr atlasu objeví
    }
  };
})();
