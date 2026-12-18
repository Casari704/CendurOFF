// v5.196: samostatná stránka Nahrát GPX – výběr souboru, výběr tras z mapy, pak předání do plánovače (IndexedDB 'pending')
(function(){
  'use strict';
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const $ = id => document.getElementById(id);
  const esc = s => String(s || '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let map = null, layer = null, tracks = [], wpts = [], fileName = '', suggested = '', lines = [];

  function parse(text){
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if(doc.querySelector('parsererror')) throw new Error('Soubor se nepodařilo přečíst jako GPX.');
    const num = (p, t) => { const e = p.getElementsByTagName(t)[0]; const v = e ? parseFloat(e.textContent) : NaN; return isNaN(v) ? null : v; };
    const pt = p => [parseFloat(p.getAttribute('lat')), parseFloat(p.getAttribute('lon')), num(p, 'ele')];
    const ok = p => !isNaN(p[0]) && !isNaN(p[1]);
    let els = Array.from(doc.getElementsByTagName('trk')), tag = 'trkpt';
    if(!els.length){ els = Array.from(doc.getElementsByTagName('rte')); tag = 'rtept'; }
    const trk = els.map((el, i)=>{
      const n = Array.from(el.children).find(c=>c.localName === 'name');
      return { name: (n && n.textContent.trim()) || ('Trasa ' + (i + 1)), points: Array.from(el.getElementsByTagName(tag)).map(pt).filter(ok) };
    }).filter(t=>t.points.length >= 2);
    const w = Array.from(doc.getElementsByTagName('wpt')).map(pt).filter(ok);
    if(!trk.length && w.length < 2) throw new Error('V souboru nebyly nalezeny žádné body trasy.');
    const ne = doc.querySelector('metadata > name');
    return { tracks: trk, wpts: w, name: ne ? ne.textContent.trim() : '' };
  }
  function km(pts){
    let d = 0;
    for(let i = 1; i < pts.length; i++){
      const a = pts[i-1], b = pts[i], r = Math.PI / 180;
      const x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r;
      d += Math.sqrt(x*x + y*y) * 6371;
    }
    return d;
  }
  const fmtKm = v => v.toFixed(1).replace('.', ',') + ' km';
  const style = on => on ? { color:'#1E64D6', weight:6, opacity:1, dashArray:null } : { color:'#E08A00', weight:4, opacity:0.9, dashArray:'8 8' };

  function showErr(m){ const e = $('up-err'); e.textContent = m || ''; e.hidden = !m; }
  async function openFile(f){
    showErr('');
    if(!f) return;
    try{
      const r = parse(await f.text());
      tracks = r.tracks; wpts = r.wpts; suggested = r.name; fileName = f.name;
      showSelect();
    }catch(e){ showErr(e.message || 'Soubor se nepodařilo načíst.'); }
  }

  function boxes(){ return Array.from(document.querySelectorAll('#up-list input')); }
  function refresh(){
    const bs = boxes();
    bs.forEach(b=>b.closest('.up-it').classList.toggle('on', b.checked));
    lines.forEach((l, i)=>{ const b = bs.find(x=>x.dataset.k === 'trk' && Number(x.dataset.i) === i); const on = !!(b && b.checked); l.setStyle(style(on)); if(on) l.bringToFront(); });
    const n = bs.filter(b=>b.checked).length, w = bs.some(b=>b.checked && b.dataset.k === 'wpt');
    $('up-go').disabled = n === 0;
    $('up-go').textContent = 'Pokračovat do plánovače' + (n > 1 && !w ? ' (' + n + ' spojit)' : '');
  }
  function showSelect(){
    $('up-start').hidden = true; $('up-sel').hidden = false;
    $('up-fname').textContent = fileName;
    const multi = tracks.length + (wpts.length >= 2 ? 1 : 0) > 1;
    $('up-hint').textContent = multi ? 'Klikni na trasy v mapě nebo v seznamu. Víc vybraných tras se spojí za sebou v pořadí ze souboru.' : 'Trasa se otevře v plánovači.';
    $('up-tools').hidden = tracks.length < 2;
    $('up-list').innerHTML = tracks.map((t, i)=>'<label class="up-it"><input type="checkbox" data-k="trk" data-i="' + i + '"' + (multi ? '' : ' checked') + '><span><b>' + esc(t.name) + '</b><small>' + fmtKm(km(t.points)) + ' · ' + t.points.length + ' bodů</small></span></label>').join('') +
      (wpts.length >= 2 ? '<label class="up-it"><input type="checkbox" data-k="wpt"' + (tracks.length ? '' : ' checked') + '><span><b>Body (waypointy)</b><small>' + wpts.length + ' bodů – spojí se po cestách v pořadí ze souboru</small></span></label>' : '');
    boxes().forEach(b=>b.addEventListener('change', ()=>{
      if(b.checked) boxes().forEach(o=>{ if(o !== b && o.dataset.k !== b.dataset.k) o.checked = false; });   // body a trasy se nemíchají
      refresh();
    }));
    if(!map){
      map = L.map('up-map', { zoomControl:true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom:19, attribution:'© OpenStreetMap' }).addTo(map);
    }
    setTimeout(()=>{
      map.invalidateSize();
      if(layer) map.removeLayer(layer);
      layer = L.layerGroup().addTo(map);
      lines = tracks.map((t, i)=>{
        const l = L.polyline(t.points.map(p=>[p[0], p[1]]), style(false)).addTo(layer);
        l.bindTooltip(t.name, { sticky:true });
        l.on('click', ()=>{ const b = boxes().find(x=>x.dataset.k === 'trk' && Number(x.dataset.i) === i); b.checked = !b.checked; if(b.checked) boxes().forEach(o=>{ if(o.dataset.k === 'wpt') o.checked = false; }); refresh(); });
        return l;
      });
      const all = tracks.length ? [].concat.apply([], tracks.map(t=>t.points)) : wpts;
      if(wpts.length) wpts.forEach(p=>L.circleMarker([p[0], p[1]], { radius:5, color:'#1E64D6', weight:2, fillColor:'#fff', fillOpacity:1 }).addTo(layer));
      try{ map.fitBounds(L.latLngBounds(all.map(p=>[p[0], p[1]])), { padding:[30, 30] }); }catch(e){}
      refresh();
    }, 50);
  }
  function showStart(){ $('up-sel').hidden = true; $('up-start').hidden = false; showErr(''); }

  function stash(data){
    return new Promise((res, rej)=>{
      const rq = indexedDB.open('cenduroff-gpx', 1);
      rq.onupgradeneeded = ()=> rq.result.createObjectStore('p');
      rq.onerror = ()=> rej(rq.error);
      rq.onsuccess = ()=>{
        const tx = rq.result.transaction('p', 'readwrite');
        tx.objectStore('p').put(Object.assign({ t: Date.now() }, data), 'pending');
        tx.oncomplete = ()=>{ rq.result.close(); res(); };
        tx.onerror = ()=> rej(tx.error);
      };
    });
  }
  async function go(){
    const bs = boxes().filter(b=>b.checked);
    if(!bs.length) return;
    let data;
    if(bs.some(b=>b.dataset.k === 'wpt')) data = { name: suggested || fileName.replace(/\.gpx$/i, ''), wpt:true, points: wpts };
    else{
      const sel = bs.map(b=>tracks[Number(b.dataset.i)]);
      data = { name: sel.length === 1 ? sel[0].name : (suggested || fileName.replace(/\.gpx$/i, '')), wpt:false, points: [].concat.apply([], sel.map(t=>t.points)) };
    }
    $('up-go').disabled = true;
    try{ await stash(data); }catch(e){ $('up-go').disabled = false; alert('Trasu se nepodařilo předat plánovači.'); return; }
    location.href = 'planovac.html?nahrat=1';
  }

  async function boot(){
    let user = null;
    try{
      const o = { credentials:'include' };
      let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
      if(t) o.headers = { Authorization: 'Bearer ' + t };
      const res = await fetch(API_URL + '/api/auth/me', o);
      if(res.ok) user = await res.json();
    }catch(e){}
    if(!user){
      // nahrané trasy se ukládají do účtu – nejdřív přihlášení a zpět (pojistka proti smyčce)
      let hops = [];
      try{ hops = JSON.parse(sessionStorage.getItem('upAuthHops') || '[]').filter(t=>Date.now() - t < 20000); }catch(e){}
      if(hops.length < 2){
        hops.push(Date.now()); try{ sessionStorage.setItem('upAuthHops', JSON.stringify(hops)); }catch(e){}
        location.replace('index.html?next=' + encodeURIComponent('nahrat.html'));
        return;
      }
    }
    try{ sessionStorage.removeItem('upAuthHops'); }catch(e){}
    document.body.classList.remove('auth-pending');
    if(window.CendurHeader && user) window.CendurHeader.setUser(user);

    $('up-pick').addEventListener('click', ()=> $('up-file').click());
    $('up-file').addEventListener('change', e=>{ const f = e.target.files[0]; e.target.value = ''; openFile(f); });
    const drop = $('up-drop');
    ['dragenter', 'dragover'].forEach(n=>document.addEventListener(n, e=>{ e.preventDefault(); drop.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(n=>document.addEventListener(n, e=>{ e.preventDefault(); drop.classList.remove('drag'); }));
    document.addEventListener('drop', e=>{ const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if(f && !$('up-start').hidden) openFile(f); });
    $('up-other').addEventListener('click', showStart);
    $('up-cancel').addEventListener('click', showStart);
    $('up-all').addEventListener('click', ()=>{ boxes().forEach(b=>{ b.checked = b.dataset.k === 'trk'; }); refresh(); });
    $('up-none').addEventListener('click', ()=>{ boxes().forEach(b=>{ b.checked = false; }); refresh(); });
    $('up-go').addEventListener('click', go);
    document.addEventListener('keydown', e=>{ if(e.key === 'Escape' && !$('up-sel').hidden) showStart(); });
  }
  boot();
})();
