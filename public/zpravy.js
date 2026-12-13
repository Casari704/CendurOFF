// ---------------------------------------------------------------
// CendurOFF – Zprávy (záložka na webu, komunita.html#zpravy), v5.48
// Vlevo hledání + seznam (chaty, upozornění od admina, soukromé konverzace), vpravo vlákno. Jeden seznam, bez žádostí.
// Odkazy v textu jsou klikací, smajlíci jsou běžné unicode emoji (bez stahování čehokoli).
// ---------------------------------------------------------------
(function(){
  const API = () => window.CENDUROFF_API_URL || 'https://api.cenduroff.cz';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const EMOJI = '😀 😁 😂 🤣 😊 😍 😎 🤔 😅 😉 🙂 🙃 😴 😢 😭 😡 😬 🤪 🥳 😱 🤯 👀 🙏 👍 👎 👌 👏 🙌 💪 🤝 👋 ✌️ 🤘 🔥 ❤️ 💯 🎉 ✅ ❌ ⚠️ ⛔ 🚧 🏍️ 🏁 🛞 ⛽ 🔧 🛠️ 🗺️ 📍 🧭 ⛰️ 🏔️ 🌲 🪵 🌧️ ☀️ ❄️ 💨 🌄 🍺 ☕ 🍕'.split(' ');
  const ROOM = { kind:'room', id:'chat', title:'Společný chat' };
  const NOTIF = { kind:'notif', id:'notif', title:'Upozornění' };
  let me = null, convs = [], blockedIds = [], sel = null, lastId = 0, pollT = 0, listT = 0, searchT = 0, seq = 0;

  async function api(path, opt){
    const o = Object.assign({ credentials:'include', headers:{} }, opt || {});
    try{ const t = localStorage.getItem('cenduroff.token'); if(t) o.headers.Authorization = 'Bearer ' + t; }catch(e){}
    if(o.body && !o.headers['Content-Type']) o.headers['Content-Type'] = 'application/json';
    const res = await fetch(API() + path, o);
    let data = null; try{ data = await res.json(); }catch(e){}
    if(!res.ok){ const err = new Error((data && data.error) || 'Něco se pokazilo.'); err.status = res.status; throw err; }
    return data;
  }
  const pad = n => String(n).padStart(2, '0');
  function fmtTime(iso){
    const d = new Date(iso), now = new Date(), hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    return d.toDateString() === now.toDateString() ? hm : d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + hm;
  }
  function dayLabel(iso){
    const d = new Date(iso), now = new Date(), y = new Date(now.getTime() - 86400000);
    if(d.toDateString() === now.toDateString()) return 'Dnes';
    if(d.toDateString() === y.toDateString()) return 'Včera';
    return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear();
  }
  const linkify = t => (window.CendurHeader && window.CendurHeader.linkify) ? window.CendurHeader.linkify(t) : esc(t);
  // u administrátora se vždy ukazuje „– admin“
  const nm = (nick, role) => String(nick || '') + (role === 'admin' ? ' – admin' : '');
  const initial = s => (String(s || '?').trim()[0] || '?').toUpperCase();
  const refreshHdr = () => { if(window.CendurHeader && window.CendurHeader.refreshUnread) window.CendurHeader.refreshUnread(); };

  // ---------- seznam vlevo ----------
  function itemHtml(it, on){
    const av = it.kind === 'room' ? '<span class="zp-av room">#</span>' : it.kind === 'notif' ? '<span class="zp-av sys">!</span>' : '<span class="zp-av">' + esc(initial(it.title)) + '</span>';
    const prev = it.text ? (it.mine ? 'Ty: ' : '') + it.text.replace(/\s+/g, ' ') : (it.sub || '');
    return '<button type="button" class="zp-item' + (on ? ' on' : '') + (it.unread ? ' unread' : '') + '" data-k="' + it.kind + '" data-id="' + esc(it.id) + '" data-t="' + esc(it.title) + '">' + av +
      '<span class="zp-it"><span class="zp-in">' + esc(it.title) + '</span><span class="zp-ip">' + esc(prev) + '</span></span>' +
      (it.unread ? '<span class="zp-badge">' + it.unread + '</span>' : '') + '</button>';
  }
  function isOn(it){ return sel && sel.kind === it.kind && String(sel.id) === String(it.id); }
  function renderList(users){
    const q = $('zp-search').value.trim().toLowerCase();
    const items = [ROOM].map(r => Object.assign({ sub:'Veřejný chat všech členů' }, r));
    const n = convs.find(c => c.kind === 'notif');
    const dms = convs.filter(c => c.kind === 'dm').map(c => ({ kind:'dm', id:c.id, title:nm(c.nick, c.role), text:c.text, mine:c.from_id === me.id, unread:c.unread }));
    const notif = { kind:'notif', id:'notif', title:NOTIF.title, text:n && n.text, unread:n ? n.unread : 0, sub:'Zatím nic nového' };
    let html = '';
    if(!q){
      html += '<div class="zp-sec">Chaty</div>' + itemHtml(items[0], isOn(items[0])) + itemHtml(notif, isOn(notif));
      html += '<div class="zp-sec">Soukromé zprávy</div>' + (dms.length ? dms.map(d => itemHtml(d, isOn(d))).join('') : '<p class="zp-empty">Zatím žádná konverzace. Najdi člena přes vyhledávání.</p>');
    }else{
      const fixed = [items[0], notif].filter(x => x.title.toLowerCase().includes(q));
      if(fixed.length) html += '<div class="zp-sec">Chaty</div>' + fixed.map(x => itemHtml(x, isOn(x))).join('');
      html += '<div class="zp-sec">Členové</div>';
      html += users == null ? '<p class="zp-empty">Hledám…</p>' : users.length ? users.map(u => itemHtml({ kind:'dm', id:u.id, title:nm(u.nick, u.role), sub:({ admin:'Administrátor', moderator:'Moderátor' }[u.role] || 'Napsat zprávu') }, isOn({ kind:'dm', id:u.id }))).join('') : '<p class="zp-empty">Nikdo takový nenalezen.</p>';
    }
    $('zp-list').innerHTML = html;
  }
  async function loadList(){
    try{ const d = await api('/api/messages/conversations'); convs = d.items; blockedIds = d.blocked || []; if(!$('zp-search').value.trim()) renderList(); }
    catch(e){ $('zp-list').innerHTML = '<p class="zp-empty">' + esc(e.message) + '</p>'; }
  }
  $('zp-search').addEventListener('input', () => {
    clearTimeout(searchT);
    const q = $('zp-search').value.trim();
    if(!q){ renderList(); return; }
    renderList(null);
    searchT = setTimeout(async () => {
      const my = ++seq;
      try{ const u = await api('/api/messages/users?q=' + encodeURIComponent(q)); if(my === seq) renderList(u); }catch(e){ if(my === seq) renderList([]); }
    }, 250);
  });
  $('zp-list').addEventListener('click', e => {
    const b = e.target.closest('.zp-item'); if(!b) return;
    const k = b.dataset.k;
    open(k === 'room' ? { kind:'room', id:'chat', title:ROOM.title } : k === 'notif' ? { kind:'notif', id:'notif', title:NOTIF.title } : { kind:'dm', id:Number(b.dataset.id), title:b.dataset.t });
  });

  // ---------- vlákno vpravo ----------
  function msgHtml(m, prevDay){
    let h = '';
    const day = new Date(m.created_at).toDateString();
    if(day !== prevDay.v){ h += '<div class="zp-day">' + dayLabel(m.created_at) + '</div>'; prevDay.v = day; }
    if(sel.kind === 'notif'){
      const link = m.link ? ' <a href="' + esc(m.link) + '">Otevřít</a>' : '';
      return h + '<div class="zp-m zp-notif' + (m.read_at ? '' : ' new') + '" data-id="' + m.id + '">' + linkify(m.text) + link + '<span class="zp-t">' + fmtTime(m.created_at) + '</span></div>';
    }
    const mine = sel.kind === 'dm' ? m.from_id === me.id : m.user_id === me.id;
    const who = sel.kind === 'room' && !mine ? '<span class="zp-who">' + esc(m.nick ? nm(m.nick, m.role) : 'smazaný účet') + '</span>' : '';
    const del = sel.kind === 'room' && (mine || (me && (me.role === 'admin' || me.role === 'moderator'))) ? '<button type="button" class="zp-del" data-del="' + m.id + '">Smazat</button>' : '';
    return h + '<div class="zp-m' + (mine ? ' me' : '') + '" data-id="' + m.id + '">' + who + linkify(m.text) + del + '<span class="zp-t">' + fmtTime(m.created_at) + '</span></div>';
  }
  let prevDay = { v:null };
  function addMsgs(list, replace){
    const box = $('zp-msgs');
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    if(replace){ box.innerHTML = ''; prevDay = { v:null }; }
    if(!list.length && replace){ box.innerHTML = '<div class="zp-day">' + (sel.kind === 'notif' ? 'Zatím žádná upozornění.' : 'Zatím žádné zprávy. Napiš první.') + '</div>'; return; }
    box.insertAdjacentHTML('beforeend', list.map(m => msgHtml(m, prevDay)).join(''));
    list.forEach(m => { if(m.id > lastId) lastId = m.id; });
    if(replace || atEnd) box.scrollTop = box.scrollHeight;
  }
  function pathFor(after){
    const a = after ? (sel.kind === 'dm' ? '?after=' : '?after=') + after : '';
    return sel.kind === 'dm' ? '/api/messages/with/' + sel.id + a : sel.kind === 'notif' ? '/api/messages/notifications' + a : '/api/chat' + a;
  }
  async function open(it){
    sel = it; lastId = 0; clearInterval(pollT);
    $('zp-app').classList.add('zp-open');
    $('zp-none').hidden = true; $('zp-thread').hidden = false;
    $('zp-ttl').textContent = it.title; $('zp-err').hidden = true;
    setComposer(it.kind === 'notif' ? 'Na upozornění nelze odpovídat.' : '');
    $('zp-block').hidden = it.kind !== 'dm';
    $('zp-clear').hidden = it.kind === 'room'; $('zp-clear').textContent = it.kind === 'notif' ? 'Smazat vše' : 'Smazat konverzaci';
    try{ history.replaceState(null, '', '#zpravy-' + (it.kind === 'dm' ? 'u=' + it.id : it.kind)); }catch(e){}
    $('zp-msgs').innerHTML = '';
    try{
      const d = await api(pathFor(0));
      if(!sel || sel.kind !== it.kind || sel.id !== it.id) return;
      if(it.kind === 'dm'){ sel.title = nm(d.peer.nick, d.peer.role); $('zp-ttl').textContent = sel.title; sel.role = d.peer.role; setBlock(d.blocked); addMsgs(d.messages, true); }
      else addMsgs(d, true);
    }catch(e){ $('zp-err').textContent = e.message; $('zp-err').hidden = false; }
    renderList(); loadList(); refreshHdr();
    pollT = setInterval(poll, 8000);
    if(it.kind !== 'notif') $('zp-text').focus({ preventScroll:true });
  }
  async function poll(){
    if(document.hidden || !sel || !$('zp-app').offsetParent) return;
    const my = sel;
    try{
      const d = await api(pathFor(lastId));
      if(sel !== my) return;
      const list = my.kind === 'dm' ? d.messages : d;
      if(list.length){ if($('zp-msgs').querySelector('.zp-day:only-child')) $('zp-msgs').innerHTML = ''; addMsgs(list, false); loadList(); refreshHdr(); }
    }catch(e){}
  }
  // psát lze jen do soukromých zpráv a společného chatu; jinak se místo políčka ukáže věta (bez ní by zpráva z upozornění skončila ve veřejném chatu)
  function setComposer(note){ $('zp-form').hidden = !!note; $('zp-ro').hidden = !note; $('zp-ro').textContent = note || ''; $('zp-emo').hidden = true; }
  function setBlock(b){
    const btn = $('zp-block'); btn.dataset.b = b ? '1' : ''; btn.textContent = b ? 'Odblokovat' : 'Zablokovat';
    setComposer(b ? 'Konverzace je zablokovaná, psát si nemůžete.' : '');
  }
  $('zp-block').addEventListener('click', async () => {
    if(!sel || sel.kind !== 'dm') return;
    const on = $('zp-block').dataset.b === '1';
    if(!on && sel.role !== 'admin' && !confirm('Zablokovat ' + sel.title + '? Nebudete si moci psát.')) return;
    try{ await api('/api/messages/block/' + sel.id, { method: on ? 'DELETE' : 'POST' }); setBlock(!on); }catch(e){ if(window.CendurHeader && window.CendurHeader.ask) window.CendurHeader.ask({ title:'Zablokovat nelze', msg:e.message, yes:{ label:'OK' } }); else { $('zp-err').textContent = e.message; $('zp-err').hidden = false; } }
  });
  // smazání celé konverzace (soukromé zprávy: jen u mě, druhý ji vidí dál) nebo všech upozornění
  $('zp-clear').addEventListener('click', async () => {
    if(!sel || sel.kind === 'room') return;
    const isN = sel.kind === 'notif';
    if(!confirm(isN ? 'Smazat všechna upozornění?' : 'Smazat celou konverzaci s ' + sel.title + '? Smaže se jen u tebe.')) return;
    try{
      await api(isN ? '/api/messages/notifications' : '/api/messages/with/' + sel.id, { method:'DELETE' });
      if(isN) $('zp-msgs').innerHTML = '<div class="zp-day">Zatím žádná upozornění.</div>';
      else{ $('zp-back').click(); $('zp-thread').hidden = true; $('zp-none').hidden = false; }
      loadList(); refreshHdr();
    }catch(err){ $('zp-err').textContent = err.message; $('zp-err').hidden = false; }
  });
  $('zp-back').addEventListener('click', () => {
    $('zp-app').classList.remove('zp-open'); sel = null; clearInterval(pollT);
    try{ history.replaceState(null, '', '#zpravy'); }catch(e){}
    renderList();
  });

  $('zp-msgs').addEventListener('click', async e => {
    const b = e.target.closest('[data-del]'); if(!b || !sel || sel.kind !== 'room') return;
    try{ await api('/api/chat/' + encodeURIComponent(b.dataset.del), { method:'DELETE' }); const r = b.closest('.zp-m'); if(r) r.remove(); }
    catch(err){ $('zp-err').textContent = err.message; $('zp-err').hidden = false; }
  });

  // ---------- psaní ----------
  const ta = $('zp-text');
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; });
  ta.addEventListener('keydown', e => {
    if(e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer:fine)').matches){ e.preventDefault(); $('zp-form').requestSubmit(); }
  });
  $('zp-form').addEventListener('submit', async e => {
    e.preventDefault();
    const text = ta.value.trim(); if(!text || !sel || sel.kind === 'notif') return;
    const btn = $('zp-send'); btn.disabled = true; $('zp-err').hidden = true;
    try{
      const path = sel.kind === 'dm' ? '/api/messages/with/' + sel.id : '/api/chat';
      const m = await api(path, { method:'POST', body:JSON.stringify({ text }) });
      ta.value = ''; ta.style.height = 'auto'; $('zp-emo').hidden = true;
      if($('zp-msgs').querySelector('.zp-day:only-child')) $('zp-msgs').innerHTML = '';
      if(sel.kind === 'room') m.user_id = me.id;
      addMsgs([m], false); $('zp-msgs').scrollTop = $('zp-msgs').scrollHeight;
      loadList();
    }catch(err){ $('zp-err').textContent = err.message; $('zp-err').hidden = false; }
    btn.disabled = false;
  });
  // smajlíci
  $('zp-emo').innerHTML = EMOJI.map(x => '<button type="button" data-e="' + x + '">' + x + '</button>').join('');
  $('zp-emo-btn').addEventListener('click', () => { $('zp-emo').hidden = !$('zp-emo').hidden; });
  $('zp-emo').addEventListener('click', e => {
    const b = e.target.closest('[data-e]'); if(!b) return;
    const s = ta.selectionStart == null ? ta.value.length : ta.selectionStart, t = ta.selectionEnd == null ? s : ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + b.dataset.e + ta.value.slice(t);
    ta.focus(); ta.selectionStart = ta.selectionEnd = s + b.dataset.e.length;
  });

  // ---------- start ----------
  function openFromHash(){
    const h = location.hash.slice(1).replace(/^zpravy-?/, '');
    if(h === 'chat') return open({ kind:'room', id:'chat', title:ROOM.title });
    if(h === 'notif') return open({ kind:'notif', id:'notif', title:NOTIF.title });
    const m = /^u=(\d+)$/.exec(h);
    if(m) return open({ kind:'dm', id:Number(m[1]), title:'…' });
  }
  window.CendurZp = { openFromHash };
  (async function init(){
    try{ me = await api('/api/auth/me'); }catch(e){ me = null; }
    if(!me){ $('zp-app').innerHTML = '<div class="zp-login">Zprávy jsou jen pro přihlášené členy. <a href="index.html?next=komunita.html%23zpravy">Přihlásit se</a></div>'; return; }
    await loadList(); openFromHash();
    listT = setInterval(() => { if(!document.hidden && $('zp-app').offsetParent) loadList(); }, 30000);
    document.addEventListener('visibilitychange', () => { if(!document.hidden){ loadList(); poll(); refreshHdr(); } });
  })();
})();
