// ---------------------------------------------------------------
// CendurOFF – správa trasy v detailu záložky Trasy (v5.176)
// Stejné funkce jako v detailu trasy v Atlasu: úprava (název, popis, typ, vlastník), zveřejnění a vrácení do soukromých tras,
// plánovač, nahrazení GPX, smazání, fotky (nahrát / hlavní / smazat), doplnění popisu cizí trasy a statistika projetí pro admina.
// Načítá se až po přihlášení (trasy.js), používá společné pomůcky z route-utils.js.
// ---------------------------------------------------------------
(function(){
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const TYPES = [['transport', 'Transportní'], ['cenduro', 'Cenduro'], ['offroad', 'Offroad']];

  function ask(o, fallbackOk){
    if(window.CendurHeader && window.CendurHeader.ask) window.CendurHeader.ask(o);
    else if(confirm(o.msg || o.title)) o.yes.fn();
  }

  function mount(c){
    const { root, r, photos, me, api, json, day, num } = c;
    const box = root.querySelector('.tr-own');
    if(!me || !box) return;
    const isReal = Number(me.id) === Number(r.owner_id), isAdmin = me.role === 'admin', isOwner = isReal || isAdmin;
    const personal = r.scope === 'personal';
    const msg = () => root.querySelector('.tr-own-msg');
    const say = t => { const m = msg(); if(m) m.textContent = t || ''; };
    const toast = t => (typeof window.toast === 'function' ? window.toast(t) : say(t));
    const refreshPts = () => { if(window.CendurHeader && window.CendurHeader.refreshPoints) window.CendurHeader.refreshPoints(); };

    // ----- fotky u jednotlivých snímků: hlavní / smazat -----
    root.querySelectorAll('.tr-ph').forEach(el => {
      const p = photos.find(x => String(x.id) === el.dataset.id); if(!p) return;
      const own = el.querySelector('.tr-ph-own'); if(!own) return;
      const canDel = isOwner || Number(p.user_id) === Number(me.id);
      own.innerHTML = (isOwner && !p.is_main ? '<button type="button" class="tr-lnk" data-a="main">Nastavit jako hlavní</button>' : '') + (canDel ? '<button type="button" class="tr-lnk" data-a="del">Smazat</button>' : '');
      own.addEventListener('click', async e => {
        const b = e.target.closest('button'); if(!b) return;
        try{
          if(b.dataset.a === 'main'){ await api('/api/routes/' + r.id + '/photos/' + p.id + '/main', { method:'PATCH' }); toast('Hlavní fotka nastavena.'); }
          else{
            const ok = await new Promise(res => ask({ title:'Smazat fotku', msg:'Opravdu smazat tuto fotku?', yes:{ label:'Smazat', fn:() => res(true) }, no:{ label:'Zrušit', fn:() => res(false) } }));
            if(!ok) return;
            await api('/api/routes/' + r.id + '/photos/' + p.id, { method:'DELETE' }); toast('Fotka smazána.');
          }
          c.reload();
        }catch(err){ say(err.message); }
      });
    });

    // ----- sestavení bloku -----
    let h = '';
    if(isOwner){
      h += '<h4 class="tr-h">Správa trasy' + (isAdmin && !isReal ? ' <span class="tr-tag">admin</span>' : '') + '</h4>' +
        (isAdmin && !isReal ? '<p class="tr-hint">Upravuješ jako admin – trasa patří uživateli ' + esc(r.owner_display) + '.</p>' : '') +
        '<div class="tr-d-act">' +
          '<a class="k-btn k-ghost" href="planovac.html?trasa=' + r.id + '">Upravit v plánovači</a>' +
          '<button type="button" class="k-btn k-ghost" data-a="edit">Upravit vlastnosti trasy</button>' +
        '</div>' +
        '<div class="tr-edit" hidden>' +
          '<label class="k-lbl">Název trasy<input class="k-in tr-e-name" type="text" maxlength="120" value="' + esc(r.name) + '"></label>' +
          '<label class="k-lbl">Popis<textarea class="k-in tr-e-desc" rows="4" maxlength="5000">' + esc(r.description || '') + '</textarea></label>' +
          '<label class="k-lbl">Typ trasy<select class="k-in tr-e-type">' + TYPES.map(t => '<option value="' + t[0] + '"' + (t[0] === (r.route_type || 'offroad') ? ' selected' : '') + '>' + t[1] + '</option>').join('') + '</select></label>' +
          '<label class="k-lbl">Viditelnost trasy<select class="k-in tr-e-scope"><option value="online"' + (personal ? '' : ' selected') + '>Veřejná – vidí všichni, body za přínos</option><option value="personal"' + (personal ? ' selected' : '') + '>Soukromá – jen já</option></select></label>' +
          (isAdmin ? '<label class="k-lbl">Vlastník trasy <span class="tr-tag">admin</span><select class="k-in tr-e-owner"><option value="' + r.owner_id + '">' + esc(r.owner_display) + '</option></select></label>' : '') +
          '<div class="tr-d-act"><button type="button" class="k-btn" data-a="save">Uložit</button><button type="button" class="k-btn k-ghost" data-a="cancel">Zrušit</button></div>' +
        '</div>' +
        '<label class="k-lbl tr-gpx">Nahradit GPX soubor <small>nahradí body, vzdálenost i převýšení, název a popis zůstanou</small><input class="tr-e-gpx" type="file" accept=".gpx"></label>';
    }
    const room = 3 - photos.length;
    if(room > 0){
      h += '<h4 class="tr-h">' + (isOwner ? 'Fotky trasy' : 'Doplnit trasu') + '</h4>' +
        (isOwner ? '' : '<p class="tr-hint">Chybí trase fotky nebo popis? Můžeš je doplnit. Autor trasy (' + esc(r.owner_display) + ') je pořád nadřazený, může je kdykoli vyměnit nebo smazat.</p>') +
        '<label class="k-lbl">Přidat fotku <small>zbývá ' + room + ' z 3, max 3 MB</small><input class="tr-e-photo" type="file" accept="image/*"></label>';
    }
    const canDesc = !isOwner && (!r.description || Number(r.description_by) === Number(me.id));
    if(canDesc){
      h += (room > 0 ? '' : '<h4 class="tr-h">Doplnit trasu</h4>') +
        '<label class="k-lbl">' + (r.description ? 'Upravit tvůj popis' : 'Napsat popis trasy') + '<textarea class="k-in tr-c-desc" rows="4" maxlength="5000" placeholder="Jaká je trasa, povrch, obtížnost, na co si dát pozor…">' + esc(r.description || '') + '</textarea></label>' +
        '<div class="tr-d-act"><button type="button" class="k-btn" data-a="cdesc">Uložit popis</button></div>';
    }
    if(isOwner) h += '<div class="tr-d-act"><button type="button" class="k-btn k-ghost tr-danger" data-a="delete">Smazat trasu</button></div>';
    if(isAdmin) h += '<div class="tr-adm"></div>';
    h += '<p class="tr-msg tr-own-msg" role="status" aria-live="polite"></p>';
    box.innerHTML = h;

    const run = async (fn) => { try{ say(''); await fn(); }catch(err){ say(err.message || 'Něco se nepovedlo.'); } };

    // ----- tlačítka -----
    box.addEventListener('click', e => {
      const b = e.target.closest('button[data-a]'); if(!b) return;
      const a = b.dataset.a, edit = box.querySelector('.tr-edit');
      if(a === 'edit'){
        edit.hidden = !edit.hidden;
        if(!edit.hidden){ loadOwners(); edit.scrollIntoView({ behavior:'smooth', block:'nearest' }); }
      }else if(a === 'cancel'){ edit.hidden = true; }
      else if(a === 'save'){
        const name = box.querySelector('.tr-e-name').value.trim();
        if(!name){ say('Zadej název trasy.'); return; }
        const toScope = box.querySelector('.tr-e-scope').value, changeScope = (toScope === 'personal') !== personal;
        const doSave = () => run(async () => {
          await api('/api/routes/' + r.id, json('PATCH', { name, description: box.querySelector('.tr-e-desc').value.trim(), routeType: box.querySelector('.tr-e-type').value }));
          const os = box.querySelector('.tr-e-owner');
          if(os && Number(os.value) !== Number(r.owner_id)){
            const x = await api('/api/admin/routes/' + r.id + '/owner', json('PATCH', { ownerId: Number(os.value) }));
            toast('Trasa upravena, nový vlastník: ' + x.owner_display);
          }else toast('Trasa byla upravena.');
          // přeřazení mezi veřejnými a soukromými trasami (body za zveřejnění se přidají / strhnou)
          if(changeScope){
            if(toScope === 'personal'){ const x = await api('/api/routes/' + r.id + '/unpublish', json('POST')); toast(x.pointsRevoked ? 'Trasa je soukromá, strženo ' + x.pointsRevoked + ' b.' : 'Trasa je soukromá.'); }
            else{ const x = await api('/api/routes/' + r.id + '/publish', json('POST')); toast(x.pointsAwarded ? 'Zveřejněno, +' + x.pointsAwarded + ' b.' : 'Zveřejněno.'); }
            refreshPts();
          }
          c.reload();
        });
        if(!changeScope) doSave();
        else if(toScope === 'personal') ask({ title:'Vrátit do soukromých tras', msg:'Trasu přestanou vidět ostatní a body, které jsi dostal(a) za její zveřejnění, se ti strhnou. Zabere jeden soukromý slot.', yes:{ label:'Vrátit', fn: doSave }, no:{ label:'Zrušit' } });
        else ask({ title:'Zveřejnit trasu', msg:'Trasu uvidí všichni mezi veřejnými trasami a dostaneš za ni body. Později ji můžeš vrátit do soukromých tras, body za zveřejnění se ti ale strhnou.', yes:{ label:'Zveřejnit', fn: doSave }, no:{ label:'Zrušit' } });
      }
      else if(a === 'delete') ask({ title:'Smazat trasu', msg:'Opravdu smazat trasu „' + r.name + '“?',
        yes:{ label:'Smazat', fn:() => run(async () => { await api('/api/routes/' + r.id, { method:'DELETE' }); toast('Trasa byla smazána.'); location.hash = '#trasy'; }) }, no:{ label:'Zrušit' } });
      else if(a === 'cdesc') run(async () => {
        await api('/api/routes/' + r.id + '/description', json('PUT', { description: box.querySelector('.tr-c-desc').value }));
        toast('Popis uložen. Díky!'); c.reload();
      });
    });

    // admin: výběr vlastníka se načte až při otevření úprav
    let owners = false;
    function loadOwners(){
      const os = box.querySelector('.tr-e-owner'); if(!os || owners) return; owners = true;
      api('/api/admin/users').then(list => {
        os.innerHTML = list.filter(u => u.is_approved).sort((a, b) => a.display_name.localeCompare(b.display_name, 'cs'))
          .map(u => '<option value="' + u.id + '"' + (Number(u.id) === Number(r.owner_id) ? ' selected' : '') + '>' + esc(u.display_name) + ' (' + esc(u.username) + ')</option>').join('');
      }).catch(() => { owners = false; });
    }

    // ----- nahrazení GPX -----
    const gi = box.querySelector('.tr-e-gpx');
    if(gi) gi.addEventListener('change', () => {
      const f = gi.files[0]; if(!f) return;
      ask({ title:'Nahradit GPX', msg:'Nahradit aktuální trasu tímto GPX souborem? Body, vzdálenost a převýšení se přepíší.',
        yes:{ label:'Nahradit', fn:() => run(async () => {
          const { points } = window.CendurRoute.parseGPX(await f.text());
          await api('/api/routes/' + r.id, json('PATCH', { name: r.name, description: r.description || '', points }));
          toast('GPX soubor byl nahrazen.'); c.reload();
        }) }, no:{ label:'Zrušit', fn:() => { gi.value = ''; } } });
    });

    // ----- nahrání fotky: zmenšení, náhled pro seznam a poloha z metadat (jen když leží u trasy) -----
    const pi = box.querySelector('.tr-e-photo');
    if(pi) pi.addEventListener('change', () => run(async () => {
      const file = pi.files[0]; if(!file) return;
      if(file.size > 20 * 1024 * 1024){ say('Obrázek je příliš velký (max 20 MB).'); pi.value = ''; return; }
      say('Zmenšuji fotku…');
      let up = file;
      try{ up = await window.CendurRoute.compressImage(file); }catch(e){}
      if(up.size > 3 * 1024 * 1024){ say('Obrázek je příliš velký i po zmenšení (max 3 MB).'); pi.value = ''; return; }
      say('Nahrávám…');
      const fd = new FormData(); fd.append('photo', up);
      const saved = await api('/api/routes/' + r.id + '/photos', { method:'POST', body: fd });
      await Promise.all([c.lib('thumb.js'), c.lib('exif-gps.js')]);
      try{ if(window.CendurThumb && saved && saved.id) await api('/api/photos/' + saved.id + '/thumb', json('PUT', { data: await CendurThumb.make(up) })); }catch(e){}
      try{
        if(window.CendurExif && saved && saved.id){
          const g = await CendurExif.gps(file);
          if(g && CendurExif.nearRoute(g, r.points, 200)) await api('/api/photos/' + saved.id + '/pos', json('PUT', g));
        }
      }catch(e){}
      toast('Fotka přidána.'); c.reload();
    }));

    // ----- admin: kdo trasu projel -----
    const adm = box.querySelector('.tr-adm');
    if(adm){
      adm.innerHTML = '<h4 class="tr-h">Projetí trasy <span class="tr-tag">admin</span></h4><p class="tr-hint">Načítám…</p>';
      api('/api/admin/stats/' + r.id).then(st => {
        if(!adm.isConnected) return;
        const who = (st.riders_list || []).map(u => '<li><b>' + esc(u.display_name) + '</b> – ' + u.rides + '× <span class="tr-hint">(30 dní: ' + u.rides_30d + '×, naposledy ' + day(u.last_ride) + ')</span></li>').join('');
        adm.innerHTML = '<h4 class="tr-h">Projetí trasy <span class="tr-tag">admin</span></h4>' +
          '<div class="tr-d-stats"><div><span>za 30 dní</span><b>' + st.rides_30d + '</b></div><div><span>celkem</span><b>' + st.rides_total + '</b></div><div><span>jezdců</span><b>' + st.riders + '</b></div></div>' +
          (who ? '<details class="tr-riders"><summary>Kdo trasu projel</summary><ul>' + who + '</ul></details>' : '<p class="tr-hint">Zatím ji nikdo neprojel (počítá se ≥ 20 % trasy při navigaci nebo záznamu).</p>');
      }).catch(() => { if(adm.isConnected) adm.innerHTML = '<h4 class="tr-h">Projetí trasy <span class="tr-tag">admin</span></h4><p class="tr-hint">Statistiku se nepodařilo načíst.</p>'; });
    }
  }

  window.CendurTrasyEdit = { mount };
})();
