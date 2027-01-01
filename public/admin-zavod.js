// CendurOFF Admin – Závody: založení závodu, nahrání závodníků z tabulky a jednorázové kódy k tisku (races-api.js)
(function(){
  const API_URL = window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function api(url, body){
    const o = { credentials:'include', headers:{} };
    if(body){ o.method = 'POST'; o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    let t = null; try{ t = localStorage.getItem('cenduroff.token'); }catch(e){}
    if(t) o.headers.Authorization = 'Bearer ' + t;
    const res = await fetch(API_URL + url, o);
    let data = null; try{ data = await res.json(); }catch(e){}
    if(!res.ok) throw new Error((data && data.error) || 'Něco se pokazilo.');
    return data;
  }
  const TYPE = { orientacni:'Orientační závod', trasa:'Trasa' };
  const ACTION = { new:'nový účet', join:'účet už má, jen přihlásit', update:'upravit údaje', same:'beze změny', error:'chyba, přeskočí se' };
  const day = s => s ? s.split('-').reverse().map(Number).join('. ') : '';
  let races = [], raceId = 0, file = null, codes = [];

  function toast(m){ const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => { t.style.display = 'none'; }, 4000); }
  // po dobu běhu nejde tlačítko stisknout podruhé
  async function busy(btn, fn){ if(btn.disabled) return; btn.disabled = true; try{ await fn(); }catch(e){ toast(e.message); } btn.disabled = false; }

  async function loadRaces(pick){
    races = await api('/api/admin/races');
    raceId = pick || (races.some(r => r.id === raceId) ? raceId : (races[0] || {}).id || 0);
    $('rc-sel').innerHTML = races.length ? races.map(r => '<option value="' + r.id + '"' + (r.id === raceId ? ' selected' : '') + '>' + esc(r.title + ' · ' + TYPE[r.type] + ' · ' + r.event_title + ' ' + day(r.date_from)) + '</option>').join('') : '<option value="">Zatím žádný závod</option>';
    await openRace();
  }
  async function openRace(){
    file = null; codes = []; $('rc-preview').innerHTML = ''; $('rc-codes').innerHTML = ''; $('rc-entries').innerHTML = '';
    $('rc-detail').hidden = !raceId;
    if(raceId) await loadEntries();
  }
  async function loadEntries(){
    const id = raceId, list = await api('/api/admin/races/' + id + '/entries');
    if(id !== raceId) return;   // mezitím přepnutý závod
    const pending = list.filter(x => x.pending);
    $('rc-count').textContent = list.length ? list.length + ' celkem, z toho ' + pending.length + ' čeká na první přihlášení' : 'zatím nikdo';
    $('rc-code-btns').hidden = !pending.length;
    document.querySelector('[data-codes="missing"]').hidden = !pending.some(x => !x.code_at);
    document.querySelector('[data-codes="all"]').hidden = !pending.some(x => x.code_at);
    $('rc-entries').innerHTML = !list.length ? '' : '<div class="rc-tab"><table class="a-t"><thead><tr><th class="num">Číslo</th><th>Jméno</th><th>Přezdívka</th><th>E-mail</th><th>Motorka</th><th>Účet</th></tr></thead><tbody>' +
      list.map(x => '<tr><td class="num">' + (x.start_no || '–') + '</td><td>' + esc(x.full_name || '–') + '</td><td>' + esc(x.nick || '–') + '</td><td>' + esc(x.email || 'účet smazán') + '</td><td>' + esc(x.bike || '–') + '</td><td>' +
        (!x.email ? '–' : !x.approved ? 'čeká na schválení' : !x.pending ? 'vlastní heslo' : (x.code_at ? 'kód vytvořen ' : 'bez kódu ') + '<button class="a-btn" type="button" data-one="' + x.id + '">' + (x.code_at ? 'Nový kód' : 'Vytvořit kód') + '</button>') + '</td></tr>').join('') + '</tbody></table></div>';
  }

  function showPreview(r){
    const c = r.counts, ok = c.new + c.join + c.update;
    $('rc-preview').innerHTML = '<ul class="rc-sum"><li><b>' + c.new + '</b> nových účtů</li><li><b>' + c.join + '</b> účet už má, jen se přihlásí do závodu (heslo ani přezdívka se nezmění)</li>' +
      (c.update ? '<li><b>' + c.update + '</b> už je v závodě, upraví se údaje</li>' : '') + (c.same ? '<li><b>' + c.same + '</b> beze změny</li>' : '') + '<li><b>' + c.error + '</b> řádků s chybou, ty se přeskočí</li></ul>' +
      '<div class="rc-tab"><table class="a-t"><thead><tr><th class="num">Řádek</th><th class="num">Číslo</th><th>Jméno</th><th>E-mail</th><th>Motorka</th><th>Co se stane</th></tr></thead><tbody>' +
      r.rows.slice().sort((a, b) => (b.action === 'error') - (a.action === 'error') || a.line - b.line).map(x => '<tr' + (x.error ? ' class="err"' : '') + '><td class="num">' + x.line + '</td><td class="num">' + (x.startNo || '–') + '</td><td>' + esc(x.name) + '</td><td>' + esc(x.email) + '</td><td>' + esc(x.bike) + '</td><td>' +
        esc(x.error || ACTION[x.action]) + (x.waiting ? ' (účet čeká na tvoje schválení)' : '') + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p>' + (ok ? '<button class="a-btn green" type="button" id="rc-commit">Uložit ' + ok + ' závodníků</button>' : 'Není co uložit. ') + '<button class="a-btn" type="button" id="rc-drop">Zavřít náhled</button></p>';
  }
  function showCodes(){
    $('rc-codes').innerHTML = !codes.length ? '' : '<p class="rc-warn">Kódy se ukážou jen teď. Vytiskni je, než stránku zavřeš. Starší kódy těchhle jezdců už neplatí.</p>' +
      '<div class="rc-tab"><table class="a-t"><thead><tr><th class="num">Číslo</th><th>Jméno</th><th>E-mail</th><th>Kód</th></tr></thead><tbody>' +
      codes.map(x => '<tr><td class="num">' + (x.startNo || '–') + '</td><td>' + esc(x.name) + '</td><td>' + esc(x.email) + '</td><td class="rc-code">' + esc(x.code) + '</td></tr>').join('') +
      '</tbody></table></div><p><button class="a-btn green" type="button" id="rc-print">Vytisknout lístky (' + codes.length + ')</button></p>';
  }
  function printCodes(){
    const w = window.open('', '_blank'); if(!w){ toast('Prohlížeč zablokoval okno s tiskem, povol ho pro tuhle stránku.'); return; }
    const race = races.find(r => r.id === raceId) || {};
    w.document.write('<!DOCTYPE html><html lang="cs"><head><meta charset="UTF-8"><title>Kódy jezdců</title><style>@page{size:A4;margin:10mm}*{box-sizing:border-box}body{margin:0;font:11pt Arial,sans-serif;color:#000}' +
      'main{display:grid;grid-template-columns:1fr 1fr}section{border:1px dashed #888;padding:5mm;height:55mm;break-inside:avoid;overflow:hidden}header{display:flex;justify-content:space-between;gap:4mm}h1{font-size:12pt;margin:0}.no{font-size:22pt;font-weight:700;line-height:1}' +
      'p{margin:2mm 0 0;overflow-wrap:anywhere}.code{font:700 19pt monospace;letter-spacing:1px}small{font-size:9pt}</style></head><body><main>' +
      codes.map(x => '<section><header><div><h1>' + esc(race.title) + '</h1>' + esc(x.name) + '</div><div class="no">' + esc(x.startNo || '') + '</div></header><p>Přihlas se na <b>cenduroff.cz</b><br>E-mail: ' + esc(x.email) + '</p><p class="code">' + esc(x.code) + '</p><p><small>Kód napiš místo hesla. Platí, dokud si nenastavíš vlastní heslo.</small></p></section>').join('') + '</main></body></html>');
    w.document.close(); w.focus(); w.print();
  }

  const readFile = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('Soubor se nepodařilo přečíst.')); r.readAsDataURL(f); });

  function bind(){
    $('rc-sel').addEventListener('change', () => { raceId = Number($('rc-sel').value); openRace().catch(e => toast(e.message)); });
    $('rc-new-open').addEventListener('click', ev => busy(ev.currentTarget, async () => {
      const ev2 = (await api('/api/events')).events;
      if(!ev2.length) throw new Error('Nejdřív přidej akci v Komunitě, závod patří k ní.');
      $('rc-event').innerHTML = ev2.map(e => '<option value="' + e.id + '">' + esc(e.title + ' · ' + day(e.date_from)) + '</option>').join('');
      $('rc-new').hidden = false; $('rc-title').focus();
    }));
    $('rc-new-cancel').addEventListener('click', () => { $('rc-new').hidden = true; });
    $('rc-new').addEventListener('submit', ev => { ev.preventDefault(); busy(ev.target.querySelector('[type=submit]'), async () => {
      const r = await api('/api/admin/races', { eventId:Number($('rc-event').value), title:$('rc-title').value, type:$('rc-type').value });
      $('rc-new').reset(); $('rc-new').hidden = true; await loadRaces(r.id); toast('Závod je založený.');
    }); });
    $('rc-file-open').addEventListener('click', () => $('rc-file').click());
    $('rc-file').addEventListener('change', () => { const f = $('rc-file').files[0]; $('rc-file').value = ''; if(!f) return; busy($('rc-file-open'), async () => {
      $('rc-preview').innerHTML = ''; file = null;
      if(f.size > 5e6) throw new Error('Tabulka je moc velká (nejvýš 5 MB).');
      const data = await readFile(f), r = await api('/api/admin/races/' + raceId + '/import', { file:data, commit:false });
      file = data; showPreview(r);
    }); });
    $('a-race-sec').addEventListener('click', ev => {
      const b = ev.target.closest('button'); if(!b) return;
      if(b.id === 'rc-drop'){ file = null; $('rc-preview').innerHTML = ''; }
      else if(b.id === 'rc-print') printCodes();
      else if(b.id === 'rc-commit') busy(b, async () => {
        const c = (await api('/api/admin/races/' + raceId + '/import', { file, commit:true })).counts;
        file = null; $('rc-preview').innerHTML = ''; await loadEntries(); toast('Uloženo. Nových účtů: ' + c.new + ', jen přihlášených: ' + c.join + '.');
      });
      else if(b.dataset.codes || b.dataset.one){
        if(b.dataset.codes === 'all' && !confirm('Dřív vytištěné kódy přestanou platit. Vytvořit všechny znovu?')) return;
        busy(b, async () => { codes = await api('/api/admin/races/' + raceId + '/codes', b.dataset.one ? { entryId:Number(b.dataset.one) } : { mode:b.dataset.codes }); showCodes(); await loadEntries(); $('rc-codes').scrollIntoView({ block:'nearest' }); });
      }
    });
  }
  window.CendurAdminZavod = async function(user){
    if(!user || user.role !== 'admin' || !$('a-race-sec')) return;
    $('a-race-sec').hidden = false; bind();
    try{ await loadRaces(); }catch(e){ toast(e.message); }
  };
})();
