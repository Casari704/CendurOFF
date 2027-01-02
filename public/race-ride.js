// ---------------------------------------------------------------
// CendurOFF Závod – jádro jízdy bez vzhledu: stav závodu, záznam do telefonu, odesílání, splněné body, Hotovo.
// Používá ho stránka závodu (zavod.js) i jízda v Atlasu (race-atlas.js).
//   const R = CendurRaceRide.create({ raceId, onChange(), onHits(nová čísla, všechny), onEnd(proč), onReset(), toast(text, ms) })
//   await R.open() → 'ok' | 'login' | 'guest' (s volbou guest:true, jen prohlížení); při chybě vyhodí Error
// ---------------------------------------------------------------
(function(){
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const Store = window.CendurRaceStore, Score = window.CendurRaceScore;
  const MAX_ACC = 80, MIN_STEP = 8, FINE_STEP = 3;   // m – u bodů do 20 m se ukládá hustěji, jinak by otočka u bodu mohla chybět
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const km = v => (+v || 0).toFixed(1).replace('.', ',');
  const dur = s => Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(Math.floor(s) % 60).padStart(2, '0');

  // čas kola: 2:31, nad hodinu 1:02:31
  const lapTime = s => s >= 3600 ? dur(s) : Math.floor(s / 60) + ':' + String(Math.floor(s) % 60).padStart(2, '0');
  const diff = s => s ? (s < 0 ? '−' : '+') + (Math.abs(s) < 60 ? Math.abs(s) + ' s' : lapTime(Math.abs(s))) : '0 s';

  // chyba bez status = není signál
  async function api(url, body, method, ms){
    const o = { credentials:'include', headers:{}, method:method || (body ? 'POST' : 'GET') };
    if(body){ o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    if(t) o.headers.Authorization = 'Bearer ' + t;
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), ms || 30000); o.signal = ctl.signal;
    let res, data = null;
    try{ res = await fetch(API_URL + url, o); try{ data = await res.json(); }catch(e){} }
    catch(e){ throw new Error('Není signál, zkus to za chvíli.'); } finally{ clearTimeout(to); }
    if(!res.ok){ const e = new Error((data && data.error) || 'Něco se pokazilo.'); e.status = res.status; e.data = data || {}; throw e; }
    return data;
  }
  const running = r => !!(r && r.started && !r.finishedAt && !r.ended && !r.cancel);
  const metres = (a, b) => Math.hypot((a[1] - b[1]) * 111195, (a[2] - b[2]) * 111195 * Math.cos(a[1] * Math.PI / 180));

  function create(o){
    const raceId = o.raceId, S = { user:null, race:null, ride:null, serverRide:null, me:null, pts:[], hits:new Set(), est:{ km:0, percent:0 }, netBad:'' };
    const changed = () => { if(o.onChange) o.onChange(); };
    const orient = () => S.race.type === 'orientacni';
    const step = () => (S.race.points || []).some(p => p.radius < 20) ? FINE_STEP : MIN_STEP;
    let loopOf = null, loopIs = false;
    const loop = () => { const r = S.race && S.race.route_points || null; if(r !== loopOf){ loopOf = r; loopIs = !!r && Score.isLoop(r); } return loopIs; };   // trasa je okruh, počítají se kola
    const laps = () => (S.est.laps || []).slice(0, S.race.allow_repeat === false ? 1 : undefined).map(l => Math.round((l[1] - l[0]) / 1000));   // časy dojetých kol v s
    const now = () => Date.now() + (S.ride ? S.ride.offset || 0 : 0);   // čas serveru, hodiny telefonu můžou jít špatně
    const active = () => running(S.ride);
    let scoreAt = 0, gone = false;

    async function open(){
      const saved = await Store.rides().catch(() => []);
      // rozjetá jízda nečeká na slabý signál, za chvíli pokračuje z telefonu
      const mine = saved.find(r => r.raceId === raceId && !r.ended && (!r.finishSent || !r.finishedAt)), wait = running(mine) ? 6000 : 0;
      try{ S.user = await api('/api/auth/me', null, null, wait); }
      catch(e){
        if(!mine){ if(e.status !== 401) throw e; if(!o.guest) return 'login'; await load(); return 'guest'; }
        S.ride = mine; S.race = mine.race; S.netBad = e.status === 401 ? 'login' : 'off';
      }
      if(S.user) S.ride = saved.find(r => r.key === Store.keyOf(raceId, S.user.id)) || null;
      await load(wait);
      return 'ok';
    }
    async function load(wait){
      if(S.user || !S.ride) try{
        S.race = await api('/api/races/' + raceId, null, null, wait);
        if(S.race.joined){ S.me = await api('/api/races/' + raceId + '/me', null, null, wait); S.serverRide = S.me.ride; } else { S.me = null; S.serverRide = null; }
        const ride = S.ride, sr = S.serverRide;
        if(ride && S.me){
          if(!sr && ride.started){ await Store.drop(ride.key); S.ride = null; }             // admin jízdu vynuloval
          else if(sr && !ride.started && sr.device !== ride.device){ await Store.drop(ride.key); S.ride = null; }   // start dalšího pokusu k serveru nedošel
          else if(sr && sr.device !== ride.device) ride.ended = true;                        // jede se na jiném telefonu
          else if(sr){
            if(ride.finishSent && !sr.finished){ ride.finishedAt = null; ride.finishSent = false; }   // admin vrátil jezdce na trasu
            ride.started = sr.started; ride.ended = S.race.state !== 'open'; if(S.race.points || S.race.route_points) ride.race = S.race; await Store.save(ride);
          }
        }
        S.netBad = '';
      }catch(e){
        if(e.status || !S.ride) throw e;
        S.race = S.ride.race; S.netBad = 'off';
      }
      if(S.ride && S.ride.cancel) S.serverRide = null;                                         // odstoupil, jen to ještě neodešlo
      else if(S.ride && S.ride.started && !S.pts.length && !(S.me && S.ride.finishSent)){   // odeslaná jízda se bere ze serveru: počítá se nejlepší pokus
        S.pts = await Store.track(S.ride.key); rescore(true); }
      serverHits();
      changed();
      if(S.ride) send();
    }
    // body rozjeté jízdy, jinak body pokusu, který se počítá
    function serverHits(){ const l = S.me && (S.me.currentHits || (!active() && !(S.ride && S.ride.cancel) && S.me.result && S.me.result.hits)); if(l) l.forEach(n => S.hits.add(n)); }
    async function refresh(){
      S.race = await api('/api/races/' + raceId);
      if(S.race.joined){ S.me = await api('/api/races/' + raceId + '/me'); S.serverRide = S.me.ride; if(!active()) S.hits.clear(); serverHits(); }
      changed();
    }

    // ---------- záznam ----------
    function fix(pos){
      const c = pos.coords; if(!active() || c.accuracy > MAX_ACC) return false;
      const p = [now(), +c.latitude.toFixed(6), +c.longitude.toFixed(6), Math.round(c.accuracy)], last = S.pts[S.pts.length - 1];
      if(last && metres(last, p) < step() && p[0] - last[0] < 60000) return false;
      S.pts.push(p);
      Store.add(S.ride.key, p).catch(() => o.toast('Telefon nemá místo na uložení jízdy. Uvolni paměť.', 9000));
      if(orient()) newHits(Score.score(last ? [last, p] : [p], { points:S.race.points }).hits.map(h => h[0]));
      rescore(); return true;
    }
    function newHits(list){
      const fresh = list.filter(n => !S.hits.has(n)); if(!fresh.length) return;
      fresh.forEach(n => S.hits.add(n)); if(o.onHits) o.onHits(fresh, S.hits.size === S.race.points.length);
    }
    // odhad z celé stopy; u dlouhé jízdy se počítá řidčeji, ať telefon nebrzdí
    function rescore(force){
      const t = Date.now(); if(!force && t < scoreAt) return;
      S.est = Score.score(S.pts, { points:S.race.points, route:S.race.route_points, min_percent:S.race.min_percent }); S.est.hits.forEach(h => S.hits.add(h[0]));
      scoreAt = Date.now() + Math.max(3000, (Date.now() - t) * 30);
    }
    async function begin(takeover){
      const key = Store.keyOf(raceId, S.user.id);
      // označení telefonu se uloží dřív, než odejde Start: když se odpověď ztratí, další pokus pokračuje ve stejné jízdě
      const again = !takeover && !!(S.serverRide && S.serverRide.finished);
      if(S.ride && (S.ride.cancel || (S.ride.finishedAt && !S.ride.finishSent))){ await send(); if(S.ride && (S.ride.cancel || !S.ride.finishSent)) throw new Error('Nejdřív musím odeslat předchozí jízdu a není signál. Zkus to za chvíli.'); }
      if(!S.ride || takeover || S.ride.started){ await send(); await Store.drop(key); S.ride = { key, raceId, userId:S.user.id, device:crypto.randomUUID(), started:null, offset:0, sent:0, pend:null, race:S.race }; await Store.save(S.ride); S.pts = []; }
      const r = await api('/api/races/' + raceId + '/start', { device:S.ride.device, rules:true, location:true, takeover:!!takeover, again });
      Object.assign(S.ride, { started:r.ride.started, offset:r.now - Date.now(), race:S.race }); S.serverRide = r.ride; await Store.save(S.ride);
      try{ navigator.storage && navigator.storage.persist && navigator.storage.persist(); }catch(e){}
      S.hits = new Set(takeover && S.me && S.me.currentHits || []); S.est = { km:0, percent:0 }; changed();
    }
    // odstoupení: jízda zmizí z telefonu i ze serveru; bez signálu se to dokončí později samo
    async function cancel(){ S.ride.cancel = true; await Store.save(S.ride); S.pts = []; S.hits.clear(); S.est = { km:0, percent:0 }; S.serverRide = null; changed(); await send(); }
    async function finish(){ S.ride.finishedAt = now(); await Store.save(S.ride); changed(); await send(); }

    // ---------- odeslání: nejdřív všechny dávky, teprve potom Hotovo ----------
    let chain = Promise.resolve(), queued = 0;
    function send(){ if(queued > 1) return chain; queued++; chain = chain.then(sendAll).catch(() => {}).then(() => { queued--; }); return chain; }
    async function sendAll(){
      const ride = S.ride; if(gone || !ride || !ride.started) return;
      try{
        if(ride.cancel){ await api('/api/races/' + raceId + '/cancel', { device:ride.device }); await Store.drop(ride.key); if(S.ride === ride) S.ride = null; S.netBad = ''; await refresh().catch(() => {}); return; }
        for(let b; !ride.cancel && (b = await Store.next(ride));){
          const r = await api('/api/races/' + raceId + '/track', { device:ride.device, seq:b.seq, points:b.points });
          await Store.sent(ride);
          if(r.moved && active()){ await end('Jízda pokračuje na jiném telefonu.'); break; }
          if(r.finished && active()){ await end('Jízda už je dokončená.'); break; }
          if(r.state !== 'open' && active()) await end('Pořadatel závod ukončil.');
        }
        if(ride.finishedAt && !ride.finishSent){ await api('/api/races/' + raceId + '/finish', { t:ride.finishedAt, device:ride.device }); ride.finishSent = true; await Store.save(ride); await refresh().catch(() => {}); }
        S.netBad = '';
      }catch(e){
        if(e.status === 409 && e.data.noRide){ await Store.drop(ride.key); S.ride = null; S.pts = []; S.hits.clear(); gone = true; if(o.onReset) o.onReset(); }
        else if(e.status === 409){ if(!ride.ended) await end(e.message); }
        else S.netBad = e.status === 401 ? 'login' : 'off';
      }
      changed();
    }
    async function end(why){ const was = active(); S.ride.ended = true; await Store.save(S.ride).catch(() => {}); if(was && o.onEnd) o.onEnd(why); await refresh().catch(() => {}); }

    return { S, open, load, refresh, fix, begin, finish, cancel, send, active, orient, loop, laps, now };
  }
  // rozjetá jízda uložená v tomto telefonu
  async function current(userId){ return (await Store.rides().catch(() => [])).find(r => running(r) && (!userId || r.userId === userId)) || null; }
  window.CendurRaceRide = { create, current, api, esc, km, dur, lapTime, diff };
})();
