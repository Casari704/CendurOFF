(function(){
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function toast(msg, ms){ const t = $('toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast._h); toast._h = setTimeout(() => { t.style.display = 'none'; }, ms || 3200); }
  async function api(url, options){
    const o = Object.assign({ credentials:'include' }, options);
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    if(t) o.headers = Object.assign({}, o.headers, { Authorization:'Bearer ' + t });
    const res = await fetch(API_URL + url, o);
    let data = null; try{ data = await res.json(); }catch(e){}
    if(!res.ok) throw new Error((data && data.error) || 'Něco se pokazilo.');
    return data;
  }
  const fmtDate = d => d ? new Date(d).toLocaleString('cs-CZ', { day:'numeric', month:'numeric', year:'numeric', hour:'2-digit', minute:'2-digit' }) : '—';
  const fmtKm = v => (+v || 0).toFixed(1).replace('.', ',');

  // ---------- v5.142: jednorázové doplnění náhledů starých fotek (malé JPEG ~20 kB do seznamu tras) ----------
  let thRunning = false;
  document.addEventListener('click', async ev => {
    if(!ev.target || ev.target.id !== 'a-th-run' || thRunning) return;
    const info = $('a-th-info'), btn = ev.target; thRunning = true; btn.disabled = true;
    let done = 0, failed = 0;
    try{
      for(let round = 0; round < 40; round++){
        const m = await api('/api/admin/photos/missing-thumbs');
        if(!m.items.length) break;
        info.textContent = 'Doplňuji… hotovo ' + done + ', zbývá ' + m.left;
        const byRoute = {};
        m.items.forEach(p => { (byRoute[p.route_id] = byRoute[p.route_id] || []).push(p.id); });
        let progress = 0;
        for(const rid of Object.keys(byRoute)){
          let detail = null; try{ detail = await api('/api/routes/' + rid); }catch(e){}
          const photos = (detail && detail.photos) || [];
          for(const pid of byRoute[rid]){
            const ph = photos.find(x => x.id === pid);
            try{
              if(!ph) throw new Error('chybí');
              const blob = await (await fetch(ph.data_url)).blob();
              await api('/api/photos/' + pid + '/thumb', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ data: await CendurThumb.make(blob) }) });
              done++; progress++;
            }catch(e){ failed++; }
          }
          info.textContent = 'Doplňuji… hotovo ' + done + (failed ? ', nepodařilo se ' + failed : '');
        }
        if(!progress) break;   // zbylé fotky nejdou zpracovat (smazané, poškozené) – nezačínat dokola
      }
      info.textContent = 'Hotovo: ' + done + ' náhledů' + (failed ? ', nepodařilo se ' + failed + ' (poškozené nebo smazané fotky)' : '') + '.';
    }catch(e){ info.textContent = 'Chyba: ' + e.message; }
    thRunning = false; btn.disabled = false;
  });

  // ---------- statistiky ----------
  let stats = [], sortK = 'rides_30d', sortDesc = true, openId = null;
  function renderStats(){
    const tb = $('a-stats').querySelector('tbody');
    const rows = stats.slice().sort((a, b) => {
      let x = a[sortK], y = b[sortK];
      if(sortK === 'name' || sortK === 'owner_display'){ x = String(x || ''); y = String(y || ''); return sortDesc ? y.localeCompare(x, 'cs') : x.localeCompare(y, 'cs'); }
      if(sortK === 'last_ride'){ x = x ? new Date(x).getTime() : 0; y = y ? new Date(y).getTime() : 0; }
      return sortDesc ? (y - x) : (x - y);
    });
    tb.innerHTML = rows.length ? rows.map(r => '<tr class="row" data-id="' + r.route_id + '"><td class="name">' + esc(r.name) + (r.deleted ? '<span class="a-deleted">v archivu</span>' : '') + '</td>' +
      '<td>' + esc(r.owner_display || '—') + '</td>' +
      '<td class="num">' + fmtKm(r.distance_km) + '</td><td class="num big">' + r.rides_30d + '</td><td class="num big">' + r.rides_total + '</td>' +
      '<td class="num">' + r.riders + '</td><td>' + (r.last_ride ? fmtDate(r.last_ride) : '—') + '</td></tr>' +
      (openId === r.route_id ? '<tr class="det"><td colspan="7" id="a-det">Načítám…</td></tr>' : '')).join('')
      : '<tr><td colspan="7" class="a-empty">Zatím žádné trasy.</td></tr>';
    tb.querySelectorAll('tr.row').forEach(tr => tr.addEventListener('click', () => {
      const id = Number(tr.dataset.id); openId = openId === id ? null : id; renderStats(); if(openId) loadRiders(openId);
    }));
    $('a-stats').querySelectorAll('th').forEach(th => { th.textContent = th.textContent.replace(/ [▲▼]$/, '') + (th.dataset.k === sortK ? (sortDesc ? ' ▼' : ' ▲') : ''); });
  }
  async function loadRiders(id){
    try{
      const st = await api('/api/admin/stats/' + id);
      const el = $('a-det'); if(!el || openId !== id) return;
      el.innerHTML = '<button class="a-btn" type="button" id="a-det-gpx" style="float:right">⬇ Stáhnout GPX</button>' + (st.riders_list.length
        ? '<b>Kdo trasu projel:</b><ul class="a-riders">' + st.riders_list.map(u => '<li><b>' + esc(u.display_name) + '</b> – ' + u.rides + '× (naposledy ' + fmtDate(u.last_ride) + ')</li>').join('') + '</ul>'
        : 'Trasu zatím nikdo neprojel.');
      $('a-det-gpx').addEventListener('click', e => { e.stopPropagation(); downloadGpx('/api/admin/routes/' + id + '/points'); });
      // v5.117: ruční přiřazení / odebrání projetí
      const rl = st.rides_list || [];
      const mg = document.createElement('div'); mg.className = 'a-owner a-rides';
      mg.innerHTML = '<div style="width:100%"><b>Projetí – ruční úprava</b></div>' +
        '<label>Člen: <select id="a-rd-user">' + users.filter(u => u.is_approved).map(u => '<option value="' + u.id + '">' + esc(u.display_name) + ' (' + esc(u.username) + ')</option>').join('') + '</select></label> ' +
        '<label>Datum: <input type="date" id="a-rd-date" max="' + new Date().toISOString().slice(0, 10) + '" style="font:inherit;padding:5px;border:1px solid #bbb;border-radius:5px"></label> ' +
        '<button class="a-btn go" type="button" id="a-rd-add">Přidat projetí</button>' +
        (rl.length ? '<ul class="a-riders" style="width:100%;margin:6px 0 0;list-style:none;padding:0">' + rl.map(x => '<li style="display:flex;gap:8px;align-items:center;padding:3px 0;border-top:1px solid #eee"><span style="flex:1"><b>' + esc(x.display_name) + '</b> · ' + fmtDate(x.created_at) + (x.source === 'manual' ? ' · ručně' : '') + '</span><button class="a-btn red" type="button" data-rd="' + x.id + '">Odebrat</button></li>').join('') + '</ul>' : '');
      el.appendChild(mg);
      mg.addEventListener('click', e => e.stopPropagation());
      $('a-rd-add').addEventListener('click', async () => {
        const sel = $('a-rd-user'); const name = sel.options[sel.selectedIndex].text, date = $('a-rd-date').value;
        try{ await api('/api/admin/routes/' + id + '/rides', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ userId: Number(sel.value), date }) });
          toast('Projetí přidáno: ' + name); const s2 = await api('/api/admin/stats'); stats = s2; renderStats(); loadRiders(id); }
        catch(x){ toast(x.message); }
      });
      mg.querySelectorAll('button[data-rd]').forEach(b => b.addEventListener('click', async () => {
        if(!confirm('Odebrat toto projetí?')) return;
        try{ await api('/api/admin/rides/' + b.dataset.rd, { method:'DELETE' });
          toast('Projetí odebráno.'); const s2 = await api('/api/admin/stats'); stats = s2; renderStats(); loadRiders(id); }
        catch(x){ toast(x.message); }
      }));
      // v4.5: změna vlastníka trasy
      const r0 = stats.find(x => x.route_id === id);
      const own = document.createElement('div'); own.className = 'a-owner';
      own.innerHTML = '<label>Vlastník trasy: <select id="a-own-sel">' + users.filter(u => u.is_approved).map(u => '<option value="' + u.id + '"' + (r0 && u.id === r0.owner_id ? ' selected' : '') + '>' + esc(u.display_name) + ' (' + esc(u.username) + ')</option>').join('') + '</select></label> <button class="a-btn" type="button" id="a-own-save">Změnit vlastníka</button>';
      el.appendChild(own);
      own.addEventListener('click', e => e.stopPropagation());
      $('a-own-save').addEventListener('click', async () => {
        const sel = $('a-own-sel'); const name = sel.options[sel.selectedIndex].text;
        if(r0 && Number(sel.value) === r0.owner_id) return toast('To už je vlastník.');
        if(!confirm('Převést trasu „' + (r0 ? r0.name : id) + '“ na uživatele ' + name + '?')) return;
        try{ const x = await api('/api/admin/routes/' + id + '/owner', { method:'PATCH', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ ownerId: Number(sel.value) }) });
          if(r0){ r0.owner_id = x.owner_id; r0.owner_display = x.owner_display; } renderStats(); loadRiders(id); toast('Vlastník změněn: ' + x.owner_display); }
        catch(x){ toast(x.message); }
      });
    }catch(e){ const el = $('a-det'); if(el) el.textContent = e.message; }
  }
  $('a-stats').querySelectorAll('th').forEach(th => th.addEventListener('click', () => {
    const k = th.dataset.k; if(sortK === k) sortDesc = !sortDesc; else { sortK = k; sortDesc = k !== 'name'; } renderStats();
  }));

  // ---------- archiv ----------
  let arch = [];
  function renderArch(){
    const tb = $('a-arch').querySelector('tbody');
    tb.innerHTML = arch.length ? arch.map(r => '<tr data-id="' + r.id + '"><td class="name">' + esc(r.name) + '</td><td class="num">' + fmtKm(r.distance_km) + '</td>' +
      '<td>' + esc(r.owner_display) + '</td><td>' + esc(r.deleted_by_display || '—') + '</td><td>' + fmtDate(r.deleted_at) + '</td>' +
      '<td><button class="a-btn" data-a="gpx" type="button">⬇ GPX</button><button class="a-btn go" data-a="restore" type="button">Obnovit</button><button class="a-btn red" data-a="del" type="button">Smazat natrvalo</button></td></tr>').join('')
      : '<tr><td colspan="6" class="a-empty">Archiv je prázdný – žádná smazaná trasa.</td></tr>';
    tb.querySelectorAll('button[data-a]').forEach(b => b.addEventListener('click', () => archAction(Number(b.closest('tr').dataset.id), b.dataset.a)));
  }
  function gpxText(name, points){
    const x = s => String(s || '').replace(/[<>&"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
    const pts = points.map(p => '      <trkpt lat="' + p[0] + '" lon="' + p[1] + '">' + (p[2] != null ? '<ele>' + p[2] + '</ele>' : '') + '</trkpt>').join('\n');
    return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="CendurOFF" xmlns="http://www.topografix.com/GPX/1/1">\n  <trk><name>' + x(name) + '</name><trkseg>\n' + pts + '\n  </trkseg></trk>\n</gpx>\n';
  }
  // ---------- v4.16: záloha a obnova databáze ----------
  const bakCounts = c => Object.entries(c || {}).filter(([k, n]) => n).map(([k, n]) => k + ' ' + n).join(' · ');
  $('a-bak-dl').addEventListener('click', async () => {
    const b = $('a-bak-dl'); b.disabled = true; $('a-bak-msg').textContent = 'Připravuji zálohu…';
    try{
      let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
      const res = await fetch(API_URL + '/api/admin/backup', { credentials:'include', headers: t ? { Authorization:'Bearer ' + t } : {} });
      if(!res.ok){ let d = null; try{ d = await res.json(); }catch(e){} throw new Error((d && d.error) || 'Zálohu se nepodařilo stáhnout.'); }
      const blob = await res.blob();
      const m = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
      const name = m ? m[1] : 'cenduroff-zaloha.zip';
      const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = name;
      document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 4000);
      let counts = null; try{ counts = JSON.parse(decodeURIComponent(res.headers.get('X-Backup-Counts') || '')); }catch(e){}
      $('a-bak-msg').textContent = '✔ Záloha ' + name + ' (' + (blob.size < 1048576 ? Math.max(1, Math.round(blob.size / 1024)) + ' kB' : (blob.size / 1048576).toFixed(1).replace('.', ',') + ' MB') + ') uložena do Stažených. ' + (counts ? 'Obsah: ' + bakCounts(counts) : '');
    }catch(e){ $('a-bak-msg').textContent = '✖ ' + e.message; }
    finally{ b.disabled = false; }
  });
  $('a-bak-up').addEventListener('click', () => { $('a-bak-file').value = ''; $('a-bak-file').click(); });
  $('a-bak-file').addEventListener('change', () => {
    const f = $('a-bak-file').files[0]; if(!f) return;
    CendurHeader.ask({
      title: 'Obnovit databázi ze zálohy?',
      msg: 'Soubor ' + f.name + ' přepíše VŠECHNO, co je teď v databázi (uživatele, trasy, fotky, roadbooky…). Co přibylo po vytvoření zálohy, zmizí. Pokračovat?',
      no: { label:'Zrušit' },
      yes: { label:'Obnovit', fn: async () => {
        $('a-bak-msg').textContent = 'Obnovuji… (nezavírej stránku)';
        try{
          let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
          const res = await fetch(API_URL + '/api/admin/restore?confirm=OBNOVIT', { method:'POST', credentials:'include',
            headers: Object.assign({ 'Content-Type':'application/octet-stream' }, t ? { Authorization:'Bearer ' + t } : {}), body: f });
          let d = null; try{ d = await res.json(); }catch(e){}
          if(!res.ok) throw new Error((d && d.error) || 'Obnova selhala.');
          $('a-bak-msg').textContent = '✔ Obnoveno ze zálohy z ' + fmtDate(d.created) + '. ' + bakCounts(d.counts) + (d.skipped && d.skipped.length ? ' · přeskočeno: ' + d.skipped.join(', ') : '');
          try{ await loadAll(); }catch(e){}
        }catch(e){ $('a-bak-msg').textContent = '✖ ' + e.message; }
      } }
    });
  });

  async function downloadGpx(url){
    try{
      const d = await api(url);
      const blob = new Blob([gpxText(d.name, d.points)], { type:'application/gpx+xml' });
      const link = document.createElement('a'); link.href = URL.createObjectURL(blob);
      link.download = (d.name || 'trasa').replace(/[\\/:*?"<>|]+/g, '_') + '.gpx'; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    }catch(e){ toast(e.message, 5000); }
  }
  async function archAction(id, a){
    const r = arch.find(x => x.id === id); if(!r) return;
    try{
      if(a === 'gpx'){
        await downloadGpx('/api/admin/archive/' + id);
      } else if(a === 'restore'){
        if(!confirm('Obnovit trasu „' + r.name + '“? Znovu se objeví v Atlasu.')) return;
        await api('/api/admin/archive/' + id + '/restore', { method:'POST' }); toast('Trasa obnovena.'); await loadAll();
      } else if(a === 'del'){
        if(!confirm('Smazat trasu „' + r.name + '“ NATRVALO? Smažou se i fotky, hodnocení, recenze, roadbook a projetí. Nejde to vrátit.')) return;
        await api('/api/admin/archive/' + id, { method:'DELETE' }); toast('Trasa smazána natrvalo.'); await loadAll();
      }
    }catch(e){ toast(e.message, 5000); }
  }

  // ---------- uživatelé ----------
  function ago(d){
    if(!d) return '—';
    const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
    const rel = m < 15 ? 'teď' : m < 60 ? 'před ' + m + ' min' : m < 1440 ? 'před ' + Math.round(m / 60) + ' h' : 'před ' + Math.round(m / 1440) + ' d';
    return fmtDate(d) + ' <small style="color:#777">(' + rel + ')</small>';
  }
  let users = [], me = null;
  // v4.23: řazení uživatelů klepnutím na záhlaví (stejně jako u tras)
  let uSortK = null, uSortDesc = true, uSortTh = -1;
  let ptsMap = {}, ptsId = null;   // v5.23: body a sloty členů (jen admin)
  const uVal = (u, k) => {
    const R = window.CendurRider, st = u.stats || {};
    if(k === 'km') return +st.km || 0;
    if(k === 'pts') return (ptsMap[u.id] || {}).balance || 0;
    if(k === 'slots') return (ptsMap[u.id] || {}).extra_slots || 0;
    if(k === 'badges') return R && u.stats ? R.achievements(st, u.earned).filter(a => a.got).length : 0;
    if(/_at$/.test(k)) return u[k] ? new Date(u[k]).getTime() : 0;
    return u[k];
  };
  const openIds = new Set();
  const ROLE_NAMES = { user:'Uživatel', moderator:'Moderátor', admin:'Admin' };
  const isAdminMe = () => !!(me && me.role === 'admin');
  // roli mění jen admin (kromě sebe)
  function roleSelect(u){
    const cur = ROLE_NAMES[u.role] ? u.role : 'user';
    const canChange = isAdminMe();
    const opts = ['user', 'moderator', 'admin'];
    if(!canChange) return '<span class="a-role-fixed">' + ROLE_NAMES[cur] + '</span>';
    return '<label class="a-role">Role <select data-role="' + u.id + '">' + opts.map(r => '<option value="' + r + '"' + (r === cur ? ' selected' : '') + '>' + ROLE_NAMES[r] + '</option>').join('') + '</select></label>';
  }
  function ptsCells(u){
    const p = ptsMap[u.id];
    if(!p) return '<td class="num">—</td><td class="num">—</td>';
    return '<td class="num">' + p.balance + '</td><td class="num">' + p.extra_slots + '</td>';
  }
  function ptsRow(u){
    const p = ptsMap[u.id] || { balance: 0, extra_slots: 0 };
    return '<tr class="det a-remove"><td colspan="14"><div class="a-remove-in"><b>Body: ' + esc(u.display_name) + '</b> · zůstatek ' + (p.balance + ' b.') + ' · extra sloty ' + p.extra_slots +
      '<p class="pt-line"><input type="number" id="pt-amt" placeholder="+ / − body" > <input type="text" id="pt-note" placeholder="Poznámka" maxlength="200" > ' +
      '<button class="a-btn green" type="button" data-pt-adjust="' + u.id + '">Upravit body</button> <button class="a-btn" type="button" data-pt-zero="' + u.id + '">Vynulovat</button> <button class="a-btn" type="button" data-pt-quick="' + u.id + '|500|Nákup trika">+ Triko 500</button> <button class="a-btn" type="button" data-pt-quick="' + u.id + '|100|Nákup samolepky">+ Samolepka 100</button></p>' +
      '<p class="pt-line">Extra sloty soukromých tras: <input type="number" id="pt-slots" min="0" value="' + p.extra_slots + '" > <button class="a-btn" type="button" data-pt-slots="' + u.id + '">Uložit sloty</button></p>' +
      '<div id="pt-hist" class="a-note">Načítám historii…</div><button class="a-btn" type="button" data-pt-close="1">Zavřít</button></div></td></tr>';
  }
  async function loadPtsMap(){
    if(!isAdminMe()) return;
    try{ const l = await api('/api/admin/points/users'); ptsMap = {}; l.forEach(x => { ptsMap[x.id] = x; }); }catch(e){}
  }
  async function loadPtsHist(id){
    try{
      const h = await api('/api/admin/points/users/' + id);
      const el = $('pt-hist'); if(!el) return;
      el.textContent = h.length ? h.slice(0, 15).map(x => (x.amount > 0 ? '+' : '') + x.amount + ' b. · ' + (x.note || x.source) + ' · ' + new Date(x.created_at).toLocaleDateString('cs-CZ')).join('\n') : 'Zatím žádné pohyby.';
      el.style.whiteSpace = 'pre-line';
    }catch(e){}
  }
  async function ptsSend(id, body){
    try{ await api('/api/admin/points/users/' + id + '/adjust', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) }); toast('Body upraveny.'); await loadPtsMap(); renderUsers(users); loadPtsHist(id); }catch(e){ toast(e.message); }
  }
  $('a-users').addEventListener('click', async ev => {
    const pb = ev.target.closest('[data-ptsrow]'), pa = ev.target.closest('[data-pt-adjust]'), pq = ev.target.closest('[data-pt-quick]'), ps = ev.target.closest('[data-pt-slots]'), pc = ev.target.closest('[data-pt-close]'), pz = ev.target.closest('[data-pt-zero]');
    if(pb){ const id = Number(pb.dataset.ptsrow); ptsId = ptsId === id ? null : id; resetId = null; removeId = null; await loadPtsMap(); renderUsers(users); if(ptsId) loadPtsHist(ptsId); return; }
    if(pc){ ptsId = null; renderUsers(users); return; }
    if(pa){ const amt = Number($('pt-amt').value); if(!amt){ toast('Zadej počet bodů (+ nebo −).'); return; } ptsSend(Number(pa.dataset.ptAdjust), { amount: amt, note: $('pt-note').value }); return; }
    if(pz){ const id = Number(pz.dataset.ptZero), bal = Number((ptsMap[id] || {}).balance) || 0; if(!bal){ toast('Zůstatek je už nula.'); return; } ptsSend(id, { amount: -bal, note: $('pt-note').value || 'Vynulováno adminem' }); return; }
    if(pq){ const [id, amt, note] = pq.dataset.ptQuick.split('|'); ptsSend(Number(id), { amount: Number(amt), note }); return; }
    if(ps){ const id = Number(ps.dataset.ptSlots);
      try{ await api('/api/admin/points/users/' + id + '/slots', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ extra: Number($('pt-slots').value) }) }); toast('Sloty uloženy.'); await loadPtsMap(); renderUsers(users); loadPtsHist(id); }catch(e){ toast(e.message); } }
  });
  function renderUsers(list){
    users = list;
    const R = window.CendurRider;
    const tb = $('a-users').querySelector('tbody');
    if(uSortK){
      const k = uSortK;
      users = users.slice().sort((a, b) => {
        let x = uVal(a, k), y = uVal(b, k);
        if(k === 'display_name' || k === 'username'){ x = String(x || ''); y = String(y || ''); return uSortDesc ? y.localeCompare(x, 'cs') : x.localeCompare(y, 'cs'); }
        return uSortDesc ? ((+y || 0) - (+x || 0)) : ((+x || 0) - (+y || 0));
      });
    }
    $('a-users').querySelectorAll('th[data-k]').forEach((th, i) => { th.textContent = th.textContent.replace(/ [▲▼]$/, '') + (i === uSortTh ? (uSortDesc ? ' ▼' : ' ▲') : ''); });
    const pending = users.filter(u => !u.is_approved).length;
    $('a-pending').textContent = pending ? '⏳ ' + pending + (pending === 1 ? ' registrace čeká' : pending < 5 ? ' registrace čekají' : ' registrací čeká') + ' na schválení' : '';
    const resets = users.filter(u => u.reset_requested_at).length;
    if(resets) $('a-pending').textContent += (pending ? ' · ' : '') + '🔑 ' + resets + (resets === 1 ? ' žádost o reset hesla' : resets < 5 ? ' žádosti o reset hesla' : ' žádostí o reset hesla');
    $('a-pending').hidden = !pending && !resets;
    tb.innerHTML = users.length ? users.map(u => {
      const st = u.stats || {}; const b = R ? R.badgeFor(st.km) : null;
      const ach = R && u.stats ? R.achievements(st, u.earned).filter(a => a.got) : [];
      return '<tr data-uid="' + u.id + '" class="' + (u.is_approved ? '' : 'a-pend ') + (openIds.has(u.id) ? 'open' : '') + '"><td class="name">' + esc(u.display_name) + (u.role !== 'user' && ROLE_NAMES[u.role] ? ' <small>(' + ROLE_NAMES[u.role].toLowerCase() + ')</small>' : '') + (u.is_approved ? '' : ' <span class="a-deleted">čeká na schválení</span>') + (u.reset_requested_at ? ' <span class="a-deleted" title="' + esc(fmtDate(u.reset_requested_at)) + '">žádá reset hesla</span>' : '') + (u.must_change_password ? ' <small>(dočasné heslo)</small>' : '') + '</td>' +
      '<td class="wrapc">' + esc(u.username) + '</td>' +
      '<td>' + (b ? b.icon + ' ' + esc(b.name) : '—') + '</td><td class="num">' + (u.stats ? R.fmtKm(st.km).replace(' km', '') : '—') + '</td><td class="num">' + u.routes + '</td><td class="num">' + u.rides + '</td>' +
      '<td class="a-ach">' + (ach.length ? ach.map(a => '<span title="' + esc(a.name) + '">' + a.icon + '</span>').join('') : '—') + '</td>' +
      ptsCells(u) +
      '<td class="wrapc">' + ago(u.last_seen_at) + '</td><td class="num big">' + u.logins_30d + '</td><td class="num big">' + u.logins_total + '</td>' +
      '<td class="wrapc">' + fmtDate(u.created_at) + '</td>' +
      '<td class="acts">' + (u.is_approved ? (me && u.id !== me.id ? roleSelect(u) + (isAdminMe() ? '<button class="a-btn" type="button" data-ptsrow="' + u.id + '">Body</button><button class="a-btn" type="button" data-reset="' + u.id + '">Resetovat heslo</button><button class="a-btn red" type="button" data-remove="' + u.id + '">Smazat účet</button>' : '') : (isAdminMe() && me ? '<button class="a-btn" type="button" data-ptsrow="' + u.id + '">Body</button>' : '')) : '<button class="a-btn green" type="button" data-approve="' + u.id + '">✓ Schválit</button><button class="a-btn red" type="button" data-reject="' + u.id + '">Zamítnout</button>') + '</td></tr>' +
      (removeId === u.id ? removeRow(u) : '') + (resetId === u.id ? resetRow(u) : '') + (ptsId === u.id ? ptsRow(u) : '');
    }).join('')
      : '<tr><td colspan="14" class="a-empty">Žádní uživatelé.</td></tr>';
    const heads = Array.from($('a-users').querySelectorAll('thead th')).map(th => th.textContent.replace(/ [▲▼]$/, ''));
    tb.querySelectorAll('tr[data-uid] td').forEach(td => { const l = heads[td.cellIndex]; if(l && td.cellIndex > 0 && td.cellIndex < heads.length - 1) td.dataset.l = l; });
  }
  $('a-users').addEventListener('click', ev => {
    if(!window.matchMedia('(max-width:700px)').matches) return;
    const td = ev.target.closest('td.name'); if(!td) return;
    const tr = td.parentNode, id = Number(tr.dataset.uid);
    if(openIds.has(id)) openIds.delete(id); else openIds.add(id);
    tr.classList.toggle('open');
  });
  $('a-users').querySelectorAll('th[data-k]').forEach((th, i) => th.addEventListener('click', () => {
    const k = th.dataset.k; if(uSortTh === i) uSortDesc = !uSortDesc; else { uSortK = k; uSortTh = i; uSortDesc = !(k === 'display_name' || k === 'username'); } renderUsers(users);
  }));
  // v4.5.2: smazání účtu – trasy se nejdřív převedou na jiný účet (třeba „archiv“)
  let resetId = null, resetShown = null;   // v4.60: reset hesla
  function resetRow(u){
    if(resetShown && resetShown.id === u.id){
      return '<tr class="det a-remove"><td colspan="14"><div class="a-remove-in"><b>Dočasné heslo pro ' + esc(u.display_name) + '</b>' +
        '<p style="font-size:var(--fs-xl);letter-spacing:.08em;font-family:monospace;user-select:all;margin:6px 0">' + esc(resetShown.password) + '</p>' +
        '<p class="a-note">Ukáže se jen teď. Pošli ho uživateli (' + esc(u.username) + '); po přihlášení si musí nastavit vlastní heslo.</p>' +
        '<button class="a-btn go" type="button" data-reset-copy="1">Zkopírovat</button><button class="a-btn" type="button" data-reset-close="1">Hotovo</button></div></td></tr>';
    }
    return '<tr class="det a-remove"><td colspan="14"><div class="a-remove-in"><b>Resetovat heslo: ' + esc(u.display_name) + ' (' + esc(u.username) + ')</b>' +
      '<p>Vytvoří se dočasné heslo a stávající přestane platit. Uživatel si po přihlášení musí zvolit nové.</p>' +
      '<button class="a-btn red" type="button" data-reset-ok="' + u.id + '">Vytvořit dočasné heslo</button><button class="a-btn" type="button" data-reset-close="1">Zrušit</button></div></td></tr>';
  }
  let removeId = null;
  function removeRow(u){
    const others = users.filter(x => x.is_approved && x.id !== u.id);
    const pre = others.find(x => /^john[_ .-]?doe$/i.test(x.username)) || others.find(x => /archiv/i.test(x.username + " " + x.display_name)) || others.find(x => me && x.id === me.id);
    const total = (u.routes || 0) + (u.routes_archived || 0);
    return '<tr class="det a-remove"><td colspan="14"><div class="a-remove-in">' +
      '<b>Smazat účet ' + esc(u.display_name) + ' (' + esc(u.username) + ')</b>' +
      (u.routes || u.routes_archived
        ? '<p>Má <b>' + (u.routes || 0) + '</b> ' + (u.routes === 1 ? 'trasu' : (u.routes > 1 && u.routes < 5) ? 'trasy' : 'tras') + (u.routes_archived ? ' a ' + u.routes_archived + ' v archivu smazaných' : '') + '. Všechny se převedou na účet: ' +
          '<select id="a-rm-to">' + others.map(x => '<option value="' + x.id + '"' + (pre && x.id === pre.id ? ' selected' : '') + '>' + esc(x.display_name) + ' (' + esc(x.username) + ')</option>').join('') + '</select></p>'
        : '<p>Nemá žádné trasy.</p>') +
      '<p class="a-note">Smažou se jeho hodnocení, recenze, projetí tras a odznaky. Fotky a popisy, které doplnil k cizím trasám, zůstanou. Nejde to vrátit.</p>' +
      '<button class="a-btn red" type="button" data-remove-ok="' + u.id + '">Smazat účet natrvalo</button><button class="a-btn" type="button" data-remove-cancel="1">Zrušit</button>' +
      '</td></tr>';
  }
  $('a-users').addEventListener('change', async ev => {
    const sel = ev.target.closest('select[data-role]'); if(!sel) return;
    const u = users.find(x => x.id === Number(sel.dataset.role)); if(!u) return;
    try{
      await api('/api/admin/users/' + u.id + '/role', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ role: sel.value }) });
      toast(u.display_name + ': role ' + ROLE_NAMES[sel.value] + '.');
    }catch(e2){ toast(e2.message); }
    renderUsers(await api('/api/admin/users'));
  });
  $('a-users').addEventListener('click', async ev => {
    const rs = ev.target.closest('[data-reset]'), rok = ev.target.closest('[data-reset-ok]'), rcl = ev.target.closest('[data-reset-close]'), rcp = ev.target.closest('[data-reset-copy]');
    if(rs){ const id = Number(rs.dataset.reset); resetId = resetId === id ? null : id; resetShown = null; removeId = null; renderUsers(users); return; }
    if(rcl){ resetId = null; resetShown = null; renderUsers(users); return; }
    if(rcp && resetShown){ try{ await navigator.clipboard.writeText(resetShown.password); toast('Heslo zkopírováno.'); }catch(e){ toast('Označ heslo a zkopíruj ho ručně.'); } return; }
    if(rok){
      const u = users.find(x => x.id === Number(rok.dataset.resetOk)); if(!u) return;
      try{
        const x = await api('/api/admin/users/' + u.id + '/reset-password', { method:'POST' });
        resetShown = { id: u.id, password: x.password }; resetId = u.id;
        const fresh = await api('/api/admin/users'); renderUsers(fresh);
      }catch(e2){ toast(e2.message); }
      return;
    }
  });
  $('a-users').addEventListener('click', async ev => {
    const rm = ev.target.closest('[data-remove]'), ok = ev.target.closest('[data-remove-ok]'), cancel = ev.target.closest('[data-remove-cancel]');
    if(rm){ removeId = removeId === Number(rm.dataset.remove) ? null : Number(rm.dataset.remove); renderUsers(users); return; }
    if(cancel){ removeId = null; renderUsers(users); return; }
    if(ok){
      const u = users.find(x => x.id === Number(ok.dataset.removeOk)); if(!u) return;
      const sel = $('a-rm-to');
      if(!confirm('Opravdu natrvalo smazat účet „' + u.display_name + '“?' + (sel ? ' Trasy převezme ' + sel.options[sel.selectedIndex].text + '.' : ''))) return;
      try{
        const x = await api('/api/admin/users/' + u.id + '/remove', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ transferTo: sel ? Number(sel.value) : null }) });
        removeId = null; toast('Účet smazán' + (x.moved ? ' – převedeno tras: ' + x.moved : '') + '.');
        renderUsers(await api('/api/admin/users')); loadAll().catch(() => {});
      }catch(e2){ toast(e2.message); }
      return;
    }
  });
  $('a-users').addEventListener('click', async ev => {
    const ap = ev.target.closest('[data-approve]'), rj = ev.target.closest('[data-reject]');
    if(!ap && !rj) return;
    const u = users.find(x => x.id === Number((ap || rj).dataset[ap ? 'approve' : 'reject']));
    if(!u) return;
    try{
      if(ap){ await api('/api/admin/users/' + u.id + '/approve', { method:'POST' }); toast(u.display_name + ' je schválen(a) – může se přihlásit.'); }
      else { if(!confirm('Zamítnout registraci „' + u.display_name + '“ (' + u.username + ')? Účet se smaže.')) return;
        await api('/api/admin/users/' + u.id, { method:'DELETE' }); toast('Registrace zamítnuta.'); }
      renderUsers(await api('/api/admin/users'));
    }catch(x){ toast(x.message); }
  });

  // ---------- chyby z telefonů (v4.3) ----------
  let errs = [], errOpen = null;
  function renderErrs(){
    const tb = $('a-err').querySelector('tbody');
    tb.innerHTML = errs.length ? errs.map((e, i) => '<tr class="row" data-i="' + i + '"><td class="name a-err-msg">' + esc(e.message) + '</td>' +
      '<td class="num big">' + e.count + '</td><td class="num">' + e.devices + '</td><td>' + esc((e.pages || []).join(', ')) + '</td><td>' + fmtDate(e.last_at) + '</td>' +
      '<td><button class="a-btn red" type="button" data-del="' + i + '">Smazat</button></td></tr>' +
      (errOpen === i ? '<tr class="det"><td colspan="6">' +
        (e.stack ? '<div class="a-err-stack">' + esc(e.stack) + '</div>' : '<div class="a-err-meta">bez stacku</div>') +
        '<div class="a-err-meta">Poprvé: ' + fmtDate(e.first_at) + ' · web ' + esc(e.web_version || '?') + (e.app_version ? ' · aplikace ' + esc(e.app_version) : ' · prohlížeč') +
        ((e.users || []).length ? ' · uživatelé: ' + esc(e.users.join(', ')) : '') + '<br>' + esc(e.ua || '') + '</div></td></tr>' : '')).join('')
      : '<tr><td colspan="6" class="a-empty">Žádné chyby – paráda. 🎉</td></tr>';
  }
  async function loadErrs(){ errs = await api('/api/admin/errors'); renderErrs(); }
  $('a-err').addEventListener('click', async ev => {
    const del = ev.target.closest('[data-del]');
    if(del){
      const e = errs[+del.dataset.del];
      try{ await api('/api/admin/errors?message=' + encodeURIComponent(e.message), { method:'DELETE' }); errOpen = null; await loadErrs(); toast('Chyba smazána.'); }catch(x){ toast(x.message); }
      return;
    }
    const tr = ev.target.closest('tr.row'); if(!tr) return;
    const i = +tr.dataset.i; errOpen = errOpen === i ? null : i; renderErrs();
  });
  $('a-err-reload').addEventListener('click', () => loadErrs().then(() => toast('Načteno.')).catch(x => toast(x.message)));
  $('a-err-clear').addEventListener('click', async () => {
    if(!errs.length || !confirm('Smazat všechny chyby z telefonů?')) return;
    try{ await api('/api/admin/errors', { method:'DELETE' }); errOpen = null; await loadErrs(); toast('Všechny chyby smazány.'); }catch(x){ toast(x.message); }
  });

  // ---------- v4.9.2: rozbalovací sekce (stav se pamatuje v prohlížeči) ----------
  const FOLD_KEY = 'cenduroff.admin.open';
  let foldState = {}; try{ foldState = JSON.parse(localStorage.getItem(FOLD_KEY) || '{}') || {}; }catch(e){}
  function setFold(sec, open, save){
    sec.classList.toggle('a-closed', !open);
    const b = sec.querySelector('.a-fold'); if(b) b.setAttribute('aria-expanded', open);
    if(save){ foldState[sec.id] = open; try{ localStorage.setItem(FOLD_KEY, JSON.stringify(foldState)); }catch(e){} }
  }
  function countRows(sec){
    const rows = [...sec.querySelectorAll('tbody tr')].filter(tr => !tr.classList.contains('det') && !tr.querySelector('.a-empty'));
    const c = sec.querySelector('.a-count'); if(c) c.textContent = rows.length;
  }
  ['a-users-sec', 'a-stats-sec'].map(id => $(id)).forEach(sec => {
    const h = sec.querySelector('h2'); if(!h) return;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'a-fold';
    btn.innerHTML = '<span class="a-chev" aria-hidden="true">▸</span>';
    while(h.firstChild){ if(h.firstChild.nodeName === 'SMALL') break; btn.appendChild(h.firstChild); }
    btn.insertAdjacentHTML('beforeend', '<span class="a-count"></span>');
    h.insertBefore(btn, h.firstChild);
    btn.addEventListener('click', () => setFold(sec, sec.classList.contains('a-closed'), true));
    setFold(sec, !!foldState[sec.id], false);
    const tb = sec.querySelector('tbody'); if(tb) new MutationObserver(() => countRows(sec)).observe(tb, { childList:true });
    countRows(sec);
  });
  $('a-pending').addEventListener('click', () => { const sec = $('a-users-sec'); setFold(sec, true, true); sec.scrollIntoView({ behavior:'smooth', block:'start' }); });

  // ---------- v5.12: body ----------
  const PTS_IN = [
    ['start_credit','Startovní kredit','jednou pro každého nového člena'],
    ['reward_route','Nová veřejná trasa','ne za odvozené / duplicitní trasy'],
    ['reward_route_min_km','Nejkratší trasa s odměnou','v km, ne v bodech'],
    ['reward_photo','Fotka k trase','max. 3 odměněné na trasu'],
    ['reward_review','Recenze s textem','aspoň 10 slov, jednou na trasu'],
    ['reward_place','Nové místo',''],
    ['reward_event','Nová akce',''],
    ['reward_rank','Nová hodnost','jednorázový bonus, mimo denní strop'],
    ['reward_badge','Nový odznak','jednorázový bonus, mimo denní strop'],
    ['daily_cap','Strop automatických bodů za den','trasy, fotky, recenze, místa, akce']];
  const PTS_OUT = [
    ['download_price','Stažení cizí trasy','vlastní a už stažené trasy zdarma'],
    ['slot_price','Další slot soukromých tras',''],
    ['slots_free','Sloty soukromých tras zdarma','počet tras, ne body']];
  function fillCfg(id, rows, cfg){
    const tb = $(id).querySelector('tbody'); tb.innerHTML = '';
    rows.forEach(r => { const tr = document.createElement('tr');
      tr.innerHTML = '<td>' + esc(r[1]) + '</td><td class="num"><input type="number" min="0" data-k="' + r[0] + '"></td><td>' + esc(r[2]) + '</td>';
      tr.querySelector('input').value = cfg[r[0]]; tb.appendChild(tr); });
  }
  async function loadPoints(){
    const c = await api('/api/admin/points/config');
    fillCfg('a-pts-in', PTS_IN, c.config); fillCfg('a-pts-out', PTS_OUT, c.config);
    const s = await api('/api/admin/points/summary'); $('a-pts-sum').textContent = 'Vydáno ' + s.issued + ' b. · utraceno ' + s.spent + ' b.' + (s.issued ? ' (' + Math.round(100 * s.spent / s.issued) + ' %)' : '');
  }
  $('a-pts-save').addEventListener('click', async () => {
    const body = {}; $('a-pts-sec').querySelectorAll('.a-cfg input').forEach(i => { body[i.dataset.k] = Number(i.value); });
    try{ await api('/api/admin/points/config', { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) }); toast('Uloženo.'); loadPoints(); }catch(e){ toast(e.message); }
  });

  async function loadAll(){
    if(!isAdminMe()){ renderUsers(await api('/api/admin/users')); return; }   // moderátor vidí jen uživatele
    const [s, ar, us] = await Promise.all([ api('/api/admin/stats'), api('/api/admin/archive'), api('/api/admin/users') ]);
    stats = s; arch = ar; await loadPtsMap(); renderStats(); renderArch(); renderUsers(us);
    try{ await loadErrs(); $('a-err-sec').hidden = false; }catch(e){}
    try{ await loadPoints(); $('a-pts-sec').hidden = false; }catch(e){}
  }

  // v5.236: spouští se ze stránky Můj účet (settings.js) po prvním otevření záložky Admin
  let started = false;
  window.CendurAdminInit = async function(user){
    if(started) return; started = true;
    me = user;
    if(!user || (user.role !== 'admin' && user.role !== 'moderator')){ $('a-msg').textContent = 'Tahle část je jen pro moderátory a admina.'; return; }
    try{ await loadAll(); $('a-users-sec').hidden = false; if(isAdminMe()){ $('a-msg').textContent = 'Uživatelé, statistiky projetí tras, archiv smazaných tras a chyby z telefonů.'; $('a-bak-sec').hidden = false; $('a-stats-sec').hidden = false; $('a-thumb-sec').hidden = false; $('a-arch-sec').hidden = false; } else { $('a-msg').textContent = 'Správa uživatelů a rolí.'; } }
    catch(e){ $('a-msg').textContent = 'Nepodařilo se načíst: ' + e.message; started = false; }
  };
})();
