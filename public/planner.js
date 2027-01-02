(function(){
// ===============================================================
// CendurOFF – plánovač tras (planovac.html)
//
// Trasa = řada bodů (wps) a mezi každými dvěma sousedními body jeden úsek (segs).
// Úsek má režim:
//   'route'    – vedený po cestách plánovačem BRouter (brouter.de)
//   'straight' – přímá čára mezi body (nezávisle na mapě)
//   'raw'      – původní geometrie z nahrané/upravované GPX (zůstává beze změny,
//                dokud se nepohne s některým z jeho krajních bodů)
// ===============================================================

const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz'; // prázdná/chybějící adresa = Railway
const BROUTER_URL = 'https://brouter.de/brouter';
const DRAFT_KEY = 'cenduroff.planner.draft';
const IMPORT_KEY = 'cenduroff.planner.import';
const SETTINGS_KEY = 'cenduroff.planner.settings';
const PROFILE_CACHE_KEY = 'cenduroff.planner.brouterProfiles';
const MAX_EDIT_NODES = 400;   // kolik bodů nejvýš vytvoří import GPX (zbytek zůstane jako geometrie úseků)

const ROUTE_TYPES = {
  transport: { label:'Transportní', color:'#00C853' },
  cenduro:   { label:'Cenduro',     color:'#FF8800' },
  offroad:   { label:'Offroad',     color:'#FF1744' }
};
// v5.293: každý úsek po cestách má vlastní režim (Offroad / Silnice) a barvu
const PREFS = { teren:{ label:'Offroad', color:'#1E64D6' }, silnice:{ label:'Silnice', color:'#263238' } };
const COLORS = { straight:'#E9851C', raw:'#6A3FB5', error:'#D32F2F', loading:'#7A8A7A' };

// ---------------------------------------------------------------
// Pomocné funkce
// ---------------------------------------------------------------
function toast(msg, ms){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(toast._h);
  toast._h = setTimeout(()=>{ t.style.display='none'; }, ms || 3200);
}
function escapeHtml(s){ return (s||'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function haversine(a,b){
  const R=6371000, toRad=d=>d*Math.PI/180;
  const dLat=toRad(b[0]-a[0]), dLon=toRad(b[1]-a[1]);
  const s=Math.sin(dLat/2)**2 + Math.cos(toRad(a[0]))*Math.cos(toRad(b[0]))*Math.sin(dLon/2)**2;
  return 2*R*Math.asin(Math.sqrt(s));
}
function computeStats(points){
  let dist=0, gain=0;
  for(let i=1;i<points.length;i++){
    dist += haversine(points[i-1], points[i]);
    const d = (points[i][2]||0) - (points[i-1][2]||0);
    if(points[i][2]!=null && points[i-1][2]!=null && d>0) gain += d;
  }
  return { distanceKm: dist/1000, elevGainM: gain };
}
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
function parseGPX(text){
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if(doc.querySelector('parsererror')) throw new Error('Soubor se nepodařilo přečíst jako GPX.');
  let pts = Array.from(doc.getElementsByTagName('trkpt'));
  if(pts.length===0) pts = Array.from(doc.getElementsByTagName('rtept'));
  // v4.6: body (wpt) – např. export míst z Mapy.com; spojí se po cestách v pořadí ze souboru
  const wpt = Array.from(doc.getElementsByTagName('wpt'));
  const wptPoints = wpt.map(p=>[parseFloat(p.getAttribute('lat')), parseFloat(p.getAttribute('lon')), null]).filter(p=>!isNaN(p[0]) && !isNaN(p[1]));
  if(pts.length===0 && wptPoints.length < 2) throw new Error('V souboru nebyly nalezeny žádné body trasy.');
  const points = pts.map(p=>{
    const lat = parseFloat(p.getAttribute('lat'));
    const lon = parseFloat(p.getAttribute('lon'));
    const eleEl = p.getElementsByTagName('ele')[0];
    const ele = eleEl ? parseFloat(eleEl.textContent) : null;
    return [lat, lon, (ele==null || isNaN(ele)) ? null : ele];
  }).filter(p=>!isNaN(p[0]) && !isNaN(p[1]));
  const nameEl = doc.querySelector('metadata > name, trk > name, rte > name');
  // v5.190: jednotlivé trasy v souboru (trk, případně rte) – plánovač nabídne spojit je nebo vybrat jen některé
  const ptsOf = el => Array.from(el.getElementsByTagName(el.localName === 'rte' ? 'rtept' : 'trkpt')).map(p=>{
    const eleEl = p.getElementsByTagName('ele')[0], ele = eleEl ? parseFloat(eleEl.textContent) : null;
    return [parseFloat(p.getAttribute('lat')), parseFloat(p.getAttribute('lon')), (ele==null || isNaN(ele)) ? null : ele];
  }).filter(p=>!isNaN(p[0]) && !isNaN(p[1]));
  let tEls = Array.from(doc.getElementsByTagName('trk'));
  if(!tEls.length) tEls = Array.from(doc.getElementsByTagName('rte'));
  const tracks = tEls.map((el, i)=>{
    const n = Array.from(el.children).find(c=>c.localName === 'name');
    return { name: (n && n.textContent.trim()) || ('Trasa ' + (i + 1)), points: ptsOf(el) };
  }).filter(t=>t.points.length >= 2);
  return { points, suggestedName: nameEl ? nameEl.textContent.trim() : '', wptPoints, tracks };
}
function pointsToGPX(points, name){
  const trkpts = points.map(p=>{
    const eleTag = (p[2]!=null && !isNaN(p[2])) ? `<ele>${Math.round(p[2]*10)/10}</ele>` : '';
    return `<trkpt lat="${p[0]}" lon="${p[1]}">${eleTag}</trkpt>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n`+
    `<gpx version="1.1" creator="CendurOFF planovac" xmlns="http://www.topografix.com/GPX/1/1">\n`+
    `<trk><name>${escapeHtml(name||'trasa')}</name><trkseg>${trkpts}</trkseg></trk>\n</gpx>`;
}
function downloadGPX(points, name){
  const blob = new Blob([pointsToGPX(points, name)], { type:'application/gpx+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = (name || 'trasa').trim().replace(/[^a-z0-9_\-]+/gi,'_') + '.gpx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 2000);
}
function lsGet(key, fallback){ try{ const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }catch(e){ return fallback; } }
function lsSet(key, val){ try{ localStorage.setItem(key, JSON.stringify(val)); return true; }catch(e){ return false; } }

// Douglas–Peucker zjednodušení (vrací indexy bodů, které se zachovají) – v metrech, lokální projekce
function simplifyIndices(points, tolM){
  if(points.length <= 2) return points.map((_,i)=>i);
  const lat0 = points[0][0] * Math.PI/180;
  const kx = 111320 * Math.cos(lat0), ky = 110540;
  const xy = points.map(p=>[p[1]*kx, p[0]*ky]);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length-1] = 1;
  const stack = [[0, points.length-1]];
  while(stack.length){
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const [ax, ay] = xy[a], [bx, by] = xy[b];
    const dx = bx-ax, dy = by-ay, len2 = dx*dx + dy*dy;
    for(let i=a+1;i<b;i++){
      const [px, py] = xy[i];
      let t = len2 ? ((px-ax)*dx + (py-ay)*dy)/len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = ax + t*dx - px, ey = ay + t*dy - py;
      const d = ex*ex + ey*ey;
      if(d > maxD){ maxD = d; idx = i; }
    }
    if(idx >= 0 && maxD > tolM*tolM){
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = [];
  for(let i=0;i<points.length;i++) if(keep[i]) out.push(i);
  return out;
}

// nejbližší místo na lomené čáře k bodu ll -> { k (index úseku), lat, lng, ele }
function nearestOnLine(pts, ll){
  const lat0 = ll.lat * Math.PI/180;
  const kx = 111320 * Math.cos(lat0), ky = 110540;
  const px = ll.lng*kx, py = ll.lat*ky;
  let best = null;
  for(let k=0;k<pts.length-1;k++){
    const ax = pts[k][1]*kx, ay = pts[k][0]*ky, bx = pts[k+1][1]*kx, by = pts[k+1][0]*ky;
    const dx = bx-ax, dy = by-ay, len2 = dx*dx+dy*dy;
    let t = len2 ? ((px-ax)*dx + (py-ay)*dy)/len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const ex = ax+t*dx-px, ey = ay+t*dy-py, d = ex*ex+ey*ey;
    if(!best || d < best.d){
      const ea = pts[k][2], eb = pts[k+1][2];
      best = { d, k, t,
        lat: pts[k][0] + t*(pts[k+1][0]-pts[k][0]),
        lng: pts[k][1] + t*(pts[k+1][1]-pts[k][1]),
        ele: (ea!=null && eb!=null) ? ea + t*(eb-ea) : (ea!=null ? ea : eb) };
    }
  }
  return best;
}

// ---------------------------------------------------------------
// Stav plánovače
// ---------------------------------------------------------------
let wps = [];        // [{ lat, lng, ele, small }]
let segs = [];       // [{ mode, pts:[[lat,lng,ele]] | null, error, loading, req }]
let editing = null;  // upravovaná trasa z CendurOFF: { id, name, description, route_type, owner_id }
let currentUser = null;
const archivedIds = new Set();   // v5.287: trasy, které plánovač po sloučení / rozdělení odstranil (Zpět je nesmí znovu přepisovat ani mazat)
const joinedHidden = new Set();   // v4.87: připojené trasy se v podkladu plánovače už nekreslí
function isAdminUser(){ return !!(currentUser && currentUser.role === 'admin'); }
// upravovat (otevřít v plánovači a přepsat) smí jen vlastník trasy nebo admin
function canEditRoute(ownerId){ return !!currentUser && (Number(ownerId) === Number(currentUser.id) || isAdminUser()); }
// v4.7: engine = podklad pro hledání cesty – 'mapy' (Mapy.com, turistické stezky; výchozí) nebo 'osm' (BRouter / OpenStreetMap);
// mění se v Nastavení účtu → Plánovač
const settings = Object.assign({ drawMode:'route', pref:'teren', allowPaths:false, showRoutes:true, engine:'mapy' }, lsGet(SETTINGS_KEY, {}));
if(!PREFS[settings.pref]) settings.pref = 'teren';   // v5.294: Mix zrušen, uložená volba přejde na Offroad
if(!settings.pathsOffV271){ settings.allowPaths = false; settings.pathsOffV271 = true; try{ localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }catch(e){} }   // v5.271: pěšiny a chodníky ve výchozím stavu vypnuté (jednorázově i pro uložené nastavení)
settings.showRoutes = true;   // v5.270: volba „Ukazovat ostatní trasy“ zrušena – které trasy se ukážou, určuje přepínač Zobrazené trasy (Veřejné / Soukromé / Vše)
function saveSettings(){ lsSet(SETTINGS_KEY, settings); }

// v5.303: místo štítku s názvem trasy je délka drobně na tlačítku „⋯“ (při hledání cesty „hledám“)
let kmLabel = '', isBusy = false;
function showKm(){ const el = document.getElementById('pl-km'); el.textContent = isBusy ? 'hledám' : kmLabel; el.hidden = !el.textContent; }
const undoStack = [], redoStack = [];
function snapshot(){
  return {
    wps: wps.map(w=>Object.assign({}, w)),
    // pts se nikdy nemění "na místě" (vždy nové pole), proto stačí mělká kopie
    segs: segs.map(s=>({ mode:s.mode, pref:s.pref, pts:s.pts, error:!!s.error, needsRoute: s.mode==='route' && (s.loading || !s.pts) })),
    editing: editing ? Object.assign({}, editing) : null,
    hidden: Array.from(joinedHidden)
  };
}
function pushUndo(){
  undoStack.push(snapshot());
  if(undoStack.length > 60) undoStack.shift();
  redoStack.length = 0;
  updateUndoButtons();
}
function restore(snap){
  wps = snap.wps.map(w=>Object.assign({}, w));
  // staré výpočty zahodit a obnovit úseky jako nové objekty (s počítadlem požadavků)
  segs.forEach(s=>{ s.req = (s.req||0) + 1; });
  segs = snap.segs.map(s=>{ const n = newSeg(s.mode, s.needsRoute ? null : s.pts, s.pref); n.error = s.error; return n; });
  if(splitMode) setSplitMode(false);
  editing = snap.editing ? Object.assign({}, snap.editing) : null;
  if(editing && editing.id && archivedIds.has(Number(editing.id))) editing.id = null;   // původní trasa už je v archivu – uloží se jako nová
  if(editing && editing.merged) editing.merged = editing.merged.filter(m=>!archivedIds.has(m.id));
  joinedHidden.clear(); (snap.hidden || []).forEach(x=>joinedHidden.add(x));
  drawOthers();
  segs.forEach(s=>{ if(s.mode==='route' && (!s.pts || s.needsRoute)) requestRoute(s); });
  changed();
}
function undo(){
  if(!undoStack.length) return;
  redoStack.push(snapshot());
  restore(undoStack.pop());
  updateUndoButtons();
}
function redo(){
  if(!redoStack.length) return;
  undoStack.push(snapshot());
  restore(redoStack.pop());
  updateUndoButtons();
}
function updateUndoButtons(){
  ['pl-undo','pl-undo-qb'].forEach(id=>{ const b = document.getElementById(id); if(b) b.disabled = !undoStack.length; });
  const r = document.getElementById('pl-redo'); if(r) r.disabled = !redoStack.length;
}

function newSeg(mode, pts, pref){ return { mode, pref: PREFS[pref] ? pref : pref ? 'teren' : settings.pref, pts: pts || null, error:false, loading:false, req:0 }; }

// geometrie úseku pro vykreslení / export
function segGeometry(i){
  const s = segs[i], a = wps[i], b = wps[i+1];
  if(s.mode==='straight' || !s.pts || !s.pts.length) return [[a.lat,a.lng,a.ele!=null?a.ele:null],[b.lat,b.lng,b.ele!=null?b.ele:null]];
  return s.pts;
}

// celá trasa jako jedno pole bodů [lat, lon, ele]
function assemble(){
  if(wps.length===0) return [];
  if(wps.length===1) return [[wps[0].lat, wps[0].lng, wps[0].ele!=null ? wps[0].ele : null]];
  const out = [];
  for(let i=0;i<segs.length;i++){
    const g = segGeometry(i);
    for(const p of g){
      const q = [Math.round(p[0]*1e6)/1e6, Math.round(p[1]*1e6)/1e6, p[2]!=null && !isNaN(p[2]) ? Math.round(p[2]*10)/10 : null];
      const last = out[out.length-1];
      if(last && haversine(last, q) < 0.5){ if(last[2]==null) last[2] = q[2]; continue; }
      out.push(q);
    }
  }
  // chybějící výšky (rovné úseky) dopočítáme lineárně ze sousedních známých bodů
  const known = [];
  out.forEach((p,i)=>{ if(p[2]!=null) known.push(i); });
  if(known.length){
    for(let i=0;i<out.length;i++){
      if(out[i][2]!=null) continue;
      let lo = -1, hi = -1;
      for(let k=0;k<known.length;k++){ if(known[k] < i) lo = known[k]; else { hi = known[k]; break; } }
      if(lo>=0 && hi>=0){
        const t = (i-lo)/(hi-lo);
        out[i][2] = Math.round((out[lo][2] + t*(out[hi][2]-out[lo][2]))*10)/10;
      } else out[i][2] = out[lo>=0 ? lo : hi][2];
    }
  }
  return out;
}

// ---------------------------------------------------------------
// BRouter – nahrání vlastního profilu a hledání cesty
// ---------------------------------------------------------------
let profileCache = Object.assign({}, (()=>{ try{ return JSON.parse(sessionStorage.getItem(PROFILE_CACHE_KEY) || '{}'); }catch(e){ return {}; } })());
const profilePromises = {};
function profileKey(pref){ return pref + (settings.allowPaths ? '_p' : '_np'); }
async function getProfileId(forceNew, pref){
  const key = profileKey(pref);
  if(!forceNew && profileCache[key]) return profileCache[key];
  if(!forceNew && profilePromises[key]) return profilePromises[key];
  const text = window.CendurBRouterProfile(pref, settings.allowPaths);
  profilePromises[key] = (async ()=>{
    // text/plain = "jednoduchý" požadavek, prohlížeč nemusí posílat CORS preflight
    const res = await fetch(BROUTER_URL + '/profile', { method:'POST', headers:{ 'Content-Type':'text/plain' }, body:text });
    const data = await res.json();
    if(data.error) throw new Error('Profil plánovače: ' + data.error);
    if(!data.profileid) throw new Error('Plánovač nevrátil profil.');
    profileCache[key] = data.profileid;
    try{ sessionStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(profileCache)); }catch(e){}
    return data.profileid;
  })();
  try{ return await profilePromises[key]; }
  finally{ delete profilePromises[key]; }
}

// fronta požadavků - nejvýš 3 současně, ať brouter.de nezahltíme
let running = 0;
const queue = [];
function pump(){
  while(running < 3 && queue.length){
    const job = queue.shift();
    running++;
    job().finally(()=>{ running--; updateBusy(); pump(); });
  }
  updateBusy();
}
function updateBusy(){
  const busy = running + queue.length > 0;
  isBusy = busy; showKm();
}

// ---------------------------------------------------------------
// v4.7: hledání cesty přes Mapy.com (REST API routing + výšky z elevation API)
//   Offroad → foot_hiking (preferuje značené turistické stezky), Silnice → car_short
// ---------------------------------------------------------------
const MAPY_API = 'https://api.mapy.com/v1';
const MAPY_TYPES = { teren:'foot_hiking', silnice:'car_short' };
let mapyDown = 0;   // čas, do kdy Mapy.com nepoužívat (výpadek / limit) – mezitím se hledá přes OSM
function mapyKey(){ return (window.CendurMaps && window.CendurMaps.MAPY_KEY) || ''; }
async function mapyElevation(coords){
  // nejvýš 256 bodů na dotaz – vezmeme rovnoměrný výběr a mezi nimi výšku dopočítáme
  const n = coords.length, step = Math.max(1, Math.ceil(n / 250));
  const idx = []; for(let i=0;i<n;i+=step) idx.push(i); if(idx[idx.length-1] !== n-1) idx.push(n-1);
  const pos = idx.map(i => coords[i][0].toFixed(6) + ',' + coords[i][1].toFixed(6)).join(';');
  const res = await fetch(`${MAPY_API}/elevation?positions=${pos}&apikey=${encodeURIComponent(mapyKey())}`);
  if(!res.ok) throw new Error('elevation ' + res.status);
  const items = (await res.json()).items || [];
  if(items.length !== idx.length) throw new Error('elevation count');
  const ele = new Array(n).fill(null);
  idx.forEach((k, j) => { const e = items[j].elevation; ele[k] = (e == null || e < -1000) ? null : e; });
  for(let j=0;j<idx.length-1;j++){
    const a = idx[j], b = idx[j+1], ea = ele[a], eb = ele[b];
    if(ea == null || eb == null) continue;
    for(let k=a+1;k<b;k++) ele[k] = ea + (eb - ea) * (k - a) / (b - a);
  }
  return ele;
}
async function fetchRouteMapy(a, b, pref){
  const type = MAPY_TYPES[pref] || 'foot_hiking';
  const url = `${MAPY_API}/routing/route?start=${a.lng.toFixed(6)},${a.lat.toFixed(6)}&end=${b.lng.toFixed(6)},${b.lat.toFixed(6)}` +
              `&routeType=${type}&format=geojson&lang=cs&apikey=${encodeURIComponent(mapyKey())}`;
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), 25000);
  let res, data = null;
  try{
    res = await fetch(url, { signal:ctrl.signal });
    try{ data = await res.json(); }catch(e){}
  }catch(e){
    throw new Error(e && e.name === 'AbortError' ? 'timeout' : (e.message || String(e)));
  }finally{ clearTimeout(timer); }
  if(!res.ok){
    const code = data && Array.isArray(data.detail) && data.detail[0] && data.detail[0].errorCode;
    if(res.status === 404 && code === 7) throw new Error('position not mapped');
    if(res.status === 404 && code === 9) throw new Error('island');
    const err = new Error('Mapy.com ' + res.status); err.mapyDown = res.status !== 404 && res.status !== 422; throw err;
  }
  const coords = data && data.geometry && data.geometry.geometry && data.geometry.geometry.coordinates;
  if(!coords || coords.length < 2) throw new Error('prázdná trasa');
  let ele = null;
  try{ ele = await mapyElevation(coords); }catch(e){ /* bez výšek – trasa se i tak nakreslí */ }
  return coords.map((c, i) => [c[1], c[0], ele && ele[i] != null ? Math.round(ele[i] * 10) / 10 : null]);
}

async function fetchRoute(a, b, pref){
  if(settings.engine !== 'osm' && Date.now() > mapyDown && mapyKey()){
    try{ return await fetchRouteMapy(a, b, pref); }
    catch(e){
      if(!e.mapyDown && !/Failed to fetch|NetworkError|Load failed|timeout/i.test(e.message)) throw e;
      // Mapy.com nedostupné / došel limit → 10 minut hledat přes OpenStreetMap
      mapyDown = Date.now() + 10 * 60000;
      toast('Mapy.com teď cestu nenašly (' + e.message + ') – plánuju podle OpenStreetMap.', 5000);
    }
  }
  return fetchRouteOsm(a, b, pref);
}
async function fetchRouteOsm(a, b, pref, retried){
  const profile = await getProfileId(!!retried, pref);
  const url = `${BROUTER_URL}?lonlats=${a.lng.toFixed(6)},${a.lat.toFixed(6)}|${b.lng.toFixed(6)},${b.lat.toFixed(6)}` +
              `&profile=${encodeURIComponent(profile)}&alternativeidx=0&format=geojson`;
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), 25000);
  let res, text;
  try{
    res = await fetch(url, { signal:ctrl.signal });
    text = await res.text();
  }catch(e){
    throw new Error(e && e.name === 'AbortError' ? 'timeout' : (e.message || String(e)));
  }finally{ clearTimeout(timer); }
  if(!res.ok){
    // vlastní profily server po čase maže - zkusíme ho jednou nahrát znovu
    if(!retried && /profile/i.test(text)) return fetchRouteOsm(a, b, pref, true);
    throw new Error(text.trim() || ('HTTP ' + res.status));
  }
  const data = JSON.parse(text);
  const coords = data && data.features && data.features[0] && data.features[0].geometry && data.features[0].geometry.coordinates;
  if(!coords || coords.length < 2) throw new Error('prázdná trasa');
  return coords.map(c=>[c[1], c[0], c.length > 2 && c[2]!=null ? Number(c[2]) : null]);
}

function brouterErrorText(msg){
  if(/not mapped|position not/i.test(msg)) return 'bod je moc daleko od cest v mapě';
  if(/island/i.test(msg)) return 'místo není propojené se zbytkem cest';
  if(/watchdog|timeout|killed/i.test(msg)) return 'hledání trvalo moc dlouho';
  if(/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'plánovač není dostupný (signál?)';
  return msg.length > 80 ? msg.slice(0,80) + '…' : msg;
}

let errorToastShown = 0;
function requestRoute(seg){
  if(!Number.isFinite(seg.req)) seg.req = 0;
  seg.loading = true;
  seg.error = false;
  const myReq = ++seg.req;
  queue.push(async ()=>{
    const i = segs.indexOf(seg);
    if(i < 0 || seg.req !== myReq || seg.mode !== 'route'){
      // výpočet je zastaralý; pokud na úsek nečeká jiný požadavek, nesmí zůstat "rozpočítaný"
      if(seg.req === myReq){ seg.loading = false; changed(true); }
      return;
    }
    const a = { lat:wps[i].lat, lng:wps[i].lng }, b = { lat:wps[i+1].lat, lng:wps[i+1].lng };
    try{
      const pts = await fetchRoute(a, b, seg.pref);
      if(seg.req !== myReq || segs.indexOf(seg) < 0) return;
      seg.pts = pts;
      seg.error = false;
    }catch(e){
      if(seg.req !== myReq || segs.indexOf(seg) < 0) return;
      seg.pts = null;
      seg.error = true;
      if(Date.now() - errorToastShown > 4000){
        errorToastShown = Date.now();
        toast('Úsek se nepodařilo najít po cestách (' + brouterErrorText(String(e.message||e)) + '). Je nakreslený rovně červeně – zkus jiný režim, přepni ho na „Rovně“, nebo posuň bod.', 6000);
      }
    }
    seg.loading = false;
    changed(true);
  });
  pump();
}

// ---------------------------------------------------------------
// Mapa
// ---------------------------------------------------------------
const HOME_VIEW = { center:[49.8711, 17.8756], zoom:12 };   // úvodní mapa plánovače
const map = L.map('map', { zoomControl:false }).setView(HOME_VIEW.center, HOME_VIEW.zoom);
// v5.300: z Atlasu se přechází na stejné místo mapy a po uložení / zrušení se jde zpátky (public/prechod.js)
const fromAtlas = CendurPrechod.enter();
let enterView = fromAtlas && fromAtlas.id ? fromAtlas.v : null;   // první otevření trasy z Atlasu mapou nehýbe
if(fromAtlas){ CendurPrechod.apply(map, fromAtlas.v); document.body.classList.remove('auth-pending'); }
function leaveToAtlas(o){ CendurPrechod.back(map, o); }
window.CendurPlannerMap = map;   // pro testy / ladění
// v3.8: podkladové mapy – turistická Mapy.com a satelit (public/basemaps.js), společné s Atlasem
const baseCtl = window.CendurMaps.attach(map, { toast: t => toast(t, 1800) });

// tlačítka mapy jako v Atlasu: 🗺 (nabídka podkladů), +, −
// v3.6: společná funkce přibližování (public/zoom.js)
window.CendurZoom.bind(map, { in1:'pl-zoom-in', out1:'pl-zoom-out' }, { min:3, max:19 });
window.CendurZoom.indicator(map, 'pl-zoom-in');
// v5.296: nabídka map a vrstev je společná s Atlasem (public/map-menu.js)
const mapMenu = CendurMapMenu.create({ button: document.getElementById('pl-maps-btn') });
CendurMapMenu.base(mapMenu, baseCtl);
const shownRoutes = () => allRoutes.filter(r => !(editing && Number(editing.id) === Number(r.id)) && !joinedHidden.has(Number(r.id)) && (joinMode || listShows(r)));
CendurMapMenu.layers(mapMenu, { map, visible: shownRoutes, user: () => currentUser, routes: () => Object.fromEntries(allRoutes.map(r => [r.id, r])),
  pos: () => meArrow && meArrow.latlng ? [meArrow.latlng.lat, meArrow.latlng.lng] : null, nav: () => false, toast });

map.createPane('pl-others').style.zIndex = 405;
map.createPane('pl-route').style.zIndex = 450;
map.createPane('pl-arrows').style.zIndex = 455;   // v5.202: šipky směru nad trasou
map.getPane('pl-arrows').style.pointerEvents = 'none';
const othersLayer = L.layerGroup().addTo(map);
const segLayer = L.layerGroup().addTo(map);
const wpLayer = L.layerGroup().addTo(map);

let gpxPickMode = false;   // v5.192: výběr tras z GPX v mapě – běžné klepání do mapy je vypnuté
let popupOpen = false, lastPopupClose = 0;
map.on('popupopen', ()=>{ popupOpen = true; document.body.classList.add('pl-popup-open'); });
map.on('popupclose', ()=>{ popupOpen = false; document.body.classList.remove('pl-popup-open'); lastPopupClose = Date.now(); });

map.on('click', e=>{
  if(gpxPickMode) return;
  if(joinMode) return;
  if(splitMode){ splitAt(e.latlng); return; }
  if(cutoutMode){ cutoutAt(e.latlng); return; }
  if(crossMode){ crossAt(e.latlng); return; }
  if(popupOpen || Date.now() - lastPopupClose < 350) return;
  addPoint(e.latlng);
});

// ---------------------------------------------------------------
// Úpravy trasy
// ---------------------------------------------------------------
function addPoint(ll){
  pushUndo();
  wps.push({ lat:ll.lat, lng:ll.lng, ele:null, small:false });
  if(wps.length > 1){
    const s = newSeg(settings.drawMode);
    segs.push(s);
    if(s.mode==='route') requestRoute(s);
  }
  changed();
}

// po posunutí/smazání bodu: sousední úseky se přepočítají (původní GPX úsek se převede
// na aktuální režim kreslení, protože jeho geometrie už k bodům nesedí)
function touchSeg(s){
  if(s.mode==='raw'){ s.mode = settings.drawMode; s.pref = settings.pref; }
  if(s.mode==='route'){ s.pts = null; requestRoute(s); }
  else { s.pts = null; s.error = false; s.loading = false; s.req++; }
}

function moveWaypoint(i, ll){
  pushUndo();
  wps[i] = Object.assign({}, wps[i], { lat:ll.lat, lng:ll.lng, ele:null, small:false });
  if(i > 0) touchSeg(segs[i-1]);
  if(i < segs.length) touchSeg(segs[i]);
  changed();
}

function deleteWaypoint(i){
  pushUndo();
  if(wps.length <= 1){ wps = []; segs = []; changed(); return; }
  if(i === 0){ wps.shift(); segs.shift(); }
  else if(i === wps.length-1){ wps.pop(); segs.pop(); }
  else {
    const s1 = segs[i-1], s2 = segs[i];
    let merged;
    if(s1.mode==='raw' && s2.mode==='raw' && s1.pts && s2.pts){
      merged = newSeg('raw', s1.pts.concat(s2.pts.slice(1)));
    } else if(s1.mode==='straight' && s2.mode==='straight'){
      merged = newSeg('straight');
    } else {
      const mode = (s1.mode==='route' || s2.mode==='route' || settings.drawMode==='route') ? 'route' : 'straight';
      merged = newSeg(mode, null, s1.mode==='route' ? s1.pref : s2.mode==='route' ? s2.pref : null);
    }
    wps.splice(i, 1);
    segs.splice(i-1, 2, merged);
    if(merged.mode==='route') requestRoute(merged);
  }
  changed();
}

function insertOnSeg(i, ll){
  const g = segGeometry(i);
  const n = nearestOnLine(g, ll);
  if(!n) return;
  pushUndo();
  const s = segs[i];
  const p = [n.lat, n.lng, n.ele];
  const pts1 = g.slice(0, n.k+1).concat([p]);
  const pts2 = [p].concat(g.slice(n.k+1));
  const s1 = newSeg(s.mode, s.mode==='straight' ? null : pts1, s.pref);
  const s2 = newSeg(s.mode, s.mode==='straight' ? null : pts2, s.pref);
  s1.error = s2.error = s.error;
  s.req++; // případný běžící výpočet starého úseku zahodit
  wps.splice(i+1, 0, { lat:n.lat, lng:n.lng, ele:n.ele, small:false });
  segs.splice(i, 1, s1, s2);
  // úsek, který se ještě počítal (nebo selhal), přepočítáme po částech
  if(s.mode==='route' && (s.loading || s.error || !s.pts)){ s1.pts = s2.pts = null; requestRoute(s1); requestRoute(s2); }
  changed();
}

// v3.3: rozdělení trasy v bodě – smaže všechno před bodem (nový start) nebo za bodem (nový cíl)
function trimRoute(i, part){
  if(i <= 0 || i >= wps.length-1) return;
  pushUndo();
  if(part === 'start'){
    segs.slice(0, i).forEach(s=>s.req++);
    wps = wps.slice(i); segs = segs.slice(i);
    toast('Začátek trasy smazán – tady je teď start. (Vrátíš tlačítkem Zpět.)');
  } else {
    segs.slice(i).forEach(s=>s.req++);
    wps = wps.slice(0, i+1); segs = segs.slice(0, i);
    toast('Konec trasy smazán – tady je teď cíl. (Vrátíš tlačítkem Zpět.)');
  }
  changed();
}

function setSegMode(i, mode, pref){
  if(!segs[i] || (segs[i].mode === mode && (mode !== 'route' || segs[i].pref === pref))) return;
  pushUndo();
  const s = segs[i];
  s.mode = mode;
  if(pref) s.pref = pref;
  s.req++;
  s.loading = false;
  s.error = false;
  s.pts = null;
  if(mode==='route') requestRoute(s);
  changed();
}

// ---------------------------------------------------------------
// v4.11: přepojení křížení – klepnutím na místo, kde se trasa kříží, se obě linie v tom místě
// rozpojí a spojí obráceně (2-opt): smyčka mezi nimi se projede opačným směrem.
// Geometrie zůstane stejná – úseky se jen otočí, nic se nepřepočítává.
// ---------------------------------------------------------------
let crossMode = false;
const crossBar = document.createElement('div');
crossBar.className = 'pl-crossbar'; crossBar.hidden = true;
crossBar.innerHTML = '<span>✂ Klepni na místo, kde se trasa kříží</span><button type="button">Zrušit</button>';
map.getContainer().appendChild(crossBar);
L.DomEvent.disableClickPropagation(crossBar);
crossBar.querySelector('button').addEventListener('click', ()=> setCrossMode(false));
document.addEventListener('keydown', e=>{ if(e.key === 'Escape' && crossMode) setCrossMode(false); });
function setCrossMode(on){
  if(on && splitMode) setSplitMode(false);
  if(on && cutoutMode) setCutoutMode(false);
  if(on && joinMode) setJoinMode(false);
  crossMode = !!on;
  crossBar.hidden = !crossMode;
  document.body.classList.toggle('pl-cross-mode', crossMode);
}
function splitSegAt(k, n){
  const g = segGeometry(k), s = segs[k];
  const p = [n.lat, n.lng, n.ele];
  const s1 = newSeg(s.mode, s.mode==='straight' ? null : g.slice(0, n.k+1).concat([p]), s.pref);
  const s2 = newSeg(s.mode, s.mode==='straight' ? null : [p].concat(g.slice(n.k+1)), s.pref);
  s1.error = s2.error = s.error;
  s.req++;
  wps.splice(k+1, 0, { lat:n.lat, lng:n.lng, ele:n.ele, small:true });
  segs.splice(k, 1, s1, s2);
  if(s.mode==='route' && (s.loading || s.error || !s.pts)){ s1.pts = s2.pts = null; requestRoute(s1); requestRoute(s2); }
  return k+1;
}
function crossAt(ll){
  if(segs.length < 1){ toast('Nejdřív potřebuješ trasu.'); return; }
  // tolerance ~22 px na obrazovce
  const p0 = map.latLngToContainerPoint(ll);
  const tol = Math.max(8, map.distance(ll, map.containerPointToLatLng(p0.add([22, 0]))));
  // všechny průchody trasy kolem místa klepnutí (s polohou podél trasy)
  const hits = [];
  let along = 0;
  segs.forEach((s, k)=>{
    const g = segGeometry(k);
    const lens = []; let L0 = 0;
    for(let q=0;q<g.length-1;q++){ lens.push(L0); L0 += map.distance([g[q][0],g[q][1]], [g[q+1][0],g[q+1][1]]); }
    for(let q=0;q<g.length-1;q++){
      const n = nearestOnLine([g[q], g[q+1]], ll);
      if(!n) continue;
      const d = map.distance(ll, [n.lat, n.lng]);
      if(d <= tol){
        const segLen = map.distance([g[q][0],g[q][1]], [g[q+1][0],g[q+1][1]]);
        hits.push({ k, q, d, along: along + lens[q] + n.t * segLen, n: Object.assign({}, n, { k:q }) });
      }
    }
    along += L0;
  });
  hits.sort((a, b)=> a.d - b.d);
  const h1 = hits[0];
  const minGap = Math.max(60, tol * 4);
  const h2 = h1 && hits.find(h => Math.abs(h.along - h1.along) > minGap);
  if(!h1 || !h2){ toast('Tady se trasa nekříží – klepni přesně na místo, kde se čáry protínají.', 3500); return; }
  pushUndo();
  // nejdřív rozdělit ten průchod, který je dál podél trasy (indexy dřívějšího se nezmění)
  const [early, late] = h1.along < h2.along ? [h1, h2] : [h2, h1];
  let b = splitSegAt(late.k, late.n);
  let a = splitSegAt(early.k, early.n);
  if(late.k > early.k || (late.k === early.k)) b += 1;   // vložení dřívějšího bodu posunulo pozdější o 1
  // a = T1 (dřívější), b = T2 (pozdější); obrátit vše mezi nimi
  const T1 = wps[a], T2 = wps[b];
  const mid = segs.slice(a, b).reverse().map(s=>{
    const r = newSeg(s.mode, s.pts ? s.pts.slice().reverse() : null, s.pref);
    r.error = s.error; if(s.loading) s.req++;
    return r;
  });
  const fix = (seg, first, last)=>{
    if(!seg.pts || seg.mode === 'straight') return;
    const pts = seg.pts.slice();
    if(first) pts[0] = [first.lat, first.lng, first.ele];
    if(last) pts[pts.length-1] = [last.lat, last.lng, last.ele];
    seg.pts = pts;
  };
  if(mid.length === 1) fix(mid[0], T1, T2);
  else { fix(mid[0], T1, null); fix(mid[mid.length-1], null, T2); }
  const midW = wps.slice(a+1, b).reverse();
  wps = wps.slice(0, a+1).concat(midW, wps.slice(b));
  segs = segs.slice(0, a).concat(mid, segs.slice(b));
  segs.forEach(s=>{ if(s.mode==='route' && !s.pts && !s.loading) requestRoute(s); });
  setCrossMode(false);
  changed();
  toast('Křížení přepojeno – smyčka se teď projede obráceně. (Vrátíš tlačítkem Zpět.)', 4500);
}

// ---------------------------------------------------------------
// v4.82: Vyříznout úsek – klepneš na začátek a na konec úseku, všechno mezi tím se smaže
// a místo se dopočítá podle aktuálního režimu (po cestách / rovně). Nemusíš mazat body po jednom.
// ---------------------------------------------------------------
var cutoutMode = false, cutoutFirst = null, cutoutMark = null;
const cutoutBar = document.createElement('div');
cutoutBar.className = 'pl-crossbar'; cutoutBar.hidden = true;
cutoutBar.innerHTML = '<span id="pl-cutout-msg"></span><button type="button">Zrušit</button>';
map.getContainer().appendChild(cutoutBar);
L.DomEvent.disableClickPropagation(cutoutBar);
cutoutBar.querySelector('button').addEventListener('click', ()=> setCutoutMode(false));
document.addEventListener('keydown', e=>{ if(e.key === 'Escape' && cutoutMode) setCutoutMode(false); });
function cutoutMsg(){ document.getElementById('pl-cutout-msg').textContent = cutoutFirst ? '✂ Klepni na konec úseku, který se vyřízne' : '✂ Klepni na začátek úseku, který chceš vyříznout'; }
function setCutoutMode(on){
  if(on && splitMode) setSplitMode(false);
  if(on && crossMode) setCrossMode(false);
  if(on && joinMode) setJoinMode(false);
  cutoutMode = !!on; cutoutFirst = null;
  if(cutoutMark){ map.removeLayer(cutoutMark); cutoutMark = null; }
  cutoutBar.hidden = !cutoutMode;
  document.body.classList.toggle('pl-cross-mode', cutoutMode || crossMode || joinMode);
  if(cutoutMode) cutoutMsg();
}
function cutoutFind(ll){
  const p0 = map.latLngToContainerPoint(ll);
  const tol = Math.max(8, map.distance(ll, map.containerPointToLatLng(p0.add([24, 0]))));
  let best = null;
  segs.forEach((s, k)=>{
    const n = nearestOnLine(segGeometry(k), ll); if(!n) return;
    const d = map.distance(ll, [n.lat, n.lng]);
    if(d <= tol && (!best || d < best.d)) best = { k, n, d, tol };
  });
  return best;
}
function cutoutAt(ll){
  if(segs.length < 1){ toast('Nejdřív potřebuješ trasu.'); return; }
  const f = cutoutFind(ll);
  if(!f){ toast('Klepni přímo na trasu.', 2500); return; }
  if(!cutoutFirst){
    cutoutFirst = f;
    cutoutMark = L.circleMarker([f.n.lat, f.n.lng], { radius:10, color:'#F5B700', weight:4, fillColor:'#fff', fillOpacity:.9, interactive:false }).addTo(map);
    cutoutMsg();
    return;
  }
  const f1 = cutoutFirst;
  if(map.distance([f1.n.lat, f1.n.lng], [f.n.lat, f.n.lng]) < f.tol){ toast('Vyber dvě různá místa.', 2500); return; }
  const key = x => x.k * 1e9 + x.n.k * 1e4 + x.n.t;
  const [early, late] = key(f1) <= key(f) ? [f1, f] : [f, f1];
  pushUndo();
  let b = splitSegAt(late.k, late.n);
  let a = splitSegAt(early.k, early.n);
  b += 1;   // vložení dřívějšího bodu posunulo pozdější o 1
  const removed = b - a - 1;
  wps.splice(a + 1, removed);
  const link = newSeg(settings.drawMode);
  segs.splice(a, b - a, link);
  if(link.mode === 'route') requestRoute(link);
  setCutoutMode(false);
  changed();
  toast('Úsek vyříznut' + (removed ? ' (' + removed + ' bodů smazáno)' : '') + '. (Vrátíš tlačítkem Zpět.)', 4000);
}

// ---------------------------------------------------------------
// v4.87: Připojit další trasu – klepneš na trasu v mapě, plánovač ji napojí na nejbližší konce
// (podle potřeby ji otočí) a nabídne potvrzení. Po uložení spojené trasy se původní odstraní (v5.287; zůstanou v archivu administrace).
// ---------------------------------------------------------------
var joinMode = false, joinCand = null, joinOpts = [], joinIdx = 0, joinPrev = null;
const joinBar = document.createElement('div');
joinBar.className = 'pl-crossbar pl-joinbar'; joinBar.hidden = true;
joinBar.innerHTML = '<span id="pl-join-msg"></span><span class="pl-join-btns"><button type="button" id="pl-join-ok" hidden>Připojit</button><button type="button" id="pl-join-alt" hidden>Jiné napojení</button><button type="button" id="pl-join-cancel">Zrušit</button></span>';
map.getContainer().appendChild(joinBar);
L.DomEvent.disableClickPropagation(joinBar);
joinBar.querySelector('#pl-join-cancel').addEventListener('click', ()=> setJoinMode(false));
joinBar.querySelector('#pl-join-ok').addEventListener('click', joinApply);
joinBar.querySelector('#pl-join-alt').addEventListener('click', ()=>{ joinIdx = (joinIdx + 1) % joinOpts.length; joinPreview(); });
document.addEventListener('keydown', e=>{ if(e.key === 'Escape' && joinMode) setJoinMode(false); });
function setJoinMode(on){
  if(on){ if(splitMode) setSplitMode(false); if(crossMode) setCrossMode(false); if(cutoutMode) setCutoutMode(false); }
  joinMode = !!on; joinCand = null; joinOpts = [];
  if(joinPrev){ map.removeLayer(joinPrev); joinPrev = null; }
  joinBar.hidden = !joinMode;
  joinBar.classList.remove('pl-joinask');
  document.body.classList.toggle('pl-join-mode', joinMode);
  joinBar.querySelector('#pl-join-ok').hidden = true;
  joinBar.querySelector('#pl-join-alt').hidden = true;
  document.body.classList.toggle('pl-cross-mode', cutoutMode || crossMode || joinMode);
  if(joinMode) joinBar.querySelector('#pl-join-msg').textContent = '＋ Klepni na trasu, kterou připojíš';
  drawOthers();
}
const joinKm = m => m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km';
function joinPick(r){
  if(editing && Number(editing.id) === Number(r.id)){ toast('To je trasa, kterou právě upravuješ.', 3000); return; }
  if(!canEditRoute(r.owner_id)){ toast(currentUser ? 'Připojit můžeš jen své trasy.' : 'Pro připojení trasy se přihlas v Atlasu.', 4000); return; }
  const pts = (r.points || []).filter(p=>Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if(pts.length < 2){ toast('Trasa nemá dost bodů.'); return; }
  const A0 = wps[0], A1 = wps[wps.length - 1], B0 = pts[0], B1 = pts[pts.length - 1];
  const d = (a, b) => map.distance([a.lat, a.lng], [b[0], b[1]]);
  // end: konec plánu / začátek plánu ; rev: připojená trasa otočená
  joinOpts = [
    { end:true,  rev:false, d:d(A1, B0), txt:'konec plánu → začátek trasy' },
    { end:true,  rev:true,  d:d(A1, B1), txt:'konec plánu → konec trasy (otočená)' },
    { end:false, rev:false, d:d(A0, B1), txt:'konec trasy → začátek plánu' },
    { end:false, rev:true,  d:d(A0, B0), txt:'začátek trasy (otočená) → začátek plánu' }
  ].sort((x, y)=> x.d - y.d);
  joinCand = { r, pts }; joinIdx = 0;
  joinPreview();
}
function joinPreview(){
  if(joinPrev){ map.removeLayer(joinPrev); joinPrev = null; }
  const o = joinOpts[joinIdx], pts = joinCand.pts;
  const g = L.layerGroup().addTo(map);
  const ll = pts.map(p=>[p[0], p[1]]);
  { const jl = L.polyline(ll, { pane:'pl-route', color:'#F5B700', weight:7, opacity:.95, interactive:false }).addTo(g); window.CendurMaps && CendurMaps.casing(map, jl, 449); }
  // spojnice mezi napojenými konci
  const a = o.end ? wps[wps.length - 1] : wps[0];
  const b = o.end ? (o.rev ? ll[ll.length - 1] : ll[0]) : (o.rev ? ll[0] : ll[ll.length - 1]);
  L.polyline([[a.lat, a.lng], b], { pane:'pl-route', color:'#F5B700', weight:4, dashArray:'6 8', interactive:false }).addTo(g);
  joinPrev = g;
  // v5.291: panel s potvrzením je uprostřed, trasa se proto srovná do horní půlky mapy
  map.fitBounds(L.latLngBounds(ll.concat([[a.lat, a.lng]])), { paddingTopLeft:[40,60], paddingBottomRight:[40, Math.round(map.getSize().y / 2) + 20], maxZoom:16 });
  joinBar.querySelector('#pl-join-msg').textContent = (o.end ? 'Na konec' : 'Na začátek') + (o.rev ? ', otočená' : '') + ' · mezera ' + joinKm(o.d);
  joinBar.classList.add('pl-joinask');
  joinBar.querySelector('#pl-join-ok').hidden = false;
  joinBar.querySelector('#pl-join-alt').hidden = false;
}
function joinApply(){
  if(!joinCand) return;
  const o = joinOpts[joinIdx], r = joinCand.r;
  let pts = joinCand.pts.map(p=>[p[0], p[1], p[2]==null || isNaN(p[2]) ? null : Number(p[2])]);
  if(o.rev) pts.reverse();
  let tol = 12, idx = simplifyIndices(pts, tol);
  while(idx.length > MAX_EDIT_NODES && tol < 2000){ tol *= 1.6; idx = simplifyIndices(pts, tol); }
  const nw = idx.map((k,j)=>({ lat:pts[k][0], lng:pts[k][1], ele:pts[k][2], small: j>0 && j<idx.length-1 }));
  const nsegs = [];
  for(let j=0;j<idx.length-1;j++) nsegs.push(newSeg('raw', pts.slice(idx[j], idx[j+1]+1)));
  pushUndo();
  const link = newSeg(o.d < 15 ? 'straight' : settings.drawMode);
  // v5.311: do prázdného plánu se připojuje bez spojnice (jinak by segmentů bylo o jeden víc než úseků a plánovač spadl na wps[i+1].lat)
  const emptyPlan = wps.length === 0;
  if(emptyPlan){ wps = nw; segs = nsegs; }
  else if(o.end){ wps = wps.concat(nw); segs = segs.concat([link], nsegs); }
  else { wps = nw.concat(wps); segs = nsegs.concat([link], segs); }
  if(!emptyPlan && link.mode === 'route') requestRoute(link);
  // spojená trasa se uloží jako nová a teprve po uložení se původní přesunou do archivu (doSave → archiveOriginals)
  const merged = originalsOf(editing).concat([{ id:Number(r.id), name:r.name || 'trasa', owner:r.owner_display || '', own:Number(r.owner_id) === Number(currentUser && currentUser.id) }]).filter((m, i, a)=> a.findIndex(x=>x.id === m.id) === i);
  if(editing && editing.id) joinedHidden.add(Number(editing.id));
  joinedHidden.add(Number(r.id));
  const base = (editing && editing.name) || '';
  editing = { id:null, name:(base ? base + ' + ' : '') + (base ? String(r.name || '').replace(/^O\s*\d+\/\d+\s*/i, '') : (r.name || '')), description:'', route_type:(editing && editing.route_type) || r.route_type || '', merged };
  setJoinMode(false);
  dirty = true;
  changed();
  fitToRoute();
  toast('Trasa připojena. Až ji uložíš, původní trasy se odstraní. (Vrátíš tlačítkem Zpět.)', 5000);
}

// v5.287: uložené trasy, ze kterých plán vznikl (upravovaná + připojené)
function originalsOf(ed){
  const l = ed && Array.isArray(ed.merged) ? ed.merged.slice() : [];
  if(ed && ed.id && canEditRoute(ed.owner_id)) l.unshift({ id:Number(ed.id), name:ed.name || 'trasa', owner:ed.owner_display || '', own:Number(ed.owner_id) === Number(currentUser && currentUser.id) });
  return l.filter(m=>!archivedIds.has(m.id));
}
function originalsNote(list){
  if(!list.length) return '';
  const foreign = [...new Set(list.filter(m=>!m.own).map(m=>m.owner || 'jiný uživatel'))];
  return 'Po uložení se odstraní ' + (list.length === 1 ? 'původní trasa ' : 'původní trasy ') + list.map(m=>'„' + m.name + '“').join(', ') + '.' +
    (foreign.length ? ' Pozor: patří i jinému uživateli (' + foreign.join(', ') + '), nová trasa bude tvoje.' : '');
}
// přesune původní trasy do archivu (admin je umí obnovit); vrátí názvy těch, které se odstranit nepodařilo
async function archiveOriginals(list){
  const failed = [];
  for(const m of list){
    try{ await api('/api/routes/' + m.id, { method:'DELETE' }); archivedIds.add(m.id); }
    catch(e){
      let gone = false;
      try{ await api('/api/routes/' + m.id); }catch(e2){ gone = /nenalezena/i.test(e2.message || ''); }   // už je smazaná odjinud
      if(gone) archivedIds.add(m.id); else failed.push(m.name);
    }
  }
  return failed;
}

// ---------------------------------------------------------------
// v5.287: Rozdělit trasu na dvě – klepnutím na trasu se vybere místo, obě části se barevně odliší
// (1 modrá, 2 růžová) a dole se pojmenují. Dalším klepnutím na trasu se místo posune.
// Uloží se dvě nové trasy a původní se přesune do archivu.
// ---------------------------------------------------------------
var splitMode = false, splitParts = null, splitLayer = null, splitBusy = false;
const SPLIT_COLORS = ['#1565C0', '#D81B9A'];
const splitBar = document.createElement('div');
splitBar.className = 'pl-crossbar'; splitBar.hidden = true;
splitBar.innerHTML = '<span>✂ Klepni na místo, kde se má trasa rozdělit</span><button type="button">Zrušit</button>';
const splitBox = document.createElement('div');
splitBox.className = 'pl-splitbox'; splitBox.hidden = true;
splitBox.setAttribute('role', 'dialog'); splitBox.setAttribute('aria-label', 'Rozdělit trasu na dvě');
splitBox.innerHTML = '<div class="pl-split-head"><b>Rozdělit na dvě trasy</b><span>Klepnutím na trasu místo posuneš</span></div>' +
  [0, 1].map(i=>'<div class="pl-split-row" data-p="' + i + '" style="--pc:' + SPLIT_COLORS[i] + '"><span class="pl-split-no">' + (i + 1) + '</span>' +
    '<input type="text" class="pl-split-name" aria-label="Název ' + (i + 1) + '. trasy" placeholder="Název ' + (i + 1) + '. trasy">' +
    '<select class="pl-split-type" aria-label="Typ ' + (i + 1) + '. trasy"><option value="">— typ —</option>' + Object.keys(ROUTE_TYPES).map(t=>'<option value="' + t + '">' + ROUTE_TYPES[t].label + '</option>').join('') + '</select>' +
    '<span class="pl-split-km"></span></div>').join('') +
  '<div class="pl-split-foot"><select id="pl-split-scope" aria-label="Kam trasy uložit"><option value="" disabled>— kam uložit —</option><option value="online">Veřejné trasy</option><option value="personal">Soukromé trasy</option></select>' +
  '<button type="button" id="pl-split-cancel">Zrušit</button><button type="button" id="pl-split-save">Uložit obě</button></div>' +
  '<div class="pl-split-msg" id="pl-split-msg" role="status"></div>';
[splitBar, splitBox].forEach(el=>{ map.getContainer().appendChild(el); L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); });
splitBar.querySelector('button').addEventListener('click', ()=> setSplitMode(false));
splitBox.querySelector('#pl-split-cancel').addEventListener('click', ()=> setSplitMode(false));
splitBox.querySelector('#pl-split-save').addEventListener('click', splitSave);
document.addEventListener('keydown', e=>{ if(e.key === 'Escape' && splitMode && !splitBusy) setSplitMode(false); });
splitBox.querySelectorAll('.pl-split-row').forEach(row=>{
  const i = Number(row.dataset.p);
  row.addEventListener('focusin', ()=> splitFocus(i));
  row.addEventListener('focusout', ()=> splitFocus(-1));
  row.querySelector('.pl-split-name').addEventListener('keydown', e=>{ if(e.key === 'Enter'){ e.preventDefault(); if(i === 0) splitBox.querySelectorAll('.pl-split-name')[1].focus(); else splitSave(); } });
});
function splitFocus(i){ if(splitParts) splitParts.lines.forEach((l, k)=> l.setStyle({ weight: k === i ? 10 : 6, opacity: i < 0 || k === i ? 1 : .55 })); }
function setSplitMode(on){
  if(splitBusy) return;
  if(on){
    if(wps.length < 2){ toast('Nejdřív potřebuješ trasu.'); return; }
    if(!currentUser){ toast('Pro rozdělení trasy se přihlas v Atlasu.', 4000); return; }
    if(segs.some(s=>s.loading)){ toast('Trasa se ještě dopočítává, zkus to za pár vteřin.', 3500); return; }
    if(crossMode) setCrossMode(false); if(cutoutMode) setCutoutMode(false); if(joinMode) setJoinMode(false);
  }
  splitMode = !!on; splitParts = null;
  if(splitLayer){ map.removeLayer(splitLayer); splitLayer = null; }
  splitBar.hidden = !splitMode; splitBox.hidden = true;
  document.body.classList.toggle('pl-cross-mode', splitMode || cutoutMode || crossMode || joinMode);
  document.body.classList.toggle('pl-split-mode', splitMode);
  document.body.classList.remove('pl-split-named');
  [segLayer, wpLayer].forEach(l=>{ if(!map.hasLayer(l)) l.addTo(map); });
}
// výchozí názvy: „T06 …“ → „T06A …“ a „T06B …“, jinak „… – 1. část“ a „… – 2. část“
function splitNames(name){
  const n = String(name || '').trim();
  if(!n) return ['', ''];
  const m = /^([A-Za-z]{1,3}\s*\d+)(?![\dA-Za-z\/])(.*)$/.exec(n);
  return m ? [m[1] + 'A' + m[2], m[1] + 'B' + m[2]] : [n + ' – 1. část', n + ' – 2. část'];
}
function splitAt(ll, wpIndex){
  if(splitBusy) return;
  const pts = assemble();
  let A, B;
  if(wpIndex != null && wpIndex > 0 && wpIndex < wps.length - 1){
    // přesně v bodě trasy (i když tudy trasa vede víckrát): délka začátku = kolik bodů dají úseky před ním
    const w = wps, s = segs;
    wps = w.slice(0, wpIndex + 1); segs = s.slice(0, wpIndex);
    const n = assemble().length; wps = w; segs = s;
    A = pts.slice(0, n); B = pts.slice(n - 1);
  } else {
    const f = nearestOnLine(pts, ll); if(!f) return;
    const p0 = map.latLngToContainerPoint(ll), tol = Math.max(8, map.distance(ll, map.containerPointToLatLng(p0.add([24, 0]))));
    if(map.distance(ll, [f.lat, f.lng]) > tol){ toast('Klepni přímo na trasu.', 2500); return; }
    const p = [Math.round(f.lat * 1e6) / 1e6, Math.round(f.lng * 1e6) / 1e6, f.ele == null || isNaN(f.ele) ? null : Math.round(f.ele * 10) / 10];
    const join = (a, b)=> haversine(a, b) < 0.5;
    A = pts.slice(0, f.k + 1); if(!join(A[A.length - 1], p)) A.push(p);
    B = pts.slice(f.k + 1); if(!B.length || !join(p, B[0])) B.unshift(p);
  }
  const st = [A, B].map(x=> x.length > 1 ? computeStats(x) : { distanceKm:0 });
  if(st.some(x=>x.distanceKm < 0.05)){ toast('To je moc blízko začátku nebo konce trasy.', 3000); return; }
  const first = !splitParts;
  if(splitLayer) map.removeLayer(splitLayer);
  splitLayer = L.layerGroup().addTo(map);
  const lines = [A, B].map((x, i)=>{
    const l = L.polyline(x.map(p=>[p[0], p[1]]), { pane:'pl-route', color:SPLIT_COLORS[i], weight:6, opacity:1, interactive:false }).addTo(splitLayer);
    window.CendurMaps && CendurMaps.casing(map, l, 449);
    const half = st[i].distanceKm * 500; let acc = 0, mid = x[0];   // číslo části doprostřed její délky (metry)
    for(let k = 1; k < x.length; k++){ acc += haversine(x[k - 1], x[k]); if(acc >= half){ mid = x[k]; break; } }
    L.marker([mid[0], mid[1]], { interactive:false, keyboard:false, icon:L.divIcon({ className:'pl-split-pin', html:'<span style="background:' + SPLIT_COLORS[i] + '">' + (i + 1) + '</span>', iconSize:[28, 28], iconAnchor:[14, 14] }) }).addTo(splitLayer);
    return l;
  });
  L.circleMarker([B[0][0], B[0][1]], { pane:'pl-route', radius:7, color:'#1E2A1E', weight:3, fillColor:'#fff', fillOpacity:1, interactive:false }).addTo(splitLayer);
  splitParts = { pts:[A, B], lines };
  splitBox.querySelectorAll('.pl-split-km').forEach((el, i)=>{ el.textContent = st[i].distanceKm.toFixed(1).replace('.', ',') + ' km'; });
  document.getElementById('pl-split-msg').textContent = originalsNote(originalsOf(editing));
  if(!first) return;
  const names = splitNames(editing && editing.name);
  splitBox.querySelectorAll('.pl-split-name').forEach((el, i)=>{ el.value = names[i]; });
  splitBox.querySelectorAll('.pl-split-type').forEach(el=>{
    if(!document.documentElement.classList.contains('may-network')){ const o = el.querySelector('[value="transport"]'); if(o) o.remove(); }
    el.value = (editing && editing.route_type) || ''; if(el.selectedIndex < 0) el.value = '';
  });
  const src = originalsOf(editing).map(m=>allRoutes.find(r=>Number(r.id) === m.id)).find(Boolean);
  document.getElementById('pl-split-scope').value = src ? (src.scope === 'personal' ? 'personal' : 'online') : '';
  [segLayer, wpLayer].forEach(l=> map.removeLayer(l));
  splitBar.hidden = true; splitBox.hidden = false;
  document.body.classList.add('pl-split-named');
  const side = splitBox.offsetTop < 20;   // telefon na šířku: panel je vpravo, jinak dole
  map.fitBounds(L.latLngBounds(pts.map(p=>[p[0], p[1]])), { paddingTopLeft:side ? [70, 30] : [40, 70], paddingBottomRight:side ? [splitBox.offsetWidth + 30, 30] : [40, splitBox.offsetHeight + 40], maxZoom:16 });
}
async function splitSave(){
  if(!splitParts || splitBusy) return;
  const msg = document.getElementById('pl-split-msg'), btn = document.getElementById('pl-split-save');
  const names = [...splitBox.querySelectorAll('.pl-split-name')], types = [...splitBox.querySelectorAll('.pl-split-type')], scope = document.getElementById('pl-split-scope').value;
  for(let i = 0; i < 2; i++){
    if(!names[i].value.trim()){ msg.textContent = 'Zadej název ' + (i + 1) + '. trasy.'; names[i].focus(); return; }
    if(!types[i].value){ msg.textContent = 'Vyber typ ' + (i + 1) + '. trasy.'; types[i].focus(); return; }
  }
  if(names[0].value.trim() === names[1].value.trim()){ msg.textContent = 'Trasy musí mít různé názvy.'; names[1].focus(); return; }
  if(!scope){ msg.textContent = 'Vyber, kam trasy uložit.'; return; }
  const originals = originalsOf(editing), description = (editing && editing.description) || '', derived = !!editing && !editing.fromFile;
  const parts = [0, 1].map(i=>({ name:names[i].value.trim(), routeType:types[i].value, description, scope, derived, points:splitParts.pts[i] }));
  splitBusy = true;
  const ctl = splitBox.querySelectorAll('button,input,select'); ctl.forEach(x=>{ x.disabled = true; });
  btn.textContent = 'Ukládám…';
  const saved = []; let err = null, points = 0;
  try{
    for(const p of parts){ const r = await api('/api/routes', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(p) }); saved.push(r); points += r.pointsAwarded || 0; }
  }catch(e){ err = e; }
  if(err){
    // druhá část se neuložila: první zase odstranit, ať nezůstane půlka navíc; původní trasa zůstává
    let left = '';
    for(const r of saved){ try{ await api('/api/routes/' + r.id, { method:'DELETE' }); }catch(e){ left = ' V CendurOFF zůstala navíc trasa „' + r.name + '“, smaž ji ručně.'; } }
    msg.textContent = (err.message || 'Trasy se nepodařilo uložit.') + ' Původní trasa zůstala beze změny.' + left;
  }
  const failed = err ? [] : await archiveOriginals(originals);
  splitBusy = false;
  ctl.forEach(x=>{ x.disabled = false; }); btn.textContent = 'Uložit obě';
  if(err) return;
  setSplitMode(false);
  pushUndo();
  segs.forEach(sg=>sg.req++);
  wps = []; segs = []; editing = null;
  changed(); dirty = false;
  try{ localStorage.removeItem(DRAFT_KEY); }catch(e){}
  const done = 'Uloženo: „' + parts[0].name + '“ a „' + parts[1].name + '“.' + (points ? ' +' + points + ' b.' : '') + (failed.length ? ' Původní trasu „' + failed.join('“, „') + '“ se nepodařilo odstranit, smaž ji ručně.' : '');
  leaveToAtlas({ route: saved[0] && saved[0].id, msg: done });
}

function reverseRoute(){
  if(wps.length < 2) return;
  pushUndo();
  wps = wps.slice().reverse();
  segs = segs.slice().reverse().map(s=>{
    const r = newSeg(s.mode, s.pts ? s.pts.slice().reverse() : null, s.pref);
    r.error = s.error;
    if(s.loading){ s.req++; }
    return r;
  });
  segs.forEach(s=>{ if(s.mode==='route' && !s.pts) requestRoute(s); });
  changed();
  toast('Směr trasy otočen.');
}

// v5.300: Ukončit plánování (tlačítko i Esc) = zpět do Atlasu na stejné místo mapy, u upravované trasy rovnou do jejího detailu.
// Uložená trasa se nemění. Neptá se; neuložené změny jde chvíli vrátit v Atlasu.
function endPlanning(){
  const id = editing && editing.id || (fromAtlas && fromAtlas.id) || null;
  const lost = dirty && wps.length > 1 ? { v:1, wps, editing, dirty:true, segs: segs.map(s=>({ mode:s.mode, pref:s.pref, pts: s.mode==='straight' ? null : s.pts, error:!!s.error })) } : null;   // v Atlasu jde vrátit
  segs.forEach(s=>s.req++);
  wps = []; segs = []; editing = null; dirty = false;
  changed(); dirty = false;
  try{ localStorage.removeItem(DRAFT_KEY); }catch(e){}
  leaveToAtlas({ route: id, lost });
}

function rerouteAll(){
  const routeSegs = segs.filter(s=>s.mode==='route');
  if(!routeSegs.length) return;
  pushUndo();
  routeSegs.forEach(s=>{ s.pts = null; requestRoute(s); });
  changed();
}

// v4.6: načtení samotných bodů (wpt) – každý bod je zastávka, úseky mezi nimi se naplánují po cestách
function loadWaypoints(points, meta){
  if(points.length < 2) throw new Error('Soubor nemá dost bodů.');
  pushUndo();
  segs.forEach(s=>s.req++);
  wps = points.map(p=>({ lat:p[0], lng:p[1], ele:null, small:false }));
  segs = [];
  for(let j=0;j<wps.length-1;j++) segs.push(newSeg('route', null));
  editing = meta || null;
  segs.forEach(s=>requestRoute(s));
  changed();
  fitToRoute();
}

// načtení hotové trasy (z CendurOFF / GPX / záznamu jízdy) jako upravitelných bodů
function loadPoints(points, meta){
  points = points.filter(p=>Number.isFinite(p[0]) && Number.isFinite(p[1]))
                 .map(p=>[p[0], p[1], p[2]==null || isNaN(p[2]) ? null : Number(p[2])]);
  if(points.length < 2) throw new Error('Trasa nemá dost bodů.');
  pushUndo();
  joinedHidden.clear();
  segs.forEach(s=>s.req++);
  // zjednodušení na rozumný počet bodů k tažení; mezi nimi zůstává původní geometrie
  let tol = 12, idx = simplifyIndices(points, tol);
  while(idx.length > MAX_EDIT_NODES && tol < 2000){ tol *= 1.6; idx = simplifyIndices(points, tol); }
  wps = idx.map((k,j)=>({ lat:points[k][0], lng:points[k][1], ele:points[k][2], small: j>0 && j<idx.length-1 }));
  segs = [];
  for(let j=0;j<idx.length-1;j++) segs.push(newSeg('raw', points.slice(idx[j], idx[j+1]+1)));
  editing = meta || null;
  changed();
  fitToRoute();
}

function fitToRoute(){
  const pts = assemble();
  if(enterView){
    const v = enterView; enterView = null;
    if(CendurPrechod.apply(map, v) && pts.length >= 2 && map.getBounds().intersects(L.latLngBounds(pts.map(p=>[p[0],p[1]])))) return;
  }
  if(pts.length >= 2) map.fitBounds(L.latLngBounds(pts.map(p=>[p[0],p[1]])), { padding:[40,40], maxZoom:16 });
  else if(pts.length===1) map.setView([pts[0][0], pts[0][1]], 15);
}

// ---------------------------------------------------------------
// Vykreslení
// ---------------------------------------------------------------
function wpIcon(i){
  const n = wps.length;
  let cls = 'pl-wp';
  if(i===0) cls += ' pl-wp-start';
  else if(i===n-1) cls += ' pl-wp-end';
  else if(wps[i].small) cls += ' pl-wp-small';
  const size = (i===0 || i===n-1) ? 22 : (wps[i].small ? 12 : 16);
  return L.divIcon({ className:cls, html:'', iconSize:[size,size], iconAnchor:[size/2,size/2] });
}

function segStyle(s){
  if(s.mode==='route' && (s.loading || !s.pts) && !s.error) return { color:COLORS.loading, weight:5, opacity:0.9, dashArray:'4 8' };
  if(s.mode==='route' && s.error) return { color:COLORS.error, weight:5, opacity:1, dashArray:'8 6' };
  if(s.mode==='straight') return { color:COLORS.straight, weight:6, opacity:1, dashArray:'10 7' };
  if(s.mode==='raw') return { color:COLORS.raw, weight:6, opacity:1 };
  return { color:PREFS[s.pref].color, weight:6, opacity:1 };
}

let segLines = [];
// v5.202/5.204: šipky směru – decentní, v řídkém odstupu, jen od přiblížení 12. Vlastní trasa (~350 px) i ostatní trasy na mapě (~450 px, jen v zobrazené části)
const arrowLayer = L.layerGroup().addTo(map);
let arrowTimer = null;
function scheduleArrows(){ clearTimeout(arrowTimer); arrowTimer = setTimeout(drawArrows, 120); }
function arrowIcon(ang, size, op){
  return L.divIcon({ className:'pl-arrow', iconSize:[size, size], iconAnchor:[size/2, size/2],
    html:'<svg viewBox="0 0 18 18" width="' + size + '" height="' + size + '" style="opacity:' + op + ';transform:rotate(' + ang.toFixed(1) + 'deg)"><path d="M5 4.5 L13.5 9 L5 13.5 L7.2 9 Z" fill="#fff"/></svg>' });
}
// šipky podél bodů [lat, lon, …]; vrací počet šipek (maxN = strop, area = jen šipky uvnitř zobrazené oblasti)
function arrowsAlong(pts, z, spacing, size, op, maxN, area){
  if(!pts || pts.length < 2 || maxN <= 0) return 0;
  const step = Math.max(1, Math.floor(pts.length / 1500));
  const px = [];
  for(let k = 0; k < pts.length; k += step) px.push(map.project(L.latLng(pts[k][0], pts[k][1]), z));
  const lp = pts[pts.length - 1];
  px.push(map.project(L.latLng(lp[0], lp[1]), z));
  let total = 0;
  for(let k = 1; k < px.length; k++) total += px[k].distanceTo(px[k - 1]);
  if(total < spacing * 0.6) return 0;
  let sp = spacing;
  if(!area && total / sp > maxN) sp = total / maxN;
  let next = sp / 2, acc = 0, n = 0;
  for(let k = 1; k < px.length && n < maxN; k++){
    const a = px[k - 1], b = px[k], d = b.distanceTo(a);
    while(d > 0 && acc + d >= next && n < maxN){
      const t = (next - acc) / d, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      next += sp;
      const ll = map.unproject(L.point(x, y), z);
      if(area && !area.contains(ll)) continue;
      const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      L.marker(ll, { pane:'pl-arrows', interactive:false, keyboard:false, icon: arrowIcon(ang, size, op) }).addTo(arrowLayer);
      n++;
    }
    acc += d;
  }
  return n;
}
function drawArrows(){
  arrowLayer.clearLayers();
  const z = map.getZoom();
  if(z < 12) return;
  if(segs.length){
    const pts = [];
    for(let i = 0; i < segs.length; i++){ const g = segGeometry(i); for(let k = (i ? 1 : 0); k < g.length; k++) pts.push(g[k]); }
    arrowsAlong(pts, z, 350, 26, 0.95, 60, null);
  }
  // ostatní (nevybrané) trasy – jen ty, které zasahují do zobrazené části mapy, nejvýš 150 šipek celkem
  if(settings.showRoutes || joinMode){
    const view = map.getBounds().pad(0.1);
    let left = 150;
    for(const r of shownRoutes()){
      if(left <= 0) break;
      const p = r.points;
      if(!p || p.length < 2) continue;
      if(!r._bb){ let a = 90, b = 90 * -1, c = 180, d = -180; for(let k = 0; k < p.length; k += Math.max(1, Math.floor(p.length / 300))){ a = Math.min(a, p[k][0]); b = Math.max(b, p[k][0]); c = Math.min(c, p[k][1]); d = Math.max(d, p[k][1]); } r._bb = L.latLngBounds([a, c], [b, d]); }
      if(!view.intersects(r._bb)) continue;
      left -= arrowsAlong(p, z, 450, 22, 0.8, left, view);
    }
  }
}
map.on('moveend', scheduleArrows);

function renderSegs(){
  scheduleArrows();
  segLayer.clearLayers();
  segLines = [];
  segs.forEach((s,i)=>{
    const latlngs = segGeometry(i).map(p=>[p[0],p[1]]);
    const line = L.polyline(latlngs, Object.assign({ pane:'pl-route', interactive:false }, segStyle(s))).addTo(segLayer);
    window.CendurMaps && CendurMaps.casing(map, line, 449);
    // široká neviditelná čára = pohodlnější trefa prstem
    const hit = L.polyline(latlngs, { pane:'pl-route', weight:22, opacity:0, bubblingMouseEvents:false }).addTo(segLayer);
    hit.on('click', e=>{
      L.DomEvent.stopPropagation(e);
      if(joinMode) return;
      if(splitMode){ splitAt(e.latlng); return; }
      if(cutoutMode){ cutoutAt(e.latlng); return; }
      if(crossMode){ crossAt(e.latlng); return; }
      const idx = segLines.findIndex(x=>x.hit===hit);
      if(idx >= 0) insertOnSeg(idx, e.latlng);
    });
    hit.on('mouseover', ()=> line.setStyle({ weight:9 }));
    hit.on('mouseout', ()=> line.setStyle({ weight:segStyle(s).weight }));
    segLines.push({ line, hit });
  });
}

function renderWps(){
  wpLayer.clearLayers();
  wps.forEach((w,i)=>{
    const m = L.marker([w.lat, w.lng], { icon:wpIcon(i), draggable:true, autoPan:true, zIndexOffset: (i===0||i===wps.length-1) ? 2000 : 1000 }).addTo(wpLayer);
    m.on('drag', e=>{
      // náhled: sousední úseky během tažení rovnou čarou
      const ll = e.target.getLatLng();
      if(i > 0 && segLines[i-1]) segLines[i-1].line.setLatLngs([[wps[i-1].lat, wps[i-1].lng], ll]);
      if(i < segs.length && segLines[i]) segLines[i].line.setLatLngs([ll, [wps[i+1].lat, wps[i+1].lng]]);
    });
    m.on('dragend', e=> moveWaypoint(i, e.target.getLatLng()));
    m.on('click', ()=>{ if(joinMode) return; if(splitMode){ splitAt(m.getLatLng(), i); return; } if(cutoutMode){ cutoutAt(m.getLatLng()); return; } if(crossMode){ crossAt(m.getLatLng()); return; } openWpPopup(i, m); });
  });
}

function segModeLabel(mode, pref){ return mode==='route' ? PREFS[pref].label : mode==='straight' ? 'rovně' : 'původní GPX'; }

function openWpPopup(i, marker){
  const el = document.createElement('div');
  el.className = 'pl-popup';
  const title = i===0 ? 'Start' : (i===wps.length-1 ? 'Cíl' : 'Bod ' + (i+1));
  let html = `<b>${title}</b>`;
  const rows = [];
  if(i > 0) rows.push({ seg:i-1, label:'Úsek sem' });
  if(i < segs.length) rows.push({ seg:i, label:'Úsek dál' });
  rows.forEach(r=>{
    const mode = segs[r.seg].mode, pref = segs[r.seg].pref;
    html += `<div class="pl-pop-row"><span>${r.label}: <i>${segModeLabel(mode, pref)}</i></span>
      <div class="pl-pop-btns">
        ${Object.keys(PREFS).map(k=>`<button type="button" data-seg="${r.seg}" data-mode="route" data-pref="${k}" style="--sc:${PREFS[k].color}" ${mode==='route' && pref===k ? 'disabled' : ''}>${PREFS[k].label}</button>`).join('')}
        <button type="button" data-seg="${r.seg}" data-mode="straight" style="--sc:${COLORS.straight}" ${mode==='straight'?'disabled':''}>Rovně</button>
      </div></div>`;
  });
  if(i > 0 && i < wps.length-1){
    const kmBefore = segs.slice(0, i).reduce((a, _, k)=> a + computeStats(segGeometry(k)).distanceKm, 0);
    const kmAfter  = segs.slice(i).reduce((a, _, k)=> a + computeStats(segGeometry(i + k)).distanceKm, 0);
    html += `<div class="pl-pop-row pl-pop-split"><span>✂ Rozdělit trasu tady a smazat:</span>
      <div class="pl-pop-btns">
        <button type="button" data-trim="start">Začátek<small>${kmBefore.toFixed(1)} km</small></button>
        <button type="button" data-trim="end">Konec<small>${kmAfter.toFixed(1)} km</small></button>
      </div></div>`;
  }
  html += `<button type="button" class="pl-pop-del">🗑 Smazat bod</button>`;
  el.innerHTML = html;
  el.querySelectorAll('button[data-seg]').forEach(b=>{
    b.addEventListener('click', ()=>{ map.closePopup(); setSegMode(Number(b.dataset.seg), b.dataset.mode, b.dataset.pref); });
  });
  el.querySelectorAll('button[data-trim]').forEach(b=>{
    b.addEventListener('click', ()=>{ map.closePopup(); trimRoute(i, b.dataset.trim); });
  });
  el.querySelector('.pl-pop-del').addEventListener('click', ()=>{ map.closePopup(); deleteWaypoint(i); });
  // okno nesmí zajet pod tlačítka a štítek nahoře ani pod spodní lištu; na nízkém displeji se posouvá uvnitř
  const mh = map.getSize().y, top = mh < 420 ? 10 : window.innerWidth <= 760 ? 72 : 88, bottom = mh < 420 ? 10 : 70;
  L.popup({ offset:[0,-6], closeButton:true, autoPanPaddingTopLeft:[16,top], autoPanPaddingBottomRight:[16,bottom], maxHeight:Math.max(150, mh - top - bottom - 40) }).setLatLng(marker.getLatLng()).setContent(el).openOn(map);
}

// výškový profil (stejný vzhled jako v detailu trasy)
function renderElevationProfile(points){
  const hasEle = points.some(p => p[2] != null && !isNaN(p[2]));
  if(points.length < 2 || !hasEle) return '<p class="elev-note">Výškový profil se ukáže, až bude trasa mít úseky s výškou.</p>';
  let dist = 0;
  const series = [];
  for(let i=0;i<points.length;i++){
    if(i>0) dist += haversine(points[i-1], points[i]);
    if(points[i][2] != null) series.push([dist/1000, points[i][2]]);
  }
  if(series.length < 2) return '<p class="elev-note">Bez výškových dat.</p>';
  const eles = series.map(p=>p[1]);
  const minEle = Math.min(...eles), maxEle = Math.max(...eles);
  const maxDist = series[series.length-1][0] || 1;
  const W=300, H=90, PAD=4;
  const sx = d => PAD + (d/maxDist) * (W-2*PAD);
  const sy = e => H-PAD - ((e-minEle)/((maxEle-minEle)||1)) * (H-2*PAD);
  const pathD = series.map((p,i)=> (i===0?'M':'L') + sx(p[0]).toFixed(1) + ',' + sy(p[1]).toFixed(1)).join(' ');
  const areaD = pathD + ` L${sx(series[series.length-1][0]).toFixed(1)},${H-PAD} L${sx(0).toFixed(1)},${H-PAD} Z`;
  return `<h3>Výškový profil</h3>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <path d="${areaD}" fill="#4F7048" fill-opacity="0.18" stroke="none"></path>
      <path d="${pathD}" fill="none" stroke="#4F7048" stroke-width="2"></path>
    </svg>
    <div style="display:flex;justify-content:space-between;font-size:var(--fs-xs);color:var(--ink-soft);margin-top:4px;">
      <span>${Math.round(minEle)} m</span><span>${Math.round(maxEle)} m</span>
    </div>`;
}

let statsTimer = null;
function renderStats(){
  const pts = assemble();
  const st = computeStats(pts);
  const km = st.distanceKm.toFixed(1).replace('.', ',');
  document.getElementById('pl-dist').textContent = km;
  document.getElementById('pl-gain').textContent = Math.round(st.elevGainM);
  document.getElementById('pl-wps').textContent = wps.length;
  kmLabel = wps.length < 2 ? '' : st.distanceKm < 100 ? km + ' km' : Math.round(st.distanceKm) + ' km';
  showKm();
  document.getElementById('pl-elev').innerHTML = renderElevationProfile(pts);
  const box = document.getElementById('pl-editing-box');
  box.hidden = !editing;
  if(editing){
    document.getElementById('pl-editing-name').textContent = editing.name || 'trasa';
    const link = document.getElementById('pl-editing-link');
    link.hidden = !editing.id;
    if(editing.id) link.href = 'index.html?trasa=' + editing.id;
  }
  // v4.56: „Odstranit trasu“ jen u uložené trasy, kterou smí uživatel upravovat (vlastník / admin)
  const delBtn = document.getElementById('pl-delete-route');
  if(delBtn) delBtn.hidden = !isOwnerOfEditing();
}

let draftTimer = null;
// v4.13: dirty = v plánovači jsou neuložené změny. Otevřená uložená trasa bez úprav se při příštím
// otevření plánovače neobnovuje – plánovač pak začíná s novou trasou.
let dirty = false;
function saveDraftSoon(){
  clearTimeout(draftTimer);
  draftTimer = setTimeout(()=>{
    if(!wps.length && !editing){ try{ localStorage.removeItem(DRAFT_KEY); }catch(e){} return; }
    lsSet(DRAFT_KEY, {
      v:1, wps, editing, dirty,
      segs: segs.map(s=>({ mode:s.mode, pref:s.pref, pts: s.mode==='straight' ? null : s.pts, error:!!s.error }))
    });
  }, 600);
}

// fromRouting=true: jen dorazil výsledek hledání cesty (bez změny bodů)
function changed(fromRouting){
  if(!fromRouting) dirty = true;
  // v5.314: při připojování trasy se plán vyprázdnil (Zpět, smazání bodů) → není k čemu připojit, jinak by klepnutí na trasu spadlo
  if(!fromRouting && joinMode && wps.length < 2) setJoinMode(false);
  renderSegs();
  if(!fromRouting) renderWps();
  clearTimeout(statsTimer);
  statsTimer = setTimeout(renderStats, fromRouting ? 120 : 0);
  saveDraftSoon();
  updateUndoButtons();
}

// ---------------------------------------------------------------
// Ovládání
// ---------------------------------------------------------------
// v5.293: dole se vybírá, čím se kreslí NOVÉ úseky (Offroad / Silnice / Rovně); hotové úseky se nemění.
// Na úzkém displeji je místo tří tlačítek jedno, které otevře malou nabídku.
const prefPop = document.getElementById('pl-pref-pop'), modeBtn = document.getElementById('mode-route');
function setDrawMode(mode, pref){
  settings.drawMode = mode;
  if(PREFS[pref]) settings.pref = pref;
  saveSettings();
  document.querySelectorAll('[data-draw]').forEach(b=>{ const on = mode==='route' && b.dataset.draw===settings.pref; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  // telefon: jedno tlačítko ukazuje právě vybraný režim
  const straight = mode==='straight';
  modeBtn.style.setProperty('--sc', straight ? COLORS.straight : PREFS[settings.pref].color);
  document.getElementById('mode-route-t').textContent = straight ? 'Rovně' : PREFS[settings.pref].label;
  document.querySelectorAll('[data-straight]').forEach(b=>{ b.classList.toggle('active', straight); b.setAttribute('aria-pressed', String(straight)); });
}
function togglePrefPop(on){ prefPop.hidden = !on; modeBtn.setAttribute('aria-expanded', String(on)); }
modeBtn.addEventListener('click', e=>{ e.stopPropagation(); togglePrefPop(prefPop.hidden); });
document.querySelectorAll('[data-draw]').forEach(b=> b.addEventListener('click', ()=>{ setDrawMode('route', b.dataset.draw); togglePrefPop(false); }));
document.querySelectorAll('[data-straight]').forEach(b=> b.addEventListener('click', ()=>{ setDrawMode('straight'); togglePrefPop(false); }));
document.addEventListener('click', e=>{ if(!prefPop.hidden && !prefPop.contains(e.target)) togglePrefPop(false); });
setDrawMode(settings.drawMode);

// v4.7: v nabídce jen nenápadně ukázat, podle čeho se hledá (mění se v Nastavení)
(function(){
  const h = document.getElementById('pl-engine-hint'), pc = document.getElementById('pl-paths');
  const mapy = settings.engine !== 'osm';
  if(h) h.innerHTML = mapy
    ? 'Hledá se po cestách z <b>Mapy.com</b> (Offroad = turistické stezky). Kde cesta chybí, přepni dole na <b>Rovně</b>. <a href="nastaveni.html#s-plan">Podklad změníš v Nastavení</a>.'
    : 'Hledá se po cestách z <b>OpenStreetMap</b>. Kde cesta v mapě chybí, přepni dole na <b>Rovně</b>. <a href="nastaveni.html#s-plan">Podklad změníš v Nastavení</a>.';
  if(pc && mapy) pc.closest('label').style.setProperty('display', 'none', 'important');   // pěšiny jdou nastavit jen u OSM
})();
const pathsEl = document.getElementById('pl-paths');
pathsEl.checked = !!settings.allowPaths;
// v5.293: „Přepočítat celou trasu“ – všechny úseky po cestách dostanou stejný režim (Zpět to vrátí)
function rerouteWhole(pref){
  if(!segs.some(s=>s.mode==='route')){ setDrawMode('route', pref); syncPrefSeg(); toast(wps.length > 1 ? 'Trasa nemá úseky po cestách. Nové úseky: ' + PREFS[pref].label + '.' : 'Nové úseky: ' + PREFS[pref].label + '.'); return; }
  pushUndo();
  segs.forEach(s=>{ if(s.mode==='route'){ s.pref = pref; s.pts = null; requestRoute(s); } });
  setDrawMode('route', pref);
  changed(); syncPrefSeg();
  toast('Celá trasa se přepočítává: ' + PREFS[pref].label + '.');
}
pathsEl.addEventListener('change', ()=>{
  settings.allowPaths = pathsEl.checked;
  saveSettings();
  if(segs.some(s=>s.mode==='route')){ rerouteAll(); toast('Úseky po cestách se přepočítávají.'); }
});

document.getElementById('pl-undo').addEventListener('click', undo);
document.getElementById('pl-redo').addEventListener('click', redo);
document.getElementById('pl-reverse').addEventListener('click', ()=>{ closeSheet(); reverseRoute(); });
document.getElementById('pl-cross').addEventListener('click', ()=>{
  closeSheet();
  if(segs.length < 1){ toast('Nejdřív potřebuješ trasu.'); return; }
  setCrossMode(true);
});
document.querySelectorAll('.pl-exit').forEach(b=> b.addEventListener('click', endPlanning));
document.getElementById('pl-cutout').addEventListener('click', ()=>{
  closeSheet();
  if(segs.length < 1){ toast('Nejdřív potřebuješ trasu.'); return; }
  setCutoutMode(true);
});
document.getElementById('pl-split').addEventListener('click', ()=>{ closeSheet(); setSplitMode(true); });
document.getElementById('pl-join').addEventListener('click', ()=>{
  closeSheet();
  if(wps.length < 2){ toast('Nejdřív potřebuješ trasu, ke které se druhá připojí.'); return; }
  if(!currentUser){ toast('Pro připojení trasy se přihlas v Atlasu.', 4000); return; }
  setJoinMode(true);
});
// v4.56: trvalé smazání uložené trasy (stejné jako „Smazat trasu“ v detailu v Atlasu; smazaná trasa jde do archivu admina)
document.getElementById('pl-delete-route').addEventListener('click', async ()=>{
  if(!isOwnerOfEditing()) return;
  const id = editing.id, name = editing.name || 'trasa';
  if(!confirm('Opravdu chceš odstranit trasu "' + name + '" z CendurOFF? Zmizí z Atlasu i z plánovače.')) return;
  try{
    await api('/api/routes/' + id, { method:'DELETE' });
  }catch(e){ toast(e.message || 'Trasu se nepodařilo odstranit.'); return; }
  closeSheet();
  segs.forEach(sg=>sg.req++);
  wps = []; segs = []; editing = null;
  changed();
  dirty = false;
  try{ localStorage.removeItem(DRAFT_KEY); }catch(e){}
  leaveToAtlas({ msg: 'Trasa "' + name + '" byla odstraněna.' });
});
document.addEventListener('keydown', e=>{
  if(e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='z' && !e.shiftKey){ e.preventDefault(); undo(); }
  else if((e.ctrlKey || e.metaKey) && (e.key.toLowerCase()==='y' || (e.key.toLowerCase()==='z' && e.shiftKey))){ e.preventDefault(); redo(); }
});

// v3.5: okno „⋯ Více“ (detail trasy, GPX, nastavení hledání cesty) místo bočního panelu
const sheet = document.getElementById('pl-sheet');
function openSheet(){ renderStats(); syncPrefSeg(); sheet.classList.add('open'); }
function closeSheet(){ sheet.classList.remove('open'); }
document.getElementById('pl-more').addEventListener('click', openSheet);
document.getElementById('pl-sheet-close').addEventListener('click', closeSheet);
sheet.addEventListener('click', e=>{ if(e.target === sheet) closeSheet(); });
document.addEventListener('keydown', e=>{ if(e.key === 'Escape') closeSheet(); });
// v5.206: Esc v klidovém stavu (nic otevřeného, žádný režim) = Ukončit plánování (stejně jako tlačítko)
document.addEventListener('keydown', e=>{
  if(e.key !== 'Escape' || (!wps.length && !editing)) return;
  const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  const busy = typing || popupOpen || joinMode || splitMode || cutoutMode || crossMode || sheet.classList.contains('open') ||
    document.body.classList.contains('pl-pickmode') || document.querySelector('.modal-overlay.open,#site-menu.open,.c-ask:not([hidden])');
  if(busy) return;
  endPlanning();
}, true);   // zachytávací fáze: stav se zjistí dřív, než ho ostatní Esc obsluhy změní
function syncPrefSeg(){   // zvýrazní režim, jen když ho má celá trasa stejný
  const used = new Set(segs.filter(x=>x.mode==='route').map(x=>x.pref)), one = used.size === 1 ? [...used][0] : used.size ? '' : settings.pref;
  document.querySelectorAll('.pl-pref-seg button').forEach(b=> b.classList.toggle('active', b.dataset.pref === one));
}
document.querySelectorAll('.pl-pref-seg button').forEach(b=> b.addEventListener('click', ()=> rerouteWhole(b.dataset.pref)));
syncPrefSeg();

// poloha – v4.0.2: stejná šipka a stejný zdroj polohy jako Atlas NAVI (public/gps.js);
// první klepnutí zapne sledování polohy a vycentruje mapu, další klepnutí mapu znovu vycentruje
let meArrow = null, meWatch = null, meCenterNext = false;
const meBtn = document.getElementById('pl-locate');
const meSync = () => { meBtn.classList.toggle('on', !!meWatch); meBtn.setAttribute('aria-pressed', meWatch ? 'true' : 'false'); };
// v5.182: stejné tlačítko a modrá tečka jako v Atlasu; klepnutí, když už je mapa na mně, tečku vypne a GPS usne
window.CendurZoom.tap(meBtn, ()=>{
  if(!window.CendurGPS){ toast('Prohlížeč nepodporuje GPS polohu.'); return; }
  if(meArrow && meArrow.latlng){
    if(meWatch && map.distance(map.getCenter(), meArrow.latlng) < 25 && map.getZoom() >= 14){
      meWatch.stop(); meWatch = null; meArrow.remove(); meArrow = null; meSync(); toast('Zobrazení polohy vypnuto.', 1800); return;
    }
    map.setView(meArrow.latlng, Math.max(map.getZoom(), 14));
    if(!meWatch){ meStart(); }
    return;
  }
  meCenterNext = true;
  if(meWatch) return;
  toast('Zjišťuji polohu…', 2000);
  meStart();
});
function meStart(){
  if(!meArrow) meArrow = window.CendurGPS.arrow(map, { dot:true });
  meWatch = window.CendurGPS.watch(pos=>{
    const c = pos.coords, ll = [c.latitude, c.longitude];
    meArrow.set(ll, c.accuracy, (c.speed > 1.5 && c.heading != null) ? c.heading : null);
    if(meCenterNext){ meCenterNext = false; map.setView(ll, Math.max(map.getZoom(), 14)); }
  }, err=>{
    if(err && err.code === 1){ toast('Bez povolení polohy to nejde.', 4000); if(meWatch){ meWatch.stop(); meWatch = null; } meSync(); }
  });
  meSync();
}

// ---------------------------------------------------------------
// v5.09: hledání míst – společný modul public/placesearch.js (Mapy.com + OpenStreetMap), stejný jako v Atlasu
//  po výběru výsledku se ukáže špendlík s nabídkou „+ Přidat bod sem“
// ---------------------------------------------------------------
const placeSearch = window.CendurSearch.init({
  map, button: document.getElementById('pl-search-btn'),
  onSelect: m => {
    const el = document.createElement('div');
    el.className = 'pl-popup';
    el.innerHTML = '<b>' + escapeHtml(m.name) + '</b><div class="pl-pop-row">' + escapeHtml(m.sub || '') + '</div>' +
      '<div class="pl-pop-btns"><button type="button" class="pl-sr-add">+ Přidat bod sem</button><button type="button" class="pl-sr-del">Zrušit</button></div>';
    el.querySelector('.pl-sr-add').addEventListener('click', () => { map.closePopup(); placeSearch.clearPin(); addPoint(L.latLng(m.lat, m.lng)); });
    el.querySelector('.pl-sr-del').addEventListener('click', () => { map.closePopup(); placeSearch.clearPin(); });
    L.popup({ offset:[0,-6], closeButton:true, autoPanPadding:[30,30] }).setLatLng([m.lat, m.lng]).setContent(el).openOn(map);
  }
});

// ---------------------------------------------------------------
// Ostatní trasy CendurOFF (podklad + výběr k úpravě)
// ---------------------------------------------------------------
// v5.336: nabídka TRASY – stejný seznam a filtry jako v Atlasu (Veřejné / Soukromé / Vše, typ, jen vlastní, zobrazit na mapě)
const plList = { hidden:new Set(), typeOff:new Set(), mine:false, el:document.getElementById('route-list') };
const plType = r => ROUTE_TYPES[r.route_type] ? r.route_type : 'offroad';
const plMine = r => !!currentUser && Number(r.owner_id) === Number(currentUser.id);
function listHas(r){ return !plList.typeOff.has(plType(r)) && (!plList.mine || plMine(r)); }   // je v seznamu
function listShows(r){ return listHas(r) && !plList.hidden.has(Number(r.id)); }                // je i na mapě
const plNarrow = () => matchMedia('(max-width:1320px),(max-height:520px)').matches;
function plListOpen(on){
  plList.el.classList.toggle('collapsed', !on);
  document.body.classList.toggle('list-open', on);
  document.getElementById('route-list-tab').setAttribute('aria-expanded', String(on));
  if(on) renderRouteList();
}
function renderRouteList(){
  const box = document.getElementById('route-items'), list = allRoutes.filter(listHas), isEd = r => !!editing && Number(editing.id) === Number(r.id);
  const base = allRoutes.filter(r => !plList.mine || plMine(r)), personal = !!(window.CendurHeader && CendurHeader.scopeMode() === 'mine');
  document.getElementById('route-count').textContent = allRoutes.length ? '(' + allRoutes.length + ')' : '';
  document.getElementById('master-mine').hidden = !currentUser || personal;   // soukromé trasy jsou vždy vlastní
  document.getElementById('master-mine-n').textContent = allRoutes.length ? allRoutes.filter(plMine).length + ' z ' + allRoutes.length : '';
  document.querySelectorAll('#route-legend [data-t]').forEach(b => {
    const on = !plList.typeOff.has(b.dataset.t); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    b.querySelector('small').textContent = base.filter(r => plType(r) === b.dataset.t).length;
  });
  const vis = list.filter(listShows).length, show = document.getElementById('master-show-cb');
  show.checked = list.length > 0 && vis === list.length; show.indeterminate = vis > 0 && vis < list.length;
  document.getElementById('master-show-n').textContent = list.length ? vis + ' z ' + list.length : '';
  box.innerHTML = list.length ? list.map(r => `<div class="route-item${isEd(r) ? ' picked' : ''}" data-route-id="${r.id}">
      <label class="visibility-toggle" title="Zobrazit/skrýt trasu na mapě"><input type="checkbox"${listShows(r) ? ' checked' : ''}${isEd(r) ? ' disabled' : ''}><span class="visibility-box"></span></label>
      <div class="route-item-info" role="button" tabindex="0" title="${escapeHtml(r.name)}"><div class="r-name"><span class="type-dot" style="background:${ROUTE_TYPES[plType(r)].color}"></span>${window.CendurDiff ? CendurDiff.img(plType(r)) : ''}<span class="r-nm">${escapeHtml(r.name)}</span>${isEd(r) ? '<span class="ridden-tag">Upravuješ</span>' : ''}</div>
      <div class="r-meta">${Number(r.distance_km).toFixed(1).replace('.', ',')} km</div></div></div>`).join('')
    : '<div class="empty-note">' + (allRoutes.length ? 'Žádná trasa nevyhovuje zvolenému filtru.' : personal ? 'Zatím nemáš žádnou soukromou trasu.' : 'Zatím tu nejsou žádné trasy.') + '</div>';
}
(function(){
  const el = plList.el, items = document.getElementById('route-items'), legend = document.getElementById('route-legend');
  if(window.CendurHeader && CendurHeader.addScopeSwitch) CendurHeader.addScopeSwitch(document.getElementById('route-master'));
  legend.innerHTML = ['transport', 'cenduro', 'offroad'].map(t => `<button type="button" class="dif-flt on" data-t="${t}" aria-pressed="true" title="Zobrazit / skrýt: ${ROUTE_TYPES[t].label}">${window.CendurDiff ? CendurDiff.img(t) : ''}<span class="dif-flt-t">${ROUTE_TYPES[t].label} <small></small></span></button>`).join('');
  const redraw = () => { renderRouteList(); drawOthers(); };
  CendurZoom.tap(document.getElementById('route-list-tab'), () => plListOpen(el.classList.contains('collapsed')));
  document.getElementById('pl-list-back').addEventListener('click', () => plListOpen(false));   // na telefonu klepnutí vedle panelu jen zavře, nepřidá bod
  legend.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if(!b) return; const t = b.dataset.t; if(!plList.typeOff.delete(t)) plList.typeOff.add(t); redraw(); });
  document.getElementById('master-mine-cb').addEventListener('change', e => { plList.mine = e.target.checked; redraw(); });
  document.getElementById('master-show-cb').addEventListener('change', e => { allRoutes.filter(listHas).forEach(r => e.target.checked ? plList.hidden.delete(Number(r.id)) : plList.hidden.add(Number(r.id))); redraw(); });
  items.addEventListener('change', e => { const id = Number(e.target.closest('.route-item').dataset.routeId); if(e.target.checked) plList.hidden.delete(id); else plList.hidden.add(id); redraw(); });
  function go(e){
    const it = e.target.closest('.route-item-info'); if(!it) return;
    const r = allRoutes.find(x => Number(x.id) === Number(it.parentElement.dataset.routeId)); if(!r || !r.points || !r.points.length) return;
    const ed = !!editing && Number(editing.id) === Number(r.id), narrow = plNarrow();
    if(plList.hidden.delete(Number(r.id))) redraw();
    if(narrow) plListOpen(false);
    map.fitBounds(L.latLngBounds(r.points.map(p => [p[0], p[1]])), { maxZoom:14, animate:false, paddingTopLeft:[narrow ? 20 : 360, 90], paddingBottomRight:[20, 110] });
    if(!ed){ const m = r.points[Math.floor(r.points.length / 2)]; openOtherPopup(r, L.latLng(m[0], m[1]), true); }
  }
  items.addEventListener('click', go);
  items.addEventListener('keydown', e => { if(e.key === 'Enter') go(e); });
  let sx = 0, sy = 0;   // přejetím doleva se panel schová jako v Atlasu
  el.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive:true });
  el.addEventListener('touchend', e => { const t = e.changedTouches[0], dx = t.clientX - sx; if(dx < -70 && Math.abs(dx) > Math.abs(t.clientY - sy) * 1.8) plListOpen(false); }, { passive:true });
})();
let allRoutes = [];
async function loadRouteList(){
  const sel = document.getElementById('pl-route-select') || document.createElement('select');
  try{
    allRoutes = await api('/api/routes');
    if(window.CendurHeader && window.CendurHeader.filterScope) allRoutes = window.CendurHeader.filterScope(allRoutes);   // v5.14
    allRoutes.sort((a,b)=> String(a.name||'').localeCompare(String(b.name||''), 'cs', { sensitivity:'base', numeric:true }));
  }catch(e){
    sel.innerHTML = '<option value="">Trasy se nepodařilo načíst</option>';
    return;
  }
  // k úpravě se nabízejí jen vlastní trasy; admin vidí i trasy ostatních
  const mine = currentUser ? allRoutes.filter(r=>r.owner_id===currentUser.id) : [];
  const others = isAdminUser() ? allRoutes.filter(r=>r.owner_id!==currentUser.id) : [];
  const opt = r=>`<option value="${r.id}">${escapeHtml(r.name)} (${Number(r.distance_km).toFixed(1)} km)</option>`;
  const optOther = r=>`<option value="${r.id}">${escapeHtml(r.name)} – ${escapeHtml(r.owner_display || '')} (${Number(r.distance_km).toFixed(1)} km)</option>`;
  if(!currentUser){
    sel.innerHTML = '<option value="">Pro úpravu tras se přihlas v Atlasu</option>';
  } else if(!mine.length && !others.length){
    sel.innerHTML = '<option value="">Zatím nemáš žádnou vlastní trasu</option>';
  } else {
    sel.innerHTML = '<option value="">— vyber svou trasu —</option>' +
      (mine.length ? `<optgroup label="Moje trasy">${mine.map(opt).join('')}</optgroup>` : '') +
      (others.length ? `<optgroup label="Trasy ostatních (admin)">${others.map(optOther).join('')}</optgroup>` : '');
  }
  drawOthers();
}
window.addEventListener('cendur:scope', () => { loadRouteList(); });   // v5.15: přepnutí Atlas / Moje trasy v menu
function drawOthers(){
  if(!plList.el.classList.contains('collapsed')) renderRouteList();
  scheduleArrows();
  othersLayer.clearLayers();
  if(!settings.showRoutes && !joinMode) return;
  shownRoutes().forEach(r=>{   // upravovaná trasa se kreslí jako plán
    const color = (ROUTE_TYPES[r.route_type] || ROUTE_TYPES.offroad).color;
    const ll = r.points.map(p=>[p[0],p[1]]);
    const line = L.polyline(ll, { pane:'pl-others', color, weight:4, opacity:0.7, interactive:false }).addTo(othersLayer);
    window.CendurMaps && CendurMaps.casing(map, line, 404);
    // v3.4: trasy, které smím upravit, jdou otevřít klepnutím přímo na mapě
    if(!canEditRoute(r.owner_id) && !joinMode) return;
    const hit = L.polyline(ll, { pane:'pl-others', color:'#000', weight:18, opacity:0, bubblingMouseEvents:false }).addTo(othersLayer);
    hit.on('mouseover', ()=> line.setStyle({ weight:7, opacity:1 }));
    hit.on('mouseout', ()=> line.setStyle({ weight:4, opacity:0.7 }));
    hit.on('click', e=>{ L.DomEvent.stopPropagation(e); if(gpxPickMode) return; if(splitMode){ splitAt(e.latlng); return; } if(joinMode){ if(!joinCand || joinOpts.length) joinPick(r); return; } openOtherPopup(r, e.latlng); });
  });
}
function openOtherPopup(r, latlng, fromList){   // fromList = ťuknutí v nabídce TRASY: bez přidání bodu, cizí trasu jen ukáže
  const el = document.createElement('div');
  el.className = 'pl-popup';
  const own = currentUser && Number(currentUser.id) === Number(r.owner_id);
  el.innerHTML = `<b>${escapeHtml(r.name)}</b>
    <div class="pl-pop-row">${window.CendurDiff ? CendurDiff.img(ROUTE_TYPES[r.route_type] ? r.route_type : 'offroad', 18) + ' ' : ''}${(ROUTE_TYPES[r.route_type] || ROUTE_TYPES.offroad).label} · ${Number(r.distance_km).toFixed(1).replace('.', ',')} km${own ? '' : ' · ' + escapeHtml(r.owner_display || 'jiný uživatel')}</div>
    <div class="pl-pop-btns pl-pop-other">
      ${canEditRoute(r.owner_id) ? '<button type="button" class="pl-pop-edit">✎ Upravit tuto trasu</button>' : ''}
      ${fromList ? '' : '<button type="button" class="pl-pop-add">+ Přidat bod sem</button>'}
    </div>`;
  const edB = el.querySelector('.pl-pop-edit'), addB = el.querySelector('.pl-pop-add');
  if(edB) edB.addEventListener('click', ()=>{
    map.closePopup();
    openRouteById(r.id);
  });
  if(addB) addB.addEventListener('click', ()=>{ map.closePopup(); addPoint(latlng); });
  L.popup({ closeButton:true, autoPanPadding:[30,30] }).setLatLng(latlng).setContent(el).openOn(map);
}


async function openRouteById(id){
  let data;
  try{ data = await api('/api/routes/' + id); }
  catch(e){ toast('Trasu se nepodařilo načíst: ' + e.message, 5000); return false; }
  const r = data.route;
  if(!canEditRoute(r.owner_id)){
    toast(currentUser ? 'Upravovat v plánovači můžeš jen trasy, které jsi nahrál(a) ty.' : 'Pro úpravu svých tras se nejdřív přihlas v Atlasu.', 5000);
    return false;
  }
  try{
    loadPoints(r.points, { id:r.id, name:r.name, description:r.description || '', route_type:r.route_type, owner_id:r.owner_id, owner_display:r.owner_display });
  }catch(e){ toast(e.message); return false; }
  dirty = false; saveDraftSoon();
  drawOthers();
  return true;
}
// v5.190: GPX s více trasami nebo body – nabídka, co načíst (jedna trasa / spojit vybrané za sebou / body spojené po cestách)
function chooseGpxContent(tracks, wptPoints, fileName){
  return new Promise(resolve=>{
    const hasW = wptPoints.length >= 2;
    const ov = document.createElement('div');
    ov.className = 'modal-overlay open';
    ov.innerHTML = '<div class="modal"><button class="detail-close" type="button" data-x>×</button>' +
      '<h2>Co z GPX načíst?</h2><p class="sub">Soubor ' + escapeHtml(fileName) + ' obsahuje víc částí. Vyber jednu, nebo víc – víc tras se spojí za sebou v pořadí ze souboru.</p>' +
      '<div class="pl-gpx-list">' +
      tracks.map((t, i)=>{ const st = computeStats(t.points);
        return '<label class="pl-gpx-it"><input type="checkbox" data-k="trk" data-i="' + i + '"' + (tracks.length === 1 ? ' checked' : '') + '><span><b>' + escapeHtml(t.name) + '</b><small>' + st.distanceKm.toFixed(1).replace('.', ',') + ' km · ' + t.points.length + ' bodů</small></span></label>'; }).join('') +
      (hasW ? '<label class="pl-gpx-it"><input type="checkbox" data-k="wpt"' + (tracks.length ? '' : ' checked') + '><span><b>Body (waypointy)</b><small>' + wptPoints.length + ' bodů – spojí se po cestách v pořadí ze souboru</small></span></label>' : '') +
      '</div>' + (tracks.length > 1 ? '<button class="ghost-btn pl-full" type="button" data-map style="margin-bottom:8px;">Vybrat z mapy</button>' : '') +
      '<div class="actions"><button class="ghost-btn" type="button" data-x>Zrušit</button><button class="primary-btn" type="button" data-ok style="margin-top:0;"></button></div></div>';
    document.body.appendChild(ov);
    const boxes = Array.from(ov.querySelectorAll('input[type=checkbox]')), ok = ov.querySelector('[data-ok]');
    const sync = ()=>{
      const n = boxes.filter(b=>b.checked).length, w = boxes.some(b=>b.checked && b.dataset.k === 'wpt');
      ok.disabled = n === 0;
      ok.textContent = w ? 'Načíst body' : n > 1 ? 'Spojit vybrané trasy (' + n + ')' : 'Načíst vybranou trasu';
    };
    boxes.forEach(b=>b.addEventListener('change', ()=>{
      if(b.checked) boxes.forEach(o=>{ if(o !== b && (o.dataset.k !== b.dataset.k)) o.checked = false; });   // body a trasy se nemíchají
      sync();
    }));
    // v5.191: výběr kliknutím na trasy přímo v mapě
    const PAL = ['#D9382B','#2F7FE8','#2E8B57','#E08A00','#8A3FC2','#0A8FA3','#C2185B','#6D4C41'];
    let mapLayer = null, bar = null, mapBlock = null;
    const onKey = e=>{ if(e.key === 'Escape'){ e.stopPropagation(); e.preventDefault(); done(null); } else if((e.ctrlKey || e.metaKey) && /^[zyZY]$/.test(e.key)) { e.stopPropagation(); e.preventDefault(); } };
    const closeMapMode = ()=>{
      if(mapLayer){ map.removeLayer(mapLayer); mapLayer = null; }
      document.removeEventListener('keydown', onKey, true);
      document.body.classList.remove('pl-pickmode');
      if(mapBlock){ map.getContainer().removeEventListener('click', mapBlock, true); map.getContainer().removeEventListener('dblclick', mapBlock, true); mapBlock = null; }
      if(gpxPickMode){ gpxPickMode = false; lastPopupClose = Date.now(); }
      if(bar){ bar.remove(); bar = null; }
    };
    const styleOf = (i, on)=> on ? { color: '#1E64D6', weight: 6, opacity: 1, dashArray: null } : { color: '#E08A00', weight: 4, opacity: 0.9, dashArray: '8 8' };
    const openMapMode = ()=>{
      ov.style.display = 'none';
      gpxPickMode = true;
      document.body.classList.add('pl-pickmode');
      document.addEventListener('keydown', onKey, true);
      // klepnutí do mapy mimo vybírané trasy (a dvojklik = přiblížení) se k plánovači vůbec nedostane
      mapBlock = e=>{ if(!(e.target && e.target.closest && e.target.closest('path.pl-gpx-pick'))){ e.stopPropagation(); if(e.type === 'dblclick') e.preventDefault(); } };
      map.getContainer().addEventListener('click', mapBlock, true);
      map.getContainer().addEventListener('dblclick', mapBlock, true);
      map.closePopup();
      if(!map.getPane('pl-gpxpick')) map.createPane('pl-gpxpick').style.zIndex = 450;   // vybírané trasy nad ostatními trasami (ty zůstávají vidět)
      mapLayer = L.layerGroup().addTo(map);
      const lines = [];
      const refresh = ()=>{
        const n = boxes.filter(b=>b.checked && b.dataset.k === 'trk').length;
        lines.forEach((l, i)=>{ const on = boxes.find(b=>b.dataset.k === 'trk' && Number(b.dataset.i) === i).checked; l.setStyle(styleOf(i, on)); if(on) l.bringToFront(); });
        bar.querySelector('[data-n]').textContent = n ? ('Vybráno ' + n + ' z ' + tracks.length) : 'Klikni na trasy v mapě';
        bar.querySelector('[data-go]').disabled = n === 0;
      };
      tracks.forEach((t, i)=>{
        const l = L.polyline(t.points.map(p=>[p[0], p[1]]), Object.assign({ className:'pl-gpx-pick', pane:'pl-gpxpick', bubblingMouseEvents:false }, styleOf(i, false))).addTo(mapLayer);
        window.CendurMaps && CendurMaps.casing(map, l, 449);
        l.bindTooltip(t.name, { sticky:true });
        l.on('click', ()=>{ const b = boxes.find(x=>x.dataset.k === 'trk' && Number(x.dataset.i) === i); b.checked = !b.checked; if(b.checked) boxes.forEach(o=>{ if(o.dataset.k === 'wpt') o.checked = false; }); sync(); refresh(); });
        lines.push(l);
      });
      try{ map.fitBounds(L.featureGroup(lines).getBounds(), { padding:[40, 40] }); }catch(e){}
      bar = document.createElement('div');
      bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:5000;display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;background:#fffaf0;border:1px solid #D9B45F;border-radius:12px;padding:8px 10px;box-shadow:0 4px 18px rgba(0,0,0,.25);max-width:94vw;';
      bar.innerHTML = '<span data-n style="font-weight:600;"></span><button class="ghost-btn" type="button" data-all>Vše</button><button class="ghost-btn" type="button" data-none>Nic</button><button class="ghost-btn" type="button" data-back>Seznam</button><button class="ghost-btn" type="button" data-cancel>Zrušit</button><button class="primary-btn" type="button" data-go style="margin-top:0;width:auto;padding-left:18px;padding-right:18px;">Načíst</button>';
      document.body.appendChild(bar);
      bar.querySelector('[data-all]').onclick = ()=>{ boxes.forEach(b=>{ b.checked = b.dataset.k === 'trk'; }); sync(); refresh(); };
      bar.querySelector('[data-none]').onclick = ()=>{ boxes.forEach(b=>{ b.checked = false; }); sync(); refresh(); };
      bar.querySelector('[data-cancel]').onclick = ()=> done(null);
      bar.querySelector('[data-back]').onclick = ()=>{ closeMapMode(); ov.style.display = ''; };
      bar.querySelector('[data-go]').onclick = ()=>{ closeMapMode(); ov.style.display = ''; ok.click(); };
      refresh();
    };
    const mapBtn = ov.querySelector('[data-map]');
    if(mapBtn) mapBtn.addEventListener('click', openMapMode);
    const done = v=>{ closeMapMode(); ov.remove(); resolve(v); };
    ov.querySelectorAll('[data-x]').forEach(b=>b.addEventListener('click', ()=>done(null)));
    ov.addEventListener('click', e=>{ if(e.target === ov) done(null); });
    ok.addEventListener('click', ()=>{
      if(boxes.some(b=>b.checked && b.dataset.k === 'wpt')) return done({ wpt:true });
      done({ tracks: boxes.filter(b=>b.checked).map(b=>tracks[Number(b.dataset.i)]) });
    });
    sync();
  });
}
document.getElementById('pl-gpx-file').addEventListener('change', async e=>{
  const f = e.target.files[0];
  e.target.value = '';
  if(!f) return;
  let text;
  try{ text = await f.text(); }catch(err){ toast('GPX se nepodařilo načíst.'); return; }
  importGpxText(text, f.name);
});
async function importGpxText(text, fileName){
  const f = { name: fileName };
  try{
    const { points, suggestedName, wptPoints, tracks } = parseGPX(text);
    const baseName = f.name.replace(/\.gpx$/i, '');
    let useWpt = false, usePts = points, name = suggestedName || baseName;
    const parts = tracks.length + (wptPoints.length >= 2 ? 1 : 0);
    if(parts > 1){
      const pick = await chooseGpxContent(tracks, wptPoints, f.name);
      if(!pick) return;
      if(pick.wpt) useWpt = true;
      else{
        usePts = [].concat.apply([], pick.tracks.map(t=>t.points));
        name = pick.tracks.length === 1 ? pick.tracks[0].name : (suggestedName || baseName);
      }
    } else if(!points.length) useWpt = true;
    closeSheet();
    const meta = { id:null, name, description:'', route_type:'', fromFile:true };   // v5.198: nahraný soubor není „odvozená“ trasa – body za něj patří
    if(useWpt){
      loadWaypoints(wptPoints, meta);
      drawOthers();
      toast('Načteno ' + wptPoints.length + ' bodů – úseky mezi nimi se plánují po cestách (chvíli to potrvá).', 5000);
    } else {
      loadPoints(usePts, meta);
      drawOthers();
      toast('GPX načteno – body můžeš tahat, mazat a doplňovat.', 4000);
    }
  }catch(err){ toast(err.message || 'GPX se nepodařilo načíst.'); }
}

// ---------------------------------------------------------------
// Uložení
// ---------------------------------------------------------------
const saveOverlay = document.getElementById('pl-save-overlay');
function isOwnerOfEditing(){ return !!(editing && editing.id && canEditRoute(editing.owner_id)); }
function openSaveDialog(){
  const pts = assemble();
  if(pts.length < 2){ toast('Trasa musí mít aspoň dva body.'); return; }
  const pending = segs.filter(s=>s.loading);
  if(pending.length){
    // pojistka: když fronta nic nepočítá, úsek "visí" - spustíme výpočet znovu
    if(running + queue.length === 0) pending.forEach(s=>{ if(s.mode==='route') requestRoute(s); else s.loading = false; });
    toast(`Trasa zatím NENÍ uložená – ještě se dopočítává ${pending.length === 1 ? '1 úsek' : pending.length + ' úseků'}. Zkus Uložit za pár vteřin.`, 4500);
    return;
  }
  const st = computeStats(pts);
  document.getElementById('pl-save-sub').textContent =
    `${st.distanceKm.toFixed(1).replace('.', ',')} km · ${Math.round(st.elevGainM)} m převýšení · ${pts.length} bodů GPX` +
    (segs.some(s=>s.error) ? ' · pozor: některé úseky nešlo najít po cestách (jsou rovně)' : '') +
    (editing && editing.merged && editing.merged.length ? ' · ' + originalsNote(originalsOf(editing)) : '');
  document.getElementById('pl-name').value = (editing && editing.name) || '';
  document.getElementById('pl-desc').value = (editing && editing.description) || '';
  document.getElementById('pl-type').value = (editing && editing.route_type) || '';
  const msg = document.getElementById('pl-save-msg');
  msg.style.color = '';
  msg.innerHTML = currentUser ? '' : 'Pro uložení do CendurOFF se musíš <a href="index.html?atlas=1">přihlásit na hlavní stránce</a>. GPX si můžeš stáhnout i bez přihlášení.';
  document.getElementById('pl-save-overwrite').style.display = isOwnerOfEditing() ? '' : 'none';
  const newBtn = document.getElementById('pl-save-new');
  newBtn.className = isOwnerOfEditing() ? 'ghost-btn pl-full' : 'primary-btn';
  newBtn.disabled = !currentUser;
  document.getElementById('pl-save-overwrite').disabled = !currentUser;
  saveOverlay.classList.add('open');
}

document.getElementById('pl-save-qb').addEventListener('click', openSaveDialog);
document.getElementById('pl-save-close').addEventListener('click', ()=> saveOverlay.classList.remove('open'));
saveOverlay.addEventListener('click', e=>{ if(e.target===saveOverlay) saveOverlay.classList.remove('open'); });

function formValues(){
  return {
    name: document.getElementById('pl-name').value.trim(),
    description: document.getElementById('pl-desc').value.trim(),
    routeType: document.getElementById('pl-type').value
  };
}
async function doSave(overwrite){
  const msg = document.getElementById('pl-save-msg');
  msg.style.color = '';
  const v = formValues();
  if(!v.name){ msg.textContent = 'Zadejte název trasy.'; return; }
  if(!v.routeType){ msg.textContent = 'Vyberte typ trasy.'; return; }
  const points = assemble();
  if(points.length < 2){ msg.textContent = 'Trasa musí mít aspoň dva body.'; return; }
  if(!overwrite && !(document.getElementById('pl-scope')||{}).value){ msg.textContent = 'Vyberte, kam trasu uložit (veřejné nebo soukromé trasy).'; return; }
  if(overwrite && !confirm('Přepsat uloženou trasu „' + editing.name + '“ touto verzí?')) return;
  msg.textContent = 'Ukládám…';
  const buttons = saveOverlay.querySelectorAll('button');
  buttons.forEach(b=>b.disabled = true);
  try{
    const body = JSON.stringify({ name:v.name, description:v.description, routeType:v.routeType, points, scope: (document.getElementById('pl-scope')||{}).value === 'personal' ? 'personal' : 'online', derived: !overwrite && !!editing && !editing.fromFile });
    const saved = overwrite
      ? await api('/api/routes/' + editing.id, { method:'PATCH', headers:{'Content-Type':'application/json'}, body })
      : await api('/api/routes', { method:'POST', headers:{'Content-Type':'application/json'}, body });
    const mergedFrom = !overwrite && editing && editing.merged && editing.merged.length ? originalsOf(editing) : [];   // v5.287: sloučená trasa je uložená → původní do archivu
    const failed = await archiveOriginals(mergedFrom);
    // v5.313: body označené Stopařem patří k nové trase; ty, které po úpravě leží mimo ni, se vynechají
    const recMarks = !overwrite && editing && editing.recMarks;
    const marksOff = recMarks && recMarks.length && window.CendurIssues ? CendurIssues.queueMarks(saved.id, recMarks, points) : 0;
    editing = { id:saved.id, name:saved.name, description:saved.description || '', route_type:saved.route_type,
                owner_id: overwrite ? editing.owner_id : currentUser.id, owner_display: overwrite ? editing.owner_display : currentUser.displayName };
    saveOverlay.classList.remove('open');
    // po uložení zpět do Atlasu na uloženou trasu (v5.300)
    pushUndo();
    segs.forEach(sg=>sg.req++);
    wps = []; segs = []; editing = null;
    changed();
    dirty = false;
    try{ localStorage.removeItem(DRAFT_KEY); }catch(e){}
    const done = failed.length ? 'Trasa uložena, ale původní „' + failed.join('“, „') + '“ se nepodařilo odstranit, smaž ji ručně.'
      : mergedFrom.length ? 'Sloučená trasa uložena, původní jsou odstraněné.' : overwrite ? 'Změny trasy uloženy.' : 'Trasa uložena do CendurOFF.';
    leaveToAtlas({ route: saved.id, msg: done + (!overwrite && saved.pointsAwarded ? ' +' + saved.pointsAwarded + ' b.' : '') + (marksOff ? ' Vynechané body mimo trasu: ' + marksOff + '.' : '') });
  }catch(e){
    msg.textContent = e.message || 'Trasu se nepodařilo uložit.';
  }finally{
    buttons.forEach(b=>b.disabled = false);
    if(!currentUser){ document.getElementById('pl-save-new').disabled = true; document.getElementById('pl-save-overwrite').disabled = true; }
  }
}
document.getElementById('pl-save-overwrite').addEventListener('click', ()=> doSave(true));
document.getElementById('pl-save-new').addEventListener('click', ()=> doSave(false));
function downloadCurrent(){
  const pts = assemble();
  if(pts.length < 2){ toast('Trasa musí mít aspoň dva body.'); return; }
  const name = (saveOverlay.classList.contains('open') && document.getElementById('pl-name').value.trim()) || (editing && editing.name) || 'CendurOFF_planovac';
  downloadGPX(pts, name);
}
document.getElementById('pl-download').addEventListener('click', downloadCurrent);
document.getElementById('pl-save-download').addEventListener('click', downloadCurrent);

// ---------------------------------------------------------------
// Start stránky
// ---------------------------------------------------------------
function restoreDraft(){
  const d = lsGet(DRAFT_KEY, null);
  if(!d || !Array.isArray(d.wps) || !Array.isArray(d.segs) || d.segs.length !== Math.max(0, d.wps.length-1)) return false;
  if(d.dirty === false){ try{ localStorage.removeItem(DRAFT_KEY); }catch(e){} return false; }
  wps = d.wps;
  segs = d.segs.map(s=>newSeg(s.mode, s.pts, s.pref));
  segs.forEach((s,i)=>{ s.error = !!d.segs[i].error; if(s.mode==='route' && !s.pts) requestRoute(s); });
  editing = d.editing || null;
  // rozpracovaná úprava cizí trasy (např. z dřívější verze nebo po odhlášení) se nepovoluje
  if(editing && editing.id && !canEditRoute(editing.owner_id)){
    wps = []; segs = []; editing = null;
    try{ localStorage.removeItem(DRAFT_KEY); }catch(e){}
    changed();
    return false;
  }
  changed();
  fitToRoute();
  return wps.length > 0;
}

(async function boot(){
  try{ currentUser = await api('/api/auth/me'); }catch(e){ currentUser = null; }
  if(!currentUser){
    // Plánovač je jen pro přihlášené členy - pošleme na přihlášení a po něm zpátky sem.
    // Pojistka proti nekonečnému přeskakování Atlas <-> Plánovač: když se to během chvíle
    // opakuje, přestaneme přesměrovávat a ukážeme hlášku.
    let hops = [];
    try{ hops = JSON.parse(sessionStorage.getItem('plAuthHops') || '[]').filter(t=>Date.now()-t < 20000); }catch(e){}
    if(hops.length >= 2){
      try{ sessionStorage.removeItem('plAuthHops'); }catch(e){}
      document.body.classList.remove('auth-pending');
      document.getElementById('app-screen').innerHTML =
        '<div style="margin:auto;max-width:420px;padding:32px;text-align:center;font-family:Roboto,sans-serif">' +
        '<h2 style="font-family:\'Barlow\',sans-serif">Přihlášení se nepodařilo ověřit</h2>' +
        '<p>Server teď neodpovídá nebo prohlížeč blokuje přihlašovací cookie. Zkus to prosím za chvíli znovu.</p>' +
        '<p><a href="index.html?atlas=1">Přejít do Atlasu</a></p></div>';
      return;
    }
    hops.push(Date.now());
    try{ sessionStorage.setItem('plAuthHops', JSON.stringify(hops)); }catch(e){}
    const back = 'planovac.html' + location.search;
    location.replace('index.html?next=' + encodeURIComponent(back));
    return;
  }
  try{ sessionStorage.removeItem('plAuthHops'); }catch(e){}
  document.body.classList.remove('auth-pending');
  if(window.CendurHeader) window.CendurHeader.setUser(currentUser);

  const params = new URLSearchParams(location.search);
  // z Atlasu se vždy začíná načisto (co zbylo z minula, se zahodí bez ptaní); po obnovení stránky nebo „Vrátit“ se pokračuje
  if(params.get('od') === 'atlas' && !params.get('vratit')){ try{ localStorage.removeItem(DRAFT_KEY); }catch(e){} }
  const hadDraft = restoreDraft();
  const routeId = Number(params.get('trasa')) || (!hadDraft && fromAtlas && fromAtlas.id) || 0;   // po obnovení stránky se trasa z Atlasu otevře znovu
  const listPromise = loadRouteList();

  if(params.get('import')){
    const imp = lsGet(IMPORT_KEY, null);
    try{ localStorage.removeItem(IMPORT_KEY); }catch(e){}
    if(imp && Array.isArray(imp.points)){
      {
        try{
          loadPoints(imp.points, { id:null, name:imp.name || '', description:imp.description || '', route_type:imp.routeType || '', recMarks: imp.marks || [] });
          toast('Záznam jízdy je v plánovači – uprav ho a ulož.', 5000);
        }catch(e){ toast(e.message); }
      }
    }
  } else if(Number.isInteger(routeId) && routeId > 0 && !(hadDraft && params.get('vratit'))){
    const same = editing && Number(editing.id) === routeId && hadDraft;
    if(!same) await openRouteById(routeId);
  }
  // v5.191: „+ Nahrát trasu“ z Atlasu – soubor se vybral už tam a čeká v sessionStorage; jinak (bez uloženého souboru) malé okno s tlačítkem
  if(params.get('nahrat')){
    let pend = null;
    try{
      pend = await new Promise(res=>{
        const rq = indexedDB.open('cenduroff-gpx', 1);
        rq.onupgradeneeded = ()=> rq.result.createObjectStore('p');
        rq.onerror = ()=> res(null);
        rq.onsuccess = ()=>{
          const db = rq.result, tx = db.transaction('p', 'readwrite'), st = tx.objectStore('p'), g = st.get('pending');
          g.onsuccess = ()=>{ const v = g.result || null; st.delete('pending'); tx.oncomplete = ()=>{ db.close(); res(v); }; };
          g.onerror = ()=>{ db.close(); res(null); };
        };
      });
      if(pend && Date.now() - (pend.t || 0) > 10 * 60 * 1000) pend = null;   // starý zapomenutý soubor
    }catch(e){}
    if(pend && pend.text) importGpxText(pend.text, pend.name || 'trasa.gpx');
    else if(navigator.userActivation && navigator.userActivation.isActive) document.getElementById('pl-gpx-file').click();
    else toast('Soubor vyber tlačítkem „+ Nahrát GPX“ nahoře.', 5000);   // bez klepnutí prohlížeč výběr souboru nepovolí
  }
  // adresu uklidíme, ať obnovení stránky neotevírá trasu znovu přes rozpracovaný plán
  try{ history.replaceState(null, '', location.pathname); }catch(e){}
  await listPromise;
  drawOthers();
  updateUndoButtons();
  renderStats();
})();

})();
