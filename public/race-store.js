// ---------------------------------------------------------------
// CendurOFF Závod – stopa uložená v telefonu (IndexedDB), ať jízda přežije zavření stránky i výpadek signálu
//   ride = { key, raceId, userId, device, started, offset, finishedAt, finishSent, sent, pend:{from,to}, ended, race }
//   Každá poloha se uloží hned. Dávka k odeslání se nejdřív zapíše jako pend: při opakování se pošle přesně
//   tatáž pod stejným číslem, takže ji server nezapočítá dvakrát a žádná poloha nevypadne.
// ---------------------------------------------------------------
(function(){
  const BATCH = 1000;
  let dbP = null;
  function open(){
    return dbP || (dbP = new Promise((ok, no) => {
      const r = indexedDB.open('cenduroff-zavod', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('rides', { keyPath:'key' }); r.result.createObjectStore('pts', { autoIncrement:true }).createIndex('ride', 'ride'); };
      r.onsuccess = () => ok(r.result); r.onerror = () => { dbP = null; no(r.error); };
    }));
  }
  async function tx(stores, mode, fn){
    const db = await open();
    return new Promise((ok, no) => {
      const t = db.transaction(stores, mode); let out;
      t.oncomplete = () => ok(out && 'result' in out ? out.result : out); t.onerror = t.onabort = () => no(t.error || new Error('Úložiště telefonu neodpovídá.'));
      out = fn(t);
    });
  }
  const keyOf = (raceId, userId) => raceId + ':' + userId;
  const save = ride => tx(['rides'], 'readwrite', t => { t.objectStore('rides').put(ride); });
  const rides = () => tx(['rides'], 'readonly', t => t.objectStore('rides').getAll());
  const add = (key, p) => tx(['pts'], 'readwrite', t => t.objectStore('pts').add({ ride:key, p }));
  // [[pořadové číslo, poloha], …] od daného čísla
  function read(key, from, limit, to){
    return tx(['pts'], 'readonly', t => {
      const out = [], c = t.objectStore('pts').index('ride').openCursor(IDBKeyRange.only(key));
      c.onsuccess = () => {
        const x = c.result; if(!x) return;
        if(x.primaryKey < from){ x.continuePrimaryKey(key, from); return; }
        if((to && x.primaryKey > to) || out.length >= limit) return;
        out.push([x.primaryKey, x.value.p]); x.continue();
      };
      return out;
    });
  }
  const track = async key => (await read(key, 0, Infinity)).map(x => x[1]);
  function drop(key){
    return tx(['rides', 'pts'], 'readwrite', t => {
      t.objectStore('rides').delete(key);
      const c = t.objectStore('pts').index('ride').openKeyCursor(IDBKeyRange.only(key));
      c.onsuccess = () => { if(c.result){ t.objectStore('pts').delete(c.result.primaryKey); c.result.continue(); } };
    });
  }
  // další dávka k odeslání, nebo null
  async function next(ride){
    if(!ride.pend){
      const l = await read(ride.key, (ride.sent || 0) + 1, BATCH); if(!l.length) return null;
      ride.pend = { from:l[0][0], to:l[l.length - 1][0] }; await save(ride);
    }
    return { seq:ride.pend.from, points:(await read(ride.key, ride.pend.from, Infinity, ride.pend.to)).map(x => x[1]) };
  }
  async function sent(ride){ ride.sent = ride.pend.to; ride.pend = null; await save(ride); }
  window.CendurRaceStore = { keyOf, save, rides, add, track, drop, next, sent };
})();
