// CendurOFF – Merch (v5.25): produkty se kreslí z dat; admin je upravuje přímo na stránce.
// Kategorie jsou pevné (CATS), produkty v nich se přidávají / upravují / řadí / mažou a ukládají na server.
// Dokud nic uloženo není (nebo server neodpoví), použijí se výchozí produkty níže.
(function(){
  const API = window.CENDUROFF_API_URL || '';
  const M = 'public/img/merch/';
  const CATS = [
    { id:'mikiny', title:'Mikiny', intro:'' },
    { id:'cenduroff', title:'Trička CendurOFF', intro:'Obecné motivy pro každého, kdo jezdí mimo asfalt. Zakoupením našeho trika příspíváš na chod webu a aplikace. Na každém triku máme jen 50 kč, jsou dražší kvůli unikátnímu reflexnímu potisku. Snažíme se ti nabídnout něco vyjímečného.' },
    { id:'ochranari', title:'Trička Ochranáři', intro:'Listonoh letní se objevuje od května do října v mělkých, osluněných tůních a loužích. Například na vojenských cvičištích nebo v drážkách po enduru.\nPatří mezi kriticky ohrožené zvláště chráněné druhy, a od toho jsme tu my! Děláme drážky, abychom je zachránili!' },
    { id:'nightride', title:'Night Ride Edition', intro:'' },
    { id:'samolepky', title:'Samolepky', intro:'' },
  ];
  const BLACK = '#1C1C1C';
  const SEED = [
    { id:'mikina-gold-silver', cat:'mikiny', name:'Mikina Gold & Silver', tag:'LIMITOVANÁ EDICE',
      desc:'Černá mikina na zip s motivem „Kde asfalt končí, my začínáme“. Zlatý a stříbrný reflexní potisk – ve dne decentní, v noci v protisvětle svítí.',
      bullets:['Na hrudi logo CendurOFF ve zlaté a stříbrné','Na zádech svislý reflexní nápis CendurOFF','Na rukávu motto „Kde asfalt končí, my začínáme“'],
      sizes:'S, M, L, XL, XXL', colors:[], price:'Připravujeme', folder:'mikina', images:[M+'mikina/01-mikina-predek.PNG', M+'mikina/02-mikina-zada.png', M+'mikina/hoodie_main_left.PNG'] },
    { id:'cenduroff-asfalt-zlate', points:500, cat:'cenduroff', name:'Asfalt – reflexní + zlatý potisk', tag:'', desc:'', bullets:[],
      sizes:'S–XXL', colors:[{ name:'Černá (Reflexní + zlatý potisk)', hex:BLACK }], price:'700 kč', folder:'', images:[M+'cenduroff/gold/01-asfalt_reflective_front.PNG', M+'cenduroff/gold/02-asfalt_reflective_back.PNG', M+'cenduroff/gold/03-real_gold-reflex.PNG'] },
    { id:'cenduroff-asfalt-zluty', points:500, cat:'cenduroff', name:'Asfalt – reflexní + žlutý fluo potisk', tag:'', desc:'', bullets:[],
      sizes:'S–XXL', colors:[{ name:'Černá (Reflexní + žlutý fluo potisk)', hex:BLACK }], price:'700 kč', folder:'', images:[M+'cenduroff/yellow/01-asfalt_yelow_front.PNG', M+'cenduroff/yellow/02-asfalt_yelow_back.PNG', M+'cenduroff/yellow/03-real_yellow-reflex.PNG'] },
    { id:'ochranari-rescue', points:500, cat:'ochranari', name:'Rescue Team – Listonoh', tag:'SPOLEK PRO OCHRANU LISTONOHŮ',
      desc:'Na hrudi logo CendurOFF s listonohem, na zádech velký listonoh letní ve zlaté a stříbrné a nápis RESCUE TEAM.', bullets:[],
      sizes:'S–XXL', colors:[{ name:'Černá (Reflexní + zlatý potisk)', hex:BLACK }, { name:'Zelená (momentálně není)', hex:'#4B5A2C' }], price:'700 kč', folder:'ochranari', images:[M+'ochranari/01-Rescue_front.PNG', M+'ochranari/02-Rescue_back.PNG', M+'ochranari/03-rescue_listonoh_gold-reflex.PNG'] },
    { id:'nightride-edition', points:500, cat:'nightride', name:'Night Ride Edition', tag:'REFLEXNÍ',
      desc:'Černé triko s nápisem ve stříbrné reflexní barvě. Ve dne nenápadné, v noci velmi silně odráží světlo.', bullets:[],
      sizes:'S–XXL', colors:[{ name:'Černá', hex:BLACK }], price:'Připravujeme', folder:'nightride', images:[M+'nightride/triko-night-ride.png'] },
    { id:'samolepka-cenduroff', points:100, cat:'samolepky', name:'Samolepka CendurOFF', tag:'',
      desc:'Kulatá samolepka s logem – na kufr, nádrž, helmu nebo notebook. Ať je vidět, kdo jezdí na advíku offroadem!', bullets:[],
      sizes:'', colors:[], price:'20 Kč', folder:'samolepka', images:[M+'samolepka/Logo-Výstřižek_black.PNG', M+'samolepka/samolepka-cenduroff.png'] },
  ];

  const root = document.getElementById('m-root');
  if(!root) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const clone = o => JSON.parse(JSON.stringify(o));
  const CAT_DEF = {}; CATS.forEach(c => { CAT_DEF[c.id] = { title:c.title, intro:c.intro }; });
  let catOv = {}, catForm = null;
  const catOf = c => Object.assign({}, CAT_DEF[c.id], catOv[c.id] || {});
  // fotky přesunuté / přejmenované na GitHubu (uložené produkty na serveru mají ještě staré cesty) – hledá se podle názvu souboru
  const MOVED = {
    'asfalt_reflective_back.PNG':'cenduroff/gold/02-asfalt_reflective_back.PNG', 'asfalt_reflective_front.PNG':'cenduroff/gold/01-asfalt_reflective_front.PNG', 'real_gold-reflex.PNG':'cenduroff/gold/03-real_gold-reflex.PNG',
    'asfalt_yelow_back.PNG':'cenduroff/yellow/02-asfalt_yelow_back.PNG', 'asfalt_yelow_front.PNG':'cenduroff/yellow/01-asfalt_yelow_front.PNG', 'real_yellow-reflex.PNG':'cenduroff/yellow/03-real_yellow-reflex.PNG',
    'Rescue_back.PNG':'ochranari/02-Rescue_back.PNG', 'Rescue_front.PNG':'ochranari/01-Rescue_front.PNG', 'real_listonoh_gold-reflex.PNG':'ochranari/03-rescue_listonoh_gold-reflex.PNG' };
  const fixMoved = p => { if(p && Array.isArray(p.images)) p.images = p.images.map(u => { const m = MOVED[String(u).split('/').pop()]; return m ? M + m : u; }); return p; };
  let products = clone(SEED), isAdmin = false, editMode = false, formId = null, dirty = false;

  const token = () => { try{ return localStorage.getItem('cenduroff.token'); }catch(e){ return null; } };
  async function api(path, opt){
    const o = Object.assign({ headers:{} }, opt || {});
    const t = token(); if(t) o.headers.Authorization = 'Bearer ' + t;
    const r = await fetch(API + path, o);
    const d = await r.json().catch(() => ({}));
    if(!r.ok) throw new Error(d.error || ('Chyba ' + r.status));
    return d;
  }

  function para(text){ return String(text || '').split('\n').map(s => s.trim()).filter(Boolean).map(s => '<p>' + esc(s) + '</p>').join(''); }
  function gallery(p){
    const imgs = (p.images || []);
    if(!imgs.length && !p.folder) return '';
    const n = imgs.length === 1 ? ' data-per-view="1.6"' : '';
    return '<div class="m-gallery mg" data-merch-folder="' + esc(p.folder || '') + '" data-merch-label="' + esc(p.name) + '"' + n + '>' +
      '<button class="mg-btn mg-prev" type="button" aria-label="Předchozí obrázek">‹</button><div class="mg-track">' +
      imgs.map(src => '<img src="' + esc(src) + '" alt="' + esc(p.name) + '" loading="lazy">').join('') +
      '</div><button class="mg-btn mg-next" type="button" aria-label="Další obrázek">›</button></div>';
  }
  function card(p, i, list){
    const mail = 'mailto:petrol.machine@gmail.com?subject=' + encodeURIComponent('Objednávka merch – ' + p.name);
    let h = '<article class="m-card m-feature" data-id="' + esc(p.id) + '">' + gallery(p) + '<div class="m-body">';
    if(p.tag) h += '<div class="m-tag">' + esc(p.tag) + '</div>';
    h += '<h3 class="m-pname">' + esc(p.name) + '</h3>' + para(p.desc);
    if((p.bullets || []).length) h += '<ul>' + p.bullets.map(b => '<li>' + esc(b) + '</li>').join('') + '</ul>';
    if((p.colors || []).length) h += '<div class="m-label">Barvy</div><div class="m-colors">' + p.colors.map(c => '<span><i style="background:' + esc(c.hex) + ';border-color:' + esc(c.hex) + '"></i>' + esc(c.name) + '</span>').join('') + '</div>';
    if(p.sizes) h += '<p class="m-meta">Velikosti ' + esc(p.sizes) + '</p>';
    if(p.points > 0) h += '<p class="m-points">Tímto nákupem získáš <b>' + p.points + ' ' + (p.points === 1 ? 'bod' : p.points < 5 ? 'body' : 'bodů') + '</b>.</p>';
    h += '<div class="m-buy"><div class="m-price">' + esc(p.price || 'Připravujeme') + '</div><a class="m-btn m-btn-moss" href="' + mail + '">Objednat e-mailem</a></div>';
    if(editMode) h += '<div class="m-edit-bar"><button type="button" data-a="edit" data-id="' + esc(p.id) + '">Upravit</button>' +
      '<button type="button" data-a="up" data-id="' + esc(p.id) + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Posunout nahoru">↑</button>' +
      '<button type="button" data-a="down" data-id="' + esc(p.id) + '"' + (i === list.length - 1 ? ' disabled' : '') + ' aria-label="Posunout dolů">↓</button>' +
      '<button type="button" class="m-del" data-a="del" data-id="' + esc(p.id) + '">Smazat</button></div>';
    return h + '</div></article>';
  }
  function form(p){
    const f = (label, html) => '<label class="m-f"><span>' + label + '</span>' + html + '</label>';
    return '<article class="m-card m-formcard" data-id="' + esc(p.id) + '"><div class="m-form">' +
      f('Název', '<input data-k="name" maxlength="120" value="' + esc(p.name) + '">') +
      f('Štítek (malý nápis nad názvem, volitelné)', '<input data-k="tag" maxlength="60" value="' + esc(p.tag) + '">') +
      f('Popis', '<textarea data-k="desc" rows="4" maxlength="2000">' + esc(p.desc) + '</textarea>') +
      f('Odrážky (jedna na řádek, volitelné)', '<textarea data-k="bullets" rows="3">' + esc((p.bullets || []).join('\n')) + '</textarea>') +
      f('Barvy (jedna na řádek: název | #barva)', '<textarea data-k="colors" rows="3" placeholder="Černá (Reflexní + zlatý potisk) | #1C1C1C">' + esc((p.colors || []).map(c => c.name + ' | ' + c.hex).join('\n')) + '</textarea>') +
      '<div class="m-f-row">' + f('Velikosti', '<input data-k="sizes" maxlength="60" placeholder="S–XXL" value="' + esc(p.sizes) + '">') +
      f('Cena', '<input data-k="price" maxlength="40" placeholder="700 kč" value="' + esc(p.price) + '">') +
      f('Body za nákup', '<input data-k="points" type="number" min="0" placeholder="0 = nezobrazit" value="' + (p.points || '') + '">') + '</div>' +
      f('Složka s fotkami (volitelné) – začíná vždy v public/img/merch/, píšeš jen to, co je za tím; vnořená např. cenduroff/gold', '<input data-k="folder" list="m-folders" maxlength="60" autocomplete="off" placeholder="začni psát, např. cenduroff/gold" value="' + esc(p.folder) + '"><datalist id="m-folders"></datalist>') +
      '<div class="m-note">' + (p.images && p.images.length && !p.folder ? 'Fotky jsou teď vepsané pevně (' + p.images.length + ' ks). Když vyplníš složku, zobrazí se všechny fotky z ní.' : 'Zobrazí se všechny fotky ze složky, řazené podle názvu.') + '</div>' +
      '<div class="m-edit-bar"><button type="button" class="m-ok" data-a="done" data-id="' + esc(p.id) + '">Hotovo</button> <button type="button" data-a="cancel">Zrušit</button></div>' +
      '</div></article>';
  }

  // našeptávač složek: jeden dotaz na GitHub (strom repozitáře), jen při úpravě, na 10 min v paměti prohlížeče
  async function loadFolders(){
    const dl = document.getElementById('m-folders'); if(!dl) return;
    let list = null; try{ const c = JSON.parse(sessionStorage.getItem('cenduroff.merchTree') || 'null'); if(c && Date.now() - c.t < 600000) list = c.list; }catch(e){}
    if(!list){
      try{
        const r = await fetch('https://api.github.com/repos/Casari704/CendurOFF/git/trees/main?recursive=1', { headers:{ Accept:'application/vnd.github+json' } });
        const d = await r.json();
        list = (d.tree || []).filter(x => x.type === 'tree' && x.path.indexOf(M) === 0 && x.path.length > M.length).map(x => x.path.slice(M.length)).sort();
        try{ sessionStorage.setItem('cenduroff.merchTree', JSON.stringify({ t:Date.now(), list })); }catch(e){}
      }catch(e){ list = []; }
    }
    dl.innerHTML = list.map(x => '<option value="' + esc(x) + '"></option>').join('');
  }
  // v5.316: animovaný klip „Záchrana listonohů“ nad trička Ochranáři. Jeden prvek pro celou stránku, aby se při překreslení nestahoval znovu.
  // Zvuk pouští jen návštěvník (žádné automatické přehrávání), video se do kliknutí nestahuje.
  const clip = document.createElement('article');
  clip.className = 'm-card m-clip';
  clip.innerHTML = '<video controls playsinline preload="none" width="1280" height="720" poster="public/video/zachrana-listonohu.jpg?v=5.333" src="public/video/zachrana-listonohu.mp4?v=5.333" aria-label="Animovaný klip Záchrana listonohů"></video>' +
    '<div class="m-clip-b"><div><h3 class="m-pname">Záchrana listonohů</h3><p>Kriticky ohrožený druh hledá bydlení. Zasahuje Rescue Team. Pusť si to se zvukem!</p></div>' +
    '<button type="button" class="m-btn m-btn-gold">Chci do Rescue Teamu</button></div>';
  clip.querySelector('button').addEventListener('click', () => {
    clip.querySelector('video').pause();
    const t = root.querySelector('.m-feature[data-id="ochranari-rescue"]') || clip.nextElementSibling;
    if(t) t.scrollIntoView({ behavior:'smooth', block:'start' });
  });
  // záložka Merch se schová → klip ztichne
  new IntersectionObserver(es => { if(!es[es.length - 1].isIntersecting) clip.querySelector('video').pause(); }).observe(clip);

  function render(){
    let h = '';
    if(isAdmin) h += '<div class="m-admin-top">' + (editMode
      ? '<span>Režim úprav – změny se projeví všem až po uložení.</span> <button type="button" class="m-ok" data-a="save"' + (dirty ? '' : ' disabled') + '>Uložit změny</button> <button type="button" data-a="exit">' + (dirty ? 'Zahodit změny' : 'Hotovo') + '</button>'
      : '<button type="button" class="k-btn k-ghost" data-a="enter">Upravit merch</button>') + '</div>';
    CATS.forEach(c => {
      const list = products.filter(p => p.cat === c.id);
      if(!list.length && !editMode) return;
      const cc = catOf(c);
      h += '<section class="m-section" id="m-cat-' + c.id + '">';
      if(editMode && catForm === c.id) h += '<div class="m-form m-catform"><label class="m-f"><span>Název kategorie</span><input data-ck="title" maxlength="80" value="' + esc(cc.title) + '"></label>' +
        '<label class="m-f"><span>Popis kategorie (volitelné)</span><textarea data-ck="intro" rows="4" maxlength="2000">' + esc(cc.intro) + '</textarea></label>' +
        '<div class="m-edit-bar"><button type="button" class="m-ok" data-a="catdone" data-cat="' + c.id + '">Hotovo</button> <button type="button" data-a="catcancel">Zrušit</button></div></div>';
      else h += '<div class="m-head"><h2>' + esc(cc.title) + '</h2>' + para(cc.intro) + (editMode ? '<div class="m-edit-bar"><button type="button" data-a="catedit" data-cat="' + c.id + '">Upravit kategorii</button></div>' : '') + '</div>';
      list.forEach((p, i) => { h += formId === p.id ? form(p) : card(p, i, list); });
      if(editMode) h += '<div><button type="button" class="m-add" data-a="add" data-cat="' + c.id + '">+ Přidat produkt do „' + esc(c.title) + '“</button></div>';
      h += '</section>';
    });
    root.innerHTML = h;
    const clipHead = root.querySelector('#m-cat-ochranari > .m-head, #m-cat-ochranari > .m-catform');
    if(clipHead) clipHead.after(clip);
    if(editMode && formId) loadFolders();
    if(window.MerchGallery) window.MerchGallery.init(root);
  }

  function readForm(p){
    const el = root.querySelector('.m-formcard'); if(!el) return;
    const v = k => (el.querySelector('[data-k="' + k + '"]') || {}).value || '';
    p.name = v('name').trim() || p.name;
    ['tag','desc','sizes','price'].forEach(k => { p[k] = v(k).trim(); });
    p.bullets = v('bullets').split('\n').map(s => s.trim()).filter(Boolean);
    p.colors = v('colors').split('\n').map(s => s.trim()).filter(Boolean).map(line => {
      const parts = line.split('|'); const hex = (parts.length > 1 ? parts.pop() : '').trim();
      return { name: parts.join('|').trim(), hex: /^#[0-9a-f]{6}$/i.test(hex) ? hex : BLACK };
    });
    p.points = Math.max(0, parseInt(v('points'), 10) || 0);
    p.folder = v('folder').trim().replace(/^\/+/, '').replace(/^(public\/)?(img\/)?merch\//i, '').replace(/\/+$/g, '').replace(/[^\w\/-]/g, '').replace(/\/{2,}/g, '/');
  }
  const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const find = id => products.find(p => p.id === id);
  function move(id, dir){
    const p = find(id); if(!p) return;
    const idxs = products.map((x, i) => x.cat === p.cat ? i : -1).filter(i => i >= 0);
    const pos = idxs.indexOf(products.indexOf(p)), to = pos + dir;
    if(to < 0 || to >= idxs.length) return;
    const a = idxs[pos], b = idxs[to]; [products[a], products[b]] = [products[b], products[a]];
  }

  let backup = null, catBackup = null;
  root.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-a]'); if(!b) return;
    const a = b.dataset.a, id = b.dataset.id;
    if(a === 'enter'){ backup = clone(products); catBackup = clone(catOv); editMode = true; dirty = false; }
    else if(a === 'exit'){ if(dirty && backup){ products = backup; catOv = catBackup; } editMode = false; formId = null; catForm = null; dirty = false; }
    else if(a === 'edit'){ formId = id; }
    else if(a === 'catedit'){ catForm = b.dataset.cat; }
    else if(a === 'catcancel'){ catForm = null; }
    else if(a === 'catdone'){ const t = root.querySelector('[data-ck=title]').value.trim(), i2 = root.querySelector('[data-ck=intro]').value.trim(); catOv[b.dataset.cat] = { title: t || CAT_DEF[b.dataset.cat].title, intro: i2 }; catForm = null; dirty = true; }
    else if(a === 'cancel'){ if(formId && find(formId) && find(formId)._new) products = products.filter(p => p.id !== formId); formId = null; }
    else if(a === 'done'){ const p = find(id); readForm(p); delete p._new; formId = null; dirty = true; }
    else if(a === 'up' || a === 'down'){ move(id, a === 'up' ? -1 : 1); dirty = true; }
    else if(a === 'del'){
      const p = find(id);
      if(!confirm('Smazat produkt „' + p.name + '“?')) return;
      products = products.filter(x => x.id !== id); dirty = true;
    }
    else if(a === 'add'){
      const p = { id:newId(), cat:b.dataset.cat, name:'Nový produkt', tag:'', desc:'', bullets:[], sizes:'S–XXL', colors:[], price:'Připravujeme', folder:'', images:[], _new:true };
      products.push(p); formId = p.id;
    }
    else if(a === 'save'){
      b.disabled = true; b.textContent = 'Ukládám…';
      try{
        const body = products.map(p => { const c = Object.assign({}, p); delete c._new; return c; });
        const r = await api('/api/admin/merch', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ products: body, cats: catOv }) });
        products = r.products; catOv = r.cats || {}; dirty = false; editMode = false; formId = null;
      }catch(e){ alert('Uložení se nepovedlo: ' + e.message); b.disabled = false; b.textContent = 'Uložit změny'; return; }
    }
    render();
  });
  // confirm()/alert() jsou v prohlížeči/WebView běžně dostupné (stránka není artifact)

  render();
  // uložené produkty ze serveru (když žádné nejsou nebo server neodpoví, zůstanou výchozí)
  fetch(API + '/api/merch', { cache:'no-store' }).then(r => r.ok ? r.json() : null).then(d => {
    if(d && !editMode){ if(d.cats) catOv = d.cats; if(Array.isArray(d.products)) products = d.products.map(fixMoved); render(); }
  }).catch(() => {});
  // role admina
  if(token()) api('/api/auth/me').then(u => { if(u && u.role === 'admin'){ isAdmin = true; if(!editMode) render(); } }).catch(() => {});
})();
