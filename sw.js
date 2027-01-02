// ---------------------------------------------------------------
// CendurOFF – service worker (v2.5): offline režim aplikace
//
//  - stránky a skripty: VŽDY nejdřív z webu (máš-li signál, máš novou verzi); když web
//    neodpoví, použije se uložená kopie → aplikace se otevře i bez dat
//  - mapové dlaždice: uloží se ty, které sis prohlédl (ne hromadné stahování), max ~4000 kusů
//  - API serveru (Railway) se neukládá – data tras pro offline ukládá Roadbook NAVI samo
//
// Při každém vydání nové verze webu zvyš VERSION – telefonům se pak ukáže
// „Je dostupná nová verze – Obnovit“.
// ---------------------------------------------------------------
const VERSION = '5.340';
const APP_CACHE = 'cenduroff-app-' + VERSION;
const CDN_CACHE = 'cenduroff-cdn-v1';
const TILE_CACHE = 'cenduroff-tiles-v1';
const TILE_MAX = 4000;
const NET_TIMEOUT_MS = 4000;

const CORE = [
  './', 'index.html', 'planovac.html', 'merch.html', 'faq.html', 'komunita.html', 'zpravy.html', 'nastaveni.html', 'admin.html',
  'roadbook-planner.html', 'zavod.html', 'manifest.webmanifest',
  'public/style.css', 'public/theme.css', 'public/planner.css', 'public/merch.css', 'public/merch-gallery.js', 'public/merch.js', 'public/faq.css', 'public/komunita.css', 'public/komunita.js', 'public/zpravy.css', 'public/faq-body.html', 'public/zpravy.js', 'public/zpravy-body.html', 'public/settings.css', 'public/rb.css',
  'public/config.js', 'public/header.js', 'public/pwa.js', 'public/route-utils.js', 'public/trasy-edit.js', 'public/app.js', 'public/planner.js',
  'public/planner-profile.js', 'public/routing.js', 'public/regiondata.js', 'public/fuel.js', 'public/issues.js', 'public/places-layer.js', 'public/thumb.js', 'public/exif-gps.js', 'public/trasy.js', 'public/trasy.css', 'public/osmpoints.js', 'public/route-alpha.js', 'public/roadsnap.js', 'public/chko.js', 'public/difficulty.js', 'public/img/dif-easy.png', 'public/img/dif-medium.png', 'public/img/dif-hard.png', 'public/img/uvod-mapa.jpg', 'public/img/uvod-foto.jpg', 'public/img/pm-logo-tmava.svg', 'public/grid-layer.js', 'public/route-numbers.js', 'public/netmap.js', 'public/uvod-mapa.js',
  'public/zavod.js', 'public/zavod.css', 'public/race-score.js', 'public/race-store.js', 'public/race-ride.js', 'public/race-atlas.js', 'public/race-atlas.css', 'public/race-flags.js', 'public/zavod-sprava.js', 'public/zavod-sprava.css', 'public/zavod-sprava.html',
  'public/rb-core.js', 'public/rb-planner.js', 'public/rb-ride.js', 'public/ride-stats.js', 'public/sound.js', 'public/settings.js', 'public/zoom.js', 'public/basemaps.js', 'public/map-menu.js', 'public/prechod.js', 'public/placesearch.js', 'public/gps.js', 'public/status.js', 'public/route-arrows.js', 'public/rider.js', 'public/errors.js',
  'public/img/pms-logo.png', 'public/img/gps-arrow.png', 'public/img/icon-locate.png',
  'public/img/icon-192.png', 'public/img/icon-512.png', 'public/img/cenduroff-logo.png'
];
const TILE_HOSTS = /(^|\.)tile\.openstreetmap\.org$|tile\.opentopomap\.org$|server\.arcgisonline\.com$|ags\.cuzk\.gov\.cz$/;
const CDN_HOSTS = /cdnjs\.cloudflare\.com$|fonts\.googleapis\.com$|fonts\.gstatic\.com$/;

self.addEventListener('install', e => {
  // jednotlivě (a bez pádu), ať jeden chybějící soubor nezastaví celou instalaci
  e.waitUntil(caches.open(APP_CACHE).then(c => Promise.all(CORE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => null)))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('cenduroff-app-') && k !== APP_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if(e.data === 'skipWaiting') self.skipWaiting(); });

function timeout(ms){ return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)); }

// stránky a skripty: síť → jinak uložená kopie (dotaz ?v=… se při hledání v cache ignoruje)
// v5.314: když uložená kopie není (nový soubor po vydání verze), na pomalou síť se čeká dál. Dřív se po 4 s vzdala,
// skript chyběl a celá stránka spadla („CendurPrechod is not defined“). Kopie se použije i při chybě serveru (5xx).
async function networkFirst(req){
  const cache = await caches.open(APP_CACHE);
  const net = fetch(req).then(res => { if(res && res.ok) cache.put(req, res.clone()).catch(() => {}); return res; });
  const saved = () => cache.match(req, { ignoreSearch: true });
  try{
    const res = await Promise.race([net, timeout(NET_TIMEOUT_MS)]);
    return res.status >= 500 ? (await saved()) || res : res;
  }catch(err){
    const hit = await saved();
    if(hit) return hit;
    try{ return await net; }
    catch(e){
      if(req.mode === 'navigate'){ const idx = await cache.match('index.html'); if(idx) return idx; }
      throw e;
    }
  }
}
// knihovny a písma: uložená kopie hned, na pozadí se obnoví
async function staleWhileRevalidate(req, cacheName){
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const net = fetch(req).then(res => { if(res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {}); return res; }).catch(() => null);
  return hit || (await net) || Response.error();
}
// dlaždice: uložená kopie, jinak síť (a uložit); občas promazat nejstarší
let tilePuts = 0;
async function tile(req){
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(req);
  if(hit) return hit;
  try{
    const res = await fetch(req);
    if(res && (res.ok || res.type === 'opaque')){
      cache.put(req, res.clone()).catch(() => {});
      if(++tilePuts % 200 === 0) trimTiles(cache);
    }
    return res;
  }catch(err){ return Response.error(); }
}
async function trimTiles(cache){
  const keys = await cache.keys();
  if(keys.length > TILE_MAX) await Promise.all(keys.slice(0, keys.length - TILE_MAX).map(k => cache.delete(k)));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin === self.location.origin){
    if(url.pathname.endsWith('/sw.js') || url.pathname.startsWith('/api/')) return;   // API se neukládá (ve zkušební kopii je na stejné adrese)
    if(url.pathname.endsWith('.mp4')) return;   // video jde rovnou ze sítě (přehrává se po částech)
    e.respondWith(networkFirst(req));
    return;
  }
  if(TILE_HOSTS.test(url.hostname)){ e.respondWith(tile(req)); return; }
  if(CDN_HOSTS.test(url.hostname)){ e.respondWith(staleWhileRevalidate(req, CDN_CACHE)); return; }
  // ostatní (API serveru, OpenStreetMap Overpass, BRouter…) jdou rovnou na síť
});
